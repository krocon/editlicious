#!/usr/bin/env node
// Is the npm package `editlicious-editor` as new as the app? (prompt 034) Compares the version
// on npm with package.json and says so – on the console and, in CI, in the job summary. A hint,
// never an error: publishing happens only on Marc's word (docs/release.md), and npm being
// unreachable must not stop a release.
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PACKAGE = 'editlicious-editor';

function parts(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v ?? '');
  return m ? m.slice(1).map(Number) : null;
}

/** -1, 0, 1 like a sort function; `null` when one of them is no version. */
export function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** One sentence about `published` (the version on npm, or null/undefined) against `local`. */
export function status(local, published) {
  if (!published) return { state: 'unknown', text: `npm: could not find out the published version of ${PACKAGE} (this repository is at ${local}).` };
  const c = compare(published, local);
  if (c === 0) return { state: 'same', text: `npm: ${PACKAGE} ${published} is up to date with the app.` };
  if (c === -1) {
    return {
      state: 'behind',
      text: `npm: ${PACKAGE} is at ${published}, the app at ${local} – the package on npm is behind. Publishing is a separate step (docs/release.md, “npm package”).`,
    };
  }
  return { state: 'ahead', text: `npm: ${PACKAGE} ${published} is newer than this repository (${local}).` };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
  let published = null;
  try {
    const res = await fetch(`https://registry.npmjs.org/${PACKAGE}/latest`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) published = (await res.json()).version;
  } catch {
    // offline or npm down: a hint only
  }
  const s = status(version, published);
  console.log(s.text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${s.state === 'behind' ? '> [!NOTE]\n> ' : ''}${s.text}\n\n`);
  }
}
