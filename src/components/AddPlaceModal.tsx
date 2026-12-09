import {useState} from 'react';
import type {HospitalityOptions, Place} from '../sdk/index.js';

export type PlaceUse = 'ATTRACTION'|'HOTEL'|'FOOD';
export function suggestedPlaceUse(place:Place):PlaceUse {
  if(/住宿|酒店|宾馆|HOTEL/i.test(place.type??''))return 'HOTEL';
  if(/餐饮|餐厅|美食|FOOD/i.test(place.type??''))return 'FOOD';
  return 'ATTRACTION';
}
export function AddPlaceModal({place,date,hotelName,mealNames,onConfirm,onClose}:{
  place:Place;date:string;hotelName?:string;mealNames:Partial<Record<'breakfast'|'lunch'|'dinner',string>>;
  onConfirm:(kind:PlaceUse,options:Omit<HospitalityOptions,'kind'>)=>Promise<boolean>;onClose:()=>void;
}){
  const [kind,setKind]=useState<PlaceUse>(()=>suggestedPlaceUse(place));
  const [mealType,setMealType]=useState<'breakfast'|'lunch'|'dinner'>('lunch');
  const [cost,setCost]=useState('');
  const [replace,setReplace]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const oldName=kind==='HOTEL'?hotelName:kind==='FOOD'?mealNames[mealType]:undefined;
  return <div className="fixed inset-0 z-[100] bg-black/35 backdrop-blur-sm flex items-center justify-center p-4">
    <form role="dialog" aria-modal="true" aria-label="添加地点" className="spatial-glass w-full max-w-sm rounded-3xl p-6 space-y-4" onSubmit={async e=>{
      e.preventDefault();setError('');
      if(kind!=='ATTRACTION'&&(!cost.trim()||!Number.isFinite(Number(cost))||Number(cost)<0)){setError('请确认预计费用，0 表示确认免费');return;}
      if(oldName&&!replace){setError('请确认替换已有安排');return;}
      setBusy(true);
      try{if(await onConfirm(kind,{mealType,estimatedCost:Number(cost),replace}))onClose();else setError('添加未完成，请检查地点与时间设置');}
      catch(err){setError(err instanceof Error?err.message:'添加失败');}
      finally{setBusy(false);}
    }}>
      <fieldset disabled={busy} className="space-y-4">
      <h3 className="font-semibold text-[#1D1D1F]">添加地点</h3>
      <p className="text-sm text-[#6E6E73]">{date} · {place.name}</p>
      <label className="block text-sm">用途
        <select aria-label="地点用途" value={kind} onChange={e=>{setKind(e.target.value as PlaceUse);setReplace(false);}} className="mt-1 w-full rounded-xl border p-2 bg-white text-[#1D1D1F]">
          <option value="ATTRACTION">景点／游玩</option><option value="FOOD">餐饮</option><option value="HOTEL">住宿</option>
        </select>
      </label>
      {kind==='FOOD'&&<label className="block text-sm">餐别
        <select aria-label="餐别" value={mealType} onChange={e=>{setMealType(e.target.value as typeof mealType);setReplace(false);}} className="mt-1 w-full rounded-xl border p-2 bg-white text-[#1D1D1F]">
          <option value="breakfast">早餐</option><option value="lunch">午餐</option><option value="dinner">晚餐</option>
        </select>
      </label>}
      {kind!=='ATTRACTION'&&<label className="block text-sm">预计费用（元，必填）
        <input aria-label="预计费用" required type="number" min="0" step="0.01" value={cost} onChange={e=>setCost(e.target.value)} className="mt-1 w-full rounded-xl border p-2 bg-white text-[#1D1D1F]" />
        <span className="text-xs text-[#6E6E73]">金额作为估算计入预算；0 表示确认免费。</span>
      </label>}
      {oldName&&<label className="flex gap-2 text-sm text-amber-700"><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)} />替换「{oldName}」</label>}
      {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" disabled={busy} className="bg-[#0071E3] text-white rounded-full px-4 py-2 disabled:opacity-50">{busy?'添加中…':'确认添加'}</button></div>
      </fieldset>
    </form>
  </div>;
}
