import type {Plan} from '../sdk/models.js';

/** The cap is a comparison baseline, never an authorization limit on editing. */
export function getBudgetComparison(plan:Pick<Plan,'budget'|'budgetSpecified'|'estimatedCost'>){
  const specified=plan.budgetSpecified!==false;
  const difference=specified?(Math.round(plan.estimatedCost*100)-Math.round(plan.budget*100))/100:null;
  return {specified,difference,overBudget:difference!==null&&difference>0};
}
export function formatBudgetMoney(amount:number){
  return '¥'+amount.toLocaleString('zh-CN',{minimumFractionDigits:0,maximumFractionDigits:2});
}
