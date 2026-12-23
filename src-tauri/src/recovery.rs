//! Recovery after a crash (design 036), the app's side: which open documents have unsaved
//! changes, a journal file for each of them in a folder of the app, and – at the next start –
//! what another instance left behind when it died.
//!
//! The journal itself (format, writing, rebuilding a document) is `ed_core::document::journal`.
//! Here: one generation file per changed document (`<instance>~<document>~<generation>.edj`),
//! rewritten whole for small texts and appended to for large ones; a lock file per running
//! instance (`<instance>.lock`, locked as long as the process lives – the operating system
//! releases it when the process dies, however it dies); and the list of journals whose
//! instance is gone.
//!
//! Nothing here blocks typing: a document is locked only to take what it journalled (and, for a
//! snapshot, a cheap clone of its rope); every file is written after the lock is released.
//! Journals hold the user's text – they go nowhere but this folder, never into a log or over
//! IPC.

use crate::document::journal::{
    self, Base, EXTENSION, Header, JOURNAL_CAP, Record, SMALL_TEXT, Writer,
};
use crate::document::model::DocInfo;
use crate::document::registry::{Registry, lock_doc};
use crate::editor::Session;
use crate::error::{FsError, FsErrorCode};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Sub-folder of the app's data folder.
pub const FOLDER: &str = "recovery";
/// Journals are written at most this often: what a crash can cost.
pub const INTERVAL: Duration = Duration::from_secs(2);
/// After a failed write (disk full) the next try waits this long.
const RETRY_AFTER: Duration = Duration::from_secs(30);
/// Makes the names of instances of one process differ (tests start several).
static INSTANCES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// A journal another instance left behind, as the offer at the start shows it. Never the text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryItem {
    /// The journal (its file name) – what `restore` and `discard` take.
    pub key: String,
    /// The file the document belongs to; `None` for an unnamed one.
    pub path: Option<String>,
    /// Its file name, empty for an unnamed document.
    pub name: String,
    /// When the journal was last written (milliseconds since 1970).
    pub saved_ms: u64,
    /// `ready`: comes back as it was. `detached`: the file changed since – the text comes back
    /// as a new, unnamed document. `baseChanged`: the file changed and the journal cannot be
    /// applied to it. `damaged`: not readable.
    pub state: &'static str,
}

/// A document brought back from a journal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredDoc {
    pub info: DocInfo,
    /// `false`: the end of the journal was damaged – the last changes are missing.
    pub complete: bool,
    /// The document lost its file (it changed or is gone) and came back unnamed.
    pub detached: bool,
}

/// What the status line should say after a flush.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum RecoveryStatus {
    /// The unsaved changes of this document could not be written (disk full, no rights).
    Failed { id: u64 },
    /// … and now they are safe again.
    Resumed { id: u64 },
}

#[derive(Default)]
struct DocState {
    writer: Option<Writer>,
    generation: u32,
    /// Journalling was on while the document was clean, and no record got lost since: the
    /// records build on what is on disk.
    chain: bool,
    /// … and the document was empty then (an unnamed, new one).
    chain_empty: bool,
    failed: bool,
    retry_at: Option<Instant>,
}

/// What to do for one document, decided under its lock and done after it.
enum Job {
    Nothing,
    /// Not changed: no journal.
    Clean,
    Append(Vec<Record>),
    /// A new generation: header, the text (snapshot) or the records since the clean state.
    Start {
        header: Header,
        snapshot: Option<journal::Rope>,
        records: Vec<Record>,
    },
}

pub struct Recovery {
    dir: PathBuf,
    /// This instance: process id and start time.
    token: String,
    /// Held locked while the process lives.
    _lock: File,
    docs: Mutex<HashMap<u64, DocState>>,
    enabled: AtomicBool,
    retry_after: Duration,
}

impl Recovery {
    /// Opens (and creates) the folder and marks this instance as alive.
    pub fn open(dir: &Path) -> io::Result<Self> {
        fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
        let token = format!(
            "{}-{}-{}",
            std::process::id(),
            journal::now_ms(),
            INSTANCES.fetch_add(1, Ordering::Relaxed)
        );
        let lock = create_private(&dir.join(format!("{token}.lock")))?;
        lock.try_lock().map_err(io::Error::other)?;
        Ok(Self {
            dir: dir.to_path_buf(),
            token,
            _lock: lock,
            docs: Mutex::new(HashMap::new()),
            enabled: AtomicBool::new(true),
            retry_after: RETRY_AFTER,
        })
    }

    pub fn enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    /// The setting: off means no journal is written and those of this run are removed.
    pub fn set_enabled(&self, on: bool, sessions: &Registry<Session>) {
        self.enabled.store(on, Ordering::Relaxed);
        if !on {
            self.stop(sessions);
        }
    }

    fn file_of(&self, id: u64, generation: u32) -> PathBuf {
        self.dir
            .join(format!("{}~{id}~{generation}.{EXTENSION}", self.token))
    }

    fn states(&self) -> std::sync::MutexGuard<'_, HashMap<u64, DocState>> {
        self.docs.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn remove_files(state: &mut DocState) {
        if let Some(w) = state.writer.take() {
            let _ = fs::remove_file(w.path());
        }
    }

    /// Stops journalling: nothing is kept in memory, nothing of this run stays on disk.
    fn stop(&self, sessions: &Registry<Session>) {
        for id in sessions.ids() {
            if let Ok(h) = sessions.get(id) {
                lock_doc(&h).doc.journal(false);
            }
        }
        for (_, mut state) in self.states().drain() {
            Self::remove_files(&mut state);
        }
    }

    /// A document was closed: its journal goes at once.
    pub fn forget(&self, id: u64) {
        if let Some(mut state) = self.states().remove(&id) {
            Self::remove_files(&mut state);
        }
    }

    /// A new session, not yet shared: every change from now on is journalled, so the first
    /// generation can build on the file itself (a 1 GB file is not copied because it was
    /// edited within the first two seconds).
    pub fn watch(&self, id: u64, session: &mut Session) {
        if !self.enabled() {
            return;
        }
        let doc = &mut session.doc;
        doc.journal(true);
        let clean = !doc.dirty();
        let state = DocState {
            chain: clean,
            chain_empty: clean && doc.path.is_none() && doc.rope().len_bytes() == 0,
            ..Default::default()
        };
        if let Some(mut old) = self.states().insert(id, state) {
            Self::remove_files(&mut old);
        }
    }

    /// The document was saved (called with it still locked): what was journalled is in the
    /// file now, the journal goes at once, the next one builds on the saved file.
    pub fn saved(&self, id: u64, session: &mut Session) {
        session.doc.take_journal();
        let mut states = self.states();
        let state = states.entry(id).or_default();
        Self::remove_files(state);
        state.chain = self.enabled() && session.doc.journaling();
        state.chain_empty = false;
    }

    /// A clean end: nothing of this run stays behind.
    pub fn clear(&self) {
        self.enabled.store(false, Ordering::Relaxed);
        for (_, mut state) in self.states().drain() {
            Self::remove_files(&mut state);
        }
        let _ = fs::remove_file(self.dir.join(format!("{}.lock", self.token)));
    }

    /// Writes what changed since the last call – every [`INTERVAL`], when the window loses the
    /// focus, before quitting. Returns what the status line should say.
    pub fn flush(&self, sessions: &Registry<Session>) -> Vec<RecoveryStatus> {
        let mut said = Vec::new();
        if !self.enabled() {
            return said;
        }
        let ids = sessions.ids();
        // documents that are gone
        self.states().retain(|id, state| {
            let open = ids.contains(id);
            if !open {
                Self::remove_files(state);
            }
            open
        });
        for id in ids {
            let Ok(handle) = sessions.get(id) else {
                continue;
            };
            let mut state = self.states().remove(&id).unwrap_or_default();
            let job = {
                let mut s = lock_doc(&handle);
                self.plan(&mut s, &mut state)
            };
            let wrote = match job {
                Job::Nothing => None,
                Job::Clean => {
                    Self::remove_files(&mut state);
                    None
                }
                Job::Append(records) => Some(match state.writer.as_mut() {
                    Some(w) => w.append(&records),
                    None => Ok(()),
                }),
                Job::Start {
                    header,
                    snapshot,
                    records,
                } => Some(self.start(id, &mut state, &header, snapshot.as_ref(), &records)),
            };
            match wrote {
                Some(Err(_)) => {
                    // disk full, no rights: the work goes on, the status line says it once
                    Self::remove_files(&mut state);
                    state.chain = false;
                    state.retry_at = Some(Instant::now() + self.retry_after);
                    if !state.failed {
                        state.failed = true;
                        said.push(RecoveryStatus::Failed { id });
                    }
                }
                Some(Ok(())) if state.failed => {
                    state.failed = false;
                    state.retry_at = None;
                    said.push(RecoveryStatus::Resumed { id });
                }
                _ => {}
            }
            self.states().insert(id, state);
        }
        said
    }

    /// Decides what to write for one document (called with the document locked).
    fn plan(&self, s: &mut Session, state: &mut DocState) -> Job {
        let doc = &mut s.doc;
        if !doc.journaling() {
            // first seen (or replaced by a reload): from now on every change is kept
            doc.journal(true);
            state.chain = !doc.dirty();
            state.chain_empty = state.chain && doc.rope().len_bytes() == 0;
        }
        let pending = doc.take_journal();
        if !doc.dirty() {
            // nothing unsaved – also after a save or an undo back to the saved state
            state.chain = true;
            state.chain_empty = doc.path.is_none() && doc.rope().len_bytes() == 0;
            return if state.writer.is_some() {
                Job::Clean
            } else {
                Job::Nothing
            };
        }
        if state.retry_at.is_some_and(|t| Instant::now() < t) {
            // after a failed write: the records are dropped, the next try is a snapshot
            state.chain = false;
            return Job::Nothing;
        }
        let small = doc.rope().len_bytes() <= SMALL_TEXT;
        if let Some(w) = &state.writer {
            if pending.is_empty() {
                return Job::Nothing;
            }
            if !small && !pending.overflow && w.len() + pending.bytes as u64 <= JOURNAL_CAP {
                return Job::Append(pending.records);
            }
        }
        // a new generation
        let on_disk = journal::file_id(doc);
        let from_clean = state.chain && !pending.overflow && state.writer.is_none();
        state.chain = false;
        if from_clean && !small && on_disk.is_some() {
            // a large file: the records since it was loaded, the file itself stays the base
            return Job::Start {
                header: Header::of(doc, Base::File, on_disk),
                snapshot: None,
                records: pending.records,
            };
        }
        if from_clean && doc.path.is_none() && state.chain_empty && !small {
            return Job::Start {
                header: Header::of(doc, Base::Empty, None),
                snapshot: None,
                records: pending.records,
            };
        }
        // the whole text: small documents every time, others when the records do not reach
        // back to what is on disk or grew too large (a clone of a rope shares its text)
        Job::Start {
            header: Header::of(doc, Base::Snapshot, on_disk),
            snapshot: Some(doc.rope().clone()),
            records: Vec::new(),
        }
    }

    fn start(
        &self,
        id: u64,
        state: &mut DocState,
        header: &Header,
        snapshot: Option<&journal::Rope>,
        records: &[Record],
    ) -> io::Result<()> {
        let generation = state.generation + 1;
        let path = self.file_of(id, generation);
        let mut writer = Writer::create(&path, header, snapshot)?;
        writer.append(records)?;
        // the new generation is complete: the one before can go
        Self::remove_files(state);
        state.generation = generation;
        state.writer = Some(writer);
        Ok(())
    }

    // ------------------------------------------------------------ what a dead instance left

    /// Is the instance `token` still running? (Its lock file is locked while it lives.)
    fn alive(&self, token: &str) -> bool {
        if token == self.token {
            return true;
        }
        match File::options()
            .read(true)
            .write(true)
            .open(self.dir.join(format!("{token}.lock")))
        {
            Ok(f) => match f.try_lock() {
                Ok(()) => {
                    let _ = f.unlock();
                    false
                }
                Err(_) => true,
            },
            // no lock file: nobody holds it
            Err(_) => false,
        }
    }

    /// The journals of instances that are gone, newest generation of each document; older
    /// generations and the lock files of instances without journals are cleaned up.
    fn orphan_files(&self) -> Vec<PathBuf> {
        let mut newest: HashMap<(String, String), (u32, PathBuf)> = HashMap::new();
        let mut alive: HashMap<String, bool> = HashMap::new();
        let mut locks = Vec::new();
        for entry in fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if let Some(token) = name.strip_suffix(".lock") {
                locks.push(token.to_owned());
                continue;
            }
            let Some(stem) = name.strip_suffix(&format!(".{EXTENSION}")) else {
                // a temp file of an instance that died while writing
                if name.ends_with(".tmp") {
                    let token = name.split('~').next().unwrap_or("").to_owned();
                    if !*alive
                        .entry(token.clone())
                        .or_insert_with(|| self.alive(&token))
                    {
                        let _ = fs::remove_file(&path);
                    }
                }
                continue;
            };
            let mut parts = stem.split('~');
            let (Some(token), Some(doc), Some(generation)) =
                (parts.next(), parts.next(), parts.next())
            else {
                continue;
            };
            if *alive
                .entry(token.to_owned())
                .or_insert_with(|| self.alive(token))
            {
                continue;
            }
            let generation = generation.parse::<u32>().unwrap_or(0);
            match newest.entry((token.to_owned(), doc.to_owned())) {
                std::collections::hash_map::Entry::Occupied(mut e) => {
                    if generation > e.get().0 {
                        let (_, old) = e.insert((generation, path));
                        let _ = fs::remove_file(old);
                    } else {
                        let _ = fs::remove_file(path);
                    }
                }
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert((generation, path));
                }
            }
        }
        // lock files of dead instances that left no journal
        for token in locks {
            let has_journal = newest.keys().any(|(t, _)| *t == token);
            if !has_journal && !self.alive(&token) {
                let _ = fs::remove_file(self.dir.join(format!("{token}.lock")));
            }
        }
        let mut files: Vec<PathBuf> = newest.into_values().map(|(_, p)| p).collect();
        files.sort();
        files
    }

    /// What can be offered at the start.
    pub fn list(&self) -> Vec<RecoveryItem> {
        self.orphan_files()
            .into_iter()
            .map(|file| {
                let key = file
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                let saved_ms = fs::metadata(&file)
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_millis() as u64);
                match journal::summary(&file) {
                    Ok(s) => {
                        let name = s
                            .header
                            .path
                            .as_deref()
                            .and_then(|p| Path::new(p).file_name())
                            .map(|n| n.to_string_lossy().into_owned())
                            .unwrap_or_default();
                        let state = match (s.base_intact, s.snapshot) {
                            (true, _) => "ready",
                            (false, true) => "detached",
                            (false, false) => "baseChanged",
                        };
                        RecoveryItem {
                            key,
                            path: s.header.path,
                            name,
                            saved_ms,
                            state,
                        }
                    }
                    Err(_) => RecoveryItem {
                        key,
                        path: None,
                        name: String::new(),
                        saved_ms,
                        state: "damaged",
                    },
                }
            })
            .collect()
    }

    /// The journal file of `key`, if it is one of the orphans (a key is a plain file name).
    fn orphan(&self, key: &str) -> Result<PathBuf, FsError> {
        let plain = !key.is_empty()
            && !key.contains(['/', '\\'])
            && key.ends_with(&format!(".{EXTENSION}"))
            && !key.starts_with(&format!("{}~", self.token));
        let path = self.dir.join(key);
        if !plain || !path.is_file() {
            return Err(FsError::new(FsErrorCode::NotFound, "no such journal", None));
        }
        Ok(path)
    }

    /// Throws a journal away.
    pub fn discard(&self, key: &str) -> Result<(), FsError> {
        let path = self.orphan(key)?;
        fs::remove_file(&path).map_err(|e| FsError::from_io(&e, &path))?;
        self.sweep(key);
        Ok(())
    }

    /// After the journal `key` is dealt with: if it was the last one of its (dead) instance,
    /// that instance's mark goes too – nothing of it stays in the folder.
    fn sweep(&self, key: &str) {
        let token = key.split('~').next().unwrap_or("");
        if token.is_empty() || token == self.token || self.alive(token) {
            return;
        }
        let prefix = format!("{token}~");
        let left = fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with(&prefix));
        if !left {
            let _ = fs::remove_file(self.dir.join(format!("{token}.lock")));
        }
    }

    /// Brings the document of a journal back as a new session: open, changed, nothing written
    /// to the user's file. The journal becomes this run's journal of that document.
    pub fn restore(
        &self,
        key: &str,
        sessions: &Registry<Session>,
    ) -> Result<RecoveredDoc, FsError> {
        let path = self.orphan(key)?;
        let recovered = journal::recover(&path)?;
        let id = sessions.reserve_id();
        let mut doc = recovered.doc;
        let mut state = DocState::default();
        if self.enabled() {
            // go on with the same journal under this instance's name; a damaged tail is cut
            doc.journal(true);
            let own = self.file_of(id, 1);
            let adopted =
                fs::rename(&path, &own).and_then(|()| Writer::resume(&own, recovered.valid_len));
            match adopted {
                Ok(writer) => {
                    state.generation = 1;
                    state.writer = Some(writer);
                }
                // not adopted: the next flush writes a snapshot
                Err(_) => {
                    let _ = fs::remove_file(&own);
                }
            }
        }
        let _ = fs::remove_file(&path);
        self.sweep(key);
        sessions.insert(id, Session::new(doc, id));
        self.states().insert(id, state);
        let info = lock_doc(&sessions.get(id)?).doc.info(id);
        Ok(RecoveredDoc {
            info,
            complete: recovered.complete,
            detached: recovered.detached,
        })
    }
}

/// A new file only the user can read.
fn create_private(path: &Path) -> io::Result<File> {
    let mut opts = File::options();
    opts.read(true).write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    opts.open(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::Document;
    use crate::document::load::load_file;
    use crate::editor::MemoryClipboard;
    use crate::editor::model::Command;

    /// A folder for the journals, one for the user's files, and the open sessions.
    struct World {
        dir: tempfile::TempDir,
        sessions: Registry<Session>,
    }

    impl World {
        fn new() -> Self {
            Self {
                dir: tempfile::tempdir().unwrap(),
                sessions: Registry::default(),
            }
        }
        fn journals(&self) -> PathBuf {
            self.dir.path().join(FOLDER)
        }
        fn start(&self) -> Recovery {
            Recovery::open(&self.journals()).unwrap()
        }
        fn file(&self, name: &str, text: &str) -> PathBuf {
            let p = self.dir.path().join(name);
            fs::write(&p, text).unwrap();
            p
        }
        /// Opens `path` (or a new document) the way the commands do.
        fn open(&self, r: &Recovery, path: Option<&Path>) -> u64 {
            let doc = match path {
                Some(p) => {
                    let l = load_file(p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
                    Document::from_loaded(l, p)
                }
                None => Document::new_empty(crate::document::model::LineEnding::Lf),
            };
            let id = self.sessions.reserve_id();
            let mut session = Session::new(doc, id);
            r.watch(id, &mut session);
            self.sessions.insert(id, session);
            id
        }
        fn run(&self, id: u64, cmd: Command) {
            lock_doc(&self.sessions.get(id).unwrap())
                .run(cmd, &mut MemoryClipboard::default())
                .unwrap();
        }
        fn type_text(&self, id: u64, text: &str) {
            self.run(id, Command::Insert { text: text.into() });
        }
        fn text(&self, id: u64) -> String {
            lock_doc(&self.sessions.get(id).unwrap())
                .doc
                .rope()
                .to_string()
        }
        /// The journal files in the folder.
        fn files(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(self.journals())
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .filter(|n| n.ends_with(".edj"))
                .collect();
            names.sort();
            names
        }
        /// The process dies: no clean-up, its lock is released, its documents are gone.
        fn crash(&self, r: Recovery) {
            drop(r);
            for id in self.sessions.ids() {
                self.sessions.remove(id);
            }
        }
    }

    #[test]
    fn a_crash_leaves_journals_the_next_start_offers() {
        let w = World::new();
        let p = w.file("notes.txt", "one\ntwo\n");
        let a = w.start();
        let named = w.open(&a, Some(&p));
        let unnamed = w.open(&a, None);
        w.type_text(named, "changed ");
        w.type_text(unnamed, "never saved 😀");
        assert!(a.flush(&w.sessions).is_empty());
        assert_eq!(w.files().len(), 2);
        // while the instance lives nothing is offered to another one
        let other = w.start();
        assert!(other.list().is_empty());
        drop(other);
        // typed after the last flush: lost with the process
        w.type_text(named, "lost ");
        w.crash(a);

        let b = w.start();
        let mut items = b.list();
        items.sort_by(|x, y| x.name.cmp(&y.name));
        assert_eq!(items.len(), 2);
        assert_eq!((items[0].name.as_str(), items[0].state), ("", "ready"));
        assert_eq!(
            (items[1].name.as_str(), items[1].state),
            ("notes.txt", "ready")
        );
        assert_eq!(items[1].path.as_deref(), Some(p.to_string_lossy().as_ref()));
        assert!(items[1].saved_ms > 0);

        let back = b.restore(&items[1].key, &w.sessions).unwrap();
        assert!(back.complete && !back.detached);
        assert!(back.info.dirty && !back.info.can_undo);
        assert_eq!(back.info.name, "notes.txt");
        assert_eq!(w.text(back.info.id), "changed one\ntwo\n");
        // nothing was written to the user's file
        assert_eq!(fs::read_to_string(&p).unwrap(), "one\ntwo\n");
        let new = b.restore(&items[0].key, &w.sessions).unwrap();
        assert_eq!(new.info.path, None);
        assert_eq!(w.text(new.info.id), "never saved 😀");
        assert!(new.info.dirty);

        // the journals are this run's now: nothing is offered twice, the dead instance is gone
        let locks = || {
            fs::read_dir(w.journals())
                .unwrap()
                .filter(|e| {
                    e.as_ref()
                        .unwrap()
                        .file_name()
                        .to_string_lossy()
                        .ends_with(".lock")
                })
                .count()
        };
        assert_eq!(
            locks(),
            1,
            "the mark of the dead instance went with its last journal"
        );
        assert!(b.list().is_empty());
        assert!(b.restore(&items[0].key, &w.sessions).is_err());
        assert_eq!(w.files().len(), 2);
        assert_eq!(locks(), 1);
        // … and a second crash right away loses nothing
        w.type_text(back.info.id, "more ");
        b.flush(&w.sessions);
        w.crash(b);
        let c = w.start();
        let items = c.list();
        let named = items.iter().find(|i| i.name == "notes.txt").unwrap();
        let again = c.restore(&named.key, &w.sessions).unwrap();
        assert_eq!(w.text(again.info.id), "more changed one\ntwo\n");
    }

    #[test]
    fn nothing_stays_after_saving_closing_or_a_clean_end() {
        let w = World::new();
        let p = w.file("a.txt", "text\n");
        let q = w.file("b.txt", "other\n");
        let r = w.start();
        let (a, b, c) = (w.open(&r, Some(&p)), w.open(&r, Some(&q)), w.open(&r, None));
        for id in [a, b, c] {
            w.type_text(id, "x");
        }
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 3);
        // saved: gone at once
        {
            let handle = w.sessions.get(a).unwrap();
            let mut s = lock_doc(&handle);
            s.doc.save(&Default::default()).unwrap();
            r.saved(a, &mut s);
        }
        assert_eq!(w.files().len(), 2);
        // closed ("don't save"): gone at once
        w.sessions.remove(b);
        r.forget(b);
        assert_eq!(w.files().len(), 1);
        // undone back to the saved state: gone with the next flush
        w.run(c, Command::Undo);
        r.flush(&w.sessions);
        assert!(w.files().is_empty());
        // changed again after the save: a new journal
        w.type_text(a, "y");
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 1);
        // a document closed without telling: cleaned up by the next flush
        w.sessions.remove(a);
        r.flush(&w.sessions);
        assert!(w.files().is_empty());
        // the clean end: not even the mark of this instance stays
        w.type_text(c, "z");
        r.flush(&w.sessions);
        r.clear();
        assert_eq!(fs::read_dir(w.journals()).unwrap().count(), 0);
        assert!(r.flush(&w.sessions).is_empty());
        assert!(w.files().is_empty());
    }

    #[test]
    fn a_large_file_is_journalled_not_copied() {
        let w = World::new();
        let line = "a line of a larger file, long enough to add up quickly\n";
        let big = line.repeat(40_000); // 2.2 MB
        let p = w.file("big.log", &big);
        let r = w.start();
        let id = w.open(&r, Some(&p));
        w.run(
            id,
            Command::GoTo {
                line: 20_000,
                ch: 0,
                select: false,
            },
        );
        w.type_text(id, "edited ");
        r.flush(&w.sessions);
        let journal = w.journals().join(&w.files()[0]);
        let first = fs::metadata(&journal).unwrap().len();
        assert!(
            first < 2_000,
            "the journal holds the change, not the text: {first} bytes"
        );
        // more typing is appended to the same file
        w.type_text(id, "again ");
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 1);
        assert!(fs::metadata(&journal).unwrap().len() > first);
        let expected = w.text(id);
        w.crash(r);
        let b = w.start();
        let items = b.list();
        assert_eq!(items[0].state, "ready");
        let back = b.restore(&items[0].key, &w.sessions).unwrap();
        assert!(w.text(back.info.id) == expected);
        assert_eq!(fs::read_to_string(&p).unwrap(), big);

        // the file changes on disk, then the next crash: the journal cannot be applied
        w.type_text(back.info.id, "more ");
        b.flush(&w.sessions);
        w.crash(b);
        fs::write(&p, big.replace("larger", "LARGER")).unwrap();
        let c = w.start();
        let items = c.list();
        assert_eq!(items[0].state, "baseChanged");
        let e = c.restore(&items[0].key, &w.sessions).unwrap_err();
        assert_eq!(e.code, FsErrorCode::RecoveryBaseChanged);
        // "later": it stays; "discard": it goes
        assert_eq!(c.list().len(), 1);
        c.discard(&items[0].key).unwrap();
        assert!(c.list().is_empty() && w.files().is_empty());
    }

    #[test]
    fn a_small_file_that_changed_on_disk_comes_back_unnamed() {
        let w = World::new();
        let p = w.file("small.txt", "base\n");
        let r = w.start();
        let id = w.open(&r, Some(&p));
        w.type_text(id, "mine ");
        r.flush(&w.sessions);
        w.crash(r);
        std::thread::sleep(Duration::from_millis(20));
        fs::write(&p, "theirs\n").unwrap();
        let b = w.start();
        let items = b.list();
        assert_eq!(
            (items[0].state, items[0].name.as_str()),
            ("detached", "small.txt")
        );
        let back = b.restore(&items[0].key, &w.sessions).unwrap();
        assert!(back.detached && back.info.path.is_none() && back.info.dirty);
        assert_eq!(w.text(back.info.id), "mine base\n");
        assert_eq!(fs::read_to_string(&p).unwrap(), "theirs\n");
    }

    #[test]
    fn a_change_too_large_to_journal_becomes_a_snapshot() {
        let w = World::new();
        let big = "0123456789abcdef\n".repeat(100_000); // 1.7 MB
        let p = w.file("big.txt", &big);
        let r = w.start();
        let id = w.open(&r, Some(&p));
        w.type_text(id, "small change ");
        r.flush(&w.sessions);
        let before = w.files();
        // one insert larger than what is journalled
        w.type_text(id, &"y".repeat(journal::PENDING_CAP + 10));
        r.flush(&w.sessions);
        let after = w.files();
        assert_eq!(after.len(), 1);
        assert_ne!(after, before, "a new generation");
        let size = fs::metadata(w.journals().join(&after[0])).unwrap().len();
        assert!(
            size > journal::PENDING_CAP as u64,
            "it holds the whole text"
        );
        // records go on top of the snapshot
        w.type_text(id, "after ");
        r.flush(&w.sessions);
        let expected = w.text(id);
        w.crash(r);
        let b = w.start();
        let items = b.list();
        let back = b.restore(&items[0].key, &w.sessions).unwrap();
        assert!(w.text(back.info.id) == expected);
    }

    #[test]
    fn switched_off_nothing_is_written() {
        let w = World::new();
        let p = w.file("a.txt", "text\n");
        let r = w.start();
        let id = w.open(&r, Some(&p));
        w.type_text(id, "x");
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 1);
        r.set_enabled(false, &w.sessions);
        assert!(w.files().is_empty());
        assert!(!lock_doc(&w.sessions.get(id).unwrap()).doc.journaling());
        w.type_text(id, "y");
        let late = w.open(&r, None);
        w.type_text(late, "z");
        r.flush(&w.sessions);
        assert!(w.files().is_empty());
        // on again: what is unsaved now is kept from here on
        r.set_enabled(true, &w.sessions);
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 2);
        // what an earlier crash left is offered also while it is off
        w.crash(r);
        let b = w.start();
        b.set_enabled(false, &w.sessions);
        assert_eq!(b.list().len(), 2);
        let key = b.list()[0].key.clone();
        let back = b.restore(&key, &w.sessions).unwrap();
        assert!(back.info.dirty);
        b.flush(&w.sessions);
        assert_eq!(b.list().len(), 1);
        assert_eq!(
            w.files().len(),
            1,
            "the restored one is not journalled again"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_cannot_be_written_is_said_once_and_work_goes_on() {
        use std::os::unix::fs::PermissionsExt;
        let w = World::new();
        let mut r = w.start();
        r.retry_after = Duration::from_millis(0);
        let id = w.open(&r, None);
        w.type_text(id, "x");
        let lock_down = |mode: u32| {
            fs::set_permissions(w.journals(), fs::Permissions::from_mode(mode)).unwrap();
        };
        lock_down(0o500);
        assert_eq!(r.flush(&w.sessions), vec![RecoveryStatus::Failed { id }]);
        w.type_text(id, "y");
        assert!(r.flush(&w.sessions).is_empty(), "said once");
        assert_eq!(w.text(id), "xy");
        lock_down(0o700);
        w.type_text(id, "z");
        assert_eq!(r.flush(&w.sessions), vec![RecoveryStatus::Resumed { id }]);
        assert_eq!(w.files().len(), 1);
        w.crash(r);
        let b = w.start();
        let key = b.list()[0].key.clone();
        let back = b.restore(&key, &w.sessions).unwrap();
        assert_eq!(w.text(back.info.id), "xyz");
    }

    #[cfg(unix)]
    #[test]
    fn only_the_user_can_read_the_folder_and_names_tell_nothing() {
        use std::os::unix::fs::PermissionsExt;
        let w = World::new();
        let p = w.file("secret-plans.txt", "text\n");
        let r = w.start();
        let ids: Vec<u64> = (0..30).map(|_| w.open(&r, None)).collect();
        let named = w.open(&r, Some(&p));
        for id in ids.iter().chain([&named]) {
            w.type_text(*id, "x");
        }
        r.flush(&w.sessions);
        assert_eq!(w.files().len(), 31);
        let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&w.journals()), 0o700);
        for entry in fs::read_dir(w.journals()).unwrap() {
            let entry = entry.unwrap();
            assert_eq!(mode(&entry.path()), 0o600, "{:?}", entry.file_name());
            assert!(!entry.file_name().to_string_lossy().contains("secret"));
        }
        // keys are plain names of orphans: nothing else can be reached through them
        for key in ["", "../x.edj", "a/b.edj", "x.txt", &w.files()[0]] {
            assert!(r.discard(key).is_err(), "{key}");
        }
        assert_eq!(w.files().len(), 31);
    }
}
