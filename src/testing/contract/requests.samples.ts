import {
  Command,
  DecoSpec,
  Pos,
  Query,
  SaveRequest,
  Sel,
} from '../../app/core/editor/editor.models';
import { ExportOptions, PlaybackSource, Tempo } from '../../app/core/recording/recording.models';
import { Settings } from '../../app/core/settings/settings.models';
import { SessionFile } from '../../app/core/workspace/workspace.models';

/**
 * What the frontend can send (design 035), with every field filled. The spec writes these to
 * `src-tauri/core/testdata/contract/requests.json`; the Rust tests read each entry into its type
 * and check that nothing got lost. A new variant of `Command` does not compile until it has an
 * example here.
 */

const pos: Pos = { line: 3, ch: 7 };
const sel: Sel = { anchor: { line: 1, ch: 0 }, head: pos };
const query: Query = { pattern: 'fo+', regex: true, caseSensitive: true, wholeWord: true };
const deco: DecoSpec = {
  from: { line: 1, ch: 0 },
  to: pos,
  severity: 'warning',
  message: 'unused',
  gutter: '!',
  line: true,
  onEdit: 'remove',
};

type CommandOf<K extends Command['type']> = Extract<Command, { type: K }>;

/** One example per variant of `Command`, everything optional included. */
export const COMMANDS: { [K in Command['type']]: CommandOf<K> } = {
  frame: { type: 'frame' },
  resize: { type: 'resize', lines: 40.5, cols: 120 },
  configure: {
    type: 'configure',
    tabWidth: 8,
    insertSpaces: true,
    detect: true,
    wrap: true,
    colors: true,
    expandWeights: { _: 1, space: 4 },
    math: { hints: true, suggest: true, decimals: 2, comma: true },
    words: { auto: true, keywords: true },
  },
  setLineEnding: { type: 'setLineEnding', lineEnding: 'crlf' },
  copyHtml: {
    type: 'copyHtml',
    lineNumbers: true,
    styles: ['color:#000', 'color:#a00'],
    base: 'font-family:monospace',
    gutter: 'color:#888',
    markers: ['#ff0', '#0ff'],
    background: '#fff',
  },
  scroll: { type: 'scroll', lines: 3, cells: -2 },
  scrollTo: { type: 'scrollTo', top: 12.5, left: 4 },
  move: { type: 'move', to: 'wordRight', select: true },
  selectAll: { type: 'selectAll' },
  goTo: { type: 'goTo', line: 10, ch: 2, select: true },
  click: { type: 'click', line: 4.5, cell: 7.2, count: 2, extend: true, add: true },
  drag: { type: 'drag', line: 5, cell: 9, column: true },
  type: { type: 'type', text: 'ä' },
  insert: { type: 'insert', text: 'two\nlines' },
  newline: { type: 'newline' },
  backspace: { type: 'backspace' },
  delete: { type: 'delete' },
  deleteWordLeft: { type: 'deleteWordLeft' },
  deleteWordRight: { type: 'deleteWordRight' },
  indent: { type: 'indent' },
  outdent: { type: 'outdent' },
  toggleOverwrite: { type: 'toggleOverwrite' },
  undo: { type: 'undo' },
  redo: { type: 'redo' },
  copy: { type: 'copy' },
  cut: { type: 'cut' },
  paste: { type: 'paste' },
  find: { type: 'find', query, backwards: true, incremental: true },
  clearSearch: { type: 'clearSearch' },
  replace: { type: 'replace', query, replacement: '$1' },
  replaceAll: { type: 'replaceAll', query, replacement: '' },
  sortLines: {
    type: 'sortLines',
    options: { descending: true, mode: 'numeric', ignoreCase: true, unique: true },
  },
  changeCase: { type: 'changeCase', to: 'title' },
  duplicateLines: { type: 'duplicateLines' },
  deleteLines: { type: 'deleteLines' },
  moveLines: { type: 'moveLines', up: true },
  joinLines: { type: 'joinLines' },
  trimTrailingWhitespace: { type: 'trimTrailingWhitespace' },
  convertIndentation: { type: 'convertIndentation', spaces: true },
  blockMove: { type: 'blockMove', dx: -1, dy: 2 },
  addNextOccurrence: { type: 'addNextOccurrence' },
  singleCursor: { type: 'singleCursor' },
  toggleMarker: { type: 'toggleMarker' },
  clearMarkers: { type: 'clearMarkers' },
  setLanguage: { type: 'setLanguage', name: 'Rust' },
  select: { type: 'select', sels: [sel, { anchor: pos, head: pos }] },
  convertColor: { type: 'convertColor' },
  setMarker: { type: 'setMarker', colour: 3 },
  markerStep: { type: 'markerStep', backwards: true },
  setMarkers: { type: 'setMarkers', words: ['row', null] },
  complete: { type: 'complete' },
  applyCompletion: { type: 'applyCompletion', index: 2 },
  closeCompletion: { type: 'closeCompletion' },
  evaluate: { type: 'evaluate' },
  copyResult: { type: 'copyResult' },
  setReadOnly: { type: 'setReadOnly', readOnly: true },
  setFollow: { type: 'setFollow', follow: true },
  reformat: { type: 'reformat', minify: true },
  setDecorations: { type: 'setDecorations', owner: 'lint', items: [deco] },
  clearDecorations: { type: 'clearDecorations', owner: 'lint' },
  decorationStep: { type: 'decorationStep', backwards: true, owner: 'lint' },
  insertSnippet: {
    type: 'insertSnippet',
    template: 'SELECT ${1:*} FROM $0',
    from: { line: 1, ch: 0 },
    to: pos,
    vars: { DATE: '2026-12-23' },
  },
  replaceRange: { type: 'replaceRange', from: { line: 1, ch: 0 }, to: pos, text: 'x', caret: true },
  toggleComment: { type: 'toggleComment' },
  setLineComment: { type: 'setLineComment', marks: ['//', '#'] },
};

/** The same commands with only what is required – Rust fills in the rest. */
export const COMMANDS_MINIMAL: Command[] = [
  { type: 'configure' },
  { type: 'copyHtml', lineNumbers: false, styles: [], base: '', gutter: '' },
  { type: 'scrollTo' },
  { type: 'move', to: 'left' },
  { type: 'goTo', line: 0, ch: 0 },
  { type: 'click', line: 0, cell: 0 },
  { type: 'drag', line: 0, cell: 0 },
  { type: 'find', query },
  { type: 'sortLines', options: {} },
  { type: 'setLanguage', name: null },
  { type: 'markerStep' },
  { type: 'setDecorations', owner: 'lint', items: [{ from: pos, to: pos }] },
  { type: 'clearDecorations' },
  { type: 'clearDecorations', owner: null },
  { type: 'decorationStep' },
  { type: 'insertSnippet', template: 'x' },
  { type: 'replaceRange', from: pos, to: pos, text: '' },
  { type: 'setLineComment', marks: null },
];

export const QUERIES: Query[] = [
  query,
  { pattern: '', regex: false, caseSensitive: false, wholeWord: false },
];

export const SAVE_REQUESTS: SaveRequest[] = [
  {},
  { path: '/home/me/copy.txt', encoding: 'UTF-16LE', bom: true, force: true },
];

export const TEMPOS: { [M in Tempo['mode']]: Extract<Tempo, { mode: M }> } = {
  original: { mode: 'original' },
  instant: { mode: 'instant' },
  factor: { mode: 'factor', factor: 2.5 },
  even: { mode: 'even', ms: 40 },
  human: { mode: 'human', cpm: 320, seed: 7, typos: 0.02 },
};

export const PLAYBACK_SOURCES: {
  [K in PlaybackSource['kind']]: Extract<PlaybackSource, { kind: K }>;
} = {
  path: { kind: 'path', path: '/home/me/demo.edscript' },
  last: { kind: 'last' },
};

export const EXPORT_OPTIONS: ExportOptions[] = [
  { path: '/home/me/out.mp4', width: 1920, height: 1080, theme: 'night' },
  {
    path: '/home/me/out.mp4',
    width: 1280,
    height: 720,
    fps: 30,
    theme: 'paper',
    fontSize: 18,
    chrome: 'mac',
    best: true,
    tempo: TEMPOS.human,
    ffmpeg: '/usr/local/bin/ffmpeg',
  },
];

/** Every setting away from its default, so a field Rust drops shows. */
export const SETTINGS: Settings = {
  version: 1,
  language: 'pl',
  scheme: 'moss',
  fontFamily: 'JetBrains Mono',
  fontSize: 17,
  tabWidth: 8,
  indentWith: 'tabs',
  lineNumbers: 'relative',
  indentGuides: false,
  highlightCurrentLine: false,
  showTabs: false,
  newLineEnding: 'crlf',
  restoreSession: false,
  menuBar: true,
  statusBar: false,
  wordWrap: true,
  overview: false,
  colorSwatches: false,
  expandWeights: { _: 2, space: 5 },
  mcp: true,
  ffmpegPath: '/usr/local/bin/ffmpeg',
  mathHints: false,
  mathSuggest: false,
  mathDecimals: 3,
  decimalSeparator: 'comma',
  wordSuggest: true,
  keywordSuggest: false,
  crashRecovery: false,
};

export const SESSION: SessionFile = {
  version: 1,
  files: [
    {
      path: '/home/me/notes.txt',
      line: 12,
      ch: 3,
      top: 4.5,
      markers: ['row', null],
      encoding: 'windows-1251',
      asText: true,
    },
    { path: '/home/me/plain.txt', line: 0, ch: 0, top: 0 },
  ],
  active: 1,
  recent: ['/home/me/notes.txt', '/home/me/old.log'],
  tabs: 'show',
  findHistory: ['fo+'],
  replaceHistory: ['bar'],
};
