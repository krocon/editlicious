import { ACTIONS } from '../../app/core/actions/action-catalog';
import { DocInfo, Frame } from '../../app/core/editor/editor.models';
import { describeFsError, FsErrorCode, toFsError } from '../../app/core/errors/fs-error';
import { LANGUAGES, useLanguage } from '../../app/core/i18n/i18n';
import * as app from './app.samples';
import * as engine from './engine.samples';
import {
  COMMANDS,
  COMMANDS_MINIMAL,
  EXPORT_OPTIONS,
  PLAYBACK_SOURCES,
  QUERIES,
  SAVE_REQUESTS,
  SESSION,
  SETTINGS,
  TEMPOS,
} from './requests.samples';

/**
 * The contract between Rust and TypeScript (design 035).
 *
 * - Rust → TypeScript: `engine.samples.ts` and `app.samples.ts` are written by the Rust tests
 *   from real values; every example `satisfies` its hand-written type. This file imports them,
 *   so compiling the tests is the check – in both directions (a field the type does not know,
 *   a required field that is missing).
 * - TypeScript → Rust: the examples of `requests.samples.ts` are written to `requests.json`;
 *   the Rust tests read every entry into its type.
 *
 * After changing a DTO on either side: `pnpm contract:update`.
 */

const REQUESTS = 'src-tauri/core/testdata/contract/requests.json';

interface Node {
  fs: { readFileSync(p: string, e: string): string; writeFileSync(p: string, t: string): void };
  cwd: string;
  update: boolean;
}

/** The tests run in Node: its file system, without Node's types in the frontend build. */
async function node(): Promise<Node> {
  // not a literal: the compiler must not look for Node's types
  const name = ['node', 'fs'].join(':');
  const fs = (await import(/* @vite-ignore */ name)) as Node['fs'];
  const proc = (
    globalThis as unknown as { process: { cwd(): string; env: Record<string, string | undefined> } }
  ).process;
  return { fs, cwd: proc.cwd(), update: !!proc.env['UPDATE_CONTRACT'] };
}

function requests(): string {
  const data = {
    commands: [...Object.values(COMMANDS), ...COMMANDS_MINIMAL],
    // what the keyboard, the menu and the palette really send
    actionCommands: ACTIONS.filter((a) => a.cmd).map((a) => a.cmd),
    queries: QUERIES,
    saveRequests: SAVE_REQUESTS,
    tempos: Object.values(TEMPOS),
    playbackSources: Object.values(PLAYBACK_SOURCES),
    exportOptions: EXPORT_OPTIONS,
    settings: SETTINGS,
    session: SESSION,
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

describe('contract between Rust and TypeScript (design 035)', () => {
  it('requests.json holds what the frontend can send', async () => {
    const { fs, cwd, update } = await node();
    const path = `${cwd}/${REQUESTS}`;
    const now = requests();
    if (update) fs.writeFileSync(path, now);
    const committed = fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    expect(committed === now, `${REQUESTS} is out of date – run \`pnpm contract:update\``).toBe(
      true,
    );
  });

  it('every action with an engine command is in the requests', () => {
    const sent = ACTIONS.filter((a) => a.cmd);
    expect(sent.length).toBeGreaterThan(40);
    const known = new Set(Object.keys(COMMANDS));
    for (const a of sent) expect(known.has(a.cmd!.type), a.id).toBe(true);
  });

  it('every error code of Rust is known and has a text in all six languages', () => {
    const codes = engine.FS_ERRORS.map((e) => e.code);
    expect(new Set(codes).size).toBeGreaterThan(25);
    const before = LANGUAGES.find((l) => l === 'en')!;
    try {
      for (const lang of LANGUAGES) {
        useLanguage(lang);
        const unknown = describeFsError({ code: 'unknown', message: '' });
        for (const sample of engine.FS_ERRORS) {
          // an unknown code would become `unknown` here
          const e = toFsError(sample);
          expect(e.code, sample.code).toBe(sample.code as FsErrorCode);
          expect(describeFsError(e), `${sample.code} in ${lang}`).not.toBe(unknown);
          expect(describeFsError(e).length, `${sample.code} in ${lang}`).toBeGreaterThan(3);
        }
      }
    } finally {
      useLanguage(before);
    }
  });

  it('the examples of Rust are what the types say', () => {
    // the compiler checked the shapes; a few values show that real data came through
    const frame: Frame = engine.FRAME;
    const info: DocInfo = engine.DOC_INFO;
    expect(frame.info).toEqual(info);
    expect(frame.lines[0].runs.map((r) => r.kind)).toEqual(['text', 'tab', 'wide', 'ctrl']);
    expect(engine.FRAME_BARE.notice).toBeNull();
    expect(engine.LOAD_EVENTS.map((e) => e.kind)).toEqual(['progress', 'nulBytes']);
    expect(app.SETTINGS.value.scheme).toBe('moss');
    expect(app.SESSION.files[0].encoding).toBe('windows-1251');
    expect(app.PLAYBACK_EVENTS.map((e) => e.kind)).toEqual(['frame', 'progress', 'done']);
    expect(app.MCP_EVENTS.map((e) => e.kind).sort()).toEqual(
      ['action', 'activate', 'changed', 'opened', 'playback', 'recording', 'status'].sort(),
    );
  });
});
