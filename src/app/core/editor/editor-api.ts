import { Injectable } from '@angular/core';
import { Channel } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { call } from '../backend/call';
import {
  Command,
  DiskState,
  DocInfo,
  Frame,
  LineEnding,
  LoadEvent,
  MatchCount,
  Query,
  OpenHow,
  Refresh,
  SaveRequest,
} from './editor.models';

/** A running load: cancel it with {@link EditorApi.cancelLoad}. */
export interface Loading<T = DocInfo> {
  loadId: number;
  done: Promise<T>;
}

/**
 * Typed facade of the editor engine (designs 002/003). Components and stores never call
 * `invoke()`; tests use `FakeEditorApi`.
 */
export abstract class EditorApi {
  /** Fails with `binary_file` when the file does not look like text and `how` says nothing. */
  abstract open(path: string, onProgress?: (e: LoadEvent) => void, how?: OpenHow): Loading;
  abstract cancelLoad(loadId: number): Promise<void>;
  /** `lineEnding` null = the system's. */
  abstract newDocument(lineEnding?: LineEnding | null): Promise<DocInfo>;
  abstract close(id: number): Promise<void>;
  abstract info(id: number): Promise<DocInfo>;
  abstract command(id: number, cmd: Command): Promise<Frame>;
  abstract save(id: number, req?: SaveRequest): Promise<DocInfo>;
  abstract startupPaths(): Promise<string[]>;
  /**
   * Loads the file again; `encoding` = "reopen with encoding", `asText` as in {@link open}.
   * `onlyIfClean`: refuse (`document_edited`) when the document was edited meanwhile.
   */
  abstract reload(
    id: number,
    encoding?: string,
    onlyIfClean?: boolean,
    asText?: boolean,
    onProgress?: (e: LoadEvent) => void,
  ): Promise<DocInfo>;
  /**
   * Looks at the file of a document; a file that only grew gets its new end appended – not an
   * edit, and without reading the rest again (design 038 A).
   */
  abstract refresh(id: number): Promise<Refresh>;
  /**
   * What the engine's clock found in the file of a document that follows the end of its file
   * (once a second, design 038 B): every append, and once that the file was rewritten or is
   * gone. Resolves with the function that stops listening.
   */
  abstract onRefreshed(fn: (r: Refresh) => void): Promise<() => void>;
  /**
   * The lines with a match of `query` (`invert`: without one) as a new, unnamed document
   * (design 038 C); `null`: no such line. Cancel with {@link cancelLoad}.
   */
  abstract extractLines(
    id: number,
    query: Query,
    invert: boolean,
    onProgress?: (e: LoadEvent) => void,
  ): Loading<DocInfo | null>;
  abstract diskState(id: number): Promise<DiskState>;
  /** Counts on a snapshot; a newer count cancels an older one (`cancelled`). */
  abstract countMatches(id: number, query: Query): Promise<MatchCount>;
  /** How often the marked word at the caret occurs; `null` = no marked word there. */
  abstract countMarker(id: number): Promise<number | null>;
  abstract listLanguages(): Promise<string[]>;
  abstract listEncodings(): Promise<string[]>;
  /** Matches (bit 1) and markers (bit 2) per slice of the lines; a newer call cancels. */
  abstract overview(id: number, buckets: number): Promise<number[]>;
}

let loadSeq = 0;

@Injectable()
export class TauriEditorApi extends EditorApi {
  open(path: string, onProgress?: (e: LoadEvent) => void, how: OpenHow = {}): Loading {
    const loadId = ++loadSeq;
    const onEvent = new Channel<LoadEvent>();
    onEvent.onmessage = (e) => onProgress?.(e);
    const args = {
      path,
      loadId,
      encoding: how.encoding ?? null,
      asText: how.asText ?? false,
      onEvent,
    };
    return { loadId, done: call<DocInfo>('open_document', args) };
  }

  cancelLoad(loadId: number): Promise<void> {
    return call<void>('cancel_load', { loadId });
  }

  newDocument(lineEnding: LineEnding | null = null): Promise<DocInfo> {
    return call<DocInfo>('new_document', { lineEnding });
  }

  close(id: number): Promise<void> {
    return call<void>('close_document', { id });
  }

  info(id: number): Promise<DocInfo> {
    return call<DocInfo>('document_info', { id });
  }

  command(id: number, cmd: Command): Promise<Frame> {
    return call<Frame>('editor_command', { id, cmd });
  }

  save(id: number, req: SaveRequest = {}): Promise<DocInfo> {
    return call<DocInfo>('save_document', { id, req });
  }

  startupPaths(): Promise<string[]> {
    return call<string[]>('startup_paths');
  }

  reload(
    id: number,
    encoding?: string,
    onlyIfClean = false,
    asText = false,
    onProgress?: (e: LoadEvent) => void,
  ): Promise<DocInfo> {
    const onEvent = new Channel<LoadEvent>();
    onEvent.onmessage = (e) => onProgress?.(e);
    return call<DocInfo>('reload_document', {
      id,
      encoding: encoding ?? null,
      onlyIfClean,
      asText,
      loadId: ++loadSeq,
      onEvent,
    });
  }

  refresh(id: number): Promise<Refresh> {
    return call<Refresh>('refresh_document', { id });
  }

  onRefreshed(fn: (r: Refresh) => void): Promise<() => void> {
    return listen<Refresh>('file-refreshed', (e) => fn(e.payload));
  }

  extractLines(
    id: number,
    query: Query,
    invert: boolean,
    onProgress?: (e: LoadEvent) => void,
  ): Loading<DocInfo | null> {
    const loadId = ++loadSeq;
    const onEvent = new Channel<LoadEvent>();
    onEvent.onmessage = (e) => onProgress?.(e);
    const args = { id, query, invert, loadId, onEvent };
    return { loadId, done: call<DocInfo | null>('extract_lines', args) };
  }

  diskState(id: number): Promise<DiskState> {
    return call<DiskState>('disk_state', { id });
  }

  countMatches(id: number, query: Query): Promise<MatchCount> {
    return call<MatchCount>('count_matches', { id, query });
  }

  countMarker(id: number): Promise<number | null> {
    return call<number | null>('count_marker', { id });
  }

  listEncodings(): Promise<string[]> {
    return call<string[]>('list_encodings');
  }

  overview(id: number, buckets: number): Promise<number[]> {
    return call<number[]>('overview', { id, buckets });
  }

  listLanguages(): Promise<string[]> {
    return call<string[]>('list_languages');
  }
}
