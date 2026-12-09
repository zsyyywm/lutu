import {useState} from 'react';
import type {NormalizedPlan} from '../sdk/index.js';

export function BudgetLimitEditor({plan,onApply,onClose}:{plan:NormalizedPlan;onApply:(budget:number|null)=>Promise<boolean>;onClose:()=>void}){
  const [specified,setSpecified]=useState(plan.budgetSpecified);
  const [value,setValue]=useState(plan.budgetSpecified?String(plan.budget):'');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  return <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
    <form role="dialog" aria-modal="true" aria-label="编辑预算上限" className="spatial-glass rounded-3xl p-5 w-full max-w-md" onSubmit={async event=>{
      event.preventDefault();setError('');setBusy(true);
      try{
        if(specified&&(!value.trim()||!Number.isFinite(Number(value))||Number(value)<0))throw new Error('请填写非负的预算金额');
        if(await onApply(specified?Number(value):null))onClose();
      }catch(err){setError(err instanceof Error?err.message:'预算修改失败');}finally{setBusy(false);}
    }}><fieldset disabled={busy} className="space-y-4">
      <h3 className="font-semibold">编辑预算上限</h3>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="设置预算上限" checked={specified} onChange={event=>setSpecified(event.target.checked)} />设置预算上限</label>
      <label className="block text-sm">总预算（元）<input aria-label="总预算金额" type="number" required={specified} disabled={!specified} min="0" step="0.01" value={value} onChange={event=>setValue(event.target.value)} className="mt-1 w-full rounded-xl bg-[#F5F5F7] border border-black/10 p-2 text-[#1D1D1F] disabled:opacity-50" /></label>
      <p className="text-xs text-[#6E6E73]">取消勾选表示不设预算。修改仅更新比较基准，已有食宿和费用明细保持原值；超预算仍可添加和保存。</p>
      {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end gap-3 text-sm"><button type="button" onClick={onClose}>取消</button><button type="submit" className="bg-[#0071E3] text-white rounded-full px-4 py-2">{busy?'应用中…':'应用预算上限'}</button></div>
    </fieldset></form>
  </div>;
}
