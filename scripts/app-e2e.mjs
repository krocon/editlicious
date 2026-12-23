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
  appendFileSync,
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
    return result;
  } finally {
    await stop();
    home.remove();
  }
}

/**
 * Follows a log that gets 1 MB per second for `minutes` minutes (design 038: processor and
 * memory over ten minutes). Says what the process used on average and how its memory grew.
 */
export async function measureFollow(minutes) {
  const home = makeHome();
  let stop = async () => {};
  try {
    const log = join(home.files, 'growing.log');
    const line = '2026-12-23 10:00:00 INFO a line of a growing log file, eighty bytes long ......\n';
    const block = line.repeat(13107);
    writeFileSync(log, line);
    const app = await startApp(home, { args: [log] });
    stop = app.stop;
    let id = 0;
    await app.until(async () => {
      const d = (await app.call('list_documents')).documents.find((x) => x.path === log);
      id = d?.id ?? 0;
      return !!d?.active;
    }, 'the log');
    await app.call('run_action', { id, action: 'view.follow' });
    await app.until(async () => (await app.call('get_state', { id })).follows, 'following');
    const usage = () => {
      const out = execFileSync('ps', ['-o', '%cpu=,rss=', '-p', String(app.pid)], { encoding: 'utf8' });
      const [cpu, rss] = out.trim().split(/\s+/).map(Number);
      return { cpu, rss: Math.round(rss / 1024) };
    };
    const first = usage();
    const cpus = [];
    const lines = async () => (await app.call('get_state', { id })).lines;
    // per append: how long until its lines are in the document (looked at every 50 ms)
    const waiting = [];
    const lags = [];
    let appended = 2;
    let done = false;
    let failed = null;
    const watch = (async () => {
      while (!done || waiting.length) {
        const have = await lines();
        while (waiting.length && have >= waiting[0].lines) {
          const lag = Date.now() - waiting.shift().at;
          lags.push(lag);
          if (lag > 3000 && process.env.E2E_VERBOSE) console.log(`after ${lags.length} s: ${lag} ms behind`);
        }
        assert.ok(!waiting.length || Date.now() - waiting[0].at < 60000, 'the app stopped following');
        await sleep(50);
      }
    })().catch((e) => (failed = e));
    for (let second = 1; second <= minutes * 60; second++) {
      const t = Date.now();
      appendFileSync(log, block);
      appended += 13107;
      waiting.push({ at: Date.now(), lines: appended });
      if (failed) throw failed;
      if (second % 10 === 0) cpus.push(usage().cpu);
      await sleep(Math.max(0, 1000 - (Date.now() - t)));
    }
    done = true;
    await watch;
    if (failed) throw failed;
    lags.sort((x, y) => x - y);
    const worstLag = lags.at(-1);
    const medianLag = lags[lags.length >> 1];
    const last = usage();
    const result = {
      minutes,
      appendedMb: minutes * 60,
      cpuAvg: Math.round((cpus.reduce((a, b) => a + b, 0) / cpus.length) * 10) / 10,
      cpuMax: Math.max(...cpus),
      rssStart: first.rss,
      rssEnd: last.rss,
      worstLagMs: worstLag,
      medianLagMs: medianLag,
    };
    return result;
  } finally {
    await stop();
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

  /**
   * Prompt 038: a log that is still written to. The new end of a file that grew comes without
   * reading the file again; "follow the end of the file" shows new lines within about a second,
   * survives a rotation and a file that is gone for a while; the lines with a match go into a
   * new document. The big file has `E2E_BIG_LINES` lines (default 1 million; the prompt's 10
   * million: `E2E_BIG_LINES=10000000`).
   */
  async '038'() {
    const home = makeHome();
    try {
      const log = join(home.files, 'app.log');
      const line = (n) => `2026-12-23 10:00:00 INFO request ${n} done\n`;
      writeFileSync(log, Array.from({ length: 1000 }, (_, n) => line(n)).join(''));
      const app = await startApp(home, { args: [log] });
      const list = async () => (await app.call('list_documents')).documents;
      let docs = [];
      await app.until(async () => (docs = await list()).some((d) => d.path === log && d.active), 'the log');
      const id = docs.find((d) => d.path === log).id;
      const state = () => app.call('get_state', { id });
      assert.equal((await state()).lines, 1001);

      // ---- follow: new lines appear within about a second, the caret stays at the end
      await app.call('run_action', { action: 'view.follow' });
      await app.until(async () => (await state()).follows, 'the document follows');
      assert.equal((await state()).selections[0].head.line, 1001);
      // a document that follows is read-only – the AI is told so
      await assert.rejects(app.call('type_text', { id, text: 'x' }), /read_only/);
      assert.equal((await state()).lines, 1001);
      let slowest = 0;
      for (let round = 0; round < 5; round++) {
        const t = Date.now();
        appendFileSync(log, line(1000 + round * 2) + line(1001 + round * 2));
        await app.until(async () => (await state()).lines === 1003 + round * 2, 'the appended lines', 4000);
        slowest = Math.max(slowest, Date.now() - t);
      }
      assert.ok(slowest < 2500, `new lines took ${slowest} ms`);
      let s = await state();
      assert.equal(s.unsaved, false);
      assert.equal(s.selections[0].head.line, 1011);
      const last = await app.call('read_range', { id, from_line: 1010 });
      assert.match(last.text, /request 1009 done/);
      // half a line, then the rest: the text is whole in the end
      appendFileSync(log, '2026-12-23 10:00:01 WARN sl');
      await app.until(async () => (await state()).chars > s.chars, 'half a line');
      appendFileSync(log, 'ow – ä€😀\n');
      await app.until(async () => (await state()).lines === 1012, 'the rest of the line');
      assert.match((await app.call('read_range', { id, from_line: 1011 })).text, /WARN slow – ä€😀/);

      // ---- rotation: the file starts again, the app reads it whole and goes on following
      writeFileSync(log, line(1) + line(2));
      await app.until(async () => (await state()).lines === 3, 'the rotated file', 5000);
      assert.equal((await state()).follows, true);
      appendFileSync(log, line(3));
      await app.until(async () => (await state()).lines === 4, 'a line after the rotation', 4000);

      // ---- gone for a while: nothing breaks, it goes on when the file is back
      rmSync(log);
      await sleep(2500);
      assert.equal((await state()).lines, 4);
      writeFileSync(log, line(1));
      await app.until(async () => (await state()).lines === 2, 'the file that came back', 5000);
      assert.equal((await state()).follows, true);

      // ---- off: the document can be edited again (whether the clock rests is a frontend test:
      // here the window may get the focus at any time, and that looks at the file too)
      await app.call('run_action', { action: 'view.follow' });
      await app.until(async () => !(await state()).follows, 'following is off');
      await app.call('type_text', { id, text: 'x' });
      assert.equal((await state()).unsaved, true);
      await app.call('run_command', { id, command: { type: 'undo' } });

      // ---- a big log: the lines with ERROR into a new document; the source stays usable
      const lines = Number(process.env.E2E_BIG_LINES ?? 1_000_000);
      const big = join(home.files, 'big.log');
      await new Promise((done) => {
        const out = createWriteStream(big);
        let n = 0;
        const more = () => {
          while (n < lines) {
            let block = '';
            for (const end = Math.min(lines, n + 20000); n < end; n++) {
              block += n % 1000 === 7 ? `10:00:00 ERROR request ${n} failed\n` : `10:00:00 INFO request ${n} done\n`;
            }
            if (!out.write(block)) return out.once('drain', more);
          }
          out.end(done);
        };
        more();
      });
      const bigDoc = await app.call('open_document', { path: big });
      const before = rssMb(app.pid);
      let t = Date.now();
      const made = await app.call('extract_lines', { id: bigDoc.id, pattern: 'ERROR', case: true });
      const extractMs = Date.now() - t;
      assert.equal(made.lines, lines / 1000 + 1);
      assert.equal(made.document.path, null);
      assert.equal(made.document.dirty, true);
      const first = await app.call('read_range', { id: made.document.id, from_line: 1, to_line: 2 });
      assert.equal(first.text, '10:00:00 ERROR request 7 failed\n10:00:00 ERROR request 1007 failed');
      await app.until(async () => (await list()).some((d) => d.id === made.document.id && d.active), 'the new tab');
      // the other way round: every line but those
      const others = await app.call('extract_lines', { id: bigDoc.id, pattern: 'ERROR', case: true, invert: true });
      assert.equal(others.lines, lines - lines / 1000 + 1);
      // nothing fits: no document
      const tabs = (await list()).length;
      assert.deepEqual(await app.call('extract_lines', { id: bigDoc.id, pattern: 'no such text' }), { lines: 0 });
      assert.equal((await list()).length, tabs);

      // ---- the big file grows by three lines: its new end comes without reading it again
      await app.call('activate_document', { id: bigDoc.id });
      await app.until(async () => (await list()).some((d) => d.id === bigDoc.id && d.active), 'the big log in front');
      appendFileSync(big, '10:00:01 INFO one\n10:00:01 INFO two\n10:00:01 INFO three\n');
      await app.call('run_action', { id: bigDoc.id, action: 'view.follow' });
      t = Date.now();
      await app.until(async () => (await app.call('get_state', { id: bigDoc.id })).lines === lines + 4, 'three new lines', 8000);
      const appendMs = Date.now() - t;
      console.log(
        `  038: ${lines} lines – ERROR lines into a new document in ${extractMs} ms; three appended lines after ${appendMs} ms; ` +
          `${before} MB resident before, ${rssMb(app.pid)} MB after`,
      );
      await app.stop();
    } finally {
      home.remove();
    }
  },

  /**
   * Prompt 039: one line of JSON (`E2E_BIG_MB`, default 20; the prompt's 100 MB:
   * `E2E_BIG_MB=100`) becomes lines and, with one undo, the one line again; broken JSON stays
   * as it is; XML keeps its text.
   */
  async '039'() {
    const home = makeHome();
    try {
      const mb = Number(process.env.E2E_BIG_MB ?? 20);
      const big = join(home.files, 'line.json');
      const parts = ['{"items":['];
      let size = 0;
      for (let i = 0; size < mb << 20; i++) {
        const item = `${i ? ',' : ''}{"id":${i},"name":"item ${i} é😀","price":${i % 1000}.10,"big":12345678901234567890,"tags":["a","b"]}`;
        parts.push(item);
        size += Buffer.byteLength(item);
      }
      parts.push(']}');
      const line = parts.join('');
      writeFileSync(big, line);
      const broken = join(home.files, 'broken.json');
      writeFileSync(broken, '{\n  "a": [1, 2,\n  "b": "open\n}\n');
      const xml = join(home.files, 'doc.xml');
      const xmlText = '<?xml version="1.0"?><doc><p>Text  with <b>two</b>  spaces </p><empty/><v> 1 </v></doc>';
      writeFileSync(xml, xmlText);

      const app = await startApp(home, { args: [big] });
      let id = 0;
      await app.until(async () => {
        const d = (await app.call('list_documents')).documents.find((x) => x.path === big);
        id = d?.id ?? 0;
        return !!d?.active;
      }, 'the JSON file', 60000);
      const state = (doc = id) => app.call('get_state', { id: doc });
      const start = await state();
      assert.equal(start.lines, 1);

      // ---- format: lines one can read, numbers and escapes as they were
      let t = Date.now();
      await app.call('run_action', { id, action: 'edit.format' });
      await app.until(async () => (await state()).lines > 1000, 'the formatted JSON', 120000);
      const formatMs = Date.now() - t;
      const formatted = await state();
      const head = await app.call('read_range', { id, from_line: 1, to_line: 12 });
      assert.match(head.text, /^\{\n {4}"items": \[\n {8}\{\n {12}"id": 0,\n {12}"name": "item 0 é😀",\n {12}"price": 0\.10,\n {12}"big": 12345678901234567890,/);
      assert.equal(formatted.unsaved, true);

      // ---- one undo: the one line again, character for character (the file is unchanged)
      await app.call('run_command', { id, command: { type: 'undo' } });
      const back = await state();
      assert.deepEqual([back.lines, back.chars, back.unsaved], [1, start.chars, false]);
      const tail = await app.call('read_range', { id, from_line: 1, max_chars: 60 });
      assert.equal(tail.text.slice(0, 60), line.slice(0, 60));

      // ---- format and minify again: the same text as before
      await app.call('run_command', { id, command: { type: 'redo' } });
      t = Date.now();
      await app.call('run_action', { id, action: 'edit.minify' });
      await app.until(async () => (await state()).lines === 1, 'the minified JSON', 120000);
      const minifyMs = Date.now() - t;
      assert.equal((await state()).chars, start.chars);
      await app.call('save_document', { id, path: join(home.files, 'again.json') });
      assert.ok(readFileSync(join(home.files, 'again.json')).equals(Buffer.from(line)));

      // ---- broken JSON: nothing changes
      const b = await app.call('open_document', { path: broken });
      const before = await state(b.id);
      await app.call('run_action', { id: b.id, action: 'edit.format' });
      await sleep(1500);
      const after = await state(b.id);
      assert.deepEqual([after.revision, after.chars, after.unsaved], [before.revision, before.chars, false]);

      // ---- XML: lines between the tags, not a character of text lost; minify gives the original
      const x = await app.call('open_document', { path: xml });
      await app.call('run_action', { id: x.id, action: 'edit.format' });
      await app.until(async () => (await state(x.id)).lines === 6, 'the formatted XML');
      const lines = await app.call('read_range', { id: x.id, from_line: 1, to_line: 6 });
      assert.equal(lines.text, '<?xml version="1.0"?>\n<doc>\n    <p>Text  with <b>two</b>  spaces </p>\n    <empty/>\n    <v> 1 </v>\n</doc>');
      await app.call('run_action', { id: x.id, action: 'edit.minify' });
      await app.until(async () => (await state(x.id)).lines === 1, 'the minified XML');
      assert.equal((await app.call('read_range', { id: x.id, from_line: 1 })).text, xmlText);
      console.log(`  039: ${mb} MB of JSON in one line – formatted to ${formatted.lines} lines in ${formatMs} ms, minified again in ${minifyMs} ms; ${rssMb(app.pid)} MB resident`);
      await app.stop();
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
} else if (import.meta.filename === process.argv[1] && process.argv[2] === 'measure-follow') {
  // node scripts/app-e2e.mjs measure-follow 10
  const r = await measureFollow(Number(process.argv[3] ?? 10));
  console.log(
    `followed ${r.minutes} min at 1 MB/s (${r.appendedMb} MB): processor ${r.cpuAvg} % on average (highest ${r.cpuMax} %), ` +
      `${r.rssStart} MB resident at the start, ${r.rssEnd} MB at the end; new lines there after ${r.medianLagMs} ms (median), at most ${r.worstLagMs} ms`,
  );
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
