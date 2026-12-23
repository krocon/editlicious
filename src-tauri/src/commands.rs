//! Thin Tauri command layer: validate the input, run blocking work on `spawn_blocking`, map
//! errors to `FsError`. Logic lives in pure modules. Every command is `async` – a synchronous
//! command would run on the main thread and freeze the window on a slow disk. The test
//! [`command_rules`] checks this.

use crate::about;
use crate::document::DiskState;
use crate::document::model::{DocInfo, LineEnding, LoadEvent, SaveRequest};
use crate::document::registry::{Registry, lock_doc};
use crate::document::{Document, load};
use crate::editor::model::{Command, Frame};
use crate::editor::playback::Tempo;
use crate::editor::{Clipboard, Session};
use crate::error::{FsError, FsErrorCode};
use crate::follow::{self, Follower, Refresh};
use crate::model::AppInfo;
use crate::playback::{self, PlaybackCheck, PlaybackEvent, RecordingInfo, Source};
use crate::recovery::{self, RecoveredDoc, Recovery, RecoveryItem};
use crate::session_file::{self, SessionFile};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// App-wide state: the editor sessions (one per open document, design 003) and the clipboard.
#[derive(Default)]
pub struct AppState {
    sessions: Arc<Registry<Session>>,
    clipboard: Arc<Mutex<SystemClipboard>>,
    /// The frontend asks about unsaved files before the window closes (design 004 E4).
    pub close_handled: AtomicBool,
    /// The running match count – a new one cancels it (design 006 E4).
    counting: Mutex<Option<Arc<AtomicBool>>>,
    /// The running count of a marked word (design 019) – a new one cancels it.
    counting_marker: Mutex<Option<Arc<AtomicBool>>>,
    /// The running overview (design 010 E3) – a new one cancels it.
    overviewing: Mutex<Option<Arc<AtomicBool>>>,
    /// Files handed to the app ("open with", a second start): `(frontend ready, waiting files)`
    /// – before the frontend asked for its start files they wait here (design 012 E3).
    opened: Mutex<(bool, Vec<String>)>,
    /// Config files that could not be read (rights, locked): never written over with defaults
    /// in this run (design 013 review #10).
    keep: Mutex<std::collections::HashSet<&'static str>>,
    /// Running playbacks by document (design 015 E9/E10).
    playing: crate::mcp::Playing,
    /// AI control (design 016): what the UI told the tools, and the bridge while it is on.
    mcp_ui: Arc<Mutex<crate::mcp::UiState>>,
    mcp_server: Mutex<Option<crate::mcp::Server>>,
    /// The running video export – a new one or `cancel_export` stops it (design 017).
    exporting: Mutex<Option<Arc<AtomicBool>>>,
    /// Recovery after a crash (design 036), started with the first command that needs it;
    /// `None` inside: its folder cannot be used.
    recovery: std::sync::OnceLock<Option<Arc<Recovery>>>,
    /// The clock of "follow the end of the file" (design 038 B), started when the first
    /// document follows.
    follower: std::sync::OnceLock<()>,
}

impl AppState {
    fn playback_of(&self, id: u64) -> Option<Arc<playback::Control>> {
        self.playing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&id)
            .cloned()
    }

    fn set_keep(&self, file: &'static str, keep: bool) {
        let mut k = self.keep.lock().unwrap_or_else(|e| e.into_inner());
        if keep {
            k.insert(file);
        } else {
            k.remove(file);
        }
    }

    fn keeps(&self, file: &'static str) -> bool {
        self.keep
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(file)
    }
}

/// Event with paths to open while the app runs (design 012 E3).
pub const OPEN_FILES_EVENT: &str = "open-files";

/// Files the system hands over (macOS "open with", a second start on Windows/Linux): queued
/// until the frontend has started, then sent as [`OPEN_FILES_EVENT`].
pub fn files_opened(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let mut q = state.opened.lock().unwrap_or_else(|e| e.into_inner());
    if q.0 {
        drop(q);
        use tauri::Emitter;
        let _ = app.emit(OPEN_FILES_EVENT, paths);
    } else {
        q.1.extend(paths);
    }
}

/// Existing files among command-line arguments (`-` options skipped, relative to `cwd`).
pub fn paths_from_args(args: impl IntoIterator<Item = String>, cwd: Option<&Path>) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| {
            let p = PathBuf::from(&a);
            let p = if p.is_absolute() { p } else { cwd?.join(p) };
            p.is_file().then(|| p.to_string_lossy().into_owned())
        })
        .collect()
}

pub use crate::search::MatchCount;

/// The system clipboard (design 003 E5): one long-lived `arboard` handle – on Linux the text
/// lives only as long as the handle.
#[derive(Default)]
pub struct SystemClipboard(Option<arboard::Clipboard>);

impl SystemClipboard {
    fn handle(&mut self) -> Option<&mut arboard::Clipboard> {
        if self.0.is_none() {
            self.0 = arboard::Clipboard::new().ok();
        }
        self.0.as_mut()
    }
}

impl Clipboard for SystemClipboard {
    fn get(&mut self) -> Option<String> {
        self.handle()?.get_text().ok()
    }

    fn set(&mut self, text: String) -> bool {
        self.handle().is_some_and(|c| c.set_text(text).is_ok())
    }

    fn set_html(&mut self, html: String, alt: String) -> bool {
        self.handle()
            .is_some_and(|c| c.set_html(html, Some(alt)).is_ok())
    }
}

/// Runs blocking work off the async runtime.
async fn blocking<T, F>(f: F) -> Result<T, FsError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, FsError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| FsError::new(FsErrorCode::Io, e.to_string(), None))?
}

/// Name, version (from `package.json` via `tauri.conf.json`) and platform for the About dialog.
#[tauri::command]
pub async fn get_app_info(app: AppHandle) -> Result<AppInfo, FsError> {
    let pkg = app.package_info();
    Ok(about::app_info("editlicious", &pkg.version.to_string()))
}

/// A path from the frontend: absolute, not empty, no NUL.
fn file_path(path: &str) -> Result<PathBuf, FsError> {
    let p = PathBuf::from(path);
    if path.is_empty() || path.contains('\0') || !p.is_absolute() {
        return Err(FsError::new(FsErrorCode::InvalidPath, "invalid path", None));
    }
    Ok(p)
}

fn info_of(sessions: &Registry<Session>, id: u64) -> Result<DocInfo, FsError> {
    let handle = sessions.get(id)?;
    let s = lock_doc(&handle);
    Ok(s.doc.info(id))
}

/// What the user decided about a file (design 032 E5): an unknown encoding is refused.
fn load_options(
    encoding: Option<&str>,
    as_text: Option<bool>,
) -> Result<load::LoadOptions, FsError> {
    Ok(load::LoadOptions {
        encoding: encoding
            .map(crate::document::encoding_for_label)
            .transpose()?,
        as_text: as_text.unwrap_or(false),
    })
}

/// Opens a text file (design 002 E4) in a new editor session; progress goes to `on_event`,
/// `cancel_load(load_id)` stops it. `encoding` reads it in that encoding without guessing,
/// `as_text` although it does not look like text (design 032 E5).
#[tauri::command]
pub async fn open_document(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    load_id: u64,
    encoding: Option<String>,
    as_text: Option<bool>,
    on_event: Channel<LoadEvent>,
) -> Result<DocInfo, FsError> {
    let path = file_path(&path)?;
    let opts = load_options(encoding.as_deref(), as_text)?;
    let sessions = state.sessions.clone();
    let recovery = started_recovery(&state);
    // the user's own word lists may have changed (design 023 E13)
    let words = config_dir(&app).ok();
    blocking(move || {
        if let Some(dir) = words {
            crate::user_words::load(&dir);
        }
        let cancel = sessions.start_load(load_id);
        let result = load::load_file_with(&path, &opts, &cancel, &mut |loaded, total| {
            let _ = on_event.send(LoadEvent::Progress { loaded, total });
        });
        sessions.finish_load(load_id);
        let loaded = result?;
        if loaded.nul_bytes {
            let _ = on_event.send(LoadEvent::NulBytes);
        }
        let doc = Document::from_loaded(loaded, &path);
        let id = sessions.reserve_id();
        let mut session = Session::new(doc, id);
        if let Some(r) = &recovery {
            r.watch(id, &mut session);
        }
        sessions.insert(id, session);
        info_of(&sessions, id)
    })
    .await
}

#[tauri::command]
pub async fn cancel_load(state: State<'_, AppState>, load_id: u64) -> Result<(), FsError> {
    state.sessions.cancel_load(load_id);
    Ok(())
}

/// A new, empty document in its own session; `line_ending` from the settings (`auto` =
/// the platform's).
#[tauri::command]
pub async fn new_document(
    state: State<'_, AppState>,
    line_ending: Option<LineEnding>,
) -> Result<DocInfo, FsError> {
    let id = state.sessions.reserve_id();
    let doc = Document::new_empty(line_ending.unwrap_or(if cfg!(windows) {
        LineEnding::Crlf
    } else {
        LineEnding::Lf
    }));
    let mut session = Session::new(doc, id);
    if let Some(r) = started_recovery(&state) {
        r.watch(id, &mut session);
    }
    state.sessions.insert(id, session);
    info_of(&state.sessions, id)
}

#[tauri::command]
pub async fn close_document(state: State<'_, AppState>, id: u64) -> Result<(), FsError> {
    if let Some(c) = state.playback_of(id) {
        c.stop();
    }
    state.sessions.remove(id);
    // closed (saved, or "don't save"): nothing to recover
    if let Some(r) = started_recovery(&state) {
        r.forget(id);
    }
    Ok(())
}

#[tauri::command]
pub async fn document_info(state: State<'_, AppState>, id: u64) -> Result<DocInfo, FsError> {
    let sessions = state.sessions.clone();
    blocking(move || info_of(&sessions, id)).await
}

/// Runs one editor command (design 003) and returns the frame to draw.
#[tauri::command]
pub async fn editor_command(
    app: AppHandle,
    state: State<'_, AppState>,
    id: u64,
    cmd: Command,
) -> Result<Frame, FsError> {
    if matches!(cmd, Command::SetFollow { follow: true }) {
        start_follower(&app);
    }
    // a playback runs: only the view may change (design 015 E10)
    if !cmd.is_view_only() && state.playback_of(id).is_some() {
        return Err(FsError::new(
            FsErrorCode::PlaybackRunning,
            "playback running",
            None,
        ));
    }
    let handle = state.sessions.get(id)?;
    let clipboard = state.clipboard.clone();
    blocking(move || {
        let mut session = lock_doc(&handle);
        let mut clip = clipboard.lock().unwrap_or_else(|e| e.into_inner());
        session.run(cmd, &mut *clip)
    })
    .await
}

/// Most text the app's small fields take from the clipboard (find, "Open path…").
const MAX_FIELD_CLIPBOARD: usize = 1 << 20;

/// Clipboard text for a focused text field of the UI: the native macOS menu takes ⌘V before
/// the webview sees it. `None` = no text; more than 1 MiB is `selection_too_large`.
#[tauri::command]
pub async fn read_clipboard_text(state: State<'_, AppState>) -> Result<Option<String>, FsError> {
    let clipboard = state.clipboard.clone();
    blocking(move || {
        let text = clipboard.lock().unwrap_or_else(|e| e.into_inner()).get();
        match text {
            Some(t) if t.len() > MAX_FIELD_CLIPBOARD => Err(FsError::new(
                FsErrorCode::SelectionTooLarge,
                "clipboard text too large for a field",
                None,
            )),
            t => Ok(t),
        }
    })
    .await
}

/// Text copied or cut in a text field of the UI (⌘C/⌘X of the native macOS menu).
#[tauri::command]
pub async fn write_clipboard_text(state: State<'_, AppState>, text: String) -> Result<(), FsError> {
    let clipboard = state.clipboard.clone();
    blocking(move || {
        if clipboard
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .set(text)
        {
            Ok(())
        } else {
            Err(FsError::new(
                FsErrorCode::Io,
                "clipboard not available",
                None,
            ))
        }
    })
    .await
}

// ---------------------------------------------------------------- recording (design 015)

#[tauri::command]
pub async fn start_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    id: u64,
) -> Result<(), FsError> {
    let handle = state.sessions.get(id)?;
    let version = app.package_info().version.to_string();
    blocking(move || {
        lock_doc(&handle).start_recording(&version);
        Ok(())
    })
    .await
}

/// Stops the recording; `None` when none ran.
#[tauri::command]
pub async fn stop_recording(
    state: State<'_, AppState>,
    id: u64,
) -> Result<Option<RecordingInfo>, FsError> {
    let handle = state.sessions.get(id)?;
    blocking(move || Ok(lock_doc(&handle).stop_recording().map(RecordingInfo::of))).await
}

/// Saves the last recording as `*.edrec.jsonl` or as a script.
#[tauri::command]
pub async fn save_recording(
    state: State<'_, AppState>,
    id: u64,
    path: String,
    script: bool,
) -> Result<(), FsError> {
    let path = file_path(&path)?;
    let handle = state.sessions.get(id)?;
    blocking(move || playback::save(&lock_doc(&handle), &path, script)).await
}

/// What would play: kind, steps, duration, recorded on another text?
#[tauri::command]
pub async fn check_playback(
    state: State<'_, AppState>,
    id: u64,
    source: Source,
) -> Result<PlaybackCheck, FsError> {
    if let Source::Path { path } = &source {
        file_path(path)?;
    }
    let handle = state.sessions.get(id)?;
    blocking(move || {
        let s = lock_doc(&handle);
        let loaded = playback::load(&source, &s)?;
        Ok(playback::check(&loaded, &s))
    })
    .await
}

/// Plays a recording or script into the document; frames and progress go to `on_event`
/// until `done`. `tempo` `None` = as the source says.
#[tauri::command]
pub async fn play(
    state: State<'_, AppState>,
    id: u64,
    source: Source,
    tempo: Option<Tempo>,
    on_event: Channel<PlaybackEvent>,
) -> Result<(), FsError> {
    if let Source::Path { path } = &source {
        file_path(path)?;
    }
    let handle = state.sessions.get(id)?;
    let control = Arc::new(playback::Control::default());
    {
        let mut playing = state.playing.lock().unwrap_or_else(|e| e.into_inner());
        if playing.contains_key(&id) {
            return Err(FsError::new(
                FsErrorCode::PlaybackRunning,
                "playback running",
                None,
            ));
        }
        playing.insert(id, control.clone());
    }
    let playing = state.playing.clone();
    let release = move || {
        playing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
    };
    let h = handle.clone();
    let steps = blocking(move || {
        let s = lock_doc(&h);
        let loaded = playback::load(&source, &s)?;
        Ok(crate::editor::playback::timeline(
            &loaded.items,
            tempo.unwrap_or(loaded.default_tempo),
        ))
    })
    .await;
    let steps = match steps {
        Ok(s) => s,
        Err(e) => {
            release();
            return Err(e);
        }
    };
    std::thread::spawn(move || {
        playback::run(handle, steps, control, |e| {
            let _ = on_event.send(e);
        });
        release();
    });
    Ok(())
}

/// `pause`, `resume`, `stop` or `step` (one step while paused).
#[tauri::command]
pub async fn playback_control(
    state: State<'_, AppState>,
    id: u64,
    action: String,
) -> Result<(), FsError> {
    let Some(c) = state.playback_of(id) else {
        return Ok(());
    };
    match action.as_str() {
        "pause" => c.pause(),
        "resume" => c.resume(),
        "stop" => c.stop(),
        "step" => c.step(),
        _ => {
            return Err(FsError::new(
                FsErrorCode::InvalidEdit,
                "unknown action",
                None,
            ));
        }
    }
    Ok(())
}

/// Counts the matches of a query on a snapshot of the text (O(1) clone) – typing goes on while
/// a big file is counted; a newer count cancels this one (`cancelled`).
#[tauri::command]
pub async fn count_matches(
    state: State<'_, AppState>,
    id: u64,
    query: crate::search::Query,
) -> Result<MatchCount, FsError> {
    let re = crate::search::compile(&query)?;
    let (rope, start, end) = lock_doc(&state.sessions.get(id)?).search_snapshot();
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(old) = state
        .counting
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(cancel.clone())
    {
        old.store(true, Ordering::Relaxed);
    }
    blocking(move || {
        crate::search::match_count(&rope, &re, start, end, &cancel)
            .ok_or_else(|| FsError::new(FsErrorCode::Cancelled, "cancelled", None))
    })
    .await
}

/// How often the marked word at the caret occurs (status bar, design 019); `None` = the caret
/// is on no marked word. Counted on a snapshot; a newer count cancels this one.
#[tauri::command]
pub async fn count_marker(state: State<'_, AppState>, id: u64) -> Result<Option<usize>, FsError> {
    let Some((rope, re)) = lock_doc(&state.sessions.get(id)?).marker_snapshot() else {
        return Ok(None);
    };
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(old) = state
        .counting_marker
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(cancel.clone())
    {
        old.store(true, Ordering::Relaxed);
    }
    blocking(move || {
        let (total, _) = crate::search::count(&rope, &re, 0, &cancel)
            .ok_or_else(|| FsError::new(FsErrorCode::Cancelled, "cancelled", None))?;
        Ok(Some(total))
    })
    .await
}

/// Where search matches and markers are, for the scrollbar (design 010 E3): one byte per
/// slice of the lines (bit 1 = match, bit 2 = marker). A newer call cancels this one.
#[tauri::command]
pub async fn overview(
    state: State<'_, AppState>,
    id: u64,
    buckets: usize,
) -> Result<Vec<u8>, FsError> {
    let (rope, layers) = lock_doc(&state.sessions.get(id)?).overview_snapshot();
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(old) = state
        .overviewing
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(cancel.clone())
    {
        old.store(true, Ordering::Relaxed);
    }
    if layers.is_empty() {
        return Ok(Vec::new());
    }
    blocking(move || {
        crate::search::overview(&rope, &layers, buckets, &cancel)
            .ok_or_else(|| FsError::new(FsErrorCode::Cancelled, "cancelled", None))
    })
    .await
}

/// Encodings the status bar offers (design 010 E2).
#[tauri::command]
pub async fn list_encodings() -> Result<Vec<String>, FsError> {
    Ok(crate::document::ENCODINGS
        .iter()
        .map(|e| (*e).to_owned())
        .collect())
}

/// All languages of the highlighter (design 008).
#[tauri::command]
pub async fn list_languages() -> Result<Vec<String>, FsError> {
    blocking(|| Ok(crate::highlight::languages())).await
}

/// Saves (design 002 E8); "Save as" passes a path, "Save with encoding" an encoding.
#[tauri::command]
pub async fn save_document(
    state: State<'_, AppState>,
    id: u64,
    req: SaveRequest,
) -> Result<DocInfo, FsError> {
    if let Some(p) = &req.path {
        file_path(p)?;
    }
    let handle = state.sessions.get(id)?;
    let recovery = started_recovery(&state);
    blocking(move || {
        let mut s = lock_doc(&handle);
        s.doc.save(&req)?;
        // saved: the journal of the unsaved changes goes at once (design 036)
        if let Some(r) = &recovery {
            r.saved(id, &mut s);
        }
        Ok(s.doc.info(id))
    })
    .await
}

/// Files given on the command line (open with …, `editlicious file.txt`) and those the system
/// handed over before the frontend was ready; from now on new ones come as events.
#[tauri::command]
pub async fn startup_paths(state: State<'_, AppState>) -> Result<Vec<String>, FsError> {
    let cwd = std::env::current_dir().ok();
    let mut paths = paths_from_args(std::env::args().skip(1), cwd.as_deref());
    let mut q = state.opened.lock().unwrap_or_else(|e| e.into_inner());
    q.0 = true;
    paths.append(&mut q.1);
    Ok(paths)
}

/// Reloads a document from disk (changed outside, design 004 E6); caret and scroll stay.
/// `encoding` and `as_text` as in [`open_document`]. Like opening, the reload reports its
/// progress to `on_event` and `cancel_load(load_id)` stops it (design 038 A5).
#[tauri::command]
pub async fn reload_document(
    state: State<'_, AppState>,
    id: u64,
    encoding: Option<String>,
    only_if_clean: Option<bool>,
    as_text: Option<bool>,
    load_id: u64,
    on_event: Channel<LoadEvent>,
) -> Result<DocInfo, FsError> {
    let only_if_clean = only_if_clean.unwrap_or(false);
    let handle = state.sessions.get(id)?;
    let opts = load_options(encoding.as_deref(), as_text)?;
    let recovery = started_recovery(&state);
    let sessions = state.sessions.clone();
    blocking(move || {
        let path = lock_doc(&handle)
            .doc
            .path
            .clone()
            .ok_or_else(|| FsError::new(FsErrorCode::InvalidPath, "no path", None))?;
        let cancel = sessions.start_load(load_id);
        // with an encoding: "reopen with encoding" (design 010 E2); a file opened as text
        // although it does not look like it is read that way again (design 032 E5)
        let result = load::load_file_with(&path, &opts, &cancel, &mut |loaded, total| {
            let _ = on_event.send(LoadEvent::Progress { loaded, total });
        });
        sessions.finish_load(load_id);
        let loaded = result?;
        let mut s = lock_doc(&handle);
        // typed into while the file was read: the user decides (design 013 review #3)
        if only_if_clean && s.doc.dirty() {
            return Err(FsError::new(
                FsErrorCode::DocumentEdited,
                "edited meanwhile",
                Some(&path),
            ));
        }
        s.replace_document(Document::from_loaded(loaded, &path));
        // a fresh text from disk: nothing unsaved any more
        if let Some(r) = &recovery {
            r.watch(id, &mut s);
        }
        Ok(s.doc.info(id))
    })
    .await
}

/// Looks at the file of a document: a file that only grew gets its new end appended (not an
/// edit – the document stays unchanged), everything else is reported. Cheap when nothing
/// happened (one `stat`): the check on window focus. Files that are followed are looked at by
/// the clock ([`crate::follow`]), which sends the same answer as an event.
#[tauri::command]
pub async fn refresh_document(state: State<'_, AppState>, id: u64) -> Result<Refresh, FsError> {
    let handle = state.sessions.get(id)?;
    blocking(move || {
        let mut s = lock_doc(&handle);
        let kind = Refresh::kind_of(&s.refresh_from_disk(&AtomicBool::new(false))?);
        Ok(Refresh {
            kind,
            info: s.doc.info(id),
        })
    })
    .await
}

/// The lines with a match of `query` – or, with `invert`, those without one – as a new,
/// unnamed document with the encoding, line ending and language of its source (design 038 C).
/// Works on a snapshot (the source stays usable), reports its progress, `cancel_load(load_id)`
/// stops it. `None`: no line at all – no document is made. Nothing of the text crosses IPC.
#[tauri::command]
pub async fn extract_lines(
    state: State<'_, AppState>,
    id: u64,
    query: crate::search::Query,
    invert: bool,
    load_id: u64,
    on_event: Channel<LoadEvent>,
) -> Result<Option<DocInfo>, FsError> {
    let re = crate::search::compile(&query)?;
    let handle = state.sessions.get(id)?;
    let sessions = state.sessions.clone();
    let recovery = started_recovery(&state);
    blocking(move || {
        // the source is locked for a moment only
        let source = lock_doc(&handle).extraction();
        let new_id = sessions.reserve_id();
        let cancel = sessions.start_load(load_id);
        let made = source.into_session(&re, invert, new_id, &cancel, &mut |loaded, total| {
            let _ = on_event.send(LoadEvent::Progress { loaded, total });
        });
        sessions.finish_load(load_id);
        let Some(mut session) = made? else {
            return Ok(None);
        };
        if let Some(r) = &recovery {
            r.watch(new_id, &mut session);
        }
        sessions.insert(new_id, session);
        info_of(&sessions, new_id).map(Some)
    })
    .await
}

/// Did the file change on disk? (design 004 E6)
#[tauri::command]
pub async fn disk_state(state: State<'_, AppState>, id: u64) -> Result<DiskState, FsError> {
    let handle = state.sessions.get(id)?;
    blocking(move || Ok(lock_doc(&handle).doc.disk_state())).await
}

/// The folder of a file path from the frontend (paths are opaque there, CLAUDE.md §4).
fn folder_of(file: Option<&str>) -> Option<PathBuf> {
    let p = file_path(file?).ok()?;
    p.parent().filter(|d| d.is_dir()).map(|d| d.to_path_buf())
}

/// Native "open" dialog (several files, starting next to `near`); `None` = cancelled.
#[tauri::command]
pub async fn pick_open_files(
    app: AppHandle,
    near: Option<String>,
) -> Result<Option<Vec<String>>, FsError> {
    blocking(move || {
        let mut d = app.dialog().file();
        if let Some(dir) = folder_of(near.as_deref()) {
            d = d.set_directory(dir);
        }
        Ok(d.blocking_pick_files().map(|files| {
            files
                .into_iter()
                .filter_map(|f| f.into_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .collect()
        }))
    })
    .await
}

/// Native "save as" dialog; `None` = cancelled.
#[tauri::command]
pub async fn pick_save_path(
    app: AppHandle,
    name: String,
    near: Option<String>,
) -> Result<Option<String>, FsError> {
    blocking(move || {
        let mut d = app.dialog().file().set_file_name(name);
        if let Some(dir) = folder_of(near.as_deref()) {
            d = d.set_directory(dir);
        }
        Ok(d.blocking_save_file()
            .and_then(|f| f.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned()))
    })
    .await
}

/// Home folder and folder of `near` for "Open path…" (prompt 024).
fn path_context(app: &AppHandle, near: Option<&str>) -> (Option<PathBuf>, Option<PathBuf>) {
    (app.path().home_dir().ok(), folder_of(near))
}

/// "Open path…": the text the field starts with (folder of `near`, `~` for home).
#[tauri::command]
pub async fn open_path_start(app: AppHandle, near: Option<String>) -> Result<String, FsError> {
    blocking(move || {
        let home = app.path().home_dir().ok();
        let near = near.as_deref().and_then(|p| file_path(p).ok());
        Ok(crate::path_input::start_text(
            near.as_deref(),
            home.as_deref(),
        ))
    })
    .await
}

/// "Open path…": the typed text → an existing file (`~`, quotes, `file://`, relative to `near`).
#[tauri::command]
pub async fn resolve_open_path(
    app: AppHandle,
    input: String,
    near: Option<String>,
) -> Result<String, FsError> {
    blocking(move || {
        let (home, base) = path_context(&app, near.as_deref());
        crate::path_input::resolve(&input, home.as_deref(), base.as_deref())
    })
    .await
}

/// "Open path…": folder entries matching the typed text (Tab completion).
#[tauri::command]
pub async fn complete_open_path(
    app: AppHandle,
    input: String,
    near: Option<String>,
) -> Result<crate::path_input::PathCompletion, FsError> {
    blocking(move || {
        let (home, base) = path_context(&app, near.as_deref());
        Ok(crate::path_input::complete(
            &input,
            home.as_deref(),
            base.as_deref(),
            crate::path_input::MAX_ENTRIES,
        ))
    })
    .await
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, FsError> {
    app.path()
        .app_config_dir()
        .map_err(|e| FsError::new(FsErrorCode::Io, e.to_string(), None))
}

/// The settings (design 009); problems with the file come as a warning.
#[tauri::command]
pub async fn load_settings(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<crate::config_file::Loaded<crate::settings::Settings>, FsError> {
    let dir = config_dir(&app)?;
    let loaded = blocking(move || {
        crate::user_words::load(&dir);
        Ok(crate::settings::load(&dir))
    })
    .await?;
    state.set_keep("settings", !loaded.persist);
    Ok(loaded)
}

/// Saves and returns the settings as stored (checked, clamped).
#[tauri::command]
pub async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: crate::settings::Settings,
) -> Result<crate::settings::Settings, FsError> {
    if state.keeps("settings") {
        return Ok(settings);
    }
    let dir = config_dir(&app)?;
    blocking(move || crate::settings::save(&dir, settings).map_err(|e| FsError::from_io(&e, &dir)))
        .await
}

/// The session of the last run (design 004 E5).
#[tauri::command]
pub async fn load_session(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SessionFile, FsError> {
    let dir = config_dir(&app)?;
    let loaded = blocking(move || Ok(session_file::load(&dir))).await?;
    state.set_keep("session", !loaded.persist);
    Ok(loaded.value)
}

#[tauri::command]
pub async fn save_session(
    app: AppHandle,
    state: State<'_, AppState>,
    session: SessionFile,
) -> Result<(), FsError> {
    if state.keeps("session") {
        return Ok(());
    }
    let dir = config_dir(&app)?;
    blocking(move || session_file::save(&dir, session).map_err(|e| FsError::from_io(&e, &dir)))
        .await
}

#[tauri::command]
pub async fn set_title(app: AppHandle, title: String) -> Result<(), FsError> {
    if let Some(w) = app.get_webview_window("main") {
        let title: String = title.chars().take(300).collect();
        w.set_title(&title)
            .map_err(|e| FsError::new(FsErrorCode::Io, e.to_string(), None))?;
    }
    Ok(())
}

/// From now on the window's close button asks the frontend first (event `close-requested`).
#[tauri::command]
pub async fn take_over_close(state: State<'_, AppState>) -> Result<(), FsError> {
    state.close_handled.store(true, Ordering::Relaxed);
    Ok(())
}

/// Quits after the frontend has dealt with unsaved files.
#[tauri::command]
pub async fn quit_app(app: AppHandle) -> Result<(), FsError> {
    clean_exit(&app);
    app.exit(0);
    Ok(())
}

/// The name to show for a path, and whether its file is there (design 037).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileName {
    pub name: String,
    pub exists: bool,
}

/// Most paths one call answers (a session holds 100 files at most).
const MAX_FILE_NAMES: usize = 1000;

pub fn file_name_of(path: &str) -> FileName {
    let p = Path::new(path);
    FileName {
        name: p
            .file_name()
            .map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned()),
        // only a look at the folder entry – the file is not opened, let alone read
        exists: p.is_absolute() && p.is_file(),
    }
}

/// Names for the tabs of a session and which of its files are gone – one call, only `stat`
/// (paths are opaque to the frontend; the start must not wait for any file's content).
#[tauri::command]
pub async fn file_names(paths: Vec<String>) -> Result<Vec<FileName>, FsError> {
    blocking(move || {
        Ok(paths
            .iter()
            .take(MAX_FILE_NAMES)
            .map(|p| file_name_of(p))
            .collect())
    })
    .await
}

// ---------------------------------------------------------------- recovery (design 036)

/// Recovery, if it was started in this run.
fn started_recovery(state: &AppState) -> Option<Arc<Recovery>> {
    state.recovery.get().cloned().flatten()
}

/// Starts recovery on first use: the folder in the app's data folder, the mark that this
/// instance lives, and the thread that writes the journals every few seconds.
fn recovery_of(app: &AppHandle) -> Option<Arc<Recovery>> {
    let state = app.state::<AppState>();
    state
        .recovery
        .get_or_init(|| {
            let dir = app.path().app_data_dir().ok()?.join(recovery::FOLDER);
            let r = Arc::new(Recovery::open(&dir).ok()?);
            let (worker, sessions, handle) = (r.clone(), state.sessions.clone(), app.clone());
            std::thread::Builder::new()
                .name("recovery".into())
                .spawn(move || {
                    loop {
                        std::thread::sleep(recovery::INTERVAL);
                        tell_recovery(&handle, worker.flush(&sessions));
                    }
                })
                .ok()?;
            Some(r)
        })
        .clone()
}

/// Starts the clock of "follow the end of the file" (once): every second the sessions that
/// follow get a look at their files, and the UI hears what happened ([`follow::EVENT`]).
fn start_follower(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.follower.get_or_init(|| {
        let sessions = state.sessions.clone();
        let handle = app.clone();
        let _ = std::thread::Builder::new()
            .name("follow".into())
            .spawn(move || {
                use tauri::Emitter;
                let follower = Follower::default();
                loop {
                    std::thread::sleep(follow::INTERVAL);
                    for news in follower.pass(&sessions) {
                        let _ = handle.emit(follow::EVENT, news);
                    }
                }
            });
    });
}

/// What the status line should say about the journals.
fn tell_recovery(app: &AppHandle, said: Vec<recovery::RecoveryStatus>) {
    use tauri::Emitter;
    for s in said {
        let _ = app.emit("recovery-status", s);
    }
}

/// A clean end: nothing of this run stays in the recovery folder.
pub fn clean_exit(app: &AppHandle) {
    if let Some(r) = started_recovery(&app.state::<AppState>()) {
        r.clear();
    }
}

/// The setting "keep unsaved changes for the case of a crash" – and the start of recovery.
#[tauri::command]
pub async fn recovery_configure(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), FsError> {
    let sessions = state.sessions.clone();
    blocking(move || {
        if let Some(r) = recovery_of(&app) {
            r.set_enabled(enabled, &sessions);
            tell_recovery(&app, r.flush(&sessions));
        }
        Ok(())
    })
    .await
}

/// Writes the journals now (the window lost the focus).
#[tauri::command]
pub async fn recovery_flush(app: AppHandle, state: State<'_, AppState>) -> Result<(), FsError> {
    let sessions = state.sessions.clone();
    let recovery = started_recovery(&state);
    blocking(move || {
        if let Some(r) = recovery {
            tell_recovery(&app, r.flush(&sessions));
        }
        Ok(())
    })
    .await
}

/// What an instance that died left behind – for the offer at the start. Never the text.
#[tauri::command]
pub async fn recovery_list(app: AppHandle) -> Result<Vec<RecoveryItem>, FsError> {
    blocking(move || Ok(recovery_of(&app).map_or_else(Vec::new, |r| r.list()))).await
}

/// Brings a document back: open and changed, nothing written to the user's file.
#[tauri::command]
pub async fn recovery_restore(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> Result<RecoveredDoc, FsError> {
    let sessions = state.sessions.clone();
    blocking(move || {
        let r = recovery_of(&app)
            .ok_or_else(|| FsError::new(FsErrorCode::NotFound, "no recovery", None))?;
        r.restore(&key, &sessions)
    })
    .await
}

/// Throws a journal away.
#[tauri::command]
pub async fn recovery_discard(app: AppHandle, key: String) -> Result<(), FsError> {
    blocking(move || match recovery_of(&app) {
        Some(r) => r.discard(&key),
        None => Ok(()),
    })
    .await
}

/// The end-to-end checks answer the offer at the start without a click: `restore`, `discard`
/// or `later` from `EDITLICIOUS_E2E_RECOVERY` – in debug builds only (`scripts/app-e2e.mjs`).
#[tauri::command]
pub async fn recovery_auto_answer() -> Result<Option<String>, FsError> {
    if !cfg!(debug_assertions) {
        return Ok(None);
    }
    Ok(std::env::var("EDITLICIOUS_E2E_RECOVERY")
        .ok()
        .filter(|a| matches!(a.as_str(), "restore" | "discard" | "later")))
}

fn io_error(message: impl Into<String>) -> FsError {
    FsError::new(FsErrorCode::Io, message, None)
}

/// Full screen on/off (design 005); returns the new state.
#[tauri::command]
pub async fn toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, FsError> {
    let on = !window
        .is_fullscreen()
        .map_err(|e| io_error(e.to_string()))?;
    window
        .set_fullscreen(on)
        .map_err(|e| io_error(e.to_string()))?;
    Ok(on)
}

/// The native menu bar (macOS) from the frontend's menu model (design 005, from comic-commander).
#[tauri::command]
pub async fn set_app_menu(app: AppHandle, spec: crate::app_menu::MenuSpec) -> Result<(), FsError> {
    crate::app_menu::validate(&spec)?;
    apply_app_menu(app, spec).await
}

/// macOS: menus are built on the main thread; the answer is awaited off the async runtime.
#[cfg(target_os = "macos")]
async fn apply_app_menu(app: AppHandle, spec: crate::app_menu::MenuSpec) -> Result<(), FsError> {
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::app_menu::apply(&handle, &spec));
    })
    .map_err(|e| io_error(e.to_string()))?;
    blocking(move || {
        rx.recv()
            .map_err(|e| io_error(e.to_string()))?
            .map_err(|e| io_error(e.to_string()))
    })
    .await
}

/// Windows/Linux: the HTML menu bar needs nothing from the backend.
#[cfg(not(target_os = "macos"))]
async fn apply_app_menu(_app: AppHandle, _spec: crate::app_menu::MenuSpec) -> Result<(), FsError> {
    Ok(())
}

/// The user's shortcut overrides (`keymap.json`, design 005 E5).
#[tauri::command]
pub async fn load_keymap_overrides(
    app: AppHandle,
) -> Result<crate::keymap_file::KeymapOverrides, FsError> {
    blocking(move || Ok(crate::keymap_file::load(&config_dir(&app)?))).await
}

/// Should a close request wait for the frontend?
pub fn close_handled(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .close_handled
        .load(Ordering::Relaxed)
}

#[cfg(test)]
mod args_tests {
    use super::paths_from_args;

    #[test]
    fn paths_from_args_keeps_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "x").unwrap();
        let abs = dir.path().join("a.txt").to_string_lossy().into_owned();
        let got = paths_from_args(
            [
                "-psn_0_1".into(),
                "a.txt".into(),
                "missing.txt".into(),
                abs.clone(),
            ],
            Some(dir.path()),
        );
        assert_eq!(got, vec![abs.clone(), abs]);
        assert!(paths_from_args(["a.txt".to_string()], None).is_empty());
    }
}

#[cfg(test)]
mod file_name_tests {
    use super::file_name_of;

    #[test]
    fn names_for_the_tabs_of_a_session() {
        // design 037: only a look at the folder entry – name and "is it there"
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("grüße 😀.txt");
        std::fs::write(&file, "x").unwrap();
        let n = file_name_of(&file.to_string_lossy());
        assert_eq!((n.name.as_str(), n.exists), ("grüße 😀.txt", true));
        let gone = file_name_of(&dir.path().join("gone.log").to_string_lossy());
        assert_eq!((gone.name.as_str(), gone.exists), ("gone.log", false));
        // a folder is no file to open; a relative path is none of ours
        assert!(!file_name_of(&dir.path().to_string_lossy()).exists);
        let rel = file_name_of("relative/a.txt");
        assert_eq!((rel.name.as_str(), rel.exists), ("a.txt", false));
        assert_eq!(file_name_of("").name, "");
    }
}

#[cfg(test)]
mod command_rules {
    /// Every `#[tauri::command]` in this file is an `async fn`.
    #[test]
    fn commands_are_async() {
        let src = include_str!("commands.rs");
        let mut lines = src.lines();
        let mut count = 0;
        while let Some(line) = lines.next() {
            if line.trim() == "#[tauri::command]" {
                let next = lines.next().unwrap_or_default().trim();
                assert!(
                    next.starts_with("pub async fn"),
                    "synchronous command: {next}"
                );
                count += 1;
            }
        }
        assert!(count >= 27);
    }
}

// ---------------------------------------------------------------- AI control (design 016)

use crate::mcp::payload;

/// Tauri events for the UI (design 016 E8).
struct TauriUi(AppHandle);

impl crate::mcp::Ui for TauriUi {
    fn created(&self, id: u64, session: &mut Session) {
        if let Some(r) = started_recovery(&self.0.state::<AppState>()) {
            r.watch(id, session);
        }
    }
    fn opened(&self, info: &DocInfo, activate: bool) {
        self.emit("mcp-opened", payload::opened(info, activate));
    }
    fn activate(&self, id: u64) {
        self.emit("mcp-activate", payload::activate(id));
    }
    fn changed(&self, id: u64) {
        // the AI may have switched "follow the end of the file" on with an engine command
        let sessions = self.0.state::<AppState>().sessions.clone();
        if sessions
            .get(id)
            .is_ok_and(|h| h.try_lock().is_ok_and(|s| s.following()))
        {
            start_follower(&self.0);
        }
        self.emit("mcp-changed", payload::changed(id));
    }
    fn action(&self, id: u64, action: &str) {
        self.emit("mcp-action", payload::action(id, action));
    }
    fn recording(&self, id: u64, on: bool) {
        self.emit("mcp-recording", payload::recording(id, on));
    }
    fn playback(&self, id: u64, event: PlaybackEvent) {
        self.emit("mcp-playback", payload::playback(id, &event));
    }
    fn status(&self, connections: usize) {
        self.emit("mcp-status", payload::status(connections));
    }
}

impl TauriUi {
    fn emit(&self, event: &str, payload: serde_json::Value) {
        use tauri::Emitter;
        let _ = self.0.emit(event, payload);
    }
}

/// State of AI control for the settings dialog.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInfo {
    pub enabled: bool,
    pub connections: usize,
    /// The sidecar program next to the app, `None` when it is missing.
    pub sidecar: Option<String>,
}

fn sidecar_path() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let name = if cfg!(windows) {
        "editlicious-mcp.exe"
    } else {
        "editlicious-mcp"
    };
    let p = exe.parent()?.join(name);
    p.is_file().then(|| p.to_string_lossy().into_owned())
}

fn mcp_info_of(state: &AppState) -> McpInfo {
    let server = state.mcp_server.lock().unwrap_or_else(|e| e.into_inner());
    McpInfo {
        enabled: server.is_some(),
        connections: server.as_ref().map_or(0, |s| s.connections()),
        sidecar: sidecar_path(),
    }
}

/// Turns AI control on (bridge + endpoint file) or off (both gone, connections closed).
#[tauri::command]
pub async fn mcp_enable(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<McpInfo, FsError> {
    let mut server = state.mcp_server.lock().unwrap_or_else(|e| e.into_inner());
    if enabled && server.is_none() {
        let file = config_dir(&app)?.join(ed_mcp::bridge::ENDPOINT_FILE);
        let tools = crate::mcp::Tools {
            sessions: state.sessions.clone(),
            playing: state.playing.clone(),
            ui_state: state.mcp_ui.clone(),
            ui: Arc::new(TauriUi(app.clone())),
            version: app.package_info().version.to_string(),
        };
        *server = Some(crate::mcp::Server::start(Arc::new(tools), &file)?);
    } else if !enabled {
        *server = None;
    }
    drop(server);
    Ok(mcp_info_of(&state))
}

#[tauri::command]
pub async fn mcp_info(state: State<'_, AppState>) -> Result<McpInfo, FsError> {
    Ok(mcp_info_of(&state))
}

/// The UI's actions (id, label) for `list_actions`/`run_action`.
#[tauri::command]
pub async fn mcp_set_actions(
    state: State<'_, AppState>,
    actions: Vec<(String, String)>,
) -> Result<(), FsError> {
    state
        .mcp_ui
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .actions = actions;
    Ok(())
}

/// The active document – tools without `id` work on it.
#[tauri::command]
pub async fn mcp_set_active(state: State<'_, AppState>, id: Option<u64>) -> Result<(), FsError> {
    state
        .mcp_ui
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .active = id;
    Ok(())
}

/// The tabs whose file is not loaded yet, as `(path, name)` – the AI sees them in
/// `list_documents` and opens one by its path (design 037).
#[tauri::command]
pub async fn mcp_set_pending(
    state: State<'_, AppState>,
    tabs: Vec<(String, String)>,
) -> Result<(), FsError> {
    state
        .mcp_ui
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .pending = tabs;
    Ok(())
}

/// Closes every AI connection and stops the playbacks the AI started.
#[tauri::command]
pub async fn mcp_disconnect(state: State<'_, AppState>) -> Result<(), FsError> {
    if let Some(s) = state
        .mcp_server
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        s.disconnect();
    }
    for c in state
        .playing
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .values()
    {
        c.stop();
    }
    Ok(())
}

// ---------------------------------------------------------------- video export (design 017)

/// Renders a recording or script as a video (or PNG frames); progress and the end over
/// `on_event`. Runs on its own thread – the editor stays usable.
#[tauri::command]
pub async fn export_video(
    state: State<'_, AppState>,
    id: u64,
    source: Source,
    options: crate::export::ExportOptions,
    on_event: Channel<crate::export::ExportEvent>,
) -> Result<(), FsError> {
    file_path(&options.path)?;
    if let Source::Path { path } = &source {
        file_path(path)?;
    }
    let handle = state.sessions.get(id)?;
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(old) = state
        .exporting
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(cancel.clone())
    {
        old.store(true, Ordering::SeqCst);
    }
    let o = options.clone();
    let job = blocking(move || crate::export::job_of(&handle, &source, &o)).await?;
    std::thread::spawn(move || {
        let reason = match crate::export::run(job, &options, cancel, |e| {
            let _ = on_event.send(e);
        }) {
            Ok(()) => "finished".to_string(),
            Err(e) => serde_json::to_value(e.code)
                .ok()
                .and_then(|v| v.as_str().map(str::to_owned))
                .unwrap_or_else(|| "io".into()),
        };
        let _ = on_event.send(crate::export::ExportEvent::Done { reason });
    });
    Ok(())
}

#[tauri::command]
pub async fn cancel_export(state: State<'_, AppState>) -> Result<(), FsError> {
    if let Some(c) = state
        .exporting
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
    {
        c.store(true, Ordering::SeqCst);
    }
    Ok(())
}
