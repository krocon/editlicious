import { answer, createEngineHost, EngineHandler, EngineResponse, loadWasm } from './engine-host';

/** Options of {@link initEditlicious}. */
export interface EditliciousInit {
  /** Where `ed_wasm_bg.wasm` is; default: next to this bundle. */
  wasmUrl?: string | URL;
  /** Where the binding's glue code `ed_wasm.js` is; default: next to this bundle. */
  glueUrl?: string | URL;
  /**
   * Run the engine in a web worker (default) – big texts never block the page. `false`: on the
   * main thread (a CSP without `worker-src`, tests).
   */
  worker?: boolean;
}

/**
 * Where the engine runs (design 034 E1): in a worker started directly (library and page share
 * an origin), in a worker started from a blob (the library comes from another origin, e.g. a
 * CDN), or on the main thread (no worker possible, or `worker: false`).
 */
export type EngineMode = 'worker' | 'blob-worker' | 'main-thread';

/** What {@link initEditlicious} resolves to. */
export interface EditliciousEngine {
  engine: EngineMode;
}

/** Sends one request to the engine and waits for its answer. */
export type EngineCall = (op: string, ...args: unknown[]) => Promise<unknown>;

interface Started {
  options: EditliciousInit;
  call: Promise<EngineCall>;
  /** Known once `call` has resolved. */
  mode: EngineMode | null;
}

let started: Started | null = null;

/**
 * Loads the engine once for the whole page (design 025 E5): every editor shares the one
 * WebAssembly module; later calls get the same promise. Rejects when the engine cannot be
 * started in any way (design 034 E3) – the editors then send `ed-error`.
 */
export function initEditlicious(options: EditliciousInit = {}): Promise<EditliciousEngine> {
  return engine(options).then(() => ({ engine: started?.mode ?? 'main-thread' }));
}

/** The shared engine (starts it with `options` on first use). */
export function engine(options: EditliciousInit = {}): Promise<EngineCall> {
  if (started) {
    if (Object.keys(options).length && options !== started.options) {
      console.warn('editlicious: the engine is already started – new options are ignored');
    }
    return started.call;
  }
  const base = import.meta.url;
  const wasmUrl = String(options.wasmUrl ?? new URL('./ed_wasm_bg.wasm', base));
  const glueUrl = String(options.glueUrl ?? new URL('./ed_wasm.js', base));
  const useWorker = options.worker ?? typeof Worker !== 'undefined';
  const state: Started = {
    options,
    mode: null,
    call: start(glueUrl, wasmUrl, useWorker).then(({ call, mode }) => {
      state.mode = mode;
      return call;
    }),
  };
  started = state;
  return state.call;
}

/**
 * Starts the engine the best way that works here (design 034 E1):
 *
 * 1. a worker started directly – needs the library on the page's own origin;
 * 2. a worker started from a blob that imports the worker module – a module may come from
 *    another origin (CORS), a worker script may not; needs `worker-src blob:` under a CSP;
 * 3. the main thread, with a note in the console – big texts can block the page there.
 *
 * Only a worker that could not be *started* leads to the next way. An engine that could not be
 * *loaded* (a wrong `wasmUrl`) fails at once: the other ways would load the same files.
 */
async function start(
  glueUrl: string,
  wasmUrl: string,
  useWorker: boolean,
): Promise<{ call: EngineCall; mode: EngineMode }> {
  if (useWorker) {
    const url = workerUrl();
    const ways: [EngineMode, () => Worker][] = [
      ['worker', () => new Worker(url, { type: 'module' })],
      ['blob-worker', () => blobWorker(url)],
    ];
    for (const [mode, make] of ways) {
      try {
        return { call: await startWorker(make, glueUrl, wasmUrl), mode };
      } catch (e) {
        if (e instanceof EngineLoadError) throw e;
        console.debug(`editlicious: no ${mode}`, e);
      }
    }
    console.info(
      'editlicious: no web worker could be started (cross-origin library without `worker-src blob:`?) – the engine runs on the main thread',
    );
  }
  return { call: await startInline(glueUrl, wasmUrl), mode: 'main-thread' };
}

/** The worker ran, but the engine in it did not load. */
class EngineLoadError extends Error {}

/**
 * The address of the worker module. The build recognises `new Worker(new URL(…, import.meta.url))`
 * and puts the name of the bundled worker file there – and only there. So the expression is
 * written once, with a stand-in for `Worker` that just keeps the address: the real worker is
 * started from it in two ways ({@link start}).
 */
function workerUrl(): URL {
  let url: URL | null = null;
  const Worker = class {
    constructor(u: URL) {
      url = u;
    }
  };
  new Worker(new URL('./engine.worker', import.meta.url));
  return url!;
}

/** A same-origin worker whose only line imports the worker module from wherever it is. */
function blobWorker(url: URL): Worker {
  const source = new Blob([`import ${JSON.stringify(url.href)};`], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(source);
  try {
    return new Worker(blobUrl, { type: 'module' });
  } finally {
    // the worker has its script (or the constructor threw): the address is not needed again
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
  }
}

/** Tests: forget the started engine, or use a handler of their own. */
export function resetEngine(handler?: EngineHandler): void {
  started = handler
    ? { options: {}, call: Promise.resolve(inlineCall(handler)), mode: 'main-thread' }
    : null;
}

function inlineCall(handler: EngineHandler): EngineCall {
  return (op, ...args) => {
    const r = answer(handler, { id: 0, op, args });
    return r.ok ? Promise.resolve(r.value) : Promise.reject(r.error);
  };
}

async function startInline(glueUrl: string, wasmUrl: string): Promise<EngineCall> {
  const mod = await loadWasm(glueUrl, wasmUrl);
  return inlineCall(createEngineHost(mod));
}

/** Starts a worker made by `make`; rejects when it cannot be started or the engine not loaded. */
function startWorker(make: () => Worker, glueUrl: string, wasmUrl: string): Promise<EngineCall> {
  return new Promise((resolve, reject) => {
    // a cross-origin script or a CSP makes the constructor throw – or fire `error` later
    let worker: Worker;
    try {
      worker = make();
    } catch (e) {
      reject(e);
      return;
    }
    const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: unknown) => void }>();
    let next = 1;
    const call: EngineCall = (op, ...args) =>
      new Promise((ok, fail) => {
        const id = next++;
        pending.set(id, { ok, fail });
        worker.postMessage({ id, op, args });
      });
    worker.onmessage = (e: MessageEvent) => {
      const d = e.data as EngineResponse | { ready: boolean; error?: string };
      if ('ready' in d) {
        if (d.ready) resolve(call);
        else reject(new EngineLoadError(d.error));
        return;
      }
      const p = pending.get(d.id);
      pending.delete(d.id);
      if (!p) return;
      if (d.ok) p.ok(d.value);
      else p.fail(d.error);
    };
    worker.onerror = (e) => {
      // before "ready": the worker did not start (the next way is tried)
      e.preventDefault?.();
      worker.terminate();
      reject(new Error(e.message || 'the worker could not be started'));
    };
    worker.postMessage({ init: { glueUrl, wasmUrl } });
  });
}
