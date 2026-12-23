#!/usr/bin/env node
// Checks the npm package `editlicious-editor` as it would be published (prompt 034): after
// `pnpm build:element`, `npm pack --dry-run` on dist/element/editlicious-editor/ – the list of
// files, the version and the size. Prints the list (and writes it to the job summary in CI);
// fails when something is missing, unexpected or far too large. Nothing is published.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** What the package must hold, by name or pattern. */
export const EXPECTED = [
  'package.json',
  'README.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.txt',
  'editlicious-editor.js',
  'editlicious-editor.d.ts',
  'ed_wasm.js',
  'ed_wasm_bg.wasm',
  /^worker-[A-Z0-9]+\.js$/,
];

/** The unpacked package may not grow past this unnoticed (1.4.1: 5.2 MB). */
export const MAX_UNPACKED = 8 * 1024 * 1024;

/**
 * Problems of a package (`files`: `{ path, size }`), empty = fine. `version` is the app's –
 * the package carries the same one.
 */
export function problems({ name, version, files, unpackedSize }, appVersion) {
  const found = [];
  if (name !== 'editlicious-editor') found.push(`the package is called ${name}`);
  if (version !== appVersion) found.push(`version ${version}, but the app is ${appVersion}`);
  const paths = files.map((f) => f.path);
  const fits = (want, path) => (typeof want === 'string' ? want === path : want.test(path));
  for (const want of EXPECTED) {
    const n = paths.filter((p) => fits(want, p)).length;
    if (n !== 1) found.push(`${n} files match ${want} (one expected)`);
  }
  for (const p of paths) {
    if (!EXPECTED.some((want) => fits(want, p))) found.push(`unexpected file ${p}`);
  }
  for (const f of files) if (f.size === 0) found.push(`${f.path} is empty`);
  if (unpackedSize > MAX_UNPACKED) found.push(`${unpackedSize} bytes unpacked (limit ${MAX_UNPACKED})`);
  return found;
}

/** The one package of `npm pack --json`: a list up to npm 11, an object by name from npm 12. */
export function packOf(json) {
  return Array.isArray(json) ? json[0] : Object.values(json)[0];
}

/** The file list as a Markdown table. */
export function table({ name, version, files, size, unpackedSize }) {
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  const rows = [...files].sort((a, b) => a.path.localeCompare(b.path)).map((f) => `| \`${f.path}\` | ${kb(f.size)} |`);
  return [
    `### npm package ${name} ${version}`,
    '',
    '| File | Size |',
    '|---|---:|',
    ...rows,
    `| **unpacked** | ${kb(unpackedSize)} |`,
    `| **tarball** | ${kb(size)} |`,
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = `${root}dist/element/editlicious-editor`;
  const out = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const pack = packOf(JSON.parse(out));
  const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
  const text = table(pack);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  const found = problems(pack, version);
  if (readFileSync(`${dir}/README.md`, 'utf8').includes('SIZE_TABLE')) found.push('the README still has the SIZE_TABLE placeholder');
  for (const p of found) console.error(`✗ ${p}`);
  if (found.length) process.exit(1);
  console.log('✓ the package holds what it should');
}
