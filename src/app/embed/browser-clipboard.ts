import { inject, Injectable } from '@angular/core';
import { ClipboardBridge } from '../features/editor/editor-host';
import { EmbedEngineApi } from './wasm-editor-api';

interface Copied {
  text: string | null;
  html: string | null;
}

/**
 * The page's clipboard for the embedded editor (design 025 E6). The write starts in the same
 * keystroke (Safari wants that) with a `ClipboardItem` whose data arrive when the engine has
 * them; browsers without promise items get `writeText` afterwards.
 *
 * `navigator.clipboard` only exists on HTTPS pages and `localhost`. Elsewhere (a server in the
 * local network, `http://tower`) – and where the page may not use it – the text goes out with a
 * `copy` event ({@link handOver}). Chrome and Firefox allow that a few seconds after the
 * keystroke; Safari only within it. So the text is fetched as soon as a copy may follow
 * ({@link prepare}). Measured in Chromium, Firefox and WebKit on 2026-12-28.
 */
@Injectable()
export class BrowserClipboard implements ClipboardBridge {
  private readonly api = inject(EmbedEngineApi);
  /** What a copy would give right now. */
  private ready: { docId: number; data: Copied } | null = null;
  /** Counts `prepare` and `forget`: an answer that comes after either is not kept. */
  private turn = 0;

  prepare(docId: number, before: Promise<unknown>): void {
    if (pageClipboard()) return;
    this.forget();
    const turn = this.turn;
    void before
      .then(() => this.api.command(docId, { type: 'copy' }))
      .then(() => this.api.clipboard(docId))
      .then((d) => {
        if (turn === this.turn) this.ready = { docId, data: { text: d.text, html: null } };
      })
      .catch(() => undefined);
  }

  forget(): void {
    this.turn++;
    this.ready = null;
  }

  fill(docId: number, e: ClipboardEvent): boolean {
    const text = this.readyFor(docId)?.text;
    if (text === null || text === undefined || !e.clipboardData) return false;
    e.clipboardData.setData('text/plain', text);
    return true;
  }

  async write(docId: number, html: boolean, done: Promise<unknown>): Promise<boolean> {
    // first and without waiting: later the keystroke is over
    const ready = html ? null : this.readyFor(docId);
    if (ready && handOver(ready)) return true;
    const data = done.then(() => this.api.clipboard(docId));
    const clip = pageClipboard();
    try {
      if (clip && (await this.writeAsync(clip, html, data))) return true;
      return handOver(await data);
    } catch {
      return false;
    }
  }

  async read(): Promise<string | null> {
    try {
      return (await pageClipboard()?.readText()) ?? null;
    } catch {
      return null;
    }
  }

  private readyFor(docId: number): Copied | null {
    return this.ready?.docId === docId ? this.ready.data : null;
  }

  private async writeAsync(clip: Clipboard, html: boolean, data: Promise<Copied>) {
    const blob = (kind: 'text' | 'html', type: string) =>
      data.then((d) => new Blob([d[kind] ?? ''], { type }));
    if (typeof ClipboardItem !== 'undefined') {
      try {
        const items: Record<string, Promise<Blob>> = { 'text/plain': blob('text', 'text/plain') };
        if (html) items['text/html'] = blob('html', 'text/html');
        await clip.write([new ClipboardItem(items)]);
        return true;
      } catch {
        // no promise items, or not allowed
      }
    }
    const { text } = await data;
    if (text === null) return true; // nothing was copied
    return clip.writeText(text).then(
      () => true,
      () => false,
    );
  }
}

function pageClipboard(): Clipboard | undefined {
  return typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
}

/**
 * Makes the browser copy, and answers its `copy` event with `data`: works without a secure
 * context, takes HTML too, and leaves focus and selection alone. `true` = the browser asked for
 * the data. (What `execCommand` returns is no help: WebKit says `false` when nothing is selected
 * in the focused field and copies all the same.)
 */
function handOver(data: Copied): boolean {
  if (data.text === null) return true; // nothing was copied
  let taken = false;
  // "is there anything to copy?" (Chrome, Safari)
  const before = (e: Event) => e.preventDefault();
  const copy = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', data.text ?? '');
    if (data.html !== null) e.clipboardData.setData('text/html', data.html);
    taken = true;
  };
  window.addEventListener('beforecopy', before, true);
  window.addEventListener('copy', copy, true);
  try {
    document.execCommand('copy');
  } catch {
    // not there or not allowed
  } finally {
    window.removeEventListener('beforecopy', before, true);
    window.removeEventListener('copy', copy, true);
  }
  return taken;
}
