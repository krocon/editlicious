import { TestBed } from '@angular/core/testing';
import { ActionService } from './action.service';
import { KeyboardDispatcher } from './keyboard-dispatcher';
import { OS } from './platform';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((f) => f()));

function setup() {
  TestBed.configureTestingModule({ providers: [{ provide: OS, useValue: 'other' }] });
  const actions = TestBed.inject(ActionService);
  const dispatcher = TestBed.inject(KeyboardDispatcher);
  const ran: string[] = [];
  const listener = (e: KeyboardEvent) => dispatcher.handle(e);
  document.addEventListener('keydown', listener);
  cleanups.push(() => document.removeEventListener('keydown', listener));
  const reg = (id: string) => actions.register(id, { run: () => ran.push(id) });
  dispatcher.setContextProvider((t) => (t?.closest('.ed') ? ['editor', 'global'] : ['global']));
  return { ran, reg };
}

function key(target: Element, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe('KeyboardDispatcher', () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML = `<div class="ed"><textarea id="ed" data-editor-input></textarea><input id="find" type="text"></div>
      <input id="t" type="text">`;
    document.body.appendChild(host);
  });
  afterEach(() => host.remove());
  const el = (id: string) => host.querySelector('#' + id)!;

  it('gives every key of the editor input to the actions', () => {
    const { ran, reg } = setup();
    reg('cursor.left');
    reg('edit.newline');
    reg('file.save');
    expect(key(el('ed'), 'ArrowLeft').defaultPrevented).toBe(true);
    key(el('ed'), 'Enter');
    key(el('ed'), 's', { ctrlKey: true });
    expect(ran).toEqual(['cursor.left', 'edit.newline', 'file.save']);
  });

  it('leaves the paste key to the browser where its paste event brings the text', () => {
    const { ran, reg } = setup();
    reg('edit.paste');
    const dispatcher = TestBed.inject(KeyboardDispatcher);
    const inner = host.querySelector('.ed')!;
    cleanups.push(dispatcher.attach(inner, { nativePaste: true }));
    let seen = 0;
    const count = () => void seen++;
    host.addEventListener('keydown', count);
    expect(key(el('ed'), 'v', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(ran).toEqual([]);
    // it is the editor's key all the same: the page around does not get it
    expect(seen).toBe(0);
  });

  it('lets plain typing through to the textarea', () => {
    const { ran } = setup();
    expect(key(el('ed'), 'a').defaultPrevented).toBe(false);
    expect(ran).toEqual([]);
  });

  it('other text fields keep their keys except Mod shortcuts', () => {
    const { ran, reg } = setup();
    reg('cursor.left');
    reg('file.open');
    expect(key(el('t'), 'ArrowLeft').defaultPrevented).toBe(false);
    key(el('t'), 'o', { ctrlKey: true });
    expect(ran).toEqual(['file.open']);
  });

  it('text fields in the editor keep clipboard, undo and select-all keys (bugfix 024)', () => {
    const { ran, reg } = setup();
    for (const id of [
      'edit.paste',
      'edit.copy',
      'edit.cut',
      'edit.undo',
      'edit.redo',
      'edit.selectAll',
    ]) {
      reg(id);
    }
    reg('file.save');
    // Ctrl+V in the find field: the browser pastes into the field, the document gets nothing
    for (const [k, init] of [
      ['v', { ctrlKey: true }],
      ['c', { ctrlKey: true }],
      ['x', { ctrlKey: true }],
      ['z', { ctrlKey: true }],
      ['y', { ctrlKey: true }],
      ['a', { ctrlKey: true }],
    ] as const) {
      expect(key(el('find'), k, init).defaultPrevented, k).toBe(false);
    }
    expect(ran).toEqual([]);
    // other shortcuts still work there, and the editor input still pastes into the document
    key(el('find'), 's', { ctrlKey: true });
    expect(key(el('ed'), 'v', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(ran).toEqual(['file.save', 'edit.paste']);
  });

  it('opens the menu bar on a lone Alt (Windows/Linux)', () => {
    const { ran, reg } = setup();
    const dispatcher = TestBed.inject(KeyboardDispatcher);
    const up = (e: KeyboardEvent) => dispatcher.keyup(e);
    document.addEventListener('keyup', up);
    cleanups.push(() => document.removeEventListener('keyup', up));
    reg('app.focusMenu');
    key(el('ed'), 'Alt', { altKey: true });
    el('ed').dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
    expect(ran).toEqual(['app.focusMenu']);
    // Alt as a modifier of another key does not count
    key(el('ed'), 'Alt', { altKey: true });
    key(el('ed'), 'x', { altKey: true });
    el('ed').dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
    expect(ran).toEqual(['app.focusMenu']);
  });

  it('ignores keys while composing', () => {
    const { ran, reg } = setup();
    reg('edit.newline');
    key(el('ed'), 'Enter', { isComposing: true });
    expect(ran).toEqual([]);
  });
});

describe('KeyboardDispatcher on an element (design 025 E7)', () => {
  it('listens only on its target, leaves the context menu alone and detaches', () => {
    TestBed.configureTestingModule({ providers: [{ provide: OS, useValue: 'other' }] });
    const actions = TestBed.inject(ActionService);
    const dispatcher = TestBed.inject(KeyboardDispatcher);
    const ran: string[] = [];
    actions.register('find.open', { run: () => ran.push('find.open') });
    dispatcher.setContextProvider(() => ['editor', 'global']);
    const inside = document.createElement('div');
    const outside = document.createElement('div');
    document.body.append(inside, outside);
    const detach = dispatcher.attach(inside, { contextMenu: false });
    const menuSpy = vi.spyOn(dispatcher, 'contextMenu');
    key(outside, 'f', { ctrlKey: true });
    expect(ran).toEqual([]);
    expect(key(inside, 'f', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(ran).toEqual(['find.open']);
    // unknown keys go on to the page
    const handled = vi.spyOn(Event.prototype, 'stopPropagation');
    key(inside, 'F19');
    expect(handled).not.toHaveBeenCalled();
    inside.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(menuSpy).not.toHaveBeenCalled();
    detach();
    key(inside, 'f', { ctrlKey: true });
    expect(ran).toEqual(['find.open']);
    inside.remove();
    outside.remove();
  });
});
