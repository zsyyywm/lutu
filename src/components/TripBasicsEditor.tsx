import {useState} from 'react';
import type {NormalizedPlan} from '../sdk/index.js';
export interface TripBasicsPatch {title:string;cities:Array<{date:string;city:string}>}
export function TripBasicsEditor({plan,onApply,onClose}:{plan:NormalizedPlan;onApply:(patch:TripBasicsPatch)=>Promise<boolean>;onClose:()=>void}){
  const [title,setTitle]=useState(plan.title);
  const [cities,setCities]=useState(plan.days.map(day=>({date:day.date,city:day.city??plan.city})));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  return <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
    <form role="dialog" aria-modal="true" aria-label="编辑行程信息" className="spatial-glass rounded-3xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto" onSubmit={async event=>{
      event.preventDefault();setError('');setBusy(true);
      try{if(await onApply({title,cities}))onClose();}
      catch(err){setError(err instanceof Error?err.message:'修改失败');}
      finally{setBusy(false);}
    }}><fieldset disabled={busy} className="space-y-4">
      <h3 className="font-semibold">编辑行程信息</h3>
      <label className="block text-sm">行程名称<input aria-label="行程名称" required maxLength={120} value={title} onChange={event=>setTitle(event.target.value)} className="mt-1 w-full rounded-xl bg-[#F5F5F7] border border-black/10 p-2 text-[#1D1D1F]" /></label>
      <div className="space-y-3"><div className="text-sm font-medium">每日城市／停留天数</div><p className="text-xs text-[#6E6E73]">逐日分配城市即可调整各城停留天数。有已有安排的日期会先提示冲突，不自动把原地点归到新城市。</p>
        {cities.map((item,index)=><label key={item.date} className="flex gap-3 items-center text-xs"><span className="shrink-0">第{index+1}天 · {item.date}</span><input aria-label={`第${index+1}天城市`} required maxLength={60} value={item.city} onChange={event=>setCities(values=>values.map((value,i)=>i===index?{...value,city:event.target.value}:value))} className="min-w-0 w-full rounded-xl bg-[#F5F5F7] border border-black/10 p-2 text-[#1D1D1F]" /></label>)}
      </div>
      {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end gap-3 text-sm"><button type="button" onClick={onClose}>取消</button><button type="submit" className="bg-[#0071E3] text-white rounded-full px-4 py-2">{busy?'应用中…':'应用行程信息'}</button></div>
    </fieldset></form>
  </div>;
}
