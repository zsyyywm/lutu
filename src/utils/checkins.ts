import {
  clearAllTripMemories,
  clearTripMemory,
  deleteStopMemory,
  getTripMemory,
  saveStopMemory,
} from './tripMemories.js';

export interface SpotCheckIn {
  visitId: string;
  checkedInAt: string;
  note: string;
  photos: string[];
  rating?: number | null;
}

/**
 * 压缩景点打卡实拍照片（最长边 1080px，JPEG 0.82 质量），
 * 支持单景点保存多张照片且不撑爆浏览器本地存储。
 */
export async function compressCheckInPhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片格式文件（JPG、PNG、WEBP 等）');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取所选照片，请尝试其他图片'));
      el.src = objectUrl;
    });
    const maxEdge = 1080;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxEdge) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxEdge) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('当前浏览器不支持图片压缩');
    }
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function getTripCheckIns(tripId: string): Record<string, SpotCheckIn> {
  const record = getTripMemory(tripId);
  const result: Record<string, SpotCheckIn> = {};
  for (const [visitId, stop] of Object.entries(record.stops)) {
    if (!stop.checkedIn) continue;
    result[visitId] = {
      visitId,
      checkedInAt: stop.checkedInAt,
      note: stop.feeling,
      photos: stop.photos ?? [],
      rating: stop.rating,
    };
  }
  return result;
}

export function getStopCheckIn(tripId: string, visitId: string): SpotCheckIn | null {
  const tripMap = getTripCheckIns(tripId);
  return tripMap[visitId] ?? null;
}

export async function saveStopCheckIn(tripId: string, checkIn: SpotCheckIn): Promise<void> {
  await saveStopMemory(tripId, checkIn.visitId, {
    checkedIn: true,
    checkedInAt: checkIn.checkedInAt,
    feeling: checkIn.note,
    photos: checkIn.photos,
    rating: checkIn.rating ?? getTripMemory(tripId).stops[checkIn.visitId]?.rating ?? null,
  });
}

export async function removeStopCheckIn(tripId: string, visitId: string): Promise<void> {
  await deleteStopMemory(tripId, visitId);
}

export function clearTripCheckIns(tripId: string): void {
  clearTripMemory(tripId);
}

export function clearAllCheckIns(): void {
  clearAllTripMemories();
}

export function countTripCheckIns(tripId: string): number {
  return Object.keys(getTripCheckIns(tripId)).length;
}

export function formatCheckInTime(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [, m, d] = iso.split('-');
    return `${Number(m)}月${Number(d)}日`;
  }
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return '';
  const d = new Date(stamp);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}月${day}日 ${hh}:${mm}`;
}
