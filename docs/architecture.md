**English** · [Deutsch](de/architecture.md) · [Français](fr/architecture.md) · [Español](es/architecture.md) · [Polski](pl/architecture.md) · [Русский](ru/architecture.md)

# Architecture – editlicious

> Decisions, contracts and dependencies. Per-feature details live in the design documents under `prompts/done/`.

## Overview

```
┌──────────── WebView (Angular 22, zoneless) ────────────┐ Commands ┌──────────── Rust (Tauri 2) ─────────────┐
│ Input → commands (keymap, mouse to cells, IME)         │ ───────► │ commands.rs (thin, async)                │
│ draws frames: visible line/column viewport,            │ ◄─────── │ ed-core: session (caret, selection,      │
│ carets, selection; core/*Api = sole bridge (call.ts)   │  Frames  │ scroll), document (rope, encoding, undo) │
└────────────────────────────────────────────────────────┘          └──────────────────────────────────────────┘
```

## Decisions

| No. | Decision | Rationale |
|---|---|---|
| A1 | Tauri 2 + Angular 22 (zoneless, Signals, OnPush) + Rust like comic-commander/files-and-folders | Mandate (000-start), shared building blocks |
| A2 | Rust is the editor engine (crate `ed-core`); the UI only renders frames | Marc 2026-10-26; huge files: IPC cost independent of file size; single source of truth, everything testable in Rust (002 E13) |
| A3 | Custom editor view instead of CodeMirror/Monaco | Both keep the entire text in the JS heap and break down on lines with millions of characters (prompt 003) |
| A5 | Angular 22 for the UI, native engine – WebAssembly only for the website demo | WASM in the WebView would have to copy files across the bridge, 4 GB limit, no threads; Rust UI frameworks would give up reuse across the sister projects (2026-10-26) |
| A6 | Recordings store engine commands (clicks as selections); playback runs in Rust on a deterministic timeline and streams frames over a channel | Window-independent, repeatable (seed), same timeline for MCP (016) and video (017); one playback = one undo step (015) |
| A7 | AI control via a dedicated MCP sidecar (`ed-mcp`, stdio) bridging to the running app over 127.0.0.1 + random token; custom MCP layer instead of `rmcp` | No Tokio/macro dependency, ~800 KB binary, standard library only across all three OSes; the app remains the single source of truth (016) |
| A8 | Headless video export in Rust (`ed-video`: engine frames + custom rasterizer) instead of capturing the WebView | CLI/CI-ready, deterministic (hash test), arbitrary resolution without a window; colours come from `src/styles.css` (read at build time), layout follows the editor view; encoding via external `ffmpeg` (licence/size), otherwise PNG sequence (017) |
| A9 | Inline arithmetic at the caret with a custom parser in `ed-core` (`math.rs`, `editor/hints.rs`) instead of `meval`/`evalexpr`/`fasteval` | Those crates lack decimal commas, `0x`/`0b`/`_`, implicit multiplication, `×÷−`, `fac`/Γ and `convert` from the original editor as well as length/depth limits, and do not return a cleaned-up expression for the hint; ~600 lines, WASM-capable, fuzz-tested without `proptest` (own RNG from `playback::Rng`) (020) |
| A10 | Word completion in `ed-core` (`editor/complete.rs`) with hand-curated per-language word lists (`core/lexicon/*.txt`, `include_str!`) | Words from a bounded window around the caret (≤ 20,000 lines / 400,000 chars) – constant cost at any file size, at most 12 entries over IPC; extracting keywords from syntect grammars fails on their regexes; no new dependency, also runs in the WASM demo; user-defined lists are read by the app (`user_words.rs`) and passed to the engine (023) |
| A11 | Addition (extending A5, 2026-10-31): embeddable component `<ed-editor>` / `<editlicious-editor>` from the same Angular UI and `ed-wasm` | Single UI codebase; desktop app stays native. Engine runs in a Web Worker (large texts never block the page), Shadow DOM per instance, colours generated from `src/styles.css` (`host-theme.css`), keyboard bound only to its own shadow root (025) |
| A4 | Dev server port 1440 | comic-commander uses 1430, files-and-folders uses 1420 – all three can run side by side |

## Commands

| Command | Purpose | Prompt |
|---|---|---|
| `get_app_info` | Name, version, OS, architecture | 001 |
| `open_document(path, loadId, encoding?, asText?, onEvent)` / `cancel_load(loadId)` | Load a file into a new editor session (streamed, progress, cancellable). UTF-16 without a BOM is recognised, a few NUL bytes stay text (event `nulBytes`); what does not look like text fails with `binary_file` unless `encoding` (no guessing) or `asText` says to open it | 002/003/032 |
| `new_document(lineEnding?)` / `close_document(id)` / `document_info(id)` | Manage sessions | 002/003 |
| `editor_command(id, cmd) -> Frame` | **Every** editor action (movement, typing, mouse, scrolling, undo, clipboard); response = frame to render | 003 |
| `save_document(id, req)` | Atomic save, save as, with encoding; keeps what hangs on the file (see “What saving keeps”) | 002/033 |
| `startup_paths` | Files passed on the command line | 003 |
| `reload_document(id, encoding?, onlyIfClean?, asText?, loadId, onEvent)` / `disk_state(id)` | Detect external changes and reload – the way the file was opened, with progress and `cancel_load` like opening | 004/032/038 |
| `refresh_document(id) -> { kind, info }` | Look at the file: `unchanged` (one `stat`), `appended` (it only grew – its new end is in the document now, not an edit), `rewritten` (read it whole, or ask), `missing`. The clock of “follow the end of the file” sends the same answer as event `file-refreshed` | 038 |
| `extract_lines(id, query, invert, loadId, onEvent) -> DocInfo?` | The lines with a match (or without one) as a new, unnamed document; on a snapshot, progress over the channel, `cancel_load`; `null` = no such line | 038 |
| `pick_open_files(near)` / `pick_save_path(name, near)` | Native file dialogs (Rust API only) | 004 |
| `open_path_start(near)` / `resolve_open_path(input, near)` / `complete_open_path(input, near)` | “Open Path…”: start folder, validate typed path (`~`, quotes, `file://`, relative), directory entries for completion (`path_input.rs`) | 024 |
| `read_clipboard_text()` / `write_clipboard_text(text)` | Clipboard for small inputs (find bar, “Open Path…”), because the native macOS menu intercepts ⌘C/⌘X/⌘V before the WebView; at most 1 MiB | 024 |
| `load_session` / `save_session` | `session.json` | 004 |
| `file_names(paths)` | Display name and existence of each path (only `stat`) – the tabs of a session without loading their files | 037 |
| `set_title` / `take_over_close` / `quit_app`, event `close-requested` | Window, quit with confirmation | 004 |
| `count_matches(id, query)` | Count search matches on a snapshot (cancellable) | 006 |
| `list_languages` | Syntax highlighting languages | 008 |
| `overview(id, buckets)` | Match/marker counts per bucket for the scrollbar (snapshot, cancellable) | 010 |
| `list_encodings` | Selectable character encodings | 010 |
| `toggle_fullscreen` | Fullscreen mode | 005 |
| `set_app_menu(spec)`, event `menu-action` | Native menu (macOS) | 005 |
| `load_keymap_overrides` | `keymap.json` | 005 |
| `load_settings` / `save_settings(settings)` | `settings.json` (forgiving load, clamp values, atomic write) | 009 |
| `start_recording(id)` / `stop_recording(id)` / `save_recording(id, path, script)` | Record commands, save as `*.edrec.jsonl` or `*.edscript` | 015 |
| `mcp_enable(enabled)` / `mcp_info` / `mcp_set_actions(actions)` / `mcp_set_active(id)` / `mcp_disconnect`, events `mcp-opened`, `mcp-activate`, `mcp-changed`, `mcp-action`, `mcp-recording`, `mcp-playback`, `mcp-status` | AI control: bridge on/off, tools know actions and active document, UI carries out what the AI requests | 016 |
| `export_video(id, source, options, onEvent)` / `cancel_export` | Render recording/script as video (ffmpeg) or PNG sequence, progress over channel, cancellable; same without the app: `editlicious render …` | 017 |
| `count_marker(id)` | How often the marked word at the cursor occurs (snapshot, cancellable) | 019 |
| `check_playback(id, source)` / `play(id, source, tempo, onEvent)` / `playback_control(id, action)` | Validate and play back a recording or script (frames/progress over channel, pause, step, stop); during playback `editor_command` rejects edits (`playback_running`) | 015 |

## Dependencies

| Package | Purpose | Prompt |
|---|---|---|
| `tauri`, `tauri-plugin-dialog` | App shell; native file dialogs via Rust API only | 001 |
| `serde`, `serde_json` | DTOs, configuration | 001 |
| `tempfile` (dev) | Filesystem tests | 001 |
| `ropey` 1.6 (`cr_lines`, `simd`) | Rope for document text, O(log n) for lines/characters | 002 |
| `encoding_rs` | Decoding/encoding all Encoding Standard character sets | 002 |
| `chardetng` | Encoding detection for non-UTF-8 files (successor to universalchardet from the old version) | 002 |
| `memchr` | Fast line-ending counting, NUL detection | 002 |
| `libc` (Unix), `windows-sys` (Windows) – direct dependencies of `ed-core` behind `cfg(target…)`, both already in the tree | Saving hands over what hangs on a file: extended attributes, macOS ACL and flags (`libc`); `ReplaceFileW` and the link count (`windows-sys`). No new crate; the WebAssembly build uses neither | 033 |
| `unicode-width`, `unicode-segmentation` | Cells per character (wide/combining), grapheme boundaries for cursor steps | 003 |
| `regex` | Linear-time find/replace | 006 |
| `syntect` (Oniguruma; `fancy` for WASM) | Syntax highlighting with Sublime/TextMate grammars | 008 |
| `arboard` (text only, Wayland) | System clipboard from Rust – large selections never cross IPC | 003 |
| `fontdue` 0.9 | Pure-Rust glyph rasterization – deterministic, no system font library (video export) | 017 |
| `png` 0.18 | PNG frames and golden images for video export | 017 |
| JetBrains Mono 2.304 (OFL-1.1, bundled font) | Fixed font for video export (fallback fonts only when explicitly requested) | 017 |
| `ed-mcp` (in-repo crate, only `serde`/`serde_json`) | MCP sidecar `editlicious-mcp` and bridge messages | 016 |
| `@angular/*`, `@tauri-apps/api`, `rxjs`, `tslib` | Frontend | 001 |
| `playwright` 1.66.1 (dev, Apache-2.0, pinned) | Drives the web component in Chromium, Firefox and WebKit (`scripts/embed-e2e.mjs`) – a worker's origin rules and CSP cannot be tested in jsdom. The pinned version is the key of the browser cache in CI; browsers are downloaded separately | 034 |
| `@angular/elements` (MIT, same version as Angular) | Exposes the editor component as custom element `<editlicious-editor>` (attributes ↔ inputs, events); only in the `pnpm build:element` bundle, not in the desktop app | 025 |

## Format and minify JSON and XML (039)

`Command::Reformat { minify }` (`edit.format` <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>, `edit.minify`) works on
every selection, or on the whole document. `editor/format.rs` holds pure functions over the pieces of the rope, byte
by byte, without a tree and without recursion: a line of 100 MB or a million levels of nesting are a longer loop.
Only white space between tokens is written anew – strings, numbers, literals, comments, text, CDATA stay byte for
byte (`1.0`, `1e400`, `\u00e9` are never read and written again). JSON is taken leniently (comments, trailing
commas, several values in a row – JSON Lines stays one value per line); XML is broken and indented only between
tags that have no text between them, `xml:space="preserve"` and the white space that is all an element holds stay.
The first character decides what the text is (`<` XML, `{`/`[` JSON), then the language. A string, comment, bracket
or tag that is not closed changes nothing and is named: notice `invalid_json:line:col` / `invalid_xml:line:col`.
Indentation and line ending are the document's; deeper than 64 levels is indented like level 64. One undo step
through the normal edit path. Limit 512 MB for the text and for the result (`format_too_large`).
Measured (`measure_039`, release build): one line of JSON, 100 MB → 12.8M lines / 272 MB in 0.7 s, undo 0.1 s,
minify 1.0 s; about 1.1 GB of memory while the step is in the undo history (old and new text are kept as text).

## Files that grow (038)

A log that is still written to. **The new end without reading the file again:** `Document::refresh_from_disk`
(`document/tail.rs`, command `refresh_document`) looks at size and modification time – one `stat` when nothing
happened – and appends what is new when that is certain: the document is unchanged, the file is longer, the encoding
can start at a character boundary (UTF-8, UTF-16, the single-byte ones, Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030,
Big5), the text writes back to the same bytes, and the first 4096 characters and the 4096 before the old end are
still in the file. A character that is only half there at the end of the file waits for the next look (no
replacement characters from a file that is being written); CR at the old end plus LF at the new start count as one
CRLF. Not an edit: no undo step, not “changed”, nothing for the recovery journal. Everything else is `rewritten` –
the whole file is read (`reload_document`, now with progress and cancel), or the user is asked when the document is
changed. The window focus uses this instead of `disk_state`.

**Follow the end of the file** (`view.follow`): the engine keeps the flag (`SetFollow`, `Frame.follow`; the session
is read-only, view and caret stay at the end as long as they are there – scrolling up holds the view), the clock runs
in Rust (`follow.rs`: once a second a look at every session that follows, event `file-refreshed` for the UI) – not
as a timer of the WebView, which the system slows down to a tick in many seconds once the window is covered. A rotated file is read whole and followed on; a
file that is gone is reported once and looked for again. Not stored in `session.json`.

**Lines into a new document** (`find.linesWith`, `find.linesWithout`; MCP `extract_lines`): on a snapshot, block by
block like the search, with progress and cancel; the result is an unnamed document with the encoding, line ending
and language of its source. The web component has none of the three actions.

Measured (`measure_038`, release build, 1 GB / 10M lines): the new end after 1 KB was appended 0.6 ms with 9 KB read
from disk (the whole file again: 0.5 s and twice the memory for a moment) · a look at an unchanged file < 0.05 ms ·
60 × 1 MB appended while following: at most 5.8 ms per look and frame · lines with a match (1 of 1000) into a new
document 0.1 s, the others 2.7 s. In the app (debug build, `node scripts/app-e2e.mjs measure-follow 10`):
a log that gets 1 MB per second, followed for ten minutes with the window covered by others: new lines in the
document after 0.8 s (median), at most 4.4 s; memory 122 → 850 MB for 600 MB of text; 94 % of one core in the debug
build, nearly all of it the syntax colours catching up – the release engine does that at 127,000 log lines per
second (about a tenth of a core at this rate; not measured in a release app).

## Restoring a session without loading everything (037)

The tabs of the last session are there at once; only the active file is read, every other one when its tab is
activated (click, next/previous file, its number, opening the same file again, the AI). `DocumentsStore` knows two
kinds of tabs – `LoadedDoc` (a session in the engine, `info`) and `PendingDoc` (path, name, where the caret was) – as
a union the compiler checks; `activeId` always names a loaded one. Names and "is the file still there" come from one
call (`file_names`, only `stat`). A tab that is never looked at costs nothing and goes back into `session.json` as
it came out. Measured with the debug build (`node scripts/app-e2e.mjs measure-session 300 1000`, three files, the
last one active): 3 × 300 MB 12.7 s / 1,140 MB before → 4.9 s / 473 MB; 3 × 1 GB 78 s / 3,472 MB → 13.9 s /
1,251 MB.

## Recovery after a crash (036)

Unsaved changes are written to a folder of the app every two seconds and when the window loses the focus; after a
crash the next start offers them. Setting *Keep unsaved changes for the case of a crash* (on by default).

- **Where:** `recovery/` in the app's data folder (macOS `~/Library/Application Support/io.github.krocon.editlicious/`,
  Linux `~/.local/share/…`, Windows `%APPDATA%\…`), folder 0700, files 0600. Names are
  `<instance>~<document>~<generation>.edj` – nothing of the user's paths. Never next to the user's files, never in
  a log, never over IPC.
- **What** (`ed-core`, `document/journal.rs`): one file per changed document – a header, optionally the whole text
  (a snapshot), then records appended as the user works. The text changes in exactly two places
  (`Document::apply_raw`, `rewrite_breaks`); both write a record (changes in character offsets, or "every line
  break becomes X" / the kinds of all breaks). Undo and redo are ordinary changes there. Frames carry length and
  hash: a journal cut off by the crash counts up to its last whole record.
- **Small and large:** texts up to 1 MiB are written whole at every flush. Larger files are *not copied*: the
  journal builds on the file itself, identified by size, modification time and a hash over samples (start, end,
  sixteen blocks between – about 200 KiB read). A change too large to journal (32 MiB between two flushes, 64 MiB
  per journal) starts a new generation with a snapshot, written in the background from a clone of the rope.
- **Never in the way of typing** (`src-tauri/src/recovery.rs`): a document is locked only to take its records;
  files are written after the lock is released. Measured on a 1 GB file: 100 keystrokes 27 ms without and 30 ms with
  the journal *including* writing it; 4.6 KB of journal per 100 keystrokes; a snapshot of 1 GB takes 2.3 s.
- **Crash or not:** every running instance holds a lock on `<instance>.lock`; the operating system releases it
  when the process dies, however it dies. Journals whose instance holds no lock are orphans and are offered –
  per document *Restore* (open and changed, nothing written to the file; the journal becomes this run's), *Discard*
  or *Later*. If the file changed since: a snapshot comes back as a new, unnamed document; a journal that builds
  on the file cannot be applied and says so.
- **Gone** after saving, closing ("don't save" included), undoing back to the saved state and a clean quit. A
  write that fails (disk full) is reported once in the status line; work goes on.
- Not restored: the undo history. Not built: "quit without asking, everything is back at the next start".

Commands: `recovery_configure(enabled)`, `recovery_flush`, `recovery_list`, `recovery_restore(key)`,
`recovery_discard(key)`, event `recovery-status`; `recovery_auto_answer` answers the offer in end-to-end runs
(debug builds only).

## Contract between Rust and TypeScript (035)

The DTOs are written by hand on both sides (`model.rs` ↔ `*.models.ts`) and checked by tests:

- **Rust → TypeScript:** the tests `contract_examples_*` (`ed-core/src/contract_tests.rs`, `src-tauri/src/contract_tests.rs`)
  build one example of every DTO with every field filled and render them as TypeScript modules
  (`src/testing/contract/engine.samples.ts`, `app.samples.ts`) in which each example must `satisfies` its type.
  Compiling the frontend tests then checks both directions – a field the type does not know, a required field that
  is missing. The modules are committed; the Rust tests fail when they are out of date.
- **TypeScript → Rust:** `src/testing/contract/requests.samples.ts` holds what the UI can send – one example per
  variant of `Command` (a new variant does not compile without one), the commands of the action catalogue,
  `Query`, `SaveRequest`, settings, session, tempo, export options. `contract.spec.ts` writes them to
  `src-tauri/core/testdata/contract/requests.json`; the Rust tests read every entry into its type and serialise it
  back – a field Rust does not know would otherwise be dropped silently.
- **Error codes:** every `FsErrorCode` is known to the frontend and has its own text in all six languages.
- **After changing a DTO:** `pnpm contract:update`, then `pnpm check`. A new DTO or command gets an example.

Random tests (`ed-core/src/random_tests.rs`) run with `cargo test`: edits against a plain string, random editor
commands, load/save of random bytes and of texts in every encoding, search against `regex`, sorting against `sort`.
A failure prints its seed (`ED_RANDOM_SEED=<n>` repeats it). Weekly in CI: `random_many` and a measuring run with
generous limits (`ED_MEASURE_LIMITS=1`).

**Exact bytes (035):** for the multi-byte legacy encodings (Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5) loading
encodes every decoded block again and compares it with the file. A file guessed as GBK that only gb18030 reproduces
is opened as gb18030; if no encoding reproduces the bytes (a character the encoding knows under two byte sequences),
`DocInfo.inexactEncoding` is set and saving asks first.

## What saving keeps (033)

Saving writes the complete new content to a temp file next to the target
(`.<start of the name>.editlicious-<pid>-<n>.tmp`, short even for a 255-byte file name), syncs it and puts it in the
target's place. What hangs on the old file is handed over first (`ed-core`, `document/meta.rs`):

| | macOS | Linux | Windows |
|---|---|---|---|
| Permissions (mode) | kept | kept | – |
| Owner and group | kept (`chown`; if that is not allowed, the file is written in place) | kept (same) | kept |
| Extended attributes (Finder tags, `user.*`) | kept; one the system will not let us set is skipped | kept (same) | – |
| ACL | kept | kept (travels as an attribute) | kept (DACL) |
| SELinux label | – | kept if the user may set it, else the folder’s rule | – |
| “Hidden” | kept | – | kept, like the other attributes |
| Alternate data streams | – | – | kept |
| Creation date | kept | **not kept** – Linux cannot set it | kept |
| Hard links | kept: all names see the new content | kept | kept |
| Symlink | stays a symlink | stays | stays |

- macOS/Linux: `rename` after the hand-over. Windows: `ReplaceFileW` (the file keeps its identity); where that
  fails (some network drives) `rename` as before, without the metadata.
- A file with several names, one whose owner a new file could not get, and one that may be written but not replaced
  (an ACL that denies deleting) are **written in place** – from the complete temp file. If that copy breaks off, the
  temp file stays as the one complete copy and the error `write_interrupted` names it.
- Not kept: the inode on a normal save (as with every atomic save). Immutable or read-only files cannot be saved,
  as before. Not covered by tests: changing owners (needs root), POSIX ACL and SELinux on Linux, Windows ACLs,
  network drives.

## Benchmarks

Release build in a Linux container (2026-10-26), details in `prompts/done/002-dokumentmodell.design.md`:
Open 100 MB file with 1.3M lines: 191 ms · viewport at the end: 0.07 ms · viewport in a 10M-character line:
0.007 ms · 100 keystrokes at the end of that line: 0.37 ms.
Find (006): match at the end of 100 MB: 30 ms · count 1.4M matches: 0.44 s.
Highlighting (008): keystroke with highlighting ~5 ms in 100,000 lines of Rust; long jumps immediate (approximate) and
exact after background catch-up.

### Huge files (013)

`cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013` (`src-tauri/core/src/measure.rs`,
size via `ED_MEASURE_MB`), Linux container with 2 cores, 7 GB RAM, driven via session commands just like the app:

| Step | 1 GB, 10M lines |
|---|---|
| Open (read, decode, rope) | 1.6 s · memory 0.95 GB |
| First frame / jump to end / go to line 5M | 0.3 ms / 5 ms / 6 ms |
| Type in the middle (with log highlighting / without) | 4.5 ms / 0.2 ms per key |
| Find next / count 10,000 matches | 0.8 ms / 0.3 s |
| Replace all (10,000) / undo | 0.4 s / 17 ms |
| Save (atomic) | 1.5 s |
| Line endings → CRLF / undo | 3.5 s / 2.5 s (peak 2× file size) |
| Sort 2M lines (200 MB) / undo | 1.3 s / 0.4 s |

| Step | Single 100 MB line | 1M lines mixed LF/CRLF/CR |
|---|---|---|
| Open | 90 ms | 41 ms |
| End of line / 100 keystrokes there | < 0.1 ms / 1.2 ms | – |
| Backward search across 100 MB | 110 ms | – |
| All line endings → LF | – | 105 ms |
| Save | 134 ms | 45 ms |

**Limits** (013): Files up to 4 GB (`MAX_FILE_BYTES`), memory ≈ file size (rope) + undo; no forced warning, the app
stays fluid at 1 GB. Sorting at most 512 MB of lines (`MAX_SORT_BYTES`, requires roughly 4× during sort), “Copy as
HTML” 20,000 lines, copy/cut 64 MB (`MAX_TEXT_BYTES`), undo 10,000 steps or 256 MB (a single larger step is retained).
Viewport at most 2,000 rows × 4,000 cells, single scroll step at most 100,000 rows. No device files/pipes. Resolved
bottlenecks: line-ending undo stored as 1 byte per break instead of millions of edits; edits with ≥ 50,000 changes
rebuild the rope while smaller ones mutate in place (flat memory); sorting without a `String` per line, natural
comparison without allocation; search via `find_iter` instead of `find_at` per character (patterns with empty matches);
paste normalises byte-wise.

## WebAssembly demo (011)

`src-tauri/wasm` (crate `ed-wasm`, outside the workspace, own `Cargo.lock`) binds `ed-core` with feature `fancy` via
`wasm-bindgen` (`Editor.command(json) → frame json`). Dependencies: `wasm-bindgen` (bindings), `web-time` in `ed-core`
(`Instant`, otherwise unavailable on wasm32; native = std). Built by the “Site demo” workflow, which commits
`site/demo/pkg` back to `main` (the container lacks the wasm32 target).

## Embeddable component (025)

`src/app/embed/`: facade `EditliciousEditor` (`<ed-editor>`, Shadow DOM) around `EditorView`/`StatusBar`, with
per-instance `ActionService`, `KeyboardDispatcher` (on the shadow root, without blocking the context menu), `FindStore`,
`DialogService`/`PickService` and `EmbeddedSettings` (instead of `SettingsStore`, nothing on `<html>`; UI language is
controlled by `ui-language` via `useLanguage()`).
`WasmEditorApi` talks to the engine worker (`engine.worker.ts` → `engine-host.ts`); all instances share one WASM
module (`initEditlicious`). `src/element.ts` registers `<editlicious-editor>` (`@angular/elements`, zoneless).
Build: `pnpm build:element` → `dist/element/editlicious-editor/` and `site/embed/lib/` (demo page `site/embed/`).
Verify: `pnpm element:e2e` (Playwright; in CI a missing browser is an error) and `pnpm element:pack` (the npm package). Sizes 2026-12-23 (after 041):
`editlicious-editor.js` 502 KB, worker 2 KB, `ed_wasm.js` 25 KB, `ed_wasm_bg.wasm` 2.57 MB (1.16 MB gzip, 0.93 MB
Brotli).
**`wasm-opt`** (binaryen `version_130`, `-Os`; `scripts/install-wasm-opt.sh` in every workflow that builds the
engine – in CI `scripts/site-demo.sh` fails without it, locally it is optional) – the same source before and after:
raw 3,936,292 → 2,574,639 bytes (−35 %), gzip 1,266,814 → 1,162,035 (−8 %), Brotli 979,104 → 931,111 (−5 %); start
(instantiate, a Rust document of 20,000 lines, first frame; Node) 315 → 300 ms; typing in the middle of that
document 80 → 77 ms per key (in WebAssembly there is no thread that catches up with the highlighting – far from the
start every key parses 300 lines again; a follow-up idea in `prompts/README.md`). The end-to-end run of the web
component tests the optimised file. Looked at and not built: `opt-level = "z"` for the engine (smaller, slower –
typing is what counts here), loading grammars on demand instead of embedding them (the grammars are about half of
the file; it would need a second request and a format for single grammars). **Native engine:** link-time
optimisation brings 2–6 % (`measure_013` with 300 MB, `CARGO_PROFILE_RELEASE_LTO=fat` and
`CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1` against the default profile, two runs each, 2026-12-23) – no release profile
of its own for that.
`dist/element/editlicious-editor/` is also the npm package `editlicious-editor` (templates for `package.json`, types
and [README](../packages/editlicious-editor/README.md) in `packages/editlicious-editor/`; published only on explicit
instruction). `playScript()` runs typing scripts on its own session (`scriptSteps` from `ed-wasm`, 025 E13).

**How the engine starts (034):** `engine.ts` tries three ways and reports the one taken
(`initEditlicious()` → `{ engine }`): a worker started directly (library on the page's origin), a worker started
from a `blob:` that imports the worker module (library on another origin such as a CDN – a worker script may not
cross origins, a module import may), and the main thread. Only a worker that cannot be *started* leads to the next
way; an engine that cannot be *loaded* fails at once, `initEditlicious()` rejects and every editor sends `ed-error`.
The address of the bundled worker file is taken from the one `new Worker(new URL(…, import.meta.url))` expression the
build rewrites – written with a stand-in class, so the address is known even where the real constructor throws.
Under a CSP the blob way needs `worker-src blob: <origin>` (a module worker's imports are checked against
`worker-src`; measured in Chromium, Firefox, WebKit) – table in the package README. CI job “Web component” builds
the engine of the commit, the element and the package and runs the end-to-end test in all three browsers.

**External colours (026):** The public colour contract consists of the tokens `--ed-*`, `--syn-*`, `--color-*`,
`--shadow-popup` from the first block of `src/styles.css` – set on the element, they override the chosen `scheme`
([package README](../packages/editlicious-editor/README.md), table “Colour variables”; `scripts/theme-vars.test.mjs`
keeps README, tokens and component CSS in sync: no hard-coded colour outside `styles.css`). `scheme="none"` (facade
only, not in `SCHEMES`) derives all scheme tokens from `--ed-bg`/`--ed-text` (`editlicious-editor.css`);
`color-scheme` selects light/dark system colours.

**Selections and ranges (027):** `getSelection()/getSelections()/getRange()` read via `Session::selections()` and
`range_text()` (rope slice, never proportional to document size; 64 MB limit). `replaceRange()` maps to engine command
`replaceRange` (one undo step, identical text = no-op, carets stay in bounds). Page positions: `{ line, ch }` 1-based,
`ch` in Unicode code points (README “Positions”).

**Viewport after edits, line comments (031):** `clamp_scroll` recalculates `max_width` after every text change
(revision) from the visible lines – cost follows the viewport, never the document; the caret keeps the viewport only as
far right as needed to show it. `editor/comment.rs`: command `toggleComment` (one undo step, marker aligned in one
column) with its own table of line-comment markers per grammar (syntect's metadata is not in the loaded set);
`setLineComment` and property `lineComment` override the marker from outside. Languages without line comments: notice
`no_line_comment`, no change.

**Snippets (030):** `ed-core` `editor/snippet.rs` (parser `$1`, `${1:…}`, `$0`, `$NAME`; placeholder mode in the
session: Tab/Shift+Tab jump between stops, identical number = multi-caret) and `editor/track.rs`: positions move along
via the document's edit log (`track_edits`/`take_edits`, active only while something tracks it). Command
`insertSnippet`, `Frame.snippet`.

**External completion (028):** `ProviderCompletion` (facade, per instance) queries the page's provider, filters and
inserts; the view renders entries in its suggestion list via interface `ExternalCompletion` (`EDITOR_COMPLETION`,
`null` in the desktop app). The engine only supplies the cursor context (`completion_context`) – page entries never
cross the engine boundary. Any text/caret change invalidates in-flight responses (`seq` + `AbortSignal`).

**External markers (029):** `ed-core` `editor/deco.rs` – ranges per owner as sorted character offsets that track edits
via the edit log; the frame only carries visible ones (`Frame.decos`, `FrameLine.decos`). Commands
`setDecorations`/`clearDecorations`/`decorationStep` (exposed on the web component as `setMarkers` …; word markers from
007/019 keep their own commands). Drawn with CSS (wavy underline via `text-decoration`, tint via `color-mix`), colours
`--ed-mark-*`. 100,000 markers: +0.5 ms per keystroke, scrolling unchanged.

## Screen readers (040)

The editor draws its text itself (hidden from assistive technology); what a screen reader gets is the input field.
It holds **the line of the caret** with caret and selection: `Frame.mirror` (`line`, `start`, `text`, `anchor`,
`head` in UTF-16 units) – at most 1,000 characters, of a long line the window around the caret, and also when the
line is out of view. Line, word, character and braille then come from the screen reader's own means. With several
cursors or a block selection there is no mirror; their number is announced in the live region.
The field is no editor of its own: input is taken from **what changed in the field** (`features/editor/
field-input.ts`: typing at the caret → `type`, a character beside it → `backspace`/`delete`, anything else – a
word corrected by dictation, an accent chosen from a held key – → `replaceRange` at the place the field stands
for). The field is written only when no command is on its way and no composition is open (a frame in between is
older than what was typed since); a composition starts in an empty field as before. `aria-multiline`,
`aria-readonly`, the `aria-label` of the embedding element reaches the field; the status bar is a group, not a
live region; `view.announcePosition` (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) says line, column and
selection. Cost: 0.26 → 0.27 ms per keystroke in the engine (`measure_013`), 103 ms before and after for typing at
the end of 1M lines in the browser. Checked automatically: the field in Chromium, Firefox and WebKit
(`scripts/embed-e2e.mjs`), a composition in Chromium. **Not** checked: what VoiceOver and NVDA speak –
[`screenreader-check.md`](screenreader-check.md) (in German).

## Internationalisation (i18n)

Runtime i18n without an external library (`src/app/core/i18n/i18n.ts`): English (`en`) is the source, alongside five
translations – six UI languages in total (`en`, `de`, `fr`, `es`, `pl`, `ru`) plus automatic detection via
`auto`/`system` (`systemLanguage()` inspects `navigator.languages` / `navigator.language` and falls back to `en`).

- **Reactive catalogs:** `translatable()` returns an ES Proxy over the English catalog that reads the `language` signal
  on every access – switching languages takes effect without a reload; `phrasebook()` handles flat label maps. `locale`
  (`localeFor()`) and `plural()` use `Intl` while preserving the system region where supported. Completeness and
  placeholders across all catalogs are checked by `catalogs.spec.ts` and `i18n.spec.ts`.
- **Desktop app:** `SettingsStore` applies `settings.language` (`auto`, `system`, `en`, `de`, `fr`, `es`, `pl`, `ru`,
  default `auto`; sanitised in `src-tauri/src/settings.rs`) via `setLanguage()` – updates both the signal and
  `<html lang>`.
- **Embedded mode:** `<ed-editor>` / `<editlicious-editor>` accepts `ui-language` / `uiLanguage` (`auto`, `system`,
  `en`, `de`, `fr`, `es`, `pl`, `ru`, default `auto`) and calls `useLanguage()` instead of `setLanguage()`, leaving the
  host page's `<html lang>` untouched (shared across all embedded editors on the same page).
