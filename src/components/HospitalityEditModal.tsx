import {useState} from 'react';
import type {HospitalityPatch} from '../sdk/index.js';

export interface HospitalityEditModalProps {
  date:string;
  name:string;
  kind:'HOTEL'|'FOOD';
  mealType?:'breakfast'|'lunch'|'dinner';
  estimatedCost:number|null;
  notes?:string|null;
  onSave:(patch:HospitalityPatch)=>Promise<boolean>;
  onRemove:()=>Promise<boolean>;
  onClose:()=>void;
}

export function hospitalityEditPatch(cost:string,notes:string,initialCost:number|null,initialNotes?:string|null):HospitalityPatch {
  const patch:HospitalityPatch={};
  if(cost.trim()){
    const amount=Number(cost);
    if(!Number.isFinite(amount)||amount<0)throw new Error('预计费用应为非负金额');
    if(amount!==initialCost)patch.estimatedCost=amount;
  }else if(initialCost!==null)throw new Error('请填写预计费用，0 表示确认免费');
  if(notes!==(initialNotes??''))patch.notes=notes;
  return patch;
}

export function HospitalityEditModal({date,name,kind,mealType,estimatedCost,notes,onSave,onRemove,onClose}:HospitalityEditModalProps){
  const [cost,setCost]=useState(estimatedCost===null?'':String(estimatedCost));
  const [draftNotes,setDraftNotes]=useState(notes??'');
  const [confirmRemoval,setConfirmRemoval]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const label=kind==='HOTEL'?'住宿':mealType?{breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[mealType]:'餐饮';
  const act=async(remove:boolean)=>{
    setError('');
    if(remove&&!confirmRemoval){setError('请先确认移除此项安排');return;}
    setBusy(true);
    try{
      const patch=remove?null:hospitalityEditPatch(cost,draftNotes,estimatedCost,notes);
      if(patch&&!Object.keys(patch).length){onClose();return;}
      const saved=remove?await onRemove():await onSave(patch!);
      if(saved)onClose();else setError('修改未完成，原安排已保留');
    }catch(err){setError(err instanceof Error?err.message:'食宿修改失败');}
    finally{setBusy(false);}
  };
  return <div className="fixed inset-0 z-[100] bg-black/35 backdrop-blur-sm flex items-center justify-center p-4">
    <form role="dialog" aria-modal="true" aria-label={`编辑${label}`} className="spatial-glass w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl p-6 space-y-4" onSubmit={event=>{event.preventDefault();void act(false);}}>
      <fieldset disabled={busy} className="space-y-4">
        <h3 className="font-semibold text-[#1D1D1F]">编辑{label}</h3>
        <p className="text-sm text-[#6E6E73]">{date} · {name}</p>
        <label className="block text-sm">预计费用（元）
          <input aria-label="食宿预计费用" type="number" min="0" step="0.01" value={cost} onChange={event=>setCost(event.target.value)} className="mt-1 w-full rounded-xl border p-2 bg-white text-[#1D1D1F]" />
          <span className="text-xs text-[#6E6E73]">修改将同步费用估算；超出预算会提醒，仍可保存。</span>
        </label>
        <label className="block text-sm">备注
          <textarea aria-label="食宿备注" rows={3} value={draftNotes} onChange={event=>setDraftNotes(event.target.value)} className="mt-1 w-full rounded-xl border p-2 bg-white text-[#1D1D1F]" />
        </label>
        <label className="flex items-start gap-2 text-sm text-red-600"><input type="checkbox" aria-label="确认移除食宿" checked={confirmRemoval} onChange={event=>setConfirmRemoval(event.target.checked)} className="mt-1" />确认移除此项{label}，并扣除对应估算费用</label>
        {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-between gap-3">
          <button type="button" disabled={busy||!confirmRemoval} onClick={()=>void act(true)} className="rounded-full border border-red-500/30 px-3 py-2 text-red-600 disabled:opacity-50">移除{label}</button>
          <div className="flex gap-3"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" disabled={busy} className="bg-[#0071E3] text-white rounded-full px-4 py-2 disabled:opacity-50">{busy?'处理中…':'保存修改'}</button></div>
        </div>
      </fieldset>
    </form>
  </div>;
}
