import { getLocalIsoDate } from '../utils/localDate.js';
import { useMemo, useRef, useState } from 'react';
import {
  BookHeart,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Sparkles,
  Star,
  Upload,
  X,
} from 'lucide-react';
import type { NormalizedPlan } from '../sdk/index.js';
import {
  getTripMemory,
  saveTripSummaryMemory,
  TRIP_MOOD_OPTIONS,
} from '../utils/tripMemories.js';
import { compressCheckInPhotoFile } from '../utils/checkins.js';
import { setCustomTripCover } from '../utils/format.js';
import {BudgetOverview} from './BudgetOverview.js';

interface TripSummaryModalProps {
  tripId: string;
  plan: NormalizedPlan;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const MAX_SUMMARY_PHOTOS = 6;

export function TripSummaryModal({
  tripId,
  plan,
  onClose,
  onSaved,
}: TripSummaryModalProps) {
  const existingRecord = useMemo(() => getTripMemory(tripId), [tripId]);
  const existingSummary = existingRecord.summary;

  const [completed, setCompleted] = useState<boolean>(existingSummary?.completed ?? false);
  const [mood, setMood] = useState<string>(existingSummary?.mood ?? '松弛治愈');
  const [rating, setRating] = useState<number>(existingSummary?.rating ?? 5);
  const [summaryText, setSummaryText] = useState<string>(existingSummary?.summary ?? '');
  const [photos, setPhotos] = useState<string[]>(existingSummary?.photos ?? []);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 汇总本次行程中所有已打卡景点的足迹与照片，方便回顾与复盘
  const checkedSpotsDigest = useMemo(() => {
    const items: Array<{ name: string; feeling: string; photos: string[]; dayIdx: number }> = [];
    plan.days.forEach((day, dIdx) => {
      for (const stop of day.stops) {
        const mem = existingRecord.stops[stop.id];
        if (mem?.checkedIn) {
          items.push({
            name: stop.name,
            feeling: mem.feeling,
            photos: mem.photos ?? [],
            dayIdx: dIdx + 1,
          });
        }
      }
    });
    return items;
  }, [plan, existingRecord]);

  const handleFiles = async (fileList: FileList | null | undefined) => {
    if (saving || processing) return;
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_SUMMARY_PHOTOS - photos.length;
    if (remaining <= 0) {
      setError(`行程总结最多附带 ${MAX_SUMMARY_PHOTOS} 张精选照片`);
      return;
    }
    const files = Array.from(fileList).slice(0, remaining);
    setError(null);
    setProcessing(true);
    try {
      const next: string[] = [];
      for (const f of files) {
        next.push(await compressCheckInPhotoFile(f));
      }
      setPhotos((prev) => [...prev, ...next]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '读取照片失败，请重试');
    } finally {
      setProcessing(false);
    }
  };

  const handleSave = async () => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      await saveTripSummaryMemory(tripId, {
        completed,
        completedAt: existingSummary?.completedAt || getLocalIsoDate(),
        mood,
        rating,
        summary: summaryText.trim(),
        photos,
      });
      onSaved(`已保存「${plan.title}」的旅程总结，并同步更新至首页足迹地图`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存行程总结失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSetAsCover = async (photoUrl: string) => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      const storedUrl = await setCustomTripCover(tripId, photoUrl);
      if (storedUrl) setPhotos((prev) => prev.map((photo) => photo === photoUrl ? storedUrl : photo));
      onSaved(`已将该记忆照片设为「${plan.title}」行程封面`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '设置封面失败');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => { if (!saving && !processing) onClose(); };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white border border-black/10 rounded-[28px] w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="px-6 py-5 border-b border-black/8 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0 mt-0.5">
              <BookHeart className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#1D1D1F] truncate">
                旅程回顾与总结
              </h3>
              <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums truncate">
                {plan.title} · {plan.startDate} 至 {plan.endDate}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving || processing}
            onClick={handleClose}
            className="p-1.5 rounded-full text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer shrink-0"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 内容滚动区 */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          <BudgetOverview plan={plan} />
          {/* 完成状态开关 */}
          <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#1D1D1F]">
                旅程已结束
              </div>
            </div>
            <button
              type="button"
              disabled={saving || processing}
              role="switch"
              aria-checked={completed}
              onClick={() => setCompleted((v) => !v)}
              className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                completed ? 'bg-emerald-600' : 'bg-black/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  completed ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 旅程氛围标签 + 评分 */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-7 space-y-2">
              <div className="text-xs font-medium text-[#1D1D1F]">旅程基调</div>
              <div className="flex flex-wrap gap-1.5">
                {TRIP_MOOD_OPTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    disabled={saving || processing}
                    onClick={() => setMood(item)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      mood === item
                        ? 'bg-[#1D1D1F] text-white'
                        : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-5 space-y-2">
              <div className="text-xs font-medium text-[#1D1D1F]">综合体验</div>
              <div className="flex items-center gap-1 pt-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    disabled={saving || processing}
                    onClick={() => setRating(star)}
                    className="p-1 cursor-pointer transition-transform hover:scale-110"
                    aria-label={`${star} 星`}
                  >
                    <Star
                      className={`w-5 h-5 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-black/15'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-xs font-medium text-[#6E6E73] ml-1.5 tabular-nums">
                  {rating}.0
                </span>
              </div>
            </div>
          </div>

          {/* 整程感想输入 */}
          <label className="block text-xs font-medium text-[#1D1D1F]">
            旅程总结与感受
            <textarea
              disabled={saving}
              rows={4}
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              placeholder="旅程感受"
              className="mt-1.5 w-full rounded-2xl border border-black/12 bg-white px-4 py-3 text-sm text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3] resize-none leading-relaxed"
            />
          </label>

          {/* 精选旅程照片 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#1D1D1F]">
                旅程精选照片（选填，{photos.length}/{MAX_SUMMARY_PHOTOS}）
              </span>
              {photos.length > 0 && photos.length < MAX_SUMMARY_PHOTOS && (
                <button
                  type="button"
                  disabled={saving || processing}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-medium text-[#0071E3] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  添加照片
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              disabled={saving || processing}
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2.5">
                {photos.map((photo, idx) => (
                  <div
                    key={`${idx}-${photo.slice(0, 20)}`}
                    className="relative group aspect-[4/3] rounded-2xl overflow-hidden border border-black/8 bg-[#F5F5F7]"
                  >
                    <img
                      src={photo}
                      alt={`旅程精选 ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-1">
                      <button
                        type="button"
                        disabled={saving || processing}
                        onClick={() => handleSetAsCover(photo)}
                        className="px-2 py-0.5 rounded-full bg-white/90 text-[#1D1D1F] text-[10px] font-medium hover:bg-white cursor-pointer flex items-center gap-0.5 whitespace-nowrap"
                      >
                        <Sparkles className="w-2.5 h-2.5 text-[#0071E3]" />
                        设为封面
                      </button>
                      <button
                        type="button"
                        disabled={saving || processing}
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="w-5 h-5 rounded-full bg-black/60 hover:bg-red-600 text-white flex items-center justify-center cursor-pointer"
                        aria-label="删除照片"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {photos.length < MAX_SUMMARY_PHOTOS && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed px-4 py-4 text-center transition-all cursor-pointer ${
                  dragging
                    ? 'border-[#0071E3] bg-[#0071E3]/[0.05]'
                    : 'border-black/12 bg-[#F5F5F7]/70 hover:border-[#0071E3]/50 hover:bg-[#F5F5F7]'
                }`}
              >
                {processing ? (
                  <div className="flex items-center justify-center gap-2 text-xs text-[#6E6E73]">
                    <Loader2 className="w-4 h-4 text-[#0071E3] animate-spin" />
                    <span>正在优化照片…</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2 text-xs text-[#6E6E73]">
                    <Upload className="w-4 h-4 text-[#0071E3]" />
                    <span>选择照片</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 本次已打卡景点足迹自动汇总 */}
          {checkedSpotsDigest.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-black/6">
              <div className="text-xs font-medium text-[#1D1D1F] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>已打卡景点足迹汇总（{checkedSpotsDigest.length} 处）</span>
              </div>
              <div className="space-y-2">
                {checkedSpotsDigest.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="rounded-2xl bg-[#F5F5F7]/80 px-3.5 py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1D1D1F]">
                        D{item.dayIdx} · {item.name}
                      </div>
                      {item.feeling && (
                        <p className="text-[11px] text-[#6E6E73] mt-0.5 leading-relaxed line-clamp-2">
                          {item.feeling}
                        </p>
                      )}
                    </div>
                    {item.photos[0] && (
                      <img
                        src={item.photos[0]}
                        alt={item.name}
                        className="w-12 h-9 rounded-lg object-cover shrink-0 border border-black/8"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>

        {/* 底部按钮 */}
        <div className="px-6 py-4 border-t border-black/8 flex items-center justify-end gap-3 shrink-0 bg-[#FBFBFD]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || processing}
              onClick={handleClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:bg-black/5 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={processing || saving}
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? '正在保存…' : '保存旅程总结'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
