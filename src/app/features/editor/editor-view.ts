import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { EditorApi } from '../../core/editor/editor-api';
import {
  Command,
  DecoInfo,
  Frame,
  FrameLine,
  LineEnding,
  Run,
} from '../../core/editor/editor.models';
import { DocumentsStore } from '../documents/documents.store';
import { describeFsError, toFsError } from '../../core/errors/fs-error';
import { ActionService } from '../../core/actions/action.service';
import { ACTIONS } from '../../core/actions/action-catalog';
import { fieldEdit, inputCommand } from './field-input';
import { EDITOR_TEXTS, noticeText } from './editor-texts';
import { FindBar } from '../find/find-bar';
import { VIEW_ONLY_COMMANDS } from '../recording/recording.store';
import { FindStore } from '../find/find.store';
import { FIND_TEXTS } from '../find/find-texts';
import { GotoBar } from '../find/goto-bar';
import { PickService } from '../../shared/pick/pick.service';
import { MENUS_TEXTS } from '../menus/menus-texts';
import { ViewSettings } from '../settings/view-settings';
import {
  EDITOR_CLIPBOARD,
  EDITOR_COMPLETION,
  EDITOR_EMBEDDED,
  EDITOR_PLAYBACK,
} from './editor-host';
import { language } from '../../core/i18n/i18n';

/** Commands that put text on the clipboard. */
const COPIES: ReadonlySet<Command['type']> = new Set(['copy', 'cut', 'copyHtml']);
/** Longer selections are not fetched before the copy (every press of Mod would). */
const MAX_PREPARED = 5_000_000;
/** Cells of padding left of the text. */
const PAD_CELLS = 1;
/** Width of the quiet scrollbars in px. */
const BAR = 10;
const MIN_THUMB = 28;
/** Numbers the views of a page – unique ARIA ids in light DOM and shadow roots (design 025 E7). */
let viewSeq = 0;

interface Metrics {
  /** width of one cell */
  cw: number;
  /** height of one line */
  lh: number;
}

/**
 * Clicks in a row → what the engine does: 1 caret, 2 word (repeated double clicks grow the
 * selection, prompt 018a), 3 line; going on fast (4, 5 …) counts as further double clicks.
 */
export function clickCount(detail: number): number {
  if (detail <= 1) return 1;
  if (detail === 3) return 3;
  return 2;
}

/**
 * The editor surface (design 003). It only renders frames of the Rust engine and turns
 * keyboard, mouse and wheel input into commands – no text logic here (design 002 E13).
 * Both directions are virtual: the frame holds the visible lines and only the visible cells.
 */
@Component({
  selector: 'app-editor-view',
  imports: [FindBar, GotoBar],
  templateUrl: './editor-view.html',
  styleUrl: './editor-view.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.focused]': 'focused()',
    '[style.--lh.px]': 'metrics().lh',
    '[class.no-current]': '!settings.settings().highlightCurrentLine',
    '[class.no-tabs]': '!settings.settings().showTabs',
    '(wheel)': 'onWheel($event)',
    '[attr.data-completion]': 'completionBox() ? "" : null',
  },
})
export class EditorView {
  /** The engine session to show. */
  readonly docId = input.required<number>();
  /** Changes when the document was replaced underneath (reload) – draw again. */
  readonly refresh = input(0);
  /** The name of the text for a screen reader (the web component: its `aria-label`). */
  readonly label = input<string | null>(null);
  /** Every frame (dirty state, caret, scroll for tabs and the session). */
  readonly frameChange = output<Frame>();
  /** A click on a marker of the page or its gutter symbol (design 029). */
  readonly decoClick = output<DecoInfo>();

  protected readonly texts = EDITOR_TEXTS;
  protected readonly frame = signal<Frame | null>(null);
  protected readonly metrics = signal<Metrics>({ cw: 8, lh: 22 });
  protected readonly size = signal({ width: 0, height: 0 });
  protected readonly focused = signal(false);
  protected readonly composing = signal(false);
  protected readonly status = signal('');
  protected readonly find = inject(FindStore);
  protected readonly settings = inject(ViewSettings);
  /** Prefix of the ARIA ids of this view (`ed3-completion-list` …). */
  protected readonly uid = `ed${++viewSeq}-`;
  protected readonly gotoOpen = signal(false);
  protected readonly findCount = signal('');
  protected readonly findInvalid = signal(false);
  private countTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly api = inject(EditorApi);
  /** Recording and playback (app only, design 015); `null` when embedded. */
  private readonly rec = inject(EDITOR_PLAYBACK);
  private readonly embedded = inject(EDITOR_EMBEDDED);
  private readonly clipboard = inject(EDITOR_CLIPBOARD);
  /** Suggestions from outside the engine (embedded editor, design 028); `null` in the app. */
  private readonly ext = inject(EDITOR_COMPLETION);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly input = viewChild.required<ElementRef<HTMLTextAreaElement>>('input');
  private readonly measure = viewChild.required<ElementRef<HTMLElement>>('measure');
  private readonly destroyRef = inject(DestroyRef);

  private chain: Promise<unknown> = Promise.resolve();
  private pendingScroll: { lines: number; cells: number } | null = null;
  private pendingDrag: { line: number; cell: number; column: boolean } | null = null;
  private frameRequested = false;
  private dragging: {
    autoscroll?: ReturnType<typeof setInterval>;
    x: number;
    y: number;
    column: boolean;
  } | null = null;

  // ---------------------------------------------------------------- geometry

  protected readonly lineNumbers = computed(() => this.settings.settings().lineNumbers);

  /** Width of the colour swatch column (design 018): one line height, 0 without colours. */
  protected readonly swatchWidth = computed(() =>
    this.frame()?.colorColumn ? this.metrics().lh : 0,
  );

  /** Width of the column for marker symbols (design 029), 0 without symbols. */
  protected readonly decoWidth = computed(() =>
    this.frame()?.decoColumn ? Math.round(this.metrics().lh * 0.8) : 0,
  );

  protected readonly gutterWidth = computed(() => {
    const mode = this.lineNumbers();
    const swatches = this.swatchWidth() + this.decoWidth();
    if (mode === 'off') return this.metrics().cw + swatches;
    const lines = this.frame()?.info.lineCount ?? 1;
    const digits = Math.max(3, String(lines).length);
    return (digits + 2) * this.metrics().cw + swatches;
  });

  /** CSS background of a swatch: one colour, or two/three side by side (design 018). */
  protected swatchBg(colors: [number, number, number][]): string {
    const css = (v: number) => {
      const r = (v >>> 24) & 255;
      const g = (v >>> 16) & 255;
      const b = (v >>> 8) & 255;
      const a = (v & 255) / 255;
      return `rgb(${r} ${g} ${b} / ${Math.round(a * 1000) / 10}%)`;
    };
    if (colors.length === 1) return `linear-gradient(${css(colors[0][2])}, ${css(colors[0][2])})`;
    const step = 100 / colors.length;
    const stops = colors.map((c, i) => `${css(c[2])} ${i * step}% ${(i + 1) * step}%`).join(', ');
    return `linear-gradient(to right, ${stops})`;
  }

  /** The colour values of a line as text (tooltip). */
  protected swatchTitle(colors: [number, number, number][]): string {
    return colors.map((c) => '#' + (c[2] >>> 0).toString(16).padStart(8, '0')).join('  ');
  }

  /** A click on a swatch selects the colour value in the text. */
  protected onSwatch(e: MouseEvent, line: number, color: [number, number, number]): void {
    e.preventDefault();
    e.stopPropagation();
    void this.send({
      type: 'select',
      sels: [{ anchor: { line, ch: color[0] }, head: { line, ch: color[1] } }],
    });
    this.focus();
  }

  // ---------------------------------------------------------------- markers of the page (029)

  /** The four severities are underlined; any other class of the page tints its text. */
  protected isSeverity(s: string): boolean {
    return s === 'error' || s === 'warning' || s === 'info' || s === 'hint';
  }

  /** The colour of a class of the page: `--ed-mark-<class>` (severities: by the stylesheet). */
  protected decoColor(severity: string): string | null {
    if (this.isSeverity(severity)) return null;
    const name = severity.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    return `var(--ed-mark-${name}, var(--ed-mark-info))`;
  }

  /** Blanks as wide as `px` – the wavy underline needs text to hang on. */
  protected blanks(px: number): string {
    return ' '.repeat(Math.max(1, Math.round(px / this.metrics().cw)));
  }

  /** The marker whose gutter symbol a line shows (the first that starts there). */
  protected readonly gutterDecos = computed(() => {
    const out = new Map<number, DecoInfo>();
    for (const d of this.frame()?.decos ?? []) {
      if (d.gutter !== null && !out.has(d.from.line)) out.set(d.from.line, d);
    }
    return out;
  });

  /** The marker under the mouse: where its message shows. */
  private readonly hoverDeco = signal<{ x: number; y: number; deco: DecoInfo } | null>(null);

  protected onDecoEnter(e: MouseEvent, deco: DecoInfo): void {
    if (!deco.message) return;
    const host = this.host.nativeElement.getBoundingClientRect();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.hoverDeco.set({ x: r.left - host.left, y: r.bottom - host.top, deco });
  }

  protected onDecoLeave(): void {
    this.hoverDeco.set(null);
  }

  /** The click still places the caret (the event goes on to the text). */
  protected onDecoDown(e: MouseEvent, deco: DecoInfo): void {
    if (e.button === 0) this.decoClick.emit(deco);
  }

  /**
   * The message of a marker: under the mouse, or – for the keyboard – of the marker the caret
   * is in (nothing selected, no arithmetic hint or suggestion list in the way).
   */
  protected readonly decoTip = computed(() => {
    const h = this.hoverDeco();
    const f = this.frame();
    if (h && f?.decos.some((d) => d.owner === h.deco.owner && d.index === h.deco.index)) {
      return {
        x: h.x,
        y: h.y,
        text: h.deco.message ?? '',
        severity: h.deco.severity,
        caret: false,
      };
    }
    if (!f || !this.focused() || f.selChars > 0 || this.hintBox() || this.completionBox()) {
      return null;
    }
    const at = (p: { line: number; ch: number }) => p.line * 1e9 + p.ch;
    const c = at({ line: f.caretLine, ch: f.caretCh });
    const d = f.decos.find((x) => x.message && at(x.from) <= c && c <= at(x.to));
    if (!d) return null;
    const xy = this.caretXY();
    return {
      x: this.textLeft() + Math.max(0, xy.x),
      y: xy.y + this.metrics().lh,
      text: d.message ?? '',
      severity: d.severity,
      caret: true,
    };
  });

  /** Gutter number of a line: absolute, or the distance to the caret line (design 009). */
  protected lineLabel(line: number, caretLine: number): string {
    if (this.lineNumbers() !== 'relative' || line === caretLine) return String(line + 1);
    return String(Math.abs(line - caretLine));
  }

  /** Cells of the indentation guides of a line (one per indent step, not at 0). */
  protected guides(line: FrameLine, tab: number): number[] {
    if (!this.settings.settings().indentGuides || line.indent < tab * 1) return [];
    const out: number[] = [];
    for (let c = tab; c < line.indent; c += tab) out.push(c);
    return out;
  }

  /** Left edge of the text in px (gutter + padding). */
  protected readonly textLeft = computed(() => this.gutterWidth() + PAD_CELLS * this.metrics().cw);

  private readonly viewLines = computed(() => this.size().height / this.metrics().lh);
  private readonly viewCols = computed(
    () => Math.max(1, this.size().width - this.textLeft() - BAR) / this.metrics().cw,
  );

  protected readonly vbar = computed(() => {
    const f = this.frame();
    const h = this.size().height;
    if (!f || f.info.lineCount <= Math.floor(this.viewLines())) return null;
    const total = f.info.lineCount + this.viewLines() - 1;
    const thumb = Math.max(MIN_THUMB, (h * this.viewLines()) / total);
    const range = Math.max(1, f.info.lineCount - 1);
    return { thumb, pos: ((h - thumb) * f.top) / range, track: h, range };
  });

  protected readonly hbar = computed(() => {
    const f = this.frame();
    const w = this.size().width - this.textLeft() - BAR;
    const cols = this.viewCols();
    const caretCell = f?.carets[f.primary]?.cell ?? 0;
    const caretLong = !!f?.lines.find((l) => l.line === f.carets[f.primary]?.line)?.long;
    // soft wrap: only long lines scroll sideways
    const extent =
      f?.wrap && !caretLong ? (f?.maxWidth ?? 0) : Math.max(f?.maxWidth ?? 0, caretCell + 1);
    if (!f || extent <= cols - 1) return null;
    const range = Math.max(1, extent - cols + 2);
    const thumb = Math.max(MIN_THUMB, (w * cols) / (extent + 2));
    return { thumb, pos: ((w - thumb) * Math.min(f.left, range)) / range, track: w, range };
  });

  /** Primary caret in px – the textarea sits there (IME window near the caret). */
  protected readonly caretXY = computed(() => {
    const f = this.frame();
    if (!f || !f.carets[f.primary]) return { x: 0, y: 0 };
    return this.caretPx(f.primary);
  });

  // ---------------------------------------------------------------- arithmetic (prompt 020)

  /** The hint key the user closed with Esc or by scrolling (it comes back when it changes). */
  private readonly hiddenHint = signal('');
  /** The chosen suggestion. */
  protected readonly completionIndex = signal(0);

  private hintKey(f: Frame | null): string {
    const h = f?.hint;
    return h ? `${f.info.id}/${h.line}/${h.cell}/${h.expr}` : '';
  }

  /** The arithmetic hint below its expression, `null` = none or not visible. */
  protected readonly hintBox = computed(() => {
    const f = this.frame();
    const h = f?.hint;
    if (!f || !h || !this.focused() || this.hiddenHint() === this.hintKey(f)) return null;
    const pos = this.anchor(f, h.line, h.cell);
    if (!pos) return null;
    const result = h.result ?? this.texts.notDefined;
    const text = `${h.expr} = ${result}`;
    return { ...pos, text, hex: h.hex };
  });

  /**
   * The suggestion list below the caret: the engine's (arithmetic, words) or – embedded – the
   * one a provider of the page fills (design 028 E4). `items` are the rows on screen, entry
   * `top` first; `active` counts among all.
   */
  protected readonly completionBox = computed(() => {
    const f = this.frame();
    if (!f) return null;
    const c = f.completion;
    const e = c && c.items.length ? null : (this.ext?.list() ?? null);
    if ((!c || c.items.length === 0) && !e) return null;
    const line = e ? e.line : c!.line;
    const cell = e ? e.cell : c!.cell;
    // below the start of the word, so it stays put while typing (design 023 E14)
    const xy = this.caretXY();
    const pos = this.anchor(f, line, cell) ?? {
      x: this.textLeft() + xy.x,
      y: xy.y + this.metrics().lh,
    };
    const items = e
      ? e.items.map((it) => ({
          label: it.label,
          kind: it.kind,
          detail: it.detail || this.kindLabel(it.kind, true),
          badge: (it.kind[0] ?? '').toUpperCase(),
        }))
      : c!.items.map((it) => ({
          label: it.label,
          kind: it.kind as string,
          detail: this.kindLabel(it.kind),
          badge: '',
        }));
    const total = e ? e.total : items.length;
    // no room below: above the line
    const lh = this.metrics().lh;
    const height = items.length * lh + 8 + (e?.doc ? 3 * lh : 0);
    const above = pos.y + height > this.size().height && pos.y - lh - height >= 0;
    return {
      x: pos.x,
      top: above ? null : pos.y,
      bottom: above ? this.size().height - (pos.y - lh) : null,
      items,
      first: e ? e.top : 0,
      total,
      active: e ? e.active : Math.min(this.completionIndex(), items.length - 1),
      doc: e?.doc ?? '',
      external: !!e,
    };
  });

  /** Where something below cell `cell` of line `line` goes (the caret's row), `null` = not shown. */
  private anchor(f: Frame, line: number, cell: number): { x: number; y: number } | null {
    const l = f.lines.find((x) => x.line === line);
    if (!l) return null;
    const p = this.px(l, cell);
    const caret = this.caretXY();
    return {
      x: this.textLeft() + Math.max(0, p.x),
      y: (f.caretLine === line ? caret.y : this.lineY(l) + p.y) + this.metrics().lh,
    };
  }

  /** The name of an entry's kind; `own`: a kind of the page (no name of ours: empty). */
  protected kindLabel(kind: string, own = false): string {
    switch (kind) {
      case 'result':
        return this.texts.insertResult;
      case 'replace':
        return this.texts.replaceExpression;
      case 'rounded':
        return this.texts.rounded;
      case 'word':
        return this.texts.wordKind;
      case 'keyword':
        return this.texts.keywordKind;
      case 'snippet':
        return this.texts.snippetKind;
      default:
        return own ? '' : this.texts.hexadecimal;
    }
  }

  protected takeSuggestion(i: number, e?: MouseEvent): void {
    e?.preventDefault();
    if (this.completionBox()?.external) this.ext?.accept(i);
    else void this.send({ type: 'applyCompletion', index: i });
  }

  private registerCompletion(actions: ActionService): void {
    const step = (d: number) => {
      if (this.completionBox()?.external) return this.ext?.move(d);
      const n = this.frame()?.completion?.items.length ?? 0;
      if (n) this.completionIndex.update((i) => (Math.min(i, n - 1) + d + n) % n);
    };
    actions.registerAll(
      {
        'completion.next': { run: () => step(1) },
        'completion.prev': { run: () => step(-1) },
        'completion.accept': {
          run: () => this.takeSuggestion(this.completionBox()?.active ?? 0),
        },
        'completion.close': {
          run: () => {
            if (this.completionBox()?.external) this.ext?.close();
            else void this.send({ type: 'closeCompletion' });
          },
        },
      },
      this.destroyRef,
    );
  }

  private hintSpoken = '';
  private hintTimer: ReturnType<typeof setTimeout> | null = null;

  /** The hint for screen readers – after a moment of rest, once per text. */
  private speakHint(text: string): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (text !== this.hintSpoken) {
        this.hintSpoken = text;
        if (text) this.status.set(text);
      }
    }, 700);
  }

  /** Search matches and markers in the scrollbar (design 010 E3). */
  protected readonly overview = signal<number[]>([]);
  protected readonly overviewTicks = computed(() => {
    const o = this.overview();
    const b = this.vbar();
    if (!b || o.length === 0) return [];
    const out: { top: number; match: boolean; marker: boolean; deco: string | null }[] = [];
    o.forEach((bits, i) => {
      if (bits) {
        out.push({
          top: (i * b.track) / o.length,
          match: !!(bits & 1),
          marker: !!(bits & 2),
          // markers of the page (design 029): the worst one of the slice
          deco: bits & 4 ? 'error' : bits & 8 ? 'warning' : bits & 16 ? 'info' : null,
        });
      }
    });
    return out;
  });
  private overviewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.ext?.bind({ docId: () => this.docId(), enqueue: (fn) => this.enqueue(fn) });
    afterNextRender(() => {
      this.measureFont();
      const ro = new ResizeObserver(() => this.onResize());
      ro.observe(this.host.nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
      this.onResize();
      this.focus();
    });
    // a new session (tab switch): size + first frame
    effect(() => {
      this.docId();
      untracked(() => {
        this.frame.set(null);
        this.sendResize();
      });
    });
    // the gutter grows with the line count → fewer columns
    effect(() => {
      this.viewCols();
      untracked(() => this.sendResize());
    });
    effect(() => {
      if (this.refresh() > 0) untracked(() => void this.send({ type: 'frame' }));
    });
    // a new font or size: measure again (the resize effect above follows)
    effect(() => {
      const key = `${this.settings.settings().fontSize}/${this.settings.fontFamily()}`;
      untracked(() => {
        if (key && this.size().height > 0) setTimeout(() => this.measureFont());
      });
    });
    // the overview follows search, markers and edits – a little later (design 010 E3)
    effect(() => {
      const f = this.frame();
      const on = this.settings.settings().overview;
      const track = this.vbar()?.track ?? 0;
      const key =
        f && on && f.deco !== 0 && track > 0 ? `${f.info.revision}/${f.deco}/${track}` : '';
      untracked(() => this.overviewSoon(key, track));
    });
    // tab width and indentation for every session (design 009)
    effect(() => {
      this.docId();
      const s = this.settings.settings();
      const comma =
        s.decimalSeparator === 'comma' || (s.decimalSeparator === 'auto' && language() !== 'en');
      // a provider of the page asks while typing instead of the engine (design 028 E5)
      const external = !!this.ext?.on();
      untracked(
        () =>
          void this.send({
            type: 'configure',
            tabWidth: s.tabWidth,
            insertSpaces: s.indentWith !== 'tabs',
            detect: s.indentWith === 'auto',
            wrap: s.wordWrap,
            colors: s.colorSwatches,
            expandWeights: s.expandWeights,
            math: {
              hints: s.mathHints,
              suggest: s.mathSuggest,
              decimals: s.mathDecimals < 0 ? null : s.mathDecimals,
              comma,
            },
            words: { auto: s.wordSuggest && !external, keywords: s.keywordSuggest },
          }),
      );
    });
    // a playback pushes its frames (design 015 E9)
    effect(() => {
      const f = this.rec?.pushed();
      untracked(() => {
        if (f && f.info.id === this.docId()) this.show(f);
      });
    });
    this.destroyRef.onDestroy(() => this.stopDrag());
    // the editor actions run engine commands (design 004 E1)
    const actions = inject(ActionService);
    for (const def of ACTIONS) {
      const cmd = def.cmd;
      if (cmd) actions.register(def.id, { run: () => void this.send(cmd) }, this.destroyRef);
    }
    this.registerFind(actions);
    this.registerCompletion(actions);
    // the hint for screen readers (prompt 020)
    effect(() => {
      const tip = this.decoTip();
      const text = this.hintBox()?.text ?? (tip?.caret ? tip.text : '');
      untracked(() => this.speakHint(text));
    });
    this.destroyRef.onDestroy(() => {
      if (this.hintTimer) clearTimeout(this.hintTimer);
    });
  }

  // ---------------------------------------------------------------- find (design 006)

  private registerFind(actions: ActionService): void {
    const f = this.find;
    actions.registerAll(
      {
        'find.open': { run: () => this.openFind(false) },
        'find.replace': { run: () => this.openFind(true) },
        'find.next': { run: () => this.findStep(false) },
        'find.prev': { run: () => this.findStep(true) },
        'edit.escape': {
          run: () => {
            if (this.rec?.isPlaying(this.docId())) void this.rec.stopPlayback();
            else if (this.hintBox()) this.hiddenHint.set(this.hintKey(this.frame()));
            else if (f.open() || this.gotoOpen() || this.frame()?.search) this.closeFind();
            else void this.send({ type: 'singleCursor' });
          },
          enabled: () =>
            this.rec?.playback()?.docId === this.docId() ||
            f.open() ||
            this.gotoOpen() ||
            !!this.hintBox() ||
            !!this.frame()?.search ||
            !!this.frame()?.multi ||
            !!this.frame()?.snippet,
        },
        'goto.line': { run: () => this.gotoOpen.set(true) },
        'view.announcePosition': { run: () => this.announcePosition() },
        'view.language': { run: () => void this.chooseLanguage() },
        'file.lineEnding': { run: () => void this.chooseLineEnding() },
        'edit.copyHtml': { run: () => void this.copyHtml(false) },
        'edit.copyHtmlNumbers': { run: () => void this.copyHtml(true) },
      },
      this.destroyRef,
    );
    // an embedded text has no file to read again (design 025 E7)
    if (!this.embedded) {
      actions.register('file.encoding', { run: () => void this.chooseEncoding() }, this.destroyRef);
    }
  }

  private readonly picker = inject(PickService);

  /** "Change language…": the engine's grammars, plain text first. */
  private async chooseLanguage(): Promise<void> {
    const names = await this.api.listLanguages().catch((): string[] => []);
    const t = MENUS_TEXTS;
    const id = await this.picker.pick({
      title: t.language,
      placeholder: t.languagePlaceholder,
      options: [{ id: '', label: t.plainText }, ...names.map((n) => ({ id: n, label: n }))],
      current: this.frame()?.language ?? '',
    });
    if (id !== null) void this.send({ type: 'setLanguage', name: id || null });
    this.focus();
  }

  private readonly injector = inject(Injector);

  /** Status bar / palette: read again or convert in another encoding (design 010 E2). */
  private async chooseEncoding(): Promise<void> {
    const f = this.frame();
    if (!f) return;
    const names = await this.api.listEncodings().catch((): string[] => []);
    const enc = await this.picker.pick({
      title: this.texts.encoding,
      placeholder: this.texts.encodingPlaceholder,
      options: names.map((n) => ({ id: n, label: n })),
      current: f.info.encoding,
    });
    if (enc) await this.injector.get(DocumentsStore).changeEncoding(f.info.id, enc);
    this.focus();
  }

  /** Converts every line break (one undo step). */
  private async chooseLineEnding(): Promise<void> {
    const f = this.frame();
    if (!f) return;
    const t = this.texts;
    const le = await this.picker.pick({
      title: t.lineEndings,
      placeholder: t.lineEndingsPlaceholder,
      options: [
        { id: 'lf', label: t.lf },
        { id: 'crlf', label: t.crlf },
        { id: 'cr', label: t.cr },
      ],
      current: f.info.mixedLineEndings ? '' : f.info.lineEnding,
    });
    if (le) void this.send({ type: 'setLineEnding', lineEnding: le as LineEnding });
    this.focus();
  }

  private readonly probes = viewChild<ElementRef<HTMLElement>>('probes');

  /** "Copy as HTML": the colours of the view go along as inline styles (design 010 E5). */
  private async copyHtml(lineNumbers: boolean): Promise<void> {
    const box = this.probes()?.nativeElement;
    const css = (el: Element) => {
      const c = getComputedStyle(el);
      const parts = [`color:${c.color}`];
      if (c.fontStyle && c.fontStyle !== 'normal') parts.push(`font-style:${c.fontStyle}`);
      if (Number(c.fontWeight) >= 600) parts.push(`font-weight:${c.fontWeight}`);
      return parts.join(';');
    };
    const styles = box ? Array.from(box.children, (el) => css(el)) : [];
    const host = getComputedStyle(this.host.nativeElement);
    const base = [
      `color:${host.color}`,
      `background:${host.backgroundColor}`,
      `font-family:${host.fontFamily.replace(/"/g, "'")}`,
      `font-size:${host.fontSize}`,
      'padding:8px',
    ].join(';');
    // the tokens of this view: the embedded editor has them on its host, not on <html>
    const gutter = `color:${host.getPropertyValue('--ed-gutter-text').trim() || 'gray'}`;
    // marked words keep their colour; the engine makes them solid for e-mail (design 019)
    const mbox = this.markerProbes()?.nativeElement;
    const markers = mbox
      ? Array.from(mbox.children, (el) => getComputedStyle(el).backgroundColor)
      : [];
    const background = host.backgroundColor;
    await this.send({ type: 'copyHtml', lineNumbers, styles, base, gutter, markers, background });
    if (!this.frame()?.notice) this.status.set(this.texts.copiedHtml);
  }

  /** Style classes of the highlighter (`highlight::CLASSES`) – probes for "copy as HTML". */
  protected readonly styleIds = Array.from({ length: 26 }, (_, i) => i);
  /** The ten marker colours – probes for "copy as HTML" (design 019). */
  protected readonly markerIds = Array.from({ length: 10 }, (_, i) => i);
  private readonly markerProbes = viewChild<ElementRef<HTMLElement>>('markerProbes');

  private openFind(replace: boolean): void {
    const f = this.find;
    const sel = this.frame()?.selectionText;
    if (sel) f.pattern.set(sel);
    f.open.set(true);
    if (replace) f.replaceOpen.set(true);
    f.focusRequest.update((n) => n + 1);
    if (f.pattern()) this.runFind({ backwards: false, incremental: true });
  }

  private findStep(backwards: boolean): void {
    if (!this.find.pattern()) {
      this.openFind(false);
      return;
    }
    this.find.remember();
    this.runFind({ backwards });
  }

  protected runFind(o: { backwards: boolean; incremental?: boolean }): void {
    const query = this.find.query();
    if (!query.pattern) {
      this.findCount.set('');
      this.findInvalid.set(false);
      void this.send({ type: 'clearSearch' });
      return;
    }
    void this.send({ type: 'find', query, backwards: o.backwards, incremental: !!o.incremental });
    this.countSoon();
  }

  protected onReplace(all: boolean): void {
    const query = this.find.query();
    if (!query.pattern) return;
    this.find.remember();
    this.find.rememberReplacement();
    const replacement = this.find.replacement();
    void this.send(
      all ? { type: 'replaceAll', query, replacement } : { type: 'replace', query, replacement },
    );
    this.countSoon();
  }

  protected closeFind(): void {
    this.find.open.set(false);
    this.gotoOpen.set(false);
    this.findCount.set('');
    void this.send({ type: 'clearSearch' });
    this.focus();
  }

  protected onGoto(p: { line: number; ch: number }): void {
    this.gotoOpen.set(false);
    void this.send({ type: 'goTo', line: p.line, ch: p.ch });
    this.focus();
  }

  protected closeGoto(): void {
    this.gotoOpen.set(false);
    this.focus();
  }

  /** Counting runs on a snapshot in Rust; after the find command has selected its match. */
  private countSoon(): void {
    if (this.countTimer) clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => {
      const id = this.docId();
      const query = this.find.query();
      void this.chain.then(async () => {
        try {
          const c = await this.api.countMatches(id, query);
          this.findInvalid.set(false);
          this.findCount.set(
            c.total === 0 ? FIND_TEXTS.noMatch : FIND_TEXTS.count(c.current, c.total),
          );
        } catch (e) {
          const err = toFsError(e);
          if (err.code === 'invalid_search') {
            this.findInvalid.set(true);
            this.findCount.set(FIND_TEXTS.invalid);
          } else if (err.code !== 'cancelled') {
            this.findCount.set('');
          }
        }
      });
    }, 120);
  }

  focus(): void {
    this.input().nativeElement.focus({ preventScroll: true });
  }

  /** Resolves when the commands sent so far are done. */
  idle(): Promise<unknown> {
    return this.chain;
  }

  /**
   * Runs `fn` in the view's command order (after the commands sent so before) and draws again –
   * e.g. replacing the whole text from outside (design 025 E9).
   */
  enqueue(fn: () => Promise<unknown>): Promise<unknown> {
    this.clipboard?.forget?.();
    this.chain = this.chain.then(fn).catch(() => undefined);
    return this.chain.then(() => this.send({ type: 'frame' }));
  }

  /** Runs a command from outside (menus, actions in prompt 005). */
  run(cmd: Command): Promise<unknown> {
    return this.send(cmd);
  }

  // ---------------------------------------------------------------- rendering helpers

  /** Horizontal scroll of a line: wrapped lines never scroll sideways (design 010 E4). */
  private offset(line: FrameLine | undefined): number {
    const f = this.frame();
    if (!f) return 0;
    return f.wrap && line && !line.long ? 0 : f.left;
  }

  /** Row of a cell in a (wrapped) line. */
  private rowOf(line: FrameLine, cell: number): number {
    let r = 0;
    while (r < line.wraps.length && line.wraps[r] <= cell) r++;
    return r;
  }

  /** Position of a cell within its line box (x, and y of its row). */
  protected px(line: FrameLine, cell: number): { x: number; y: number } {
    const { cw, lh } = this.metrics();
    const r = this.rowOf(line, cell);
    const start = r ? line.wraps[r - 1] : 0;
    return { x: (cell - start - this.offset(line)) * cw, y: r * lh };
  }

  /** A cell range `[a, b)` as boxes, one per row. */
  protected segs(line: FrameLine, a: number, b: number): { x: number; y: number; w: number }[] {
    const cw = this.metrics().cw;
    const out: { x: number; y: number; w: number }[] = [];
    let from = a;
    while (from < b) {
      const r = this.rowOf(line, from);
      const end = Math.min(b, r < line.wraps.length ? line.wraps[r] : b);
      const p = this.px(line, from);
      out.push({ x: p.x, y: p.y, w: (end - from) * cw });
      from = end;
    }
    return out;
  }

  protected lineY(line: FrameLine): number {
    return line.row * this.metrics().lh;
  }

  protected lineHeight(line: FrameLine): number {
    return (line.wraps.length + 1) * this.metrics().lh;
  }

  /** Where caret `i` is drawn. */
  protected caretPx(i: number): { x: number; y: number } {
    const f = this.frame();
    const xy = f?.caretXy[i];
    if (!f || !xy) return { x: 0, y: 0 };
    const line = f.lines.find((l) => l.line === f.carets[i].line);
    const { cw, lh } = this.metrics();
    return { x: (xy.x - this.offset(line)) * cw, y: xy.row * lh };
  }

  protected isCurrent(line: FrameLine): boolean {
    const f = this.frame();
    return !!f && f.selChars === 0 && f.carets.some((c) => c.line === line.line);
  }

  private overviewKey = '';

  private overviewSoon(key: string, track: number): void {
    if (key === this.overviewKey) return;
    this.overviewKey = key;
    if (this.overviewTimer) clearTimeout(this.overviewTimer);
    if (!key) {
      this.overview.set([]);
      return;
    }
    const id = this.docId();
    this.overviewTimer = setTimeout(() => {
      this.api
        .overview(id, Math.max(1, Math.floor(track / 3)))
        .then((o) => {
          if (id === this.docId() && key === this.overviewKey) this.overview.set(o);
        })
        .catch(() => undefined);
    }, 300);
  }

  /** Wide characters are drawn one by one in boxes of two cells. */
  protected wideChars(run: Run): string[] {
    return Array.from(run.text);
  }

  // ---------------------------------------------------------------- command plumbing

  private send(cmd: Command): Promise<unknown> {
    // the input field is written again when the last command on its way is answered: a frame
    // in between is older than what was typed since (design 040)
    this.pending += 1;
    const done = this.queue(cmd);
    if (!VIEW_ONLY_COMMANDS.has(cmd.type)) {
      this.clipboard?.forget?.();
      this.prepareAgain();
    }
    void done.finally(() => {
      this.pending -= 1;
      this.syncField();
    });
    return done;
  }

  private queue(cmd: Command): Promise<unknown> {
    const id = this.docId();
    // a playback types here: only the view may change (design 015 E10)
    if (this.rec?.isPlaying(id) && !VIEW_ONLY_COMMANDS.has(cmd.type)) return this.chain;
    // in a browser the page's clipboard comes in and goes out here (design 025 E6)
    if (this.clipboard && cmd.type === 'paste') {
      const clip = this.clipboard;
      this.chain = this.chain.then(async () => {
        const text = await clip.read();
        if (text) await this.runNow(id, { type: 'insert', text });
      });
      return this.chain;
    }
    const ext = this.ext?.on() ? this.ext : null;
    if (ext && cmd.type === 'complete' && !this.frame()?.hint) {
      // "show suggestions" asks the page's provider; arithmetic at the caret stays the engine's
      ext.invoke();
      return this.chain;
    }
    if (ext && cmd.type === 'indent' && !this.frame()?.snippet) {
      // Tab behind a snippet prefix expands it (design 030 E6), else it is a tab
      this.chain = this.chain.then(async () =>
        this.runNow(id, (await ext.tabCommand().catch(() => null)) ?? cmd),
      );
      return this.chain;
    }
    this.chain = this.chain.then(() => this.runNow(id, cmd));
    if (this.clipboard && COPIES.has(cmd.type)) {
      const written = this.clipboard.write(id, cmd.type === 'copyHtml', this.chain);
      void written.then((ok) => {
        if (!ok) this.status.set(this.texts.copyRefused);
      });
    }
    return this.chain;
  }

  private async runNow(id: number, cmd: Command): Promise<void> {
    try {
      const f = await this.api.command(id, cmd);
      if (id === this.docId()) {
        this.show(f);
        this.ext?.after(cmd);
      }
    } catch (e) {
      this.status.set(describeFsError(toFsError(e)));
    }
  }

  /** Draws a frame – unless a newer one is already shown (playback and commands interleave). */
  private show(f: Frame): void {
    const cur = this.frame();
    if (cur && cur.info.id === f.info.id && f.seq < cur.seq) return;
    // a new suggestion list starts at its first entry
    if (!f.completion || !cur?.completion || cur.completion.line !== f.completion.line) {
      this.completionIndex.set(0);
    } else if (JSON.stringify(cur.completion.items) !== JSON.stringify(f.completion.items)) {
      this.completionIndex.set(0);
    }
    this.frame.set(f);
    this.syncField();
    this.announceCursors(f);
    this.frameChange.emit(f);
    if (f.approxHighlight) this.refreshSoon();
    if (f.notice) this.onNotice(f.notice);
  }

  private cursorsSaid = 1;

  /** Several cursors have no line to mirror: their number is said when it changes (040). */
  private announceCursors(f: Frame): void {
    const n = f.mirror ? 1 : Math.max(2, f.carets.length);
    if (n !== this.cursorsSaid) {
      this.cursorsSaid = n;
      this.status.set(n > 1 ? this.texts.cursors(n) : this.texts.oneCursor);
    }
  }

  /** `view.announcePosition`: line, column and selection for the screen reader (040). */
  private announcePosition(): void {
    const f = this.frame();
    if (!f) return;
    const t = this.texts;
    const parts = [t.caretAt(f.caretLine + 1, f.caretCh + 1)];
    if (f.carets.length > 1) parts.push(t.cursors(f.carets.length));
    if (f.selChars > 0) parts.push(t.selected(f.selChars, f.selLines));
    const text = parts.join(', ');
    // the same words again are said again
    this.status.set(this.status() === text ? `${text}\u200b` : text);
  }

  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  /** Approximate highlighting: ask again until the background parse has caught up. */
  private refreshSoon(): void {
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.send({ type: 'frame' });
    }, 250);
  }

  private onNotice(notice: string): void {
    if (notice.startsWith('replaced:')) {
      this.status.set(FIND_TEXTS.replaced(Number(notice.slice(9))));
    } else if (notice === 'no_match') {
      this.findCount.set(FIND_TEXTS.noMatch);
      this.status.set(FIND_TEXTS.noMatch);
    } else if (notice.startsWith('trimmed:')) {
      this.status.set(this.texts.trimmed(Number(notice.slice(8))));
    } else if (notice === 'invalid_search') {
      this.findInvalid.set(true);
      this.findCount.set(FIND_TEXTS.invalid);
    } else {
      this.status.set(noticeText(notice));
    }
  }

  /** Scroll and drag events come faster than frames: one command per animation frame. */
  private schedule(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      if (this.pendingScroll) {
        const s = this.pendingScroll;
        this.pendingScroll = null;
        void this.send({ type: 'scroll', lines: s.lines, cells: s.cells });
      }
      if (this.pendingDrag) {
        const d = this.pendingDrag;
        this.pendingDrag = null;
        void this.send({ type: 'drag', line: d.line, cell: d.cell, column: d.column });
      }
    });
  }

  private measureFont(): void {
    const el = this.measure().nativeElement;
    const rect = el.getBoundingClientRect();
    const cw = rect.width / 64 || 8;
    const fontSize = parseFloat(getComputedStyle(el).fontSize) || 14;
    this.metrics.set({ cw, lh: Math.round(fontSize * 1.55) });
  }

  private onResize(): void {
    const r = this.host.nativeElement.getBoundingClientRect();
    this.size.set({ width: r.width, height: r.height });
  }

  private sendResize(): void {
    if (this.size().height === 0) return;
    void this.send({ type: 'resize', lines: this.viewLines(), cols: this.viewCols() });
  }

  // ---------------------------------------------------------------- keyboard & text input

  /**
   * The input field holds the line of the caret (design 040): a screen reader reads line, word
   * and character there with its own means, a braille display shows it. What the field held
   * after the last frame or the last input:
   */
  private fieldText = '';
  private fieldSel: [number, number] = [0, 0];
  private fieldMirror: { line: number; start: number } | null = null;
  /** Commands on their way: the field is written again when the last one is answered. */
  private pending = 0;

  /** Writes the caret's line and the selection into the field – only what differs. */
  private syncField(): void {
    if (this.composing() || this.pending > 0) return;
    const el = this.input().nativeElement;
    const m = this.frame()?.mirror ?? null;
    const text = m?.text ?? '';
    if (el.value !== text) el.value = text;
    // (what the field gives back is what the next input is compared with)
    this.fieldText = el.value;
    this.fieldMirror = m && { line: m.line, start: m.start };
    const [from, to] = m ? [Math.min(m.anchor, m.head), Math.max(m.anchor, m.head)] : [0, 0];
    this.fieldSel = [from, to];
    // a selection is set only in the focused field: elsewhere it could take the focus
    if (!this.focused()) return;
    const dir = m && m.head < m.anchor ? 'backward' : 'forward';
    if (
      el.selectionStart !== from ||
      el.selectionEnd !== to ||
      (from !== to && el.selectionDirection !== dir)
    ) {
      el.setSelectionRange(from, to, dir);
    }
  }

  protected onFocus(): void {
    this.focused.set(true);
    this.syncField();
  }

  /** The selection right before the field changes (dictation and the like may have moved it). */
  protected onBeforeInput(): void {
    if (this.composing()) return;
    const el = this.input().nativeElement;
    // only what we know of: a selection we did not set would not be the engine's
    if (el.value === this.fieldText) this.fieldSel = [el.selectionStart, el.selectionEnd];
  }

  /**
   * Something was typed, dictated or replaced in the field: what changed becomes a command of
   * the engine (`field-input.ts`); the frame that answers writes the field again.
   */
  protected onInput(): void {
    if (this.composing()) return;
    const el = this.input().nativeElement;
    const was = this.fieldText;
    const sel = this.fieldSel;
    const after: [number, number] = [el.selectionStart, el.selectionEnd];
    const edit = fieldEdit(was, el.value, sel, after);
    this.fieldText = el.value;
    this.fieldSel = after;
    if (!edit) return;
    const cmd = inputCommand(edit, was, sel, this.fieldMirror);
    if (cmd) void this.send(cmd);
    else this.syncField();
  }

  /**
   * A composition (IME, dead keys) starts in an empty field, as it always did here: the field
   * shows itself at the caret with what is being composed, and nothing else.
   */
  protected onCompositionStart(): void {
    this.composing.set(true);
    const el = this.input().nativeElement;
    el.value = '';
    this.fieldText = '';
    this.fieldSel = [0, 0];
    this.fieldMirror = null;
  }

  protected onCompositionEnd(e: CompositionEvent): void {
    this.composing.set(false);
    const el = this.input().nativeElement;
    el.value = '';
    this.fieldText = '';
    this.fieldSel = [0, 0];
    this.fieldMirror = null;
    if (e.data) void this.send({ type: 'type', text: e.data });
    else this.syncField();
  }

  /** Paste from a context menu: the text comes with the event. */
  protected onPaste(e: ClipboardEvent): void {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain');
    if (text) void this.send({ type: 'insert', text });
  }

  protected onClipboard(e: ClipboardEvent, cut: boolean): void {
    e.preventDefault();
    if (this.clipboard?.fill?.(this.docId(), e)) {
      // the browser has the text already; what is left of a cut is taking it away
      if (cut) void this.enqueue(() => this.api.command(this.docId(), { type: 'cut' }));
      return;
    }
    void this.send({ type: cut ? 'cut' : 'copy' });
  }

  /** Mod is down: more shortcuts may follow (select all, then copy). */
  private modHeld = false;

  /** Mod went down: a copy may follow (see `ClipboardBridge.prepare`). */
  protected onKeyDown(e: KeyboardEvent): void {
    this.onModifiers(e);
    if ((e.key === 'Control' || e.key === 'Meta') && !e.repeat) this.prepareCopy();
  }

  protected onModifiers(e: KeyboardEvent): void {
    this.modHeld = e.ctrlKey || e.metaKey;
  }

  protected onBlur(): void {
    this.focused.set(false);
    this.modHeld = false;
  }

  /** After a command that changed text or selection while Mod stays down. */
  private prepareAgain(): void {
    if (!this.modHeld || !this.clipboard?.prepare) return;
    const chain = this.chain;
    void chain.then(() => {
      if (this.modHeld && chain === this.chain) this.prepareCopy();
    });
  }

  protected prepareCopy(): void {
    if ((this.frame()?.selChars ?? 0) > MAX_PREPARED) return;
    this.clipboard?.prepare?.(this.docId(), this.chain);
  }

  // ---------------------------------------------------------------- mouse

  /** A point as the engine wants it: top + rows down, cell (in the row when wrapped). */
  private pointAt(clientX: number, clientY: number): { line: number; cell: number } {
    const r = this.host.nativeElement.getBoundingClientRect();
    const f = this.frame();
    const { cw, lh } = this.metrics();
    const rows = (clientY - r.top) / lh;
    const at = f?.lines.find((l) => rows >= l.row && rows < l.row + l.wraps.length + 1);
    return {
      line: (f?.top ?? 0) + rows,
      cell: this.offset(at ?? f?.lines.at(-1)) + (clientX - r.left - this.textLeft()) / cw,
    };
  }

  protected onTextMousedown(e: MouseEvent, gutter = false): void {
    if (e.button !== 0) return;
    e.preventDefault();
    this.focus();
    const p = this.pointAt(e.clientX, e.clientY);
    const count = gutter ? 3 : clickCount(e.detail);
    void this.send({
      type: 'click',
      line: p.line,
      cell: p.cell,
      count,
      extend: e.shiftKey,
      add: e.altKey && !gutter,
    });
    this.startDrag(e);
  }

  private startDrag(e: MouseEvent): void {
    this.stopDrag();
    this.dragging = { x: e.clientX, y: e.clientY, column: e.altKey };
    const move = (ev: MouseEvent) => {
      if (!this.dragging) return;
      this.dragging.x = ev.clientX;
      this.dragging.y = ev.clientY;
      this.dragging.column = ev.altKey;
      this.queueDrag();
    };
    const up = () => {
      this.stopDrag();
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    // outside the text: keep extending (and scrolling) while the mouse stays there
    this.dragging.autoscroll = setInterval(() => {
      const d = this.dragging;
      if (!d) return;
      const r = this.host.nativeElement.getBoundingClientRect();
      if (d.y < r.top || d.y > r.bottom || d.x < r.left + this.textLeft() || d.x > r.right) {
        this.queueDrag();
      }
    }, 50);
  }

  private queueDrag(): void {
    if (!this.dragging) return;
    this.pendingDrag = {
      ...this.pointAt(this.dragging.x, this.dragging.y),
      column: this.dragging.column,
    };
    this.schedule();
  }

  private stopDrag(): void {
    if (this.dragging?.autoscroll) clearInterval(this.dragging.autoscroll);
    this.dragging = null;
  }

  protected onWheel(e: WheelEvent): void {
    e.preventDefault();
    // the wheel over a long list of the page's suggestions scrolls the list (design 028 E4)
    if (this.completionBox()?.external) {
      if ((e.target as Element | null)?.closest?.('.completion')) {
        this.ext?.scroll(Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / 40)));
        return;
      }
      this.ext?.close();
    }
    // scrolling closes the hint and the suggestions (prompt 020)
    this.hiddenHint.set(this.hintKey(this.frame()));
    if (this.frame()?.completion) void this.send({ type: 'closeCompletion' });
    const { cw, lh } = this.metrics();
    const unit = e.deltaMode === 1 ? lh : e.deltaMode === 2 ? this.size().height : 1;
    let dx = e.deltaX * unit;
    let dy = e.deltaY * unit;
    if (e.shiftKey && dx === 0) {
      dx = dy;
      dy = 0;
    }
    const s = this.pendingScroll ?? { lines: 0, cells: 0 };
    s.lines += dy / lh;
    s.cells += dx / cw;
    this.pendingScroll = s;
    this.schedule();
  }

  // ---------------------------------------------------------------- scrollbars

  protected onThumbDown(e: MouseEvent, vertical: boolean): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const bar = vertical ? this.vbar() : this.hbar();
    const f = this.frame();
    if (!bar || !f) return;
    const start = vertical ? e.clientY : e.clientX;
    const startValue = vertical ? f.top : f.left;
    const perPx = bar.range / Math.max(1, bar.track - bar.thumb);
    const move = (ev: MouseEvent) => {
      const v = startValue + ((vertical ? ev.clientY : ev.clientX) - start) * perPx;
      void this.send(vertical ? { type: 'scrollTo', top: v } : { type: 'scrollTo', left: v });
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      this.focus();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  /** A click on the track jumps there. */
  protected onTrackDown(e: MouseEvent, vertical: boolean): void {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    const bar = vertical ? this.vbar() : this.hbar();
    if (!bar) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = (vertical ? e.clientY - r.top : e.clientX - r.left) - bar.thumb / 2;
    const v = (px / Math.max(1, bar.track - bar.thumb)) * bar.range;
    void this.send(vertical ? { type: 'scrollTo', top: v } : { type: 'scrollTo', left: v });
    this.focus();
  }
}
