import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const bundle = await build({stdin: {contents: `
  export {getLocalIsoDate} from './src/utils/localDate.ts';
  export {addDays,daysBetween} from './src/utils/format.ts';
`, resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'ts'},
  bundle: true, platform: 'node', format: 'esm', write: false, define: {'import.meta.env': '{}'}});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64');

test('UTC+8 midnight uses the local calendar date without changing ISO timestamps or date arithmetic', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    const {getLocalIsoDate,addDays,daysBetween} = await import(${JSON.stringify(moduleUrl)});
    const midnight = new Date('2026-12-08T00:30:00+08:00');
    assert.equal(midnight.getTimezoneOffset(), -480, 'test must use the actual UTC+8 timezone');
    assert.equal(midnight.toISOString(), '2026-12-07T16:30:00.000Z');
    assert.equal(getLocalIsoDate(midnight), '2026-12-08');
    assert.equal(getLocalIsoDate(new Date('2026-01-01T00:05:00+08:00')), '2026-01-01');
    assert.equal(getLocalIsoDate(new Date('2028-02-29T23:59:00+08:00')), '2028-02-29');
    assert.equal(getLocalIsoDate(), getLocalIsoDate(new Date()));
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2026-12-08', -1), '2026-12-07');
    assert.equal(daysBetween('2026-12-08', '2026-12-10'), 3);
  `], {env: {...process.env, TZ: 'Asia/Shanghai'}, encoding: 'utf8', windowsHide: true});
  assert.equal(result.status, 0, result.stderr || result.stdout || result.error?.message);
});
