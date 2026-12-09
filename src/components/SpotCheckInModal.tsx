import { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MapPin,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Visit } from '../sdk/index.js';
import {
  compressCheckInPhotoFile,
  formatCheckInTime,
  removeStopCheckIn,
  saveStopCheckIn,
  type SpotCheckIn,
} from '../utils/checkins.js';
import { setCustomTripCover } from '../utils/format.js';

interface SpotCheckInModalProps {
  tripId: string;
  tripTitle: string;
  stop: Visit;
  dayNumber: number;
  dateLabel: string;
  existing: SpotCheckIn | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}

const MAX_PHOTOS = 6;

export function SpotCheckInModal({
  tripId,
  tripTitle,
  stop,
  dayNumber,
  dateLabel,
  existing,
  onClose,
  onChanged,
}: SpotCheckInModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<string[]>(existing?.photos ?? []);
  const [note, setNote] = useState(existing?.note ?? '');
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | null | undefined) => {
    if (saving || processing) return;
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      setError(`单个景点最多上传 ${MAX_PHOTOS} 张实拍照片`);
      return;
    }
    const files = Array.from(fileList).slice(0, remaining);
    setError(null);
    setProcessing(true);
    try {
      const compressedList: string[] = [];
      for (const file of files) {
        const dataUrl = await compressCheckInPhotoFile(file);
        compressedList.push(dataUrl);
      }
      setPhotos((prev) => [...prev, ...compressedList]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '读取照片失败，请重试');
    } finally {
      setProcessing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handleRemovePhoto = (index: number) => {
    if (saving || processing) return;
    setPhotos((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSetAsTripCover = async (photoUrl: string) => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      const storedUrl = await setCustomTripCover(tripId, photoUrl);
      if (storedUrl) setPhotos((prev) => prev.map((photo) => photo === photoUrl ? storedUrl : photo));
      onChanged(`已将「${stop.name}」的实拍照片设为「${tripTitle}」行程封面`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '设置行程封面失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      await saveStopCheckIn(tripId, {
        visitId: stop.id,
        checkedInAt: existing?.checkedInAt ?? new Date().toISOString(),
        note: note.trim(),
        photos,
      });
      onChanged(
        existing
          ? `已更新「${stop.name}」的打卡记录`
          : `已在「${stop.name}」打卡留念${photos.length > 0 ? `（附 ${photos.length} 张实拍）` : ''}`,
      );
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存打卡记录失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelCheckIn = async () => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      await removeStopCheckIn(tripId, stop.id);
      onChanged(`已取消「${stop.name}」的打卡标记，原行程安排不受影响`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '取消打卡失败，编辑内容已保留');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => { if (!saving && !processing) onClose(); };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white border border-black/10 rounded-[28px] w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="px-6 py-5 border-b border-black/8 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                existing ? 'bg-emerald-500/12 text-emerald-700' : 'bg-[#0071E3]/10 text-[#0071E3]'
              }`}
            >
              {existing ? <CheckCircle2 className="w-4.5 h-4.5" /> : <Camera className="w-4.5 h-4.5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-[#1D1D1F] truncate">{stop.name}</h3>
                {existing && (
                  <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full shrink-0">
                    已打卡
                  </span>
                )}
              </div>
              <div className="text-xs text-[#6E6E73] mt-0.5 flex items-center gap-1.5 tabular-nums">
                <span>第 {dayNumber} 天</span>
                <span>·</span>
                <span>{dateLabel}</span>
                {existing?.checkedInAt && (
                  <>
                    <span>·</span>
                    <span>打卡于 {formatCheckInTime(existing.checkedInAt)}</span>
                  </>
                )}
              </div>
              {stop.address && (
                <div className="text-[11px] text-[#86868B] mt-1 flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{stop.address}</span>
                </div>
              )}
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

          {/* 现场实拍照片区 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#1D1D1F]">
                我的现场照片（选填，{photos.length}/{MAX_PHOTOS}）
              </span>
              {photos.length > 0 && photos.length < MAX_PHOTOS && (
                <button
                  type="button"
                  disabled={saving || processing}
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-medium text-[#0071E3] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  继续添加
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
                    key={`${idx}-${photo.slice(0, 24)}`}
                    className="relative group aspect-[4/3] rounded-2xl overflow-hidden border border-black/8 bg-[#F5F5F7]"
                  >
                    <img
                      src={photo}
                      alt={`${stop.name} 打卡照片 ${idx + 1}`}
                      onClick={() => setPreviewPhoto(photo)}
                      className="w-full h-full object-cover cursor-zoom-in"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-1">
                      <button
                        type="button"
                        disabled={saving || processing}
                        onClick={() => handleSetAsTripCover(photo)}
                        className="px-2 py-0.5 rounded-full bg-white/90 text-[#1D1D1F] text-[10px] font-medium hover:bg-white cursor-pointer flex items-center gap-0.5 whitespace-nowrap"
                        title="将这张照片设为整个行程的画廊封面"
                      >
                        <Sparkles className="w-2.5 h-2.5 text-[#0071E3]" />
                        设为封面
                      </button>
                      <button
                        type="button"
                        disabled={saving || processing}
                        onClick={() => handleRemovePhoto(idx)}
                        className="w-5 h-5 rounded-full bg-black/60 hover:bg-red-600 text-white flex items-center justify-center cursor-pointer shrink-0"
                        aria-label="删除照片"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {photos.length < MAX_PHOTOS && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-all cursor-pointer ${
                  dragging
                    ? 'border-[#0071E3] bg-[#0071E3]/[0.05]'
                    : 'border-black/12 bg-[#F5F5F7]/70 hover:border-[#0071E3]/50 hover:bg-[#F5F5F7]'
                }`}
              >
                {processing ? (
                  <div className="flex flex-col items-center gap-1.5 text-xs text-[#6E6E73]">
                    <Loader2 className="w-5 h-5 text-[#0071E3] animate-spin" />
                    <span>正在优化照片体积…</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="w-9 h-9 rounded-full bg-white shadow-xs flex items-center justify-center text-[#0071E3]">
                      <Upload className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-medium text-[#1D1D1F]">
                      选择照片
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 打卡心得 / 随记 */}
          <label className="block text-xs font-medium text-[#1D1D1F]">
            打卡随记（选填）
            <textarea
              disabled={saving}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="打卡随记"
              className="mt-1.5 w-full rounded-2xl border border-black/12 bg-white px-4 py-3 text-sm text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3] resize-none leading-relaxed"
            />
          </label>

          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>

        {/* 底部操作栏 */}
        <div className="px-6 py-4 border-t border-black/8 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[#FBFBFD]">
          {existing ? (
            <button
              type="button"
              onClick={handleCancelCheckIn}
              disabled={saving || processing}
              className="px-3 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:text-red-600 hover:bg-red-50 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              取消打卡
            </button>
          ) : null}

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving || processing}
              onClick={handleClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:bg-black/5 cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={processing || saving}
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? '正在保存…' : existing ? '保存打卡记录' : '确认打卡'}
            </button>
          </div>
        </div>
      </div>

      {/* 单张照片全屏灯箱预览 */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-60 bg-black/85 backdrop-blur-md flex items-center justify-center p-6"
          onClick={(e) => {
            e.stopPropagation();
            setPreviewPhoto(null);
          }}
        >
          <button
            type="button"
            disabled={saving || processing}
            onClick={() => setPreviewPhoto(null)}
            className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            aria-label="关闭大图预览"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewPhoto}
            alt="打卡实拍大图"
            className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
