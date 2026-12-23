import { fieldEdit, inputCommand } from './field-input';

const M = { line: 4, start: 0 };
/**
 * `|` marks the caret (or both ends of the selection) of the field before the input, and the
 * caret after it (without one: at the end, where a browser leaves it after typing there).
 */
function input(before: string, after: string, mirror: typeof M | null = M) {
  const s = before.indexOf('|');
  const rest = before.slice(s + 1);
  const e = rest.includes('|') ? s + rest.indexOf('|') : s;
  const was = before.replaceAll('|', '');
  const now = after.replaceAll('|', '');
  const c = after.includes('|') ? after.indexOf('|') : now.length;
  const edit = fieldEdit(was, now, [s, e], [c, c]);
  return edit ? inputCommand(edit, was, [s, e], mirror) : null;
}

describe('the input field as a mirror of the caret’s line (design 040)', () => {
  it('typing at the caret is "type" – also between equal characters', () => {
    expect(input('hello|', 'hellox')).toEqual({ type: 'type', text: 'x' });
    expect(input('aa|a', 'aaa|a')).toEqual({ type: 'type', text: 'a' });
    expect(input('|', 'é😀')).toEqual({ type: 'type', text: 'é😀' });
    expect(input('a😀|b', 'a😀😀|b')).toEqual({ type: 'type', text: '😀' });
    // into an empty field (several cursors: nothing is mirrored)
    expect(input('|', 'x', null)).toEqual({ type: 'type', text: 'x' });
    expect(input('same|', 'same')).toBeNull();
  });

  it('typing over the selection replaces what the engine has selected', () => {
    expect(input('a|bcd|e', 'aX|e')).toEqual({ type: 'type', text: 'X' });
    expect(input('a|bcd|e', 'a|e')).toEqual({ type: 'delete' });
    // the same text again: nothing to do
    expect(input('a|b|c', 'abc')).toBeNull();
  });

  it('a character taken away beside the caret is backspace or delete', () => {
    expect(input('ab|c', 'a|c')).toEqual({ type: 'backspace' });
    expect(input('a|bc', 'a|c')).toEqual({ type: 'delete' });
    expect(input('a😀|c', 'a|c')).toEqual({ type: 'backspace' });
    // between equal characters the caret says which one went
    expect(input('aa|a', 'a|a')).toEqual({ type: 'backspace' });
    expect(input('aa|a', 'aa|')).toEqual({ type: 'delete' });
  });

  it('anything else is a replacement at the place the field stands for', () => {
    // dictation corrects a word before the caret
    expect(input('I here you|', 'I hear you')).toEqual({
      type: 'replaceRange',
      from: { line: 4, ch: 4 },
      to: { line: 4, ch: 6 },
      text: 'ar',
      caret: true,
    });
    // the accent menu of a held key replaces the letter before the caret
    expect(input('cafe|', 'café')).toEqual({
      type: 'replaceRange',
      from: { line: 4, ch: 3 },
      to: { line: 4, ch: 4 },
      text: 'é',
      caret: true,
    });
    // positions count characters, not UTF-16 units, and start where the window starts
    expect(input('😀 wrld|', '😀 world', { line: 0, start: 500 })).toEqual({
      type: 'replaceRange',
      from: { line: 0, ch: 503 },
      to: { line: 0, ch: 503 },
      text: 'o',
      caret: true,
    });
    // a pair is never cut in two
    expect(input('😀|', '😃')).toEqual({
      type: 'replaceRange',
      from: { line: 4, ch: 0 },
      to: { line: 4, ch: 1 },
      text: '😃',
      caret: true,
    });
  });
});
