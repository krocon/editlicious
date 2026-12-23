import { SettingsApi } from '../../core/settings/settings-api';
import { FakeSettingsApi } from '../../../testing/fake-settings-api';
import { TestBed } from '@angular/core/testing';
import { EditorApi } from '../../core/editor/editor-api';
import { WorkspaceApi } from '../../core/workspace/workspace-api';
import { Refresh } from '../../core/editor/editor.models';
import { RecoveryItem } from '../../core/workspace/workspace.models';
import { AskService } from '../../shared/ask/ask.service';
import { PickService } from '../../shared/pick/pick.service';
import { docInfo, FakeEditorApi, textFrame } from '../../../testing/fake-editor-api';
import { FakeWorkspaceApi } from '../../../testing/fake-workspace-api';
import { FindStore } from '../find/find.store';
import { SettingsStore } from '../settings/settings.store';
import { docDirty, docName, docPath, DocumentsStore, LoadedDoc } from './documents.store';

function setup() {
  const api = new FakeEditorApi();
  const ws = new FakeWorkspaceApi();
  TestBed.configureTestingModule({
    providers: [
      { provide: SettingsApi, useClass: FakeSettingsApi },
      { provide: EditorApi, useValue: api },
      { provide: WorkspaceApi, useValue: ws },
    ],
  });
  const store = TestBed.inject(DocumentsStore);
  const ask = TestBed.inject(AskService);
  const answers: string[] = [];
  const asked: string[] = [];
  /** The buttons of every question, for the tests that look at them. */
  const buttons: string[][] = [];
  vi.spyOn(ask, 'ask').mockImplementation((q) => {
    asked.push(q.title);
    buttons.push(q.buttons.map((x) => x.id));
    return Promise.resolve(answers.shift() ?? q.cancel);
  });
  // the encoding picker answers with `picks` (nothing left = cancelled)
  const picks: (string | null)[] = [];
  const picked: string[][] = [];
  vi.spyOn(TestBed.inject(PickService), 'pick').mockImplementation((r) => {
    picked.push(r.options.map((o) => o.id));
    return Promise.resolve(picks.shift() ?? null);
  });
  return { api, ws, store, answers, asked, buttons, picks, picked };
}

/** Lets the work a click started (loading a tab) come to its end. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r));
};

/** Dirty in the store (last frame) and in the engine (what `info` answers). */
function markDirty(store: DocumentsStore, id: number, api?: FakeEditorApi) {
  const d = store.docs().find((x) => x.id === id) as LoadedDoc;
  const info = { ...d.info, dirty: true };
  store.onFrame(textFrame(['x'], { info }));
  const fake = api ?? (TestBed.inject(EditorApi) as FakeEditorApi);
  fake.infos.set(id, info);
}

describe('DocumentsStore', () => {
  it('starts with an empty document', async () => {
    const { store } = setup();
    await store.start();
    expect(store.docs().length).toBe(1);
    expect(store.active()?.info.path).toBeNull();
  });

  it('opens command-line files and replaces the untouched empty document', async () => {
    const { store, api } = setup();
    await store.start();
    await store.openPaths(['/a/one.txt', '/a/two.txt', '/a/one.txt']);
    expect(api.opened).toEqual(['/a/one.txt', '/a/two.txt']);
    expect(store.docs().map(docPath)).toEqual(['/a/one.txt', '/a/two.txt']);
    expect(store.active()?.info.path).toBe('/a/one.txt');
    expect(store.recent()[0]).toBe('/a/one.txt');
    expect(store.tabsVisible()).toBe(true);
  });

  it('restores the last session with caret and scroll', async () => {
    const { store, api, ws } = setup();
    ws.session = {
      version: 1,
      files: [
        { path: '/s/a.txt', line: 5, ch: 2, top: 3, markers: [null, 'row'] },
        { path: '/s/b.txt', line: 0, ch: 0, top: 0 },
      ],
      active: 1,
      recent: ['/s/a.txt'],
      tabs: 'show',
      findHistory: ['x'],
      replaceHistory: [],
    };
    await store.start();
    expect(store.docs().length).toBe(2);
    expect(store.active()?.info.path).toBe('/s/b.txt');
    // the other file is loaded when its tab is activated (design 037) – then caret, scroll and
    // markers come back
    store.activate(store.docs()[0].id);
    await settle();
    expect(store.active()?.info.path).toBe('/s/a.txt');
    expect(api.sent('goTo').at(-1)).toEqual({ type: 'goTo', line: 5, ch: 2 });
    expect(api.sent('scrollTo').at(-1)).toEqual({ type: 'scrollTo', top: 3 });
    // markers come back and go into the session again (design 019)
    expect(api.sent('setMarkers')).toEqual([{ type: 'setMarkers', words: [null, 'row'] }]);
    const a = store.docs()[0] as LoadedDoc;
    store.onFrame(textFrame(['x'], { info: a.info, markerWords: [null, 'row'] }));
    await store.persist();
    expect(ws.savedSessions.at(-1)?.files[0].markers).toEqual([null, 'row']);
    expect(ws.savedSessions.at(-1)?.files[1].markers).toBeUndefined();
    expect(store.tabsMode()).toBe('show');
  });

  it('follows the settings: no session restore, line ending of new files', async () => {
    const { store, api, ws } = setup();
    const settings = TestBed.inject(SettingsStore);
    settings.update({ restoreSession: false, newLineEnding: 'crlf' });
    ws.session = {
      version: 1,
      files: [{ path: '/s/a.txt', line: 0, ch: 0, top: 0 }],
      active: 0,
      recent: ['/s/a.txt'],
      tabs: 'auto',
      findHistory: [],
      replaceHistory: [],
    };
    await store.start();
    expect(api.opened).toEqual([]);
    expect(store.recent()).toEqual(['/s/a.txt']);
    expect(api.newLineEndings).toEqual(['crlf']);
    expect(store.active()?.info.lineEnding).toBe('crlf');
  });

  it('reads again or converts in another encoding (design 010 E2)', async () => {
    const { store, api, answers, asked } = setup();
    await store.start();
    await store.openPaths(['/e/a.txt']);
    const id = store.activeId()!;
    answers.push('reopen');
    await store.changeEncoding(id, 'windows-1252');
    expect(api.reloads).toEqual([id]);
    expect(api.reloadEncodings).toEqual(['windows-1252']);
    expect(store.reloaded()).toBe(1);
    answers.push('convert');
    await store.changeEncoding(id, 'UTF-16LE');
    expect(api.saved.at(-1)).toEqual({ id, req: { encoding: 'UTF-16LE' } });
    answers.push('cancel');
    await store.changeEncoding(id, 'KOI8-R');
    expect(api.saved.length).toBe(1);
    expect(asked.length).toBe(3);
  });

  it('asks before overwriting changes made on disk (design 013)', async () => {
    const { store, api, answers, asked } = setup();
    await store.start();
    await store.openPaths(['/d/a.log']);
    const id = store.activeId()!;
    api.saveError = { code: 'changed_on_disk', message: 'changed', path: '/d/a.log' };
    answers.push('overwrite');
    expect(await store.save(id)).toBe(true);
    expect(asked).toEqual(['File changed on disk']);
    expect(api.saved.map((x) => x.req)).toEqual([{}, { force: true }]);
  });

  it('warns once before saving characters that could not be read', async () => {
    const { store, api, answers, asked } = setup();
    await store.start();
    await store.openPaths(['/d/b.csv']);
    const d = store.active()!;
    store.onFrame(textFrame(['x'], { info: { ...d.info, decodeErrors: true } }));
    answers.push('cancel');
    expect(await store.save(d.id)).toBe(false);
    expect(api.saved.length).toBe(0);
    answers.push('save');
    expect(await store.save(d.id)).toBe(true);
    expect(asked).toEqual(['Unreadable characters', 'Unreadable characters']);
  });

  it('asks the engine whether a file is unsaved, not only the last frame', async () => {
    const { store, api, answers, asked } = setup();
    await store.start();
    const id = store.activeId()!;
    // a running replace-all: the engine knows, the frame does not yet
    api.infos.set(id, { ...store.active()!.info, dirty: true });
    answers.push('cancel');
    expect(await store.close()).toBe(false);
    expect(asked).toEqual(['Unsaved changes']);
  });

  it('asks before closing unsaved changes', async () => {
    const { store, answers, asked } = setup();
    await store.start();
    const id = store.activeId()!;
    markDirty(store, id);
    answers.push('cancel');
    expect(await store.close()).toBe(false);
    expect(asked).toEqual(['Unsaved changes']);
    answers.push('discard');
    expect(await store.close()).toBe(true);
    expect(store.docs().length).toBe(1); // a fresh empty document
    expect(store.activeId()).not.toBe(id);
  });

  it('saves new documents through "Save as" and remembers the path', async () => {
    const { store, api, ws } = setup();
    await store.start();
    ws.saveAnswer = null;
    expect(await store.save()).toBe(false);
    ws.saveAnswer = '/out/new file.txt';
    expect(await store.save()).toBe(true);
    expect(api.saved.at(-1)?.req).toEqual({ path: '/out/new file.txt' });
    expect(store.active()?.info.path).toBe('/out/new file.txt');
    expect(store.recent()).toContain('/out/new file.txt');
  });

  it('offers UTF-8 when a character cannot be stored', async () => {
    const { store, api, answers } = setup();
    await store.openPaths(['/a/legacy.txt']);
    api.saveError = { code: 'unmappable_character', message: '2:4' };
    answers.push('utf8');
    expect(await store.save()).toBe(true);
    expect(api.saved.map((s) => s.req.encoding)).toEqual([undefined, 'UTF-8']);
  });

  it('quits after asking, keeping the session', async () => {
    const { store, ws, answers } = setup();
    await store.openPaths(['/a/x.txt']);
    markDirty(store, store.activeId()!);
    answers.push('cancel');
    await store.quit();
    expect(ws.quitCalls).toBe(0);
    answers.push('discard');
    await store.quit();
    expect(ws.quitCalls).toBe(1);
    expect(ws.savedSessions.at(-1)?.files.map((f) => f.path)).toEqual(['/a/x.txt']);
  });

  it('reloads unchanged files changed on disk and asks for edited ones', async () => {
    const { store, api, answers, asked } = setup();
    await store.openPaths(['/a/one.txt', '/a/two.txt']);
    const [one, two] = store.docs();
    api.disk.set(one.id, { changed: true, missing: false });
    api.disk.set(two.id, { changed: true, missing: false });
    markDirty(store, two.id);
    answers.push('keep');
    await store.checkDisk();
    expect(api.reloads).toEqual([one.id]);
    expect(asked).toEqual(['File changed on disk']);
    expect(store.reloaded()).toBe(1);
  });

  it('switches and reorders tabs', async () => {
    const { store } = setup();
    await store.openPaths(['/a', '/b', '/c']);
    store.activate(store.docs()[0].id);
    store.next(-1);
    expect(store.active()?.info.path).toBe('/c');
    store.move(store.docs()[2].id, 0);
    expect(store.docs().map(docPath)).toEqual(['/c', '/a', '/b']);
    expect(docInfo().name).toBe('Untitled');
  });

  it('says where the complete copy is when writing in place broke off (design 033)', async () => {
    const { store, api } = setup();
    await store.start();
    await store.openPaths(['/d/linked.txt']);
    api.saveError = {
      code: 'write_interrupted',
      message: 'disk full',
      path: '/d/.linked.txt.editlicious-1-2.tmp',
    };
    expect(await store.save()).toBe(false);
    expect(store.message()).toContain('/d/.linked.txt.editlicious-1-2.tmp');
    expect(store.message()).toContain('incomplete');
  });

  it('asks before saving a file whose bytes the encoding would change (design 035)', async () => {
    const { store, api, answers, asked } = setup();
    await store.start();
    await store.openPaths(['/j/nec.txt']);
    const d = store.active()!;
    const info = { ...d.info, encoding: 'Shift_JIS', inexactEncoding: true };
    store.onFrame(textFrame(['≒'], { info }));
    answers.push('cancel');
    expect(await store.save()).toBe(false);
    expect(asked).toEqual(['Bytes would change']);
    expect(api.saved.length).toBe(0);
    answers.push('save');
    expect(await store.save()).toBe(true);
    // asked once per document
    store.onFrame(textFrame(['≒'], { info }));
    expect(await store.save()).toBe(true);
    expect(asked.length).toBe(2);
  });

  describe('a session is restored without loading everything (design 037)', () => {
    const three = (ws: FakeWorkspaceApi, active = 1) => {
      ws.session = {
        ...ws.session,
        files: [
          { path: '/s/a.log', line: 1, ch: 2, top: 3 },
          { path: '/s/b.log', line: 4, ch: 5, top: 6, markers: ['row'] },
          { path: '/s/c.log', line: 7, ch: 8, top: 9, encoding: 'windows-1251' },
        ],
        active,
      };
    };
    // the fake engine names a document by its whole path: compare by the file name
    const file = (d: { loaded: boolean } & Parameters<typeof docPath>[0]) =>
      (docPath(d) ?? '').split('/').pop();
    const tabs = (store: DocumentsStore) => store.docs().map((d) => [file(d), d.loaded]);

    it('opens only the active file; the tabs of the others are there at once', async () => {
      const { store, api, ws } = setup();
      three(ws);
      await store.start();
      expect(api.opened).toEqual(['/s/b.log']);
      expect(tabs(store)).toEqual([
        ['a.log', false],
        ['b.log', true],
        ['c.log', false],
      ]);
      expect(store.active()?.info.path).toBe('/s/b.log');
      expect(api.sent('goTo')).toEqual([{ type: 'goTo', line: 4, ch: 5 }]);
      expect(store.tabsVisible()).toBe(true);
      // one cheap call names all the tabs
      expect(ws.fileNameCalls).toEqual([['/s/a.log', '/s/b.log', '/s/c.log']]);
    });

    it('loads a tab when it is activated – by click, by stepping, by its number', async () => {
      const { store, api, ws } = setup();
      three(ws);
      await store.start();
      store.next(); // b → c
      await settle();
      expect(api.openedHow.at(-1)).toEqual({ path: '/s/c.log', how: { encoding: 'windows-1251' } });
      expect(store.active()?.info.path).toBe('/s/c.log');
      expect(api.sent('goTo').at(-1)).toEqual({ type: 'goTo', line: 7, ch: 8 });
      expect(api.sent('scrollTo').at(-1)).toEqual({ type: 'scrollTo', top: 9 });
      // the tab kept its place
      expect(tabs(store)).toEqual([
        ['a.log', false],
        ['b.log', true],
        ['c.log', true],
      ]);
      store.activate(store.docs()[0].id);
      await settle();
      expect(api.opened).toEqual(['/s/b.log', '/s/c.log', '/s/a.log']);
      expect(store.active()?.info.path).toBe('/s/a.log');
      // loaded tabs are not loaded again
      store.next();
      store.next();
      await settle();
      expect(api.opened.length).toBe(3);
    });

    it('goes on to the tab asked for last while another is still loading', async () => {
      const { store, api, ws } = setup();
      three(ws, 0);
      await store.start();
      const [, b, c] = store.docs();
      // two clicks in a row, and one on a tab that is loading already
      store.activate(b.id);
      store.activate(c.id);
      store.activate(c.id);
      await settle();
      expect(api.opened).toEqual(['/s/a.log', '/s/b.log', '/s/c.log']);
      expect(store.active()?.info.path).toBe('/s/c.log');
      // the one passed over is loaded too – ready when the user comes back
      expect(tabs(store).map((t) => t[1])).toEqual([true, true, true]);
    });

    it('drops files that are gone at the start and tabs whose file cannot be read', async () => {
      const { store, api, ws } = setup();
      three(ws, 0);
      ws.gone.add('/s/b.log');
      await store.start();
      expect(tabs(store)).toEqual([
        ['a.log', true],
        ['c.log', false],
      ]);
      expect(store.message()).toContain('b.log');
      // deleted after the start: the message comes when the tab is activated, the tab goes
      api.openErrors.set('/s/c.log', { code: 'not_found', message: 'gone', path: '/s/c.log' });
      store.activate(store.docs()[1].id);
      await settle();
      expect(store.message()).toContain('could not be opened');
      expect(tabs(store)).toEqual([['a.log', true]]);
      expect(store.active()?.info.path).toBe('/s/a.log');
    });

    it('loads the next tab when the active file of the session cannot be read', async () => {
      const { store, api, ws } = setup();
      three(ws, 1);
      api.openErrors.set('/s/b.log', {
        code: 'permission_denied',
        message: 'no',
        path: '/s/b.log',
      });
      await store.start();
      expect(store.active()?.info.path).toBe('/s/a.log');
      expect(tabs(store)).toEqual([
        ['a.log', true],
        ['c.log', false],
      ]);
    });

    it('keeps tabs that were never looked at in the session, unchanged', async () => {
      const { store, ws } = setup();
      three(ws);
      await store.start();
      await store.persist();
      const saved = ws.savedSessions.at(-1)!;
      expect(saved.files[0]).toEqual(ws.session.files[0]);
      expect(saved.files[2]).toEqual(ws.session.files[2]);
      expect(saved.files.map((f) => f.path)).toEqual(['/s/a.log', '/s/b.log', '/s/c.log']);
      expect(saved.active).toBe(1);
      // the names of tabs that are not loaded come from the backend
      expect(store.docs().map(docName)).toEqual(['a.log', '/s/b.log', 'c.log']);
    });

    it('asks nothing about tabs that are not loaded: quit, save all, close, close all', async () => {
      const { store, api, ws, asked } = setup();
      three(ws);
      await store.start();
      expect(await store.saveAll()).toBe(true);
      await store.checkDisk();
      expect(api.reloads).toEqual([]);
      // closing a tab does not load it
      expect(await store.close(store.docs()[2].id)).toBe(true);
      expect(tabs(store).length).toBe(2);
      expect(api.opened).toEqual(['/s/b.log']);
      // closing the active one moves on to the tab beside it – which is loaded then
      expect(await store.close()).toBe(true);
      await settle();
      expect(store.active()?.info.path).toBe('/s/a.log');
      await store.quit();
      expect(ws.quitCalls).toBe(1);
      expect(asked).toEqual([]);
    });

    it('closes all tabs without loading any', async () => {
      const { store, api, ws } = setup();
      three(ws);
      await store.start();
      expect(await store.closeAll()).toBe(true);
      expect(api.opened).toEqual(['/s/b.log']);
      expect(store.docs().length).toBe(1);
      expect(store.active()?.info.path).toBeNull();
    });

    it('opening the file of a tab that is not loaded uses that tab', async () => {
      const { store, api, ws } = setup();
      three(ws, 0);
      await store.start();
      await store.openPaths(['/s/c.log', '/x/new.txt']);
      expect(tabs(store)).toEqual([
        ['a.log', true],
        ['b.log', false],
        ['c.log', true],
        ['new.txt', true],
      ]);
      expect(api.openedHow[1]).toEqual({ path: '/s/c.log', how: { encoding: 'windows-1251' } });
      // … and so does a file an AI opened
      store.adopt(docInfo({ id: 77, path: '/s/b.log', name: 'b.log' }), true);
      expect(tabs(store)[1]).toEqual(['b.log', true]);
      expect(store.docs().length).toBe(4);
      expect(store.activeId()).toBe(77);
      expect(store.docs()[1].markers).toEqual(['row']);
    });

    it('moves tabs and shows the name of the active one, loaded or not', async () => {
      const { store, ws } = setup();
      three(ws);
      await store.start();
      store.move(store.docs()[2].id, 0);
      expect(tabs(store).map((t) => t[0])).toEqual(['c.log', 'a.log', 'b.log']);
      await store.persist();
      expect(ws.savedSessions.at(-1)!.files.map((f) => f.path)).toEqual([
        '/s/c.log',
        '/s/a.log',
        '/s/b.log',
      ]);
      expect(ws.savedSessions.at(-1)!.active).toBe(2);
      TestBed.tick();
      expect(ws.titles.at(-1)).toContain('/s/b.log');
    });

    it('opens files from the command line at once, as before', async () => {
      const { store, api, ws } = setup();
      three(ws);
      api.paths = ['/c/one.txt', '/c/two.txt'];
      await store.start();
      expect(api.opened).toEqual(['/c/one.txt', '/c/two.txt']);
      expect(tabs(store).every((t) => t[1])).toBe(true);
    });
  });

  describe('recovery after a crash (design 036)', () => {
    const item = (over: Partial<RecoveryItem>): RecoveryItem => ({
      key: 'k.edj',
      path: '/r/notes.txt',
      name: 'notes.txt',
      savedMs: 1_766_500_000_000,
      state: 'ready',
      ...over,
    });

    it('offers what a run that died left behind: restore, discard, later', async () => {
      const { store, ws, api, answers, asked, buttons } = setup();
      ws.orphans = [
        item({ key: 'a.edj' }),
        item({ key: 'b.edj', path: null, name: '' }),
        item({ key: 'c.edj', path: '/r/other.txt', name: 'other.txt' }),
      ];
      // the session knows the restored file too: it is not opened a second time
      ws.session = {
        ...ws.session,
        files: [
          { path: '/r/notes.txt', line: 0, ch: 0, top: 0 },
          { path: '/r/plain.txt', line: 0, ch: 0, top: 0 },
        ],
      };
      // what the engine knows about the restored document (the fake hands out ids from 900)
      const restored = docInfo({ id: 900, path: '/r/notes.txt', name: 'notes.txt', dirty: true });
      api.infos.set(900, restored);
      answers.push('restore', 'discard', 'later');
      await store.start();
      expect(asked.slice(0, 3)).toEqual(Array(3).fill('Unsaved changes found'));
      expect(buttons[0]).toEqual(['later', 'discard', 'restore']);
      expect(ws.restored).toEqual(['a.edj']);
      expect(ws.discarded).toEqual(['b.edj']);
      expect(ws.orphans.map((o) => o.key)).toEqual(['c.edj']);
      const paths = store.docs().map(docPath);
      expect(paths).toEqual(['/r/notes.txt', '/r/plain.txt']);
      expect(api.opened).toEqual([]);
      expect(docDirty(store.docs()[0])).toBe(true);
      // the session's other file has its tab, but was not read
      expect(store.docs()[1].loaded).toBe(false);
      expect(store.recent()).toContain('/r/notes.txt');
      // journalling follows the setting, from the start
      expect(ws.recoveryEnabled).toEqual([true]);
    });

    it('brings a document whose file changed back unnamed, and says what cannot be restored', async () => {
      const { store, ws, answers, buttons } = setup();
      ws.orphans = [
        item({ key: 'd.edj', state: 'detached' }),
        item({ key: 'e.edj', state: 'baseChanged' }),
        item({ key: 'f.edj', state: 'damaged', path: null, name: '' }),
      ];
      // "restore" is not offered where nothing can be restored – and not obeyed either
      answers.push('restore', 'restore', 'discard');
      await store.start();
      expect(buttons.slice(0, 3)).toEqual([
        ['later', 'discard', 'restore'],
        ['later', 'discard'],
        ['later', 'discard'],
      ]);
      expect(ws.restored).toEqual(['d.edj']);
      expect(ws.discarded).toEqual(['f.edj']);
      expect(ws.orphans.map((o) => o.key)).toEqual(['e.edj']);
      const back = store.docs().find(docDirty)!;
      expect(docPath(back)).toBeNull();
    });

    it('says when the end of a backup was damaged or restoring failed', async () => {
      const { store, ws, answers } = setup();
      ws.orphans = [item({ key: 'a.edj' })];
      ws.restoredAs['a.edj'] = { complete: false };
      answers.push('restore');
      await store.start();
      expect(store.message()).toContain('the last changes are missing');

      ws.orphans = [item({ key: 'g.edj' })];
      ws.restoreError = { code: 'recovery_base_changed', message: 'changed', path: '/r/notes.txt' };
      answers.push('restore');
      await store.recover();
      expect(store.message()).toContain('could not be restored');
      expect(store.message()).toContain('changed since the backup');
    });

    it('follows the setting, writes on blur and reports a backup that fails', async () => {
      const { store, ws } = setup();
      const settings = TestBed.inject(SettingsStore);
      settings.update({ crashRecovery: false });
      ws.orphans = [item({ key: 'a.edj' })];
      await store.start();
      // switched off: nothing is written – what an earlier crash left is offered all the same
      expect(ws.recoveryEnabled).toEqual([false]);
      expect(ws.orphans.length).toBe(1);
      store.onWindowBlur();
      expect(ws.recoveryFlushes).toBe(0);
      settings.update({ crashRecovery: true });
      TestBed.tick();
      expect(ws.recoveryEnabled).toEqual([false, true]);
      store.onWindowBlur();
      expect(ws.recoveryFlushes).toBe(1);

      await store.openPaths(['/a/big.log']);
      const id = store.activeId()!;
      ws.recoveryStatus?.({ kind: 'failed', id });
      expect(store.message()).toContain('cannot be backed up');
      ws.recoveryStatus?.({ kind: 'resumed', id });
      expect(store.message()).toContain('backed up again');
    });

    it('answers without asking in an end-to-end run', async () => {
      const { store, ws, asked } = setup();
      ws.orphans = [item({ key: 'a.edj' }), item({ key: 'b.edj', path: null, name: '' })];
      ws.autoAnswer = 'restore';
      await store.start();
      expect(asked).toEqual([]);
      expect(ws.restored).toEqual(['a.edj', 'b.edj']);
    });
  });

  describe('files that do not look like text (design 032)', () => {
    it('asks and opens as text, with an encoding, or not at all', async () => {
      const { store, api, answers, asked, picks, picked } = setup();
      await store.start();
      api.binary.add('/b/data.bin');

      answers.push('cancel');
      await store.openPaths(['/b/data.bin']);
      expect(asked).toEqual(['Not a text file?']);
      expect(store.docs().some((d) => docPath(d) === '/b/data.bin')).toBe(false);
      // cancelled: no failure message
      expect(store.message()).toBe('');

      answers.push('text');
      await store.openPaths(['/b/data.bin']);
      expect(api.openedHow.at(-1)).toEqual({ path: '/b/data.bin', how: { asText: true } });
      expect(store.active()?.how).toEqual({ asText: true });
      await store.close();

      answers.push('encoding');
      picks.push('windows-1252');
      await store.openPaths(['/b/data.bin']);
      expect(picked).toEqual([api.encodings]);
      expect(api.openedHow.at(-1)?.how).toEqual({ encoding: 'windows-1252' });
      expect(store.active()?.info.encoding).toBe('windows-1252');
      await store.close();

      // the picker cancelled: nothing opens
      answers.push('encoding');
      await store.openPaths(['/b/data.bin']);
      expect(store.docs().some((d) => docPath(d) === '/b/data.bin')).toBe(false);
      expect(asked.length).toBe(4);
    });

    it('asks once per file and opens the others all the same', async () => {
      const { store, api, answers, asked } = setup();
      await store.start();
      api.binary.add('/b/one.bin').add('/b/two.bin');
      answers.push('cancel', 'text');
      await store.openPaths(['/b/a.txt', '/b/one.bin', '/b/b.txt', '/b/two.bin']);
      expect(asked.length).toBe(2);
      expect(store.docs().map(docPath)).toEqual(['/b/a.txt', '/b/b.txt', '/b/two.bin']);
      expect(store.active()?.info.path).toBe('/b/two.bin');
    });

    it('restores the session the way the user decided, without asking', async () => {
      const { store, api, ws, asked, answers } = setup();
      api.binary.add('/s/data.bin').add('/s/now.bin');
      ws.session = {
        ...ws.session,
        files: [
          { path: '/s/a.txt', line: 0, ch: 0, top: 0, encoding: 'windows-1251' },
          { path: '/s/data.bin', line: 0, ch: 0, top: 0, asText: true },
          // looked like text last time, does not any more
          { path: '/s/now.bin', line: 0, ch: 0, top: 0 },
          { path: '/s/b.txt', line: 0, ch: 0, top: 0 },
        ],
      };
      await store.start();
      // the active file is read with what was decided; the others wait for their tab (037)
      expect(asked).toEqual([]);
      expect(api.openedHow).toEqual([{ path: '/s/a.txt', how: { encoding: 'windows-1251' } }]);
      // never looked at: back into the session as they came out of it
      await store.persist();
      const kept = ws.savedSessions.at(-1)!.files;
      expect(kept.map((f) => [f.path, f.encoding, f.asText])).toEqual([
        ['/s/a.txt', 'windows-1251', undefined],
        ['/s/data.bin', undefined, true],
        ['/s/now.bin', undefined, undefined],
        ['/s/b.txt', undefined, undefined],
      ]);
      // activated: opened as text without a question
      store.activate(store.docs()[1].id);
      await settle();
      expect(asked).toEqual([]);
      expect(api.openedHow.at(-1)).toEqual({ path: '/s/data.bin', how: { asText: true } });
      expect(store.active()?.how).toEqual({ asText: true });
      // the file that turned binary since: the question comes when its tab is activated
      answers.push('cancel');
      store.activate(store.docs()[2].id);
      await settle();
      expect(asked).toEqual(['Not a text file?']);
      expect(store.docs().map(docPath)).toEqual(['/s/a.txt', '/s/data.bin', '/s/b.txt']);
      expect(store.active()?.info.path).toBe('/s/data.bin');
    });

    it('remembers an encoding chosen later and reloads with it', async () => {
      const { store, api, ws, answers } = setup();
      await store.start();
      await store.openPaths(['/e/a.txt']);
      const id = store.activeId()!;
      answers.push('reopen');
      await store.changeEncoding(id, 'windows-1252');
      expect(store.active()?.how).toEqual({ encoding: 'windows-1252' });
      await store.persist();
      expect(ws.savedSessions.at(-1)?.files[0].encoding).toBe('windows-1252');
      // changed on disk: read again in the chosen encoding
      api.disk.set(id, { changed: true, missing: false });
      await store.checkDisk();
      expect(api.reloadEncodings.at(-1)).toBe('windows-1252');
      // converting is a decision too
      answers.push('convert');
      await store.changeEncoding(id, 'UTF-16LE');
      expect(store.active()?.how).toEqual({ encoding: 'UTF-16LE' });
    });

    it('reloads a file opened as text as text', async () => {
      const { store, api, answers } = setup();
      await store.start();
      api.binary.add('/b/data.bin');
      answers.push('text');
      await store.openPaths(['/b/data.bin']);
      const id = store.activeId()!;
      api.disk.set(id, { changed: true, missing: false });
      await store.checkDisk();
      expect(api.reloadAsText.at(-1)).toBe(true);
    });

    it('says that a file holds NUL bytes', async () => {
      // (the tests of growing files follow below)
      const { store, api, asked } = setup();
      await store.start();
      api.withNul.add('/l/app.log');
      await store.openPaths(['/l/app.log']);
      expect(asked).toEqual([]);
      expect(store.message()).toContain('NUL');
      expect(store.active()?.info.path).toBe('/l/app.log');
    });
  });

  describe('files that grow (design 038)', () => {
    afterEach(() => vi.useRealTimers());

    /** One open, unchanged file; `follow` as the frame of its view says it. */
    async function one(path = '/l/app.log') {
      const s = setup();
      await s.store.start();
      await s.store.openPaths([path]);
      const id = s.store.activeId()!;
      const info = () => (s.store.docs().find((d) => d.id === id) as LoadedDoc).info;
      const follow = (on: boolean) =>
        s.store.onFrame(textFrame(['x'], { info: info(), follow: on }));
      return { ...s, id, info, follow };
    }

    it('takes the new end of a file that grew, without reading the file again', async () => {
      const { store, api, id, info } = await one();
      api.refreshKinds.set(id, 'appended');
      api.infos.set(id, { ...info(), lineCount: 9 });
      await store.checkDisk();
      expect(api.reloads).toEqual([]);
      expect(store.active()?.info.lineCount).toBe(9);
      // the view asks for a fresh frame
      expect(store.reloaded()).toBe(1);
      expect(store.message()).toContain('app.log');
    });

    it('reads a rewritten file whole, with its progress', async () => {
      const { store, api, id } = await one();
      api.refreshKinds.set(id, 'rewritten');
      await store.checkDisk();
      expect(api.reloads).toEqual([id]);
      expect(api.reloadsWithProgress).toBe(1);
      expect(store.loading()).toBeNull();
    });

    /** What the engine's clock sends for a document that follows. */
    const tick = async (api: FakeEditorApi, id: number, kind: Refresh['kind']) => {
      api.refreshed!({ kind, info: api.infos.get(id) ?? docInfo({ id }) });
      await settle();
    };

    it('knows from the frames which documents follow – the clock is the engine’s', async () => {
      const { store, api, id, follow } = await one();
      expect(api.refreshed).not.toBeNull();
      follow(true);
      expect(store.following().has(id)).toBe(true);
      // no timer of its own: a covered window would let it stand still
      vi.useFakeTimers();
      await vi.advanceTimersByTimeAsync(5000);
      expect(api.refreshes).toEqual([]);
      follow(false);
      expect(store.following().size).toBe(0);
    });

    it('shows what was appended while it follows, without announcing every line', async () => {
      const { store, api, id, info, follow } = await one();
      follow(true);
      store.message.set('');
      api.infos.set(id, { ...info(), lineCount: 5 });
      await tick(api, id, 'appended');
      expect(store.active()?.info.lineCount).toBe(5);
      expect(store.reloaded()).toBe(1);
      expect(store.message()).toBe('');
      // a file in a tab behind follows too, but the view on screen is not asked to draw
      await store.openPaths(['/l/front.txt']);
      api.infos.set(id, { ...info(), lineCount: 6 });
      await tick(api, id, 'appended');
      expect((store.docs().find((d) => d.id === id) as LoadedDoc).info.lineCount).toBe(6);
      expect(store.reloaded()).toBe(1);
    });

    it('reads a rotated file again and goes on following; asks nothing', async () => {
      const { store, api, id, follow, asked } = await one();
      follow(true);
      await tick(api, id, 'rewritten');
      expect(api.reloads).toEqual([id]);
      expect(api.reloadsWithProgress).toBe(1);
      expect(store.following().has(id)).toBe(true);
      expect(asked).toEqual([]);
    });

    it('says once that the file is gone, and goes on when it is back', async () => {
      const { store, api, id, follow } = await one();
      follow(true);
      await tick(api, id, 'missing');
      expect(store.message()).toContain('no longer exists');
      store.message.set('');
      // the window gets the focus meanwhile: said again there, but not by the clock
      await tick(api, id, 'missing');
      expect(store.message()).toBe('');
      expect(store.following().has(id)).toBe(true);
      await tick(api, id, 'rewritten');
      expect(api.reloads).toEqual([id]);
      // gone again: said again
      await tick(api, id, 'missing');
      expect(store.message()).toContain('no longer exists');
    });

    it('never asks from the clock: a changed document waits for the window to get the focus', async () => {
      const { store, api, id, follow, asked, answers } = await one();
      markDirty(store, id, api);
      follow(true);
      await tick(api, id, 'rewritten');
      expect(asked).toEqual([]);
      expect(api.reloads).toEqual([]);
      api.refreshKinds.set(id, 'rewritten');
      answers.push('keep');
      await store.checkDisk();
      expect(asked).toEqual(['File changed on disk']);
    });

    it('forgets a followed tab that is closed, also when a late frame or tick arrives', async () => {
      const { store, api, id, info, follow } = await one();
      follow(true);
      const last = info();
      await store.close(id);
      expect(store.following().size).toBe(0);
      store.onFrame(textFrame(['x'], { info: last, follow: true }));
      expect(store.following().size).toBe(0);
      api.refreshed!({ kind: 'rewritten', info: last });
      await settle();
      expect(api.reloads).toEqual([]);
    });

    it('starts to follow with a look at the file, and not with unsaved changes', async () => {
      const { store, api, id } = await one();
      await store.toggleFollow();
      expect(api.sent('setFollow')).toEqual([{ type: 'setFollow', follow: true }]);
      expect(store.following().has(id)).toBe(true);
      // what is new comes at once, not with the next tick
      expect(api.refreshes).toEqual([id]);
      await store.toggleFollow();
      expect(store.following().size).toBe(0);
      markDirty(store, id, api);
      await store.toggleFollow();
      expect(api.sent('setFollow')).toHaveLength(2);
      expect(store.message()).toContain('unsaved changes');
    });

    it('puts the lines with a match into a new tab – or those without', async () => {
      const { store, api, id } = await one();
      const find = TestBed.inject(FindStore);
      find.pattern.set('ERROR');
      find.regex.set(true);
      api.extractAnswer = docInfo({
        id: 77,
        name: 'Untitled',
        path: null,
        dirty: true,
        lineCount: 3,
      });
      await store.extractLines(false);
      expect(api.extracted).toEqual([{ id, query: find.query(), invert: false }]);
      expect(api.extracted[0].query).toMatchObject({ pattern: 'ERROR', regex: true });
      expect(store.activeId()).toBe(77);
      expect(store.docs()).toHaveLength(2);
      expect(store.loading()).toBeNull();
      store.activate(id);
      await store.extractLines(true);
      expect(api.extracted[1].invert).toBe(true);
    });

    it('opens no tab when no line fits, and none without a pattern', async () => {
      const { store, api } = await one();
      const find = TestBed.inject(FindStore);
      await store.extractLines(false);
      expect(api.extracted).toEqual([]);
      expect(store.message()).toContain('search');
      find.pattern.set('nothing like it');
      api.extractAnswer = null;
      await store.extractLines(false);
      expect(store.docs()).toHaveLength(1);
      expect(store.message()).toContain('No line');
    });

    it('stops a running extraction when the action is run again', async () => {
      const { store, api } = await one();
      TestBed.inject(FindStore).pattern.set('x');
      let open!: () => void;
      api.extractGate = new Promise<void>((r) => (open = r));
      api.extractAnswer = docInfo({ id: 78, name: 'Untitled', path: null });
      const running = store.extractLines(false);
      expect(store.loading()).not.toBeNull();
      await store.extractLines(false);
      expect(api.cancelled).toHaveLength(1);
      expect(api.extracted).toHaveLength(1);
      open();
      await running;
      expect(store.docs()).toHaveLength(1);
      expect(store.loading()).toBeNull();
      expect(store.message()).toContain('Stopped');
    });

    it('says what is wrong with the pattern', async () => {
      const { store, api } = await one();
      TestBed.inject(FindStore).pattern.set('(');
      api.extractAnswer = { error: { code: 'invalid_search', message: 'x', path: null } };
      await store.extractLines(false);
      expect(store.docs()).toHaveLength(1);
      expect(store.message()).not.toBe('');
    });
  });
});
