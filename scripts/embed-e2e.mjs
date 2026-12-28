#!/usr/bin/env node
// End-to-end check of the embedded editor (prompts 025–031, 034): `pnpm build:element`, then
// `node scripts/embed-e2e.mjs`.
//
// 1. The demo page site/embed/ in headless Chromium: everything the component can do.
// 2. How the engine starts (prompt 034), in Chromium, Firefox and WebKit: library from the
//    page's own origin, from another origin (a CDN), each with and without a strict Content
//    Security Policy, and a start that fails.
// 3. Copy, cut and paste on a page without HTTPS (a server in the local network), in all three:
//    the page is served on this machine's own network address. This part uses the clipboard.
//
// Playwright is a dev dependency; its browsers are not (`pnpm exec playwright install chromium
// firefox webkit`). Without them the script says so and stops – in CI (`CI` set) that is an error.
// `ONLY=start`, `ONLY=demo` or `ONLY=clipboard` runs one part, `BROWSERS=chromium` fewer browsers.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css' };
const ENGINES = (process.env.BROWSERS ?? 'chromium,firefox,webkit').split(',');
const only = process.env.ONLY ?? '';

/** Not being able to test is an error where tests must run. */
function skip(why) {
  console.log(`${why} – skipped`);
  process.exit(process.env.CI ? 1 : 0);
}

let playwright;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  skip('playwright is not installed (pnpm install)');
}
for (const name of ENGINES) {
  if (!existsSync(playwright[name].executablePath())) {
    skip(`the ${name} of playwright is not installed (pnpm exec playwright install ${ENGINES.join(' ')})`);
  }
}
if (!existsSync(join(site, 'embed', 'lib', 'editlicious-editor.js'))) skip('site/embed/lib is missing (pnpm build:element)');
const { chromium } = playwright;

// ---------------------------------------------------------------- servers

/** The page that starts one editor the way the query says (prompt 034). */
const START_PAGE = `<!doctype html>
<meta charset="utf-8">
<title>start</title>
<div id="host"></div>
<script type="module" src="/__start.js"></script>
`;

/**
 * `mode=readme`: the element is on the page and the library is just loaded – the first example
 * of the package's README. `mode=init`: `initEditlicious(init)` first, then the element.
 */
const START_SCRIPT = `const q = new URLSearchParams(location.search);
const lib = q.get('lib');
const result = (window.result = { events: [], violations: [] });
// what the Content Security Policy refused (a way that is not allowed is expected to be tried)
addEventListener('securitypolicyviolation', (e) => result.violations.push(e.violatedDirective + ' ' + e.blockedURI));
const add = () => {
  const el = document.createElement('editlicious-editor');
  el.id = 'x';
  el.setAttribute('value', 'hello\\nworld');
  el.style.cssText = 'display:block;height:200px';
  el.addEventListener('ed-ready', () => result.events.push('ready'));
  el.addEventListener('ed-error', (e) => {
    result.events.push('error');
    result.error = e.detail;
  });
  document.getElementById('host').append(el);
};
try {
  if (q.get('mode') === 'readme') add();
  const m = await import(lib + 'editlicious-editor.js');
  result.init = await m.initEditlicious(JSON.parse(q.get('init') ?? '{}'));
} catch (e) {
  result.initError = String(e);
}
if (q.get('mode') !== 'readme') add();
result.done = true;
`;

/** Content Security Policies by name; `LIB` is the origin the library comes from. */
const POLICIES = {
  // way a: everything from the page's own origin
  self: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'unsafe-inline'",
  // way b: the library from another origin, its worker started from a blob. The worker module
  // is imported by the worker, and what a module worker imports falls under `worker-src`
  // (measured in Chromium, Firefox and WebKit) – so the library's origin stands there too
  blob: "default-src 'none'; script-src 'self' LIB 'wasm-unsafe-eval'; worker-src blob: LIB; connect-src LIB; style-src 'unsafe-inline'",
  // way c: no worker allowed at all
  noworker: "default-src 'none'; script-src 'self' LIB 'wasm-unsafe-eval'; worker-src 'none'; connect-src LIB; style-src 'unsafe-inline'",
};

function serve(dir, { cors = false, host = '127.0.0.1' } = {}) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const headers = cors ? { 'access-control-allow-origin': '*' } : {};
    if (url.pathname === '/__start.html') {
      const policy = POLICIES[url.searchParams.get('csp')];
      if (policy) headers['content-security-policy'] = policy.replaceAll('LIB', new URL(url.searchParams.get('lib')).origin);
      res.writeHead(200, { ...headers, 'content-type': 'text/html' });
      return res.end(START_PAGE);
    }
    if (url.pathname === '/__start.js') {
      res.writeHead(200, { ...headers, 'content-type': 'text/javascript' });
      return res.end(START_SCRIPT);
    }
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(dir, path.endsWith('/') ? path + 'index.html' : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { ...headers, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, headers).end();
    }
  });
  return new Promise((r) => server.listen(0, host, () => r(server)));
}

const server = await serve(site);
// the "CDN": another origin (another port) that allows everyone to read
const cdn = await serve(join(site, 'embed', 'lib'), { cors: true });
const origin = `http://127.0.0.1:${server.address().port}`;
const cdnOrigin = `http://127.0.0.1:${cdn.address().port}`;
const url = `${origin}/embed/`;

const check = (ok, what) => {
  if (!ok) {
    console.error(`✗ ${what}`);
    process.exitCode = 1;
  } else console.log(`✓ ${what}`);
};

// ---------------------------------------------------------------- how the engine starts (034)

const sameLib = `${origin}/embed/lib/`;
const cdnLib = `${cdnOrigin}/`;
const START_CASES = [
  { name: 'own origin', lib: sameLib, mode: 'readme', engine: 'worker' },
  { name: 'own origin, strict CSP', lib: sameLib, mode: 'readme', csp: 'self', engine: 'worker' },
  { name: 'other origin (the README example)', lib: cdnLib, mode: 'readme', engine: 'blob-worker' },
  { name: 'other origin, CSP with worker-src blob: and the origin', lib: cdnLib, mode: 'readme', csp: 'blob', engine: 'blob-worker' },
  { name: 'other origin, CSP without workers', lib: cdnLib, mode: 'readme', csp: 'noworker', engine: 'main-thread' },
  { name: 'other origin, worker: false', lib: cdnLib, mode: 'init', init: { worker: false }, engine: 'main-thread' },
  { name: 'the engine cannot be loaded', lib: cdnLib, mode: 'init', init: { wasmUrl: `${cdnOrigin}/missing.wasm` }, fails: true },
];

async function startCases(name) {
  const browser = await playwright[name].launch();
  try {
    for (const c of START_CASES) {
      const page = await browser.newPage();
      if (process.env.DEBUG) page.on('console', (m) => console.log(`  [${m.type()}] ${m.text()}`));
      const q = new URLSearchParams({ lib: c.lib, mode: c.mode, csp: c.csp ?? '', init: JSON.stringify(c.init ?? {}) });
      await page.goto(`${origin}/__start.html?${q}`);
      const label = `${name}: ${c.name}`;
      try {
        await page.waitForFunction(() => window.result?.done && window.result.events.length > 0, null, { timeout: 20000 });
      } catch {
        const seen = await page.evaluate(() => JSON.stringify(window.result ?? null));
        check(false, `${label} – neither ed-ready nor ed-error (${seen})`);
        await page.close();
        continue;
      }
      const r = await page.evaluate(() => window.result);
      if (process.env.DEBUG) console.log(`  violations: ${r.violations.join(' | ') || 'none'}`);
      if (c.fails) {
        check(r.events.join() === 'error' && !!r.initError, `${label} → ed-error and a rejected initEditlicious() (${r.error?.message})`);
      } else {
        check(r.events.join() === 'ready' && r.init?.engine === c.engine, `${label} → ${c.engine} (got ${r.init?.engine ?? r.initError}, events ${r.events.join()})`);
        await page.waitForFunction(() => document.getElementById('x').shadowRoot.querySelectorAll('.row').length > 0);
        await page.locator('#x textarea').focus();
        await page.keyboard.type('typed ');
        await page.waitForTimeout(200);
        const value = await page.evaluate(() => document.getElementById('x').getValue());
        check(value === 'typed hello\nworld', `${label}: text shows and typing works (${JSON.stringify(value)})`);
        // for a screen reader (prompt 040): the input field holds the line of the caret, and
        // moving the caret brings the other line – in every browser engine
        const field = () =>
          page.evaluate(() => {
            const t = document.getElementById('x').shadowRoot.querySelector('textarea');
            return [t.value, t.selectionStart, t.selectionEnd, t.getAttribute('aria-multiline')];
          });
        const first = await field();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Shift+ArrowLeft');
        await page.keyboard.type('X');
        await page.waitForTimeout(200);
        const second = await field();
        const after = await page.evaluate(() => document.getElementById('x').getValue());
        check(
          first.join() === 'typed hello,6,6,true' && second.join() === 'worlX,5,5,true' && after === 'typed hello\nworlX',
          `${label}: the input field mirrors the caret's line (${JSON.stringify([first, second, after])})`,
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- without HTTPS (http://tower)

/**
 * `navigator.clipboard` only exists on HTTPS pages and localhost. Every other page copies within
 * the keystroke or not at all (Safari) and pastes from the browser's `paste` event.
 */
async function clipboardCases(name, base) {
  const browser = await playwright[name].launch();
  try {
    const page = await browser.newPage();
    const q = new URLSearchParams({ lib: `${base}/embed/lib/`, mode: 'init', init: '{}' });
    await page.goto(`${base}/__start.html?${q}`);
    await page.waitForFunction(() => window.result?.events.includes('ready'), null, { timeout: 20000 });
    const insecure = await page.evaluate(() => !isSecureContext && !navigator.clipboard);
    check(insecure, `${name}: the page has no clipboard of its own`);
    await page.evaluate(() => {
      const t = document.createElement('textarea');
      t.id = 'plain';
      document.body.append(t);
    });
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    const value = () => page.evaluate(() => document.getElementById('x').getValue());
    /** What another field gets: the real clipboard. */
    const elsewhere = async () => {
      await page.evaluate(() => (document.getElementById('plain').value = ''));
      await page.locator('#plain').focus();
      await page.keyboard.press(`${mod}+v`);
      await page.waitForTimeout(150);
      return page.evaluate(() => document.getElementById('plain').value);
    };
    /** Mod stays down for all keys, with the pauses of a fast typist. */
    const held = async (...keys) => {
      await page.locator('#x textarea').focus();
      await page.keyboard.down(mod);
      for (const k of keys) {
        await page.waitForTimeout(60);
        await page.keyboard.press(k);
      }
      await page.keyboard.up(mod);
      await page.waitForTimeout(200);
    };

    await page.evaluate(() => document.getElementById('x').setValue('one äö\ntwo\nthree'));
    await held('a', 'c');
    let got = await elsewhere();
    check(got === 'one äö\ntwo\nthree', `${name}: Mod+A, Mod+C copies everything (${JSON.stringify(got)})`);

    await page.evaluate(() => document.getElementById('x').goTo(2, 1));
    await held('c');
    got = await elsewhere();
    check(got === 'two\n', `${name}: Mod+C without a selection copies the line (${JSON.stringify(got)})`);

    await held('x');
    got = [await elsewhere(), await value()];
    check(got.join('|') === 'two\n|one äö\nthree', `${name}: Mod+X takes the line away (${JSON.stringify(got)})`);

    await held('v');
    got = await value();
    check(got === 'one äö\ntwo\nthree', `${name}: Mod+V puts it back (${JSON.stringify(got)})`);

    await page.evaluate(() => (document.getElementById('plain').value = 'from the page'));
    await page.locator('#plain').focus();
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press(`${mod}+c`);
    await held('a', 'v');
    got = await value();
    check(got === 'from the page', `${name}: text copied elsewhere arrives (${JSON.stringify(got)})`);
  } finally {
    await browser.close();
  }
}

if (only === '' || only === 'clipboard') {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address;
  if (lan) {
    const plain = await serve(site, { host: lan });
    // one after the other: they share the clipboard
    for (const name of ENGINES) await clipboardCases(name, `http://${lan}:${plain.address().port}`);
    plain.close();
  } else console.log('no network address – the clipboard without HTTPS was not checked');
}
if (only === '' || only === 'start') await Promise.all(ENGINES.map(startCases));
if (only === 'start' || only === 'clipboard') {
  server.close();
  cdn.close();
  process.exit();
}

// ---------------------------------------------------------------- the demo page

const browser = await chromium.launch();
const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const shot = process.env.SHOT;

try {
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById('log').textContent.includes('b ready'), null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const rows = (id) => page.evaluate((id) => document.getElementById(id).shadowRoot.querySelectorAll('.row').length, id);
  check((await rows('a')) > 0 && (await rows('b')) > 0, 'both editors render');
  check(await page.evaluate(() => !document.documentElement.hasAttribute('data-theme') && !document.documentElement.hasAttribute('data-scheme') && !document.documentElement.style.cssText), '<html> untouched');
  const bg = (id) => page.evaluate((id) => getComputedStyle(document.getElementById(id)).backgroundColor, id);
  check((await bg('a')) !== (await bg('b')), `own colours per instance (${await bg('a')} / ${await bg('b')})`);

  // C has no built-in scheme: its colours are the page's variables and follow them (prompt 026)
  const cBg = () => page.evaluate(() => getComputedStyle(document.getElementById('c').shadowRoot.querySelector('app-editor-view')).backgroundColor);
  const kw = () => page.evaluate(() => {
    const run = [...document.getElementById('c').shadowRoot.querySelectorAll('.run[data-s="3"]')][0];
    return run ? getComputedStyle(run).color : '';
  });
  check((await cBg()) === 'rgb(253, 246, 227)', `scheme="none": background from the page (${await cBg()})`);
  check((await kw()) === 'rgb(133, 153, 0)', `scheme="none": keyword colour from the page (${await kw()})`);
  await page.click('[data-app-theme="dusk"]');
  check((await cBg()) === 'rgb(0, 43, 54)', `a theme change on <html> repaints the editor (${await cBg()})`);
  await page.evaluate(() => document.getElementById('a').style.setProperty('--syn-keyword', 'rgb(1, 2, 3)'));
  const kwA = await page.evaluate(() => getComputedStyle(document.getElementById('a').shadowRoot.querySelector('.run[data-s="3"]')).color);
  check(kwA === 'rgb(1, 2, 3)', 'a variable on the element wins over the built-in scheme');
  await page.evaluate(() => document.getElementById('a').style.removeProperty('--syn-keyword'));

  // typing in A leaves B alone
  const textarea = (id) => page.locator(`#${id} textarea`);
  await textarea('a').focus();
  await page.keyboard.type('// hi\n');
  const va = await page.evaluate(() => document.getElementById('a').getValue());
  const vb = await page.evaluate(() => document.getElementById('b').getValue());
  check(va.startsWith('// hi\n') && !vb.includes('// hi'), `typing goes to A only (${JSON.stringify(va.slice(0, 12))})`);
  check((await page.locator('#log').textContent()).includes('a change'), 'ed-change fired');

  // Mod+F opens the find bar in A only; keys outside the editors stay with the page
  await page.keyboard.press('ControlOrMeta+f');
  await page.waitForTimeout(200);
  const findOpen = (id) => page.evaluate((id) => !!document.getElementById(id).shadowRoot.querySelector('app-find-bar'), id);
  check((await findOpen('a')) && !(await findOpen('b')), 'Mod+F opens the find bar of A only');
  await page.keyboard.type('println');
  await page.keyboard.press('Escape');
  const n = await page.evaluate(() => document.getElementById('a').find('fn'));
  check(n.total >= 1, `find() counts ${n.total}`);

  // for a screen reader (prompt 040): the accessibility tree has a text box with the line of the
  // caret, named by the page; a composition (IME) still types
  const a11y = await page.evaluate(async () => {
    const c = document.getElementById('c');
    const before = await c.getValue();
    c.setAttribute('aria-label', 'SQL of the report');
    await c.setValue('select 1\nfrom dual');
    await c.goTo(2, 6);
    c.focus();
    await c.runCommand({ type: 'frame' });
    await new Promise((r) => setTimeout(r, 100));
    const t = c.shadowRoot.querySelector('textarea');
    return { before, label: t.getAttribute('aria-label'), value: t.value, at: t.selectionStart };
  });
  const tree = await page.locator('#c').ariaSnapshot();
  check(a11y.label === 'SQL of the report' && a11y.value === 'from dual' && a11y.at === 5, `the input field: named by the page, the caret's line, the caret (${JSON.stringify(a11y)})`);
  check(/textbox "SQL of the report".*from dual/.test(tree), `the accessibility tree has the text box with the line (${JSON.stringify(tree.slice(0, 200))})`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.imeSetComposition', { text: '日本', selectionStart: 2, selectionEnd: 2 });
  await cdp.send('Input.insertText', { text: '日本' });
  await page.waitForTimeout(200);
  const composed = await page.evaluate(async () => {
    const c = document.getElementById('c');
    const value = await c.getValue();
    const field = c.shadowRoot.querySelector('textarea').value;
    c.removeAttribute('aria-label');
    return { value, field };
  });
  check(composed.value === 'select 1\nfrom 日本dual' && composed.field === 'from 日本dual', `a composition types once and the field shows the line again (${JSON.stringify(composed)})`);
  await page.evaluate((before) => document.getElementById('c').setValue(before), a11y.before);

  // format and minify JSON (prompt 039): the same actions as in the app
  const fmt = await page.evaluate(async () => {
    const c = document.getElementById('c');
    const before = await c.getValue();
    const line = '{"n":[1.0,1e400],"s":"\\u00e9 é😀"}';
    await c.setValue(line);
    const ran = c.runAction('edit.format');
    await c.runCommand({ type: 'frame' });
    const formatted = await c.getValue();
    await c.runCommand({ type: 'reformat', minify: true });
    const minified = await c.getValue();
    await c.setValue(before);
    return { ran, formatted, same: minified === line };
  });
  check(fmt.ran && fmt.formatted.split('\n').length === 7 && fmt.formatted.includes('1e400') && fmt.formatted.includes('"\\u00e9 é😀"'), `edit.format makes lines (${JSON.stringify(fmt.formatted)})`);
  check(fmt.same, 'minify gives the line back, character for character');

  // selection and ranges (prompt 027): exact with emoji and CRLF, replaceRange is one undo step
  const sel = await page.evaluate(async () => {
    const c = document.getElementById('c');
    const before = await c.getValue();
    await c.setValue('a👍b\r\ne\u0301x\r\nlast');
    await c.runCommand({ type: 'select', sels: [{ anchor: { line: 0, ch: 1 }, head: { line: 1, ch: 2 } }] });
    const s = await c.getSelection();
    const range = await c.getRange({ line: 1, ch: 2 }, { line: 2, ch: 3 });
    await c.replaceRange(s.start, s.end, s.text);
    const same = await c.getValue();
    await c.replaceRange({ line: 3, ch: 1 }, { line: 3, ch: 5 }, 'first');
    const replaced = await c.getValue();
    await c.runCommand({ type: 'undo' });
    const undone = await c.getValue();
    await c.setValue(before);
    return { s, range, same, replaced, undone };
  });
  check(sel.s.text === '👍b\r\ne\u0301' && sel.s.start.ch === 2 && sel.s.end.line === 2 && sel.s.end.ch === 3, `getSelection() is exact (${JSON.stringify(sel.s)})`);
  check(sel.range === sel.s.text, 'getRange() gives the same text');
  check(sel.same === 'a👍b\r\ne\u0301x\r\nlast', 'replaceRange() with the same text changes nothing');
  check(sel.replaced.endsWith('\r\nfirst') && sel.undone.endsWith('\r\nlast'), 'replaceRange() is one undo step');

  // suggestions from the page (prompt 028): 50 000 entries stay fluid, a slow answer never shows late
  const cOptions = () => page.evaluate(() => [...document.getElementById('c').shadowRoot.querySelectorAll('.completion [role="option"] .label')].map((e) => e.textContent));
  await page.evaluate(() => document.getElementById('c').setValue('SELECT * FROM '));
  await textarea('c').focus();
  await page.keyboard.press('ControlOrMeta+End');
  const k0 = Date.now();
  await page.keyboard.type('orders_00');
  await page.waitForFunction(() => document.getElementById('c').shadowRoot.querySelector('.completion [role="option"]'), null, { timeout: 5000 });
  check(Date.now() - k0 < 3000, `typing with a provider of 50 000 entries: ${Date.now() - k0} ms for 9 keys`);
  const opts = await cOptions();
  check(opts.length === 10 && opts[0].startsWith('orders_00'), `the list shows ten of the matches (${opts[0]})`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const taken = await page.evaluate(() => document.getElementById('c').getValue());
  check(/^SELECT \* FROM orders_00\d\d/.test(taken) && (await cOptions()).length === 0, `Enter takes the entry (${JSON.stringify(taken)})`);
  await page.check('#slow');
  // the click put the focus on the checkbox
  await textarea('c').focus();
  await page.keyboard.type(' WHERE cust');
  await page.waitForTimeout(300);
  const typedOn = await page.evaluate(() => document.getElementById('c').getValue());
  check(typedOn.endsWith(' WHERE cust'), 'a provider that takes 2 s does not hold up typing');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(2600);
  check((await cOptions()).length === 0, 'its late answer does not show after the caret moved');
  await page.uncheck('#slow');
  // snippets (prompt 030): prefix + Tab, then Tab from placeholder to placeholder
  await page.evaluate(() => {
    const c = document.getElementById('c');
    c.wordSuggest = false; // no list while typing: Tab is the snippet's
    return c.setValue('');
  });
  await textarea('c').focus();
  await page.keyboard.type('sel');
  await page.keyboard.press('Tab');
  await page.keyboard.type('id');
  await page.keyboard.press('Tab');
  await page.keyboard.type('t');
  await page.keyboard.press('Tab');
  await page.keyboard.type('x>1');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  const filled = await page.evaluate(() => {
    const c = document.getElementById('c');
    c.wordSuggest = true;
    return c.getValue();
  });
  check(filled === 'SELECT id FROM t WHERE x>1;', `a snippet is filled in with Tab and typing (${JSON.stringify(filled)})`);

  // markers of the page (prompt 029): they stay on their word, owners keep apart, 100 000 are fluid
  const mk = await page.evaluate(async () => {
    const c = document.getElementById('c');
    c.wordSuggest = false;
    await c.setValue('one\ntwo\nSELECT nmae FROM t\nfour\n');
    await c.setMarkers('a', [{ start: { line: 3, ch: 8 }, end: { line: 3, ch: 12 }, severity: 'error', message: 'unknown column', gutter: true }]);
    await c.setMarkers('b', [{ start: { line: 1, ch: 1 }, end: { line: 1, ch: 4 }, severity: 'running', lineBackground: true }]);
    await c.replaceRange({ line: 1, ch: 1 }, { line: 1, ch: 1 }, 'zero\nmore\n');
    const moved = await c.getMarkers('a');
    const word = await c.getRange(moved[0].start, moved[0].end);
    const drawn = c.shadowRoot.querySelectorAll('.row .deco').length;
    const symbol = !!c.shadowRoot.querySelector('.deco-symbol');
    await c.clearMarkers('a');
    const left = (await c.getMarkers()).map((m) => m.owner);
    return { moved: moved[0], word, drawn, symbol, left };
  });
  check(mk.word === 'nmae' && mk.moved.start.line === 5, `a marker stays on its word after lines were inserted before it (${JSON.stringify(mk.moved.start)})`);
  check(mk.drawn >= 2 && mk.symbol, 'markers are drawn with their gutter symbol');
  check(mk.left.join() === 'b', "clearMarkers('a') leaves the markers of b");
  await page.click('#many');
  await page.waitForFunction(() => document.getElementById('log').textContent.includes('100 000 markers in'), null, { timeout: 60000 });
  await textarea('c').focus();
  await page.keyboard.press('ControlOrMeta+Home');
  const m0 = Date.now();
  await page.keyboard.type('typing with markers');
  await page.keyboard.press('F8');
  await page.waitForTimeout(100);
  check(Date.now() - m0 < 3000, `typing 19 keys with 100 000 markers: ${Date.now() - m0} ms`);
  // (the tip comes with the frame that answers F8 – on a slow runner later than the 100 ms above)
  await page
    .waitForFunction(() => !!document.getElementById('c').shadowRoot.querySelector('.deco-tip')?.textContent.trim(), null, { timeout: 5000 })
    .catch(() => undefined);
  const tip = await page.evaluate(() => document.getElementById('c').shadowRoot.querySelector('.deco-tip')?.textContent.trim() ?? '');
  check(tip.startsWith('marker '), `F8 goes to a marker and shows its message (${tip})`);
  await page.evaluate(() => {
    const c = document.getElementById('c');
    c.wordSuggest = true;
    return c.setValue('');
  });

  // copy goes to the system clipboard
  await page.evaluate(() => document.getElementById('a').runCommand({ type: 'selectAll' }));
  await textarea('a').focus();
  await page.keyboard.press('ControlOrMeta+c');
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip.startsWith('// hi'), 'Mod+C puts the selection on the clipboard');

  // a typing script plays on B in real time
  await page.evaluate(() => document.getElementById('b').playScript('type "// played\\n"', 4));
  const vb1 = await page.evaluate(() => document.getElementById('b').getValue());
  check(vb1.startsWith('// played\n'), `playScript() types into B (${JSON.stringify(vb1.slice(0, 12))})`);

  // read-only
  await page.check('[data-ro="b"]');
  // the property applies with the next change detection (host attribute and engine together)
  await page.waitForFunction(() => document.getElementById('b').hasAttribute('data-read-only'));
  await textarea('b').focus();
  await page.keyboard.type('zzz');
  const vb2 = await page.evaluate(() => document.getElementById('b').getValue());
  check(!vb2.includes('zzz'), 'read-only refuses typing');
  check(await page.evaluate(() => document.getElementById('b').hasAttribute('data-read-only')), 'read-only shows on the host');

  // a million lines
  await page.click('[data-million="a"]');
  await page.waitForFunction(() => document.getElementById('log').textContent.includes('1 000 000 lines'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const count = await page.evaluate(() => document.getElementById('a').shadowRoot.querySelector('app-status-bar')?.textContent ?? '');
  check(/1[.,  ]?000[.,  ]?001|1[.,  ]?000[.,  ]?000/.test(count), 'status bar shows a million lines');
  await textarea('a').focus();
  await page.keyboard.press('ControlOrMeta+End');
  const t0 = Date.now();
  await page.keyboard.type('end');
  await page.waitForTimeout(100);
  check(Date.now() - t0 < 2000, `typing at the end of 1 M lines: ${Date.now() - t0} ms`);
  await page.click('[data-long="a"]');
  await page.waitForFunction(() => document.getElementById('log').textContent.includes('5 000 000 characters'), null, { timeout: 30000 });
  check(true, '5 M characters in one line loaded');
  if (shot) await page.screenshot({ path: shot, fullPage: true });
  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
  server.close();
  cdn.close();
}
