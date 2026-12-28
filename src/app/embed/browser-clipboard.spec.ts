import { TestBed } from '@angular/core/testing';
import { FakeEmbedEngineApi } from '../../testing/fake-embed-engine-api';
import { BrowserClipboard } from './browser-clipboard';
import { EmbedEngineApi } from './wasm-editor-api';

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
};

/** The engine's clipboard: what `copy` finds selected. */
class Engine extends FakeEmbedEngineApi {
  selected = 'one';
  html: string | null = null;
  private copied: { text: string | null; html: string | null } = { text: null, html: null };
  override async command(...args: Parameters<FakeEmbedEngineApi['command']>) {
    if (args[1].type === 'copy') this.copied = { text: this.selected, html: this.html };
    return super.command(...args);
  }
  override clipboard() {
    return Promise.resolve(this.copied);
  }
}

/**
 * `document.execCommand('copy')` as browsers do it without a secure context: it only works while
 * `allowed`, and sends a `copy` event whose data become the clipboard.
 */
function page(allowed: () => boolean) {
  const clip: Record<string, string> = {};
  const fill = () => {
    if (!allowed()) return false;
    const e = new Event('copy', { bubbles: true, cancelable: true, composed: true });
    const data = { setData: (type: string, v: string) => (clip[type] = v) };
    Object.defineProperty(e, 'clipboardData', { value: data });
    (document.activeElement ?? document.body).dispatchEvent(e);
    // the return value is no help: WebKit says `false` when nothing is selected in the field
    return false;
  };
  Object.defineProperty(document, 'execCommand', { value: vi.fn(fill), configurable: true });
  return clip;
}

function setup() {
  const engine = new Engine();
  TestBed.configureTestingModule({
    providers: [BrowserClipboard, { provide: EmbedEngineApi, useValue: engine }],
  });
  return { engine, clipboard: TestBed.inject(BrowserClipboard) };
}

function secure(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
}

describe('BrowserClipboard without a secure context (http://tower)', () => {
  beforeEach(() => secure(undefined));
  afterEach(() => {
    Reflect.deleteProperty(document, 'execCommand');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('hands the text over when the engine has it', async () => {
    const clip = page(() => true);
    const { engine, clipboard } = setup();
    const done = engine.command(7, { type: 'copy' });
    expect(await clipboard.write(7, false, done)).toBe(true);
    expect(clip).toEqual({ 'text/plain': 'one' });
  });

  it('hands HTML over as well', async () => {
    const clip = page(() => true);
    const { engine, clipboard } = setup();
    engine.html = '<b>one</b>';
    expect(await clipboard.write(7, true, engine.command(7, { type: 'copy' }))).toBe(true);
    expect(clip).toEqual({ 'text/plain': 'one', 'text/html': '<b>one</b>' });
  });

  it('copies in the same keystroke what was prepared (Safari allows nothing later)', async () => {
    let inKeystroke = false;
    const clip = page(() => inKeystroke);
    const { engine, clipboard } = setup();
    clipboard.prepare(7, Promise.resolve());
    await flush();
    inKeystroke = true;
    const ok = clipboard.write(7, false, engine.command(7, { type: 'copy' }));
    inKeystroke = false;
    expect(clip).toEqual({ 'text/plain': 'one' });
    expect(await ok).toBe(true);
  });

  it('never copies what was prepared for another selection or document', async () => {
    const clip = page(() => true);
    const { engine, clipboard } = setup();
    clipboard.prepare(7, Promise.resolve());
    await flush();
    clipboard.forget();
    engine.selected = 'two';
    await clipboard.write(7, false, engine.command(7, { type: 'copy' }));
    expect(clip['text/plain']).toBe('two');
    clipboard.prepare(7, Promise.resolve());
    await flush();
    engine.selected = 'other document';
    await clipboard.write(8, false, engine.command(8, { type: 'copy' }));
    expect(clip['text/plain']).toBe('other document');
  });

  it('drops an answer that comes after the selection changed', async () => {
    const clip = page(() => true);
    const { engine, clipboard } = setup();
    clipboard.prepare(7, Promise.resolve());
    clipboard.forget();
    await flush();
    engine.selected = 'two';
    await clipboard.write(7, false, engine.command(7, { type: 'copy' }));
    expect(clip['text/plain']).toBe('two');
  });

  it('says so when the browser refuses', async () => {
    const clip = page(() => false);
    const { engine, clipboard } = setup();
    expect(await clipboard.write(7, false, engine.command(7, { type: 'copy' }))).toBe(false);
    expect(clip).toEqual({});
  });

  it('fills the copy event of a context menu', async () => {
    const { clipboard } = setup();
    const data: Record<string, string> = {};
    const e = { clipboardData: { setData: (t: string, v: string) => (data[t] = v) } };
    expect(clipboard.fill(7, e as unknown as ClipboardEvent)).toBe(false);
    clipboard.prepare(7, Promise.resolve());
    await flush();
    expect(clipboard.fill(7, e as unknown as ClipboardEvent)).toBe(true);
    expect(data).toEqual({ 'text/plain': 'one' });
  });
});

describe('BrowserClipboard with a secure context', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'execCommand');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('writes with the clipboard of the page and prepares nothing', async () => {
    const written: string[] = [];
    secure({ writeText: (t: string) => Promise.resolve(void written.push(t)) });
    const { engine, clipboard } = setup();
    clipboard.prepare(7, Promise.resolve());
    await flush();
    expect(engine.sent('copy').length).toBe(0);
    expect(await clipboard.write(7, false, engine.command(7, { type: 'copy' }))).toBe(true);
    expect(written).toEqual(['one']);
  });

  it('falls back to the copy event when the page may not use its clipboard', async () => {
    const clip = page(() => true);
    secure({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    const { engine, clipboard } = setup();
    expect(await clipboard.write(7, false, engine.command(7, { type: 'copy' }))).toBe(true);
    expect(clip).toEqual({ 'text/plain': 'one' });
  });
});
