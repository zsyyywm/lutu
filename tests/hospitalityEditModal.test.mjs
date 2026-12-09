import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/components/HospitalityEditModal.tsx',import.meta.url))],bundle:true,platform:'node',format:'esm',write:false});
const {hospitalityEditPatch}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
test('unchanged fields are omitted so null notes and unknown prices are not converted to empty or zero',()=>{
  assert.deepEqual(hospitalityEditPatch('100','原备注',100,'原备注'),{});
  assert.deepEqual(hospitalityEditPatch('','',null,null),{});
  assert.deepEqual(hospitalityEditPatch('100.00','',100,null),{});
  assert.deepEqual(hospitalityEditPatch('120','原备注',100,'原备注'),{estimatedCost:120});
  assert.deepEqual(hospitalityEditPatch('100','',100,'原备注'),{notes:''});
});
test('form parsing accepts zero and over-budget estimates but rejects missing, negative or nonfinite known prices',()=>{
  assert.deepEqual(hospitalityEditPatch('0','',100,''),{estimatedCost:0});
  assert.deepEqual(hospitalityEditPatch('9999','新备注',100,''),{estimatedCost:9999,notes:'新备注'});
  for(const cost of ['','-1','NaN','Infinity'])assert.throws(()=>hospitalityEditPatch(cost,'',100,''));
});
