/**
 * Mirror of Rust `ed_core::document::model` and `ed_core::editor::model` (designs 002, 003).
 * Rust is the editor engine – the UI sends commands and draws frames (design 002 E13).
 */

export interface Pos {
  line: number;
  ch: number;
}

/** A selection; `anchor` = `head` is a caret (Rust `Sel`). */
export interface Sel {
  anchor: Pos;
  head: Pos;
}

export type LineEnding = 'lf' | 'crlf' | 'cr';

export interface DocInfo {
  id: number;
  path: string | null;
  name: string;
  encoding: string;
  bom: boolean;
  lineEnding: LineEnding;
  mixedLineEndings: boolean;
  decodeErrors: boolean;
  /**
   * The encoding would write this text with other bytes than the file has, also where nothing
   * was changed (design 035 E9) – saving asks first.
   */
  inexactEncoding: boolean;
  lineCount: number;
  charCount: number;
  fileSize: number;
  revision: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** Did the file change on disk? (`disk_state`, design 004 E6) */
export interface DiskState {
  changed: boolean;
  missing: boolean;
}

export type LoadEvent =
  | { kind: 'progress'; loaded: number; total: number }
  /** The file holds NUL bytes and was opened as text all the same (design 032 E2). */
  | { kind: 'nulBytes' };

/**
 * What the user decided about a file (Rust `LoadOptions`, design 032 E5): read it in this
 * encoding without guessing, or as text although it does not look like text.
 */
export interface OpenHow {
  encoding?: string;
  asText?: boolean;
}

/**
 * The line of the caret as the input field holds it (Rust `Mirror`, design 040): at most 1000
 * characters – of a long line the window around the caret.
 */
export interface Mirror {
  /** 0-based line of the caret. */
  line: number;
  /** The character of the line `text` starts at. */
  start: number;
  text: string;
  /** The selection inside `text` in UTF-16 units: where it began and where the caret is. */
  anchor: number;
  head: number;
}

/**
 * What a look at the file of a document found (Rust `Refresh`, design 038 A): nothing; the
 * file grew and its new end is in the document now (not an edit); it changed in another way –
 * reload it, or ask when the document is changed; or it is gone.
 */
export interface Refresh {
  kind: 'unchanged' | 'appended' | 'rewritten' | 'missing';
  info: DocInfo;
}

export interface SaveRequest {
  path?: string;
  encoding?: string;
  bom?: boolean;
  /** Overwrite although the file changed on disk (the user said so). */
  force?: boolean;
}

export type Motion =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'wordLeft'
  | 'wordRight'
  | 'lineStart'
  | 'lineEnd'
  | 'pageUp'
  | 'pageDown'
  | 'docStart'
  | 'docEnd';

/** Commands of the editor session (`ed_core::editor::model::Command`, tag `type`). */
export type Command =
  | { type: 'frame' }
  | { type: 'resize'; lines: number; cols: number }
  | {
      type: 'configure';
      tabWidth?: number;
      insertSpaces?: boolean;
      detect?: boolean;
      wrap?: boolean;
      colors?: boolean;
      expandWeights?: Record<string, number>;
      math?: MathConfig;
      words?: WordConfig;
    }
  | { type: 'setLineEnding'; lineEnding: LineEnding }
  | {
      type: 'copyHtml';
      lineNumbers: boolean;
      styles: string[];
      base: string;
      gutter: string;
      /** CSS colours of the ten markers and the editor background (design 019). */
      markers?: string[];
      background?: string;
    }
  | { type: 'scroll'; lines: number; cells: number }
  | { type: 'scrollTo'; top?: number; left?: number }
  | { type: 'move'; to: Motion; select?: boolean }
  | { type: 'selectAll' }
  | { type: 'goTo'; line: number; ch: number; select?: boolean }
  | {
      type: 'click';
      line: number;
      cell: number;
      count?: number;
      extend?: boolean;
      add?: boolean;
    }
  | { type: 'drag'; line: number; cell: number; column?: boolean }
  | { type: 'type'; text: string }
  | { type: 'insert'; text: string }
  | { type: 'newline' }
  | { type: 'backspace' }
  | { type: 'delete' }
  | { type: 'deleteWordLeft' }
  | { type: 'deleteWordRight' }
  | { type: 'indent' }
  | { type: 'outdent' }
  | { type: 'toggleOverwrite' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'copy' }
  | { type: 'cut' }
  | { type: 'paste' }
  | { type: 'find'; query: Query; backwards?: boolean; incremental?: boolean }
  | { type: 'clearSearch' }
  | { type: 'replace'; query: Query; replacement: string }
  | { type: 'replaceAll'; query: Query; replacement: string }
  | { type: 'sortLines'; options: SortOptions }
  | { type: 'changeCase'; to: CaseChange }
  | { type: 'duplicateLines' }
  | { type: 'deleteLines' }
  | { type: 'moveLines'; up: boolean }
  | { type: 'joinLines' }
  | { type: 'trimTrailingWhitespace' }
  | { type: 'convertIndentation'; spaces: boolean }
  | { type: 'blockMove'; dx: number; dy: number }
  | { type: 'addNextOccurrence' }
  | { type: 'singleCursor' }
  | { type: 'toggleMarker' }
  | { type: 'clearMarkers' }
  | { type: 'setLanguage'; name: string | null }
  /** One cursor per entry, the last one primary (design 015 E2). */
  | { type: 'select'; sels: Sel[] }
  | { type: 'convertColor' }
  | { type: 'setMarker'; colour: number }
  | { type: 'markerStep'; backwards?: boolean }
  | { type: 'setMarkers'; words: (string | null)[] }
  /** Arithmetic at the caret (prompt 020). */
  | { type: 'complete' }
  | { type: 'applyCompletion'; index: number }
  | { type: 'closeCompletion' }
  | { type: 'evaluate' }
  | { type: 'copyResult' }
  /** Read-only (design 025 E1): edits fail with `read_only`. */
  | { type: 'setReadOnly'; readOnly: boolean }
  /**
   * Formats JSON or XML – with `minify` takes out the white space between its tokens (design
   * 039): every selection on its own, the whole document without one. Only white space
   * changes. Notices: `invalid_json:line:col`, `invalid_xml:line:col`, `format_unknown`,
   * `format_too_large`.
   */
  | { type: 'reformat'; minify?: boolean }
  /** Follow the end of the file (design 038 B): read-only while it follows, caret at the end. */
  | { type: 'setFollow'; follow: boolean }
  /** Markers of the page (design 029): replace an owner's, remove them, step through them. */
  | { type: 'setDecorations'; owner: string; items: DecoSpec[] }
  | { type: 'clearDecorations'; owner?: string | null }
  | { type: 'decorationStep'; backwards?: boolean; owner?: string | null }
  /** A snippet with placeholders in place of `from..to` (default: the selection; design 030). */
  | { type: 'insertSnippet'; template: string; from?: Pos; to?: Pos; vars?: Record<string, string> }
  /** One undo step; cursors keep their place in the text, `caret`: one caret behind (027 E3). */
  | { type: 'replaceRange'; from: Pos; to: Pos; text: string; caret?: boolean }
  /** Comments the lines of the cursors out or in again (prompt 031). */
  | { type: 'toggleComment' }
  /** Line comment marks from outside; `null` = those of the language (prompt 031 E7). */
  | { type: 'setLineComment'; marks: string[] | null };

/** One marker of the page (`deco::DecoSpec`, design 029); positions 0-based. */
export interface DecoSpec {
  from: Pos;
  to: Pos;
  /** `error`, `warning`, `info`, `hint` – or a class of the page's own. */
  severity?: string | null;
  message?: string | null;
  /** A symbol in the gutter: empty = a dot, else this text; `null` = none. */
  gutter?: string | null;
  /** Tint the lines it covers. */
  line?: boolean;
  onEdit?: 'track' | 'remove';
}

/** A marker where it is now (`deco::DecoInfo`). */
export interface DecoInfo {
  owner: string;
  /** Index in the list its owner set. */
  index: number;
  severity: string;
  message: string | null;
  gutter: string | null;
  line: boolean;
  from: Pos;
  to: Pos;
}

/** Settings of the word completion (`model::WordConfig`, prompt 023). */
export interface WordConfig {
  /** Open the list while typing (from two characters). */
  auto: boolean;
  /** Offer the words of the language's lexicon. */
  keywords: boolean;
}

/** Settings of the arithmetic (`model::MathConfig`, prompt 020). */
export interface MathConfig {
  hints: boolean;
  suggest: boolean;
  /** Fixed decimal places, `null` = as needed. */
  decimals: number | null;
  comma: boolean;
}

/** The arithmetic hint at the caret (`model::MathHint`). */
export interface MathHint {
  line: number;
  /** Cell where the expression starts. */
  cell: number;
  expr: string;
  /** `null` = not defined (division by zero …). */
  result: string | null;
  hex: string | null;
}

export interface CompletionItem {
  kind: 'result' | 'replace' | 'rounded' | 'hex' | 'word' | 'keyword';
  label: string;
}

/** The open suggestion list (`model::Completion`). */
export interface Completion {
  line: number;
  /** Cell the list hangs below: the start of the word (prompt 023), else the caret. */
  cell: number;
  items: CompletionItem[];
}

/** A search (`ed_core::search::Query`, design 006). */
export interface Query {
  pattern: string;
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

/** `count_matches`: all matches and the number of the selected one (0 = none). */
export interface MatchCount {
  total: number;
  current: number;
}

export interface SortOptions {
  descending?: boolean;
  mode?: 'natural' | 'text' | 'numeric';
  ignoreCase?: boolean;
  unique?: boolean;
}

export type CaseChange = 'upper' | 'lower' | 'title' | 'toggle';

export type RunKind = 'text' | 'wide' | 'tab' | 'ctrl';

export interface Run {
  /** First cell, absolute in the line. */
  cell: number;
  width: number;
  kind: RunKind;
  text: string;
  /** Style class, index into {@link STYLE_CLASSES} (0 = plain). */
  style: number;
}

/** Mirror of Rust `highlight::CLASSES` (design 008). */
export const STYLE_CLASSES = [
  '',
  'comment',
  'string',
  'keyword',
  'number',
  'constant',
  'type',
  'function',
  'tag',
  'attribute',
  'variable',
  'operator',
  'punct',
  'heading',
  'bold',
  'italic',
  'code',
  'link',
  'invalid',
  'inserted',
  'deleted',
  'changed',
  'log-error',
  'log-warning',
  'log-info',
  'log-debug',
] as const;

export interface FrameLine {
  line: number;
  runs: Run[];
  /** Selected cell ranges `[from, to)`. */
  sel: [number, number][];
  selEol: boolean;
  width: number;
  long: boolean;
  /** Search matches `[from, to, kind]` in cells; kind 1 = the selected one. */
  marks: [number, number, number][];
  /** Marked words `[from, to, colour 0…9]` in cells. */
  markers: [number, number, number][];
  /** Width of the leading whitespace in cells; blank lines: the line above's. */
  indent: number;
  /** Rows from the top of the view to this line (negative: partly scrolled away). */
  row: number;
  /** Soft wrap: first cells of the rows after the first. */
  wraps: number[];
  /** Colour values `[from, to, rgba]`: characters, colour 0xRRGGBBAA (design 018). */
  colors: [number, number, number][];
  /** Markers of the page `[from, to, index into Frame.decos]` in cells (design 029). */
  decos: [number, number, number][];
}

/** Where a caret is drawn: rows from the view top, cell within its row. */
export interface CaretXY {
  row: number;
  x: number;
}

export interface CaretPos {
  line: number;
  cell: number;
}

export interface Frame {
  seq: number;
  info: DocInfo;
  top: number;
  left: number;
  firstLine: number;
  lines: FrameLine[];
  maxWidth: number;
  carets: CaretPos[];
  /** Where each caret is drawn (same order). */
  caretXy: CaretXY[];
  /** Index of the primary caret. */
  primary: number;
  caretLine: number;
  caretCh: number;
  /** Where the primary selection started (the caret when nothing is selected, design 027 E4). */
  anchorLine: number;
  anchorCh: number;
  selChars: number;
  selLines: number;
  overwrite: boolean;
  tabWidth: number;
  insertSpaces: boolean;
  notice: string | null;
  search: boolean;
  /** More than one cursor. */
  multi: boolean;
  /** Language of the highlighting, `null` = plain text. */
  language: string | null;
  /** The highlighting of the view is approximate (far jump; exact soon). */
  approxHighlight: boolean;
  selectionText: string | null;
  /** Soft wrap is on. */
  wrap: boolean;
  /** Changes with search and markers (the overview asks again). */
  deco: number;
  /** The gutter shows colour swatches (stays once a colour showed, design 018). */
  colorColumn: boolean;
  /** Colour value at the primary caret, `#rrggbb[aa]`. */
  caretColor: string | null;
  /** Marked words by colour (session file, design 019). */
  markerWords: (string | null)[];
  /** Colour of the marked word at the caret (status bar count). */
  caretMarker: number | null;
  /** Arithmetic at the caret (prompt 020). */
  hint: MathHint | null;
  completion: Completion | null;
  /** The session refuses edits (design 025 E1). */
  readOnly: boolean;
  /** The session follows the end of its file (design 038 B). */
  follow: boolean;
  /**
   * The line of the caret for the input field, where a screen reader reads it (design 040);
   * `null` with several cursors or a block selection.
   */
  mirror: Mirror | null;
  /** A snippet is being filled in: Tab → next placeholder, Escape ends it (design 030). */
  snippet: boolean;
  /** The markers of the page in view (design 029). */
  decos: DecoInfo[];
  /** The gutter has a column for marker symbols. */
  decoColumn: boolean;
}
