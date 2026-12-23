import { Injectable } from '@angular/core';
import { WorkspaceApi } from '../app/core/workspace/workspace-api';
import { FsError } from '../app/core/errors/fs-error';
import {
  FileName,
  PathCompletion,
  RecoveredDoc,
  RecoveryItem,
  RecoveryStatus,
  SessionFile,
} from '../app/core/workspace/workspace.models';
import { docInfo } from './fake-editor-api';

/** Test double of {@link WorkspaceApi}. Never imported by app code. */
@Injectable()
export class FakeWorkspaceApi extends WorkspaceApi {
  session: SessionFile = {
    version: 1,
    files: [],
    active: 0,
    recent: [],
    tabs: 'auto',
    findHistory: [],
    replaceHistory: [],
  };
  savedSessions: SessionFile[] = [];
  openAnswer: string[] | null = null;
  saveAnswer: string | null = null;
  titles: string[] = [];
  quitCalls = 0;

  pickOpenFiles(): Promise<string[] | null> {
    return Promise.resolve(this.openAnswer);
  }
  pickSavePath(): Promise<string | null> {
    return Promise.resolve(this.saveAnswer);
  }
  /** "Open path…": start text, files that exist (input → path), completions by input. */
  pathStart = '~/';
  existing: Record<string, string> = {};
  completions: Record<string, PathCompletion> = {};
  completeCalls: string[] = [];
  openPathStart(): Promise<string> {
    return Promise.resolve(this.pathStart);
  }
  resolveOpenPath(input: string): Promise<string> {
    const p = this.existing[input];
    if (p) return Promise.resolve(p);
    const e: FsError = { code: 'not_found', message: 'not found', path: input };
    return Promise.reject(e);
  }
  completeOpenPath(input: string): Promise<PathCompletion> {
    this.completeCalls.push(input);
    return Promise.resolve(this.completions[input] ?? { entries: [], common: null, more: false });
  }
  /** Paths whose file is gone. */
  gone = new Set<string>();
  fileNameCalls: string[][] = [];
  fileNames(paths: string[]): Promise<FileName[]> {
    this.fileNameCalls.push(paths);
    return Promise.resolve(
      paths.map((p) => ({ name: p.split('/').pop() ?? p, exists: !this.gone.has(p) })),
    );
  }
  loadSession(): Promise<SessionFile> {
    return Promise.resolve(this.session);
  }
  saveSession(session: SessionFile): Promise<void> {
    this.savedSessions.push(session);
    return Promise.resolve();
  }
  setTitle(title: string): Promise<void> {
    this.titles.push(title);
    return Promise.resolve();
  }
  takeOverClose(): Promise<void> {
    return Promise.resolve();
  }
  quit(): Promise<void> {
    this.quitCalls++;
    return Promise.resolve();
  }
  fullscreen = false;
  toggleFullscreen(): Promise<boolean> {
    this.fullscreen = !this.fullscreen;
    return Promise.resolve(this.fullscreen);
  }
  onCloseRequested(): Promise<() => void> {
    return Promise.resolve(() => undefined);
  }
  onFilesDropped(): Promise<() => void> {
    return Promise.resolve(() => undefined);
  }

  /** The listener of `open-files` (tests call it). */
  openFiles: ((paths: string[]) => void) | null = null;

  onOpenFiles(fn: (paths: string[]) => void): Promise<() => void> {
    this.openFiles = fn;
    return Promise.resolve(() => (this.openFiles = null));
  }

  // recovery after a crash (design 036)
  /** What a run that died left behind. */
  orphans: RecoveryItem[] = [];
  /** `recoveryConfigure` calls. */
  recoveryEnabled: boolean[] = [];
  recoveryFlushes = 0;
  restored: string[] = [];
  discarded: string[] = [];
  /** The answer of the end-to-end switch (normally none). */
  autoAnswer: string | null = null;
  /** Next answer of `recoveryRestore` (an error to throw, or nothing). */
  restoreError: unknown = null;
  /** What a restored document is like, by key. */
  restoredAs: Record<string, Partial<RecoveredDoc>> = {};
  /** The listener of `recovery-status` (tests call it). */
  recoveryStatus: ((s: RecoveryStatus) => void) | null = null;
  private nextRecovered = 900;

  recoveryConfigure(enabled: boolean): Promise<void> {
    this.recoveryEnabled.push(enabled);
    return Promise.resolve();
  }
  recoveryFlush(): Promise<void> {
    this.recoveryFlushes++;
    return Promise.resolve();
  }
  recoveryList(): Promise<RecoveryItem[]> {
    return Promise.resolve(this.orphans);
  }
  recoveryRestore(key: string): Promise<RecoveredDoc> {
    if (this.restoreError) {
      const e = this.restoreError;
      this.restoreError = null;
      return Promise.reject(e);
    }
    this.restored.push(key);
    const item = this.orphans.find((o) => o.key === key);
    this.orphans = this.orphans.filter((o) => o.key !== key);
    const detached = item?.state === 'detached';
    const info = docInfo({
      id: this.nextRecovered++,
      path: detached ? null : (item?.path ?? null),
      name: detached ? 'Untitled' : item?.name || 'Untitled',
      dirty: true,
    });
    return Promise.resolve({ info, complete: true, detached, ...this.restoredAs[key] });
  }
  recoveryDiscard(key: string): Promise<void> {
    this.discarded.push(key);
    this.orphans = this.orphans.filter((o) => o.key !== key);
    return Promise.resolve();
  }
  recoveryAutoAnswer(): Promise<string | null> {
    return Promise.resolve(this.autoAnswer);
  }
  onRecoveryStatus(fn: (s: RecoveryStatus) => void): Promise<() => void> {
    this.recoveryStatus = fn;
    return Promise.resolve(() => (this.recoveryStatus = null));
  }
}
