import {useState} from 'react';
import type {NormalizedPlan} from '../sdk/index.js';

const dayCount=(start:string,end:string)=>(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000+1;
const endForDays=(start:string,count:number)=>new Date(Date.parse(start+'T00:00:00Z')+(count-1)*86400000).toISOString().slice(0,10);

export function TripDurationEditor({plan,disabled,onApply}:{plan:NormalizedPlan;disabled:boolean;onApply:(endDate:string,startDate?:string)=>Promise<boolean>}){
  const [startDate,setStartDate]=useState(plan.startDate);
  const [days,setDays]=useState(String(plan.days.length));
  const [endDate,setEndDate]=useState(plan.endDate);
  const [error,setError]=useState('');
  const [applying,setApplying]=useState(false);
  return <form className="rounded-2xl bg-white/80 border border-black/10 p-3.5 space-y-3" aria-label="调整行程天数" onSubmit={async event=>{
    event.preventDefault();setError('');
    const count=dayCount(startDate,endDate);
    if(!Number.isInteger(count)||count<1||count>31||Number(days)!==count){setError('行程应为连续 1 至 31 天');return;}
    setApplying(true);
    try{if(!await onApply(endDate,startDate)){setDays(String(plan.days.length));setStartDate(plan.startDate);setEndDate(plan.endDate);}}
    catch(err){setError(err instanceof Error?err.message:'调整天数失败');}
    finally{setApplying(false);}
  }}>
    <fieldset disabled={disabled||applying} className="space-y-3">
      <div className="text-xs font-semibold">日期与行程天数</div>
      <label className="block text-xs">出发日期
        <input aria-label="行程出发日期" type="date" required value={startDate} onChange={event=>{
          const value=event.target.value;setStartDate(value);setError('');
          if(value&&Number.isInteger(Number(days))&&Number(days)>=1&&Number(days)<=31)setEndDate(endForDays(value,Number(days)));
        }} className="mt-1 w-full h-9 rounded-xl border border-black/10 bg-[#F5F5F7] px-2 text-[#1D1D1F]" />
      </label>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <label>游玩天数
          <input aria-label="游玩天数" type="number" required min="1" max="31" step="1" value={days} onChange={event=>{
            const value=event.target.value;setDays(value);setError('');
            if(startDate&&Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=31)setEndDate(endForDays(startDate,Number(value)));
          }} className="mt-1 w-full h-9 rounded-xl border border-black/10 bg-[#F5F5F7] px-2 text-[#1D1D1F]" />
        </label>
        <label>结束日期
          <input aria-label="行程结束日期" type="date" required min={startDate} max={startDate?endForDays(startDate,31):undefined} value={endDate} onChange={event=>{
            const value=event.target.value;setEndDate(value);setError('');
            const count=dayCount(startDate,value);setDays(Number.isFinite(count)?String(count):'');
          }} className="mt-1 w-full h-9 rounded-xl border border-black/10 bg-[#F5F5F7] px-2 text-[#1D1D1F]" />
        </label>
      </div>
      <p className="text-[11px] text-[#6E6E73]">修改出发日会整体平移原安排和日期费用，路线待重查；延长补空白日，缩短有内容时需确认。应用后保存更改。</p>
      {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
      <button type="submit" disabled={endDate===plan.endDate&&startDate===plan.startDate} className="rounded-full bg-[#0071E3] text-white text-xs px-4 py-2 disabled:opacity-45">{applying?'调整中…':'应用天数调整'}</button>
    </fieldset>
  </form>;
}
