import { TestBed } from '@angular/core/testing';
import { OS } from '../../core/actions/platform';
import { EditorApi } from '../../core/editor/editor-api';
import { setLanguage } from '../../core/i18n/i18n';
import { MenuApi, MenuSpec } from '../../core/menu/menu-api';
import { SettingsApi } from '../../core/settings/settings-api';
import { WorkspaceApi } from '../../core/workspace/workspace-api';
import { FakeEditorApi } from '../../../testing/fake-editor-api';
import { FakeSettingsApi } from '../../../testing/fake-settings-api';
import { FakeWorkspaceApi } from '../../../testing/fake-workspace-api';
import { buildMenuModel, isRadio, menuChord, menuLabel, resolveMenu, toSpec } from './menu-model';
import { MenuService } from './menu.service';

const look = {
  label: (id: string) => `L:${id}`,
  enabled: () => true,
  checked: (id: string) => (id === 'view.tabs.auto' ? true : undefined),
  chord: (id: string) => (id === 'file.save' ? 'Mod+s' : ''),
};

const ids = (items: ReturnType<typeof buildMenuModel>[number]['items']): string[] =>
  items.flatMap((i) => (i.kind === 'action' ? [i.id] : i.kind === 'submenu' ? ids(i.items) : []));

describe('menu model', () => {
  it('puts About, Settings and Quit into the app menu on macOS', () => {
    const mac = buildMenuModel('mac', { recent: [], open: [] }).flatMap((m) => ids(m.items));
    const other = buildMenuModel('other', { recent: [], open: [] }).flatMap((m) => ids(m.items));
    for (const id of ['app.about', 'app.quit', 'app.settings', 'view.toggleMenuBar']) {
      expect(mac).not.toContain(id);
      expect(other).toContain(id);
    }
  });

  it('lists recent and open files by name', () => {
    const [file, , view] = buildMenuModel('other', { recent: ['a.txt', 'b.log'], open: ['x'] });
    expect(ids(file.items)).toContain('file.recent.2');
    const sw = view.items.find((i) => i.kind === 'submenu' && i.label === 'Switch to');
    expect(sw && sw.kind === 'submenu' && sw.items[0]).toEqual({
      kind: 'action',
      id: 'file.switch.1',
      label: 'x',
    });
  });

  it('resolves labels, checks and shortcuts and strips them for Rust', () => {
    const menus = resolveMenu(buildMenuModel('other', { recent: [], open: [] }), look, 'other');
    const save = menus[0].items.find((i) => i.kind === 'action' && i.id === 'file.save');
    expect(save).toMatchObject({ label: 'L:file.save', accelerator: 'Mod+s', shortcut: 'Ctrl+S' });
    const spec = JSON.stringify(toSpec(menus));
    expect(spec).not.toContain('"shortcut":');
    expect(spec).toContain('"checked":true');
  });

  it('shows only chords the native menu can take', () => {
    expect(menuChord(['Tab', 'Mod+]'])).toBe('Mod+]');
    expect(menuChord(['Backspace'])).toBe('');
    expect(menuChord(['F1'])).toBe('F1');
  });

  it('cleans labels and knows radio items', () => {
    expect(menuLabel('a\nb')).toBe('a b');
    expect(menuLabel('')).toBe('…');
    expect(isRadio('view.tabs.show')).toBe(true);
    expect(isRadio('file.save')).toBe(false);
  });

  it('rebuilds and resends the native macOS menu when the language switches', async () => {
    vi.useFakeTimers();
    try {
      const specs: MenuSpec[] = [];
      const fakeMenuApi: MenuApi = {
        setAppMenu: (spec) => {
          specs.push(spec);
          return Promise.resolve();
        },
        onAction: () => Promise.resolve(() => undefined),
      };
      TestBed.configureTestingModule({
        providers: [
          { provide: OS, useValue: 'mac' },
          { provide: MenuApi, useValue: fakeMenuApi },
          { provide: SettingsApi, useClass: FakeSettingsApi },
          { provide: EditorApi, useClass: FakeEditorApi },
          { provide: WorkspaceApi, useClass: FakeWorkspaceApi },
        ],
      });
      const menus = TestBed.inject(MenuService);
      menus.start();
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(200);
      expect(specs.length).toBe(1);
      expect(specs[0].menus[0].label).toBe('File');

      setLanguage('fr');
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(200);
      expect(specs.length).toBe(2);
      expect(specs[1].menus[0].label).not.toBe('File');

      setLanguage('ru');
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(200);
      expect(specs.length).toBe(3);
      expect(specs[2].menus[0].label).not.toBe('File');
    } finally {
      setLanguage('en');
      vi.useRealTimers();
    }
  });
});
