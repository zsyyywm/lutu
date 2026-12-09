import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createLocalModelSettingsHandler} from '../local-model-settings.mjs';

async function fixture(t, source = '') {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lutu-model-settings-'));
  const filePath = path.join(dir, 'local.properties'), backupDir = path.join(dir, 'backups');
  await writeFile(filePath, source);
  const handler = createLocalModelSettingsHandler({filePath, backupDir});
  const server = http.createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await rm(dir, {recursive: true, force: true});
  });
  const request = (input, options = {}) => fetch(base + '/api/local-settings/model', input === undefined
    ? options : {method: 'PUT', headers: {'Content-Type': 'application/json', ...options.headers}, body: JSON.stringify(input)});
  return {request, filePath, backupDir, base};
}
const original = '# keep this comment\r\nlutu.ai.enabled=true\r\nlutu.ai.api-key=fixture-secret\\\\part\\=end\r\n'
  + 'lutu.ai.base-url=https://example.invalid\r\nlutu.ai.model=old-model\r\nlutu.ai.max-tokens=8192\r\n'
  + 'lutu.ai.vision-enabled=false\r\nlutu.ai.disable-thinking=true\r\n'
  + 'lutu.ai.reasoning-effort=\r\nlutu.amap.key=map-fixture\r\nlutu.services.resource-url=http://localhost:18082\r\n';

test('model configuration saves locally, masks secrets, preserves unrelated properties and retains an empty key', async t => {
  const f = await fixture(t, original);
  const before = await (await f.request()).json();
  assert.equal(before.apiKeyConfigured, true);
  assert.equal(before.apiKey, undefined);
  assert(!JSON.stringify(before).includes('fixture-secret'));
  const response = await f.request({enabled: true, baseUrl: 'https://other.invalid/v1', model: '新模型',
    apiKey: '', maxTokens: 4096, visionEnabled: false, visionModel: '', disableThinking: false});
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.restartRequired, true);
  assert.equal(saved.model, '新模型');
  assert.equal(saved.apiKeyConfigured, true);
  const text = await readFile(f.filePath, 'utf8');
  for (const unchanged of ['# keep this comment', 'lutu.amap.key=map-fixture',
    'lutu.ai.reasoning-effort=', 'lutu.services.resource-url=http://localhost:18082',
    'lutu.ai.api-key=fixture-secret\\\\part\\=end']) assert(text.includes(unchanged));
  const backups = await readdir(f.backupDir);
  assert.equal(backups.length, 1);
  assert.equal(await readFile(path.join(f.backupDir, backups[0]), 'utf8'), original);
  const reloaded = await (await f.request()).json();
  assert.equal(reloaded.model, '新模型');
  assert.equal(reloaded.maxTokens, 4096);
  assert(!JSON.stringify(saved).includes('fixture-secret'));
});

test('updating a key replaces duplicate model properties without changing other configuration', async t => {
  const f = await fixture(t, original + 'lutu.ai.model=duplicate\n');
  const response = await f.request({model: 'new-model', apiKey: 'next-secret\\x=y'});
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.model, 'new-model');
  assert(!JSON.stringify(value).includes('next-secret'));
  const text = await readFile(f.filePath, 'utf8');
  assert.equal(text.match(/^lutu\.ai\.model=/gm).length, 1);
  assert(text.includes('lutu.ai.api-key=next-secret\\\\x=y'));
});

test('invalid input and cross-origin writes cannot modify the model configuration', async t => {
  const f = await fixture(t, original);
  for (const input of [{model: 'bad\nlutu.amap.key=changed'}, {baseUrl: 'file:///secret'},
    {baseUrl: 'https://example.invalid?key=secret'}, {maxTokens: 0},
    {visionEnabled: true, visionModel: ''}, {otherProperty: 'x'}]) {
    assert.equal((await f.request(input)).status, 400);
    assert.equal(await readFile(f.filePath, 'utf8'), original);
  }
  const blocked = await f.request({model: 'blocked'}, {headers: {Origin: 'https://other.invalid'}});
  assert.equal(blocked.status, 403);
  assert.equal(await readFile(f.filePath, 'utf8'), original);
  const accepted = await f.request({model: 'same-origin'}, {headers: {Origin: f.base}});
  assert.equal(accepted.status, 200);
});

test('a new configuration needs a key before AI can be enabled', async t => {
  const f = await fixture(t);
  assert.equal((await f.request()).status, 200);
  const input = {enabled: true, baseUrl: 'https://example.invalid', model: 'small-model'};
  assert.equal((await f.request(input)).status, 400);
  assert.equal(await readFile(f.filePath, 'utf8'), '');
  const response = await f.request({...input, apiKey: 'fixture-new-key'});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).apiKeyConfigured, true);
});
