import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const bundled=await build({stdin:{contents:"export {buildPlanningPrefill} from './src/utils/planningPrefill.ts';",resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {buildPlanningPrefill}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const input={cityInput:'成都,都江堰',startDate:'2026-12-10',endDate:'2026-12-12',budgetInput:'800',preferenceNote:'10点后出发',noteInput:''};
test('home-to-planning handoff preserves cities, exact duration, dates, zero/unset budgets and preferences',()=>{
  const {mode,data}=buildPlanningPrefill(input);
  assert.equal(mode,'AUTO');
  assert.deepEqual(data.cities,[{city:'成都',days:2},{city:'都江堰',days:1}]);
  assert.equal(data.start_date,input.startDate);assert.equal(data.end_date,input.endDate);
  assert.equal(data.travel_days,3);assert.equal(data.budget,800);assert.equal(data.free_text_input,input.preferenceNote);
  assert.equal(buildPlanningPrefill({...input,budgetInput:'0'}).data.budget,0);
  assert.equal(buildPlanningPrefill({...input,budgetInput:''}).data.budget,null);
});
test('guide handoff retains actual content, dates, city constraints and supplement requirements',()=>{
  const note=buildPlanningPrefill({...input,noteInput:'翠湖公园漫步'});
  assert.equal(note.mode,'NOTES');assert.equal(note.data.note_content,'翠湖公园漫步');assert.equal(note.data.share_text,null);
  assert.match(note.data.requirement,/成都 2天 → 都江堰 1天/);assert.match(note.data.requirement,/10点后出发/);
  assert.equal(note.data.start_date,input.startDate);assert.deepEqual(note.data.cities,[{city:'成都',days:2},{city:'都江堰',days:1}]);
  const link=buildPlanningPrefill({...input,noteInput:'https://www.xiaohongshu.com/explore/example'});
  assert.equal(link.data.note_content,null);assert.equal(link.data.share_text,'https://www.xiaohongshu.com/explore/example');
});
test('impossible date/city counts and invalid budgets are rejected before submitting a task',()=>{
  for(const patch of [{startDate:'2026-02-30'},{endDate:'2026-12-09'},{endDate:'2026-12-10'},{endDate:'2027-02-01'},{budgetInput:'-1'},{budgetInput:'NaN'}])assert.throws(()=>buildPlanningPrefill({...input,...patch}));
});
test('NOTES with no chosen dates preserves source inference and adds no default date or duration',()=>{
  const value=buildPlanningPrefill({...input,cityInput:'',startDate:'',endDate:'',defaultStartDate:'2026-12-08',noteInput:'原攻略是五天旅行',preferenceNote:''});
  assert.equal(value.mode,'NOTES');assert.equal(value.data.start_date,null);assert.equal(value.data.requirement,null);
  assert.deepEqual(value.data.cities,[]);
  const cityOnly=buildPlanningPrefill({...input,startDate:'',endDate:'',noteInput:'三天旅行'});
  assert.match(cityOnly.data.requirement,/目的地：成都 → 都江堰/);
  assert.doesNotMatch(cityOnly.data.requirement,/\d天|旅行天数/);
  assert.equal(cityOnly.data.start_date,null);
});
test('NOTES departure alone does not invent a duration; AUTO retains default dates',()=>{
  const note=buildPlanningPrefill({...input,endDate:'',noteInput:'五天攻略'});
  assert.equal(note.data.start_date,input.startDate);assert.doesNotMatch(note.data.requirement,/\d天|旅行天数/);
  const auto=buildPlanningPrefill({...input,startDate:'',endDate:'',defaultStartDate:'2026-12-08'});
  assert.equal(auto.data.start_date,'2026-12-08');assert.equal(auto.data.end_date,'2026-12-10');assert.equal(auto.data.travel_days,3);
  assert.throws(()=>buildPlanningPrefill({...input,startDate:'',noteInput:'攻略'}),/同时选择出发日期/);
});
