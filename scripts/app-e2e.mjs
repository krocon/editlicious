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
  createWriteStream,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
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
  // where the app keeps what is not configuration (the recovery journals, design 036)
  const dataDir =
    process.platform === 'linux' ? join(home, '.local', 'share', IDENTIFIER) : configDir;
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
  return {
    base,
    home,
    configDir,
    dataDir,
    files,
    env,
    remove: () => rmSync(base, { recursive: true, force: true }),
  };
}

/**
 * Starts the app in `home` (settings: AI control on, plus `settings`) with `args` (files to
 * open) and connects the sidecar. `call(tool, args)` answers with the tool's result or throws
 * with its error text; `stop()` ends both, `kill()` ends the app the hard way (a crash).
 */
export async function startApp(home, { args = [], settings = {}, env = {} } = {}) {
  assert.ok(existsSync(APP), `${APP} is missing – pnpm tauri build --debug --no-bundle`);
  assert.ok(existsSync(SIDECAR), `${SIDECAR} is missing – pnpm mcp:dev`);
  const settingsFile = join(home.configDir, 'settings.json');
  const old = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {};
  writeFileSync(settingsFile, JSON.stringify({ ...old, mcp: true, ...settings }));
  const endpoint = join(home.configDir, 'mcp.json');
  rmSync(endpoint, { force: true });

  const app = spawn(APP, args, { env: { ...home.env, ...env }, stdio: 'ignore' });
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
  /** Resolves when the app has ended on its own (a clean quit). */
  const ended = async (ms = 15000) => {
    for (let waited = 0; !exited; waited += 100) {
      assert.ok(waited < ms, 'the app did not end');
      await sleep(100);
    }
    sidecar.kill();
  };
  return {
    call,
    until,
    ended,
    stop: () => end('SIGTERM'),
    kill: () => end('SIGKILL'),
    pid: app.pid,
  };
}

/** Writes a log file of `mb` megabytes (lines of 80 bytes). */
export function writeBigFile(path, mb) {
  return new Promise((done) => {
    const out = createWriteStream(path);
    const line = '2026-12-23 10:00:00 INFO a line of a large log file, eighty bytes long ......\n';
    const block = line.repeat(13107);
    let left = mb;
    const more = () => {
      while (left-- > 0) if (!out.write(block)) return out.once('drain', more);
      out.end(done);
    };
    more();
  });
}

/** Resident memory of a process in MB (0 where `ps` is not there). */
export function rssMb(pid) {
  try {
    return Math.round(Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })) / 1024);
  } catch {
    return 0;
  }
}

/**
 * Starts the app on a session of three files of `mb` megabytes (the last one active) and
 * says how long it takes until the active file is there, and what the process holds then
 * (design 037: measured before and after).
 */
export async function measureSessionStart(mb) {
  const home = makeHome();
  try {
    const paths = [];
    for (const name of ['a.log', 'b.log', 'c.log']) {
      paths.push(join(home.files, name));
      await writeBigFile(paths.at(-1), mb);
    }
    const session = {
      version: 1,
      files: paths.map((path) => ({ path, line: 0, ch: 0, top: 0 })),
      active: 2,
      recent: [],
      tabs: 'auto',
      findHistory: [],
      replaceHistory: [],
    };
    writeFileSync(join(home.configDir, 'session.json'), JSON.stringify(session));
    const t0 = Date.now();
    const app = await startApp(home);
    let docs = [];
    await app.until(
      async () => {
        docs = (await app.call('list_documents')).documents;
        return docs.some((d) => d.active && d.path === paths[2] && d.lines > 1);
      },
      'the active file of the session',
      180000,
    );
    const active = Date.now() - t0;
    await sleep(1500);
    docs = (await app.call('list_documents')).documents;
    const loaded = docs.filter((d) => d.loaded !== false && d.lines > 1).length;
    const result = { mb, activeMs: active, loaded, rssMb: rssMb(app.pid) };
    await app.stop();
    return result;
  } finally {
    home.remove();
  }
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

  /**
   * Prompt 036: unsaved changes survive `kill -9`. A file, an unnamed document and a large file
   * (`E2E_BIG_MB`, default 300; the prompt's 1 GB: `E2E_BIG_MB=1000`) are edited, the process is
   * killed, the next start restores them; saving and a clean quit leave nothing behind.
   */
  async '036'() {
    const home = makeHome();
    const journals = () => {
      const dir = join(home.dataDir, 'recovery');
      return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.edj')) : [];
    };
    const textOf = async (app, id, from = 1, to = 3) => {
      const r = await app.call('read_range', { id, from_line: from, to_line: to });
      return r.text;
    };
    try {
      // the files
      const small = join(home.files, 'notes.txt');
      writeFileSync(small, 'one\ntwo\n');
      const big = join(home.files, 'big.log');
      const mb = Number(process.env.E2E_BIG_MB ?? 300);
      await writeBigFile(big, mb);
      const bigSize = statSync(big).size;

      // ---- run 1: edit, wait for the journals, die
      let app = await startApp(home);
      const a = await app.call('open_document', { path: small });
      await app.call('type_text', { id: a.id, text: 'before the crash ' });
      const u = await app.call('new_document');
      await app.call('type_text', { id: u.id, text: 'never saved 😀' });
      const b = await app.call('open_document', { path: big });
      await app.call('goto', { id: b.id, line: Math.floor(b.lineCount / 2), column: 1 });
      const t0 = Date.now();
      await app.call('type_text', { id: b.id, text: 'edited in the middle ' });
      await app.until(() => journals().length === 3, 'three journals within the interval', 8000);
      console.log(`  journals of three documents after ${Date.now() - t0} ms`);
      // only the user can read them, the names say nothing, the large file is not copied
      for (const name of journals()) {
        const st = statSync(join(home.dataDir, 'recovery', name));
        if (process.platform !== 'win32') assert.equal(st.mode & 0o777, 0o600, name);
        assert.ok(!/notes|big/.test(name), name);
        assert.ok(st.size < 1 << 20, `${name}: ${st.size} bytes for a file of ${bigSize}`);
      }
      // typed right before the end: this may be lost (it is younger than the interval)
      await app.call('type_text', { id: a.id, text: 'LATE ' });
      await app.kill();
      assert.equal(readFileSync(small, 'utf8'), 'one\ntwo\n');
      assert.equal(journals().length, 3);

      // ---- run 2: the offer is answered with "restore"
      app = await startApp(home, { env: { EDITLICIOUS_E2E_RECOVERY: 'restore' } });
      let docs = [];
      await app.until(async () => {
        docs = (await app.call('list_documents')).documents.filter((d) => d.unsaved);
        return docs.length === 3;
      }, 'three restored documents');
      const byName = (n) => docs.find((d) => d.name === n);
      const notes = await textOf(app, byName('notes.txt').id);
      assert.match(notes, /^(LATE )?before the crash one\ntwo\n$/);
      console.log(`  notes.txt came back${notes.startsWith('LATE') ? ' with' : ' without'} the last word`);
      const unnamed = docs.find((d) => !d.path);
      assert.equal(await textOf(app, unnamed.id), 'never saved 😀');
      const bigDoc = byName('big.log');
      const middle = Math.floor(bigDoc.lines / 2);
      assert.match(await textOf(app, bigDoc.id, middle, middle), /^edited in the middle 2026-12-23/);
      // restoring wrote nothing to the user's files
      assert.equal(readFileSync(small, 'utf8'), 'one\ntwo\n');
      assert.equal(statSync(big).size, bigSize);

      // ---- saving removes the journals; a clean quit leaves nothing at all
      await app.call('save_document', { id: byName('notes.txt').id });
      await app.call('save_document', { id: unnamed.id, path: join(home.files, 'new.txt') });
      await app.call('save_document', { id: bigDoc.id });
      assert.equal(readFileSync(join(home.files, 'new.txt'), 'utf8'), 'never saved 😀');
      assert.equal(statSync(big).size, bigSize + 'edited in the middle '.length);
      await app.until(() => journals().length === 0, 'no journal after saving', 8000);
      await app.call('run_action', { action: 'app.quit' });
      await app.ended();
      assert.deepEqual(readdirSync(join(home.dataDir, 'recovery')), []);

      // ---- switched off: nothing is written
      app = await startApp(home, { settings: { crashRecovery: false } });
      const c = await app.call('open_document', { path: small });
      await app.call('type_text', { id: c.id, text: 'x' });
      await sleep(3500);
      assert.equal(journals().length, 0);
      await app.stop();
    } finally {
      home.remove();
    }
  },

  /**
   * Prompt 037: the tabs of the last session are there at once, only the active file is read;
   * the others when their tab is activated. A tab that is never looked at costs nothing and is
   * in session.json afterwards as it was.
   */
  async '037'() {
    const home = makeHome();
    try {
      const names = ['a.txt', 'b.txt', 'c.txt', 'd.txt'];
      const paths = names.map((n) => join(home.files, n));
      paths.forEach((p, i) => writeFileSync(p, `file ${names[i]}\n${'line\n'.repeat(50)}`));
      const before = {
        version: 1,
        files: [
          { path: paths[0], line: 10, ch: 2, top: 5, markers: ['line'] },
          { path: paths[1], line: 3, ch: 1, top: 0 },
          { path: paths[2], line: 20, ch: 0, top: 12 },
          { path: paths[3], line: 7, ch: 3, top: 2, encoding: 'windows-1252' },
        ],
        active: 1,
        recent: [],
        tabs: 'auto',
        findHistory: [],
        replaceHistory: [],
      };
      const sessionFile = join(home.configDir, 'session.json');
      writeFileSync(sessionFile, JSON.stringify(before));
      const app = await startApp(home);
      const list = async () => (await app.call('list_documents')).documents;
      // the active file is loaded, the other three are tabs the AI sees as "not loaded"
      let docs = [];
      await app.until(async () => {
        docs = await list();
        return docs.length === 4 && docs.some((d) => d.active);
      }, 'four tabs, the active one loaded');
      const loaded = () => docs.filter((d) => d.loaded !== false);
      assert.deepEqual(loaded().map((d) => [d.name, d.active]), [['b.txt', true]]);
      assert.deepEqual(docs.filter((d) => d.loaded === false).map((d) => d.name), ['a.txt', 'c.txt', 'd.txt']);

      // "next file": c is read now and shown where it was (line 21, column 1)
      await app.call('run_action', { action: 'file.next' });
      await app.until(async () => {
        docs = await list();
        return docs.some((d) => d.name === 'c.txt' && d.active);
      }, 'c.txt after file.next');
      const c = docs.find((d) => d.name === 'c.txt');
      const state = await app.call('get_state', { id: c.id });
      assert.equal(state.selections[0].head.line, 21);
      // the AI opens a by its path: the same tab, no fifth one
      const a = await app.call('open_document', { path: paths[0] });
      await app.until(async () => {
        docs = await list();
        return docs.some((d) => d.id === a.id && d.active);
      }, 'a.txt opened by path');
      assert.equal(docs.length, 4);
      assert.deepEqual(docs.filter((d) => d.loaded === false).map((d) => d.name), ['d.txt']);

      // a clean quit asks nothing (nothing is unsaved, d was never read)
      await app.call('run_action', { action: 'app.quit' });
      await app.ended();
      const after = JSON.parse(readFileSync(sessionFile, 'utf8'));
      assert.deepEqual(after.files.map((f) => f.path), paths);
      // never looked at: exactly as before
      assert.deepEqual(after.files[3], before.files[3]);
      // looked at: its place is the one it was restored to
      assert.equal(after.files[2].line, 20);
      assert.equal(after.active, 0);
    } finally {
      home.remove();
    }
  },
};

if (import.meta.filename === process.argv[1] && process.argv[2] === 'measure-session') {
  // node scripts/app-e2e.mjs measure-session 300 1000
  for (const mb of process.argv.slice(3).map(Number)) {
    const r = await measureSessionStart(mb);
    console.log(`3 × ${r.mb} MB in the session: active file after ${r.activeMs} ms, ${r.loaded} loaded, ${r.rssMb} MB resident`);
  }
} else if (import.meta.filename === process.argv[1]) {
  const wanted = process.argv.slice(2);
  const names = wanted.length ? wanted : Object.keys(scenarios);
  for (const name of names) {
    assert.ok(scenarios[name], `unknown scenario ${name}`);
    const t = Date.now();
    await scenarios[name]();
    console.log(`✔ ${name} (${Date.now() - t} ms)`);
  }
}
