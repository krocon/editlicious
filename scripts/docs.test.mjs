// What the documentation may not say, because it goes stale unnoticed (prompt 034).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const readmes = readdirSync(root).filter((f) => /^README(-[a-z]{2})?\.md$/.test(f));

test('there is a README in each of the six languages', () => {
  assert.deepEqual(readmes.sort(), ['README-de.md', 'README-es.md', 'README-fr.md', 'README-pl.md', 'README-ru.md', 'README.md']);
});

test('no README names a release number – they point to the release page', () => {
  for (const f of readmes) {
    const text = readFileSync(root + f, 'utf8');
    // a bold version ("**1.2.0**") is how the stale "Current release" was written
    assert.doesNotMatch(text, /\*\*\d+\.\d+\.\d+\*\*/, `${f} names a version in bold`);
    assert.match(text, /github\.com\/krocon\/editlicious\/releases\/latest/, `${f} links the latest release`);
  }
});

test('the website is not called free of JavaScript (it loads i18n.js)', () => {
  assert.match(readFileSync(`${root}site/index.html`, 'utf8'), /<script src="i18n\.js"/);
  for (const f of readmes) {
    const text = readFileSync(root + f, 'utf8');
    assert.doesNotMatch(text, /, no JavaScript\)|kein JavaScript\)|sin JavaScript\)|sans JavaScript\)|bez JavaScriptu\)|без JavaScript\)/, f);
  }
});
