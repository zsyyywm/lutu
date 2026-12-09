import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

async function loadConfig(mode) {
  const bundle = await build({stdin: {contents: "export {getActiveDataMode,getEnvDataMode} from './src/config/env.ts';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'ts'},
    define: {'import.meta.env': JSON.stringify(mode === undefined ? {} : {VITE_DATA_MODE: mode})},
    bundle: true, platform: 'node', format: 'esm', write: false});
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
}

test('explicit backend deployment ignores a legacy demo preference without deleting browser records', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const records = new Map([['lvtu_data_mode_override', 'demo'], ['saved-demo-trips', 'keep-me']]);
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {
    localStorage: {getItem: key => records.get(key) ?? null},
  }});
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });
  const config = await loadConfig('real');
  assert.equal(config.getEnvDataMode(), 'real');
  assert.equal(config.getActiveDataMode(), 'real');
  assert.equal(records.get('lvtu_data_mode_override'), 'demo');
  assert.equal(records.get('saved-demo-trips'), 'keep-me');
});

test('explicit demo deployment remains available for isolated developer use', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {localStorage: {getItem: () => 'real'}}});
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });
  assert.equal((await loadConfig('demo')).getActiveDataMode(), 'demo');
});

test('unspecified development mode preserves existing storage-based SDK workflows', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let stored = 'real';
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {localStorage: {getItem: () => stored}}});
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });
  const config = await loadConfig();
  assert.equal(config.getActiveDataMode(), 'real');
  stored = 'demo';
  assert.equal(config.getActiveDataMode(), 'demo');
});
