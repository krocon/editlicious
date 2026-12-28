// The workflows stay hardened (prompt 041): no action by a tag or branch that can move, no
// credentials left in a checkout that does not push, rights per job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', '.github', 'workflows');
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const read = (f) => readFileSync(join(dir, f), 'utf8');
/** `uses:` lines with what follows them up to the next step. */
function uses(text) {
  const lines = text.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(?:- )?uses:\s*(\S+)(.*)$/.exec(line);
    if (!m) return;
    const rest = [];
    for (let j = i + 1; j < lines.length && !/^\s*- /.test(lines[j]); j++) rest.push(lines[j]);
    found.push({ line: i + 1, action: m[2], comment: m[3].trim(), block: rest.join('\n') });
  });
  return found;
}

test('there are the three workflows', () => {
  assert.deepEqual(files.sort(), ['ci.yml', 'release.yml', 'site-demo.yml']);
});

test('every action is pinned to a commit, with its version as a comment', () => {
  let count = 0;
  for (const f of files) {
    for (const u of uses(read(f))) {
      if (u.action.startsWith('./')) continue;
      count += 1;
      assert.match(u.action, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${f}:${u.line} ${u.action} – pin it to a commit`);
      assert.match(u.comment, /^# \S/, `${f}:${u.line} ${u.action} – name the version in a comment`);
    }
  }
  assert.ok(count >= 30, `only ${count} actions found – does the test still read the files?`);
});

test('the toolchain action is told which toolchain (its branch chose it before)', () => {
  for (const f of files) {
    for (const u of uses(read(f)).filter((x) => x.action.startsWith('dtolnay/rust-toolchain@'))) {
      assert.match(u.block, /^\s+toolchain: stable\b/m, `${f}:${u.line}`);
    }
  }
});

test('a checkout keeps no credentials – except in the one job that pushes', () => {
  for (const f of files) {
    for (const u of uses(read(f)).filter((x) => x.action.startsWith('actions/checkout@'))) {
      if (f === 'site-demo.yml') {
        assert.doesNotMatch(u.block, /persist-credentials: false/, `${f}: this job pushes the build`);
      } else {
        assert.match(u.block, /^\s+persist-credentials: false$/m, `${f}:${u.line}`);
      }
    }
  }
  assert.match(read('site-demo.yml'), /git push origin HEAD:main/);
});

test('a workflow may read; what a job needs beyond that stands at the job', () => {
  for (const f of files) {
    const top = /^permissions:\n((?: {2}.*\n)+)/m.exec(read(f));
    assert.ok(top, `${f}: permissions at the top`);
    assert.equal(top[1].trim(), 'contents: read', `${f}: only reading at the top`);
  }
  // writing: the draft release (three jobs of the release) and the build of the demo
  const writes = (f) => [...read(f).matchAll(/^ {6}contents: write/gm)].length;
  assert.deepEqual([writes('ci.yml'), writes('release.yml'), writes('site-demo.yml')], [0, 3, 1]);
});

test('the signing secrets are exported after the last build of dependencies and taken back after the bundler', () => {
  const text = read('release.yml');
  const at = (name) => {
    const i = text.indexOf(`- name: ${name}`);
    assert.ok(i > 0, name);
    return i;
  };
  const order = ['MCP sidecar', 'macOS signing secrets', 'Build and attach to the draft release', 'Build only (dry-run)', 'Forget the macOS signing secrets', 'Collect packages, checksums, summary'];
  const places = order.map(at);
  assert.deepEqual([...places].sort((a, b) => a - b), places);
});

test('npm trusts the release workflow itself: no token, one job that may ask for its identity, only when asked by hand', () => {
  for (const f of files) {
    // granular tokens that publish without 2FA end in January 2027 – trusted publishing needs none
    assert.doesNotMatch(read(f), /NPM_TOKEN|NODE_AUTH_TOKEN/, `${f}: publishing needs no token`);
    const ids = [...read(f).matchAll(/^ +id-token: write/gm)].length;
    assert.equal(ids, f === 'release.yml' ? 1 : 0, `${f}: id-token`);
  }
  const text = read('release.yml');
  const job = text.slice(text.indexOf('\n  npm:\n'), text.indexOf('\n  checksums:\n'));
  assert.match(job, /^ {6}id-token: write/m, 'the npm job holds the identity');
  assert.match(job, /registry-url: https:\/\/registry\.npmjs\.org/);
  const publishing = job.split(/^ {6}- /m).filter((step) => /npm publish(?! --dry-run)/.test(step));
  assert.equal(publishing.length, 1, 'one step publishes');
  assert.match(publishing[0], /^ +if: inputs\.npm == 'publish'$/m, 'never by a tag, never by default');
});

test('known vulnerabilities are looked for weekly, wasm-opt is installed where the engine is built', () => {
  const ci = read('ci.yml');
  assert.match(ci, /cargo audit/);
  assert.match(ci, /pnpm audit --prod/);
  for (const f of files) {
    const text = read(f);
    if (text.includes('scripts/site-demo.sh')) {
      assert.ok(text.indexOf('scripts/install-wasm-opt.sh') > 0, `${f}: wasm-opt before the build of the engine`);
      assert.ok(text.indexOf('install-wasm-opt.sh') < text.lastIndexOf('bash scripts/site-demo.sh'), f);
    }
  }
  const dependabot = readFileSync(join(dir, '..', 'dependabot.yml'), 'utf8');
  for (const eco of ['github-actions', 'cargo', 'npm']) assert.match(dependabot, new RegExp(`package-ecosystem: ${eco}`));
  assert.match(dependabot, /directory: \/src-tauri\/wasm/);
});
