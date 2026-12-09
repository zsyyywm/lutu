import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const bundle = await build({entryPoints: [fileURLToPath(new URL('../src/utils/footprintCities.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false});
const {getFootprintCities, getFootprintCityCoord} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('footprints prefer explicit destinations and do not infer cities from a title', () => {
  assert.deepEqual(getFootprintCities({city: '昆明', cities: ['昆明市', '大理', '昆明'], title: '巴黎回忆'}), ['昆明', '大理']);
  assert.deepEqual(getFootprintCities({city: '昆明 · 大理', cities: []}), ['昆明', '大理']);
  assert.deepEqual(getFootprintCities({city: '', cities: []}), []);
});

test('unknown destinations remain unlocated instead of using a default city', () => {
  assert.equal(getFootprintCityCoord('测试未知城'), null);
  assert.deepEqual(getFootprintCityCoord('昆明市'), getFootprintCityCoord('昆明'));
  assert.notDeepEqual(getFootprintCityCoord('大理'), getFootprintCityCoord('昆明'));
});
