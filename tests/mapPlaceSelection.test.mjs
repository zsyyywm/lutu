import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/utils/mapPlaceSelection.ts',import.meta.url))],bundle:true,platform:'node',format:'esm',write:false});
const {createMapDrop,customMapPlace,MapSelectionRequests}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const place=(id,longitude=102.7,city='昆明市')=>({id,name:id,city,longitude,latitude:25.04,address:`${id}真实地址`,source:'AMAP',imageUrls:[]});

test('a POI directly beneath the cursor is only a candidate, never automatically selected',()=>{
  const drop=createMapDrop(102.7,25.04,'昆明',[place('附近表演场所'),place('博物院',102.701)]);
  assert.equal(drop.matchedPlace,null);
  assert.equal(drop.nearbyPlaces[0].distanceMeters,0);
  assert.deepEqual(drop.nearbyPlaces.map(item=>item.place.id),['附近表演场所','博物院']);
  const explicitlySelected=drop.nearbyPlaces[1].place;
  assert.equal(explicitlySelected.id,'博物院');
  assert.equal(explicitlySelected.longitude,102.701);
});
test('a custom position keeps its original GCJ-02 coordinates and user provenance even with a nearby POI name',()=>{
  const drop=createMapDrop(102.7,25.04,'昆明',[place('附近餐厅',102.701)]);
  const custom=customMapPlace(drop,'附近餐厅','自填位置','昆明');
  assert.equal(custom.longitude,102.7);assert.equal(custom.latitude,25.04);
  assert.equal(custom.source,'USER_MAP_PICK');assert.notEqual(custom.id,'附近餐厅');
  assert.equal(drop.nearbyPlaces[0].place.source,'AMAP');
  assert.throws(()=>customMapPlace(drop,'  ','','昆明'));
});
test('candidate lists exclude wrong cities, distant and invalid coordinates, and duplicate IDs',()=>{
  const drop=createMapDrop(102.7,25.04,'昆明',[place('near'),place('near'),place('other-city',102.7,'大理'),place('far',103),place('invalid',NaN)]);
  assert.deepEqual(drop.nearbyPlaces.map(item=>item.place.id),['near']);
  assert.equal(createMapDrop(102.7,25.04,'大理',[place('official-city-name',102.7,'大理白族自治州')]).nearbyPlaces.length,1);
});
test('old nearby responses cannot replace a newer click, closed card, changed date/city, or search selection',async()=>{
  const requests=new MapSelectionRequests();let displayed=null;
  let finishOld;const oldRequest=new Promise(resolve=>finishOld=resolve);
  const oldToken=requests.begin();
  const pending=oldRequest.then(value=>{if(requests.isCurrent(oldToken))displayed=value;});
  const nextToken=requests.begin();displayed='second click';finishOld('stale first click');await pending;
  assert.equal(displayed,'second click');assert.equal(requests.isCurrent(nextToken),true);
  for(const reason of ['close','date','city','search']){
    const token=requests.begin();requests.invalidate();
    assert.equal(requests.isCurrent(token),false,reason);
  }
});
