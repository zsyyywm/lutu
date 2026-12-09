import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const baseA = 'http://memory-a.test';
const baseB = 'http://memory-b.test';
const photo = 'data:image/jpeg;base64,/9j/AA==';
const bundle = await build({
  stdin: {contents: `
    export {hydrateTripMemory,hydrateTripMemories,clearTripMemoryCache} from './src/services/tripMemoryStore.ts';
    export {getTripMemory,getTripMemoryOverview,saveStopMemory,deleteStopMemory,saveTripSummaryMemory} from './src/utils/tripMemories.ts';
    export {getTripCheckIns,saveStopCheckIn} from './src/utils/checkins.ts';
    export {setCustomTripCover,restoreDefaultTripCover,getCustomTripCover,hasCustomTripCover,clearCustomTripCover,rememberTripCover,getTripAutoCover} from './src/utils/format.ts';
    export {setActiveDataMode,setApiBaseUrlOverride} from './src/config/env.ts';
  `, resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'ts'},
  define: {'import.meta.env': '{}'}, bundle: true, platform: 'node', format: 'esm', write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const clone = (value) => structuredClone(value);
const stop = (photos = []) => ({checkedIn: true, checkedInAt: '2026-12-10T09:30:00Z', feeling: '很放松', rating: 4, photos});
const summary = (photos = []) => ({completed: true, completedAt: '2026-12-10', mood: '松弛治愈', rating: 5, summary: '旅程总结', photos});
const empty = (tripId) => ({tripId, version: 0, stops: {}, summary: null, coverImageUrl: null, updatedAt: '2026-12-10T00:00:00Z'});

test('trip memories use backend persistence in real mode and preserve local demo records', {timeout: 10000}, async (t) => {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = new Map();
  Object.defineProperty(globalThis, 'window', {configurable: true, writable: true, value: {
    localStorage: {getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key)},
  }});
  t.after(() => {
    api.clearTripMemoryCache();
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete globalThis.window;
  });
  const persisted = new Map();
  let requests = [];
  let fault = null;
  let uploaded = 0;
  let pendingRead = null;
  const key = (base, tripId) => `${base}|${tripId}`;
  const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json'}});
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input, 'http://same-origin.test');
    assert.ok([baseA, baseB].includes(url.origin), 'only test backend origins may be requested');
    const method = options.method ?? 'GET';
    const body = options.body === undefined ? null : JSON.parse(options.body);
    requests.push({origin: url.origin, path: url.pathname, method, body});
    const match = url.pathname.match(/^\/api\/trips\/([^/]+)\/(memory|photos)(.*)$/);
    assert.ok(match, `unexpected request ${method} ${url.pathname}`);
    const [, tripId, resource, suffix] = match;
    if (fault === 'network') throw new Error('offline');
    if (fault === '404') return json({code: 'TRIP_NOT_FOUND', message: '行程不存在'}, 404);
    if (resource === 'photos') {
      if (fault === 'upload') return json({code: 'PHOTO_FAILED', message: '照片上传失败'}, 502);
      assert.equal(method, 'POST');
      assert.ok(body.dataUrl.startsWith('data:image/'));
      uploaded += 1;
      return json({id: `photo-${uploaded}`, url: `/api/trips/${tripId}/photos/photo-${uploaded}`, contentType: 'image/jpeg', sizeBytes: 4});
    }
    const record = persisted.get(key(url.origin, tripId));
    assert.ok(record, 'fixture trip must exist');
    if (method === 'GET') {
      if (pendingRead) return pendingRead;
      return json(record);
    }
    const expected = method === 'DELETE' ? Number(url.searchParams.get('expectedVersion')) : body.expectedVersion;
    if (fault === '409' || expected !== record.version) return json({code: 'VERSION_CONFLICT', message: '记忆版本冲突，修改未保存'}, 409);
    const next = clone(record);
    if (suffix.startsWith('/stops/')) {
      const visitId = decodeURIComponent(suffix.slice('/stops/'.length));
      if (method === 'DELETE') delete next.stops[visitId];
      else next.stops[visitId] = body.memory;
    } else if (suffix === '/summary') next.summary = body.summary;
    else if (suffix === '/cover') next.coverImageUrl = body.coverImageUrl;
    else assert.fail(`unexpected mutation suffix ${suffix}`);
    next.version += 1;
    persisted.set(key(url.origin, tripId), next);
    return json(next);
  });
  t.beforeEach(() => {
    api.clearTripMemoryCache();
    storage.clear();
    api.setActiveDataMode('real');
    api.setApiBaseUrlOverride(baseA);
    persisted.clear();
    for (const base of [baseA, baseB]) for (const id of ['trip-1', 'trip-2']) persisted.set(key(base, id), empty(id));
    requests = [];
    fault = null;
    uploaded = 0;
    pendingRead = null;
  });

  await t.test('batch hydration makes cards, check-ins, ratings and covers synchronously readable', async () => {
    const record = empty('trip-1');
    record.stops['visit-1'] = stop(['/api/trips/trip-1/photos/one']);
    record.summary = summary(['/api/trips/trip-1/photos/two']);
    record.coverImageUrl = '/api/trips/trip-1/photos/one';
    persisted.set(key(baseA, 'trip-1'), record);
    await api.hydrateTripMemories(['trip-1', 'trip-2']);
    assert.equal(requests.length, 2);
    assert.equal(api.getTripCheckIns('trip-1')['visit-1'].photos[0], `${baseA}/api/trips/trip-1/photos/one`);
    assert.equal(api.getTripMemoryOverview('trip-1').rating, 5);
    assert.equal(api.getTripMemoryOverview('trip-1').checkedInCount, 1);
    assert.equal(api.getTripMemoryOverview('trip-1').photoCount, 2);
    assert.equal(api.getCustomTripCover('trip-1'), `${baseA}/api/trips/trip-1/photos/one`);
    assert.equal(api.getTripMemory('trip-2').version, 0);
    const detached = api.getTripMemory('trip-1');
    detached.stops['visit-1'].feeling = '不能改变缓存';
    assert.equal(api.getTripMemory('trip-1').stops['visit-1'].feeling, '很放松');
  });

  await t.test('new data URLs upload once, existing URLs are reused and inputs stay unchanged', async () => {
    await api.hydrateTripMemory('trip-1');
    const draft = stop([photo, `${baseA}/api/trips/trip-1/photos/existing`]);
    const before = clone(draft);
    await api.saveStopMemory('trip-1', 'visit-1', draft);
    assert.equal(uploaded, 1);
    assert.deepEqual(draft, before);
    assert.deepEqual(persisted.get(key(baseA, 'trip-1')).stops['visit-1'].photos,
      ['/api/trips/trip-1/photos/photo-1', '/api/trips/trip-1/photos/existing']);
    assert.equal(api.getTripMemory('trip-1').version, 1);
  });

  await t.test('an unsaved check-in photo can become a cover before the check-in is saved', async () => {
    await api.hydrateTripMemory('trip-1');
    const cover = await api.setCustomTripCover('trip-1', photo);
    assert.equal(cover, `${baseA}/api/trips/trip-1/photos/photo-1`);
    assert.equal(api.hasCustomTripCover('trip-1'), true);
    await api.saveStopCheckIn('trip-1', {visitId: 'visit-1', checkedInAt: '2026-12-10T09:30:00Z', note: '未保存照片复用', photos: [photo]});
    assert.equal(uploaded, 1);
    assert.equal(api.getTripMemory('trip-1').version, 2);
  });

  await t.test('saving summary, deleting a stop and restoring a cover update cache only on success', async () => {
    await api.hydrateTripMemory('trip-1');
    await api.saveStopMemory('trip-1', 'visit-1', stop());
    await api.saveTripSummaryMemory('trip-1', summary([photo]));
    await api.setCustomTripCover('trip-1', photo);
    await api.deleteStopMemory('trip-1', 'visit-1');
    assert.deepEqual(api.getTripCheckIns('trip-1'), {});
    assert.equal(api.getTripMemoryOverview('trip-1').rating, 5);
    await api.restoreDefaultTripCover('trip-1');
    assert.equal(api.getCustomTripCover('trip-1'), null);
    const count = requests.length;
    api.clearCustomTripCover('trip-1');
    assert.equal(requests.length, count, 'delete-trip cleanup must not write to the deleted trip');
  });

  await t.test('network and missing-trip read failures never fall back to local or demo records', async () => {
    const local = {['trip-1']: {...empty('trip-1'), stops: {'local-only': stop()}}};
    storage.set('lvtu.trip_memories.v2', JSON.stringify(local));
    const before = storage.get('lvtu.trip_memories.v2');
    for (const failure of ['network', '404']) {
      fault = failure;
      await assert.rejects(api.hydrateTripMemory('trip-1'));
      assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
      assert.throws(() => api.getCustomTripCover('trip-1'), /尚未成功加载/);
      assert.equal(storage.get('lvtu.trip_memories.v2'), before);
    }
  });

  await t.test('409 and network write failures retain the server cache and the editing payload', async () => {
    await api.hydrateTripMemory('trip-1');
    const initial = api.getTripMemory('trip-1');
    const draft = summary();
    const before = clone(draft);
    for (const failure of ['409', 'network']) {
      fault = failure;
      await assert.rejects(api.saveTripSummaryMemory('trip-1', draft));
      await assert.rejects(api.saveStopMemory('trip-1', 'visit-1', stop()));
      await assert.rejects(api.deleteStopMemory('trip-1', 'visit-1'));
      await assert.rejects(api.restoreDefaultTripCover('trip-1'));
      assert.deepEqual(api.getTripMemory('trip-1'), initial);
      assert.deepEqual(draft, before);
    }
  });

  await t.test('photo upload failure leaves the draft and record unchanged without a memory mutation', async () => {
    await api.hydrateTripMemory('trip-1');
    const initial = api.getTripMemory('trip-1');
    const draft = stop([photo]);
    const before = clone(draft);
    fault = 'upload';
    await assert.rejects(api.saveStopMemory('trip-1', 'visit-1', draft), /照片上传失败/);
    await assert.rejects(api.setCustomTripCover('trip-1', photo), /照片上传失败/);
    assert.deepEqual(api.getTripMemory('trip-1'), initial);
    assert.deepEqual(draft, before);
    assert.equal(requests.filter((item) => item.path.includes('/memory') && item.method !== 'GET').length, 0);
  });

  await t.test('demo and different API bases are isolated and legacy local data is preserved', async () => {
    storage.set('lvtu.trip_memories.v1', 'legacy untouched');
    api.setActiveDataMode('demo');
    await api.saveStopMemory('trip-1', 'local-stop', stop([photo]));
    await api.setCustomTripCover('trip-1', photo);
    const localMemories = storage.get('lvtu.trip_memories.v2');
    const localCover = storage.get('lvtu.trip_custom_covers.v1');
    assert.ok(localCover);
    assert.equal(requests.length, 0);
    api.setActiveDataMode('real');
    api.clearTripMemoryCache();
    assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
    await api.hydrateTripMemory('trip-1');
    await api.saveStopMemory('trip-1', 'remote-stop', stop());
    api.setApiBaseUrlOverride(baseB);
    assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
    await api.hydrateTripMemory('trip-1');
    assert.deepEqual(api.getTripMemory('trip-1').stops, {});
    api.setApiBaseUrlOverride(baseA);
    assert.ok(api.getTripMemory('trip-1').stops['remote-stop']);
    assert.equal(storage.get('lvtu.trip_memories.v2'), localMemories);
    assert.equal(storage.get('lvtu.trip_custom_covers.v1'), localCover);
    api.setActiveDataMode('demo');
    api.clearTripMemoryCache();
    assert.ok(api.getTripMemory('trip-1').stops['local-stop']);
    assert.equal(api.getCustomTripCover('trip-1'), photo);
    assert.equal(storage.get('lvtu.trip_memories.v1'), 'legacy untouched');
  });

  await t.test('clearing memory cache then rehydrating restores persisted photos, summary, cover and rating', async () => {
    await api.hydrateTripMemory('trip-1');
    await api.saveStopMemory('trip-1', 'visit-1', stop([photo]));
    await api.saveTripSummaryMemory('trip-1', summary([photo]));
    await api.setCustomTripCover('trip-1', photo);
    const before = api.getTripMemory('trip-1');
    api.clearTripMemoryCache();
    assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
    await api.hydrateTripMemory('trip-1');
    assert.deepEqual(api.getTripMemory('trip-1'), before);
    assert.equal(uploaded, 1);
    assert.equal(storage.has('lvtu.trip_memories.v2'), false, 'real data must not be shadow-written into legacy local storage');
  });

  await t.test('a pending read cannot repopulate a cache cleared by mode switching', async () => {
    let release;
    pendingRead = new Promise((resolve) => {release = resolve;});
    const reading = api.hydrateTripMemory('trip-1');
    api.setActiveDataMode('demo');
    api.clearTripMemoryCache();
    release(json(empty('trip-1')));
    await assert.rejects(reading, /数据源已切换/);
    api.setActiveDataMode('real');
    assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
  });

  await t.test('a slow refresh cannot replace a successfully saved newer memory version', async () => {
    await api.hydrateTripMemory('trip-1');
    let release;
    pendingRead = new Promise((resolve) => {release = resolve;});
    const reading = api.hydrateTripMemory('trip-1');
    await api.saveTripSummaryMemory('trip-1', summary());
    release(json(empty('trip-1')));
    await reading;
    assert.equal(api.getTripMemory('trip-1').version, 1);
    assert.equal(api.getTripMemoryOverview('trip-1').summaryText, '旅程总结');
  });

  await t.test('delete-trip cleanup also invalidates a pending memory response', async () => {
    let release;
    pendingRead = new Promise((resolve) => {release = resolve;});
    const reading = api.hydrateTripMemory('trip-1');
    api.clearCustomTripCover('trip-1');
    release(json(empty('trip-1')));
    await assert.rejects(reading, /数据源已切换/);
    assert.throws(() => api.getTripMemory('trip-1'), /尚未成功加载/);
  });
});
