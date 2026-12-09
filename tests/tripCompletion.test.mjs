import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const bundle=await build({stdin:{contents:`
  export {setTripCompleted,getTripMemory,getTripMemoryOverview,saveTripSummaryMemory,saveStopMemory} from './src/utils/tripMemories.ts';
  export {hydrateTripMemory,clearTripMemoryCache} from './src/services/tripMemoryStore.ts';
  export {setActiveDataMode,setApiBaseUrlOverride} from './src/config/env.ts';
  export {aggregateFootprintCities} from './src/utils/footprintAggregation.ts';
`,resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'ts'},define:{'import.meta.env':'{}'},bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const empty=id=>({tripId:id,version:0,stops:{},summary:null,coverImageUrl:null,updatedAt:'2026-12-08T00:00:00Z'});
const trip=(id,cities)=>({id,title:id,city:cities[0],cities,startDate:'2026-12-01',endDate:'2026-12-02'});
const overview=(completed,checkedInCount=0,photoCount=0,previewPhoto=null)=>({completed,checkedInCount,photoCount,previewPhoto,summaryText:''});

test('city lighting aggregates every trip while stop check-ins and photos stay independent',()=>{
  const memories={a:overview(false,2,3),b:overview(true,1,4,'second-trip-photo'),c:overview(false,7,2)};
  const cities=api.aggregateFootprintCities([trip('a',['昆明']),trip('b',['昆明市','大理']),trip('c',['杭州','未知目的地'])],id=>memories[id]);
  const kunming=cities.find(city=>city.city==='昆明');
  assert.equal(kunming.memory.completed,true);assert.equal(kunming.primaryTrip.id,'b');
  assert.equal(kunming.memory.checkedInCount,3);assert.equal(kunming.memory.photoCount,7);assert.equal(kunming.memory.previewPhoto,'second-trip-photo');
  assert.equal(cities.find(city=>city.city==='大理').memory.completed,true);
  assert.equal(cities.find(city=>city.city==='杭州').memory.completed,false,'景点打卡并不自动点亮城市');
  assert.equal(cities.find(city=>city.city==='未知目的地').coordinate,null);
  memories.b.completed=false;
  assert.equal(api.aggregateFootprintCities([trip('a',['昆明']),trip('b',['昆明'])],id=>memories[id])[0].memory.completed,false);
});

test('whole-trip completion preserves records and obeys backend failures',async t=>{
  const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window');const storage=new Map();
  Object.defineProperty(globalThis,'window',{configurable:true,writable:true,value:{localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)}}});
  t.after(()=>{api.clearTripMemoryCache();if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else delete globalThis.window;});
  let record=empty('trip');let fault=null;const requests=[];
  const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  t.mock.method(globalThis,'fetch',async(input,options={})=>{
    const url=new URL(input);assert.equal(url.origin,'http://completion.test');
    const method=options.method??'GET';requests.push({method,path:url.pathname,body:options.body?JSON.parse(options.body):null});
    if(fault==='network')throw new Error('保存时断网');
    if(method==='GET')return response(record);
    assert.equal(url.pathname,'/api/trips/trip/memory/summary');
    const body=JSON.parse(options.body);
    if(fault==='409'||body.expectedVersion!==record.version)return response({code:'VERSION_CONFLICT',message:'记忆版本冲突，修改未保存'},409);
    record={...record,version:record.version+1,summary:body.summary};return response(record);
  });
  t.beforeEach(()=>{storage.clear();requests.length=0;fault=null;record=empty('trip');api.clearTripMemoryCache();api.setActiveDataMode('real');api.setApiBaseUrlOverride('http://completion.test');});

  await t.test('an existing summary keeps text, photos, mood, rating, stop records and cover',async()=>{
    record={...record,version:4,coverImageUrl:'/api/trips/trip/photos/cover',stops:{s:{checkedIn:true,checkedInAt:'2026-12-01',feeling:'保留随记',rating:4,photos:['/api/trips/trip/photos/stop']}},summary:{completed:false,completedAt:'',summary:'保留总结',mood:'开心',rating:5,photos:['/api/trips/trip/photos/summary']}};
    const before=structuredClone(record);await api.hydrateTripMemory('trip');
    await api.setTripCompleted('trip',true);
    assert.equal(record.summary.completed,true);assert.match(record.summary.completedAt,/^\d{4}-\d{2}-\d{2}$/);
    for(const key of ['summary','mood','rating','photos'])assert.deepEqual(record.summary[key],before.summary[key]);
    assert.deepEqual(record.stops,before.stops);assert.equal(record.coverImageUrl,before.coverImageUrl);
    assert.equal(requests.at(-1).body.expectedVersion,4);
    const savedCount=requests.length;await api.setTripCompleted('trip',true);assert.equal(requests.length,savedCount);
    await api.setTripCompleted('trip',false);assert.equal(record.summary.completed,false);assert.equal(record.summary.completedAt,'');assert.equal(record.summary.summary,'保留总结');
  });
  await t.test('a trip without a summary can be checked in without inventing a review',async()=>{
    await api.hydrateTripMemory('trip');await api.setTripCompleted('trip',true);
    assert.equal(record.summary.summary,'');assert.deepEqual(record.summary.photos,[]);assert.equal(record.summary.rating,null);
  });
  await t.test('an unloaded record fails before writing an empty replacement',async()=>{
    await assert.rejects(api.setTripCompleted('trip',true),/尚未成功加载/);assert.equal(requests.length,0);assert.equal(record.summary,null);
  });
  await t.test('409 and network errors retain the original visible completion and summary',async()=>{
    record.summary={completed:false,completedAt:'',summary:'原总结',photos:[],rating:3,mood:'平静'};
    await api.hydrateTripMemory('trip');const before=api.getTripMemory('trip');
    for(const failure of ['409','network']){
      fault=failure;await assert.rejects(api.setTripCompleted('trip',true));
      assert.deepEqual(api.getTripMemory('trip'),before);assert.equal(record.summary.completed,false);
    }
  });
  await t.test('demo mode preserves its existing summary and stop records too',async()=>{
    api.setActiveDataMode('demo');
    await api.saveStopMemory('demo-trip','stop',{checkedIn:true,checkedInAt:'2026-12-01',feeling:'原随记',rating:4,photos:['local-photo']});
    await api.saveTripSummaryMemory('demo-trip',{completed:false,completedAt:'',summary:'原总结',photos:['summary-photo'],rating:5,mood:'开心'});
    const before=api.getTripMemory('demo-trip');await api.setTripCompleted('demo-trip',true);const after=api.getTripMemory('demo-trip');
    assert.deepEqual(after.stops,before.stops);assert.equal(after.summary.summary,before.summary.summary);assert.deepEqual(after.summary.photos,before.summary.photos);assert.equal(after.summary.rating,5);assert.equal(requests.length,0);
  });
});
