// Production HTTP + browser proof. Only a previously empty build staging file is written.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=path.resolve(process.env.LUTU_CONFIG_TEST_FRONTEND??'');
assert.ok(root.includes(path.sep+'.run'+path.sep)&&root.endsWith(path.sep+'frontend'),'requires a build staging frontend');
const file=path.join(root,'../config/local.properties');
await assert.rejects(fs.access(file));await fs.mkdir(path.dirname(file),{recursive:true});
const reservation=net.createServer();reservation.listen(0,'127.0.0.1');await once(reservation,'listening');const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
let child,browser;
const report={checks:[],providerRequests:0};
const source=value=>`lutu.ai.enabled=true\nlutu.ai.base-url=https://fixture.invalid\nlutu.ai.model=fixture-model\nlutu.ai.api-key=private-model-fixture\nlutu.amap.key=private-web-map-fixture\nlutu.xhs.cookie=private-cookie-fixture\nlutu.amap.js-key=${value}\nlutu.amap.security-js-code=browser-code\n`;
try{
 await fs.writeFile(file,source('browser-first'));
 child=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:root,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',LUTU_API_TARGET:'http://127.0.0.1:1'},stdio:'ignore',windowsHide:true});
 const base=`http://127.0.0.1:${port}`;
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}assert.ok(ready);
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();
 await page.addInitScript(()=>{localStorage.setItem('lvtu_amap_js_key','stale-browser-key');localStorage.setItem('lvtu_amap_security_code','stale-browser-code');});
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==base)return route.abort();if(url.pathname.startsWith('/api/'))return route.fulfill({status:200,contentType:'application/json',body:'[]'});return route.continue();});
 await page.goto(base,{waitUntil:'networkidle'});
 assert.equal(await page.evaluate(()=>window.__LUTU_CLIENT_CONFIG__.amap.jsKey),'browser-first');report.checks.push('生产页面在React启动前读取同目录配置，旧浏览器缓存不替代文件');
 const response=await fetch(base+'/runtime-config.js');const body=await response.text();for(const value of ['private-model-fixture','private-web-map-fixture','private-cookie-fixture'])assert.ok(!body.includes(value));
 const model=await (await fetch(base+'/api/local-settings/model')).json();assert.equal(model.apiKeyConfigured,true);assert.ok(!JSON.stringify(model).includes('private-model-fixture'));report.checks.push('模型和地图后端读取同一文件，浏览器响应不含后端密钥或Cookie');
 await fs.writeFile(file,source('browser-second'));await page.reload({waitUntil:'networkidle'});assert.equal(await page.evaluate(()=>window.__LUTU_CLIENT_CONFIG__.amap.jsKey),'browser-second');report.checks.push('直接编辑文件后刷新，浏览器地图配置更新，无需重启Node或重新构建');
 const result=spawn(process.execPath,[fileURLToPath(new URL('./logic-regression.mjs',import.meta.url))],{cwd:process.cwd(),env:{...process.env,LUTU_TEST_ORIGIN:base},stdio:'inherit',windowsHide:true});
 const [code]=await once(result,'exit');assert.equal(code,0);report.checks.push('更新后的生产前端既有15组浏览器业务回归通过');report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;throw error;}
finally{await browser?.close();child?.kill();await fs.unlink(file);await fs.mkdir('.run/file-config-acceptance',{recursive:true});await fs.writeFile('.run/file-config-acceptance/verification.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report));
