import { DocInfo } from '../editor/editor.models';

/** Mirror of Rust `session_file.rs` (design 004 E5). */
export type TabsMode = 'auto' | 'show' | 'hide';

export interface SessionEntry {
  path: string;
  line: number;
  ch: number;
  top: number;
  /** Marked words by colour (design 019). */
  markers?: (string | null)[];
  /** The encoding the user chose for this file (design 032 E7). */
  encoding?: string;
  /** Opened as text although it does not look like text (design 032 E7). */
  asText?: boolean;
}

export interface SessionFile {
  version: number;
  files: SessionEntry[];
  active: number;
  recent: string[];
  tabs: TabsMode;
  findHistory: string[];
  replaceHistory: string[];
}

/** The display name of a path and whether a file is there (Rust `FileName`, design 037). */
export interface FileName {
  name: string;
  exists: boolean;
}

/**
 * A journal of unsaved changes another run left behind when it died (Rust `recovery.rs`,
 * design 036) – what the offer at the start shows. Never the text.
 */
export interface RecoveryItem {
  /** What `recoveryRestore` and `recoveryDiscard` take. */
  key: string;
  /** The file the document belongs to; `null` for an unnamed one. */
  path: string | null;
  /** Its file name, empty for an unnamed document. */
  name: string;
  /** When the journal was last written (milliseconds since 1970). */
  savedMs: number;
  /**
   * `ready`: comes back as it was. `detached`: the file changed since – the text comes back as a
   * new, unnamed document. `baseChanged`: the file changed and the journal cannot be applied.
   * `damaged`: not readable.
   */
  state: 'ready' | 'detached' | 'baseChanged' | 'damaged';
}

/** A document brought back from a journal (Rust `RecoveredDoc`). */
export interface RecoveredDoc {
  info: DocInfo;
  /** `false`: the end of the journal was damaged – the last changes are missing. */
  complete: boolean;
  /** The document lost its file and came back unnamed. */
  detached: boolean;
}

/** What the status line should say about the journals (Rust `RecoveryStatus`). */
export type RecoveryStatus = { kind: 'failed'; id: number } | { kind: 'resumed'; id: number };

/** Mirror of Rust `path_input.rs` (prompt 024): one folder entry matching the typed path. */
export interface PathEntry {
  /** The name as shown (folders end with a separator). */
  label: string;
  /** The whole input text after choosing this entry. */
  value: string;
  dir: boolean;
}

/** Completions of a typed path (Rust `PathCompletion`). */
export interface PathCompletion {
  entries: PathEntry[];
  /** The input extended by what all matches share (Tab); `null` = nothing to add. */
  common: string | null;
  /** More entries matched than were sent. */
  more: boolean;
}
