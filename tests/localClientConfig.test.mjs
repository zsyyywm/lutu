import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createLocalClientConfigHandler} from '../local-model-settings.mjs';

async function fixture(t,source){
 const dir=await mkdtemp(path.join(os.tmpdir(),'lutu-client-config-')),filePath=path.join(dir,'local.properties');
 if(source!==undefined)await writeFile(filePath,source);
 const handler=createLocalClientConfigHandler({filePath});
 const server=http.createServer((req,res)=>handler(req,res,()=>res.writeHead(404).end()));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));await rm(dir,{recursive:true,force:true});});
 const url=`http://127.0.0.1:${server.address().port}/runtime-config.js`;
 return {filePath,url,request:options=>fetch(url,options)};
}
const client=script=>{const context={window:{}};vm.runInNewContext(script,context);return JSON.parse(JSON.stringify(context.window.__LUTU_CLIENT_CONFIG__));};
test('runtime script exposes only browser map fields, never server or model credentials',async t=>{
 const f=await fixture(t,'\ufefflutu.ai.api-key=private-model-key\nlutu.amap.key=private-web-service-key\nlutu.xhs.cookie=private-cookie\nlutu.amap.js-key=browser-key\nlutu.amap.security-js-code=browser-code\nlutu.amap.service-host=https://proxy.example/_AMapService\n');
 const response=await f.request(),body=await response.text();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(client(body),{amap:{jsKey:'browser-key',securityJsCode:'browser-code',serviceHost:'https://proxy.example/_AMapService'}});
 for(const secret of ['private-model-key','private-web-service-key','private-cookie'])assert.ok(!body.includes(secret));
});
test('editing the local file changes the next response without rebuilding or restarting',async t=>{
 const f=await fixture(t,'lutu.amap.js-key=first\nlutu.amap.security-js-code=one\n');
 assert.equal(client(await (await f.request()).text()).amap.jsKey,'first');
 await writeFile(f.filePath,'lutu.amap.js-key=second\nlutu.amap.security-js-code=two\n');
 assert.equal(client(await (await f.request()).text()).amap.jsKey,'second');
});
test('missing local file produces an explicit empty configuration',async t=>{
 const f=await fixture(t);assert.deepEqual(client(await (await f.request()).text()),{amap:{jsKey:'',securityJsCode:'',serviceHost:''}});
});
test('cross-origin access and writes are rejected; values remain script data',async t=>{
 const f=await fixture(t,'lutu.amap.js-key=</script>\nlutu.amap.security-js-code=code\n');
 assert.equal((await f.request({headers:{Origin:'https://external.example'}})).status,403);
 assert.equal((await f.request({method:'POST'})).status,405);
 const body=await (await f.request()).text();assert.ok(!body.includes('</script>'));assert.equal(client(body).amap.jsKey,'</script>');
});
test('local file configuration, including blanks, takes precedence over legacy browser/build keys',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;});
 const bundle=await build({stdin:{contents:"export {getAmapConfig} from './src/config/env.ts'",resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'ts'},define:{'import.meta.env':JSON.stringify({VITE_AMAP_JS_KEY:'old-build-key',VITE_AMAP_SECURITY_JS_CODE:'old-build-code'})},bundle:true,platform:'node',format:'esm',write:false});
 const config=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 const runtime={amap:{jsKey:'file-key',securityJsCode:'file-code',serviceHost:''}};
 Object.defineProperty(globalThis,'window',{configurable:true,value:{__LUTU_CLIENT_CONFIG__:runtime,localStorage:{getItem:()=> 'old-browser-key'}}});
 assert.equal(config.getAmapConfig().jsKey,'file-key');assert.equal(config.getAmapConfig().fromLocalFile,true);
 runtime.amap={jsKey:'',securityJsCode:'',serviceHost:''};assert.equal(config.getAmapConfig().configured,false);assert.equal(config.getAmapConfig().jsKey,'');
});
