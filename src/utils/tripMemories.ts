export interface StopMemory {
  checkedIn: boolean;
  checkedInAt: string; // YYYY-MM-DD
  feeling: string;
  rating?: number | null; // 1-5
  photos: string[]; // 压缩后的本地 JPEG dataURL 或图片路径
}

export interface TripSummaryMemory {
  completed: boolean;
  completedAt: string; // YYYY-MM-DD
  mood?: string | null;
  rating?: number | null; // 1-5
  summary: string;
  photos: string[];
}

export interface TripMemoryRecord {
  tripId: string;
  stops: Record<string, StopMemory>;
  version?: number;
  summary?: TripSummaryMemory | null;
  coverImageUrl?: string | null;
  updatedAt: string;
}

const TRIP_MEMORIES_KEY = 'lvtu.trip_memories.v2';
import {getLocalIsoDate} from './localDate.js';

export const TRIP_MOOD_OPTIONS = [
  '松弛治愈',
  '风花雪月',
  '烟火满足',
  '惊艳难忘',
  '人文厚重',
  '意犹未尽',
];

function readAllMemories(): Record<string, TripMemoryRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TRIP_MEMORIES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TripMemoryRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeAllMemories(map: Record<string, TripMemoryRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRIP_MEMORIES_KEY, JSON.stringify(map));
  } catch {
    throw new Error('本地存储空间不足，请减少单次上传照片数量或清理旧记忆照片');
  }
}

export function getTripMemory(tripId: string): TripMemoryRecord {
  if (usesRemoteTripMemory()) return readRemoteTripMemory(tripId);
  const all = readAllMemories();
  return (
    all[tripId] ?? {
      tripId,
      stops: {},
      updatedAt: new Date().toISOString(),
    }
  );
}

export async function saveStopMemory(tripId: string, stopId: string, memory: StopMemory): Promise<TripMemoryRecord> {
  if (usesRemoteTripMemory()) return saveRemoteStopMemory(tripId, stopId, memory);
  const all = readAllMemories();
  const current = all[tripId] ?? {
    tripId,
    stops: {},
    updatedAt: new Date().toISOString(),
  };
  const next: TripMemoryRecord = {
    ...current,
    stops: {
      ...current.stops,
      [stopId]: memory,
    },
    updatedAt: new Date().toISOString(),
  };
  all[tripId] = next;
  writeAllMemories(all);
  return next;
}

export async function deleteStopMemory(tripId: string, stopId: string): Promise<TripMemoryRecord> {
  if (usesRemoteTripMemory()) return deleteRemoteStopMemory(tripId, stopId);
  const all = readAllMemories();
  const current = all[tripId];
  if (!current) {
    return { tripId, stops: {}, updatedAt: new Date().toISOString() };
  }
  const nextStops = { ...current.stops };
  delete nextStops[stopId];
  const next: TripMemoryRecord = {
    ...current,
    stops: nextStops,
    updatedAt: new Date().toISOString(),
  };
  all[tripId] = next;
  writeAllMemories(all);
  return next;
}

export async function saveTripSummaryMemory(
  tripId: string,
  summary: TripSummaryMemory,
): Promise<TripMemoryRecord> {
  if (usesRemoteTripMemory()) return saveRemoteTripSummary(tripId, summary);
  const all = readAllMemories();
  const current = all[tripId] ?? {
    tripId,
    stops: {},
    updatedAt: new Date().toISOString(),
  };
  const next: TripMemoryRecord = {
    ...current,
    summary,
    updatedAt: new Date().toISOString(),
  };
  all[tripId] = next;
  writeAllMemories(all);
  return next;
}

/** Toggle whole-trip check-in without replacing its existing summary, photos or stop memories. */
export async function setTripCompleted(tripId:string,completed:boolean):Promise<TripMemoryRecord> {
  const record=getTripMemory(tripId);
  if(Boolean(record.summary?.completed)===completed)return record;
  const summary:TripSummaryMemory={
    ...(record.summary??{summary:'',photos:[],mood:null,rating:null}),
    completed,
    completedAt:completed?(record.summary?.completedAt||getLocalIsoDate()):'',
  };
  return saveTripSummaryMemory(tripId,summary);
}

export function clearTripMemory(tripId: string): void {
  if (usesRemoteTripMemory()) { clearTripMemoryCache(tripId); return; }
  if (typeof window === 'undefined') return;
  const all = readAllMemories();
  if (tripId in all) {
    delete all[tripId];
    try {
      window.localStorage.setItem(TRIP_MEMORIES_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }
}

export function clearAllTripMemories(): void {
  if (usesRemoteTripMemory()) { clearTripMemoryCache(); return; }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TRIP_MEMORIES_KEY);
  } catch {
    // ignore
  }
}

export interface TripMemoryOverview {
  checkedInCount: number;
  photoCount: number;
  completed: boolean;
  mood?: string;
  rating?: number;
  summaryText: string;
  previewPhoto: string | null;
}

export function getTripMemoryOverview(tripId: string): TripMemoryOverview {
  const record = getTripMemory(tripId);
  const stopList = Object.values(record.stops);
  const checkedInStops = stopList.filter((s) => s.checkedIn);
  const stopPhotos = stopList.flatMap((s) => s.photos ?? []);
  const summaryPhotos = record.summary?.photos ?? [];

  // 如果尚未写整程总结，自动摘录最新一条景点感受作为地球悬停摘要
  const latestFeeling =
    checkedInStops.find((s) => s.feeling.trim())?.feeling.trim() ??
    stopList.find((s) => s.feeling.trim())?.feeling.trim() ??
    '';

  return {
    checkedInCount: checkedInStops.length,
    photoCount: stopPhotos.length + summaryPhotos.length,
    completed: Boolean(record.summary?.completed),
    mood: record.summary?.mood ?? undefined,
    rating: record.summary?.rating ?? undefined,
    summaryText: record.summary?.summary?.trim() || latestFeeling,
    previewPhoto: summaryPhotos[0] ?? stopPhotos[0] ?? null,
  };
}
import {
  clearTripMemoryCache, deleteRemoteStopMemory, readRemoteTripMemory,
  saveRemoteStopMemory, saveRemoteTripSummary, usesRemoteTripMemory,
} from '../services/tripMemoryStore.js';

