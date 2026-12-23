#!/usr/bin/env node
// End-to-end checks against the real app (CLAUDE.md §5): starts the debug build with its own,
// empty home folder (never the user's settings or session), turns the AI control on and drives
// the app through the MCP sidecar – the same engine commands the keyboard sends.
//
//   pnpm tauri build --debug --no-bundle && pnpm mcp:dev     once, and after changes
//   node scripts/app-e2e.mjs            every scenario
//   node scripts/app-e2e.mjs 032        one scenario
//
// A window opens for a few seconds per scenario. What needs eyes or a dialog (questions,
// pickers) is covered by the frontend tests, not here.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const root = join(import.meta.dirname, '..');
const exe = process.platform === 'win32' ? '.exe' : '';
const APP = join(root, 'src-tauri', 'target', 'debug', `editlicious${exe}`);
const SIDECAR = join(root, 'src-tauri', 'target', 'debug', `editlicious-mcp${exe}`);
const IDENTIFIER = 'io.github.krocon.editlicious';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fresh home folder; `configDir` is where the app keeps settings.json, session.json … */
export function makeHome() {
  const base = mkdtempSync(join(tmpdir(), 'editlicious-e2e-'));
  const home = join(base, 'home');
  const configDir =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support', IDENTIFIER)
      : process.platform === 'win32'
        ? join(home, 'AppData', 'Roaming', IDENTIFIER)
        : join(home, '.config', IDENTIFIER);
  mkdirSync(configDir, { recursive: true });
  const files = join(base, 'files');
  mkdirSync(files);
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    // run next to an editlicious the user may have open (debug builds only, src-tauri/src/lib.rs)
    EDITLICIOUS_E2E: '1',
  };
  return { base, home, configDir, files, env, remove: () => rmSync(base, { recursive: true, force: true }) };
}

/**
 * Starts the app in `home` (settings: AI control on, plus `settings`) with `args` (files to
 * open) and connects the sidecar. `call(tool, args)` answers with the tool's result or throws
 * with its error text; `stop()` ends both, `kill()` ends the app the hard way (a crash).
 */
export async function startApp(home, { args = [], settings = {} } = {}) {
  assert.ok(existsSync(APP), `${APP} is missing – pnpm tauri build --debug --no-bundle`);
  assert.ok(existsSync(SIDECAR), `${SIDECAR} is missing – pnpm mcp:dev`);
  const settingsFile = join(home.configDir, 'settings.json');
  const old = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {};
  writeFileSync(settingsFile, JSON.stringify({ ...old, mcp: true, ...settings }));
  const endpoint = join(home.configDir, 'mcp.json');
  rmSync(endpoint, { force: true });

  const app = spawn(APP, args, { env: home.env, stdio: 'ignore' });
  let exited = false;
  app.once('exit', () => (exited = true));
  for (let i = 0; !existsSync(endpoint); i++) {
    assert.ok(!exited, 'the app ended before the AI control was ready');
    assert.ok(i < 300, 'the AI control did not come up within 30 s');
    await sleep(100);
  }

  const sidecar = spawn(SIDECAR, [], { env: home.env, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: sidecar.stdout });
  const waiting = new Map();
  lines.on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  });
  let seq = 0;
  const rpc = (method, params) =>
    new Promise((resolve) => {
      const id = ++seq;
      waiting.set(id, resolve);
      sidecar.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'app-e2e', version: '1' },
  });

  const call = async (tool, toolArgs = {}) => {
    const msg = await rpc('tools/call', { name: tool, arguments: toolArgs });
    if (msg.error) throw new Error(msg.error.message);
    const text = msg.result.content?.[0]?.text ?? '';
    if (msg.result.isError) throw new Error(text);
    return msg.result.structuredContent ?? JSON.parse(text);
  };
  /** Waits until `check()` (may be async) is true – the frontend works on its own clock. */
  const until = async (check, what, ms = 15000) => {
    for (let waited = 0; !(await check()); waited += 100) {
      assert.ok(waited < ms, `timed out: ${what}`);
      await sleep(100);
    }
  };
  const end = async (signal) => {
    sidecar.kill();
    if (!exited) {
      app.kill(signal);
      await once(app, 'exit');
    }
  };
  return { call, until, stop: () => end('SIGTERM'), kill: () => end('SIGKILL'), pid: app.pid };
}

const utf16 = (text, le) => {
  const b = Buffer.from(text, 'utf16le');
  return le ? b : b.swap16();
};

// ---------------------------------------------------------------- scenarios

const scenarios = {
  /** Prompt 032: UTF-16 without a BOM, NUL bytes, guessing the encoding late in the file. */
  async '032'() {
    const home = makeHome();
    const app = await startApp(home);
    try {
      // UTF-16 without a BOM: opens, shows its encoding, is saved without a BOM
      for (const le of [true, false]) {
        const file = join(home.files, `utf16-${le ? 'le' : 'be'}.txt`);
        writeFileSync(file, utf16('Hello Wörld\r\nZeile 2\r\n', le));
        const doc = await app.call('open_document', { path: file });
        assert.equal(doc.encoding, le ? 'UTF-16LE' : 'UTF-16BE');
        assert.equal(doc.bom, false);
        await app.call('goto', { id: doc.id, line: 1, column: 1 });
        await app.call('type_text', { id: doc.id, text: '日本 ' });
        await app.call('save_document', { id: doc.id });
        assert.deepEqual(readFileSync(file), utf16('日本 Hello Wörld\r\nZeile 2\r\n', le));
      }

      // a log with NUL bytes: opens, the NULs are found and survive saving
      const log = join(home.files, 'app.log');
      const lines = Array.from({ length: 2000 }, (_, i) => `2026-12-23 INFO request ${i} done\n`);
      lines.splice(1000, 0, '\0'.repeat(16));
      const bytes = Buffer.from(lines.join(''));
      writeFileSync(log, bytes);
      const doc = await app.call('open_document', { path: log });
      assert.equal(doc.encoding, 'UTF-8');
      const found = await app.call('find', { id: doc.id, pattern: '\\x00+', regex: true });
      assert.equal(found.hits.length, 1);
      await app.call('save_document', { id: doc.id });
      assert.deepEqual(readFileSync(log), bytes);

      // Windows-1251 after 1.5 MiB of ASCII: readable without choosing an encoding
      const cyr = join(home.files, 'late-1251.log');
      const ascii = Buffer.from('plain ascii line without anything special\n'.repeat(40000));
      // "Ошибка: файл не найден" in windows-1251
      const tail = Buffer.from('cef8e8e1eae03a20f4e0e9eb20ede520ede0e9e4e5ed0a', 'hex');
      writeFileSync(cyr, Buffer.concat([ascii, ...Array(300).fill(tail)]));
      const c = await app.call('open_document', { path: cyr });
      assert.equal(c.encoding, 'windows-1251');
      const last = await app.call('read_range', { id: c.id, from_line: c.lineCount - 1 });
      assert.match(JSON.stringify(last), /Ошибка: файл не найден/);

      // what does not look like text: refused with the way out, opened when asked for
      const bin = join(home.files, 'data.bin');
      writeFileSync(bin, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256)));
      await assert.rejects(app.call('open_document', { path: bin }), /binary_file.*as_text/s);
      const b = await app.call('open_document', { path: bin, as_text: true });
      assert.equal(b.charCount > 0, true);
    } finally {
      await app.stop();
      home.remove();
    }
  },

  /** Prompt 033: saving keeps what hangs on the file – long name, Finder tag, hard link. */
  async '033'() {
    const home = makeHome();
    const app = await startApp(home);
    const edit = async (path) => {
      const doc = await app.call('open_document', { path });
      await app.call('goto', { id: doc.id, line: 1, column: 1 });
      await app.call('type_text', { id: doc.id, text: 'new ' });
      await app.call('save_document', { id: doc.id });
    };
    try {
      // a name of 255 bytes, with a Finder tag on macOS
      const long = join(home.files, `${'n'.repeat(251)}.txt`);
      writeFileSync(long, 'old\n');
      const tags = 'com.apple.metadata:_kMDItemUserTags';
      const mac = process.platform === 'darwin';
      if (mac) execFileSync('xattr', ['-w', tags, 'Red', long]);
      await edit(long);
      assert.equal(readFileSync(long, 'utf8'), 'new old\n');
      if (mac) assert.equal(execFileSync('xattr', ['-p', tags, long], { encoding: 'utf8' }).trim(), 'Red');

      // a file with two names: both show the new content
      const one = join(home.files, 'one.txt');
      const two = join(home.files, 'two.txt');
      writeFileSync(one, 'shared\n');
      linkSync(one, two);
      await edit(one);
      assert.equal(readFileSync(two, 'utf8'), 'new shared\n');

      const left = readdirSync(home.files).filter((n) => n.includes('.editlicious-'));
      assert.deepEqual(left, []);
    } finally {
      await app.stop();
      home.remove();
    }
  },
};

if (import.meta.filename === process.argv[1]) {
  const wanted = process.argv.slice(2);
  const names = wanted.length ? wanted : Object.keys(scenarios);
  for (const name of names) {
    assert.ok(scenarios[name], `unknown scenario ${name}`);
    const t = Date.now();
    await scenarios[name]();
    console.log(`✔ ${name} (${Date.now() - t} ms)`);
  }
}
