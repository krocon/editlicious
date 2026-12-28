import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  input,
  numberAttribute,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { ActionService } from '../core/actions/action.service';
import { KeyboardDispatcher } from '../core/actions/keyboard-dispatcher';
import { EditorApi } from '../core/editor/editor-api';
import { Command, DecoInfo, Frame, MatchCount, Pos, Query } from '../core/editor/editor.models';
import { Language, matchLanguage, systemLanguage, useLanguage } from '../core/i18n/i18n';
import { Scheme, SCHEMES } from '../core/settings/settings.models';
import {
  EDITOR_CLIPBOARD,
  EDITOR_COMPLETION,
  EDITOR_EMBEDDED,
  EDITOR_MCP,
  EDITOR_PLAYBACK,
} from '../features/editor/editor-host';
import { EditorView } from '../features/editor/editor-view';
import { StatusBar } from '../features/editor/status-bar';
import { FindStore } from '../features/find/find.store';
import { schemeAttributes } from '../features/menus/chrome.store';
import { ViewSettings } from '../features/settings/view-settings';
import { DialogService } from '../shared/dialog/dialog.service';
import { PickDialog } from '../shared/pick/pick-dialog';
import { PickService } from '../shared/pick/pick.service';
import { BrowserClipboard } from './browser-clipboard';
import { before, EdPos, EdSelection, enginePos, pagePos } from './positions';

export type { EdPos, EdSelection } from './positions';
export type {
  CompletionSources,
  EdCompletionContext,
  EdCompletionItem,
  EdCompletionProvider,
  EdCompletionResult,
  EdSnippet,
} from './provider-completion';

/** A marker the page puts on the text (design 029). */
export interface EdMarker {
  start: EdPos;
  end: EdPos;
  /**
   * `error`, `warning`, `info`, `hint` (underlined) – or a class of your own (its text is
   * tinted; colour `--ed-mark-<class>` on the element). Default `info`.
   */
  severity?: string;
  /** Shown as a tooltip: under the mouse, and when the caret is in the marker. */
  message?: string;
  /** A symbol in the gutter of its first line: `true` = a dot, or one or two characters. */
  gutter?: boolean | string;
  /** Tint the whole lines it covers. */
  lineBackground?: boolean;
  /** Text changed inside it: `track` (default) adjusts the marker, `remove` drops it. */
  onEdit?: 'track' | 'remove';
}

/** A marker where it is now – `ed-marker-click` and `getMarkers()`. */
export interface EdMarkerInfo {
  owner: string;
  /** Its index in the list given to `setMarkers(owner, …)`. */
  index: number;
  start: EdPos;
  end: EdPos;
  severity: string;
  message: string | null;
}

function markerInfo(d: DecoInfo): EdMarkerInfo {
  return {
    owner: d.owner,
    index: d.index,
    start: pagePos(d.from),
    end: pagePos(d.to),
    severity: d.severity,
    message: d.message,
  };
}

/** Options of {@link EditliciousEditor.insertSnippet}. */
export interface EdSnippetOptions {
  /** The text to replace (default: the selection). */
  range?: { start: EdPos; end: EdPos };
  /** Values of the template's variables (`$TABLE`). */
  vars?: Record<string, string>;
}

function sourcesAttribute(v: unknown): CompletionSources {
  return v === 'provider' || v === 'words' ? v : 'both';
}
import { EmbeddedSettings } from './embedded-settings';
import {
  CompletionSources,
  dateVars,
  EdCompletionProvider,
  EdSnippet,
  ProviderCompletion,
} from './provider-completion';
import { EmbedEngineApi } from './wasm-editor-api';

/** `textChange` / `ed-change`: what changed – never the text itself (design 025 E9). */
export interface EdChange {
  revision: number;
  dirty: boolean;
  lineCount: number;
  charCount: number;
}

/** `caretChange` / `ed-caret`: 1-based line and column of the primary caret. */
export interface EdCaret {
  line: number;
  ch: number;
  selChars: number;
  selLines: number;
  carets: number;
  /** The primary selection in document order; both equal the caret when nothing is selected. */
  selStart: EdPos;
  selEnd: EdPos;
}

/** Why the engine did not start (`ed-error`). */
export interface EdError {
  message: string;
}

/**
 * Set by `element.ts`: the outputs also go out as DOM events `ed-change`, `ed-caret`,
 * `ed-ready`, `ed-error`.
 */
export const EMIT_DOM_EVENTS = new InjectionToken<boolean>('EMIT_DOM_EVENTS', {
  providedIn: 'root',
  factory: () => false,
});

/** Where the facade of an element is kept (the custom element's methods use it). */
export const FACADE = Symbol.for('editlicious.facade');

/** `"auto" | true | false` from an attribute or a property. */
export function insertSpacesAttribute(v: unknown): 'auto' | boolean {
  if (v === true || v === false) return v;
  if (v === '' || v === 'true') return true;
  if (v === 'false') return false;
  return 'auto';
}

/**
 * `scheme` of the embedded editor (design 026 E3): one of the built-in schemes, or `none` – no
 * built-in colours at all, only what the page sets (neutral system colours where it sets nothing).
 */
export type EmbedScheme = Scheme | 'none';

function schemeAttribute(v: unknown): EmbedScheme {
  if (v === 'none') return 'none';
  return SCHEMES.includes(v as Scheme) ? (v as Scheme) : 'auto';
}

/** `color-scheme`: light or dark form controls and system colours for `scheme="none"`. */
function colorSchemeAttribute(v: unknown): 'light' | 'dark' | null {
  return v === 'light' || v === 'dark' ? v : null;
}

/** The host attributes that pick the colours (`host-theme.css`, `editlicious-editor.css`). */
export function embedSchemeAttributes(
  scheme: EmbedScheme,
  colorScheme: 'light' | 'dark' | null,
): { theme: 'light' | 'dark' | null; scheme: string | null } {
  return scheme === 'none' ? { theme: colorScheme, scheme: 'none' } : schemeAttributes(scheme);
}

/** `--`, `-- #` (attribute: marks separated by blanks) or `['--', '#']`; nothing = the language's. */
function lineCommentAttribute(v: unknown): string[] | null {
  const marks = (typeof v === 'string' ? v.split(/\s+/) : Array.isArray(v) ? v : []).filter(
    (m): m is string => typeof m === 'string' && m !== '',
  );
  return marks.length ? marks : null;
}

function lineNumbersAttribute(v: unknown): 'absolute' | 'relative' | 'off' {
  return v === 'relative' || v === 'off' ? v : 'absolute';
}

export type EmbedUiLanguage = 'auto' | 'system' | Language;

function uiLanguageAttribute(v: unknown): EmbedUiLanguage {
  if (typeof v !== 'string') return 'auto';
  const norm = v.trim().toLowerCase();
  if (norm === 'auto' || norm === 'system' || norm === '') return 'auto';
  return matchLanguage(norm) ?? 'auto';
}

/**
 * The embeddable editor (design 025 E9): the app's editor view on its own engine session, in a
 * shadow root – as Angular component `<ed-editor>` and, via `element.ts`, as custom element
 * `<editlicious-editor>`. Every instance has its own actions, keyboard, find state and settings.
 */
@Component({
  // the public tag of the embeddable component (prompt 025), not an app-internal one
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'ed-editor',
  imports: [EditorView, StatusBar, PickDialog],
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./host-theme.css', './editlicious-editor.css'],
  providers: [
    ActionService,
    KeyboardDispatcher,
    FindStore,
    DialogService,
    PickService,
    EmbeddedSettings,
    { provide: ViewSettings, useExisting: EmbeddedSettings },
    { provide: EditorApi, useExisting: EmbedEngineApi },
    { provide: EDITOR_PLAYBACK, useValue: null },
    { provide: EDITOR_MCP, useValue: null },
    { provide: EDITOR_EMBEDDED, useValue: true },
    { provide: EDITOR_CLIPBOARD, useClass: BrowserClipboard },
    ProviderCompletion,
    { provide: EDITOR_COMPLETION, useExisting: ProviderCompletion },
  ],
  host: {
    '[attr.data-theme]': 'colors().theme',
    '[attr.data-scheme]': 'colors().scheme',
    '[attr.data-read-only]': 'isReadOnly() ? "" : null',
    '[style.--editor-font-size.px]': 'fontSize()',
    // only when `font-family` is set – else the page's `--font-editor` applies (design 026 E1)
    '[style.--font-editor]': 'fontFamily().trim() ? settings.fontFamily() : null',
  },
  template: `
    @if (docId(); as id) {
      <app-editor-view
        class="editor"
        [docId]="id"
        [refresh]="refresh()"
        [label]="ariaLabel()"
        (frameChange)="onFrame($event)"
        (decoClick)="onMarkerClick($event)"
      />
      @if (statusBar()) {
        <app-status-bar [frame]="frame()" />
      }
    }
    @if (dialogs.open() === 'pick') {
      <app-pick-dialog />
    }
  `,
})
export class EditliciousEditor {
  // ------------------------------------------------------------------ inputs
  /** The text; set again only when it differs from what was set last (no echo). */
  readonly value = input<string | null>(null);
  /** Grammar name (`Rust`), alias (`TypeScript`) or file name (`app.ts`, `.kt`); empty = plain. */
  readonly language = input<string>('');
  readonly scheme = input<EmbedScheme, unknown>('auto', { transform: schemeAttribute });
  /** With `scheme="none"`: `light` or `dark` (form controls, system colours); else the system's. */
  readonly colorScheme = input<'light' | 'dark' | null, unknown>(null, {
    transform: colorSchemeAttribute,
  });
  readonly readOnly = input(false, { transform: booleanAttribute });
  /** HTML attribute `readonly` of the custom element (same as `readOnly`). */
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly wordWrap = input(false, { transform: booleanAttribute });
  readonly lineNumbers = input<'absolute' | 'relative' | 'off', unknown>('absolute', {
    transform: lineNumbersAttribute,
  });
  readonly statusBar = input(false, { transform: booleanAttribute });
  readonly tabWidth = input(4, { transform: numberAttribute });
  readonly insertSpaces = input<'auto' | boolean, unknown>('auto', {
    transform: insertSpacesAttribute,
  });
  readonly fontSize = input(14, { transform: numberAttribute });
  readonly fontFamily = input('');
  readonly indentGuides = input(true, { transform: booleanAttribute });
  readonly colorSwatches = input(true, { transform: booleanAttribute });
  readonly overview = input(true, { transform: booleanAttribute });
  readonly mathHints = input(true, { transform: booleanAttribute });
  readonly wordSuggest = input(false, { transform: booleanAttribute });
  readonly uiLanguage = input<EmbedUiLanguage, unknown>('auto', {
    transform: uiLanguageAttribute,
  });
  /**
   * Suggestions the page provides (design 028): a function `(ctx) => items` (may be async), or
   * `{ provideCompletions, triggerCharacters }`. Property only.
   */
  readonly completionProvider = input<EdCompletionProvider | null>(null);
  /** With a provider: its entries and the words of the text (`both`), only one of them. */
  readonly completionSources = input<CompletionSources, unknown>('both', {
    transform: sourcesAttribute,
  });
  /** Snippets by prefix: in the suggestion list, Tab expands them (design 030 E6). Property only. */
  readonly snippets = input<EdSnippet[] | null>(null);
  /**
   * What starts a line comment (`edit.toggleComment`, prompt 031) when the page knows better
   * than the grammar: the first mark is set, all are recognised (`['--', '#']`). `null` = the
   * language's.
   */
  readonly lineComment = input<string[] | null, unknown>(null, {
    transform: lineCommentAttribute,
  });

  // ------------------------------------------------------------------ outputs
  readonly textChange = output<EdChange>();
  readonly caretChange = output<EdCaret>();
  /** A click on a marker of the page or its gutter symbol (`ed-marker-click`). */
  readonly markerClick = output<EdMarkerInfo>();
  readonly ready = output<void>();
  /** The engine did not start (`ed-error`): this editor stays empty (design 034 E3). */
  readonly engineError = output<EdError>();

  protected readonly settings = inject(EmbeddedSettings);
  protected readonly dialogs = inject(DialogService);
  protected readonly docId = signal<number | null>(null);
  protected readonly frame = signal<Frame | null>(null);
  protected readonly refresh = signal(0);
  protected readonly isReadOnly = computed(() => this.readOnly() || this.readonly());
  protected readonly colors = computed(() =>
    embedSchemeAttributes(this.scheme(), this.colorScheme()),
  );

  private readonly api = inject(EmbedEngineApi);
  private readonly actions = inject(ActionService);
  private readonly find_ = inject(FindStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /**
   * The `aria-label` of the element: the name of the text for a screen reader (design 040). It
   * reaches the input field inside – the element itself is no control.
   */
  protected readonly ariaLabel = signal<string | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  private readonly domEvents = inject(EMIT_DOM_EVENTS);
  private readonly view = viewChild(EditorView);
  private destroyed = false;
  /** The text set last – `value` only replaces it when it differs. */
  private lastValue: string | null = null;
  private lastChange = '';
  private lastCaret = '';
  private started: Promise<number | null>;
  /** Counts `playScript` runs – a new run, `stopScript` or `setValue` ends the one before. */
  private playing = 0;
  private startResolve!: (id: number | null) => void;

  constructor() {
    this.started = new Promise((r) => (this.startResolve = r));
    (this.host as unknown as Record<symbol, unknown>)[FACADE] = this;
    const dispatcher = inject(KeyboardDispatcher);
    dispatcher.setContextProvider((target) => {
      if (this.dialogs.open() !== null) return null;
      const view = target?.closest('app-editor-view');
      if (!view) return ['global'];
      return view.hasAttribute('data-completion')
        ? ['completion', 'editor', 'global']
        : ['editor', 'global'];
    });
    this.registerActions();
    // the settings of this instance follow the inputs (the editor view configures the engine)
    effect(() => {
      const spaces = this.insertSpaces();
      this.settings.update({
        wordWrap: this.wordWrap(),
        lineNumbers: this.lineNumbers(),
        tabWidth: Math.min(16, Math.max(1, Math.round(this.tabWidth() || 4))),
        indentWith: spaces === 'auto' ? 'auto' : spaces ? 'spaces' : 'tabs',
        fontSize: Math.min(72, Math.max(6, this.fontSize() || 14)),
        fontFamily: this.fontFamily(),
        indentGuides: this.indentGuides(),
        colorSwatches: this.colorSwatches(),
        overview: this.overview(),
        mathHints: this.mathHints(),
        mathSuggest: this.mathHints(),
        wordSuggest: this.wordSuggest(),
        statusBar: this.statusBar(),
      });
    });
    const completion = inject(ProviderCompletion);
    effect(() => {
      completion.provider.set(this.completionProvider() ?? null);
      completion.sources.set(this.completionSources());
      const snippets = this.snippets();
      completion.snippets.set(Array.isArray(snippets) ? snippets : []);
      completion.auto.set(this.wordSuggest());
    });
    effect(() => {
      const l = this.uiLanguage();
      if (l !== 'auto' && l !== 'system') useLanguage(l);
      else untracked(() => useLanguage(systemLanguage()));
    });
    // the page names the editor with `aria-label` on the element, also later
    this.ariaLabel.set(this.host.getAttribute('aria-label'));
    if (typeof MutationObserver !== 'undefined') {
      const seen = new MutationObserver(() =>
        this.ariaLabel.set(this.host.getAttribute('aria-label')),
      );
      seen.observe(this.host, { attributes: true, attributeFilter: ['aria-label'] });
      this.destroyRef.onDestroy(() => seen.disconnect());
    }
    afterNextRender(() => {
      const target = this.host.shadowRoot ?? this.host;
      const detach = dispatcher.attach(target, { contextMenu: false, nativePaste: true });
      this.destroyRef.onDestroy(detach);
      void this.start();
    });
    // later changes of the inputs
    effect(() => {
      const v = this.value();
      untracked(() => {
        if (v !== null && v !== this.lastValue && this.docId() !== null) void this.setValue(v);
      });
    });
    effect(() => {
      const spec = this.language();
      untracked(() => {
        const id = this.docId();
        if (id !== null) void this.inOrder(() => this.api.setLanguage(id, spec));
      });
    });
    effect(() => {
      const ro = this.isReadOnly();
      untracked(() => {
        if (this.docId() !== null) void this.view()?.run({ type: 'setReadOnly', readOnly: ro });
      });
    });
    effect(() => {
      const marks = this.lineComment();
      untracked(() => {
        if (this.docId() !== null) void this.view()?.run({ type: 'setLineComment', marks });
      });
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      const id = this.docId();
      if (id !== null) void this.api.close(id).catch(() => undefined);
      void this.started.then((late) => {
        // created after the end: free it as well
        if (late !== null && late !== id) void this.api.close(late).catch(() => undefined);
      });
    });
  }

  private async start(): Promise<void> {
    try {
      const v = this.value() ?? '';
      this.lastValue = v;
      const info = await this.api.createText(v, this.language() || null);
      this.startResolve(info.id);
      if (this.destroyed) return;
      if (this.isReadOnly())
        await this.api.command(info.id, { type: 'setReadOnly', readOnly: true });
      const marks = this.lineComment();
      if (marks) await this.api.command(info.id, { type: 'setLineComment', marks });
      this.docId.set(info.id);
      this.ready.emit();
      this.dispatch('ed-ready', null);
    } catch (e) {
      this.startResolve(null);
      console.error('editlicious: the engine did not start', e);
      // never an empty editor without a sign to the page (design 034 E3)
      const error: EdError = { message: e instanceof Error ? e.message : String(e) };
      if (!this.destroyed) {
        this.engineError.emit(error);
        this.dispatch('ed-error', error);
      }
    }
  }

  private registerActions(): void {
    const st = this.settings;
    this.actions.registerAll(
      {
        'view.zoomIn': { run: () => st.zoom(1) },
        'view.zoomOut': { run: () => st.zoom(-1) },
        'view.zoomReset': { run: () => st.zoom(0) },
        'view.lineNumbers': { run: () => st.cycleLineNumbers() },
        'view.wordWrap': {
          run: () => st.update({ wordWrap: !st.settings().wordWrap }),
          checked: () => st.settings().wordWrap,
        },
      },
      this.destroyRef,
    );
  }

  private redraw(): void {
    this.refresh.update((n) => n + 1);
  }

  private dispatch(name: string, detail: unknown): void {
    if (!this.domEvents) return;
    this.host.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  protected onMarkerClick(d: DecoInfo): void {
    const info = markerInfo(d);
    this.markerClick.emit(info);
    this.dispatch('ed-marker-click', info);
  }

  protected onFrame(f: Frame): void {
    this.frame.set(f);
    const i = f.info;
    const change = `${i.revision}/${i.dirty}/${i.lineCount}/${i.charCount}`;
    if (change !== this.lastChange) {
      const first = this.lastChange === '';
      this.lastChange = change;
      if (!first) {
        const c: EdChange = {
          revision: i.revision,
          dirty: i.dirty,
          lineCount: i.lineCount,
          charCount: i.charCount,
        };
        this.textChange.emit(c);
        this.dispatch('ed-change', c);
      }
    }
    const head: Pos = { line: f.caretLine, ch: f.caretCh };
    const anchor: Pos = { line: f.anchorLine ?? f.caretLine, ch: f.anchorCh ?? f.caretCh };
    const forward = before(anchor, head);
    const caret: EdCaret = {
      line: f.caretLine + 1,
      ch: f.caretCh + 1,
      selChars: f.selChars,
      selLines: f.selLines,
      carets: f.carets.length,
      selStart: pagePos(forward ? anchor : head),
      selEnd: pagePos(forward ? head : anchor),
    };
    const key = JSON.stringify(caret);
    if (key !== this.lastCaret) {
      this.lastCaret = key;
      this.caretChange.emit(caret);
      this.dispatch('ed-caret', caret);
    }
  }

  // ------------------------------------------------------------------ methods

  /** The whole text (fetched on request only). */
  async getValue(): Promise<string> {
    const id = await this.started;
    await this.view()?.idle();
    return id === null ? (this.value() ?? '') : this.api.text(id);
  }

  /** Lines `from..to` (1-based, inclusive). */
  async getSlice(from: number, to: number): Promise<string> {
    const id = await this.started;
    if (id === null) return '';
    await this.view()?.idle();
    return this.api.slice(id, Math.max(0, from - 1), Math.max(0, to));
  }

  /**
   * The primary selection: its text and where it starts and ends; nothing selected → empty text,
   * `start` = `end` = the caret (design 027 E1).
   */
  async getSelection(): Promise<EdSelection> {
    const all = await this.engineSelections();
    return (
      all.ranges[all.primary] ?? { text: '', start: { line: 1, ch: 1 }, end: { line: 1, ch: 1 } }
    );
  }

  /** Every selection (several cursors, block selection) in document order. */
  async getSelections(): Promise<EdSelection[]> {
    return (await this.engineSelections()).ranges;
  }

  private async engineSelections(): Promise<{ primary: number; ranges: EdSelection[] }> {
    const id = await this.started;
    if (id === null) return { primary: 0, ranges: [] };
    await this.view()?.idle();
    const s = await this.api.selections(id);
    return {
      primary: s.primary,
      ranges: s.ranges.map((r) => {
        const forward = before(r.anchor, r.head);
        return {
          text: r.text,
          start: pagePos(forward ? r.anchor : r.head),
          end: pagePos(forward ? r.head : r.anchor),
        };
      }),
    };
  }

  /**
   * The text between two positions (clamped into the text, either order) with its line breaks as
   * they are. Costs as much as the range is long – a huge range is a huge string (64 MB at most).
   */
  async getRange(start: EdPos, end: EdPos): Promise<string> {
    const id = await this.started;
    if (id === null) return '';
    await this.view()?.idle();
    return this.api.rangeText(id, enginePos(start), enginePos(end));
  }

  /**
   * Replaces the text between two positions as one undo step; the same text changes nothing.
   * Cursors and selections stay where they are in the text.
   */
  replaceRange(start: EdPos, end: EdPos, text: string): Promise<void> {
    return this.runCommand({
      type: 'replaceRange',
      from: enginePos(start),
      to: enginePos(end),
      text: String(text),
    });
  }

  /** Replaces every selection by `text` (inserts it at a caret) as one undo step. */
  replaceSelection(text: string): Promise<void> {
    return this.runCommand({ type: 'insert', text: String(text) });
  }

  /**
   * Replaces all markers of `owner` (`'sql-error'`, `'running'` …; design 029): underlines,
   * gutter symbols, tinted lines with a message. They follow the text when it is edited; other
   * owners' markers stay. Not an edit: no undo step, works read-only. `setValue()` drops them.
   */
  setMarkers(owner: string, markers: EdMarker[]): Promise<void> {
    return this.runCommand({
      type: 'setDecorations',
      owner: String(owner),
      items: (Array.isArray(markers) ? markers : []).map((m) => ({
        from: enginePos(m.start),
        to: enginePos(m.end ?? m.start),
        severity: m.severity ? String(m.severity) : null,
        message: m.message ? String(m.message) : null,
        gutter: m.gutter === true ? '' : typeof m.gutter === 'string' ? m.gutter : null,
        line: !!m.lineBackground,
        onEdit: m.onEdit === 'remove' ? 'remove' : 'track',
      })),
    });
  }

  /** Removes the markers of `owner`; without an owner all of them. */
  clearMarkers(owner?: string): Promise<void> {
    return this.runCommand({ type: 'clearDecorations', owner: owner ?? null });
  }

  /** The markers where they are now (after edits), of one owner or all, in document order. */
  async getMarkers(owner?: string): Promise<EdMarkerInfo[]> {
    const id = await this.started;
    if (id === null) return [];
    await this.view()?.idle();
    return (await this.api.decorations(id, owner ?? null)).map(markerInfo);
  }

  /**
   * Inserts a snippet with placeholders (design 030) in place of the selection (or `range`) as
   * one undo step: `${1:name}`, `$2`, `$0`; Tab and Shift+Tab go from placeholder to placeholder.
   * The second argument is a range or `{ range, vars }`.
   */
  insertSnippet(
    template: string,
    options?: EdSnippetOptions | { start: EdPos; end: EdPos },
  ): Promise<void> {
    const o = options as (EdSnippetOptions & { start?: EdPos; end?: EdPos }) | undefined;
    const range = o?.start && o.end ? { start: o.start, end: o.end } : o?.range;
    const vars: Record<string, string> = dateVars();
    for (const [k, v] of Object.entries(o?.vars ?? {})) vars[k] = String(v);
    return this.runCommand({
      type: 'insertSnippet',
      template: String(template),
      ...(range ? { from: enginePos(range.start), to: enginePos(range.end) } : {}),
      vars,
    });
  }

  /** Replaces the whole text (clean, no undo back into the old one). */
  async setValue(text: string): Promise<void> {
    this.playing++;
    this.lastValue = text;
    const id = await this.started;
    if (id === null) return;
    await this.inOrder(() => this.api.setText(id, text));
  }

  /** Runs `fn` after the commands already sent (typing just before `setValue` lands first). */
  private async inOrder(fn: () => Promise<unknown>): Promise<void> {
    const view = this.view();
    if (view) await view.enqueue(fn);
    else {
      await fn();
      this.redraw();
    }
  }

  /** A new text, optionally in another language. */
  async loadText(text: string, options: { language?: string } = {}): Promise<void> {
    const id = await this.started;
    const spec = options.language;
    if (id !== null && spec !== undefined) await this.inOrder(() => this.api.setLanguage(id, spec));
    await this.setValue(text);
  }

  focus(): void {
    this.view()?.focus();
  }

  /** Runs an engine command (`{ type: 'selectAll' }` …). */
  async runCommand(cmd: Command): Promise<void> {
    await this.started;
    await this.view()?.run(cmd);
  }

  /** Runs an action of the catalog (`find.open`, `edit.sortLines` …); `false` = not available. */
  runAction(id: string): boolean {
    return this.actions.run(id);
  }

  /** Selects the next match and returns how many there are. */
  async find(pattern: string, options: Partial<Omit<Query, 'pattern'>> = {}): Promise<MatchCount> {
    const query: Query = {
      pattern,
      regex: options.regex ?? false,
      caseSensitive: options.caseSensitive ?? false,
      wholeWord: options.wholeWord ?? false,
    };
    this.find_.pattern.set(pattern);
    this.find_.regex.set(query.regex);
    this.find_.caseSensitive.set(query.caseSensitive);
    this.find_.wholeWord.set(query.wholeWord);
    await this.runCommand({ type: 'find', query, backwards: false, incremental: false });
    const id = await this.started;
    return id === null ? { total: 0, current: 0 } : this.api.countMatches(id, query);
  }

  /**
   * Plays a typing script (`*.edscript`, docs/scripts.md – prompt 015) on this editor in real
   * time: `tempo` 2 = twice as fast. Resolves at its end (or when stopped). `copy`/`paste` in the
   * script use the engine's clipboard, never the page's. Steps that do not apply (read-only,
   * nothing to undo) are skipped, like in a video.
   */
  async playScript(script: string, tempo = 1): Promise<void> {
    const run = ++this.playing;
    const id = await this.started;
    if (id === null) return;
    const steps = await this.api.scriptSteps(script);
    const speed = Number.isFinite(tempo) && tempo > 0 ? tempo : 1;
    const t0 = performance.now();
    for (const s of steps) {
      const wait = s.at / speed - (performance.now() - t0);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (run !== this.playing || this.destroyed) return;
      await this.inOrder(async () => {
        if (s.clip !== null) await this.api.setClipboard(id, s.clip);
        await this.api.command(id, s.cmd);
      });
    }
  }

  /** Stops a running {@link playScript}. */
  stopScript(): void {
    this.playing++;
  }

  /** Puts the caret at line `line`, column `ch` (both 1-based). */
  goTo(line: number, ch = 1): Promise<void> {
    return this.runCommand({
      type: 'goTo',
      line: Math.max(0, line - 1),
      ch: Math.max(0, ch - 1),
      select: false,
    });
  }
}
