import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../actions/action-catalog';
import { ACTION_LABELS_DE } from '../actions/action-catalog.de';
import { ACTION_LABELS_ES } from '../actions/action-catalog.es';
import { ACTION_LABELS_FR } from '../actions/action-catalog.fr';
import { ACTION_LABELS_PL } from '../actions/action-catalog.pl';
import { ACTION_LABELS_RU } from '../actions/action-catalog.ru';
import { CATALOGS, TRANSLATED_LANGUAGES, TranslatedLanguage } from './i18n';
// every catalog registers itself on import
import '../errors/fs-error';
import '../../features/about/about-texts';
import '../../features/documents/documents-texts';
import '../../features/editor/editor-texts';
import '../../features/find/find-texts';
import '../../features/menus/menus-texts';
import '../../features/recording/recording-texts';
import '../../features/settings/settings-texts';

const ACTION_LABELS_BY_LANG: Readonly<Record<TranslatedLanguage, Record<string, string>>> = {
  de: ACTION_LABELS_DE,
  fr: ACTION_LABELS_FR,
  es: ACTION_LABELS_ES,
  pl: ACTION_LABELS_PL,
  ru: ACTION_LABELS_RU,
};

/** Shape of a catalog: keys and value kinds (functions by arity). */
function shape(v: unknown): unknown {
  if (typeof v === 'function') return `fn/${v.length}`;
  if (typeof v === 'string') return 'string';
  if (Array.isArray(v)) return v.map(shape);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, shape((v as Record<string, unknown>)[k])]),
    );
  }
  return typeof v;
}

describe('catalogs (design 009)', () => {
  it('registers every catalog', () => {
    for (const name of [
      'fsErrors',
      'about',
      'documents',
      'editor',
      'find',
      'menus',
      'recording',
      'settings',
    ]) {
      expect(
        [...CATALOGS.keys()].some((k) => k.startsWith(name)),
        name,
      ).toBe(true);
    }
  });

  it('all five translated languages have exactly the keys and function arities of English', () => {
    for (const lang of TRANSLATED_LANGUAGES) {
      for (const [name, c] of CATALOGS) {
        if (name.startsWith('test.')) continue;
        expect(shape(c.tr[lang]), `${lang}.${name}`).toEqual(shape(c.en));
      }
    }
  });

  it('all translated texts and sample function outputs are non-empty', () => {
    const sampleArgs = [2, 'x', 'UTF-8', '3'];
    for (const lang of TRANSLATED_LANGUAGES) {
      for (const [name, c] of CATALOGS) {
        if (name.startsWith('test.')) continue;
        const walk = (v: unknown, path: string): void => {
          if (typeof v === 'string') {
            expect(v.trim(), `${lang}.${name}.${path}`).not.toBe('');
          } else if (typeof v === 'function') {
            const fn = v as (...args: unknown[]) => unknown;
            const out = fn(...sampleArgs.slice(0, fn.length));
            if (typeof out === 'string') {
              expect(out.trim(), `${lang}.${name}.${path}()`).not.toBe('');
            }
          } else if (v && typeof v === 'object') {
            for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
          }
        };
        walk(c.tr[lang], '');
      }
    }
  });

  it('every action has a non-empty label in all five translated languages', () => {
    for (const lang of TRANSLATED_LANGUAGES) {
      const map = ACTION_LABELS_BY_LANG[lang];
      const missing = ACTIONS.map((a) => a.id).filter((id) => !map[id]?.trim());
      expect(missing, lang).toEqual([]);
    }
  });

  it('no translated label for an action that does not exist', () => {
    const ids = new Set(ACTIONS.map((a) => a.id));
    for (const lang of TRANSLATED_LANGUAGES) {
      const map = ACTION_LABELS_BY_LANG[lang];
      expect(
        Object.keys(map).filter((id) => !ids.has(id)),
        lang,
      ).toEqual([]);
    }
  });
});
