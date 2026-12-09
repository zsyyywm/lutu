// Real App -> same-origin proxy -> Java -> database. Only supplier resources are fixtures.
// All writes are restricted to the trip created here; existing trips are read-only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=process.env.LUTU_TEST_ORIGIN||'http://127.0.0.1:3000';
const evidenceDir=fileURLToPath(new URL('../../../.run/budget-duration-full-retest/',import.meta.url));
await fs.mkdir(evidenceDir,{recursive:true});
async function api(url,method='GET',body){
  const response=await fetch(origin+url,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const text=await response.text();assert.ok(response.ok,`${method} ${url}: ${response.status} ${text}`);
  return text?JSON.parse(text):null;
}
const before=await api('/api/trips?limit=100');
const title='验收测试_真实刷新恢复_'+Date.now();
const date='2027-01-08',nextDate='2027-01-09';
const poi=(id,name,type)=>({id,name,type,city:'苏州',address:'本地资源夹具，非真实推荐',longitude:120.62,latitude:31.31,adcode:'320508',source:'USER_TEST',imageUrls:[]});
const hotel=poi('qa-hotel','验收住宿','住宿服务'),food=poi('qa-food','验收午餐','餐饮服务');
const initialPlan={title,city:'苏州',cities:['苏州'],startDate:date,endDate:date,budget:100,budgetSpecified:true,estimatedCost:30,summary:'仅本次端到端验收',sources:[],warnings:[],weather:[],budgetItems:[{name:'原游览费用',category:'TICKET',date,estimatedAmount:30,note:'合成验收估算'}],days:[{date,title:'原第一天',city:'苏州',stops:[{id:'qa-original-stop',poiId:'qa-original-poi',name:'验收原景点',address:'合成地点',longitude:120.6,latitude:31.3,arrivalTime:'09:00',stayMinutes:60,category:'ATTRACTION',notes:'应保持原样',imageUrls:[]}],routes:[],hotels:[],meals:[],hotel:null,mealPlans:[]}]};
const report={businessData:'REAL_JAVA_DATABASE',supplierData:'LOCAL_FIXTURES',checks:[],snapshots:{},existingTrips:before.length,providerRequests:0};
let trip=null,browser=null;
const checked=name=>{report.checks.push(name);console.log('PASS '+name);};
try{
  trip=await api('/api/trips','POST',initialPlan);report.tripId=trip.id;
  browser=await chromium.launch({channel:process.env.LUTU_BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);
  const runtimeErrors=[];report.runtimeErrors=runtimeErrors;page.on('pageerror',error=>runtimeErrors.push(error.stack??error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(url.pathname.startsWith('/api/resources/')){
      if(url.pathname==='/api/resources/pois')return json([hotel,food]);
      return json({code:'PROVIDER_BLOCKED_DURING_QA',message:'验收禁止真实供应商调用'},503);
    }
    if(url.pathname.startsWith('/api/')&&!['GET','HEAD'].includes(request.method())&&!url.pathname.startsWith('/api/trips/'+encodeURIComponent(trip.id)))
      return json({code:'WRITE_OUTSIDE_QA_TRIP_BLOCKED',message:'只允许修改本次新建验收行程'},403);
    return route.continue();
  });
  const openFromHistory=async()=>{
    await page.getByRole('button',{name:'历史行程',exact:true}).first().click();
    await page.getByRole('button',{name:'查看行程：'+title,exact:true}).click();
    await page.getByRole('button',{name:'编辑',exact:true}).waitFor();
  };
  const save=async()=>{await page.getByRole('button',{name:'保存更改',exact:true}).click();await page.getByRole('button',{name:'编辑',exact:true}).waitFor();};
  await page.goto(origin);await openFromHistory();
  await page.getByRole('button',{name:'编辑',exact:true}).click();
  await page.getByRole('button',{name:'预算天数',exact:true}).click();
  await page.getByLabel('游玩天数',{exact:true}).fill('2');
  await page.getByRole('button',{name:'应用天数调整',exact:true}).click();
  await page.getByRole('button',{name:/^D2/}).waitFor();await save();
  const extended=await api('/api/trips/'+trip.id);report.snapshots.extended=extended;
  assert.equal(extended.plan.days.length,2);assert.equal(extended.plan.endDate,nextDate);assert.deepEqual(extended.plan.days[0],trip.plan.days[0]);
  checked('页面延长1天并保存：真实数据库为2天，原日程逐字段保留');
  await page.getByRole('button',{name:/^D2/}).click();
  for(const [name,cost] of [[hotel.name,'180'],[food.name,'80']]){
    await page.locator('#trip-map-search-input').fill(name);await page.getByRole('button',{name:'搜索',exact:true}).click();
    await page.locator('button').filter({hasText:name}).first().click();
    await page.getByRole('button',{name:/选择用途并添加|仍要再加/}).click();
    const modal=page.getByRole('dialog',{name:'添加地点'});
    await modal.getByLabel('预计费用',{exact:true}).fill(cost);await modal.getByRole('button',{name:'确认添加',exact:true}).click();await modal.waitFor({state:'hidden'});
  }
  await save();
  const saved=await api('/api/trips/'+trip.id);report.snapshots.saved=saved;
  assert.equal(saved.plan.budget,100);assert.equal(saved.plan.estimatedCost,290);
  assert.equal(saved.plan.budgetItems.reduce((sum,item)=>sum+item.estimatedAmount,0),290);
  assert.equal(saved.plan.days[1].hotel.place.id,hotel.id);assert.equal(saved.plan.days[1].hotel.estimatedCost,180);
  assert.equal(saved.plan.days[1].mealPlans[0].place.id,food.id);assert.equal(saved.plan.days[1].mealPlans[0].estimatedCost,80);
  assert.deepEqual(saved.plan.days[0],trip.plan.days[0]);checked('新日追加住宿180及午餐80，超预算保存成功，明细合计290且原上限100');
  await page.reload();await openFromHistory();
  await page.getByRole('button',{name:/^D2/}).click();await page.getByRole('button',{name:'食宿',exact:true}).click();
  await page.getByText(hotel.name,{exact:true}).last().waitFor();await page.getByText(food.name,{exact:true}).last().waitFor();
  const reopened=await api('/api/trips/'+trip.id);report.snapshots.reopened=reopened;
  assert.deepEqual(reopened,saved);
  await page.getByRole('button',{name:'预算天数',exact:true}).click();await page.getByText('预计超预算 ¥190',{exact:true}).waitFor();
  await page.getByRole('button',{name:'行程总结',exact:true}).click();await page.getByRole('heading',{name:'旅程回顾与总结',exact:true}).waitFor();
  await page.getByText('预计超预算 ¥190',{exact:true}).last().waitFor();
  await page.screenshot({path:path.join(evidenceDir,'reopened-summary.png')});await page.getByRole('button',{name:'关闭弹窗',exact:true}).click();
  checked('整页刷新并从历史重新打开：2天、食宿、费用290和超额190完全恢复');
  await page.getByRole('button',{name:'返回历史行程',exact:true}).click();
  await page.getByRole('button',{name:'查看行程：'+title,exact:true}).click();
  const secondRead=await api('/api/trips/'+trip.id);assert.deepEqual(secondRead,saved);checked('再次退出详情并重开，持久化数据保持相同');
  await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'预算天数',exact:true}).click();
  await page.getByLabel('游玩天数',{exact:true}).fill('1');page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'应用天数调整',exact:true}).click();assert.equal(await page.getByLabel('游玩天数',{exact:true}).inputValue(),'2');
  assert.deepEqual(await api('/api/trips/'+trip.id),saved);checked('取消缩短不改变草稿天数或正式数据');
  await page.getByLabel('游玩天数',{exact:true}).fill('1');page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'应用天数调整',exact:true}).click();await save();
  const reduced=await api('/api/trips/'+trip.id);report.snapshots.shortened=reduced;
  assert.equal(reduced.plan.days.length,1);assert.equal(reduced.plan.estimatedCost,30);assert.equal(reduced.plan.budget,100);
  assert.deepEqual(reduced.plan.days[0],trip.plan.days[0]);checked('确认缩短并保存，真实费用回到30，原日程仍保留');
  assert.deepEqual(runtimeErrors,[]);checked('页面无未捕获JavaScript错误');
  report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;throw error;}
finally{
  await browser?.close();
  try{
    if(trip){const current=await api('/api/trips/'+trip.id);await api('/api/trips/'+trip.id+'?expectedVersion='+current.version,'DELETE');}
    const after=await api('/api/trips?limit=100');assert.deepEqual(after.map(item=>[item.id,item.version]).sort(),before.map(item=>[item.id,item.version]).sort());
    report.cleanupPassed=true;report.remainingTrips=after.length;
  }finally{await fs.writeFile(path.join(evidenceDir,'verification.json'),JSON.stringify(report,null,2));}
}
console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,existingTrips:report.existingTrips,remainingTrips:report.remainingTrips,providerRequests:report.providerRequests}));
