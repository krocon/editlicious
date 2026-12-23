import { SettingsApi } from '../../core/settings/settings-api';
import { FakeSettingsApi } from '../../../testing/fake-settings-api';
import { TestBed } from '@angular/core/testing';
import { EditorApi } from '../../core/editor/editor-api';
import { WorkspaceApi } from '../../core/workspace/workspace-api';
import { RecoveryItem } from '../../core/workspace/workspace.models';
import { AskService } from '../../shared/ask/ask.service';
import { PickService } from '../../shared/pick/pick.service';
import { docInfo, FakeEditorApi, textFrame } from '../../../testing/fake-editor-api';
import { FakeWorkspaceApi } from '../../../testing/fake-workspace-api';
import { SettingsStore } from '../settings/settings.store';
import { DocumentsStore } from './documents.store';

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

/** Dirty in the store (last frame) and in the engine (what `info` answers). */
function markDirty(store: DocumentsStore, id: number, api?: FakeEditorApi) {
  const d = store.docs().find((x) => x.id === id)!;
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
    expect(store.docs().map((d) => d.info.path)).toEqual(['/a/one.txt', '/a/two.txt']);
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
    expect(api.sent('goTo')[0]).toEqual({ type: 'goTo', line: 5, ch: 2 });
    expect(api.sent('scrollTo')[0]).toEqual({ type: 'scrollTo', top: 3 });
    // markers come back and go into the session again (design 019)
    expect(api.sent('setMarkers')).toEqual([{ type: 'setMarkers', words: [null, 'row'] }]);
    const a = store.docs()[0];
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
    expect(store.docs().map((d) => d.info.path)).toEqual(['/c', '/a', '/b']);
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
      const paths = store.docs().map((d) => d.info.path);
      expect(paths).toEqual(['/r/notes.txt', '/r/plain.txt']);
      expect(api.opened).toEqual(['/r/plain.txt']);
      const back = store.docs()[0];
      expect(back.info.dirty).toBe(true);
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
      const back = store.docs().find((d) => d.info.dirty)!;
      expect(back.info.path).toBeNull();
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
      expect(store.docs().some((d) => d.info.path === '/b/data.bin')).toBe(false);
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
      expect(store.docs().some((d) => d.info.path === '/b/data.bin')).toBe(false);
      expect(asked.length).toBe(4);
    });

    it('asks once per file and opens the others all the same', async () => {
      const { store, api, answers, asked } = setup();
      await store.start();
      api.binary.add('/b/one.bin').add('/b/two.bin');
      answers.push('cancel', 'text');
      await store.openPaths(['/b/a.txt', '/b/one.bin', '/b/b.txt', '/b/two.bin']);
      expect(asked.length).toBe(2);
      expect(store.docs().map((d) => d.info.path)).toEqual(['/b/a.txt', '/b/b.txt', '/b/two.bin']);
      expect(store.active()?.info.path).toBe('/b/two.bin');
    });

    it('restores the session the way the user decided, without asking', async () => {
      const { store, api, ws, asked } = setup();
      api.binary.add('/s/data.bin').add('/s/now.bin');
      ws.session = {
        ...ws.session,
        files: [
          { path: '/s/a.txt', line: 0, ch: 0, top: 0, encoding: 'windows-1251' },
          { path: '/s/data.bin', line: 0, ch: 0, top: 0, asText: true },
          // looked like text last time, does not any more: no question at the start
          { path: '/s/now.bin', line: 0, ch: 0, top: 0 },
          { path: '/s/b.txt', line: 0, ch: 0, top: 0 },
        ],
      };
      await store.start();
      expect(asked).toEqual([]);
      expect(api.openedHow.map((o) => o.how)).toEqual([
        { encoding: 'windows-1251' },
        { asText: true },
        {},
        {},
      ]);
      expect(store.docs().map((d) => d.info.path)).toEqual(['/s/a.txt', '/s/data.bin', '/s/b.txt']);
      await store.persist();
      const files = ws.savedSessions.at(-1)!.files;
      expect(files.map((f) => [f.encoding, f.asText])).toEqual([
        ['windows-1251', undefined],
        [undefined, true],
        [undefined, undefined],
      ]);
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
      const { store, api, asked } = setup();
      await store.start();
      api.withNul.add('/l/app.log');
      await store.openPaths(['/l/app.log']);
      expect(asked).toEqual([]);
      expect(store.message()).toContain('NUL');
      expect(store.active()?.info.path).toBe('/l/app.log');
    });
  });
});
