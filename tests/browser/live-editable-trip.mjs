// All business writes use the real backend and are limited to a newly created QA trip.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=process.env.LUTU_TEST_ORIGIN||'http://127.0.0.1:3000';
const evidenceDir=fileURLToPath(new URL('../../../.run/editable-trip-acceptance/',import.meta.url));await fs.mkdir(evidenceDir,{recursive:true});
async function api(url,method='GET',body){const response=await fetch(origin+url,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const text=await response.text();assert.ok(response.ok,`${method} ${url}: ${response.status} ${text}`);return text?JSON.parse(text):null;}
const before=await api('/api/trips?limit=100');
let title='验收测试_全部编辑_'+Date.now(),trip=null,browser=null;
const report={businessData:'REAL_JAVA_DATABASE',checks:[],snapshots:{},runtimeErrors:[],providerRequests:0};
const checked=name=>{report.checks.push(name);console.log('PASS '+name);};
const poi=(id,name)=>({id,name,city:'苏州',address:'合成验收地点',longitude:120.62,latitude:31.31,adcode:null,type:null,imageUrls:[],source:'USER_TEST'});
const hotel={place:poi('qa-hotel','验收原酒店'),estimatedCost:200,note:'原酒店备注',priceRange:'原估价区间',rating:'4.8',distance:'原距离'};
const meal={type:'lunch',place:poi('qa-food','验收原午餐'),estimatedCost:30,description:'原餐饮说明'};
const visit=(id,name,time)=>({id,poiId:id,name,address:'合成景点',longitude:120.62,latitude:31.31,arrivalTime:time,stayMinutes:60,category:'ATTRACTION',notes:'原景点备注',imageUrls:[]});
const day=(date,title)=>({date,title,city:'苏州',stops:[],routes:[],hotels:[],meals:[],hotel:null,mealPlans:[],transportation:'自驾',accommodation:'高星度假酒店'});
const initial={title,city:'苏州',cities:['苏州'],startDate:'2027-01-08',endDate:'2027-01-09',budget:100,budgetSpecified:true,estimatedCost:240,summary:'全部编辑验收',sources:[],warnings:[],weather:[],budgetItems:[{name:'原住宿',category:'ACCOMMODATION',date:'2027-01-08',estimatedAmount:200,note:'原酒店费用'},{name:'原游览',category:'TICKET',date:'2027-01-08',estimatedAmount:10,note:'原门票'},{name:'原午餐',category:'FOOD',date:'2027-01-09',estimatedAmount:30,note:'原餐饮费用'}],days:[{...day('2027-01-08','原第一天'),hotel,stops:[visit('qa-a','验收景点甲','09:00'),visit('qa-b','验收景点乙','12:00')],routes:[{fromVisitId:'qa-a',toVisitId:'qa-b',mode:'TRANSIT',status:'AVAILABLE',distanceMeters:1000,durationSeconds:600,polylines:['120.62,31.31;120.63,31.32'],message:null}]},{...day('2027-01-09','原第二天'),mealPlans:[meal],transportation:'步行与地铁优先',accommodation:'经济实用型'}]};
try{
 trip=await api('/api/trips','POST',initial);
 browser=await chromium.launch({channel:process.env.LUTU_BROWSER_CHANNEL||'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);page.on('pageerror',error=>report.runtimeErrors.push(error.stack??error.message));
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith('/api/resources/'))return json(url.pathname==='/api/resources/pois'?[]:{code:'QA_PROVIDER_DISABLED',message:'验收禁用外部资源'},url.pathname==='/api/resources/pois'?200:503);
   if(url.pathname.startsWith('/api/')&&!['GET','HEAD'].includes(req.method())&&!url.pathname.startsWith('/api/trips/'+trip.id))return json({code:'QA_WRITE_BLOCKED',message:'只允许修改验收行程'},403);
   return route.continue();});
 const open=async()=>{await page.getByRole('button',{name:'历史行程',exact:true}).first().click();await page.getByRole('button',{name:'查看行程：'+title,exact:true}).click();await page.getByRole('button',{name:'编辑',exact:true}).waitFor();};
 const edit=async()=>{await page.getByRole('button',{name:'编辑',exact:true}).click();};
 const budget=async()=>{await page.getByRole('button',{name:'预算天数',exact:true}).click();};
 const save=async()=>{await page.getByRole('button',{name:'保存更改',exact:true}).click();await page.getByRole('button',{name:'编辑',exact:true}).waitFor();};
 await page.goto(origin);await open();await edit();await budget();
 await page.getByRole('button',{name:'编辑名称与城市',exact:true}).click();let modal=page.getByRole('dialog',{name:'编辑行程信息'});
 await modal.getByLabel('行程名称',{exact:true}).fill(title+'_已改名');await modal.getByLabel('第2天城市',{exact:true}).fill('杭州');page.once('dialog',dialog=>dialog.dismiss());
 await modal.getByRole('button',{name:'应用行程信息',exact:true}).click();assert.deepEqual(await api('/api/trips/'+trip.id),trip);
 await modal.getByLabel('第2天城市',{exact:true}).fill('苏州');await modal.getByRole('button',{name:'应用行程信息',exact:true}).click();await modal.waitFor({state:'hidden'});title+='_已改名';
 await page.getByLabel('行程出发日期',{exact:true}).fill('2027-01-15');assert.equal(await page.getByLabel('行程结束日期',{exact:true}).inputValue(),'2027-01-16');await page.getByRole('button',{name:'应用天数调整',exact:true}).click();await save();
 let loaded=await api('/api/trips/'+trip.id);assert.equal(loaded.plan.title,title);assert.deepEqual(loaded.plan.days.map(day=>day.date),['2027-01-15','2027-01-16']);assert.deepEqual(loaded.plan.days[0].stops,initial.days[0].stops);assert.deepEqual(loaded.plan.days[0].hotel,trip.plan.days[0].hotel);assert.equal(loaded.plan.days[0].routes[0].mode,'TRANSIT');assert.equal(loaded.plan.days[0].routes[0].status,'PENDING');assert.deepEqual(loaded.plan.budgetItems.map(item=>item.date),['2027-01-15','2027-01-15','2027-01-16']);
 checked('城市冲突取消原数据不变；改名和整体平移保留景点食宿费用');
 await edit();await page.getByRole('button',{name:/^D2/}).click();await page.getByRole('button',{name:'食宿',exact:true}).click();await page.getByRole('button',{name:'编辑午餐',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑午餐',exact:true});
 await modal.getByLabel('食宿预计费用',{exact:true}).fill('50');await modal.getByRole('button',{name:'保存修改',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);
 assert.equal(loaded.plan.days[1].mealPlans[0].description,'原餐饮说明');assert.equal(loaded.plan.days[1].mealPlans[0].estimatedCost,50);assert.equal(loaded.plan.budgetItems.find(item=>item.category==='FOOD').selectionKey,'2027-01-16|FOOD|lunch');checked('食宿直接改价保留原说明，超预算可保存，预算关联经数据库回读保留');
 await edit();await page.getByRole('button',{name:'食宿',exact:true}).click();await page.getByRole('button',{name:'编辑当日住宿',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑住宿',exact:true});
 await modal.getByLabel('食宿预计费用',{exact:true}).fill('220');await modal.getByLabel('食宿备注',{exact:true}).fill('晚到请保留房间');await modal.getByRole('button',{name:'保存修改',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);
 assert.equal(loaded.plan.days[0].hotel.note,'晚到请保留房间');assert.equal(loaded.plan.days[0].hotel.rating,'4.8');assert.equal(loaded.plan.days[0].hotel.priceRange,'原估价区间');assert.equal(loaded.plan.estimatedCost,280);checked('住宿金额备注可直接编辑，商户元数据保留');
 await edit();await budget();await page.getByRole('button',{name:'编辑费用明细',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑费用明细',exact:true});const renamedFoodIndex=loaded.plan.budgetItems.findIndex(item=>item.category==='FOOD')+1;
 await modal.getByLabel(`费用${renamedFoodIndex}名称`,{exact:true}).fill('任意新名称（早餐待定）');await modal.getByRole('button',{name:'应用费用明细',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);assert.equal(loaded.plan.budgetItems.find(item=>item.category==='FOOD').selectionKey,'2027-01-16|FOOD|lunch');checked('费用明细任意改名不改变其实际餐别关联');
 await edit();await page.getByRole('button',{name:/^D2/}).click();await page.getByRole('button',{name:'食宿',exact:true}).click();await page.getByRole('button',{name:'编辑午餐',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑午餐',exact:true});
 assert.equal(await modal.getByRole('button',{name:'移除午餐',exact:true}).isDisabled(),true);await modal.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await api('/api/trips/'+trip.id)).plan.estimatedCost,280);
 await page.getByRole('button',{name:'编辑午餐',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑午餐',exact:true});await modal.getByLabel('确认移除食宿',{exact:true}).check();await modal.getByRole('button',{name:'移除午餐',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);assert.equal(loaded.plan.days[1].mealPlans.length,0);assert.equal(loaded.plan.estimatedCost,230);assert.equal(loaded.plan.days[0].hotel.estimatedCost,220);checked('移除必须确认；取消不改，确认后仅扣对应餐费');
 await edit();await budget();await page.getByRole('button',{name:'编辑费用明细',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑费用明细',exact:true});const hotelIndex=loaded.plan.budgetItems.findIndex(item=>item.category==='ACCOMMODATION')+1;
 await modal.getByRole('button',{name:'删除费用'+hotelIndex,exact:true}).click();await modal.getByRole('button',{name:'应用费用明细',exact:true}).click();await modal.getByRole('alert').waitFor();await modal.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await api('/api/trips/'+trip.id)).plan.estimatedCost,230);
 await page.getByRole('button',{name:'编辑费用明细',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑费用明细',exact:true});const ticketIndex=loaded.plan.budgetItems.findIndex(item=>item.category==='TICKET')+1;
 await modal.getByLabel(`费用${ticketIndex}金额`,{exact:true}).fill('15');await modal.getByLabel(`费用${ticketIndex}备注`,{exact:true}).fill('手动更新票价');await modal.getByRole('button',{name:'新增费用项',exact:true}).click();const row=loaded.plan.budgetItems.length+1;
 await modal.getByLabel(`费用${row}名称`,{exact:true}).fill('自填交通');await modal.getByLabel(`费用${row}分类`,{exact:true}).selectOption('TRANSPORT');await modal.getByLabel(`费用${row}日期`,{exact:true}).selectOption('2027-01-16');await modal.getByLabel(`费用${row}金额`,{exact:true}).fill('12');await modal.getByRole('button',{name:'应用费用明细',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);assert.equal(loaded.plan.estimatedCost,247);assert.equal(loaded.plan.budget,100);checked('费用明细可增改删，低于已选食宿时保护，总额247且上限不变');
 await edit();await budget();await page.getByLabel('游玩天数',{exact:true}).fill('3');await page.getByRole('button',{name:'应用天数调整',exact:true}).click();await page.getByRole('button',{name:'编辑名称与城市',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑行程信息'});await modal.getByLabel('第3天城市',{exact:true}).fill('杭州');await modal.getByRole('button',{name:'应用行程信息',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);assert.equal(loaded.plan.days[2].city,'杭州');assert.equal(loaded.plan.days[2].transferDay,true);checked('空白新日可手动分配城市，汇总与换城标记同步');
 await edit();await budget();await page.getByRole('button',{name:'编辑名称与城市',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑行程信息'});await modal.getByLabel('第1天城市',{exact:true}).fill('南京');page.once('dialog',dialog=>dialog.accept());await modal.getByRole('button',{name:'应用行程信息',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);
 assert.equal(loaded.plan.days[0].stops.length,0);assert.equal(loaded.plan.days[0].hotel,null);assert.equal(loaded.plan.estimatedCost,12);assert.deepEqual(loaded.plan.cities,['南京','苏州','杭州']);checked('已有安排城市更换经确认清理，仅保留其他日期费用');
 await edit();await budget();await page.getByRole('button',{name:'编辑出行偏好',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑出行偏好'});await modal.getByLabel('修改交通偏好',{exact:true}).check();await modal.getByLabel('新的交通偏好',{exact:true}).fill('打车与网约车');await modal.getByLabel('修改住宿偏好',{exact:true}).check();await modal.getByLabel('新的住宿偏好',{exact:true}).fill('精品设计民宿');await modal.getByRole('button',{name:'应用偏好',exact:true}).click();await modal.getByRole('button',{name:'关闭偏好编辑',exact:true}).click();await save();loaded=await api('/api/trips/'+trip.id);assert.ok(loaded.plan.days.every(day=>day.transportation==='打车与网约车'&&day.accommodation==='精品设计民宿'));assert.equal(loaded.plan.estimatedCost,12);checked('整程偏好可手动修改，不改变费用或自动生成商户');
 const unchangedContent=structuredClone(loaded.plan);
 for(const limit of [5,500,null,0]){
   await edit();await budget();await page.getByRole('button',{name:'编辑预算上限',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑预算上限',exact:true});
   await modal.getByLabel('设置预算上限',{exact:true}).setChecked(limit!==null);
   if(limit!==null)await modal.getByLabel('总预算金额',{exact:true}).fill(String(limit));
   await modal.getByRole('button',{name:'应用预算上限',exact:true}).click();await modal.waitFor({state:'hidden'});await save();loaded=await api('/api/trips/'+trip.id);
   assert.deepEqual(loaded.plan,{...unchangedContent,budget:limit??0,budgetSpecified:limit!==null});
   await page.reload();await open();await budget();
   if(limit===null)assert.ok(await page.getByLabel('预算对比').getByText('未设上限',{exact:true}).isVisible());
   if(limit===5)assert.ok(await page.getByLabel('预算对比').getByText('预计超预算 ¥7',{exact:true}).isVisible());
 }
 checked('预算上限可降低、提高、取消或设为零，超预算照常保存，刷新后费用与安排不变');
 await edit();await budget();await page.getByRole('button',{name:'编辑预算上限',exact:true}).click();modal=page.getByRole('dialog',{name:'编辑预算上限',exact:true});await modal.getByLabel('总预算金额',{exact:true}).fill('999');await modal.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.getByRole('button',{name:'保存更改',exact:true}).isDisabled(),true);assert.deepEqual(await api('/api/trips/'+trip.id),loaded);checked('预算编辑取消不改变原上限，未产生可保存改动');
 await page.reload();await open();const reopened=await api('/api/trips/'+trip.id);assert.deepEqual(reopened,loaded);report.snapshots.final=reopened;assert.deepEqual(report.runtimeErrors,[]);checked('整页刷新重开全部编辑结果逐字段一致且无页面异常');report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;throw error;}
finally{await browser?.close();try{if(trip){const current=await api('/api/trips/'+trip.id);await api('/api/trips/'+trip.id+'?expectedVersion='+current.version,'DELETE');}const after=await api('/api/trips?limit=100');assert.deepEqual(after.map(item=>[item.id,item.version]).sort(),before.map(item=>[item.id,item.version]).sort());report.originalTrips=before.length;report.remainingTrips=after.length;report.cleanupPassed=true;}finally{await fs.writeFile(evidenceDir+'/verification.json',JSON.stringify(report,null,2));}}
console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,originalTrips:report.originalTrips,remainingTrips:report.remainingTrips}));
