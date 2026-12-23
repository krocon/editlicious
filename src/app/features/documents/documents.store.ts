import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { EditorApi } from '../../core/editor/editor-api';
import { DocInfo, Frame, OpenHow } from '../../core/editor/editor.models';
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

export interface OpenDoc {
  id: number;
  info: DocInfo;
  line: number;
  ch: number;
  top: number;
  /** Marked words by colour (design 019), kept in the session. */
  markers?: (string | null)[];
  /** What the user decided when opening it – kept in the session (design 032 E7). */
  how?: OpenHow;
}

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

  readonly active = computed(() => this.docs().find((d) => d.id === this.activeId()) ?? null);
  readonly tabsVisible = computed(() => {
    const m = this.tabsMode();
    return m === 'show' || (m === 'auto' && this.docs().length > 1);
  });

  private started = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private quitting = false;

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
    const paths = await this.api.startupPaths().catch((): string[] => []);
    if (paths.length > 0) {
      await this.openPaths(paths);
    } else if (session && session.files.length > 0 && this.settings.settings().restoreSession) {
      for (const f of session.files) {
        // opened the way the user decided last time, without asking again (design 032 E7)
        const how: OpenHow = {
          ...(f.encoding ? { encoding: f.encoding } : {}),
          ...(f.asText ? { asText: true } : {}),
        };
        const doc = await this.load(f.path, false, how, false);
        if (doc) await this.restore(doc.id, f.line, f.ch, f.top, f.markers);
      }
      const active = this.docs()[session.active] ?? this.docs()[0];
      if (active) this.activeId.set(active.id);
    }
    if (this.docs().length === 0) await this.newDoc();
    this.started = true;
    void this.ws.takeOverClose().catch(() => undefined);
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
    const name = this.docs().find((d) => d.id === s.id)?.info.name ?? T.untitled;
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
    const docs = this.docs().filter((d) => d.info.path);
    const active = Math.max(
      0,
      docs.findIndex((d) => d.id === this.activeId()),
    );
    try {
      await this.ws.saveSession({
        version: 1,
        files: docs.map((d) => ({
          path: d.info.path!,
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

  /** Every frame tells us dirty state, caret and scroll of its document. */
  onFrame(f: Frame): void {
    this.docs.update((docs) =>
      docs.map((d) =>
        d.id === f.info.id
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
    this.docs.update((docs) => docs.map((d) => (d.id === info.id ? { ...d, info } : d)));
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
    let last: OpenDoc | null = null;
    for (const p of paths) last = (await this.load(p, true)) ?? last;
    if (last) this.activeId.set(last.id);
    // an untouched empty document gives way to the opened file
    const blank = this.docs().find(
      (d) => d.id !== last?.id && !d.info.path && !d.info.dirty && d.info.charCount === 0,
    );
    if (last && blank && this.docs().length > 1) await this.dropDoc(blank.id);
  }

  /**
   * Opens `path` (or shows it if it is open). `how` = what the user decided about it; a file
   * that does not look like text is asked about when `ask` allows it (design 032 E4).
   */
  private async load(
    path: string,
    activate: boolean,
    how: OpenHow = {},
    ask = true,
  ): Promise<OpenDoc | null> {
    const existing = this.docs().find((d) => d.info.path === path);
    if (existing) {
      this.remember(path);
      if (activate) this.activeId.set(existing.id);
      return existing;
    }
    const name = baseName(path);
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
      const info = await l.done;
      this.remember(path);
      return this.add(info, activate, how);
    } catch (e) {
      failure = toFsError(e);
    } finally {
      this.loading.set(null);
    }
    if (failure.code === 'binary_file' && ask && !how.encoding && !how.asText) {
      const decided = await this.askHow(name);
      return decided ? this.load(path, activate, decided, false) : null;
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

  private add(info: DocInfo, activate = true, how: OpenHow = {}): OpenDoc {
    const doc: OpenDoc = { id: info.id, info, line: 0, ch: 0, top: 0 };
    if (how.encoding || how.asText) doc.how = how;
    // next to the active tab when it becomes the active one; in the background (session
    // restore, opened by an AI) at the end – the session keeps its order
    const i = activate ? this.docs().findIndex((d) => d.id === this.activeId()) : -1;
    this.docs.update((docs) => {
      const next = [...docs];
      next.splice(i < 0 ? next.length : i + 1, 0, doc);
      return next;
    });
    if (activate || this.activeId() === null) this.activeId.set(info.id);
    return doc;
  }

  private remember(path: string): void {
    this.recent.update((r) => [path, ...r.filter((p) => p !== path)].slice(0, MAX_RECENT));
  }

  // ---------------------------------------------------------------- save

  /** `true` = saved. New documents go through "Save as". */
  async save(id = this.activeId()): Promise<boolean> {
    const d = this.docs().find((x) => x.id === id);
    if (!d) return false;
    if (!d.info.path) return this.saveAs(d.id);
    return this.write(d, {});
  }

  async saveAs(id = this.activeId(), encoding?: string): Promise<boolean> {
    const d = this.docs().find((x) => x.id === id);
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
    for (const d of this.docs()) {
      if (d.info.dirty && !(await this.save(d.id))) return false;
    }
    return true;
  }

  private async write(
    d: OpenDoc,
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
    d: OpenDoc,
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

  private async offerUtf8(d: OpenDoc, req: { path?: string }, err: FsError): Promise<boolean> {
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
    const d = this.docs().find((x) => x.id === id);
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

  /** Asks about unsaved changes; `true` = closed. The last file gives way to an empty one. */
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
      await this.dropDoc(d.id);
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

  private async dropDoc(id: number): Promise<void> {
    const docs = this.docs();
    const i = docs.findIndex((d) => d.id === id);
    if (i < 0) return;
    const rest = docs.filter((d) => d.id !== id);
    this.docs.set(rest);
    if (this.activeId() === id) {
      this.activeId.set(rest[Math.min(i, rest.length - 1)]?.id ?? null);
    }
    await this.api.close(id).catch(() => undefined);
  }

  // ---------------------------------------------------------------- tabs

  activate(id: number): void {
    if (this.docs().some((d) => d.id === id)) this.activeId.set(id);
  }

  /** A document the engine opened on its own (an AI over MCP, design 016 E8): a new tab. */
  adopt(info: DocInfo, activate: boolean): void {
    if (this.docs().some((d) => d.id === info.id)) {
      if (activate) this.activeId.set(info.id);
      return;
    }
    if (info.path) this.remember(info.path);
    this.add(info, activate);
  }

  next(step = 1): void {
    const docs = this.docs();
    if (docs.length < 2) return;
    const i = docs.findIndex((d) => d.id === this.activeId());
    this.activeId.set(docs[(i + step + docs.length) % docs.length].id);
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

  /** On window focus: reload unchanged documents, ask for changed ones (design 004 E6). */
  async checkDisk(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const d of this.docs()) {
        if (!d.info.path) continue;
        const s = await this.api.diskState(d.id).catch(() => null);
        if (!s) continue;
        if (s.missing) {
          this.message.set(T.missing(d.info.name));
          continue;
        }
        if (!s.changed) continue;
        let reload = !d.info.dirty;
        if (!reload) {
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
        if (reload) {
          try {
            // the store's dirty flag may be a frame behind: Rust checks again (review #3)
            const info = await this.api.reload(
              d.id,
              d.how?.encoding,
              !d.info.dirty,
              d.how?.asText ?? false,
            );
            this.updateInfo(info);
            this.message.set(T.reloaded(info.name));
            this.reloaded.update((n) => n + 1);
          } catch (e) {
            // edited meanwhile: the next check asks
            if (toFsError(e).code !== 'document_edited') this.fail(e);
          }
        }
      }
    } finally {
      this.checking = false;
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
