import type {Plan} from '../sdk/index.js';
import {getBudgetComparison,formatBudgetMoney} from '../utils/budgetComparison.js';

export function BudgetOverview({plan}:{plan:Plan}){
  const comparison=getBudgetComparison(plan);
  return <div className="space-y-2.5" aria-label="预算对比">
    <div className="grid grid-cols-2 gap-2.5">
      <div className="rounded-2xl bg-white/80 border border-black/[0.06] p-3.5">
        <div className="text-[11px] text-[#6E6E73]">预算上限</div>
        <div className="text-base font-semibold mt-1 tabular-nums">{comparison.specified?formatBudgetMoney(plan.budget):'未设上限'}</div>
      </div>
      <div className="rounded-2xl bg-white/80 border border-black/[0.06] p-3.5">
        <div className="text-[11px] text-[#6E6E73]">预计总花费（估算）</div>
        <div className="text-base font-semibold mt-1 tabular-nums">{formatBudgetMoney(plan.estimatedCost)}</div>
      </div>
    </div>
    {comparison.specified&&<p role="status" className={`text-xs tabular-nums ${comparison.overBudget?'text-amber-700 dark:text-amber-300':'text-[#6E6E73]'}`}>
      {comparison.overBudget?`预计超预算 ${formatBudgetMoney(comparison.difference!)}`:comparison.difference===0?'预计花费与预算持平':`预计结余 ${formatBudgetMoney(-comparison.difference!)}`}
    </p>}
    <p className="text-[11px] text-[#6E6E73]">按行程费用估算计算，非实际支出；超预算仍可添加和保存。</p>
  </div>;
}
