/** 与 contracts 模块及实际HTTP接口对应；不包含页面布局。日期YYYY-MM-DD，时间HH:mm，坐标GCJ-02。 */
export interface Source {title:string;url:string|null;kind:string}
export interface Place {id:string;name:string;address:string|null;longitude:number;latitude:number;city:string|null;adcode:string|null;type:string|null;imageUrls:string[];source:string;rating?:string|null;costHint?:string|null;distanceMeters?:number|null}
export interface Visit {id:string;poiId:string;name:string;address:string|null;longitude:number;latitude:number;arrivalTime:string|null;stayMinutes:number;category:string|null;notes:string|null;imageUrls:string[]}
export type TransportMode='DRIVING'|'WALKING'|'BICYCLING'|'TRANSIT';
export interface RouteLeg {fromVisitId:string;toVisitId:string;mode:TransportMode;distanceMeters:number|null;durationSeconds:number|null;polylines:string[];status:'AVAILABLE'|'UNAVAILABLE'|'PENDING';message:string|null}
export interface HotelStay {place:Place;priceRange?:string|null;rating?:string|null;distance?:string|null;estimatedCost:number;note?:string|null}
export interface MealPlan {type:'breakfast'|'lunch'|'dinner';place:Place;description?:string|null;estimatedCost:number}
export interface Day {date:string;title:string|null;stops:Visit[];hotels:Place[];meals:Place[];routes:RouteLeg[];city?:string|null;transferDay?:boolean;transferInfo?:string|null;transportation?:string|null;accommodation?:string|null;hotel?:HotelStay|null;mealPlans?:MealPlan[]}
export type NormalizedDay=Day & {title:string;city:string|null;transferDay:boolean;transferInfo:string|null;transportation:string|null;accommodation:string|null;hotel:HotelStay|null;mealPlans:MealPlan[]};
export type BudgetCategory='TRANSPORT'|'INTER_CITY_TRANSPORT'|'ACCOMMODATION'|'FOOD'|'TICKET'|'OTHER';
/** estimatedAmount是估算金额，不代表已支付。date=null表示整段行程共用。 */
export interface BudgetItem {name:string;category:BudgetCategory;date:string|null;estimatedAmount:number;note:string;selectionKey?:string|null}
/** 缺失budgetSpecified视为true；false表示未设预算上限，budget=0此时只是数值占位。 */
export interface Plan {title:string;city:string;startDate:string;endDate:string;budget:number;estimatedCost:number;summary:string|null;days:Day[];sources:Source[];warnings:string[];weather?:Weather[];budgetItems?:BudgetItem[];budgetSpecified?:boolean;cities?:string[]}
export type NormalizedPlan=Omit<Plan,'days'> & {days:NormalizedDay[];weather:Weather[];budgetItems:BudgetItem[];budgetSpecified:boolean;cities:string[]};
export interface Trip {id:string;version:number;plan:Plan;createdAt:string;updatedAt:string}
export interface TaskTripState {taskId:string;tripId:string|null;deleted:boolean}
export interface StopMemory {checkedIn:boolean;checkedInAt:string;feeling:string;rating?:number|null;photos:string[]}
export interface TripSummaryMemory {completed:boolean;completedAt:string;mood?:string|null;rating?:number|null;summary:string;photos:string[]}
export interface TripMemoryRecord {tripId:string;version:number;stops:Record<string,StopMemory>;summary:TripSummaryMemory|null;coverImageUrl:string|null;updatedAt:string}
export interface UploadedTripPhoto {id:string;url:string;contentType:string;sizeBytes:number}
export interface TripSummary {id:string;version:number;title:string;city:string;cities?:string[];startDate:string;endDate:string;updatedAt:string}
export interface Suggestion {id:string;tripId:string;baseVersion:number;status:'PENDING'|'APPLIED'|'CANCELLED';summary:string;before:Plan;proposed:Plan;changes:string[];createdAt:string}
export interface PlanningRequest {mode:'AUTO'|'NOTES';city:string;startDate:string;endDate:string;budget:number;preferences:string|null;notes:string[];baseTripId?:string|null;transportMode?:TransportMode;cities?:{city:string;days:number}[];transportation?:string;accommodation?:string;budgetSpecified?:boolean}
export interface CityStay {city:string;days?:number|null}
/** 与TripstarInputs.AutoRequest保持snake_case；校验和日期解析由服务端执行。 */
export interface TripstarAutoRequest {city?:string|null;cities?:CityStay[]|null;start_date?:string|null;end_date?:string|null;travel_days?:number|null;transportation?:string|null;accommodation?:string|null;preferences?:string[]|null;free_text_input?:string|null;language?:string|null;budget?:number|null}
/** 笔记输入不需要预填city、end_date或travel_days，预算null表示未设上限。 */
export interface TripstarNoteRequest {share_text?:string|null;note_content?:string|null;requirement?:string|null;start_date?:string|null;budget?:number|null}
export type TaskStatus='QUEUED'|'RUNNING'|'SUCCEEDED'|'FAILED'|'CANCELLED'|'INTERRUPTED';
export interface PlanningTarget {tripId:string;expectedVersion:number}
export interface Task {id:string;status:TaskStatus;stage:string;request:PlanningRequest|null;result:Plan|null;suggestionId:string|null;errorCode:string|null;errorMessage:string|null;createdAt:string;updatedAt:string;target?:PlanningTarget|null}
export interface TaskEvent {id:number;taskId:string;type:string;stage:string;message:string;data:unknown;createdAt:string}
export interface Forecast {date:string;dayWeather:string|null;nightWeather:string|null;dayTemp:string|null;nightTemp:string|null}
export interface Weather {city:string;adcode:string;reportTime:string|null;source:string;forecasts:Forecast[];limitation:string|null}
export interface Route {mode:string;distanceMeters:number;durationSeconds:number;polylines:string[];source:string}
export interface Note {id:string;title:string;text:string;url:string|null;imageUrls:string[];source:string}
export interface NoteHit {id:string;title:string;url:string}
export interface Capability {name:string;configured:boolean;message:string}
export interface TripGraph {tripId:string;version:number;nodes:Array<{id:string;type:string;label:string;data:Record<string,unknown>}>;edges:Array<{id:string;source:string;target:string;type:string;data:Record<string,unknown>}>}
export interface ResourceProbeRequest {capability:'AMAP'|'XIAOHONGSHU';city?:string;keyword?:string;noteInput?:string}
export interface ModelProbeRequest {capability:'TEXT'|'TOOLS'|'VISION'}
export interface ProbeResult {capability:string;configured:boolean;success:boolean;code:string;message:string;durationMillis:number;details:Record<string,unknown>}
