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
function rebuildRoutes(before:Day,after:Day,transportMode:TransportMode):void {
  mode(transportMode);
  after.routes=after.stops.slice(1).map((to,index)=>{
    const from=after.stops[index],oldIndex=before.stops.findIndex(stop=>stop.id===from.id);
    const unchanged=oldIndex>=0&&before.stops[oldIndex+1]?.id===to.id&&endpoint(before.stops[oldIndex])===endpoint(from)&&endpoint(before.stops[oldIndex+1])===endpoint(to);
    const previous=unchanged?before.routes.find(route=>route.fromVisitId===from.id&&route.toVisitId===to.id):undefined;
    return previous?copy(previous):pending(from,to,transportMode);
  });
}
export interface AddPlaceOptions {id:string;index?:number;arrivalTime?:string|null;stayMinutes?:number;category?:string;notes?:string;mode?:TransportMode}
export function addPlace(plan:Plan,date:string,place:Place,options:AddPlaceOptions):NormalizedPlan {
  const result=editable(plan),day=dayAt(result,date),before=copy(day);visitId(options.id);
  if(result.days.some(day=>day.stops.some(stop=>stop.id===options.id)))fail('DUPLICATE_ID','地点安排ID已存在');
  if(!place.id?.trim()||!place.name?.trim()||!Number.isFinite(place.longitude)||Math.abs(place.longitude)>180||!Number.isFinite(place.latitude)||Math.abs(place.latitude)>90)fail('INVALID_VISIT','需要查询得到的有效Place及坐标');
  const index=options.index??day.stops.length;position(index,day.stops.length);
  const stop:Visit={id:options.id,poiId:place.id,name:place.name,address:place.address,longitude:place.longitude,latitude:place.latitude,arrivalTime:options.arrivalTime??null,stayMinutes:options.stayMinutes??60,category:options.category??'ATTRACTION',notes:options.notes??'',imageUrls:copy(place.imageUrls)};
  timing(stop);day.stops.splice(index,0,stop);rebuildRoutes(before,day,options.mode??'DRIVING');return editable(result);
}
export function removeVisit(plan:Plan,id:string,transportMode:TransportMode='DRIVING'):NormalizedPlan {
  const result=editable(plan),found=locate(result,id),before=copy(found.day);
  found.day.stops.splice(found.index,1);rebuildRoutes(before,found.day,transportMode);return result;
}
export function reorderVisits(plan:Plan,date:string,orderedIds:string[],transportMode:TransportMode='DRIVING'):NormalizedPlan {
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
  rebuildRoutes(beforeSource,found.day,options.mode??'DRIVING');
  if(!sameDay)rebuildRoutes(beforeTarget,target,options.mode??'DRIVING');
  return editable(result);
}
export function setVisitTiming(plan:Plan,id:string,patch:{arrivalTime?:string|null;stayMinutes?:number},transportMode:TransportMode='DRIVING'):NormalizedPlan {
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
    if(!day)return emptyDay(date,index);
    return day.title===`第${oldIndex+1}天`?{...day,title:`第${index+1}天`}:day;
  });result.startDate=startDate;result.endDate=endDate;
  result.budgetItems=result.budgetItems.filter(item=>item.date===null||next.includes(item.date));
  if(hadItems)result.estimatedCost=total(result.budgetItems);
  return {ok:true,plan:result};
}
export function setBudgetItems(plan:Plan,items:BudgetItem[]):NormalizedPlan {
  const result=editable(plan);result.budgetItems=copy(items);
  result.budgetItems.forEach(item=>amount(item.estimatedAmount));result.estimatedCost=total(result.budgetItems);
  validateBudgetItems(result);return result;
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
