import type {TripstarAutoRequest, TripstarNoteRequest} from '../sdk/index.js';
import {getLocalIsoDate} from './localDate.js';

export interface PlanningPrefill {mode:'AUTO'|'NOTES';data:TripstarAutoRequest|TripstarNoteRequest}
export function buildPlanningPrefill(input:{cityInput:string;startDate:string;endDate:string;budgetInput:string;preferenceNote:string;noteInput:string;defaultStartDate?:string}):PlanningPrefill {
  const names=input.cityInput.split(/[,，、\s]+/u).map(value=>value.trim()).filter(Boolean);
  const budget=input.budgetInput.trim()===''?null:Number(input.budgetInput);
  if(budget!==null&&(!Number.isFinite(budget)||budget<0))throw new Error('预算上限请填写非负数字，或留空表示未设上限');
  const guide=input.noteInput.trim(),preference=input.preferenceNote.trim();
  const parseDate=(date:string)=>{
    const timestamp=Date.parse(`${date}T00:00:00Z`);
    if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date)throw new Error('请选择有效的出发和结束日期');
    return timestamp;
  };
  if(guide&&input.endDate&&!input.startDate)throw new Error('选择结束日期时，请同时选择出发日期');
  const startDate=input.startDate||(guide?'':input.defaultStartDate||getLocalIsoDate());
  const start=startDate?parseDate(startDate):null;
  const endDate=input.endDate||(guide?'':new Date(start!+2*86400000).toISOString().slice(0,10));
  const end=endDate?parseDate(endDate):null;
  const totalDays=start!==null&&end!==null?(end-start)/86400000+1:null;
  if(totalDays!==null&&(!Number.isInteger(totalDays)||totalDays<1||totalDays>31))throw new Error('行程日期应为连续 1 至 31 天');
  if(totalDays!==null&&names.length>totalDays)throw new Error('旅行天数少于目的地数量，请延长日期或减少城市');
  const cities=totalDays===null?[]:names.map((city,index)=>({city,days:Math.floor(totalDays/names.length)+(index<totalDays%names.length?1:0)}));
  if(guide){
    const link=/https?:\/\/|xhslink\.com|xiaohongshu\.com/i.test(guide);
    return {mode:'NOTES',data:{share_text:link?guide:null,note_content:link?null:guide,
      requirement:[cities.length?`目的地安排：${cities.map(item=>`${item.city} ${item.days}天`).join(' → ')}`:names.length?`目的地：${names.join(' → ')}`:'',
        totalDays!==null&&!cities.length?`旅行天数：${totalDays}天`:'',preference].filter(Boolean).join('；')||null,
      start_date:startDate||null,budget,
      // Kept for editing the same constraints in the detailed form; not an API override.
      ...{cities},
    }};
  }
  return {mode:'AUTO',data:{city:names[0]??'',cities,start_date:startDate,end_date:endDate,travel_days:totalDays!,
    preferences:preference?[preference]:[],free_text_input:preference||null,budget,language:'zh-CN'}};
}
