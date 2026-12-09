import { createTravelApi } from '../sdk/index.js';
import { getActiveDataMode, getApiBaseUrl } from '../config/env.js';
import type { StopMemory, TripMemoryRecord, TripSummaryMemory } from '../utils/tripMemories.js';

type ServerRecord = TripMemoryRecord & { version: number; coverImageUrl: string | null };
const records = new Map<string, ServerRecord>();
const autoCovers = new Map<string, string>();
const uploadedPhotos = new Map<string, Map<string, string>>();
const tripGenerations = new Map<string, number>();
let generation = 0;
const copy = <T,>(value: T): T => structuredClone(value);

export const usesRemoteTripMemory = () => getActiveDataMode() === 'real';
const cacheKey = (tripId: string, base = getApiBaseUrl()) => JSON.stringify([base, tripId]);

function context(tripId: string) {
  if (!usesRemoteTripMemory()) throw new Error('当前不是后端记忆模式');
  const base = getApiBaseUrl();
  const key = cacheKey(tripId, base);
  return { tripId, base, generation, key, tripGeneration: tripGenerations.get(key) ?? 0, api: createTravelApi(base) };
}

function assertCurrent(ctx: ReturnType<typeof context>) {
  if (generation !== ctx.generation || (tripGenerations.get(ctx.key) ?? 0) !== ctx.tripGeneration
    || !usesRemoteTripMemory() || getApiBaseUrl() !== ctx.base) {
    throw new Error('数据源已切换，请重新打开行程后操作；未将结果写入当前页面');
  }
}

function commit(ctx: ReturnType<typeof context>, record: ServerRecord) {
  assertCurrent(ctx);
  const current = records.get(ctx.key);
  if (current && current.version > record.version) return copy(current);
  records.set(ctx.key, copy(record));
  return copy(record);
}

export function readRemoteTripMemory(tripId: string): ServerRecord {
  const record = records.get(cacheKey(tripId));
  if (!record) throw new Error('行程记忆尚未成功加载，请重新打开行程；不会使用浏览器本地记录替代');
  return copy(record);
}

export async function hydrateTripMemory(tripId: string): Promise<void> {
  if (!usesRemoteTripMemory()) return;
  const ctx = context(tripId);
  commit(ctx, await ctx.api.getTripMemory(tripId));
}

export async function hydrateTripMemories(tripIds: string[]): Promise<void> {
  await Promise.all(tripIds.map(hydrateTripMemory));
}

export function clearTripMemoryCache(tripId?: string) {
  if (tripId === undefined) {
    generation += 1;
    records.clear();
    autoCovers.clear();
    uploadedPhotos.clear();
    tripGenerations.clear();
  } else {
    const key = cacheKey(tripId);
    tripGenerations.set(key, (tripGenerations.get(key) ?? 0) + 1);
    records.delete(key);
    autoCovers.delete(key);
    uploadedPhotos.delete(key);
  }
}

export function rememberRemoteAutoCover(tripId: string, url: string | null) {
  if (url) autoCovers.set(cacheKey(tripId), url);
  else autoCovers.delete(cacheKey(tripId));
}

export function getRemoteAutoCover(tripId: string): string | null {
  return autoCovers.get(cacheKey(tripId)) ?? null;
}

async function uploadPhoto(ctx: ReturnType<typeof context>, photo: string): Promise<string> {
  if (!photo.startsWith('data:')) return photo;
  const cached = uploadedPhotos.get(ctx.key)?.get(photo);
  if (cached) return cached;
  const result = await ctx.api.uploadTripPhoto(ctx.tripId, photo);
  assertCurrent(ctx);
  const photos = uploadedPhotos.get(ctx.key) ?? new Map<string, string>();
  photos.set(photo, result.url);
  uploadedPhotos.set(ctx.key, photos);
  return result.url;
}

export async function saveRemoteStopMemory(tripId: string, visitId: string, memory: StopMemory) {
  const ctx = context(tripId), current = readRemoteTripMemory(tripId);
  const submitted = copy(memory);
  submitted.photos = await Promise.all(submitted.photos.map((photo) => uploadPhoto(ctx, photo)));
  assertCurrent(ctx);
  return commit(ctx, await ctx.api.saveStopMemory(tripId, visitId, current.version, submitted));
}

export async function deleteRemoteStopMemory(tripId: string, visitId: string) {
  const ctx = context(tripId), current = readRemoteTripMemory(tripId);
  return commit(ctx, await ctx.api.deleteStopMemory(tripId, visitId, current.version));
}

export async function saveRemoteTripSummary(tripId: string, summary: TripSummaryMemory) {
  const ctx = context(tripId), current = readRemoteTripMemory(tripId);
  const submitted = copy(summary);
  submitted.photos = await Promise.all(submitted.photos.map((photo) => uploadPhoto(ctx, photo)));
  assertCurrent(ctx);
  return commit(ctx, await ctx.api.saveTripSummaryMemory(tripId, current.version, submitted));
}

export async function saveRemoteTripCover(tripId: string, photo: string | null): Promise<string | null> {
  const ctx = context(tripId), current = readRemoteTripMemory(tripId);
  const url = photo === null ? null : await uploadPhoto(ctx, photo);
  assertCurrent(ctx);
  return commit(ctx, await ctx.api.saveTripCover(tripId, current.version, url)).coverImageUrl;
}
