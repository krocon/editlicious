import { WorkspaceApi } from '../../core/workspace/workspace-api';
import { FakeWorkspaceApi } from '../../../testing/fake-workspace-api';
import { RecordingApi } from '../../core/recording/recording-api';
import { FakeRecordingApi } from '../../../testing/fake-recording-api';
import { SettingsApi } from '../../core/settings/settings-api';
import { FakeSettingsApi } from '../../../testing/fake-settings-api';
import { TestBed } from '@angular/core/testing';
import { EditorApi } from '../../core/editor/editor-api';
import { FakeEditorApi, textFrame } from '../../../testing/fake-editor-api';
import { EditorView } from './editor-view';
import { PickService } from '../../shared/pick/pick.service';
import { ActionService } from '../../core/actions/action.service';
import { Command, DecoInfo } from '../../core/editor/editor.models';
import { SettingsStore } from '../settings/settings.store';
import { KeyboardDispatcher } from '../../core/actions/keyboard-dispatcher';
import { OS } from '../../core/actions/platform';
import { EDITOR_CLIPBOARD } from './editor-host';

const cleanups: (() => void)[] = [];
/** Lets the serial command chain of the view run. */
const flush = () => new Promise((r) => setTimeout(r, 0));

async function setup(api = new FakeEditorApi()) {
  TestBed.configureTestingModule({
    imports: [EditorView],
    providers: [
      { provide: SettingsApi, useClass: FakeSettingsApi },
      { provide: EditorApi, useValue: api },
      { provide: RecordingApi, useClass: FakeRecordingApi },
      { provide: WorkspaceApi, useClass: FakeWorkspaceApi },
      { provide: OS, useValue: 'other' },
    ],
  });
  // jsdom has no layout: give the host a size
  const rect = { top: 0, left: 0, right: 800, bottom: 440, width: 800, height: 440 } as DOMRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
  const dispatcher = TestBed.inject(KeyboardDispatcher);
  dispatcher.setContextProvider(() => ['editor', 'global']);
  const listener = (e: KeyboardEvent) => dispatcher.handle(e);
  document.addEventListener('keydown', listener);
  cleanups.push(() => document.removeEventListener('keydown', listener));
  const fixture = TestBed.createComponent(EditorView);
  document.body.appendChild(fixture.nativeElement);
  cleanups.push(() => fixture.nativeElement.remove());
  fixture.componentRef.setInput('docId', 7);
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r));
  await fixture.whenStable();
  return { fixture, api, el: fixture.nativeElement as HTMLElement };
}

describe('EditorView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('sends its size and renders the frame', async () => {
    const { api, el } = await setup();
    const resize = api.sent('resize');
    expect(resize.length).toBeGreaterThan(0);
    expect(api.commands.every((c) => c.id === 7)).toBe(true);
    const rows = el.querySelectorAll('.row');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('hello');
    expect(el.querySelectorAll('.ln')[1].textContent?.trim()).toBe('2');
  });

  it('follows the settings: indentation, relative line numbers, guides', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['a', '    b', '        c'], {
      tabWidth: 4,
      caretLine: 1,
    });
    api.nextFrame.lines[1].indent = 4;
    api.nextFrame.lines[2].indent = 8;
    const { el, fixture } = await setup(api);
    expect(api.sent('configure').at(-1)).toEqual({
      type: 'configure',
      tabWidth: 4,
      insertSpaces: true,
      detect: true,
      wrap: false,
      colors: true,
      expandWeights: {},
      math: { hints: true, suggest: true, decimals: null, comma: false },
      words: { auto: false, keywords: true },
    });
    // one guide per indent step, none at the left edge
    expect(el.querySelectorAll('.row')[2].querySelectorAll('.guide').length).toBe(1);
    const settings = TestBed.inject(SettingsStore);
    settings.update({ lineNumbers: 'relative', indentWith: 'tabs', tabWidth: 8 });
    await fixture.whenStable();
    await flush();
    await fixture.whenStable();
    const ln = [...el.querySelectorAll('.ln')].map((e) => e.textContent?.trim());
    expect(ln).toEqual(['1', '2', '1']);
    expect(api.sent('configure').at(-1)).toEqual({
      type: 'configure',
      tabWidth: 8,
      insertSpaces: false,
      detect: false,
      wrap: false,
      colors: true,
      expandWeights: {},
      math: { hints: true, suggest: true, decimals: null, comma: false },
      words: { auto: false, keywords: true },
    });
    settings.update({ lineNumbers: 'off', indentGuides: false });
    await fixture.whenStable();
    expect(el.querySelector('.ln')?.textContent?.trim()).toBe('');
    expect(el.querySelectorAll('.guide').length).toBe(0);
  });

  it('draws wrapped lines row by row (design 010 E4)', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['aaaa bbbb cccc', 'x'], { wrap: true });
    const l0 = api.nextFrame.lines[0];
    l0.wraps = [5, 10];
    l0.runs = [
      { cell: 0, width: 5, kind: 'text', text: 'aaaa ', style: 0 },
      { cell: 5, width: 5, kind: 'text', text: 'bbbb ', style: 0 },
      { cell: 10, width: 4, kind: 'text', text: 'cccc', style: 0 },
    ];
    l0.sel = [[3, 12]];
    api.nextFrame.lines[1].row = 3;
    api.nextFrame.carets = [{ line: 0, cell: 12 }];
    api.nextFrame.caretXy = [{ row: 2, x: 2 }];
    const { el, fixture } = await setup(api);
    await fixture.whenStable();
    const lh = parseFloat(el.style.getPropertyValue('--lh'));
    const runs = [
      ...el.querySelectorAll<HTMLElement>('.row')[0].querySelectorAll<HTMLElement>('.run'),
    ];
    expect(runs.map((r) => parseFloat(r.style.top))).toEqual([0, lh, 2 * lh]);
    expect(runs.map((r) => parseFloat(r.style.left))).toEqual([0, 0, 0]);
    // the selection splits into one box per row
    expect(el.querySelectorAll('.row')[0].querySelectorAll('.sel').length).toBe(3);
    // the second line starts below the three rows
    expect(el.querySelectorAll<HTMLElement>('.row')[1].style.transform).toBe(
      `translateY(${3 * lh}px)`,
    );
    const caret = el.querySelector<HTMLElement>('.caret')!;
    expect(caret.style.transform).toContain(`${2 * lh}px`);
    // wrapping follows the setting
    TestBed.inject(SettingsStore).update({ wordWrap: true });
    await fixture.whenStable();
    await flush();
    expect(api.sent('configure').at(-1)).toMatchObject({ wrap: true });
  });

  it('asks for the overview when search or markers are active (design 010 E3)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(
      Array.from({ length: 30 }, (_, i) => `line ${i}`),
      { deco: 7 },
    );
    api.nextFrame.info.lineCount = 10_000;
    api.overviewAnswer = [1, 0, 2, 3];
    const setupP = setup(api);
    await vi.advanceTimersByTimeAsync(10);
    const { el, fixture } = await setupP;
    await vi.advanceTimersByTimeAsync(400);
    await fixture.whenStable();
    vi.useRealTimers();
    expect(api.overviews.length).toBe(1);
    const ticks = el.querySelectorAll('.vbar .tick');
    expect(ticks.length).toBe(3);
    expect(el.querySelectorAll('.vbar .tick.marker').length).toBe(2);
  });

  it('converts line endings and copies as HTML through the engine', async () => {
    const { api, fixture } = await setup();
    const picker = TestBed.inject(PickService);
    vi.spyOn(picker, 'pick').mockResolvedValue('crlf');
    const actions = TestBed.inject(ActionService);
    actions.run('file.lineEnding');
    await flush();
    await fixture.whenStable();
    await flush();
    expect(api.sent('setLineEnding')).toEqual([{ type: 'setLineEnding', lineEnding: 'crlf' }]);
    actions.run('edit.copyHtmlNumbers');
    await flush();
    const html = api.sent('copyHtml')[0] as Extract<Command, { type: 'copyHtml' }>;
    expect(html.lineNumbers).toBe(true);
    expect(html.styles.length).toBe(26);
    expect(html.base).toContain('padding');
  });

  it('turns keys into engine commands', async () => {
    const { api, el, fixture } = await setup();
    const input = el.querySelector('textarea')!;
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }),
    );
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    await fixture.whenStable();
    expect(api.sent('move')).toEqual([{ type: 'move', to: 'down', select: true }]);
    expect(api.sent('newline').length).toBe(1);
  });

  it('sends typed text and clears the textarea', async () => {
    const { api, el, fixture } = await setup();
    const input = el.querySelector('textarea')!;
    input.value = 'ä';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(api.sent('type')).toEqual([{ type: 'type', text: 'ä' }]);
    expect(input.value).toBe('');
  });

  it('keeps IME compositions local until they end', async () => {
    const { api, el, fixture } = await setup();
    const input = el.querySelector('textarea')!;
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.value = 'に';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '日本' }));
    await fixture.whenStable();
    expect(api.sent('type')).toEqual([{ type: 'type', text: '日本' }]);
  });

  describe('the input field holds the line of the caret for screen readers (design 040)', () => {
    const mirror = (text: string, anchor: number, head = anchor, line = 3, start = 0) => ({
      line,
      start,
      text,
      anchor,
      head,
    });
    /** Any command brings the next frame of the fake. */
    async function frame(
      ctx: Awaited<ReturnType<typeof setup>>,
      over: Parameters<typeof textFrame>[1],
    ) {
      ctx.api.nextFrame = textFrame(['x'], over);
      ctx.el
        .querySelector('textarea')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await flush();
      await ctx.fixture.whenStable();
    }

    it('shows the line and the selection after the caret moved', async () => {
      const ctx = await setup();
      const input = ctx.el.querySelector('textarea')!;
      input.focus();
      await frame(ctx, { mirror: mirror('let é = 😀;', 4) });
      expect(input.value).toBe('let é = 😀;');
      expect([input.selectionStart, input.selectionEnd]).toEqual([4, 4]);
      // a selection from right to left, counted as the field counts
      await frame(ctx, { mirror: mirror('let é = 😀;', 11, 4) });
      expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
        4,
        11,
        'backward',
      ]);
      // an empty line; a line out of view is no different (the frame carries it)
      await frame(ctx, { mirror: mirror('', 0, 0, 900) });
      expect(input.value).toBe('');
      // a window of a long line
      const win = 'x'.repeat(1000);
      await frame(ctx, { mirror: mirror(win, 500, 500, 0, 19500) });
      expect(input.value).toHaveLength(1000);
      expect(input.selectionStart).toBe(500);
    });

    it('takes what is typed from what changed in the field, and the frame writes it again', async () => {
      const ctx = await setup();
      const { api, fixture } = ctx;
      const input = ctx.el.querySelector('textarea')!;
      input.focus();
      await frame(ctx, { mirror: mirror('hello', 5) });
      // the browser has put the character into the field
      api.nextFrame = textFrame(['x'], { mirror: mirror('hello!', 6) });
      input.value = 'hello!';
      input.setSelectionRange(6, 6);
      input.dispatchEvent(new Event('input'));
      await flush();
      await fixture.whenStable();
      expect(api.sent('type')).toEqual([{ type: 'type', text: '!' }]);
      expect(input.value).toBe('hello!');
      expect(input.selectionStart).toBe(6);
      // a word corrected by dictation: a replacement at its place
      input.dispatchEvent(new Event('beforeinput'));
      input.value = 'hallo!';
      input.setSelectionRange(5, 5);
      input.dispatchEvent(new Event('input'));
      await flush();
      expect(api.sent('replaceRange')).toEqual([
        {
          type: 'replaceRange',
          from: { line: 3, ch: 1 },
          to: { line: 3, ch: 2 },
          text: 'a',
          caret: true,
        },
      ]);
      // what the engine made of it is what the field shows
      expect(input.value).toBe('hello!');
    });

    it('does not write an older frame over what was typed since', async () => {
      const ctx = await setup();
      const { api } = ctx;
      const input = ctx.el.querySelector('textarea')!;
      input.focus();
      await frame(ctx, { mirror: mirror('a', 1) });
      // two keys faster than the frames come back: the engine answers each with its own frame
      const answers = [mirror('ab', 2), mirror('abc', 3)];
      const seen: string[] = [];
      const command = api.command.bind(api);
      vi.spyOn(api, 'command').mockImplementation((id, cmd) => {
        // what the field holds when the engine is asked: never an older frame
        seen.push(input.value);
        api.nextFrame = textFrame(['x'], { mirror: answers.shift() ?? mirror('abc', 3) });
        return command(id, cmd);
      });
      input.value = 'ab';
      input.setSelectionRange(2, 2);
      input.dispatchEvent(new Event('input'));
      input.value = 'abc';
      input.setSelectionRange(3, 3);
      input.dispatchEvent(new Event('input'));
      await flush();
      await flush();
      expect(api.sent('type')).toEqual([
        { type: 'type', text: 'b' },
        { type: 'type', text: 'c' },
      ]);
      // the frame of the first key ("ab") was shown while the second was on its way
      expect(seen).toEqual(['abc', 'abc']);
      expect(input.value).toBe('abc');
      expect(input.selectionStart).toBe(3);
    });

    it('starts a composition in an empty field and mirrors again when it ends', async () => {
      const ctx = await setup();
      const { api, fixture } = ctx;
      const input = ctx.el.querySelector('textarea')!;
      input.focus();
      await frame(ctx, { mirror: mirror('日本', 2) });
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      expect(input.value).toBe('');
      input.value = 'に';
      input.dispatchEvent(new Event('input'));
      // a frame while composing (the highlighter catching up) leaves the field alone
      await ctx.fixture.componentInstance.run({ type: 'frame' });
      expect(input.value).toBe('に');
      api.nextFrame = textFrame(['x'], { mirror: mirror('日本語', 3) });
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '語' }));
      await flush();
      await fixture.whenStable();
      expect(api.sent('type')).toEqual([{ type: 'type', text: '語' }]);
      expect(input.value).toBe('日本語');
    });

    it('says read-only, takes the name of the host, announces cursors and the position', async () => {
      const ctx = await setup();
      const { fixture, el } = ctx;
      const input = el.querySelector('textarea')!;
      const said = () => el.querySelector('[aria-live]')!.textContent;
      expect(input.getAttribute('aria-multiline')).toBe('true');
      expect(input.getAttribute('aria-readonly')).toBeNull();
      expect(input.getAttribute('aria-label')).toBe('Text editor');
      fixture.componentRef.setInput('label', 'SQL of the report');
      await frame(ctx, { readOnly: true, mirror: mirror('select 1', 0) });
      expect(input.getAttribute('aria-readonly')).toBe('true');
      expect(input.getAttribute('aria-label')).toBe('SQL of the report');
      // several cursors: nothing to mirror, their number is said once
      const carets = [
        { line: 0, cell: 0 },
        { line: 1, cell: 0 },
        { line: 2, cell: 0 },
      ];
      await frame(ctx, { mirror: null, carets });
      expect(input.value).toBe('');
      expect(said()).toBe('3 cursors');
      await frame(ctx, { mirror: mirror('one', 1) });
      expect(said()).toBe('One cursor');
      // "announce position": line, column, selection
      await frame(ctx, {
        mirror: mirror('one', 0, 3),
        caretLine: 11,
        caretCh: 3,
        selChars: 3,
        selLines: 1,
      });
      TestBed.inject(ActionService).run('view.announcePosition');
      await fixture.whenStable();
      expect(said()).toBe('Line 12, column 4, 3 selected');
    });
  });

  it('clicks become line/cell positions', async () => {
    const { api, el, fixture } = await setup();
    const text = el.querySelector('.text')!;
    text.dispatchEvent(new MouseEvent('mousedown', { clientX: 400, clientY: 50, detail: 2 }));
    await fixture.whenStable();
    const [click] = api.sent('click') as { line: number; cell: number; count: number }[];
    expect(click.count).toBe(2);
    expect(click.line).toBeGreaterThan(2);
    expect(click.cell).toBeGreaterThan(0);
    document.dispatchEvent(new MouseEvent('mouseup'));
  });

  it('draws selections and long-line markers from the frame', async () => {
    const api = new FakeEditorApi();
    const f = textFrame(['abc', 'def']);
    f.lines[0].sel = [[1, 3]];
    f.lines[0].selEol = true;
    f.lines[1].long = true;
    api.nextFrame = f;
    const { el } = await setup(api);
    expect(el.querySelectorAll('.sel').length).toBe(2);
    expect(el.querySelectorAll('.row.long').length).toBe(1);
  });

  it('find: Mod+F takes the selection, typing searches and counts, Escape clears', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['one two one'], { selectionText: 'one' });
    api.matchCount = { total: 2, current: 1 };
    const { el, fixture } = await setup(api);
    const input = el.querySelector('textarea')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    await flush();
    await fixture.whenStable();
    const field = el.querySelector<HTMLInputElement>('app-find-bar input')!;
    expect(field.value).toBe('one');
    expect(api.sent('find')[0]).toMatchObject({ incremental: true, query: { pattern: 'one' } });
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    await fixture.whenStable();
    expect(api.counted.length).toBe(1);
    expect(el.querySelector('app-find-bar .count')?.textContent).toContain('1 of 2');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    await fixture.whenStable();
    expect(el.querySelector('app-find-bar')).toBeNull();
    expect(api.sent('clearSearch').length).toBe(1);
  });

  it('go to line sends a position', async () => {
    const { el, fixture, api } = await setup();
    el.querySelector('textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }),
    );
    await fixture.whenStable();
    const field = el.querySelector<HTMLInputElement>('app-goto-bar input')!;
    field.value = '20:4';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flush();
    expect(api.sent('goTo')).toEqual([{ type: 'goTo', line: 19, ch: 3 }]);
  });

  it('draws search marks', async () => {
    const api = new FakeEditorApi();
    const f = textFrame(['abcabc']);
    f.lines[0].marks = [
      [0, 3, 1],
      [3, 6, 0],
    ];
    api.nextFrame = f;
    const { el } = await setup(api);
    expect(el.querySelectorAll('.mark').length).toBe(2);
    expect(el.querySelectorAll('.mark.current').length).toBe(1);
  });

  it('Alt-click adds a cursor, Alt-drag selects a column, Escape goes back to one', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['abc', 'def'], { multi: true });
    const { el, fixture } = await setup(api);
    const text = el.querySelector('.text')!;
    text.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 5, altKey: true }));
    document.dispatchEvent(
      new MouseEvent('mousemove', { clientX: 140, clientY: 30, altKey: true }),
    );
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await flush();
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(api.sent('click')[0]).toMatchObject({ add: true });
    expect(api.sent('drag')[0]).toMatchObject({ column: true });
    el.querySelector('textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await flush();
    await fixture.whenStable();
    expect(api.sent('singleCursor').length).toBe(1);
  });

  it('draws word markers in their colour', async () => {
    const api = new FakeEditorApi();
    const f = textFrame(['let x = x']);
    f.lines[0].markers = [
      [4, 5, 0],
      [8, 9, 3],
    ];
    api.nextFrame = f;
    const { el } = await setup(api);
    const m = el.querySelectorAll('.row .marker');
    expect(m.length).toBe(2);
    expect(m[1].getAttribute('data-colour')).toBe('3');
  });
});

describe('EditorView during a playback (design 015 E10)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('draws pushed frames, ignores typing, and Escape stops the playback', async () => {
    const { api, el, fixture } = await setup();
    const { RecordingStore } = await import('../recording/recording.store');
    const rec = TestBed.inject(RecordingStore);
    const fake = TestBed.inject(RecordingApi) as FakeRecordingApi;
    await rec.play({ kind: 'last' }, { mode: 'instant' }, 7);
    const pushed = textFrame(['typed by the playback'], { seq: 999 });
    pushed.info = { ...pushed.info, id: 7 };
    fake.emit!({ kind: 'frame', frame: pushed });
    await fixture.whenStable();
    expect(el.querySelector('.row')?.textContent).toContain('typed by the playback');
    const before = api.commands.length;
    const input = el.querySelector('textarea')!;
    input.value = 'x';
    input.dispatchEvent(new Event('input'));
    await flush();
    expect(api.commands.slice(before).some((c) => c.cmd.type === 'type')).toBe(false);
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(fake.calls).toContain('stop:7');
  });
});

describe('EditorView colour swatches (design 018)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('draws a swatch per line with colours, widens the gutter, a click selects the value', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['plain', 'bg="ffffff00"', 'a #f00 #0f0'], { colorColumn: true });
    api.nextFrame.lines[1].colors = [[4, 12, 0xffff00ff]];
    api.nextFrame.lines[2].colors = [
      [2, 6, 0xff0000ff],
      [7, 11, 0x00ff0080],
    ];
    const { el, fixture } = await setup(api);
    await fixture.whenStable();
    const sw = el.querySelectorAll<HTMLElement>('.swatch');
    expect(sw.length).toBe(2);
    expect(sw[0].style.getPropertyValue('--swatch')).toContain('rgb(255 255 0 / 100%)');
    expect(sw[1].style.getPropertyValue('--swatch')).toContain('to right');
    expect(sw[1].title).toBe('#ff0000ff  #00ff0080');
    const before = api.commands.length;
    sw[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await flush();
    expect(api.commands.slice(before).map((c) => c.cmd)).toContainEqual({
      type: 'select',
      sels: [{ anchor: { line: 1, ch: 4 }, head: { line: 1, ch: 12 } }],
    });
    expect(api.sent('configure').at(-1)).toMatchObject({ colors: true });
  });
});

describe('clickCount (prompt 018a)', () => {
  it('maps the browser click count to caret, word (again and again) and line', async () => {
    const { clickCount } = await import('./editor-view');
    expect([0, 1, 2, 3, 4, 5, 6].map(clickCount)).toEqual([1, 1, 2, 3, 2, 2, 2]);
  });
});

describe('EditorView copy as HTML with markers (design 019)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('sends the ten marker colours and the background along', async () => {
    const { api } = await setup();
    TestBed.inject(ActionService).run('edit.copyHtml');
    await flush();
    const cmd = api.sent('copyHtml').at(-1) as Extract<Command, { type: 'copyHtml' }>;
    expect(cmd.markers?.length).toBe(10);
    expect(typeof cmd.background).toBe('string');
  });
});

describe('EditorView – arithmetic (prompt 020)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('configures the engine from the settings', async () => {
    const { api } = await setup();
    const c = api.sent('configure').at(-1) as Extract<Command, { type: 'configure' }>;
    expect(c.math).toEqual({ hints: true, suggest: true, decimals: null, comma: false });
  });

  it('shows the hint below the expression while focused; Esc hides it', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['255/8'], {
      hint: { line: 0, cell: 0, expr: '255 / 8', result: '31.875', hex: null },
    });
    const { fixture, el } = await setup(api);
    const input = el.querySelector('textarea')!;
    input.blur();
    await fixture.whenStable();
    expect(el.querySelector('.hint')).toBeNull();
    input.focus();
    await fixture.whenStable();
    const hint = el.querySelector('.hint')!;
    expect(hint.getAttribute('role')).toBe('tooltip');
    expect(hint.textContent?.trim()).toBe('255 / 8 = 31.875');
    // ids are unique per view (design 025 E7) and point at the hint
    expect(input.getAttribute('aria-describedby')).toMatch(/^ed\d+-math-hint$/);
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector('.hint')).toBeNull();
    expect(api.sent('singleCursor').length).toBe(0);
  });

  it('says “not defined” for results without a value', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['1/0'], {
      hint: { line: 0, cell: 0, expr: '1 / 0', result: null, hex: null },
    });
    const { fixture, el } = await setup(api);
    el.querySelector('textarea')!.focus();
    await fixture.whenStable();
    expect(el.querySelector('.hint')?.textContent).toContain('1 / 0 = not defined');
  });

  it('the suggestion list follows the keys (APG listbox) and takes the chosen entry', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['255/8='], {
      completion: {
        line: 0,
        cell: 0,
        items: [
          { kind: 'result', label: '31.875' },
          { kind: 'replace', label: '31.875' },
          { kind: 'rounded', label: '31.88' },
        ],
      },
    });
    const { fixture, el } = await setup(api);
    TestBed.inject(KeyboardDispatcher).setContextProvider(() =>
      el.hasAttribute('data-completion')
        ? ['completion', 'editor', 'global']
        : ['editor', 'global'],
    );
    expect(el.hasAttribute('data-completion')).toBe(true);
    const list = el.querySelector('[role="listbox"]')!;
    const options = list.querySelectorAll('[role="option"]');
    expect(options.length).toBe(3);
    expect(options[2].textContent).toContain('rounded');
    const input = el.querySelector('textarea')!;
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    const key = (k: string) =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowUp');
    await fixture.whenStable();
    expect(input.getAttribute('aria-activedescendant')).toBe(options[2].id);
    expect(api.sent('move').length).toBe(0);
    key('Tab');
    await flush();
    expect(api.sent('applyCompletion').at(-1)).toEqual({ type: 'applyCompletion', index: 2 });
    expect(api.sent('indent').length).toBe(0);
    key('Escape');
    await flush();
    expect(api.sent('closeCompletion').length).toBe(1);
  });

  it('a click takes an entry', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['1+1='], {
      completion: { line: 0, cell: 4, items: [{ kind: 'result', label: '2' }] },
    });
    const { el } = await setup(api);
    el.querySelector('[role="option"]')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true }),
    );
    await flush();
    expect(api.sent('applyCompletion')).toEqual([{ type: 'applyCompletion', index: 0 }]);
  });
});

describe('EditorView – word completion (prompt 023)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('configures the engine from the settings', async () => {
    const { api, fixture } = await setup();
    const last = () =>
      (api.sent('configure').at(-1) as Extract<Command, { type: 'configure' }>).words;
    expect(last()).toEqual({ auto: false, keywords: true });
    TestBed.inject(SettingsStore).update({ wordSuggest: true, keywordSuggest: false });
    await fixture.whenStable();
    await flush();
    expect(last()).toEqual({ auto: true, keywords: false });
  });

  it('hangs the list below the start of the word, not the caret', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['  printA'], {
      carets: [{ line: 0, cell: 8 }],
      caretXy: [{ row: 0, x: 8 }],
      caretCh: 8,
      completion: { line: 0, cell: 2, items: [{ kind: 'word', label: 'printAll' }] },
    });
    const { el } = await setup(api);
    const list = el.querySelector<HTMLElement>('.completion')!;
    const input = el.querySelector<HTMLElement>('textarea')!;
    expect(parseFloat(list.style.left)).toBeLessThan(parseFloat(input.style.left));
  });

  it('names words of the document and of the language', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = textFrame(['pr'], {
      completion: {
        line: 0,
        cell: 0,
        items: [
          { kind: 'word', label: 'printAll' },
          { kind: 'keyword', label: 'private' },
        ],
      },
    });
    const { el } = await setup(api);
    const options = [...el.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.querySelector('.label')?.textContent)).toEqual([
      'printAll',
      'private',
    ]);
    expect(options.map((o) => o.querySelector('.kind')?.textContent)).toEqual(['word', 'keyword']);
  });
});

describe('EditorView with a browser clipboard (design 025 E6)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  it('hands copies to the bridge and pastes what it reads', async () => {
    const writes: { id: number; html: boolean }[] = [];
    const bridge = {
      write: (id: number, html: boolean, done: Promise<unknown>) => {
        writes.push({ id, html });
        return done.then(() => true);
      },
      read: () => Promise.resolve('from page'),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: EDITOR_CLIPBOARD, useValue: bridge }],
    });
    const { fixture, api } = await setup();
    const view = fixture.componentInstance;
    await view.run({ type: 'copy' });
    await view.run({ type: 'cut' });
    expect(writes).toEqual([
      { id: 7, html: false },
      { id: 7, html: false },
    ]);
    await view.run({ type: 'paste' });
    expect(api.sent('paste').length).toBe(0);
    expect(api.sent('insert').at(-1)).toEqual({ type: 'insert', text: 'from page' });
  });

  /** A bridge that needs the text before the keystroke (a page without HTTPS). */
  function bridge(ok = true) {
    const log: string[] = [];
    return {
      log,
      filled: false,
      write: (_id: number, _html: boolean, done: Promise<unknown>) => {
        log.push('write');
        return done.then(() => ok);
      },
      read: () => Promise.resolve(null),
      prepare: (id: number) => void log.push(`prepare ${id}`),
      forget: () => void log.push('forget'),
      fill(this: { filled: boolean }) {
        return this.filled;
      },
    };
  }

  async function withBridge(b: ReturnType<typeof bridge>) {
    TestBed.configureTestingModule({ providers: [{ provide: EDITOR_CLIPBOARD, useValue: b }] });
    const s = await setup();
    b.log.length = 0;
    return { ...s, field: s.el.querySelector('textarea')! };
  }

  it('prepares a copy when Mod goes down and forgets it when the text or selection may change', async () => {
    const b = bridge();
    const { fixture, field } = await withBridge(b);
    const down = (key: string, init: KeyboardEventInit = {}) =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
    down('Control', { ctrlKey: true });
    down('Control', { ctrlKey: true, repeat: true });
    down('Shift');
    expect(b.log).toEqual(['prepare 7']);
    await fixture.componentInstance.run({ type: 'copy' });
    expect(b.log).toEqual(['prepare 7', 'write']);
    await fixture.componentInstance.run({ type: 'selectAll' });
    expect(b.log.at(-1)).toBe('forget');
    field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(b.log.at(-1)).toBe('prepare 7');
  });

  it('prepares again after a command while Mod stays down (select all, then copy; cut twice)', async () => {
    const b = bridge();
    const { fixture, field } = await withBridge(b);
    const settle = async () => {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
    };
    const press = (type: string, key: string, init: KeyboardEventInit = {}) =>
      field.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, ...init }));
    press('keydown', 'Control', { ctrlKey: true });
    await fixture.componentInstance.run({ type: 'selectAll' });
    await settle();
    expect(b.log).toEqual(['prepare 7', 'forget', 'prepare 7']);
    await fixture.componentInstance.run({ type: 'cut' });
    await settle();
    expect(b.log.slice(3)).toEqual(['write', 'forget', 'prepare 7']);
    press('keyup', 'Control');
    await fixture.componentInstance.run({ type: 'selectAll' });
    await settle();
    expect(b.log.slice(6)).toEqual(['forget']);
  });

  it('a prepared text goes into the copy event of the browser, a cut still cuts', async () => {
    const b = bridge();
    const { fixture, field, api } = await withBridge(b);
    b.filled = true;
    field.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }));
    field.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    expect(b.log.filter((l) => l === 'write')).toEqual([]);
    expect(api.sent('copy').length).toBe(0);
    expect(api.sent('cut').length).toBe(1);
  });

  it('says so when the browser did not take the copy', async () => {
    const { fixture, el } = await withBridge(bridge(false));
    await fixture.componentInstance.run({ type: 'copy' });
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('did not allow');
  });
});

describe('EditorView – markers of the page (design 029)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanups.splice(0).forEach((f) => f());
  });

  const deco = (over: Partial<DecoInfo> = {}): DecoInfo => ({
    owner: 'lint',
    index: 0,
    severity: 'error',
    message: 'unknown column',
    gutter: null,
    line: false,
    from: { line: 0, ch: 2 },
    to: { line: 0, ch: 5 },
    ...over,
  });

  function marked() {
    const f = textFrame(['hello', 'world'], {
      caretLine: 1,
      caretCh: 0,
      anchorLine: 1,
      decoColumn: true,
      decos: [
        deco({ gutter: '' }),
        deco({
          index: 1,
          severity: 'Run ning',
          message: null,
          line: true,
          from: { line: 1, ch: 0 },
          to: { line: 1, ch: 5 },
        }),
      ],
    });
    f.lines[0].decos = [[2, 5, 0]];
    f.lines[1].decos = [[0, 5, 1]];
    return f;
  }

  it('underlines severities, tints classes and lines, shows a gutter symbol', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = marked();
    const { el, fixture } = await setup(api);
    const decos = [...el.querySelectorAll<HTMLElement>('.row .deco')];
    expect(decos.length).toBe(2);
    expect(decos[0].getAttribute('data-sev')).toBe('error');
    expect(decos[0].classList.contains('tint')).toBe(false);
    // three cells wide; blanks carry the underline (the box cuts off what is too much)
    expect(decos[0].textContent).toMatch(/^ {3,}$/);
    expect(parseFloat(decos[0].style.width)).toBeCloseTo(parseFloat(decos[1].style.width) * 0.6);
    // a class of the page: its own colour variable, a safe name, the info colour as fallback
    expect(decos[1].classList.contains('tint')).toBe(true);
    expect(decos[1].style.getPropertyValue('--deco')).toBe(
      'var(--ed-mark-run-ning, var(--ed-mark-info))',
    );
    expect(el.querySelectorAll('.row')[1].querySelector('.deco-line')).toBeTruthy();
    expect(el.querySelectorAll('.row')[0].querySelector('.deco-line')).toBeNull();
    const symbols = el.querySelectorAll('.gutter .deco-symbol');
    expect(symbols.length).toBe(1);
    expect(symbols[0].textContent?.trim()).toBe('●');
    // the gutter makes room for the symbols
    const wide = parseFloat(el.querySelector<HTMLElement>('.gutter')!.style.width);
    api.nextFrame = { ...marked(), seq: 2, decoColumn: false, decos: [] };
    api.nextFrame.lines.forEach((l) => (l.decos = []));
    await fixture.componentInstance.run({ type: 'frame' });
    await fixture.whenStable();
    expect(parseFloat(el.querySelector<HTMLElement>('.gutter')!.style.width)).toBeLessThan(wide);
    expect(el.querySelector('.deco')).toBeNull();
  });

  it('shows the message under the mouse and at the caret, and reports clicks', async () => {
    const api = new FakeEditorApi();
    api.nextFrame = marked();
    const { el, fixture } = await setup(api);
    const clicks: DecoInfo[] = [];
    fixture.componentInstance.decoClick.subscribe((d) => clicks.push(d));
    const input = el.querySelector('textarea')!;
    expect(el.querySelector('.deco-tip')).toBeNull();
    const first = el.querySelector<HTMLElement>('.row .deco')!;
    first.dispatchEvent(new MouseEvent('mouseenter'));
    await fixture.whenStable();
    const tip = el.querySelector('.deco-tip')!;
    expect(tip.textContent?.trim()).toBe('unknown column');
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect(tip.getAttribute('data-sev')).toBe('error');
    first.dispatchEvent(new MouseEvent('mouseleave'));
    await fixture.whenStable();
    expect(el.querySelector('.deco-tip')).toBeNull();
    // the keyboard: the caret in the marker shows (and describes) it
    api.nextFrame = { ...marked(), seq: 2, caretLine: 0, caretCh: 3, anchorLine: 0, anchorCh: 3 };
    input.focus();
    await fixture.componentInstance.run({ type: 'frame' });
    await fixture.whenStable();
    expect(el.querySelector('.deco-tip')?.textContent?.trim()).toBe('unknown column');
    expect(input.getAttribute('aria-describedby')).toBe(el.querySelector('.deco-tip')!.id);
    // a click on the text or the symbol
    el.querySelector<HTMLElement>('.row .deco')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true }),
    );
    el.querySelector<HTMLElement>('.deco-symbol')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true }),
    );
    expect(clicks.map((c) => c.index)).toEqual([0, 0]);
    // the click still went to the text (caret) and the gutter (line)
    await flush();
    expect(api.sent('click').length).toBe(2);
  });

  it('marks them beside the scroll bar and steps with F8', async () => {
    const api = new FakeEditorApi();
    const lines = Array.from({ length: 200 }, (_, i) => `line ${i}`);
    api.nextFrame = textFrame(lines.slice(0, 30), { deco: 5 });
    api.nextFrame.info = { ...api.nextFrame.info, lineCount: 200 };
    api.overviewAnswer = [4, 8, 16 | 1, 0];
    const { el, fixture } = await setup(api);
    await new Promise((r) => setTimeout(r, 350));
    await fixture.whenStable();
    const ticks = [...el.querySelectorAll('.vbar .deco-tick')];
    expect(ticks.map((t) => t.getAttribute('data-sev'))).toEqual(['error', 'warning', 'info']);
    expect(el.querySelectorAll('.vbar .tick.match').length).toBe(1);
    const key = (init: KeyboardEventInit) =>
      el
        .querySelector('textarea')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', bubbles: true, ...init }));
    key({});
    key({ shiftKey: true });
    await flush();
    expect(api.sent('decorationStep')).toEqual([
      { type: 'decorationStep' },
      { type: 'decorationStep', backwards: true },
    ]);
  });
});
