import {normalizePlan,type NormalizedPlan,type Plan} from '../sdk/index.js';

export const KEEP_DAILY_PREFERENCES='__LUTU_KEEP_DAILY__';
export const KEEP_DAILY_LABEL='沿用原行程逐日偏好';
export interface TripPreferencesPatch {
  scope:'all'|'day';date?:string;transportation?:string|null;accommodation?:string|null;
}
export function preferenceValueForForm(plan:Plan,key:'transportation'|'accommodation'):string {
  const values=[...new Set(plan.days.map(day=>day[key]?.trim()||null))];
  return values.length===1&&values[0]!==null?values[0]:KEEP_DAILY_PREFERENCES;
}
/** Only preference text changes; selected merchants, route modes and estimates stay untouched. */
export function updatePlanPreferences(plan:Plan,patch:TripPreferencesPatch):NormalizedPlan {
  const result=normalizePlan(plan);
  if(!['all','day'].includes(patch.scope))throw new Error('请选择整程或指定日期');
  const selected=patch.scope==='all'?result.days:result.days.filter(day=>day.date===patch.date);
  if(!selected.length)throw new Error('未找到要修改偏好的日期');
  for(const key of ['transportation','accommodation'] as const){
    if(patch[key]===undefined)continue;
    if(patch[key]!==null&&typeof patch[key]!=='string')throw new Error('偏好应为文字或留空');
    if(patch[key]===KEEP_DAILY_PREFERENCES)throw new Error('继承选项仅用于AI调整，请直接填写偏好');
    for(const day of selected)day[key]=patch[key]?.trim()||null;
  }
  return result;
}
export function submittedAdjustmentPreference(value:string,adjusting:boolean,changed:boolean):string|null {
  return adjusting&&!changed?KEEP_DAILY_PREFERENCES:value||null;
}
