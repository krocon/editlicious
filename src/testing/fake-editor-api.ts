import { Injectable } from '@angular/core';
import { EditorApi, Loading } from '../app/core/editor/editor-api';
import {
  Command,
  DiskState,
  DocInfo,
  Frame,
  FrameLine,
  LineEnding,
  LoadEvent,
  MatchCount,
  OpenHow,
  Query,
  Refresh,
  SaveRequest,
} from '../app/core/editor/editor.models';

/** A DocInfo with defaults. */
export function docInfo(over: Partial<DocInfo> = {}): DocInfo {
  return {
    id: 1,
    path: null,
    name: 'Untitled',
    encoding: 'UTF-8',
    bom: false,
    lineEnding: 'lf',
    mixedLineEndings: false,
    decodeErrors: false,
    inexactEncoding: false,
    lineCount: 1,
    charCount: 0,
    fileSize: 0,
    revision: 0,
    dirty: false,
    canUndo: false,
    canRedo: false,
    ...over,
  };
}

/** A frame of plain text lines (one text run each), caret at the start. */
export function textFrame(lines: string[], over: Partial<Frame> = {}): Frame {
  const frameLines: FrameLine[] = lines.map((text, line) => ({
    line,
    runs: text ? [{ cell: 0, width: text.length, kind: 'text', text, style: 0 }] : [],
    sel: [],
    selEol: false,
    width: text.length,
    long: false,
    marks: [],
    markers: [],
    indent: 0,
    row: line,
    wraps: [],
    colors: [],
    decos: [],
  }));
  return {
    seq: 1,
    info: docInfo({ lineCount: lines.length }),
    top: 0,
    left: 0,
    firstLine: 0,
    lines: frameLines,
    maxWidth: Math.max(0, ...lines.map((l) => l.length)),
    carets: [{ line: 0, cell: 0 }],
    caretXy: [{ row: 0, x: 0 }],
    primary: 0,
    caretLine: 0,
    caretCh: 0,
    anchorLine: 0,
    anchorCh: 0,
    selChars: 0,
    selLines: 0,
    overwrite: false,
    tabWidth: 4,
    insertSpaces: true,
    notice: null,
    search: false,
    multi: false,
    language: null,
    approxHighlight: false,
    selectionText: null,
    wrap: false,
    deco: 0,
    colorColumn: false,
    caretColor: null,
    markerWords: [],
    caretMarker: null,
    hint: null,
    completion: null,
    readOnly: false,
    follow: false,
    mirror: null,
    snippet: false,
    decos: [],
    decoColumn: false,
    ...over,
  };
}

/**
 * Test double of {@link EditorApi}: records every command and answers with `nextFrame`.
 * Never imported by app code.
 */
@Injectable()
export class FakeEditorApi extends EditorApi {
  commands: { id: number; cmd: Command }[] = [];
  follows = new Set<number>();
  nextFrame: Frame = textFrame(['hello', 'world']);
  paths: string[] = [];
  opened: string[] = [];
  saved: { id: number; req: SaveRequest }[] = [];
  private nextId = 1;

  /** Paths that do not look like text: refused unless `how` says to open them. */
  binary = new Set<string>();
  /** Paths that cannot be opened: the error `open` answers with. */
  openErrors = new Map<string, unknown>();
  /** Paths with NUL bytes in their text. */
  withNul = new Set<string>();
  /** How each path was opened (every try, also refused ones). */
  openedHow: { path: string; how: OpenHow }[] = [];

  open(path: string, onProgress?: (e: LoadEvent) => void, how: OpenHow = {}): Loading {
    this.openedHow.push({ path, how });
    const failure = this.openErrors.get(path);
    if (failure) return { loadId: 0, done: Promise.reject(failure) };
    if (this.binary.has(path) && !how.encoding && !how.asText) {
      const e = { code: 'binary_file', message: 'does not look like text', path };
      return { loadId: 0, done: Promise.reject(e) };
    }
    this.opened.push(path);
    if (onProgress) this.reloadsWithProgress += 1;
    onProgress?.({ kind: 'progress', loaded: 1, total: 1 });
    if (this.withNul.has(path)) onProgress?.({ kind: 'nulBytes' });
    const id = this.nextId++;
    const info = docInfo({ id, path, name: path, encoding: how.encoding ?? 'UTF-8' });
    this.infos.set(id, info);
    return { loadId: id, done: Promise.resolve(info) };
  }

  cancelLoad(loadId?: number): Promise<void> {
    if (loadId !== undefined) this.cancelled.push(loadId);
    return Promise.resolve();
  }

  /** What the fake engine knows about each document. */
  infos = new Map<number, DocInfo>();

  newLineEndings: (LineEnding | null)[] = [];

  newDocument(lineEnding: LineEnding | null = null): Promise<DocInfo> {
    this.newLineEndings.push(lineEnding);
    const info = docInfo({ id: this.nextId++, lineEnding: lineEnding ?? 'lf' });
    this.infos.set(info.id, info);
    return Promise.resolve(info);
  }

  /** Next answer of `save` (an error to throw, or nothing). */
  saveError: unknown = null;

  close(id?: number): Promise<void> {
    void id;
    return Promise.resolve();
  }

  info(id: number): Promise<DocInfo> {
    return Promise.resolve(this.infos.get(id) ?? docInfo({ id }));
  }

  command(id: number, cmd: Command): Promise<Frame> {
    this.commands.push({ id, cmd });
    // the session keeps "follow the end of the file" (design 038 B)
    if (cmd.type === 'setFollow') {
      if (cmd.follow) this.follows.add(id);
      else this.follows.delete(id);
    }
    const info = this.infos.get(id) ?? { ...this.nextFrame.info, id };
    const follow = this.nextFrame.follow || this.follows.has(id);
    const readOnly = this.nextFrame.readOnly || follow;
    return Promise.resolve({ ...this.nextFrame, info, follow, readOnly });
  }

  save(id: number, req: SaveRequest = {}): Promise<DocInfo> {
    this.saved.push({ id, req });
    if (this.saveError) {
      const e = this.saveError;
      this.saveError = null;
      return Promise.reject(e);
    }
    const path = req.path ?? `/doc${id}`;
    return Promise.resolve(docInfo({ id, path, name: path.split('/').pop()!, dirty: false }));
  }

  startupPaths(): Promise<string[]> {
    return Promise.resolve(this.paths);
  }

  disk = new Map<number, DiskState>();
  reloads: number[] = [];

  reloadEncodings: (string | undefined)[] = [];
  reloadAsText: boolean[] = [];
  /** How many reloads were asked to report their progress. */
  reloadsWithProgress = 0;

  /** Next answer of `reload` (an error to throw, or nothing). */
  reloadError: unknown = null;

  reload(
    id: number,
    encoding?: string,
    onlyIfClean = false,
    asText = false,
    onProgress?: (e: LoadEvent) => void,
  ): Promise<DocInfo> {
    void onlyIfClean;
    onProgress?.({ kind: 'progress', loaded: 1, total: 1 });
    this.reloads.push(id);
    this.reloadAsText.push(asText);
    if (this.reloadError) {
      const e = this.reloadError;
      this.reloadError = null;
      return Promise.reject(e);
    }
    this.reloadEncodings.push(encoding);
    return Promise.resolve(docInfo({ id, path: `/doc${id}`, name: `doc${id}` }));
  }

  /** What `refresh` answers per document (default: what `disk` says – changed = rewritten). */
  refreshKinds = new Map<number, Refresh['kind']>();
  refreshes: number[] = [];
  refresh(id: number): Promise<Refresh> {
    this.refreshes.push(id);
    const disk = this.disk.get(id);
    const kind =
      this.refreshKinds.get(id) ??
      (disk?.missing ? 'missing' : disk?.changed ? 'rewritten' : 'unchanged');
    // the engine answers with the document as it is now
    const info = this.infos.get(id) ?? docInfo({ id, path: `/doc${id}`, name: `doc${id}` });
    return Promise.resolve({ kind, info });
  }

  /** The listener of the engine's clock – a test calls it like the clock would. */
  refreshed: ((r: Refresh) => void) | null = null;
  onRefreshed(fn: (r: Refresh) => void): Promise<() => void> {
    this.refreshed = fn;
    return Promise.resolve(() => (this.refreshed = null));
  }

  /** What `extractLines` answers: a document (its info), `null` for "no line", or an error. */
  extractAnswer: DocInfo | null | { error: unknown } = null;
  extracted: { id: number; query: Query; invert: boolean }[] = [];
  /** Kept open until the test resolves it (to cancel a running extraction). */
  extractGate: Promise<void> | null = null;
  cancelled: number[] = [];
  extractLines(
    id: number,
    query: Query,
    invert: boolean,
    onProgress?: (e: LoadEvent) => void,
  ): Loading<DocInfo | null> {
    this.extracted.push({ id, query, invert });
    onProgress?.({ kind: 'progress', loaded: 1, total: 2 });
    const answer = this.extractAnswer;
    const loadId = 5000 + this.extracted.length;
    const done = (this.extractGate ?? Promise.resolve()).then(() => {
      if (this.cancelled.includes(loadId))
        throw { code: 'cancelled', message: 'cancelled', path: null };
      if (answer && 'error' in answer) throw answer.error;
      return answer;
    });
    return { loadId, done };
  }

  diskState(id: number): Promise<DiskState> {
    return Promise.resolve(this.disk.get(id) ?? { changed: false, missing: false });
  }

  matchCount: MatchCount = { total: 0, current: 0 };
  counted: Query[] = [];

  countMatches(_id: number, query: Query): Promise<MatchCount> {
    this.counted.push(query);
    return Promise.resolve(this.matchCount);
  }

  encodings = ['UTF-8', 'windows-1252'];
  listEncodings(): Promise<string[]> {
    return Promise.resolve(this.encodings);
  }

  overviewAnswer: number[] = [];
  overviews: number[] = [];
  overview(_id: number, buckets: number): Promise<number[]> {
    this.overviews.push(buckets);
    return Promise.resolve(this.overviewAnswer);
  }

  languages = ['JavaScript', 'Rust'];
  listLanguages(): Promise<string[]> {
    return Promise.resolve(this.languages);
  }

  /** Commands of a type, for assertions. */
  markerCount: number | null = null;
  countMarker(): Promise<number | null> {
    return Promise.resolve(this.markerCount);
  }

  sent(type: Command['type']): Command[] {
    return this.commands.map((c) => c.cmd).filter((c) => c.type === type);
  }
}
