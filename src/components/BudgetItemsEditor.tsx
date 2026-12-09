import {useState} from 'react';
import type {NormalizedPlan,BudgetItem,BudgetCategory} from '../sdk/index.js';
import {budgetItemsForEditing} from '../sdk/index.js';
import {BUDGET_CATEGORY_LABELS} from '../utils/format.js';
export function BudgetItemsEditor({plan,onApply,onClose}:{plan:NormalizedPlan;onApply:(items:BudgetItem[])=>Promise<boolean>;onClose:()=>void}){
  const [items,setItems]=useState(()=>budgetItemsForEditing(plan).map(item=>({...item,amount:String(item.estimatedAmount)})));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const patch=(index:number,change:Partial<typeof items[number]>)=>setItems(values=>values.map((value,i)=>i===index?{...value,...change}:value));
  return <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
    <form role="dialog" aria-modal="true" aria-label="编辑费用明细" className="spatial-glass rounded-3xl p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto" onSubmit={async event=>{
      event.preventDefault();setError('');setBusy(true);
      try{
        const result=items.map(({amount,...item})=>{if(!amount.trim()||!Number.isFinite(Number(amount))||Number(amount)<0)throw new Error('请填写非负的估算金额');return {...item,estimatedAmount:Number(amount)};});
        if(await onApply(result))onClose();
      }catch(err){setError(err instanceof Error?err.message:'费用修改失败');}finally{setBusy(false);}
    }}><fieldset disabled={busy} className="space-y-4">
      <h3 className="font-semibold">编辑费用明细</h3><p className="text-xs text-[#6E6E73]">合计会更新费用估算，预算上限保持不变。已选食宿的费用请在食宿卡片修改，或保持相应明细足额。</p>
      {items.map((item,index)=><div key={index} className="rounded-2xl border border-black/10 p-3 space-y-2">
        <label className="block text-xs">名称<input aria-label={`费用${index+1}名称`} required maxLength={120} value={item.name} onChange={event=>patch(index,{name:event.target.value})} className="mt-1 w-full rounded-xl p-2 bg-[#F5F5F7] text-[#1D1D1F]" /></label>
        <div className="grid grid-cols-2 gap-2 text-xs"><label>分类<select aria-label={`费用${index+1}分类`} disabled={Boolean(item.selectionKey)} value={item.category} onChange={event=>patch(index,{category:event.target.value as BudgetCategory})} className="mt-1 w-full rounded-xl p-2 bg-[#F5F5F7] text-[#1D1D1F] disabled:opacity-60">{Object.entries(BUDGET_CATEGORY_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <label>日期<select aria-label={`费用${index+1}日期`} disabled={Boolean(item.selectionKey)} value={item.date??''} onChange={event=>patch(index,{date:event.target.value||null})} className="mt-1 w-full rounded-xl p-2 bg-[#F5F5F7] text-[#1D1D1F] disabled:opacity-60"><option value="">整段行程</option>{plan.days.map(day=><option key={day.date} value={day.date}>{day.date}</option>)}</select></label></div>
        <label className="block text-xs">估算金额（元）<input aria-label={`费用${index+1}金额`} disabled={Boolean(item.selectionKey)} type="number" required min="0" step="0.01" value={item.amount} onChange={event=>patch(index,{amount:event.target.value})} className="mt-1 w-full rounded-xl p-2 bg-[#F5F5F7] text-[#1D1D1F] disabled:opacity-60" /></label>
        {item.selectionKey&&<p className="text-xs text-[#6E6E73]">与已选食宿关联，金额请在食宿卡片修改；日期与分类随食宿安排保留。</p>}
        <label className="block text-xs">备注<input aria-label={`费用${index+1}备注`} maxLength={2000} value={item.note} onChange={event=>patch(index,{note:event.target.value})} className="mt-1 w-full rounded-xl p-2 bg-[#F5F5F7] text-[#1D1D1F]" /></label>
        <button type="button" aria-label={`删除费用${index+1}`} className="text-xs text-red-600" onClick={()=>setItems(values=>values.filter((_,i)=>i!==index))}>删除此项</button>
      </div>)}
      <button type="button" className="text-sm text-[#0071E3]" onClick={()=>setItems(values=>[...values,{name:'',category:'OTHER',date:null,estimatedAmount:0,amount:'',note:''}])}>新增费用项</button>
      {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end gap-3 text-sm"><button type="button" onClick={onClose}>取消</button><button type="submit" className="bg-[#0071E3] text-white rounded-full px-4 py-2">{busy?'应用中…':'应用费用明细'}</button></div>
    </fieldset></form>
  </div>;
}
