import { useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import {
  restoreDefaultTripCover,
  compressCoverImageFile,
  getCustomTripCover,
  hasCustomTripCover,
  setCustomTripCover,
} from '../utils/format.js';
import { TripCardCover } from './TripCardCover.js';

interface CoverPickerModalProps {
  tripId: string;
  city: string;
  title: string;
  currentAutoPhotoUrl?: string | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}

export function CoverPickerModal({
  tripId,
  city,
  title,
  currentAutoPhotoUrl,
  onClose,
  onChanged,
}: CoverPickerModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const existingCustom = getCustomTripCover(tripId);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(existingCustom);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSavedCustom = hasCustomTripCover(tripId);

  const handleFile = async (file: File | null | undefined) => {
    if (saving || processing) return;
    if (!file) return;
    setError(null);
    setProcessing(true);
    try {
      const compressed = await compressCoverImageFile(file);
      setPreviewDataUrl(compressed);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '读取照片失败，请重试');
    } finally {
      setProcessing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    void handleFile(file);
  };

  const handleSave = async () => {
    if (saving || processing) return;
    if (!previewDataUrl) return;
    setSaving(true);
    setError(null);
    try {
      await setCustomTripCover(tripId, previewDataUrl);
      onChanged(`已更新「${title}」的自定义封面照片`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存封面失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefault = async () => {
    if (saving || processing) return;
    setSaving(true);
    setError(null);
    try {
      await restoreDefaultTripCover(tripId);
      setPreviewDataUrl(null);
      onChanged(`已恢复「${title}」的默认自动封面`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '恢复自动封面失败');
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
        className="bg-white border border-black/10 rounded-[28px] w-full max-w-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="px-6 py-5 border-b border-black/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1D1D1F]">自定义行程封面</h3>
              <p className="text-xs text-[#6E6E73] truncate max-w-[280px]">{title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving || processing}
            onClick={handleClose}
            className="p-1.5 rounded-full text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* 实时画廊卡片效果预览 */}
          <div className="space-y-2">
            <div className="relative h-52 w-full rounded-[22px] overflow-hidden border border-black/8 shadow-xs">
              <TripCardCover
                city={city}
                title={title}
                photoUrl={previewDataUrl ?? currentAutoPhotoUrl}
                className="w-full h-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent pointer-events-none" />
              <div className="absolute bottom-4 left-5 right-5 text-white pointer-events-none">
                <div className="text-xs text-white/85">{city}</div>
                <div className="text-lg font-semibold tracking-tight mt-0.5 truncate">{title}</div>
              </div>
              {previewDataUrl && (
                <div className="absolute top-3 right-3 spatial-glass-dark text-white rounded-full px-3 py-1 text-[11px] font-medium">
                  我的实拍照片
                </div>
              )}
            </div>
          </div>

          {/* 拖拽或点击上传本地照片 */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed px-5 py-6 text-center transition-all cursor-pointer ${
              dragging
                ? 'border-[#0071E3] bg-[#0071E3]/[0.05]'
                : 'border-black/12 bg-[#F5F5F7]/70 hover:border-[#0071E3]/50 hover:bg-[#F5F5F7]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              disabled={saving || processing}
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {processing ? (
              <div className="flex flex-col items-center gap-2 text-xs text-[#6E6E73]">
                <Loader2 className="w-6 h-6 text-[#0071E3] animate-spin" />
                <span>正在优化照片清晰度与体积…</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-white shadow-xs flex items-center justify-center text-[#0071E3]">
                  {previewDataUrl ? <ImagePlus className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                </div>
                <div className="text-sm font-medium text-[#1D1D1F]">
                  {previewDataUrl ? '更换照片' : '选择照片'}
                </div>
              </div>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          {/* 底部操作区 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {hasSavedCustom ? (
              <button
                type="button"
                onClick={handleRestoreDefault}
                disabled={saving || processing}
                className="px-3.5 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/5 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                恢复自动封面
              </button>
            ) : null}

            <div className="flex items-center gap-2 ml-auto">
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
                disabled={!previewDataUrl || processing || saving}
                onClick={handleSave}
                className="px-5 py-2 rounded-full bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                {saving ? '正在保存…' : '设为行程封面'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
