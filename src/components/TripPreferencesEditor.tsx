import {useEffect,useMemo,useState} from 'react';
import type {Plan} from '../sdk/index.js';
import type {TripPreferencesPatch} from '../utils/tripPreferences.js';

export function TripPreferencesEditor({plan,disabled,onApply}:{plan:Plan;disabled:boolean;onApply:(patch:TripPreferencesPatch)=>Promise<boolean>}){
  const [scope,setScope]=useState<'all'|'day'>('all');
  const [date,setDate]=useState(plan.days[0]?.date??'');
  const [changeTransport,setChangeTransport]=useState(false);
  const [changeAccommodation,setChangeAccommodation]=useState(false);
  const [transportation,setTransportation]=useState('');
  const [accommodation,setAccommodation]=useState('');
  const [applying,setApplying]=useState(false);
  const [error,setError]=useState('');
  const target=useMemo(()=>scope==='all'?plan.days:plan.days.filter(day=>day.date===date),[plan,scope,date]);
  const current=(key:'transportation'|'accommodation')=>{
    const values=[...new Set(target.map(day=>day[key]?.trim()||''))];
    return values.length===1?values[0]:'各日不同';
  };
  const reset=()=>{setChangeTransport(false);setChangeAccommodation(false);setTransportation(current('transportation')==='各日不同'?'':current('transportation'));setAccommodation(current('accommodation')==='各日不同'?'':current('accommodation'));setError('');};
  useEffect(()=>{if(!plan.days.some(day=>day.date===date))setDate(plan.days[0]?.date??'');},[plan,date]);
  useEffect(reset,[target]);
  return <form aria-label="交通住宿偏好" className="rounded-2xl bg-white/80 border border-black/10 p-3.5 space-y-3" onSubmit={async event=>{
    event.preventDefault();setError('');setApplying(true);
    try{
      const ok=await onApply({scope,...(scope==='day'?{date}:{}),...(changeTransport?{transportation}:{}),...(changeAccommodation?{accommodation}:{})});
      if(ok)reset();else setError('偏好未修改，请检查后重试');
    }catch(err){setError(err instanceof Error?err.message:'修改偏好失败');}
    finally{setApplying(false);}
  }}>
    <fieldset disabled={disabled||applying} className="space-y-3 text-xs">
      <div className="font-semibold">交通与住宿偏好</div>
      <label className="block">修改范围<select aria-label="偏好修改范围" value={scope} onChange={event=>setScope(event.target.value as typeof scope)} className="block mt-1 rounded-xl border p-2 w-full bg-white text-[#1D1D1F]"><option value="all">整份行程</option><option value="day">指定日期</option></select></label>
      {scope==='day'&&<label className="block">日期<select aria-label="偏好日期" value={date} onChange={event=>setDate(event.target.value)} className="block mt-1 rounded-xl border p-2 w-full bg-white text-[#1D1D1F]">{plan.days.map(day=><option key={day.date} value={day.date}>{day.date} · {day.city||plan.city}</option>)}</select></label>}
      <div><label className="flex gap-2 items-center"><input type="checkbox" checked={changeTransport} onChange={event=>setChangeTransport(event.target.checked)} />修改交通偏好</label><p className="mt-1 text-[#6E6E73]">当前：{current('transportation')||'未填写'}</p>
        {changeTransport&&<input aria-label="新的交通偏好" value={transportation} onChange={event=>setTransportation(event.target.value)} placeholder="公共交通、自驾、步行等；留空清除" className="mt-1 rounded-xl border p-2 w-full bg-white text-[#1D1D1F]" />}
      </div>
      <div><label className="flex gap-2 items-center"><input type="checkbox" checked={changeAccommodation} onChange={event=>setChangeAccommodation(event.target.checked)} />修改住宿偏好</label><p className="mt-1 text-[#6E6E73]">当前：{current('accommodation')||'未填写'}</p>
        {changeAccommodation&&<input aria-label="新的住宿偏好" value={accommodation} onChange={event=>setAccommodation(event.target.value)} placeholder="经济型酒店、民宿等；留空清除" className="mt-1 rounded-xl border p-2 w-full bg-white text-[#1D1D1F]" />}
      </div>
      <p className="text-[11px] text-[#6E6E73]">仅修改偏好文字，不替换已选酒店，不改变路线交通方式。应用后请保存行程。</p>
      {error&&<p role="alert" className="text-red-600">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" onClick={reset}>取消</button><button type="submit" disabled={!changeTransport&&!changeAccommodation} className="rounded-full px-4 py-2 bg-[#0071E3] text-white disabled:opacity-45">{applying?'应用中…':'应用偏好'}</button></div>
    </fieldset>
  </form>;
}
