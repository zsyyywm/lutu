import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const bundle = await build({entryPoints: [fileURLToPath(new URL('../src/utils/theme.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false});
const theme = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('saved light/dark overrides system and system subscription is removed on cleanup', (t) => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const storage = new Map();
  const classes = new Set();
  const listeners = new Set();
  const media = {matches: true, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn)};
  globalThis.window = {localStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value)}, matchMedia: () => media};
  const root = {classList: {toggle: (name, on) => on ? classes.add(name) : classes.delete(name)}, dataset: {}, style: {}};
  globalThis.document = {documentElement: root};
  t.after(() => {globalThis.window = oldWindow; globalThis.document = oldDocument;});
  assert.equal(theme.getStoredThemeMode(), 'system');
  assert.equal(theme.applyTheme('system'), true);
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(theme.applyTheme('light'), false);
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(classes.has('dark'), false);
  theme.setStoredThemeMode('dark');
  assert.equal(theme.getStoredThemeMode(), 'dark');
  media.matches = false;
  assert.equal(theme.applyTheme('dark'), true);
  const cleanup = theme.subscribeSystemThemeChange(() => theme.applyTheme('system'));
  assert.equal(listeners.size, 1);
  [...listeners][0]();
  assert.equal(root.dataset.theme, 'light');
  cleanup();
  assert.equal(listeners.size, 0);
  storage.set('lvtu_theme_mode', 'invalid');
  assert.equal(theme.getStoredThemeMode(), 'system');
});
