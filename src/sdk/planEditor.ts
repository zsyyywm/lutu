import type {Plan,NormalizedPlan,Day,NormalizedDay,Place,Visit,Route,RouteLeg,TransportMode,BudgetItem} from './models.js';

export class PlanEditError extends Error {
  constructor(public readonly code:string,message:string){super(message);this.name='PlanEditError';}
}
function fail(code:string,message:string):never {throw new PlanEditError(code,message);}
// Plan仅包含JSON数据；逐层复制也适用于Vue的响应式对象，不保留输入引用。
function copy<T>(value:T):T {
  if(Array.isArray(value))return value.map(copy) as T;
  if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,copy(item)])) as T;
  return value;
}
function normalizeDay(day:Day):NormalizedDay {
  return {...copy(day),title:day.title??'',city:day.city??null,transferDay:day.transferDay??false,transferInfo:day.transferInfo??null,transportation:day.transportation??null,accommodation:day.accommodation??null,hotel:copy(day.hotel??null),mealPlans:copy(day.mealPlans??[])};
}
export function normalizePlan(plan:Plan):NormalizedPlan {
  return {...copy(plan),weather:copy(plan.weather??[]),budgetItems:copy(plan.budgetItems??[]),budgetSpecified:plan.budgetSpecified??true,cities:copy(plan.cities?.length?plan.cities:[plan.city]),days:plan.days.map(normalizeDay)};
}
function dates(start:string,end:string):string[] {
  const parse=(value:string)=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('INVALID_DATE','日期应为YYYY-MM-DD');
    const stamp=Date.parse(value+'T00:00:00Z');
    if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==value)fail('INVALID_DATE','日期不存在');
    return stamp;
  };
  const first=parse(start),last=parse(end),count=(last-first)/86400000+1;
  if(count<1||count>31)fail('INVALID_DATE','行程应为连续1至31天');
  return Array.from({length:count},(_,index)=>new Date(first+index*86400000).toISOString().slice(0,10));
}
function amount(value:number):void {
  if(typeof value!=='number'||!Number.isFinite(value)||value<0)fail('INVALID_BUDGET','金额应为非负有限数字');
}
// 用十进制整数相加，避免0.1+0.2得到与Java BigDecimal校验不一致的数。
function total(items:BudgetItem[]):number {
  const parts=items.map(item=>{
    const [mantissa,exponent='0']=item.estimatedAmount.toString().toLowerCase().split('e');
    const [integer,fraction='']=mantissa.split('.');
    const scale=fraction.length-Number(exponent);
    return {value:BigInt(integer+fraction),scale};
  });
  const scale=Math.max(0,...parts.map(part=>part.scale));
  const sum=parts.reduce((sum,part)=>sum+part.value*10n**BigInt(scale-part.scale),0n);
  const result=Number(`${sum}e-${scale}`);amount(result);return result;
}
function visitId(id:string):void {
  if(typeof id!=='string'||!id||[...id].length>100||/[\s\u0000-\u001f\u007f]/u.test(id))fail('INVALID_VISIT','地点安排ID应非空、无空白或控制字符，最多100字符');
}
function minutes(time:string):number {return Number(time.slice(0,2))*60+Number(time.slice(3,5));}
function timing(visit:Pick<Visit,'arrivalTime'|'stayMinutes'>):void {
  if(visit.arrivalTime!==null&&(typeof visit.arrivalTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(visit.arrivalTime)))fail('INVALID_VISIT','到达时刻应为HH:mm或null');
  if(!Number.isInteger(visit.stayMinutes)||visit.stayMinutes<1||visit.stayMinutes>1440)fail('INVALID_VISIT','停留时长应为1至1440的整数分钟');
  if(visit.arrivalTime!==null&&minutes(visit.arrivalTime)+visit.stayMinutes>1440)fail('INVALID_VISIT','到达时刻加停留时长不能超过当天');
}
function position(index:number,length:number):void {
  if(!Number.isInteger(index)||index<0||index>length)fail('INVALID_VISIT','插入位置超出当天范围');
}
function mode(value:TransportMode):void {
  if(!['DRIVING','WALKING','BICYCLING','TRANSIT'].includes(value))fail('INVALID_ROUTE','仅支持公共交通、驾车、步行或骑行');
}
function validateBudgetItems(plan:NormalizedPlan):void {
  for(const item of plan.budgetItems){
    amount(item.estimatedAmount);
    if(typeof item.name!=='string'||!item.name.trim()||!['TRANSPORT','INTER_CITY_TRANSPORT','ACCOMMODATION','FOOD','TICKET','OTHER'].includes(item.category)||typeof item.note!=='string')fail('INVALID_BUDGET','预算明细名称、分类或备注无效');
    if(item.date!==null&&(!plan.days.some(day=>day.date===item.date)))fail('INVALID_BUDGET','预算明细日期须为行程内日期或null');
  }
  if(plan.budgetItems.length&&total(plan.budgetItems)!==plan.estimatedCost)fail('INVALID_BUDGET','明细合计须等于估算总额');
}
function editable(plan:Plan):NormalizedPlan {
  const result=normalizePlan(plan),expected=dates(result.startDate,result.endDate);
  amount(result.budget);amount(result.estimatedCost);
  if(typeof result.title!=='string'||!result.title.trim())fail('INVALID_PLAN','行程标题不能为空');
  if(typeof result.city!=='string'||!result.city.trim())fail('INVALID_PLAN','城市不能为空');
  if(result.days.length!==expected.length||result.days.some((day,index)=>day.date!==expected[index]))fail('INVALID_DATE','每日安排应连续覆盖起止日期');
  const ids=new Set<string>();
  for(const day of result.days){
    for(const stop of day.stops){visitId(stop.id);timing(stop);if(ids.has(stop.id))fail('DUPLICATE_ID','地点安排ID须在整个行程内唯一');ids.add(stop.id);}
  }
  validateBudgetItems(result);return result;
}
function dayAt(plan:Plan,date:string):Day {return plan.days.find(day=>day.date===date)??fail('NOT_FOUND','没有找到该日期');}
function locate(plan:Plan,id:string):{day:Day;index:number;visit:Visit} {
  visitId(id);
  for(const day of plan.days){const index=day.stops.findIndex(stop=>stop.id===id);if(index>=0)return {day,index,visit:day.stops[index]};}
  return fail('NOT_FOUND','没有找到该地点安排');
}
function emptyDay(date:string,index:number):NormalizedDay {return normalizeDay({date,title:`第${index+1}天`,stops:[],hotels:[],meals:[],routes:[]});}
export function createEmptyPlan(input:{city:string;startDate:string;endDate:string;budget:number|null;title?:string;budgetSpecified?:boolean;cities?:string[]}):NormalizedPlan {
  const days=dates(input.startDate,input.endDate).map(emptyDay),budgetSpecified=input.budgetSpecified??input.budget!==null;
  if(budgetSpecified&&input.budget===null)fail('INVALID_BUDGET','已设预算上限时须填写金额');
  const budget=input.budget??0;amount(budget);
  return editable({title:input.title??`${input.city}行程`,city:input.city,startDate:input.startDate,endDate:input.endDate,budget,estimatedCost:0,summary:'',days,sources:[],warnings:[],weather:[],budgetItems:[],budgetSpecified,cities:copy(input.cities)});
}
function endpoint(visit:Visit):string {return JSON.stringify([visit.id,visit.poiId,visit.longitude,visit.latitude,visit.arrivalTime,visit.stayMinutes]);}
function pending(from:Visit,to:Visit,transportMode:TransportMode):RouteLeg {
  mode(transportMode);return {fromVisitId:from.id,toVisitId:to.id,mode:transportMode,distanceMeters:null,durationSeconds:null,polylines:[],status:'PENDING',message:'地点、顺序或时刻已变化，待重新查询路线'};
}
function rebuildRoutes(before:Day,after:Day,transportMode:TransportMode|undefined):void {
  mode(transportMode??'DRIVING');
  after.routes=after.stops.slice(1).map((to,index)=>{
    const from=after.stops[index],oldIndex=before.stops.findIndex(stop=>stop.id===from.id);
    const unchanged=oldIndex>=0&&before.stops[oldIndex+1]?.id===to.id&&endpoint(before.stops[oldIndex])===endpoint(from)&&endpoint(before.stops[oldIndex+1])===endpoint(to);
    const previous=before.routes.find(route=>route.fromVisitId===from.id&&route.toVisitId===to.id);
    return unchanged&&previous?copy(previous):pending(from,to,transportMode??previous?.mode??'DRIVING');
  });
}
export interface AddPlaceOptions {id:string;index?:number;arrivalTime?:string|null;stayMinutes?:number;category?:string;notes?:string;mode?:TransportMode}
export interface HospitalityOptions {kind:'HOTEL'|'FOOD';mealType?:'breakfast'|'lunch'|'dinner';estimatedCost:number;notes?:string;replace?:boolean}
export type HospitalityTarget=Pick<HospitalityOptions,'kind'|'mealType'>;
export interface HospitalityPatch {estimatedCost?:number;notes?:string}
function hospitalityTarget(target:HospitalityTarget):void {
  if(!['HOTEL','FOOD'].includes(target.kind))fail('INVALID_VISIT','请选择餐饮或住宿');
  if(target.kind==='FOOD'&&!['breakfast','lunch','dinner'].includes(target.mealType??''))fail('INVALID_VISIT','请选择早餐、午餐或晚餐');
}
export function hospitalitySelectionKey(date:string,target:HospitalityTarget):string {
  hospitalityTarget(target);return `${date}|${target.kind}${target.kind==='FOOD'?`|${target.mealType}`:''}`;
}
function hospitalitySlots(plan:NormalizedPlan){
  return plan.days.flatMap(day=>[
    ...(day.hotel?[{key:hospitalitySelectionKey(day.date,{kind:'HOTEL'}),date:day.date,category:'ACCOMMODATION',cost:day.hotel.estimatedCost??0,name:day.hotel.place.name,label:'住宿'}]:[]),
    ...day.mealPlans.map(meal=>({key:hospitalitySelectionKey(day.date,{kind:'FOOD',mealType:meal.type}),date:day.date,category:'FOOD',cost:meal.estimatedCost??0,name:meal.place.name,label:{breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[meal.type]})),
  ]);
}
/** Legacy association requires an exact, unique merchant/slot/date/amount match, never keyword guessing. */
function budgetSelections(plan:NormalizedPlan):Map<BudgetItem,string> {
  const slots=hospitalitySlots(plan),links=new Map<BudgetItem,string>();
  for(const item of plan.budgetItems)if(item.selectionKey)links.set(item,item.selectionKey);
  const occupied=new Set(links.values());
  const candidates=new Map<BudgetItem,string>();
  for(const item of plan.budgetItems){
    if(item.selectionKey)continue;
    const matches=slots.filter(slot=>!occupied.has(slot.key)&&item.category===slot.category&&item.date===slot.date&&item.estimatedAmount===slot.cost
      &&[`${slot.name}（${slot.label}）`,`${slot.name}(${slot.label})`,`${slot.name}${slot.label}`].includes(item.name));
    if(matches.length===1)candidates.set(item,matches[0].key);
  }
  for(const [item,key] of candidates)if([...candidates.values()].filter(candidate=>candidate===key).length===1)links.set(item,key);
  return links;
}
/** Editor copies preserve stable selection identity while names and notes remain freely editable. */
export function budgetItemsForEditing(plan:Plan):BudgetItem[] {
  const result=editable(plan),links=budgetSelections(result);
  return result.budgetItems.map(item=>links.has(item)?{...item,selectionKey:links.get(item)!}:item);
}
export function validateBudgetSelectionLinks(plan:NormalizedPlan):void {
  const slots=new Map(hospitalitySlots(plan).map(slot=>[slot.key,slot]));
  for(const item of plan.budgetItems){
    if(item.selectionKey===undefined||item.selectionKey===null)continue;
    const slot=slots.get(item.selectionKey);
    if(!slot||item.category!==slot.category||item.date!==slot.date)fail('INVALID_BUDGET','关联食宿的预算日期和分类须与原安排一致，请在食宿中修改');
  }
}
function reconcileHospitalityCost(result:NormalizedPlan,date:string,target:HospitalityTarget,old:{place:Place;estimatedCost:number}|null|undefined,next:{place:Place;estimatedCost:number}|null):void {
  const oldCost=old?.estimatedCost??0,newCost=next?.estimatedCost??0,category=target.kind==='HOTEL'?'ACCOMMODATION':'FOOD';
  if(old&&next&&old.place.id===next.place.id&&oldCost===newCost)return;
  const mealLabel=target.kind==='FOOD'?{breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[target.mealType!]:null;
  const sumAmounts=(...values:number[])=>total(values.map(estimatedAmount=>({estimatedAmount})) as BudgetItem[]);
  result.estimatedCost=sumAmounts(result.estimatedCost,-oldCost,newCost);
  if(!result.budgetItems.length)return;
  const key=hospitalitySelectionKey(date,target),links=budgetSelections(result);
  const targetRows=result.budgetItems.filter(item=>links.get(item)===key);
  const template=old&&next&&old.place.id===next.place.id&&targetRows.length===1&&targetRows[0].estimatedAmount===oldCost?copy(targetRows[0]):null;
  let remaining=oldCost;
  const consumed=new Set<BudgetItem>();
  const priority=(item:BudgetItem)=>Number(links.get(item)===key)*4+Number(item.date===date);
  const candidates=result.budgetItems.filter(item=>item.category===category&&(item.date===date||item.date===null)&&(!links.has(item)||links.get(item)===key)).sort((a,b)=>priority(b)-priority(a));
  if(old&&oldCost===0)for(const row of targetRows)if(row.estimatedAmount===0)consumed.add(row);
  for(const item of candidates){
    if(!remaining)break;
    const deduction=Math.min(item.estimatedAmount,remaining);
    if(deduction>0)consumed.add(item);
    item.estimatedAmount=sumAmounts(item.estimatedAmount,-deduction);
    remaining=sumAmounts(remaining,-deduction);
    if(deduction>0&&item.estimatedAmount>0)item.note=[item.note,'已扣除变更食宿的原估算费用'].filter(Boolean).join('；');
  }
  if(remaining)fail('INVALID_BUDGET','原食宿费用与预算分类不一致，请先核对预算明细');
  result.budgetItems=result.budgetItems.filter(item=>!consumed.has(item)||item.estimatedAmount!==0);
  // A leftover category allocation is no longer the selected slot's cost.
  for(const item of result.budgetItems)if(links.get(item)===key)delete item.selectionKey;
  if(next)result.budgetItems.push({...template,name:template?.name??`${next.place.name}（${target.kind==='HOTEL'?'住宿':mealLabel}）`,category,date,estimatedAmount:newCost,note:template?.note??'用户确认的估算费用',selectionKey:key});
}
/** Add explicitly selected food/lodging and reconcile its user-confirmed estimate. */
export function setHospitality(plan:Plan,date:string,place:Place,options:HospitalityOptions):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date);
  if(!place.id?.trim()||!place.name?.trim()||!Number.isFinite(place.longitude)||Math.abs(place.longitude)>180||!Number.isFinite(place.latitude)||Math.abs(place.latitude)>90)fail('INVALID_VISIT','需要有效的地点及坐标');
  hospitalityTarget(options);
  amount(options.estimatedCost);
  const oldHotel=day.hotel,oldMeal=day.mealPlans?.find(meal=>meal.type===options.mealType);
  const old=options.kind==='HOTEL'?oldHotel:oldMeal;
  if(old&&!options.replace)fail('REPLACEMENT_REQUIRED','该日期已有对应食宿，请确认是否替换');
  const samePlace=old?.place.id===place.id;
  const selectedPlace=samePlace?old!.place:place;
  reconcileHospitalityCost(result,date,options,old,{place:selectedPlace,estimatedCost:options.estimatedCost});
  if(options.kind==='HOTEL')day.hotel={...(samePlace?oldHotel:{}),place:copy(selectedPlace),estimatedCost:options.estimatedCost,...(options.notes!==undefined?{note:options.notes}:samePlace?{}:{note:''})};
  else {
    day.mealPlans=(day.mealPlans??[]).filter(meal=>meal.type!==options.mealType);
    day.mealPlans.push({...(samePlace?oldMeal:{}),type:options.mealType!,place:copy(selectedPlace),estimatedCost:options.estimatedCost,...(options.notes!==undefined?{description:options.notes}:samePlace?{}:{description:''})});
    day.mealPlans.sort((a,b)=>['breakfast','lunch','dinner'].indexOf(a.type)-['breakfast','lunch','dinner'].indexOf(b.type));
  }
  return editable(result);
}
/** Edit a selected slot without re-querying or replacing its POI/provider metadata. */
export function updateHospitality(plan:Plan,date:string,target:HospitalityTarget,patch:HospitalityPatch):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date);hospitalityTarget(target);
  const old=target.kind==='HOTEL'?day.hotel:day.mealPlans?.find(meal=>meal.type===target.mealType);
  if(!old)fail('NOT_FOUND','该日期没有对应食宿安排');
  if(patch.notes!==undefined&&typeof patch.notes!=='string')fail('INVALID_VISIT','食宿备注应为文本');
  if(patch.estimatedCost!==undefined){amount(patch.estimatedCost);if(patch.estimatedCost!==old.estimatedCost)return setHospitality(result,date,old.place,{...target,...patch,estimatedCost:patch.estimatedCost,replace:true});}
  if(patch.notes!==undefined){if(target.kind==='HOTEL')day.hotel!.note=patch.notes;else day.mealPlans!.find(meal=>meal.type===target.mealType)!.description=patch.notes;}
  return editable(result);
}
/** Remove one selected slot only; available POI candidates and unrelated meals remain intact. */
export function removeHospitality(plan:Plan,date:string,target:HospitalityTarget):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date);hospitalityTarget(target);
  const old=target.kind==='HOTEL'?day.hotel:day.mealPlans?.find(meal=>meal.type===target.mealType);
  if(!old)fail('NOT_FOUND','该日期没有对应食宿安排');
  reconcileHospitalityCost(result,date,target,old,null);
  if(target.kind==='HOTEL')day.hotel=null;
  else day.mealPlans=day.mealPlans!.filter(meal=>meal.type!==target.mealType);
  return editable(result);
}
export function addPlace(plan:Plan,date:string,place:Place,options:AddPlaceOptions):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date),before=copy(day);visitId(options.id);
  if(result.days.some(day=>day.stops.some(stop=>stop.id===options.id)))fail('DUPLICATE_ID','地点安排ID已存在');
  if(!place.id?.trim()||!place.name?.trim()||!Number.isFinite(place.longitude)||Math.abs(place.longitude)>180||!Number.isFinite(place.latitude)||Math.abs(place.latitude)>90)fail('INVALID_VISIT','需要查询得到的有效Place及坐标');
  const index=options.index??day.stops.length;position(index,day.stops.length);
  const stop:Visit={id:options.id,poiId:place.id,name:place.name,address:place.address,longitude:place.longitude,latitude:place.latitude,arrivalTime:options.arrivalTime??null,stayMinutes:options.stayMinutes??60,category:options.category??'ATTRACTION',notes:options.notes??'',imageUrls:copy(place.imageUrls)};
  timing(stop);day.stops.splice(index,0,stop);rebuildRoutes(before,day,options.mode);return editable(result);
}
export function removeVisit(plan:Plan,id:string,transportMode?:TransportMode):NormalizedPlan {
  const result=editable(plan),found=locate(result,id),before=copy(found.day);
  found.day.stops.splice(found.index,1);rebuildRoutes(before,found.day,transportMode);return result;
}
export function reorderVisits(plan:Plan,date:string,orderedIds:string[],transportMode?:TransportMode):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date),before=copy(day);
  if(orderedIds.length!==day.stops.length||new Set(orderedIds).size!==orderedIds.length||orderedIds.some(id=>!day.stops.some(stop=>stop.id===id)))fail('INVALID_VISIT','排序必须恰好包含当天所有地点ID且不重复');
  day.stops=orderedIds.map(id=>day.stops.find(stop=>stop.id===id)!);rebuildRoutes(before,day,transportMode);return result;
}
export function moveVisit(plan:Plan,id:string,targetDate:string,index:number,options:{arrivalTime?:string|null;mode?:TransportMode}={}):NormalizedPlan {
  const result=editable(plan),found=locate(result,id),target=dayAt(result,targetDate),beforeSource=copy(found.day),beforeTarget=copy(target);
  const sameDay=found.day===target;position(index,target.stops.length-(sameDay?1:0));
  found.day.stops.splice(found.index,1);
  if(!sameDay)found.visit.arrivalTime=options.arrivalTime??null;
  else if(options.arrivalTime!==undefined)found.visit.arrivalTime=options.arrivalTime;
  timing(found.visit);target.stops.splice(index,0,found.visit);
  rebuildRoutes(beforeSource,found.day,options.mode);
  if(!sameDay)rebuildRoutes(beforeTarget,target,options.mode);
  return editable(result);
}
export function setVisitTiming(plan:Plan,id:string,patch:{arrivalTime?:string|null;stayMinutes?:number},transportMode?:TransportMode):NormalizedPlan {
  const result=editable(plan),found=locate(result,id),before=copy(found.day);
  if(patch.arrivalTime!==undefined)found.visit.arrivalTime=patch.arrivalTime;
  if(patch.stayMinutes!==undefined)found.visit.stayMinutes=patch.stayMinutes;
  timing(found.visit);rebuildRoutes(before,found.day,transportMode);return result;
}
export interface ScheduleIssue {
  severity:'ERROR'|'WARNING';code:'OUT_OF_ORDER'|'STAY_OVERLAP'|'TRAVEL_TIME_CONFLICT';
  date:string;fromVisitId:string;toVisitId:string;message:string;
}
export interface ScheduleUnverified {
  code:'MISSING_ARRIVAL_TIME'|'ROUTE_MISSING'|'ROUTE_PENDING'|'ROUTE_UNAVAILABLE';
  date:string;visitIds:string[];message:string;
}
export interface ScheduleValidation {hasErrors:boolean;issues:ScheduleIssue[];unverified:ScheduleUnverified[]}
/** 保留用户时刻，只报告确定冲突、交通耗时提醒与未核实项；不保存或自动排程。 */
export function validateSchedule(plan:Plan):ScheduleValidation {
  const result=editable(plan),issues:ScheduleIssue[]=[],unverified:ScheduleUnverified[]=[];
  for(const day of result.days){
    for(let index=0;index<day.stops.length;index++){
      const from=day.stops[index];
      if(from.arrivalTime===null)unverified.push({code:'MISSING_ARRIVAL_TIME',date:day.date,visitIds:[from.id],message:'尚未填写到达时刻，无法核实该地点的时间安排'});
      // 即使中间有未填时刻的地点，也保留可确定的倒序/重叠检查。
      if(from.arrivalTime!==null)for(const to of day.stops.slice(index+1)){
        if(to.arrivalTime===null)continue;
        const start=minutes(from.arrivalTime),next=minutes(to.arrivalTime);
        if(next<start)issues.push({severity:'ERROR',code:'OUT_OF_ORDER',date:day.date,fromVisitId:from.id,toVisitId:to.id,message:'后续地点的到达时刻早于前面地点，请调整时刻或顺序'});
        else if(next<start+from.stayMinutes)issues.push({severity:'ERROR',code:'STAY_OVERLAP',date:day.date,fromVisitId:from.id,toVisitId:to.id,message:'到达后续地点时，前面地点的停留尚未结束'});
      }
      const to=day.stops[index+1];if(!to)continue;
      const route=day.routes.find(leg=>leg.fromVisitId===from.id&&leg.toVisitId===to.id);
      if(!route||route.status!=='AVAILABLE'||route.durationSeconds===null||!Number.isInteger(route.durationSeconds)||route.durationSeconds<0){
        const code=!route?'ROUTE_MISSING':route.status==='PENDING'?'ROUTE_PENDING':'ROUTE_UNAVAILABLE';
        unverified.push({code,date:day.date,visitIds:[from.id,to.id],message:'路段尚未取得有效耗时，无法核实交通时间'});
      } else if(from.arrivalTime!==null&&to.arrivalTime!==null){
        const end=(minutes(from.arrivalTime)+from.stayMinutes)*60,next=minutes(to.arrivalTime)*60;
        if(next>=end&&next<end+route.durationSeconds)issues.push({severity:'WARNING',code:'TRAVEL_TIME_CONFLICT',date:day.date,fromVisitId:from.id,toVisitId:to.id,message:'按当前查询的交通耗时，地点间预留时间可能不足，请核对安排'});
      }
    }
  }
  return {hasErrors:issues.some(issue=>issue.severity==='ERROR'),issues,unverified};
}
export function renamePlan(plan:Plan,title:string):NormalizedPlan {
  const result=editable(plan);if(typeof title!=='string'||!title.trim()||title.trim().length>120)fail('INVALID_PLAN','行程名称应为1至120个字符');
  result.title=title.trim();return result;
}
export function shiftPlanDates(plan:Plan,startDate:string):NormalizedPlan {
  const result=editable(plan);dates(startDate,startDate);
  const delta=(Date.parse(startDate+'T00:00:00Z')-Date.parse(result.startDate+'T00:00:00Z'))/86400000;
  if(!delta)return result;
  const shifted=(date:string)=>new Date(Date.parse(date+'T00:00:00Z')+delta*86400000).toISOString().slice(0,10);
  result.startDate=startDate;result.endDate=shifted(result.endDate);
  result.days=result.days.map(day=>({...day,date:shifted(day.date),routes:day.routes.map(route=>({...route,status:'PENDING',distanceMeters:null,durationSeconds:null,polylines:[],message:'旅行日期已变化，请重新核对路线'}))}));
  result.budgetItems=result.budgetItems.map(item=>({...item,date:item.date===null?null:shifted(item.date),...(item.selectionKey?{selectionKey:shifted(item.selectionKey.slice(0,10))+item.selectionKey.slice(10)}:{})}));
  // Forecasts are facts for calendar dates, never shift weather to another date.
  return editable(result);
}
export type DayCityChange={ok:true;plan:NormalizedPlan}|{ok:false;code:'CITY_CHANGE_CONFLICT';date:string;oldCity:string;newCity:string};
function synchronizeCities(result:NormalizedPlan,before:Plan):void {
  const key=(city:string)=>city.trim().replace(/市$/,'');
  const oldEdges=new Map(before.days.map((day,index)=>[day.date,JSON.stringify([(index?before.days[index-1].city:null)??before.city,day.city??before.city])]));
  for(const day of result.days)day.city??=result.city;
  result.days.forEach((day,index)=>{
    const city=day.city!,previous=index?result.days[index-1].city!:city;
    const transfer=index>0&&key(previous)!==key(city);
    if(!transfer)day.transferInfo=null;
    else if(!day.transferDay||oldEdges.get(day.date)!==JSON.stringify([previous,city]))day.transferInfo=`从${previous}前往${city}，城际交通待确认`;
    day.transferDay=transfer;
  });
  result.cities=[...new Set(result.days.map(day=>day.city!))];result.city=result.cities[0];
}
export function setDayCity(plan:Plan,date:string,city:string,options:{clearExisting?:boolean}={}):DayCityChange {
  const result=editable(plan),day=dayAt(result,date);
  for(const item of result.days)item.city??=result.city;
  if(typeof city!=='string'||!city.trim()||city.trim().length>60)fail('INVALID_PLAN','城市名称应为1至60个字符');
  city=city.trim();const oldCity=day.city??result.city;
  if(city.replace(/市$/,'')===oldCity.replace(/市$/,''))return {ok:true,plan:result};
  const datedItems=result.budgetItems.filter(item=>item.date===date);
  const hasContent=Boolean(day.stops.length||day.hotel||day.mealPlans?.length||day.hotels.length||day.meals.length||day.routes.length||datedItems.length);
  if(hasContent&&!options.clearExisting)return {ok:false,code:'CITY_CHANGE_CONFLICT',date,oldCity,newCity:city};
  if(hasContent){
    const selected=total([...(day.hotel?[day.hotel.estimatedCost??0]:[]),...(day.mealPlans??[]).map(meal=>meal.estimatedCost??0)].map(estimatedAmount=>({estimatedAmount})) as BudgetItem[]);
    const hadItems=result.budgetItems.length>0;
    day.stops=[];day.hotel=null;day.mealPlans=[];day.hotels=[];day.meals=[];day.routes=[];day.title=`第${result.days.findIndex(item=>item.date===date)+1}天`;
    result.budgetItems=result.budgetItems.filter(item=>item.date!==date);
    result.estimatedCost=hadItems?total(result.budgetItems):result.estimatedCost>=selected?total([{estimatedAmount:result.estimatedCost},{estimatedAmount:-selected}] as BudgetItem[]):0;
  }
  day.city=city;
  synchronizeCities(result,plan);
  return {ok:true,plan:editable(result)};
}
export type DateRangeChange={ok:true;plan:NormalizedPlan}|{ok:false;code:'DATE_RANGE_CONFLICT';removedDays:Day[];removedBudgetItems:BudgetItem[]};
export function resizeDates(plan:Plan,startDate:string,endDate:string,options:{confirmRemoval?:boolean}={}):DateRangeChange {
  const result=editable(plan),next=dates(startDate,endDate),removed=result.days.filter(day=>!next.includes(day.date));
  const removedBudgetItems=result.budgetItems.filter(item=>item.date!==null&&!next.includes(item.date));
  const hasContent=removed.some(day=>day.stops.length||day.hotels.length||day.meals.length||day.routes.length||day.hotel||day.mealPlans?.length||day.city?.trim()||day.transferDay||day.transferInfo?.trim()||day.transportation?.trim()||day.accommodation?.trim()||(day.title.trim()&&day.title!==`第${result.days.indexOf(day)+1}天`));
  if(!options.confirmRemoval&&(hasContent||removedBudgetItems.length))return {ok:false,code:'DATE_RANGE_CONFLICT',removedDays:copy(removed),removedBudgetItems:copy(removedBudgetItems)};
  const hadItems=result.budgetItems.length>0;
  const previousDays=result.days;
  result.days=next.map((date,index)=>{
    const oldIndex=previousDays.findIndex(day=>day.date===date),day=previousDays[oldIndex];
    if(!day){
      const adjacent=date<previousDays[0].date?previousDays[0]:previousDays[previousDays.length-1];
      return {...emptyDay(date,index),city:adjacent.city??result.city};
    }
    return day.title===`第${oldIndex+1}天`?{...day,title:`第${index+1}天`}:day;
  });result.startDate=startDate;result.endDate=endDate;
  result.budgetItems=result.budgetItems.filter(item=>item.date===null||next.includes(item.date));
  if(hadItems)result.estimatedCost=total(result.budgetItems);
  else if(removed.length){
    const removedCost=total(removed.flatMap(day=>[...(day.hotel?[day.hotel.estimatedCost??0]:[]),...(day.mealPlans??[]).map(meal=>meal.estimatedCost??0)]).map(estimatedAmount=>({estimatedAmount})) as BudgetItem[]);
    const retainedCost=total(result.days.flatMap(day=>[...(day.hotel?[day.hotel.estimatedCost??0]:[]),...(day.mealPlans??[]).map(meal=>meal.estimatedCost??0)]).map(estimatedAmount=>({estimatedAmount})) as BudgetItem[]);
    const remaining=result.estimatedCost>=removedCost?total([{estimatedAmount:result.estimatedCost},{estimatedAmount:-removedCost}] as BudgetItem[]):0;
    result.estimatedCost=Math.max(remaining,retainedCost);
  }
  if(removed.length)synchronizeCities(result,plan);
  return {ok:true,plan:result};
}
export function setBudgetLimit(plan:Plan,budget:number|null):NormalizedPlan {
  const result=editable(plan);
  if(budget!==null)amount(budget);
  result.budget=budget??0;result.budgetSpecified=budget!==null;
  return result;
}
export function setBudgetItems(plan:Plan,items:BudgetItem[]):NormalizedPlan {
  const result=editable(plan);result.budgetItems=copy(items);
  result.budgetItems.forEach(item=>amount(item.estimatedAmount));result.estimatedCost=total(result.budgetItems);
  validateBudgetItems(result);
  for(const category of ['ACCOMMODATION','FOOD'] as const){
    const global=total(result.budgetItems.filter(item=>item.category===category&&item.date===null));
    const deficits=result.days.map(day=>{
      const cost=category==='ACCOMMODATION'?(day.hotel?.estimatedCost??0):total((day.mealPlans??[]).map(meal=>({estimatedAmount:meal.estimatedCost??0})) as BudgetItem[]);
      const allocated=total(result.budgetItems.filter(item=>item.category===category&&item.date===day.date));
      return cost>allocated?total([{estimatedAmount:cost},{estimatedAmount:-allocated}] as BudgetItem[]):0;
    });
    if(total(deficits.map(estimatedAmount=>({estimatedAmount})) as BudgetItem[])>global)fail('INVALID_BUDGET',`${category==='FOOD'?'餐饮':'住宿'}明细低于已选食宿费用，请在食宿中修改金额或补齐对应明细`);
  }
  validateBudgetSelectionLinks(result);
  return result;
}
export interface RouteQuery {date:string;fromVisitId:string;toVisitId:string;origin:string;destination:string;mode:TransportMode;city:string;destinationCity:string;fingerprint:string}
export function getRouteQuery(plan:Plan,date:string,fromVisitId:string,toVisitId:string,transportMode:TransportMode='DRIVING'):RouteQuery {
  const result=editable(plan),day=dayAt(result,date);mode(transportMode);
  const index=day.stops.findIndex(stop=>stop.id===fromVisitId),from=day.stops[index],to=day.stops[index+1];
  if(!from||!to||to.id!==toVisitId)fail('INVALID_ROUTE','路线必须对应当前日期中相邻的地点');
  const currentMode=day.routes.find(route=>route.fromVisitId===from.id&&route.toVisitId===to.id)?.mode??transportMode;
  const city=day.city??result.city;
  return {date,fromVisitId,toVisitId,origin:`${from.longitude},${from.latitude}`,destination:`${to.longitude},${to.latitude}`,mode:transportMode,city,destinationCity:city,fingerprint:JSON.stringify([date,endpoint(from),endpoint(to),transportMode,currentMode,city])};
}
export function pendingRouteQueries(plan:Plan):RouteQuery[] {
  const result=editable(plan),queries:RouteQuery[]=[];
  for(const day of result.days)for(let index=1;index<day.stops.length;index++){
    const from=day.stops[index-1],to=day.stops[index],leg=day.routes.find(route=>route.fromVisitId===from.id&&route.toVisitId===to.id);
    if(!leg||leg.status==='PENDING')queries.push(getRouteQuery(result,day.date,from.id,to.id,leg?.mode??'DRIVING'));
  }
  return queries;
}
function currentQuery(plan:Plan,query:RouteQuery):NormalizedPlan {
  const result=editable(plan);let current:RouteQuery;
  try{current=getRouteQuery(result,query.date,query.fromVisitId,query.toVisitId,query.mode);}catch{fail('STALE_ROUTE','路线请求的地点或日期已变化，请重新查询');}
  if(current.fingerprint!==query.fingerprint||current.origin!==query.origin||current.destination!==query.destination)fail('STALE_ROUTE','路线请求发出后安排已变化，请重新查询');
  return result;
}
function replaceRoute(plan:NormalizedPlan,query:RouteQuery,leg:RouteLeg):NormalizedPlan {
  const day=dayAt(plan,query.date),before=copy(day);rebuildRoutes(before,day,query.mode);
  day.routes=day.routes.map(route=>route.fromVisitId===query.fromVisitId&&route.toVisitId===query.toVisitId?leg:route);return plan;
}
/** 用户切换交通方式或主动重查时先失效旧路线，再取得新的RouteQuery。 */
export function setRouteMode(plan:Plan,date:string,fromVisitId:string,toVisitId:string,transportMode:TransportMode):NormalizedPlan {
  const result=editable(plan),query=getRouteQuery(result,date,fromVisitId,toVisitId,transportMode),day=dayAt(result,date);
  const from=day.stops.find(stop=>stop.id===fromVisitId)!,to=day.stops.find(stop=>stop.id===toVisitId)!;
  return replaceRoute(result,query,pending(from,to,transportMode));
}
export function attachRoute(plan:Plan,query:RouteQuery,route:Route):NormalizedPlan {
  const result=currentQuery(plan,query);
  if(route.mode!==query.mode||!Number.isInteger(route.distanceMeters)||route.distanceMeters<0||!Number.isInteger(route.durationSeconds)||route.durationSeconds<0||!Array.isArray(route.polylines)||route.polylines.some(line=>typeof line!=='string')||(route.distanceMeters>0&&route.polylines.length===0))fail('INVALID_ROUTE','路线距离和耗时须为非负整数，非零距离须提供折线，且模式一致');
  return replaceRoute(result,query,{fromVisitId:query.fromVisitId,toVisitId:query.toVisitId,mode:query.mode,distanceMeters:route.distanceMeters,durationSeconds:route.durationSeconds,polylines:copy(route.polylines),status:'AVAILABLE',message:null});
}
export function markRouteUnavailable(plan:Plan,query:RouteQuery,message:string):NormalizedPlan {
  return replaceRoute(currentQuery(plan,query),query,{fromVisitId:query.fromVisitId,toVisitId:query.toVisitId,mode:query.mode,distanceMeters:null,durationSeconds:null,polylines:[],status:'UNAVAILABLE',message});
}
export interface PlanFieldChange {field:Exclude<keyof Plan,'days'>;before:unknown;after:unknown}
export interface DayChange {date:string;kind:'ADDED'|'REMOVED'|'CHANGED';before:Omit<Day,'stops'>|null;after:Omit<Day,'stops'>|null}
export interface VisitChange {id:string;kind:'ADDED'|'REMOVED'|'CHANGED';beforePosition:{date:string;index:number}|null;afterPosition:{date:string;index:number}|null;before:Visit|null;after:Visit|null}
export interface PlanDiff {fields:PlanFieldChange[];days:DayChange[];visits:VisitChange[]}
export function diffPlans(beforePlan:Plan,afterPlan:Plan):PlanDiff {
  const before=editable(beforePlan),after=editable(afterPlan),diff:PlanDiff={fields:[],days:[],visits:[]};
  const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value!==null&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical((value as Record<string,unknown>)[key])])):value;
  const equal=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  const fields:Array<Exclude<keyof Plan,'days'>>=['title','city','startDate','endDate','budget','estimatedCost','summary','sources','warnings','weather','budgetItems','budgetSpecified','cities'];
  for(const field of fields)if(!equal(before[field],after[field]))diff.fields.push({field,before:copy(before[field]),after:copy(after[field])});
  const details=(day:Day|undefined)=>{if(!day)return null;const {stops,...metadata}=day;return metadata;};
  for(const date of new Set([...before.days,...after.days].map(day=>day.date))){
    const left=details(before.days.find(day=>day.date===date)),right=details(after.days.find(day=>day.date===date));
    if(!equal(left,right))diff.days.push({date,kind:!left?'ADDED':!right?'REMOVED':'CHANGED',before:copy(left),after:copy(right)});
  }
  const entries=(plan:Plan)=>new Map(plan.days.flatMap(day=>day.stops.map((visit,index)=>[visit.id,{visit,position:{date:day.date,index}}] as const)));
  const left=entries(before),right=entries(after);
  for(const id of new Set([...left.keys(),...right.keys()])){
    const old=left.get(id),next=right.get(id);
    if(!equal(old,next))diff.visits.push({id,kind:!old?'ADDED':!next?'REMOVED':'CHANGED',beforePosition:copy(old?.position??null),afterPosition:copy(next?.position??null),before:copy(old?.visit??null),after:copy(next?.visit??null)});
  }
  return diff;
}
