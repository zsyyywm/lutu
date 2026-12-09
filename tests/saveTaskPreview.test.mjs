import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const bundle = await build({
  stdin: {contents: "export {saveTaskPreview} from './src/services/saveTaskPreview.ts';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'ts'},
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const {saveTaskPreview} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

function planFixture() {
  return {
    title: '审阅后的昆明行程', city: '昆明', startDate: '2026-12-10', endDate: '2026-12-10',
    budget: 1000, estimatedCost: 0, summary: null, sources: [], warnings: [],
    days: [{date: '2026-12-10', title: null,
      stops: [{id: 'visit-1', poiId: 'poi-1', name: '翠湖公园', address: null,
        longitude: 102.7, latitude: 25.04, arrivalTime: '09:00', stayMinutes: 60,
        category: null, notes: null, imageUrls: []}],
      hotels: [{id: 'hotel-1', name: '酒店', address: null, longitude: 102.71, latitude: 25.05,
        city: '昆明', adcode: null, type: null, imageUrls: [], source: 'AMAP'}],
      meals: [], routes: [],
    }],
  };
}

function tripFixture(plan, version = 0) {
  return {id: 'saved-trip', version, plan: structuredClone(plan),
    createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z'};
}

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

function assertDraftConflict(error) {
  assert.equal(error.constructor, Error, 'draft conflicts must not trigger the saved-trip ApiError 409 panel');
  assert.equal(error.status, undefined);
  assert.match(error.message, /此任务已保存.*当前修改尚未保存.*草稿已保留.*返回任务页核对正式行程/);
  return true;
}

test('identical payload retries return the existing trip successfully', async () => {
  const draft = freeze(planFixture());
  const before = structuredClone(draft);
  const saved = tripFixture(draft);
  let calls = 0;
  const api = {saveTaskResult: async (taskId, submitted) => {
    assert.equal(taskId, 'task-1');
    assert.notEqual(submitted, draft);
    assert.equal(submitted.title, draft.title);
    calls += 1;
    return saved;
  }};
  assert.equal(await saveTaskPreview(api, 'task-1', draft), saved);
  assert.equal(await saveTaskPreview(api, 'task-1', draft), saved);
  assert.equal(calls, 2);
  assert.deepEqual(draft, before);
});

test('a different window draft is rejected without modifying either plan', async () => {
  const saved = freeze(tripFixture(planFixture()));
  const draft = freeze({...planFixture(), title: '另一个窗口尚未保存的修改'});
  const beforeDraft = structuredClone(draft);
  const beforeSaved = structuredClone(saved);
  await assert.rejects(saveTaskPreview({saveTaskResult: async () => saved}, 'task-1', draft), assertDraftConflict);
  assert.deepEqual(draft, beforeDraft);
  assert.deepEqual(saved, beforeSaved);
});

test('a later formal trip edit is rejected rather than discarding the preview', async () => {
  const draft = freeze(planFixture());
  const laterPlan = planFixture();
  laterPlan.days[0].stops[0].notes = '正式行程已经另行编辑';
  const latest = freeze(tripFixture(laterPlan, 2));
  const before = structuredClone(draft);
  await assert.rejects(saveTaskPreview({saveTaskResult: async () => latest}, 'task-1', draft), assertDraftConflict);
  assert.deepEqual(draft, before);
  assert.equal(latest.version, 2);
});

test('default fields and nullable response properties do not create false draft conflicts', async () => {
  const draft = freeze(planFixture());
  const serverPlan = planFixture();
  Object.assign(serverPlan, {weather: [], budgetItems: [], budgetSpecified: true, cities: ['昆明']});
  Object.assign(serverPlan.days[0], {title: '', city: null, transferDay: false,
    transferInfo: null, transportation: null, accommodation: null, hotel: null, mealPlans: []});
  Object.assign(serverPlan.days[0].hotels[0], {rating: null, costHint: null, distanceMeters: null});
  const saved = freeze(tripFixture(serverPlan));
  assert.equal(await saveTaskPreview({saveTaskResult: async () => saved}, 'task-1', draft), saved);
});
