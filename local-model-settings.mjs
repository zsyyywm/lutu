import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const keys = {
  enabled: 'lutu.ai.enabled', baseUrl: 'lutu.ai.base-url', model: 'lutu.ai.model',
  apiKey: 'lutu.ai.api-key', maxTokens: 'lutu.ai.max-tokens',
  visionEnabled: 'lutu.ai.vision-enabled', visionModel: 'lutu.ai.vision-model',
  disableThinking: 'lutu.ai.disable-thinking',
};
function invalid(message) { return Object.assign(new Error(message), {status: 400}); }
function unescapeValue(value) {
  return value.replace(/\\u([\da-fA-F]{4})|\\(.)/g, (_, hex, char) => hex
    ? String.fromCharCode(parseInt(hex, 16)) : ({t:'\t', n:'\n', r:'\r', f:'\f'}[char] ?? char));
}
function readProperties(source) {
  const entries = new Map();
  for (const line of source.split(/\r?\n/)) {
    const match = /^\s*([^#!\s=:]+)\s*[=:]\s*(.*)$/.exec(line);
    if (match) entries.set(match[1], unescapeValue(match[2]));
  }
  return entries;
}

// Only browser-required map credentials may enter this response. Model keys,
// the server-side map key and the Xiaohongshu cookie stay on the local server.
export function createLocalClientConfigHandler({filePath=path.join(projectRoot,'config','local.properties')}={}) {
  return async (req,res,next)=>{
    if(req.url?.split('?')[0]!=='/runtime-config.js')return next();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    const loopback=value=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(value);
    try{
      const host=new URL(`http://${req.headers.host}`).hostname;
      const origin=req.headers.origin?new URL(req.headers.origin):null;
      if(!loopback(req.socket.remoteAddress)||!['localhost','127.0.0.1','[::1]'].includes(host)
        ||origin&&origin.host!==req.headers.host||req.headers['sec-fetch-site']==='cross-site'){
        res.writeHead(403);res.end();return;
      }
      if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
      const source=await fs.readFile(filePath,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
      const props=readProperties(source);
      const config={amap:{jsKey:props.get('lutu.amap.js-key')?.trim()??'',securityJsCode:props.get('lutu.amap.security-js-code')?.trim()??'',serviceHost:props.get('lutu.amap.service-host')?.trim()??''}};
      const json=JSON.stringify(config).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
      res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8'});
      res.end(req.method==='HEAD'?'':`window.__LUTU_CLIENT_CONFIG__=${json};\n`);
    }catch{
      res.writeHead(500,{'Content-Type':'application/javascript; charset=utf-8'});
      res.end('/* 无法读取本地地图配置，请检查 config/local.properties 的读取权限。 */');
    }
  };
}
function encodeValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/[\u0080-\uffff]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}
function safeConfig(source) {
  const p = readProperties(source);
  return {
    enabled: p.get(keys.enabled) === 'true', baseUrl: p.get(keys.baseUrl) || '',
    model: p.get(keys.model) || '', apiKeyConfigured: Boolean(p.get(keys.apiKey)?.trim()),
    maxTokens: Number(p.get(keys.maxTokens)) || 8192,
    visionEnabled: p.get(keys.visionEnabled) === 'true', visionModel: p.get(keys.visionModel) || '',
    disableThinking: p.get(keys.disableThinking) === 'true', configFile: 'config/local.properties',
  };
}
function patchConfig(source, input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw invalid('配置格式无效');
  if (Object.keys(input).some(key => !Object.hasOwn(keys, key))) throw invalid('包含不支持的配置项');
  const current = safeConfig(source), merged = {...current, ...input};
  for (const field of ['enabled', 'visionEnabled', 'disableThinking']) {
    if (typeof merged[field] !== 'boolean') throw invalid('模型开关格式无效');
  }
  for (const field of ['baseUrl', 'model', 'visionModel', 'apiKey']) {
    if (input[field] !== undefined && (typeof input[field] !== 'string' || input[field].length > 2048
      || /[\x00-\x1f\x7f]/.test(input[field]))) throw invalid('模型配置含有无效字符或长度超限');
  }
  if (merged.baseUrl) {
    let url; try { url = new URL(merged.baseUrl); } catch { throw invalid('API 地址格式无效'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw invalid('API 地址须为不含密钥、查询参数的 HTTP(S) 地址');
    }
  }
  if (!Number.isInteger(merged.maxTokens) || merged.maxTokens < 1 || merged.maxTokens > 131072) {
    throw invalid('最大输出长度须为 1 至 131072 的整数');
  }
  if (merged.enabled && (!merged.baseUrl.trim() || !merged.model.trim()
    || !(input.apiKey?.trim() || current.apiKeyConfigured))) throw invalid('启用 AI 需要 API 地址、模型名称和密钥');
  if (merged.visionEnabled && !merged.visionModel.trim()) throw invalid('启用图片识别需要填写图片模型名称');
  const edits = new Map(Object.entries(input)
    .filter(([key, value]) => !(key === 'apiKey' && !value.trim()))
    .map(([key, value]) => [keys[key], typeof value === 'string' ? value.trim() : value]));
  const lines = [];
  // Replace the selected properties only. Remove duplicate selected keys so the
  // value Spring loads is the same one the settings page displays.
  for (const line of source.split(/\r?\n/)) {
    const match = /^\s*([^#!\s=:]+)\s*[=:]/.exec(line);
    if (match && edits.has(match[1])) continue;
    lines.push(line);
  }
  while (lines.at(-1) === '') lines.pop();
  for (const [key, value] of edits) lines.push(`${key}=${encodeValue(value)}`);
  return lines.join(source.includes('\r\n') ? '\r\n' : '\n') + '\n';
}

export function createLocalModelSettingsHandler({
  filePath = path.join(projectRoot, 'config', 'local.properties'),
  backupDir = path.join(projectRoot, '.run', 'model-config-backups'),
} = {}) {
  let saving = false;
  return async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/local-settings/model') return next();
    const send = (status, body) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify(body));
    };
    const loopback = value => value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1';
    try {
      const host = new URL(`http://${req.headers.host}`).hostname;
      const origin = req.headers.origin ? new URL(req.headers.origin) : null;
      if (!loopback(req.socket.remoteAddress) || !['localhost', '127.0.0.1', '[::1]'].includes(host)
        || (origin && origin.host !== req.headers.host) || req.headers['sec-fetch-site'] === 'cross-site') {
        return send(403, {message: '模型配置仅允许本机同源访问'});
      }
      let source;
      try { source = await fs.readFile(filePath, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') source = ''; else throw error; }
      if (req.method === 'GET') return send(200, safeConfig(source));
      if (req.method !== 'PUT') return send(405, {message: '仅支持读取或保存模型配置'});
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw invalid('请使用 JSON 保存配置');
      if (saving) return send(409, {message: '配置正在保存，请稍后再试'});
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) throw invalid('配置内容过大');
        chunks.push(chunk);
      }
      let input; try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { throw invalid('配置格式无效'); }
      const updated = patchConfig(source, input);
      // The lock covers backup + atomic replace; the re-read also rejects stale
      // writes from a concurrent request or an external editor.
      if (saving) return send(409, {message: '配置正在保存，请稍后再试'});
      saving = true;
      let temp;
      try {
        const latest = await fs.readFile(filePath, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
        if (latest !== source) return send(409, {message: '配置已发生变化，请重新加载后再保存'});
        await fs.mkdir(path.dirname(filePath), {recursive: true});
        if (source) {
          await fs.mkdir(backupDir, {recursive: true});
          await fs.writeFile(path.join(backupDir, `${Date.now()}-${randomUUID()}.properties`), source, {mode: 0o600});
        }
        temp = filePath + '.' + randomUUID() + '.tmp';
        await fs.writeFile(temp, updated, {mode: 0o600});
        await fs.rename(temp, filePath);
        return send(200, {...safeConfig(updated), restartRequired: true});
      } finally {
        saving = false;
        if (temp) await fs.unlink(temp).catch(() => {});
      }
    } catch (error) {
      send(error.status || 500, {message: error.status ? error.message : '读取或保存本机模型配置失败，请检查文件权限'});
    }
  };
}
