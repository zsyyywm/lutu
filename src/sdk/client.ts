import type {Plan,Trip,TripSummary,TaskTripState,StopMemory,TripSummaryMemory,TripMemoryRecord,UploadedTripPhoto,Suggestion,PlanningRequest,PlanningTarget,Task,TaskEvent,Place,Weather,Route,Note,NoteHit,Capability,TransportMode,TripGraph,ResourceProbeRequest,ModelProbeRequest,ProbeResult,TripstarAutoRequest,TripstarNoteRequest} from './models.js';
import {normalizePlan} from './planEditor.js';
export class ApiError extends Error {
  constructor(public readonly status:number,public readonly code:string,message:string){super(message);this.name='ApiError';}
}
/** 由未来的Vue/React前端调用，保留原型设计自由。 */
export function createTravelApi(base='http://127.0.0.1:18080') {
  base=base.replace(/\/+$/,'');
  const id=(value:string)=>encodeURIComponent(value);
  async function responseFor(path:string,method='GET',body?:unknown):Promise<Response>{
    let response:Response;
    try{response=await fetch(base+path,{method,headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}
    catch{throw new ApiError(0,'NETWORK_ERROR','无法连接服务，请检查服务是否启动及网络连接');}
    if(!response.ok){
      let error:{code?:unknown;message?:unknown}={};
      try{const data:unknown=await response.json();if(data!==null&&typeof data==='object')error=data;}catch{/* 非JSON网关错误也保留HTTP状态。 */}
      throw new ApiError(response.status,typeof error.code==='string'?error.code:'HTTP_ERROR',typeof error.message==='string'?error.message:`请求失败（HTTP ${response.status}）`);
    }
    return response;
  }
  async function request<T>(path:string,method='GET',body?:unknown):Promise<T>{
    const response=await responseFor(path,method,body);
    if(response.status===204)return undefined as T;
    try{return await response.json() as T;}
    catch{throw new ApiError(response.status,'INVALID_RESPONSE','服务未返回有效的JSON数据');}
  }
  const trip=(value:Trip):Trip=>({...value,plan:normalizePlan(value.plan)});
  const task=(value:Task):Task=>({...value,result:value.result?normalizePlan(value.result):null});
  const suggestion=(value:Suggestion):Suggestion=>({...value,before:normalizePlan(value.before),proposed:normalizePlan(value.proposed)});
  const targetQuery=(target?:PlanningTarget)=>target?'?'+new URLSearchParams({baseTripId:target.tripId,expectedVersion:String(target.expectedVersion)}):'';
  const photoUrl=(url:string)=>url.startsWith('/api/trips/')?base+url:url;
  const photoPath=(url:string)=>base&&url.startsWith(base+'/api/trips/')?url.slice(base.length):url;
  const photos=<T extends {photos:string[]}>(value:T,convert:(url:string)=>string):T=>({...value,photos:value.photos.map(convert)});
  const memory=(value:TripMemoryRecord):TripMemoryRecord=>({...value,
    stops:Object.fromEntries(Object.entries(value.stops).map(([visitId,stop])=>[visitId,photos(stop,photoUrl)])),
    summary:value.summary?photos(value.summary,photoUrl):null,coverImageUrl:value.coverImageUrl?photoUrl(value.coverImageUrl):null});
  return {
    listTrips:(limit=30)=>request<TripSummary[]>('/api/trips?'+new URLSearchParams({limit:String(limit)})),
    getTrip:(tripId:string)=>request<Trip>('/api/trips/'+id(tripId)).then(trip),
    createTrip:(plan:Plan)=>request<Trip>('/api/trips','POST',normalizePlan(plan)).then(trip),
    updateTrip:(tripId:string,expectedVersion:number,plan:Plan)=>request<Trip>('/api/trips/'+id(tripId),'PUT',{expectedVersion,plan:normalizePlan(plan)}).then(trip),
    deleteTrip:(tripId:string,expectedVersion:number)=>request<void>(`/api/trips/${id(tripId)}?expectedVersion=${expectedVersion}`,'DELETE'),
    getTripMemory:(tripId:string)=>request<TripMemoryRecord>(`/api/trips/${id(tripId)}/memory`).then(memory),
    saveStopMemory:(tripId:string,visitId:string,expectedVersion:number,value:StopMemory)=>request<TripMemoryRecord>(`/api/trips/${id(tripId)}/memory/stops/${id(visitId)}`,'PUT',{expectedVersion,memory:photos(value,photoPath)}).then(memory),
    deleteStopMemory:(tripId:string,visitId:string,expectedVersion:number)=>request<TripMemoryRecord>(`/api/trips/${id(tripId)}/memory/stops/${id(visitId)}?expectedVersion=${expectedVersion}`,'DELETE').then(memory),
    saveTripSummaryMemory:(tripId:string,expectedVersion:number,value:TripSummaryMemory)=>request<TripMemoryRecord>(`/api/trips/${id(tripId)}/memory/summary`,'PUT',{expectedVersion,summary:photos(value,photoPath)}).then(memory),
    saveTripCover:(tripId:string,expectedVersion:number,coverImageUrl:string|null)=>request<TripMemoryRecord>(`/api/trips/${id(tripId)}/memory/cover`,'PUT',{expectedVersion,coverImageUrl:coverImageUrl===null?null:photoPath(coverImageUrl)}).then(memory),
    uploadTripPhoto:(tripId:string,dataUrl:string)=>request<UploadedTripPhoto>(`/api/trips/${id(tripId)}/photos`,'POST',{dataUrl}).then(value=>({...value,url:photoUrl(value.url)})),
    listSuggestions:(tripId:string)=>request<Suggestion[]>(`/api/trips/${id(tripId)}/suggestions`).then(values=>values.map(suggestion)),
    getSuggestion:(tripId:string,suggestionId:string)=>request<Suggestion>(`/api/trips/${id(tripId)}/suggestions/${id(suggestionId)}`).then(suggestion),
    applySuggestion:(tripId:string,suggestionId:string)=>request<Trip>(`/api/trips/${id(tripId)}/suggestions/${id(suggestionId)}/apply`,'POST').then(trip),
    cancelSuggestion:(tripId:string,suggestionId:string)=>request<Suggestion>(`/api/trips/${id(tripId)}/suggestions/${id(suggestionId)}/cancel`,'POST').then(suggestion),
    submitTask:(input:PlanningRequest)=>request<Task>('/api/planning/tasks','POST',input).then(task),
    submitAutoTrip:(input:TripstarAutoRequest,target?:PlanningTarget)=>request<Task>('/api/planning/auto-tasks'+targetQuery(target),'POST',input).then(task),
    submitNoteTrip:(input:TripstarNoteRequest,target?:PlanningTarget)=>request<Task>('/api/planning/note-tasks'+targetQuery(target),'POST',input).then(task),
    listTasks:()=>request<Task[]>('/api/planning/tasks').then(values=>values.map(task)),
    getTask:(taskId:string)=>request<Task>('/api/planning/tasks/'+id(taskId)).then(task),
    getTaskInput:(taskId:string)=>request<unknown>(`/api/planning/tasks/${id(taskId)}/input`),
    saveTaskResult:(taskId:string,plan?:Plan)=>request<Trip>(`/api/planning/tasks/${id(taskId)}/save`,'POST',plan===undefined?undefined:{plan:normalizePlan(plan)}).then(trip),
    getSavedTaskTrip:(taskId:string)=>request<TaskTripState>(`/api/planning/tasks/${id(taskId)}/saved-trip`),
    cancelTask:(taskId:string)=>request<Task>(`/api/planning/tasks/${id(taskId)}/cancel`,'POST').then(task),
    searchPlaces:(city:string,keyword:string,category?:string)=>request<Place[]>('/api/resources/pois?'+new URLSearchParams({city,keyword,...(category?{category}:{})})),
    nearbyPlaces:(city:string,keyword:string,category:'HOTEL'|'FOOD'|'ALL',location:string,radius=3000)=>request<Place[]>('/api/resources/pois/nearby?'+new URLSearchParams({city,keyword,category,location,radius:String(radius)})),
    weather:(adcode:string)=>request<Weather>('/api/resources/weather?'+new URLSearchParams({adcode})),
    route:(origin:string,destination:string,mode:TransportMode='DRIVING',city?:string,destinationCity?:string)=>request<Route>('/api/resources/routes','POST',{origin,destination,mode,city,destinationCity}),
    searchNotes:(keyword:string,page=1)=>request<NoteHit[]>('/api/resources/notes/search?'+new URLSearchParams({keyword,page:String(page)})),
    readNote:(input:string)=>request<Note>('/api/resources/notes/read','POST',{input}),
    resourceStatus:()=>request<Capability[]>('/api/resources/status'),
    modelStatus:()=>request<Capability[]>('/api/planning/status'),
    // 仅在用户主动诊断时调用；配置真实资源后这些POST可能产生外部API费用。
    probeResource:(input:ResourceProbeRequest)=>request<ProbeResult>('/api/resources/probes','POST',input),
    probeModel:(input:ModelProbeRequest)=>request<ProbeResult>('/api/planning/probes','POST',input),
    getTripGraph:(tripId:string)=>request<TripGraph>(`/api/trips/${id(tripId)}/graph`),
    downloadTripPdf:async(tripId:string):Promise<Blob>=>{
      const response=await responseFor(`/api/trips/${id(tripId)}/exports/pdf`);
      if(!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/pdf'))throw new ApiError(response.status,'INVALID_RESPONSE','服务未返回PDF文件');
      return response.blob();
    },
    subscribeTask:(taskId:string,onEvent:(event:TaskEvent)=>void,onDone:()=>void,onDisconnect?:()=>void,after=0)=>{
      if(!Number.isSafeInteger(after)||after<0)throw new RangeError('事件游标须为非负安全整数');
      const stream=new EventSource(`${base}/api/planning/tasks/${id(taskId)}/events?after=${after}`);
      let closed=false,lastSeen=after;
      const close=()=>{if(!closed){closed=true;stream.close();}};
      for(const type of ['status','stage','request_resolved','stage_result','tool','result','error'])stream.addEventListener(type,(event)=>{
        if(closed||!(event instanceof MessageEvent))return;
        const data=JSON.parse(event.data) as TaskEvent;
        if(data.taskId!==taskId||!Number.isSafeInteger(data.id)||data.id<=lastSeen)return;
        lastSeen=data.id;onEvent(data);
      });
      stream.addEventListener('done',()=>{if(!closed){close();onDone();}});
      // 网络断线交给EventSource自动重连；业务error消息不是网络断线。
      stream.onerror=(event)=>{if(!closed&&!(event instanceof MessageEvent))onDisconnect?.();};
      return close;
    }
  };
}
