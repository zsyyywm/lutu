// Runs the actual App with an isolated browser and in-memory HTTP fixtures.
// Every provider request is blocked and no request reaches the saved-trip database.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({channel:process.env.LUTU_BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
page.setDefaultTimeout(10000);
const origin=process.env.LUTU_TEST_ORIGIN||'http://127.0.0.1:5173';
const date='2026-12-10';
const poi=(id,name,type)=>({id,name,type,city:'昆明',address:'本地测试地址',longitude:102.71,latitude:25.05,adcode:'530102',source:'AMAP',imageUrls:[]});
const food=poi('food','测试餐厅','餐饮服务');
const hotel=poi('hotel','测试酒店','住宿服务');
const stop=(id,time)=>({id,poiId:id,name:id==='a'?'测试景点甲':'测试景点乙',address:'本地测试',longitude:102.7+(id==='b'?0.01:0),latitude:25.05,arrivalTime:time,stayMinutes:60,category:'ATTRACTION',notes:'',imageUrls:[]});
let trip={id:'logic-fixture',version:0,createdAt:date+'T00:00:00Z',updatedAt:date+'T00:00:00Z',plan:{title:'逻辑回归测试行程',city:'昆明',cities:['昆明'],startDate:date,endDate:date,budget:100,budgetSpecified:true,estimatedCost:20,summary:'本地隔离夹具',sources:[],warnings:['【待确认】测试小店未匹配，未加入草案'],weather:[],budgetItems:[],days:[{date,title:'第1天',city:'昆明',stops:[stop('a','09:00'),stop('b','13:00')],hotels:[],meals:[],hotel:null,mealPlans:[{type:'lunch',place:poi('old','原午餐','餐饮服务'),estimatedCost:20}],routes:[{fromVisitId:'a',toVisitId:'b',mode:'TRANSIT',distanceMeters:1000,durationSeconds:600,polylines:['102.7,25.05;102.71,25.05'],status:'AVAILABLE',message:null}]}]}};
let routeRelease=null;
let holdRoutes=false;
let routeCalls=0;
let saves=0;
let holdSave=false,saveRelease=null,conflictNext=false;
let memory={tripId:trip.id,version:0,stops:{},summary:{completed:false,completedAt:'',summary:'原有旅行总结',photos:[],rating:4,mood:'轻松'},coverImageUrl:null,updatedAt:trip.updatedAt};
let nearbyCalls=0;
const runtimeErrors=[];
page.on('pageerror',err=>runtimeErrors.push(err.message));
await page.addInitScript(()=>localStorage.setItem('lvtu_data_mode_override','real'));
await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(path.startsWith('/api/')){
    if(path==='/api/planning/tasks')return json([]);
    if(path==='/api/trips')return json([{...trip.plan,id:trip.id,version:trip.version,updatedAt:trip.updatedAt}]);
    if(path==='/api/trips/logic-fixture/memory')return json(memory);
    if(path==='/api/trips/logic-fixture/memory/summary'){
      const body=req.postDataJSON();assert.equal(body.expectedVersion,memory.version);
      memory={...memory,version:memory.version+1,summary:body.summary};return json(memory);
    }
    if(path==='/api/trips/logic-fixture/suggestions')return json([]);
    if(path==='/api/trips/logic-fixture'){
      if(req.method()==='PUT'){
        if(holdSave)await new Promise(resolve=>{saveRelease=resolve;});
        if(conflictNext){conflictNext=false;return json({code:'VERSION_CONFLICT',message:'隔离测试版本冲突'},409);}
        const body=req.postDataJSON();assert.equal(body.expectedVersion,trip.version);
        trip={...trip,plan:body.plan,version:trip.version+1};saves++;
      }
      return json(trip);
    }
    if(path==='/api/resources/pois')return json([food,hotel]);
    if(path==='/api/resources/pois/nearby'){
      nearbyCalls++;
      const [longitude,latitude]=url.searchParams.get('location').split(',').map(Number);
      return json([{...food,longitude:longitude+0.00001,latitude}]);
    }
    if(path==='/api/resources/routes'){
      routeCalls++;
      if(holdRoutes)await new Promise(resolve=>{routeRelease=resolve;});
      return json({mode:'TRANSIT',distanceMeters:1000,durationSeconds:600,polylines:['102.7,25.05;102.71,25.05'],description:'隔离测试路线'});
    }
    return json({code:'UNEXPECTED_TEST_REQUEST',message:path},404);
  }
  if(url.origin!==origin)return route.abort();
  return route.continue();
});
try{
  await page.goto(origin);
  await page.getByRole('button',{name:'历史行程',exact:true}).first().click();
  await page.getByRole('button',{name:'查看行程：逻辑回归测试行程',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).click();
  const stays=page.locator('input[type=number]');
  await stays.first().fill('90');
  assert.ok((await page.locator('select').evaluateAll(elements=>elements.map(element=>element.value))).includes('TRANSIT'));
  assert.equal(routeCalls,0,'changing stay alone must not make provider calls');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'返回历史行程',exact:true}).click();
  assert.equal(await stays.first().inputValue(),'90','cancel navigation retains draft');
  holdRoutes=true;
  await page.getByRole('button',{name:/重新查询|查询路线|重查/}).first().click();
  await page.waitForTimeout(150);
  assert.ok(routeRelease,'the route request must be in flight');
  await stays.first().fill('120');
  routeRelease();holdRoutes=false;
  await page.getByRole('button',{name:'保存更改',exact:true}).waitFor();
  await page.waitForTimeout(100);
  assert.equal(await stays.first().inputValue(),'120','old route response must not overwrite newer timing');
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  assert.equal(trip.plan.days[0].stops[0].stayMinutes,120);
  assert.equal(trip.plan.days[0].routes[0].mode,'TRANSIT');
  assert.equal(trip.plan.days[0].routes[0].status,'PENDING');
  await page.locator('#trip-map-search-input').fill('测试餐厅');
  await page.getByRole('button',{name:'搜索',exact:true}).click();
  await page.locator('button').filter({hasText:'测试餐厅'}).first().click();
  await page.getByRole('button',{name:'选择用途并添加',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'添加地点'});
  await modal.waitFor();
  assert.equal(await modal.getByLabel('地点用途').inputValue(),'FOOD');
  await modal.getByLabel('预计费用',{exact:true}).fill('30');
  await modal.getByRole('button',{name:'确认添加',exact:true}).click();
  await modal.getByRole('alert').filter({hasText:'请确认替换已有安排'}).waitFor();
  assert.equal(trip.plan.days[0].mealPlans[0].place.id,'old');
  await modal.getByLabel('替换「原午餐」').check();
  await modal.getByRole('button',{name:'确认添加',exact:true}).click();
  await modal.waitFor({state:'hidden'});
  holdSave=true;
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.waitForTimeout(100);
  assert.ok(saveRelease);
  assert.equal(await page.getByRole('button',{name:'返回历史行程',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'放弃',exact:true}).isDisabled(),true);
  holdSave=false;saveRelease();
  await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  assert.equal(trip.plan.days[0].mealPlans[0].place.id,'food');
  assert.equal(trip.plan.days[0].stops.length,2);
  assert.equal(trip.plan.estimatedCost,30);
  assert.equal(trip.plan.warnings.length,1);
  await page.getByText('行程提醒与待确认项',{exact:true}).waitFor();
  await page.getByRole('button',{name:'地图加点',exact:true}).click();
  await page.locator('.leaflet-container').click({position:{x:400,y:450}});
  await page.getByText('附近候选（点击查看详情）',{exact:true}).waitFor();
  assert.equal(await page.getByPlaceholder('填写此坐标处的地点名称').inputValue(),'','a nearby POI must never prefill the selected place');
  assert.ok(nearbyCalls>0);
  await page.getByRole('button',{name:'取消落点',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).click();
  await page.getByRole('button',{name:'日程',exact:true}).click();
  await page.locator('input[type=number]').first().fill('130');
  conflictNext=true;
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.getByText('隔离测试版本冲突',{exact:true}).waitFor();
  assert.equal(await page.locator('input[type=number]').first().inputValue(),'130');
  assert.equal(trip.plan.days[0].stops[0].stayMinutes,120);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'返回历史行程',exact:true}).click();
  await page.getByRole('button',{name:'标记行程已打卡：逻辑回归测试行程',exact:true}).click();
  await page.getByRole('button',{name:'取消行程已打卡：逻辑回归测试行程',exact:true}).waitFor();
  assert.equal(memory.summary.completed,true);
  assert.equal(memory.summary.summary,'原有旅行总结');
  assert.equal(memory.summary.rating,4);
  await page.getByRole('button',{name:'返回行程画廊',exact:true}).click();
  await page.getByText(/已点亮 1 座城市/).waitFor();
  await page.reload();
  await page.getByText(/已点亮 1 座城市/).waitFor();
  assert.equal(saves,2);
  await page.getByRole('button',{name:'历史行程',exact:true}).first().click();
  await page.getByRole('button',{name:'查看行程：逻辑回归测试行程',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).click();
  await page.getByRole('button',{name:'预算天数',exact:true}).click();
  await page.getByLabel('游玩天数',{exact:true}).fill('2');
  assert.equal(await page.getByLabel('行程结束日期',{exact:true}).inputValue(),'2026-12-11');
  await page.getByRole('button',{name:'应用天数调整',exact:true}).click();
  await page.getByRole('button',{name:/^D2/}).waitFor();
  if(process.env.LUTU_TEST_EDITOR_SCREENSHOT){
    await page.emulateMedia({colorScheme:'dark'});
    await page.setViewportSize({width:390,height:1000});
    await page.getByRole('form',{name:'调整行程天数'}).scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.LUTU_TEST_EDITOR_SCREENSHOT});
    await page.setViewportSize({width:1440,height:1000});
    await page.emulateMedia({colorScheme:'light'});
  }
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  assert.equal(trip.plan.days.length,2);
  await page.getByRole('button',{name:/^D2/}).click();
  for(const [name,cost] of [['测试酒店','180'],['测试餐厅','80']]){
    await page.locator('#trip-map-search-input').fill(name);
    await page.getByRole('button',{name:'搜索',exact:true}).click();
    await page.locator('button').filter({hasText:name}).first().click();
    await page.getByRole('button',{name:/选择用途并添加|仍要再加/}).click();
    const addition=page.getByRole('dialog',{name:'添加地点'});
    await addition.getByLabel('预计费用',{exact:true}).fill(cost);
    await addition.getByRole('button',{name:'确认添加',exact:true}).click();
    await addition.waitFor({state:'hidden'});
  }
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  assert.equal(trip.plan.budget,100);assert.equal(trip.plan.estimatedCost,290);
  assert.equal(trip.plan.days[1].hotel.place.id,'hotel');
  assert.equal(trip.plan.days[1].mealPlans[0].place.id,'food');
  await page.getByRole('button',{name:'行程总结',exact:true}).click();
  await page.getByRole('heading',{name:'旅程回顾与总结',exact:true}).waitFor();
  await page.getByText('预计超预算 ¥190',{exact:true}).waitFor();
  if(process.env.LUTU_TEST_SCREENSHOT)await page.screenshot({path:process.env.LUTU_TEST_SCREENSHOT});
  await page.getByRole('button',{name:'关闭弹窗',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'历史行程',exact:true}).first().click();
  await page.getByRole('button',{name:'查看行程：逻辑回归测试行程',exact:true}).click();
  await page.getByRole('button',{name:/^D2/}).waitFor();
  await page.getByRole('button',{name:'编辑',exact:true}).click();
  await page.getByRole('button',{name:'预算天数',exact:true}).click();
  await page.getByLabel('游玩天数',{exact:true}).fill('1');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'应用天数调整',exact:true}).click();
  assert.equal(await page.getByLabel('游玩天数',{exact:true}).inputValue(),'2');
  await page.getByLabel('游玩天数',{exact:true}).fill('1');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'应用天数调整',exact:true}).click();
  await page.getByRole('button',{name:'保存更改',exact:true}).click();
  await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  assert.equal(trip.plan.days.length,1);assert.equal(trip.plan.estimatedCost,30);assert.equal(trip.plan.budget,100);
  assert.equal(saves,5);
  assert.deepEqual(runtimeErrors,[]);
  console.log(JSON.stringify({passed:['交通方式保留','离开前确认并保留草稿','过期路线不覆盖新时长','食宿分类和显式替换','估算总额更新','待确认提醒可见','保存期间禁止离开和放弃','地图近点不自动选中','409保留草稿','整程打卡无损保存并刷新点亮城市','编辑延长一天并保存','新日期追加食宿超预算仍可保存','总结准确显示超预算金额','刷新恢复新增日期和食宿','缩短取消保护及确认后重算费用'],saves,providerRequests:0}));
}finally{await browser.close();}
