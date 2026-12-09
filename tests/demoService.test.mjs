import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const frontendDir = fileURLToPath(new URL('../', import.meta.url));

function seedSuccessfulTask(api) {
  const now = '2026-12-10T00:00:00.000Z';
  const plan = {
    title: '待审阅方案', city: '昆明', cities: ['昆明'],
    startDate: '2026-12-10', endDate: '2026-12-10',
    budget: 0, budgetSpecified: false, estimatedCost: 0, summary: null,
    days: [{date: '2026-12-10', title: '第一天', stops: [], hotels: [], meals: [], routes: []}],
    sources: [], warnings: [], weather: [], budgetItems: [],
  };
  const task = {
    id: 'task-save-fixture', status: 'SUCCEEDED', stage: 'ROUTES',
    request: {mode: 'AUTO', city: '昆明', startDate: plan.startDate, endDate: plan.endDate,
      budget: 0, preferences: null, notes: []},
    result: structuredClone(plan), suggestionId: null, target: null,
    errorCode: null, errorMessage: null, createdAt: now, updatedAt: now,
  };
  const events = [
    {id: 101, taskId: task.id, type: 'stage', stage: 'SEARCH', message: '开始检索', data: {}, createdAt: now},
    {id: 102, taskId: task.id, type: 'result', stage: 'ROUTES', message: '生成完成', data: {}, createdAt: now},
  ];
  // TypeScript private fields compile to ordinary properties. Seed the completed
  // record directly so this test exercises saving without waiting for demo agents.
  api.tasks.set(task.id, {
    task, rawInput: {city: '昆明'}, events, listeners: new Set(),
    timers: [], done: true, inSuggestionDelivery: false,
  });
  return {task, plan, events};
}

test('demo task results preserve their formal trip binding offline', {timeout: 10000}, async (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = new Map();
  const timers = new Set();
  Object.defineProperty(globalThis, 'window', {configurable: true, writable: true, value: {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    setTimeout: (callback, milliseconds) => {
      const handle = setTimeout(() => {timers.delete(handle); callback();}, Math.min(milliseconds, 1));
      timers.add(handle);
      return handle;
    },
    clearTimeout: (handle) => {timers.delete(handle); clearTimeout(handle);},
  }});
  t.after(() => {
    for (const handle of timers) clearTimeout(handle);
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  });
  const blockedFetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected external request in offline demo tests');
  });
  const bundle = await build({
    stdin: {contents: "export {demoEngine} from './src/demo/demoService.ts';", resolveDir: frontendDir, loader: 'ts'},
    bundle: true, platform: 'node', format: 'esm', write: false,
  });
  const {demoEngine: api} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  t.beforeEach(() => api.resetDemoData());
  t.after(() => api.resetDemoData());

  await t.test('trip summaries preserve explicit multi-city destinations', async () => {
    const {plan} = seedSuccessfulTask(api);
    const created = await api.createTrip({...plan, cities: ['昆明', '大理']});
    const summary = (await api.listTrips()).find(item => item.id === created.id);
    assert.deepEqual(summary.cities, ['昆明', '大理']);
  });

  await t.test('saves the reviewed plan and records its task binding', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    assert.deepEqual(await api.getSavedTaskTrip(task.id), {taskId: task.id, tripId: null, deleted: false});
    const trip = await api.saveTaskResult(task.id, {...plan, title: '审阅后的编辑稿'});
    assert.equal(trip.plan.title, '审阅后的编辑稿');
    assert.equal(task.result.title, '待审阅方案');
    assert.deepEqual(await api.getSavedTaskTrip(task.id), {taskId: task.id, tripId: trip.id, deleted: false});
  });

  await t.test('concurrent saves create exactly one formal trip', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    const [first, second] = await Promise.all([
      api.saveTaskResult(task.id, plan), api.saveTaskResult(task.id, plan),
    ]);
    assert.equal(first.id, second.id);
    assert.equal((await api.listTrips()).length, 1);
  });

  await t.test('a repeated save returns the latest edited formal version', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    const first = await api.saveTaskResult(task.id, plan);
    const latest = await api.updateTrip(first.id, first.version, {...first.plan, title: '正式行程后续编辑'});
    const retry = await api.saveTaskResult(task.id, plan);
    assert.deepEqual(retry, latest);
    assert.equal((await api.listTrips()).length, 1);
  });

  await t.test('deletion preserves the binding and prevents silent recreation', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    const trip = await api.saveTaskResult(task.id, plan);
    await api.deleteTrip(trip.id, trip.version);
    assert.deepEqual(await api.getSavedTaskTrip(task.id), {taskId: task.id, tripId: trip.id, deleted: true});
    await assert.rejects(api.saveTaskResult(task.id, plan), (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /已删除.*不会自动重新创建/);
      return true;
    });
    assert.equal((await api.listTrips()).length, 0);
  });

  await t.test('manual creation remains independent from task result saving', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    const saved = await api.saveTaskResult(task.id, plan);
    const manual = await api.createTrip(plan);
    assert.notEqual(manual.id, saved.id);
    assert.equal((await api.listTrips()).length, 2);
    assert.equal((await api.getSavedTaskTrip(task.id)).tripId, saved.id);
  });

  await t.test('reset clears trips, tasks, bindings and persisted workspace data', async () => {
    const {task, plan} = seedSuccessfulTask(api);
    await api.saveTaskResult(task.id, plan);
    assert.ok(storage.size > 0);
    api.resetDemoData();
    assert.equal(api.taskTrips.size, 0);
    assert.equal((await api.listTrips()).length, 0);
    assert.equal((await api.listTasks()).length, 0);
    assert.equal(storage.size, 0);
    await assert.rejects(api.getSavedTaskTrip(task.id), (error) => error.status === 404);
  });

  await t.test('completed tasks replay history after the cursor and close once', async () => {
    const {task, events} = seedSuccessfulTask(api);
    const seen = [];
    let completed = 0;
    let unsubscribe;
    try {
      await new Promise((resolve) => {
        unsubscribe = api.subscribeTask(task.id, (event) => seen.push(event), () => {
          completed += 1;
          resolve();
        }, undefined, 101);
      });
      assert.deepEqual(seen, [events[1]]);
      assert.equal(completed, 1);
      assert.equal((await api.getTask(task.id)).status, 'SUCCEEDED');
    } finally {
      unsubscribe?.();
    }
  });

  await t.test('reload restores formal edits, tasks, bindings and replayable terminal events', async () => {
    const {task,plan,events}=seedSuccessfulTask(api);
    const first=await api.saveTaskResult(task.id,plan);
    const edited=await api.updateTrip(first.id,first.version,{...first.plan,title:'刷新前正式编辑'});
    const fresh=new api.constructor();
    assert.equal((await fresh.listTasks())[0].status,'SUCCEEDED');
    assert.deepEqual(await fresh.getTaskInput(task.id),{city:'昆明'});
    assert.deepEqual(await fresh.getSavedTaskTrip(task.id),{taskId:task.id,tripId:first.id,deleted:false});
    assert.deepEqual(await fresh.saveTaskResult(task.id,plan),edited);
    assert.equal((await fresh.listTrips()).length,1);
    const seen=[];
    await new Promise(resolve=>fresh.subscribeTask(task.id,event=>seen.push(event),resolve,undefined,101));
    assert.deepEqual(seen,[events[1]]);
  });

  await t.test('reload keeps a deleted binding and never silently recreates the trip', async () => {
    const {task,plan}=seedSuccessfulTask(api);
    const first=await api.saveTaskResult(task.id,plan);
    await api.deleteTrip(first.id,first.version);
    const fresh=new api.constructor();
    assert.equal((await fresh.getSavedTaskTrip(task.id)).deleted,true);
    await assert.rejects(fresh.saveTaskResult(task.id,plan),error=>error.status===409);
    assert.equal((await fresh.listTrips()).length,0);
  });

  await t.test('reload interrupts unfinished work, preserving its input and history without restarting agents', async () => {
    const {task,events}=seedSuccessfulTask(api);
    task.status='RUNNING';task.result=null;
    api.tasks.get(task.id).done=false;
    api.persistWorkspace();
    const fresh=new api.constructor();
    const restored=await fresh.getTask(task.id);
    assert.equal(restored.status,'INTERRUPTED');assert.equal(restored.errorCode,'WORKSPACE_RELOADED');
    assert.deepEqual(await fresh.getTaskInput(task.id),{city:'昆明'});
    assert.deepEqual(fresh.tasks.get(task.id).timers,[]);
    assert.equal(fresh.tasks.get(task.id).events.length,events.length+1);
    assert.equal(fresh.tasks.get(task.id).events.at(-1).type,'error');
    const again=new api.constructor();
    assert.equal(again.tasks.get(task.id).events.length,events.length+1);
  });

  await t.test('invalid suggestion application preserves the formal version and PENDING suggestion', async () => {
    const {plan}=seedSuccessfulTask(api);
    const formal=await api.createTrip(plan);
    const stop=(id,time)=>({id,poiId:id,name:id,address:null,longitude:102.7,latitude:25,arrivalTime:time,stayMinutes:60,category:'ATTRACTION',notes:null,imageUrls:[]});
    const proposed=structuredClone(plan);
    proposed.days[0].stops=[stop('a','18:00'),stop('b','17:00')];
    api.suggestions.set('invalid-suggestion',{id:'invalid-suggestion',tripId:formal.id,baseVersion:formal.version,before:plan,proposed,status:'PENDING'});
    await assert.rejects(api.applySuggestion(formal.id,'invalid-suggestion'),error=>error.status===400&&error.code==='INVALID_PLAN');
    assert.deepEqual(await api.getTrip(formal.id),formal);
    assert.equal(api.suggestions.get('invalid-suggestion').status,'PENDING');
    await assert.rejects(api.createTrip(proposed),error=>error.status===400);
    await assert.rejects(api.updateTrip(formal.id,formal.version,proposed),error=>error.status===400);
    const seeded=seedSuccessfulTask(api);
    await assert.rejects(api.saveTaskResult(seeded.task.id,proposed),error=>error.status===400);
    assert.equal((await api.getSavedTaskTrip(seeded.task.id)).tripId,null);
    assert.equal((await api.listTrips()).length,1);
  });

  await t.test('known travel-time warnings remain reviewable instead of becoming hard save errors', async () => {
    const {plan}=seedSuccessfulTask(api);
    const stop=(id,time)=>({id,poiId:id,name:id,address:null,longitude:102.7,latitude:25,arrivalTime:time,stayMinutes:60,category:'ATTRACTION',notes:null,imageUrls:[]});
    plan.days[0].stops=[stop('a','09:00'),stop('b','10:05')];
    plan.days[0].routes=[{fromVisitId:'a',toVisitId:'b',mode:'WALKING',distanceMeters:5000,durationSeconds:3600,polylines:['102.7,25;102.71,25.01'],status:'AVAILABLE',message:null}];
    const saved=await api.createTrip(plan);
    assert.equal(saved.version,0);
  });

  assert.equal(blockedFetch.mock.callCount(), 0, 'offline tests must never attempt a provider request');
});
