import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { EditorApi } from '../../core/editor/editor-api';
import { DocInfo, Frame, OpenHow, Refresh } from '../../core/editor/editor.models';
import { describeFsError, FsError, toFsError } from '../../core/errors/fs-error';
import { WorkspaceApi } from '../../core/workspace/workspace-api';
import {
  RecoveryItem,
  RecoveryStatus,
  SessionFile,
  TabsMode,
} from '../../core/workspace/workspace.models';
import { AskService } from '../../shared/ask/ask.service';
import { PickService } from '../../shared/pick/pick.service';
import { FindStore } from '../find/find.store';
import { SettingsStore } from '../settings/settings.store';
import { DOC_TEXTS as T } from './documents-texts';

/** What every tab keeps for the session, loaded or not. */
interface Place {
  line: number;
  ch: number;
  top: number;
  /** Marked words by colour (design 019), kept in the session. */
  markers?: (string | null)[];
  /** What the user decided when opening it – kept in the session (design 032 E7). */
  how?: OpenHow;
}

/** A document with a session in the engine. */
export interface LoadedDoc extends Place {
  loaded: true;
  id: number;
  info: DocInfo;
}

/**
 * A file of the last session whose tab is there, but whose text is not loaded (design 037):
 * no session in the engine and so no `info`. It is loaded when its tab is activated. `id` is
 * negative – the id of the tab, never one of the engine.
 */
export interface PendingDoc extends Place {
  loaded: false;
  id: number;
  path: string;
  /** From the backend (paths are opaque here). */
  name: string;
}

/**
 * A tab. `loaded` must be asked before `info` is used – the compiler insists, so a tab that
 * is not loaded cannot be overlooked.
 */
export type OpenDoc = LoadedDoc | PendingDoc;

export const docName = (d: OpenDoc): string => (d.loaded ? d.info.name : d.name);
export const docPath = (d: OpenDoc): string | null => (d.loaded ? d.info.path : d.path);
export const docDirty = (d: OpenDoc): boolean => d.loaded && d.info.dirty;

/** Files shown in the "recent" list (and kept in the session file). */
const MAX_RECENT = 30;
/** Session writes are bundled (caret moves often). */
const PERSIST_DELAY = 1000;

/**
 * The open files (design 004): tabs, new/open/save/close with questions about unsaved
 * changes, session restore, files changed on disk, quitting. The text itself lives in the
 * engine; this store only knows ids, infos and where the caret was.
 */
@Injectable({ providedIn: 'root' })
export class DocumentsStore {
  private readonly api = inject(EditorApi);
  private readonly ws = inject(WorkspaceApi);
  private readonly ask = inject(AskService);
  private readonly picker = inject(PickService);
  private readonly find = inject(FindStore);
  private readonly settings = inject(SettingsStore);

  readonly docs = signal<OpenDoc[]>([]);
  readonly activeId = signal<number | null>(null);
  readonly tabsMode = signal<TabsMode>('auto');
  readonly recent = signal<string[]>([]);
  /** A file being loaded: name and 0…1. */
  readonly loading = signal<{ name: string; progress: number } | null>(null);
  /** Last status message (live region). */
  readonly message = signal('');

  /** The document on screen – always a loaded one (a tab is loaded before it becomes active). */
  readonly active = computed<LoadedDoc | null>(() => {
    const d = this.docs().find((x) => x.id === this.activeId());
    return d?.loaded ? d : null;
  });
  readonly tabsVisible = computed(() => {
    const m = this.tabsMode();
    return m === 'show' || (m === 'auto' && this.docs().length > 1);
  });

  private started = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private quitting = false;
  /** Ids of tabs that are not loaded count down from here (design 037). */
  private nextPending = -1;
  /** Tabs being loaded right now – a second click does not load twice. */
  private readonly loadingTabs = new Map<number, Promise<LoadedDoc | null>>();
  /** The tab the user asked for last while it was still loading. */
  private wanted: number | null = null;

  constructor() {
    // window title: "• name – editlicious"
    effect(() => {
      const d = this.active();
      const title = d ? `${d.info.dirty ? '• ' : ''}${d.info.name} – ${T.appName}` : T.appName;
      untracked(() => void this.ws.setTitle(title).catch(() => undefined));
    });
    effect(() => {
      this.docs();
      this.activeId();
      this.tabsMode();
      this.recent();
      this.find.findHistory();
      this.find.replaceHistory();
      if (this.started) untracked(() => this.persistSoon());
    });
    // the setting "keep unsaved changes for the case of a crash" (design 036)
    effect(() => {
      const on = this.settings.settings().crashRecovery;
      if (this.started) untracked(() => void this.ws.recoveryConfigure(on).catch(() => undefined));
    });
  }

  // ---------------------------------------------------------------- start & session

  /** Files from the command line, else the last session, else an empty document. */
  async start(): Promise<void> {
    const session: SessionFile | null = await this.ws.loadSession().catch(() => null);
    if (session) {
      this.tabsMode.set(session.tabs);
      this.recent.set(session.recent);
      this.find.findHistory.set(session.findHistory ?? []);
      this.find.replaceHistory.set(session.replaceHistory ?? []);
    }
    // what a run that died left behind comes first: a file it brings back is not opened
    // again from the session (design 036)
    await this.ws.recoveryConfigure(this.settings.settings().crashRecovery).catch(() => undefined);
    await this.recover();
    void this.ws.onRecoveryStatus((s) => this.onRecoveryStatus(s)).catch(() => undefined);
    // the engine's clock of "follow the end of the file" (design 038 B)
    void this.api.onRefreshed((r) => void this.took(r, false)).catch(() => undefined);
    const paths = await this.api.startupPaths().catch((): string[] => []);
    if (paths.length > 0) {
      await this.openPaths(paths);
    } else if (session && session.files.length > 0 && this.settings.settings().restoreSession) {
      await this.restoreSession(session);
    }
    if (this.docs().length === 0) await this.newDoc();
    this.started = true;
    void this.ws.takeOverClose().catch(() => undefined);
  }

  /**
   * The tabs of the last session (design 037): all of them at once, the text of the active
   * one only – every other file is loaded when its tab is activated. The start does not depend
   * on how many files the session has, or how large they are.
   */
  private async restoreSession(session: SessionFile): Promise<void> {
    // names come from the backend (paths are opaque here); the same call says which files
    // are gone – they get no tab, as before
    const paths = session.files.map((f) => f.path);
    const names = await this.ws.fileNames(paths).catch(() => null);
    const gone: string[] = [];
    let wanted: number | null = null;
    session.files.forEach((f, i) => {
      // brought back by the recovery already (design 036): that tab is the file
      let tab = this.docs().find((d) => docPath(d) === f.path)?.id;
      const name = names?.[i]?.name ?? baseName(f.path);
      if (tab === undefined && names && !names[i]?.exists) {
        gone.push(name);
        return;
      }
      if (tab === undefined) {
        // opened the way the user decided last time, without asking again (design 032 E7)
        const how: OpenHow = {
          ...(f.encoding ? { encoding: f.encoding } : {}),
          ...(f.asText ? { asText: true } : {}),
        };
        const doc: PendingDoc = {
          loaded: false,
          id: this.nextPending--,
          path: f.path,
          name,
          line: f.line,
          ch: f.ch,
          top: f.top,
          ...(f.markers ? { markers: f.markers } : {}),
          ...(how.encoding || how.asText ? { how } : {}),
        };
        this.docs.update((docs) => [...docs, doc]);
        tab = doc.id;
      }
      if (i === session.active) wanted = tab;
    });
    if (gone.length) this.message.set(T.sessionGone(gone.join(', ')));
    // a recovered document is on screen already; else the session's active file is loaded now
    if (this.activeId() === null) await this.activateFirst(wanted);
  }

  /** Makes `preferred` the active tab – or the first tab that can be loaded. */
  private async activateFirst(preferred: number | null): Promise<void> {
    const ids = this.docs().map((d) => d.id);
    for (const id of preferred === null
      ? ids
      : [preferred, ...ids.filter((x) => x !== preferred)]) {
      const d = this.docs().find((x) => x.id === id);
      if (!d) continue;
      if (d.loaded) {
        this.activeId.set(d.id);
        return;
      }
      if (await this.loadPending(d, true)) return;
    }
  }

  /**
   * Loads the text of a tab that has none yet and puts the document in its place. `activate`:
   * show it when it is there – unless the user went on to another tab meanwhile (the load
   * goes on, the tab is ready when they come back).
   */
  private loadPending(p: PendingDoc, activate: boolean): Promise<LoadedDoc | null> {
    let running = this.loadingTabs.get(p.id);
    if (!running) {
      running = this.fill(p).finally(() => this.loadingTabs.delete(p.id));
      this.loadingTabs.set(p.id, running);
    }
    if (activate) this.wanted = p.id;
    return running.then((doc) => {
      if (this.wanted === p.id) {
        this.wanted = null;
        if (doc) this.activeId.set(doc.id);
      }
      return doc;
    });
  }

  private async fill(p: PendingDoc): Promise<LoadedDoc | null> {
    const info = await this.open(p.path, p.name, p.how ?? {}, true);
    const still = this.docs().some((d) => d.id === p.id);
    if (!info) {
      // gone or unreadable: the message is out, the tab goes – as it did at the start before
      if (still) this.docs.update((docs) => docs.filter((d) => d.id !== p.id));
      return null;
    }
    if (!still) {
      // the tab was closed while its file was read
      await this.api.close(info.info.id).catch(() => undefined);
      return null;
    }
    const doc: LoadedDoc = {
      loaded: true,
      id: info.info.id,
      info: info.info,
      line: p.line,
      ch: p.ch,
      top: p.top,
      ...(p.markers ? { markers: p.markers } : {}),
      ...(info.how.encoding || info.how.asText ? { how: info.how } : {}),
    };
    this.docs.update((docs) => docs.map((d) => (d.id === p.id ? doc : d)));
    await this.restore(doc.id, p.line, p.ch, p.top, p.markers);
    return this.docs().find((d): d is LoadedDoc => d.loaded && d.id === doc.id) ?? doc;
  }

  // ---------------------------------------------------------------- recovery (design 036)

  /**
   * Offers the unsaved changes of a run that did not end cleanly: per document "restore",
   * "discard" or "later" (it stays and is offered again at the next start).
   */
  async recover(): Promise<void> {
    const items = await this.ws.recoveryList().catch((): RecoveryItem[] => []);
    if (items.length === 0) return;
    const auto = await this.ws.recoveryAutoAnswer().catch(() => null);
    for (const item of items) {
      const name = item.name || T.untitled;
      const usable = item.state === 'ready' || item.state === 'detached';
      const answer =
        auto ??
        (await this.ask.ask({
          title: T.recoverTitle,
          message: this.recoverText(item, name),
          buttons: [
            { id: 'later', label: T.recoverLater },
            { id: 'discard', label: T.recoverDiscard },
            ...(usable ? [{ id: 'restore', label: T.recoverRestore, primary: true }] : []),
          ],
          cancel: 'later',
        }));
      try {
        if (answer === 'restore' && usable) {
          const back = await this.ws.recoveryRestore(item.key);
          if (back.info.path) this.remember(back.info.path);
          this.add(back.info, true);
          this.message.set(back.complete ? T.recovered(name) : T.recoveredIncomplete(name));
        } else if (answer === 'discard') {
          await this.ws.recoveryDiscard(item.key);
        }
      } catch (e) {
        this.message.set(T.recoverFailed(name, describeFsError(toFsError(e))));
      }
    }
  }

  private recoverText(item: RecoveryItem, name: string): string {
    const when = new Date(item.savedMs).toLocaleString();
    switch (item.state) {
      case 'ready':
        return item.path ? T.recoverFile(name, when) : T.recoverUntitled(when);
      case 'detached':
        return T.recoverDetached(name, when);
      case 'baseChanged':
        return T.recoverBaseChanged(name, when);
      default:
        return T.recoverDamaged(when);
    }
  }

  private onRecoveryStatus(s: RecoveryStatus): void {
    const name = this.loadedDoc(s.id)?.info.name ?? T.untitled;
    this.message.set(s.kind === 'failed' ? T.backupFailed(name) : T.backupResumed(name));
  }

  /** The window lost the focus: write the journals now. */
  onWindowBlur(): void {
    if (this.started && this.settings.settings().crashRecovery) {
      void this.ws.recoveryFlush().catch(() => undefined);
    }
  }

  private async restore(
    id: number,
    line: number,
    ch: number,
    top: number,
    markers?: (string | null)[],
  ): Promise<void> {
    try {
      if (markers?.length) await this.api.command(id, { type: 'setMarkers', words: markers });
      await this.api.command(id, { type: 'goTo', line, ch });
      const f = await this.api.command(id, { type: 'scrollTo', top });
      this.onFrame(f);
    } catch {
      // the file got shorter – the engine clamped, nothing to do
    }
  }

  private persistSoon(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => void this.persist(), PERSIST_DELAY);
  }

  async persist(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    // a tab that was never loaded goes back into the session as it came out of it
    const docs = this.docs().filter((d) => docPath(d));
    const active = Math.max(
      0,
      docs.findIndex((d) => d.id === this.activeId()),
    );
    try {
      await this.ws.saveSession({
        version: 1,
        files: docs.map((d) => ({
          path: docPath(d)!,
          line: d.line,
          ch: d.ch,
          top: d.top,
          ...(d.markers?.some((m) => m) ? { markers: d.markers } : {}),
          ...(d.how?.encoding ? { encoding: d.how.encoding } : {}),
          ...(d.how?.asText ? { asText: true } : {}),
        })),
        active,
        recent: this.recent(),
        tabs: this.tabsMode(),
        findHistory: this.find.findHistory(),
        replaceHistory: this.find.replaceHistory(),
      });
    } catch {
      // no backend or not writable: the session is a convenience
    }
  }

  // ---------------------------------------------------------------- frames from the view

  /** Every frame tells us dirty state, caret and scroll of its document – and whether it follows. */
  onFrame(f: Frame): void {
    this.setFollowing(f.info.id, f.follow);
    this.docs.update((docs) =>
      docs.map((d) =>
        d.loaded && d.id === f.info.id
          ? {
              ...d,
              info: f.info,
              line: f.caretLine,
              ch: f.caretCh,
              top: f.top,
              markers: f.markerWords,
            }
          : d,
      ),
    );
  }

  private updateInfo(info: DocInfo): void {
    this.docs.update((docs) =>
      docs.map((d) => (d.loaded && d.id === info.id ? { ...d, info } : d)),
    );
  }

  /** The loaded document with this id (ids of tabs that are not loaded never match). */
  private loadedDoc(id: number | null): LoadedDoc | undefined {
    return this.docs().find((d): d is LoadedDoc => d.loaded && d.id === id);
  }

  // ---------------------------------------------------------------- open & new

  async newDoc(): Promise<void> {
    try {
      const le = this.settings.settings().newLineEnding;
      const info = await this.api.newDocument(le === 'auto' ? null : le);
      this.add(info);
    } catch (e) {
      this.fail(e);
    }
  }

  async openDialog(): Promise<void> {
    try {
      const paths = await this.ws.pickOpenFiles(this.active()?.info.path ?? null);
      if (paths) await this.openPaths(paths);
    } catch (e) {
      this.fail(e);
    }
  }

  async openPaths(paths: string[]): Promise<void> {
    let last: LoadedDoc | null = null;
    for (const p of paths) last = (await this.load(p, true)) ?? last;
    if (last) {
      this.wanted = null;
      this.activeId.set(last.id);
    }
    // an untouched empty document gives way to the opened file
    const blank = this.docs().find(
      (d) =>
        d.loaded && d.id !== last?.id && !d.info.path && !d.info.dirty && d.info.charCount === 0,
    );
    if (last && blank && this.docs().length > 1) await this.dropDoc(blank.id);
  }

  /**
   * Opens `path` (or shows it if it is open – also when its tab is there but not loaded yet:
   * the same tab, never a second one). `how` = what the user decided about it.
   */
  private async load(
    path: string,
    activate: boolean,
    how: OpenHow = {},
  ): Promise<LoadedDoc | null> {
    const existing = this.docs().find((d) => docPath(d) === path);
    if (existing) {
      this.remember(path);
      if (!existing.loaded) return this.loadPending(existing, activate);
      if (activate) this.activeId.set(existing.id);
      return existing;
    }
    const opened = await this.open(path, baseName(path), how, true);
    if (!opened) return null;
    this.remember(path);
    return this.add(opened.info, activate, opened.how);
  }

  /**
   * Reads a file into a new session of the engine, with progress. A file that does not look
   * like text is asked about when `ask` allows it (design 032 E4). `null`: not opened – the
   * status line says why, unless the user said no.
   */
  private async open(
    path: string,
    name: string,
    how: OpenHow,
    ask: boolean,
  ): Promise<{ info: DocInfo; how: OpenHow } | null> {
    this.loading.set({ name, progress: 0 });
    let failure: FsError;
    try {
      const l = this.api.open(
        path,
        (e) => {
          if (e.kind === 'nulBytes') this.message.set(T.nulBytes(name));
          else this.loading.set({ name, progress: e.total ? e.loaded / e.total : 1 });
        },
        how,
      );
      return { info: await l.done, how };
    } catch (e) {
      failure = toFsError(e);
    } finally {
      this.loading.set(null);
    }
    if (failure.code === 'binary_file' && ask && !how.encoding && !how.asText) {
      const decided = await this.askHow(name);
      return decided ? this.open(path, name, decided, false) : null;
    }
    this.message.set(T.openFailed(name, describeFsError(failure)));
    return null;
  }

  /** "‹name› does not look like text. Open it anyway?" – `null` = no. */
  private async askHow(name: string): Promise<OpenHow | null> {
    const answer = await this.ask.ask({
      title: T.notTextTitle,
      message: T.notText(name),
      buttons: [
        { id: 'cancel', label: T.cancel },
        { id: 'encoding', label: T.openWithEncoding },
        { id: 'text', label: T.openAsText, primary: true },
      ],
      cancel: 'cancel',
    });
    if (answer === 'text') return { asText: true };
    if (answer !== 'encoding') return null;
    const names = await this.api.listEncodings().catch((): string[] => []);
    const encoding = await this.picker.pick({
      title: T.pickEncoding(name),
      placeholder: T.pickEncodingPlaceholder,
      options: names.map((n) => ({ id: n, label: n })),
    });
    return encoding ? { encoding } : null;
  }

  /** Remembers what the user decided about an open file. */
  private setHow(id: number, how: OpenHow): void {
    this.docs.update((docs) => docs.map((d) => (d.id === id ? { ...d, how } : d)));
  }

  private add(info: DocInfo, activate = true, how: OpenHow = {}): LoadedDoc {
    const doc: LoadedDoc = { loaded: true, id: info.id, info, line: 0, ch: 0, top: 0 };
    if (how.encoding || how.asText) doc.how = how;
    // next to the active tab when it becomes the active one; in the background (session
    // restore, opened by an AI) at the end – the session keeps its order
    const i = activate ? this.docs().findIndex((d) => d.id === this.activeId()) : -1;
    this.docs.update((docs) => {
      const next = [...docs];
      next.splice(i < 0 ? next.length : i + 1, 0, doc);
      return next;
    });
    if (activate || this.activeId() === null) {
      this.wanted = null;
      this.activeId.set(info.id);
    }
    return doc;
  }

  private remember(path: string): void {
    this.recent.update((r) => [path, ...r.filter((p) => p !== path)].slice(0, MAX_RECENT));
  }

  // ---------------------------------------------------------------- save

  /** `true` = saved. New documents go through "Save as". */
  async save(id = this.activeId()): Promise<boolean> {
    const d = this.loadedDoc(id);
    if (!d) return false;
    if (!d.info.path) return this.saveAs(d.id);
    return this.write(d, {});
  }

  async saveAs(id = this.activeId(), encoding?: string): Promise<boolean> {
    const d = this.loadedDoc(id);
    if (!d) return false;
    let path: string | null;
    try {
      path = await this.ws.pickSavePath(
        d.info.path ? d.info.name : `${T.untitled}.txt`,
        d.info.path,
      );
    } catch (e) {
      this.fail(e);
      return false;
    }
    if (!path) return false;
    const ok = await this.write(d, encoding ? { path, encoding } : { path });
    if (ok) this.remember(path);
    if (ok && encoding) this.setHow(d.id, { encoding });
    return ok;
  }

  async saveAll(): Promise<boolean> {
    // a tab that is not loaded has nothing to save
    for (const d of this.docs()) {
      if (docDirty(d) && !(await this.save(d.id))) return false;
    }
    return true;
  }

  private async write(
    d: LoadedDoc,
    req: { path?: string; encoding?: string; force?: boolean },
  ): Promise<boolean> {
    // characters that could not be read become “�” on saving (design 013 review #1); bytes
    // the encoding writes differently change although nothing was edited (design 035 E9)
    const lossy = d.info.decodeErrors;
    if ((lossy || d.info.inexactEncoding) && !req.encoding && !this.lossyOk.has(d.id)) {
      const answer = await this.ask.ask({
        title: lossy ? T.lossyTitle : T.inexactTitle,
        message: (lossy ? T.lossy : T.inexact)(d.info.name, d.info.encoding),
        buttons: [
          { id: 'cancel', label: T.cancel },
          { id: 'save', label: T.saveAnyway, primary: true },
        ],
        cancel: 'cancel',
      });
      if (answer !== 'save') return false;
      this.lossyOk.add(d.id);
    }
    try {
      const info = await this.api.save(d.id, req);
      this.updateInfo(info);
      this.message.set(T.saved(info.name));
      return true;
    } catch (e) {
      const err = toFsError(e);
      if (err.code === 'unmappable_character') return this.offerUtf8(d, req, err);
      if (err.code === 'changed_on_disk') return this.offerOverwrite(d, req);
      // a file with hard links is written in place; the complete copy lies beside it (033 E4)
      if (err.code === 'write_interrupted' && err.path) {
        this.message.set(T.writeInterrupted(d.info.name, err.path));
        return false;
      }
      this.message.set(T.saveFailed(d.info.name, describeFsError(err)));
      return false;
    }
  }

  /** Asked once per document: saving it although characters could not be read. */
  private readonly lossyOk = new Set<number>();

  /** The file changed on disk since we read it: overwrite only when the user says so. */
  private async offerOverwrite(
    d: LoadedDoc,
    req: { path?: string; encoding?: string },
  ): Promise<boolean> {
    const answer = await this.ask.ask({
      title: T.changedTitle,
      message: T.overwrite(d.info.name),
      buttons: [
        { id: 'cancel', label: T.cancel },
        { id: 'overwrite', label: T.overwriteButton, primary: true },
      ],
      cancel: 'cancel',
    });
    return answer === 'overwrite' ? this.write(d, { ...req, force: true }) : false;
  }

  private async offerUtf8(d: LoadedDoc, req: { path?: string }, err: FsError): Promise<boolean> {
    const [line, ch] = err.message.split(':').map((n) => Number(n) + 1);
    const answer = await this.ask.ask({
      title: T.unmappableTitle,
      message: T.unmappable(d.info.name, d.info.encoding, `${line}:${ch}`),
      buttons: [
        { id: 'cancel', label: T.cancel },
        { id: 'utf8', label: T.saveUtf8, primary: true },
      ],
      cancel: 'cancel',
    });
    return answer === 'utf8' ? this.write(d, { ...req, encoding: 'UTF-8' }) : false;
  }

  /**
   * Status bar: another encoding (design 010 E2) – read the file again in it, or save it in it
   * (convert). A new file is saved with it.
   */
  async changeEncoding(id: number, encoding: string): Promise<void> {
    const d = this.loadedDoc(id);
    if (!d || encoding === d.info.encoding) return;
    if (!d.info.path) {
      await this.saveAs(id, encoding);
      return;
    }
    const answer = await this.ask.ask({
      title: T.encodingTitle(encoding),
      message: d.info.dirty
        ? T.encodingDirty(d.info.name, encoding)
        : T.encodingQuestion(d.info.name, encoding),
      buttons: [
        { id: 'cancel', label: T.cancel },
        { id: 'reopen', label: T.reopenWith },
        { id: 'convert', label: T.convertTo, primary: true },
      ],
      cancel: 'cancel',
    });
    if (answer === 'convert') {
      // the file is in that encoding now: the next start reads it so (design 032 E7)
      if (await this.write(d, { encoding })) this.setHow(id, { encoding });
    } else if (answer === 'reopen') {
      try {
        const info = await this.api.reload(id, encoding);
        this.updateInfo(info);
        this.setHow(id, { encoding });
        this.message.set(T.reopened(info.name, info.encoding));
        this.reloaded.update((n) => n + 1);
      } catch (e) {
        this.fail(e);
      }
    }
  }

  // ---------------------------------------------------------------- close & quit

  /**
   * Asks about unsaved changes; `true` = closed. The last file gives way to an empty one. A tab
   * that is not loaded is closed without loading it.
   */
  async close(id = this.activeId()): Promise<boolean> {
    const d = this.docs().find((x) => x.id === id);
    if (!d) return false;
    if (!(await this.okToDrop(d))) return false;
    await this.dropDoc(d.id);
    if (this.docs().length === 0 && !this.quitting) await this.newDoc();
    return true;
  }

  async closeAll(): Promise<boolean> {
    for (const d of [...this.docs()]) {
      if (!(await this.okToDrop(d))) return false;
      // no neighbour is loaded just to be closed next
      await this.dropDoc(d.id, false);
    }
    if (!this.quitting) await this.newDoc();
    return true;
  }

  /** The close button of the window or Quit: ask, keep the session, leave. */
  async quit(): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    await this.persist();
    await this.settings.flush();
    for (const d of this.docs()) {
      if (!(await this.okToDrop(d))) {
        this.quitting = false;
        return;
      }
    }
    await this.ws.quit();
  }

  private async okToDrop(d: OpenDoc): Promise<boolean> {
    // never loaded: nothing was changed, nothing to ask
    if (!d.loaded) return true;
    // the last frame may be older than a running command (replace all in a big file): ask the
    // engine – it answers after that command (design 013 review #4)
    const fresh = await this.api.info(d.id).catch(() => d.info);
    if (!fresh.dirty) return true;
    this.activeId.set(d.id);
    const answer = await this.ask.ask({
      title: T.unsavedTitle,
      message: T.unsaved(d.info.name),
      buttons: [
        { id: 'discard', label: T.dontSave },
        { id: 'cancel', label: T.cancel },
        { id: 'save', label: T.save, primary: true },
      ],
      cancel: 'cancel',
    });
    if (answer === 'save') return this.save(d.id);
    return answer === 'discard';
  }

  /** Removes a tab; `next`: when it was the active one, the tab beside it becomes active. */
  private async dropDoc(id: number, next = true): Promise<void> {
    const docs = this.docs();
    const i = docs.findIndex((d) => d.id === id);
    if (i < 0) return;
    const gone = docs[i];
    const rest = docs.filter((d) => d.id !== id);
    this.docs.set(rest);
    if (this.wanted === id) this.wanted = null;
    // a tab without a session has nothing to close in the engine; one that is being loaded
    // closes its session itself when the load is done (`fill`)
    this.setFollowing(id, false);
    this.gone.delete(id);
    if (gone.loaded) await this.api.close(id).catch(() => undefined);
    if (this.activeId() === id) {
      this.activeId.set(null);
      if (next) await this.activateFirst(rest[Math.min(i, rest.length - 1)]?.id ?? null);
    }
  }

  // ---------------------------------------------------------------- tabs

  /** Shows a tab; one that is not loaded yet is loaded first (design 037). */
  activate(id: number): void {
    const d = this.docs().find((x) => x.id === id);
    if (!d) return;
    if (d.loaded) {
      this.wanted = null;
      this.activeId.set(id);
    } else {
      void this.loadPending(d, true);
    }
  }

  /** A document the engine opened on its own (an AI over MCP, design 016 E8): a new tab. */
  adopt(info: DocInfo, activate: boolean): void {
    if (this.loadedDoc(info.id)) {
      if (activate) this.activate(info.id);
      return;
    }
    if (info.path) this.remember(info.path);
    // the file of a tab that was not loaded yet: that tab becomes the document
    const tab = this.docs().find((d) => !d.loaded && d.path === info.path);
    if (tab) {
      const doc: LoadedDoc = {
        loaded: true,
        id: info.id,
        info,
        line: tab.line,
        ch: tab.ch,
        top: tab.top,
        ...(tab.markers ? { markers: tab.markers } : {}),
        ...(tab.how ? { how: tab.how } : {}),
      };
      this.docs.update((docs) => docs.map((d) => (d.id === tab.id ? doc : d)));
      if (this.wanted === tab.id) this.wanted = null;
      if (activate || this.activeId() === null) this.activeId.set(info.id);
      return;
    }
    this.add(info, activate);
  }

  next(step = 1): void {
    const docs = this.docs();
    if (docs.length < 2) return;
    // from the tab asked for last, also while it is still loading: stepping on goes on
    const from = this.wanted ?? this.activeId();
    const i = docs.findIndex((d) => d.id === from);
    this.activate(docs[(i + step + docs.length) % docs.length].id);
  }

  /** Moves a tab to another place (drag & drop, keyboard). */
  move(id: number, to: number): void {
    this.docs.update((docs) => {
      const i = docs.findIndex((d) => d.id === id);
      if (i < 0) return docs;
      const next = [...docs];
      const [d] = next.splice(i, 1);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, d);
      return next;
    });
  }

  // ---------------------------------------------------------------- changes on disk

  private checking = false;

  /**
   * On window focus: a file that grew gets its new end, an unchanged document whose file
   * changed otherwise is read again, a changed one is asked about (designs 004 E6, 038 A).
   */
  async checkDisk(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const d of this.docs()) {
        // a tab that is not loaded is read fresh when it is activated
        if (d.loaded && d.info.path) await this.look(d.id, true);
      }
    } finally {
      this.checking = false;
    }
  }

  /** Files that were reported as gone – said once, not at every look. */
  private readonly gone = new Set<number>();
  /** Documents whose file is being read again (or asked about) right now. */
  private readonly reading = new Set<number>();

  /** Looks at the file of one document because the window got the focus. */
  private async look(id: number, byUser: boolean): Promise<void> {
    const r = await this.api.refresh(id).catch(() => null);
    if (r) await this.took(r, byUser);
  }

  /**
   * What a look at the file of a document found. `byUser`: the window got the focus – then a
   * changed document is asked about and what happened is said. The clock of "follow the end
   * of the file" (it runs in the engine, `onRefreshed`) never asks and does not announce every
   * new line (design 038 B5).
   */
  private async took(r: Refresh, byUser: boolean): Promise<void> {
    const id = r.info.id;
    const d = this.loadedDoc(id);
    if (!d) return;
    if (r.kind === 'missing') {
      if (byUser || !this.gone.has(id)) this.message.set(T.missing(d.info.name));
      this.gone.add(id);
      return;
    }
    this.gone.delete(id);
    if (r.kind === 'unchanged') return;
    if (r.kind === 'appended') {
      this.updateInfo(r.info);
      if (byUser) this.message.set(T.grown(r.info.name));
      if (this.activeId() === id) this.reloaded.update((n) => n + 1);
      return;
    }
    if (this.reading.has(id)) return;
    this.reading.add(id);
    try {
      // the engine's word counts: the store's dirty flag may be a frame behind (review #3)
      let reload = !r.info.dirty;
      if (!reload) {
        if (!byUser) return;
        const answer = await this.ask.ask({
          title: T.changedTitle,
          message: T.changed(d.info.name),
          buttons: [
            { id: 'keep', label: T.keepMine },
            { id: 'reload', label: T.reload, primary: true },
          ],
          cancel: 'keep',
        });
        reload = answer === 'reload';
      }
      if (reload) await this.readAgain(d, !r.info.dirty);
    } finally {
      this.reading.delete(id);
    }
  }

  /** Reads the whole file again, with its progress (design 038 A5). */
  private async readAgain(d: LoadedDoc, onlyIfClean: boolean): Promise<void> {
    const name = d.info.name;
    this.loading.set({ name, progress: 0 });
    try {
      const info = await this.api.reload(
        d.id,
        d.how?.encoding,
        onlyIfClean,
        d.how?.asText ?? false,
        (e) => {
          if (e.kind === 'progress')
            this.loading.set({ name, progress: e.total ? e.loaded / e.total : 1 });
        },
      );
      this.updateInfo(info);
      this.message.set(T.reloaded(info.name));
      this.reloaded.update((n) => n + 1);
    } catch (e) {
      // edited meanwhile: the next check asks
      if (toFsError(e).code !== 'document_edited') this.fail(e);
    } finally {
      this.loading.set(null);
    }
  }

  // ---------------------------------------------------------------- follow the end (038 B)

  /**
   * The documents that follow the end of their file – what the frames say. The engine holds
   * the flag (a session that follows is read-only and stays at the end, `Frame.follow`) and
   * runs the clock: a timer here would stand still as soon as the window is covered by
   * another one, which is when a log is followed. What the clock finds arrives in `took`.
   */
  readonly following = signal<ReadonlySet<number>>(new Set());

  private setFollowing(id: number, on: boolean): void {
    // a late frame of a tab that was closed meanwhile changes nothing
    if (this.following().has(id) === on || (on && !this.loadedDoc(id))) return;
    const next = new Set(this.following());
    if (on) next.add(id);
    else next.delete(id);
    this.following.set(next);
  }

  /**
   * `view.follow`: the active document starts or stops following the end of its file. A
   * document with unsaved changes does not start – what is appended would have to overwrite
   * them. The engine keeps the flag; the view draws again (it then shows the end).
   */
  async toggleFollow(): Promise<void> {
    const d = this.active();
    if (!d?.info.path) return;
    const on = this.following().has(d.id);
    if (!on && d.info.dirty) {
      this.message.set(T.followUnsaved(d.info.name));
      return;
    }
    try {
      this.onFrame(await this.api.command(d.id, { type: 'setFollow', follow: !on }));
      // what is new since the last look comes at once, not a second later
      if (!on) await this.look(d.id, false);
      this.reloaded.update((n) => n + 1);
    } catch (e) {
      this.fail(e);
    }
  }

  // ---------------------------------------------------------------- lines into a new document

  private extracting: number | null = null;

  /**
   * The lines of the active document with a match of the current search – `invert`: those
   * without one – as a new, unnamed document (design 038 C). The engine does it on a snapshot
   * and reports its progress; running the action again stops it.
   */
  async extractLines(invert: boolean): Promise<void> {
    if (this.extracting !== null) {
      await this.api.cancelLoad(this.extracting).catch(() => undefined);
      return;
    }
    const d = this.active();
    if (!d) return;
    const query = this.find.query();
    if (!query.pattern) {
      this.message.set(T.noPattern);
      return;
    }
    const name = d.info.name;
    this.loading.set({ name, progress: 0 });
    try {
      const l = this.api.extractLines(d.id, query, invert, (e) => {
        if (e.kind === 'progress')
          this.loading.set({ name, progress: e.total ? e.loaded / e.total : 1 });
      });
      this.extracting = l.loadId;
      const info = await l.done;
      if (info) {
        this.adopt(info, true);
        this.message.set(T.extracted(info.lineCount));
      } else {
        this.message.set(invert ? T.noLinesWithout(name) : T.noLinesWith(name));
      }
    } catch (e) {
      if (toFsError(e).code === 'cancelled') this.message.set(T.extractStopped);
      else this.fail(e);
    } finally {
      this.extracting = null;
      this.loading.set(null);
    }
  }

  /** Bumped after a reload – the view asks for a fresh frame. */
  readonly reloaded = signal(0);

  private fail(e: unknown): void {
    this.message.set(describeFsError(toFsError(e)));
  }
}

/** Display name of a path (only for messages – the backend names open documents). */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
