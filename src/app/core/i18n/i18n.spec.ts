import { afterEach, describe, expect, it } from 'vitest';
import {
  LANGUAGES,
  language,
  localeFor,
  phrasebook,
  plural,
  setLanguage,
  systemLanguage,
  translatable,
  useLanguage,
} from './i18n';
import { computed } from '@angular/core';

describe('i18n', () => {
  afterEach(() => setLanguage('en'));

  it('follows the language signal across all six languages, functions included', () => {
    const t = translatable(
      'test.a',
      { hi: 'Hello', n: (k: number) => `${k} files`, sub: { x: 'X' } },
      {
        de: { hi: 'Hallo', n: (k: number) => `${k} Dateien`, sub: { x: 'Ix' } },
        fr: { hi: 'Bonjour', n: (k: number) => `${k} fichiers`, sub: { x: 'X-fr' } },
        es: { hi: 'Hola', n: (k: number) => `${k} archivos`, sub: { x: 'X-es' } },
        pl: { hi: 'Cześć', n: (k: number) => `${k} plików`, sub: { x: 'X-pl' } },
        ru: { hi: 'Привет', n: (k: number) => `${k} файлов`, sub: { x: 'X-ru' } },
      },
    );
    const c = computed(() => t.hi);
    expect(c()).toBe('Hello');
    setLanguage('de');
    expect(language()).toBe('de');
    expect(c()).toBe('Hallo');
    expect(t.n(3)).toBe('3 Dateien');
    expect(t.sub.x).toBe('Ix');
    setLanguage('fr');
    expect(c()).toBe('Bonjour');
    expect(document.documentElement.lang).toBe('fr');
    setLanguage('es');
    expect(c()).toBe('Hola');
    setLanguage('pl');
    expect(c()).toBe('Cześć');
    setLanguage('ru');
    expect(c()).toBe('Привет');
    expect(document.documentElement.lang).toBe('ru');
  });

  it('useLanguage switches texts without touching <html lang> (embedded mode)', () => {
    document.documentElement.lang = 'en-US';
    for (const lang of LANGUAGES) {
      useLanguage(lang);
      expect(language()).toBe(lang);
      expect(document.documentElement.lang).toBe('en-US');
    }
  });

  it('falls back to English for a missing key', () => {
    const partial = { a: 'Ä' } as never;
    const t = translatable(
      'test.b',
      { a: 'A', b: 'B' },
      { de: partial, fr: partial, es: partial, pl: partial, ru: partial },
    );
    setLanguage('de');
    expect(t.a).toBe('Ä');
    expect(t.b).toBe('B');
  });

  it('phrase books translate by the English text across languages', () => {
    const tr = phrasebook('test.c', {
      de: { Red: 'Rot' },
      fr: { Red: 'Rouge' },
      es: { Red: 'Rojo' },
      pl: { Red: 'Czerwony' },
      ru: { Red: 'Красный' },
    });
    setLanguage('de');
    expect(tr('Red')).toBe('Rot');
    expect(tr('Blue')).toBe('Blue');
    setLanguage('fr');
    expect(tr('Red')).toBe('Rouge');
    setLanguage('ru');
    expect(tr('Red')).toBe('Красный');
  });

  it('system language and locale', () => {
    expect(systemLanguage(['de-AT', 'en'])).toBe('de');
    expect(systemLanguage(['en-GB'])).toBe('en');
    expect(systemLanguage(['fr-FR'])).toBe('fr');
    expect(systemLanguage(['es-MX'])).toBe('es');
    expect(systemLanguage(['pl-PL'])).toBe('pl');
    expect(systemLanguage(['ru-RU'])).toBe('ru');
    expect(systemLanguage(['ja-JP', 'fr-CA'])).toBe('fr');
    expect(systemLanguage(['ja-JP'])).toBe('en');
    expect(systemLanguage([])).toBe('en');
    expect(localeFor('de', ['de-AT'])).toBe('de-AT');
    expect(localeFor('en', ['de-DE'])).toBe('en-DE');
    expect(localeFor('de', ['en-US'])).toBe('de-US');
    expect(localeFor('de', [])).toBe('de');
  });

  it('plural rules', () => {
    expect(plural(1)).toBe('one');
    expect(plural(2)).toBe('other');
    setLanguage('pl');
    expect(plural(1)).toBe('one');
    expect(plural(2)).toBe('few');
    expect(plural(5)).toBe('many');
    setLanguage('ru');
    expect(plural(1)).toBe('one');
    expect(plural(3)).toBe('few');
    expect(plural(5)).toBe('many');
  });
});
