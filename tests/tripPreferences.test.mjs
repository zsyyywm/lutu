import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({stdin:{contents:"export * from './src/utils/tripPreferences.ts';",resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {updatePlanPreferences,preferenceValueForForm,submittedAdjustmentPreference,KEEP_DAILY_PREFERENCES}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
function fixture(){return {title:'旅行',city:'昆明',startDate:'2026-12-08',endDate:'2026-12-09',budget:100,estimatedCost:200,summary:'保留摘要',warnings:[],sources:[],days:[
  {date:'2026-12-08',title:'第一天',city:'昆明',transportation:'自驾',accommodation:'高星酒店',stops:[],hotel:{place:{id:'hotel'},estimatedCost:100},mealPlans:[{type:'lunch',place:{id:'food'},estimatedCost:20}],hotels:[],meals:[],routes:[{mode:'BICYCLING'}]},
  {date:'2026-12-09',title:'第二天',city:'昆明',transportation:'步行',accommodation:'经济酒店',stops:[],hotels:[],meals:[],routes:[]},
]};}
test('day-scoped preference changes preserve other dates, merchants, estimates and actual route modes',()=>{
  const before=fixture(),saved=structuredClone(before);
  const after=updatePlanPreferences(before,{scope:'day',date:before.startDate,transportation:'公共交通'});
  assert.equal(after.days[0].transportation,'公共交通');assert.equal(after.days[0].accommodation,'高星酒店');
  assert.equal(after.days[1].transportation,'步行');assert.equal(after.days[0].routes[0].mode,'BICYCLING');
  assert.deepEqual(after.days[0].hotel,before.days[0].hotel);assert.deepEqual(after.days[0].mealPlans,before.days[0].mealPlans);
  assert.equal(after.budget,100);assert.equal(after.estimatedCost,200);assert.equal(after.summary,'保留摘要');assert.deepEqual(before,saved);
});
test('whole-trip edits affect only selected dimensions; blank text explicitly clears that dimension',()=>{
  const after=updatePlanPreferences(fixture(),{scope:'all',accommodation:' 民宿 '});
  assert.deepEqual(after.days.map(day=>day.accommodation),['民宿','民宿']);
  assert.deepEqual(after.days.map(day=>day.transportation),['自驾','步行']);
  const cleared=updatePlanPreferences(after,{scope:'day',date:after.endDate,accommodation:''});
  assert.equal(cleared.days[1].accommodation,null);assert.equal(cleared.days[0].accommodation,'民宿');
});
test('missing days, invalid scopes and internal inheritance markers do not alter manual preferences',()=>{
  const before=fixture(),saved=structuredClone(before);
  for(const patch of [{scope:'bad',transportation:'步行'},{scope:'day',date:'2027-01-01',accommodation:'酒店'},{scope:'all',transportation:KEEP_DAILY_PREFERENCES}])assert.throws(()=>updatePlanPreferences(before,patch));
  assert.deepEqual(before,saved);
});
test('single saved values are visible while mixed or missing values remain per-day inheritance',()=>{
  const plan=fixture();assert.equal(preferenceValueForForm(plan,'transportation'),KEEP_DAILY_PREFERENCES);
  plan.days[1].transportation='自驾';assert.equal(preferenceValueForForm(plan,'transportation'),'自驾');
  plan.days[1].transportation=null;assert.equal(preferenceValueForForm(plan,'transportation'),KEEP_DAILY_PREFERENCES);
});
test('unchanged adjustment dimensions request inheritance; one deliberate change does not change the other',()=>{
  assert.equal(submittedAdjustmentPreference('自驾',true,false),KEEP_DAILY_PREFERENCES);
  assert.equal(submittedAdjustmentPreference('公共交通',true,true),'公共交通');
  assert.equal(submittedAdjustmentPreference('经济酒店',true,false),KEEP_DAILY_PREFERENCES);
  assert.equal(submittedAdjustmentPreference('',false,false),null);
});
