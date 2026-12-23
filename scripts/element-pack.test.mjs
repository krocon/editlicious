import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_UNPACKED, packOf, problems, table } from './element-pack.mjs';

const good = () => ({
  name: 'editlicious-editor',
  version: '1.2.3',
  size: 1_400_000,
  unpackedSize: 4_300_000,
  files: [
    'package.json',
    'README.md',
    'LICENSE',
    'THIRD-PARTY-NOTICES.txt',
    'editlicious-editor.js',
    'editlicious-editor.d.ts',
    'ed_wasm.js',
    'ed_wasm_bg.wasm',
    'worker-SMTTD4CB.js',
  ].map((path) => ({ path, size: 100 })),
});

test('a complete package has no problems', () => {
  assert.deepEqual(problems(good(), '1.2.3'), []);
  assert.match(table(good()), /### npm package editlicious-editor 1\.2\.3/);
  assert.match(table(good()), /\| `worker-SMTTD4CB\.js` \| 0\.1 KB \|/);
});

test('what is missing, unexpected, empty, too large or of another version is named', () => {
  const p = good();
  p.files = p.files.filter((f) => f.path !== 'ed_wasm_bg.wasm');
  p.files.push({ path: 'main.js.map', size: 5 }, { path: 'worker-AAAA.js', size: 5 });
  p.files[0].size = 0;
  p.unpackedSize = MAX_UNPACKED + 1;
  const found = problems(p, '1.2.4').join('\n');
  assert.match(found, /version 1\.2\.3, but the app is 1\.2\.4/);
  assert.match(found, /0 files match ed_wasm_bg\.wasm/);
  assert.match(found, /2 files match .*worker/);
  assert.match(found, /unexpected file main\.js\.map/);
  assert.match(found, /package\.json is empty/);
  assert.match(found, /bytes unpacked/);
});

test('npm pack --json is read in both shapes', () => {
  assert.equal(packOf([{ name: 'a' }]).name, 'a');
  assert.equal(packOf({ 'editlicious-editor': { name: 'b' } }).name, 'b');
});
