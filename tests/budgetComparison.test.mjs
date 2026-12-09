import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const bundled=await build({stdin:{contents:"export * from './src/utils/budgetComparison.ts';",resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {getBudgetComparison,formatBudgetMoney}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));

test('超预算只作对比，保留原上限并准确显示到分',()=>{
  const input=Object.freeze({budget:100,estimatedCost:280,budgetSpecified:true});
  assert.deepEqual(getBudgetComparison(input),{specified:true,difference:180,overBudget:true});
  assert.equal(input.budget,100);
  assert.equal(getBudgetComparison({budget:100,estimatedCost:100.01}).difference,0.01);
  assert.equal(formatBudgetMoney(0.01),'¥0.01');
  assert.equal(getBudgetComparison({budget:0,estimatedCost:10,budgetSpecified:true}).overBudget,true);
});
test('未设预算不计算超额，预算内与持平分别表达',()=>{
  assert.deepEqual(getBudgetComparison({budget:0,estimatedCost:280,budgetSpecified:false}),{specified:false,difference:null,overBudget:false});
  assert.equal(getBudgetComparison({budget:100,estimatedCost:80}).difference,-20);
  assert.equal(getBudgetComparison({budget:100,estimatedCost:100}).overBudget,false);
});
