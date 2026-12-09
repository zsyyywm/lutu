import express from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLocalModelSettingsHandler,createLocalClientConfigHandler} from './local-model-settings.mjs';

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(rootDir, 'dist');
const target = new URL(process.env.LUTU_API_TARGET || 'http://127.0.0.1:18080');
if (!['http:', 'https:'].includes(target.protocol)) throw new Error('LUTU_API_TARGET须为HTTP地址');
if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('请先运行 npm run build');

app.get('/health', (_req, res) => res.json({ok: true}));
app.use(createLocalClientConfigHandler());
app.use(createLocalModelSettingsHandler());
// 同源转发行程JSON、PDF和SSE；不缓存或收集整条事件流。
app.use('/api', (req, res) => {
  const url = new URL(req.originalUrl, target);
  const upstream = (url.protocol === 'https:' ? https : http).request(url, {
    method: req.method,
    headers: {...req.headers, host: url.host},
  }, (response) => {
    res.writeHead(response.statusCode || 502, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.status(502).json({code:'SERVICE_UNAVAILABLE', message:'无法连接Java后端，请检查服务是否启动'});
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
});
app.use(express.static(distDir));
app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
app.listen(port, host, () => console.log(`旅图本地入口：http://${host}:${port}`));
