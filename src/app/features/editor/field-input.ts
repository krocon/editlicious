import { Command } from '../../core/editor/editor.models';

/**
 * What the input field of the editor holds for a screen reader (design 040): the line of the
 * caret – and what the user or an input method did to it. The field is no editor of its own:
 * every change in it is turned into a command for the engine, the next frame writes the field
 * again.
 */
export interface FieldEdit {
  /** Where the change begins, in UTF-16 units of the old value. */
  at: number;
  removed: string;
  inserted: string;
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * The one change that turns `was` into `now`; `null` when they are the same. `sel` is the
 * selection the field had before, `after` the one it has now: the change lies between them –
 * typing an "a" into "aa|a" is an "a" at the caret and not at the end, and taking an "a" away
 * there is a backspace when the caret went left and a delete when it stayed.
 */
export function fieldEdit(
  was: string,
  now: string,
  sel: [number, number],
  after: [number, number] = [now.length, now.length],
): FieldEdit | null {
  if (was === now) return null;
  // the smallest change – and the one that lies at the caret, which wins when it is as small
  // (it differs only between equal characters)
  const least = between(was, now, Infinity, Infinity);
  const here = between(
    was,
    now,
    Math.min(sel[0], after[0]),
    Math.min(Math.max(0, was.length - sel[1]), Math.max(0, now.length - after[1])),
  );
  return here.removed.length <= least.removed.length ? here : least;
}

/** The change after a common start of at most `maxStart` and before a common end of at most `maxEnd` units. */
function between(was: string, now: string, maxStart: number, maxEnd: number): FieldEdit {
  let p = 0;
  const maxP = Math.min(maxStart, was.length, now.length);
  while (p < maxP && was.charCodeAt(p) === now.charCodeAt(p)) p++;
  const maxS = Math.min(maxEnd, was.length - p, now.length - p);
  let x = 0;
  while (x < maxS && was.charCodeAt(was.length - 1 - x) === now.charCodeAt(now.length - 1 - x)) x++;
  // never inside a surrogate pair
  if (p > 0 && isHigh(was.charCodeAt(p - 1)) && isLow(was.charCodeAt(p))) p--;
  if (
    x > 0 &&
    isLow(was.charCodeAt(was.length - x)) &&
    isHigh(was.charCodeAt(was.length - x - 1))
  ) {
    x--;
  }
  return { at: p, removed: was.slice(p, was.length - x), inserted: now.slice(p, now.length - x) };
}

const codePoints = (s: string) => Array.from(s).length;

/**
 * The engine command for a change of the field. Typing at the caret (or over the selection) is
 * `type` – the engine knows where its caret is; one character taken away beside the caret is
 * `backspace` or `delete`; anything else (a word replaced by dictation, an accent chosen from
 * the menu of a held key) is a `replaceRange` at the place the field's text stands for.
 * `mirror`: line and first character of what the field held (`null`: it was empty).
 */
export function inputCommand(
  edit: FieldEdit,
  was: string,
  sel: [number, number],
  mirror: { line: number; start: number } | null,
): Command | null {
  const [s, e] = sel;
  const end = edit.at + edit.removed.length;
  if (edit.at === s && end === e) {
    if (edit.inserted) return { type: 'type', text: edit.inserted };
    return edit.removed ? { type: 'delete' } : null;
  }
  if (s === e && !edit.inserted && codePoints(edit.removed) === 1) {
    if (end === s) return { type: 'backspace' };
    if (edit.at === s) return { type: 'delete' };
  }
  if (!mirror) return edit.inserted ? { type: 'type', text: edit.inserted } : null;
  const ch = mirror.start + codePoints(was.slice(0, edit.at));
  return {
    type: 'replaceRange',
    from: { line: mirror.line, ch },
    to: { line: mirror.line, ch: ch + codePoints(edit.removed) },
    text: edit.inserted,
    caret: true,
  };
}
