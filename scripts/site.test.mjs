// Checks of the website (prompt 011 + 6-language i18n): every picture exists and has its size,
// nothing is loaded from other servers, index.html only loads local i18n.js (zero unsafe DOM sinks),
// the demo has its engine, and all 3 pages switch cleanly across en/de/fr/es/pl/ru in JSDOM.
// `pnpm site:test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let JSDOM = null;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  // Plain-Node pre-flight in release.yml runs without node_modules; CI runs with pnpm install.
}
const jsdomSkip = !JSDOM && 'jsdom requires node_modules (run via pnpm site:test)';

const site = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const html = readFileSync(join(site, 'index.html'), 'utf8');
const demoHtml = readFileSync(join(site, 'demo', 'index.html'), 'utf8');
const embedHtml = readFileSync(join(site, 'embed', 'index.html'), 'utf8');
const i18nPath = join(site, 'i18n.js');
const i18nSource = readFileSync(i18nPath, 'utf8');

const LANGUAGES = ['en', 'de', 'fr', 'es', 'pl', 'ru'];
const NATIVE_LABELS = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  pl: 'Polski',
  ru: 'Русский',
};

function pngSize(file) {
  const b = readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

async function loadPageWithI18n(
  pageHtml,
  { url, storedLang = null, navLanguages = ['en-US'], navLanguage = 'en-US' },
) {
  const dom = new JSDOM(pageHtml, {
    url,
    runScripts: 'outside-only',
    beforeParse(window) {
      if (storedLang !== null) {
        window.localStorage.setItem('editlicious-site-lang', storedLang);
      }
      Object.defineProperty(window.navigator, 'languages', {
        value: navLanguages,
        configurable: true,
      });
      Object.defineProperty(window.navigator, 'language', {
        value: navLanguage,
        configurable: true,
      });
    },
  });
  const ready =
    dom.window.document.readyState === 'loading'
      ? new Promise((resolve) =>
          dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }),
        )
      : Promise.resolve();
  dom.window.eval(i18nSource);
  await ready;
  return dom;
}

test('every picture exists, lives in img/ and has its real size', () => {
  const imgs = [...html.matchAll(/<img\s[^>]*src="([^"]+)"[^>]*>/g)];
  assert.ok(imgs.length >= 5);
  for (const [tag, src] of imgs) {
    assert.ok(src.startsWith('img/') || src === 'favicon.svg', src);
    assert.ok(existsSync(join(site, src)), `missing ${src}`);
    if (src.endsWith('.png')) {
      const w = Number(/width="(\d+)"/.exec(tag)?.[1]);
      const h = Number(/height="(\d+)"/.exec(tag)?.[1]);
      assert.deepEqual(pngSize(join(site, src)), { width: w, height: h }, src);
      assert.match(tag, /alt="[^"]{20,}"/, `alt text for ${src}`);
    }
  }
});

test('only local i18n.js script on index.html, zero unsafe DOM sinks, no external requests', () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map((m) => m[0]);
  assert.deepEqual(scripts, ['<script src="i18n.js" defer></script>']);
  assert.doesNotMatch(html, /\b(src|href)="(https?:)?\/\/(?!github\.com|krocon\.de)/);
  assert.doesNotMatch(html, /<link[^>]+href="https?:/);

  assert.match(demoHtml, /<script src="\.\.\/i18n\.js" defer><\/script>/);
  assert.match(embedHtml, /<script src="\.\.\/i18n\.js" defer><\/script>/);
  assert.doesNotMatch(demoHtml, /<link[^>]+href="https?:/);
  assert.doesNotMatch(embedHtml, /<link[^>]+href="https?:/);

  assert.ok(existsSync(i18nPath), 'site/i18n.js must exist');
  for (const forbidden of [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\bdocument\.write(ln)?\b/,
    /\bsetHTMLUnsafe\b/,
    /\beval\s*\(/,
    /\bnew\s+Function\b/,
  ]) {
    assert.doesNotMatch(i18nSource, forbidden, `unsafe sink ${forbidden} found in site/i18n.js`);
  }
});

test('sections the navigation and buttons point at exist', () => {
  for (const [, id] of html.matchAll(/href="#([\w-]+)"/g)) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

test('the demo page and its engine', () => {
  assert.match(demoHtml, /<script type="module" src="demo.js">/);
  assert.match(readFileSync(join(site, 'demo', 'demo.js'), 'utf8'), /from '.\/pkg\/ed_wasm.js'/);
  for (const f of ['ed_wasm.js', 'ed_wasm_bg.wasm']) {
    assert.ok(existsSync(join(site, 'demo', 'pkg', f)), `site/demo/pkg/${f} – run pnpm site:demo`);
  }
});

test(
  'i18n catalogs have complete 6-language parity and zero missing keys across all 3 pages',
  { skip: jsdomSkip },
  async () => {
  const dom = await loadPageWithI18n(html, { url: 'https://krocon.de/products/editlicious/' });
  const { TRANSLATIONS } = dom.window.editliciousI18n;
  assert.deepEqual(Object.keys(TRANSLATIONS), LANGUAGES);

  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  for (const lang of LANGUAGES) {
    assert.deepEqual(
      Object.keys(TRANSLATIONS[lang]).sort(),
      enKeys,
      `key mismatch between en and ${lang}`,
    );
    for (const key of enKeys) {
      const val = TRANSLATIONS[lang][key];
      if (typeof val === 'string') {
        assert.ok(val.trim().length > 0, `empty string for ${lang}.${key}`);
      } else {
        assert.ok(Array.isArray(val) && val.length > 0, `invalid entry for ${lang}.${key}`);
      }
    }
  }

  for (const [name, sourceHtml] of [
    ['site/index.html', html],
    ['site/demo/index.html', demoHtml],
    ['site/embed/index.html', embedHtml],
  ]) {
    const pageDom = new JSDOM(sourceHtml, { url: 'https://krocon.de/products/editlicious/' });
    const doc = pageDom.window.document;
    for (const attr of ['data-i18n', 'data-i18n-aria', 'data-i18n-alt', 'data-i18n-placeholder']) {
      for (const el of doc.querySelectorAll(`[${attr}]`)) {
        const key = el.getAttribute(attr);
        assert.ok(key, `empty ${attr} attribute in ${name}`);
        for (const lang of LANGUAGES) {
          assert.ok(
            Object.prototype.hasOwnProperty.call(TRANSLATIONS[lang], key),
            `missing key "${key}" (${attr} in ${name}) for language "${lang}"`,
          );
          if (attr !== 'data-i18n') {
            assert.equal(
              typeof TRANSLATIONS[lang][key],
              'string',
              `${attr} key "${key}" for "${lang}" must be a plain string`,
            );
          }
        }
      }
    }
  }
});

test(
  'all 3 pages expose accessible 6-language switcher and translate cleanly across en/de/fr/es/pl/ru',
  { skip: jsdomSkip },
  async () => {
  const seenHomeTitles = new Set();
  const seenHomeH1 = new Set();
  const seenDemoPlaceholders = new Set();
  const seenEmbedIntros = new Set();

  for (const lang of LANGUAGES) {
    // 1. Main product page (site/index.html)
    const homeDom = await loadPageWithI18n(html, {
      url: `https://krocon.de/products/editlicious/?lang=${lang}`,
    });
    const homeDoc = homeDom.window.document;
    assert.equal(homeDoc.documentElement.lang, lang);
    assert.ok(homeDoc.title.length > 10);
    seenHomeTitles.add(homeDoc.title);
    const homeDesc = homeDoc.querySelector('meta[name="description"]').getAttribute('content');
    const homeOgDesc = homeDoc.querySelector('meta[property="og:description"]').getAttribute('content');
    assert.ok(homeDesc.length > 30);
    assert.ok(homeOgDesc.length > 30);
    const h1 = homeDoc.querySelector('h1').textContent;
    assert.ok(h1.length > 10);
    seenHomeH1.add(h1);

    // Language feature paragraph mentions all 6 languages
    const langPara = homeDoc.querySelector('[data-i18n="calm.lang.p2"]').textContent;
    for (const label of Object.values(NATIVE_LABELS)) {
      assert.ok(langPara.includes(label), `calm.lang.p2 in ${lang} should mention ${label}`);
    }

    // All 5 screenshot alt texts updated and >= 20 chars
    const pngImgs = [...homeDoc.querySelectorAll('img[data-i18n-alt]')];
    assert.equal(pngImgs.length, 5);
    for (const img of pngImgs) {
      const alt = img.getAttribute('alt') || '';
      assert.ok(alt.length >= 20, `localized alt too short in ${lang}: ${alt}`);
    }

    // Inline elements preserved via safe DOM nodes (including all links with valid hrefs)
    assert.ok(homeDoc.querySelector('[data-i18n="calm.cmd.p"] kbd'));
    assert.ok(homeDoc.querySelector('[data-i18n="calm.cmd.p"] code'));
    assert.ok(homeDoc.querySelector('[data-i18n="hero.note"] a[href^="https://github.com/"]'));
    assert.ok(homeDoc.querySelector('[data-i18n="numbers.fine"] a[href^="https://github.com/"]'));
    assert.ok(homeDoc.querySelector('[data-i18n="download.lead"] a[href^="https://github.com/"]'));
    assert.ok(homeDoc.querySelector('[data-i18n="faq.a6"] a[href^="https://github.com/"]'));
    assert.ok(homeDoc.querySelector('[data-i18n="faq.a3"] em'));
    for (const anchor of homeDoc.querySelectorAll('[data-i18n] a')) {
      assert.ok(anchor.getAttribute('href'), `missing href on localized anchor in ${lang}`);
    }

    // Language switcher structure
    const homeSelect = homeDoc.getElementById('site-lang-select');
    const homeLabel = homeDoc.querySelector('label[for="site-lang-select"]');
    assert.ok(homeSelect && homeLabel);
    assert.equal(homeSelect.value, lang);
    assert.ok(homeLabel.textContent.trim().length > 0);
    assert.deepEqual(
      [...homeSelect.options].map((o) => [o.value, o.getAttribute('lang'), o.textContent]),
      LANGUAGES.map((code) => [code, code, NATIVE_LABELS[code]]),
    );

    // 2. Live demo page (site/demo/index.html)
    const demoDom = await loadPageWithI18n(demoHtml, {
      url: `https://krocon.de/products/editlicious/demo/?lang=${lang}`,
    });
    const demoDoc = demoDom.window.document;
    assert.equal(demoDoc.documentElement.lang, lang);
    assert.ok(demoDoc.title.length > 10);
    assert.ok(demoDoc.querySelector('meta[name="description"]').getAttribute('content').length > 30);
    assert.ok(demoDoc.querySelector('h1').textContent.length > 10);
    const findInput = demoDoc.getElementById('find');
    const placeholder = findInput.getAttribute('placeholder');
    assert.ok(placeholder && placeholder.length > 5);
    seenDemoPlaceholders.add(placeholder);
    assert.ok(findInput.getAttribute('aria-label').length > 2);
    assert.equal(demoDoc.getElementById('site-lang-select').value, lang);
    assert.ok(demoDoc.querySelector('[data-i18n="demo.footer"] a[href="../#download"]'));

    // 3. Embed page (site/embed/index.html)
    const embedDom = await loadPageWithI18n(embedHtml, {
      url: `https://krocon.de/products/editlicious/embed/?lang=${lang}`,
    });
    const embedDoc = embedDom.window.document;
    assert.equal(embedDoc.documentElement.lang, lang);
    assert.ok(embedDoc.title.length > 10);
    assert.ok(embedDoc.querySelector('meta[name="description"]').getAttribute('content').length > 30);
    assert.ok(embedDoc.querySelector('h1').textContent.includes('<editlicious-editor>'));
    const intro = embedDoc.querySelector('[data-i18n="embed.intro"]').textContent;
    assert.ok(intro.length > 20);
    seenEmbedIntros.add(intro);
    assert.equal(embedDoc.getElementById('site-lang-select').value, lang);

    // Every <editlicious-editor> receives matching ui-language
    const editors = [...embedDoc.querySelectorAll('editlicious-editor')];
    assert.equal(editors.length, 3);
    for (const editor of editors) {
      assert.equal(editor.getAttribute('ui-language'), lang);
    }
  }

  assert.equal(seenHomeTitles.size, 6, 'home title should be distinct in all 6 languages');
  assert.equal(seenHomeH1.size, 6, 'home h1 should be distinct in all 6 languages');
  assert.equal(seenDemoPlaceholders.size, 6, 'demo find placeholder should be distinct in all 6 languages');
  assert.equal(seenEmbedIntros.size, 6, 'embed intro should be distinct in all 6 languages');
});

test(
  'language resolution precedence: ?lang= > localStorage > navigator.languages > fallback en',
  { skip: jsdomSkip },
  async () => {
  // 1. ?lang= beats localStorage and navigator
  const qDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/?lang=pl',
    storedLang: 'de',
    navLanguages: ['fr-FR'],
    navLanguage: 'fr-FR',
  });
  assert.equal(qDom.window.document.documentElement.lang, 'pl');

  // 2. Invalid ?lang= falls through to localStorage
  const sDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/?lang=xx',
    storedLang: 'de',
    navLanguages: ['fr-FR'],
    navLanguage: 'fr-FR',
  });
  assert.equal(sDom.window.document.documentElement.lang, 'de');

  // 3. navigator.languages prefix match when query and storage are absent
  const nDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/',
    navLanguages: ['ja-JP', 'es-MX', 'en-US'],
    navLanguage: 'ja-JP',
  });
  assert.equal(nDom.window.document.documentElement.lang, 'es');

  // 4. navigator.language fallback when navigator.languages is empty
  const nlDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/',
    navLanguages: [],
    navLanguage: 'ru-RU',
  });
  assert.equal(nlDom.window.document.documentElement.lang, 'ru');

  // 5. Fallback to en for unsupported languages
  const fDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/',
    navLanguages: ['ja-JP', 'ko-KR'],
    navLanguage: 'ja-JP',
  });
  assert.equal(fDom.window.document.documentElement.lang, 'en');
});

test(
  'live <select> switching persists to localStorage, updates ?lang= preserving #hash, and syncs embed editors',
  { skip: jsdomSkip },
  async () => {
  const homeDom = await loadPageWithI18n(html, {
    url: 'https://krocon.de/products/editlicious/#download',
    navLanguages: ['en-US'],
  });
  const homeWin = homeDom.window;
  const homeDoc = homeWin.document;
  assert.equal(homeDoc.documentElement.lang, 'en');

  const select = homeDoc.getElementById('site-lang-select');
  select.value = 'fr';
  select.dispatchEvent(new homeWin.Event('change', { bubbles: true }));

  assert.equal(homeDoc.documentElement.lang, 'fr');
  assert.equal(homeWin.localStorage.getItem('editlicious-site-lang'), 'fr');
  assert.equal(homeWin.location.search, '?lang=fr');
  assert.equal(homeWin.location.hash, '#download');
  assert.equal(
    homeDoc.querySelector('h1').textContent,
    homeWin.editliciousI18n.TRANSLATIONS.fr['hero.h1'],
  );

  const embedDom = await loadPageWithI18n(embedHtml, {
    url: 'https://krocon.de/products/editlicious/embed/#log',
    navLanguages: ['en-US'],
  });
  const embedWin = embedDom.window;
  const embedDoc = embedWin.document;
  for (const editor of embedDoc.querySelectorAll('editlicious-editor')) {
    assert.equal(editor.getAttribute('ui-language'), 'en');
  }

  const embedSelect = embedDoc.getElementById('site-lang-select');
  embedSelect.value = 'ru';
  embedSelect.dispatchEvent(new embedWin.Event('change', { bubbles: true }));

  assert.equal(embedDoc.documentElement.lang, 'ru');
  assert.equal(embedWin.localStorage.getItem('editlicious-site-lang'), 'ru');
  assert.equal(embedWin.location.search, '?lang=ru');
  assert.equal(embedWin.location.hash, '#log');
  for (const editor of embedDoc.querySelectorAll('editlicious-editor')) {
    assert.equal(editor.getAttribute('ui-language'), 'ru');
  }
});
