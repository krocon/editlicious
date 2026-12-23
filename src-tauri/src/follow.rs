//! The clock of "follow the end of the file" (design 038 B1): once a second every session that
//! follows gets a look at its file; what was appended is in the document at once, and the UI
//! hears what it has to draw or to do.
//!
//! The clock runs here and not as a timer of the WebView: the system slows the timers of a
//! window that is covered by others down to one tick in many seconds (measured: six looks in
//! two minutes), and a log is followed exactly then – beside or behind the window one works in.
//! The cost while nothing follows: one pass over the open sessions per second, a `try_lock` and
//! a flag each; per followed file one `stat`.

use crate::document::model::DocInfo;
use crate::document::registry::Registry;
use crate::document::tail::Tail;
use crate::editor::Session;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

/// How often a followed file is looked at.
pub const INTERVAL: Duration = Duration::from_secs(1);

/// The event that carries a [`Refresh`] to the UI.
pub const EVENT: &str = "file-refreshed";

/// What a look at the file of a document found (design 038 A).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Refresh {
    /// `unchanged`; `appended`: the file grew and its new end is in the document now;
    /// `rewritten`: changed in another way – reload it (or ask, when the document is changed);
    /// `missing`: the file is gone.
    pub kind: &'static str,
    pub info: DocInfo,
}

impl Refresh {
    pub fn kind_of(tail: &Tail) -> &'static str {
        match tail {
            Tail::Unchanged => "unchanged",
            Tail::Appended { .. } => "appended",
            Tail::Rewritten => "rewritten",
            Tail::Missing => "missing",
        }
    }
}

/// Remembers what was said about each followed document, so that a file that is gone or was
/// rewritten is reported once and not every second.
#[derive(Debug, Default)]
pub struct Follower {
    said: Mutex<HashMap<u64, &'static str>>,
}

impl Follower {
    /// One look at every session that follows. Answers with what the UI has to hear: every
    /// append, and a file that was rewritten or is gone when that is news. A session that is
    /// busy (a long command holds it) is looked at with the next pass.
    pub fn pass(&self, sessions: &Registry<Session>) -> Vec<Refresh> {
        let mut said = self.said.lock().unwrap_or_else(|e| e.into_inner());
        let ids = sessions.ids();
        said.retain(|id, _| ids.contains(id));
        let mut news = Vec::new();
        for id in ids {
            let Ok(handle) = sessions.get(id) else {
                continue;
            };
            let Ok(mut s) = handle.try_lock() else {
                continue;
            };
            if !s.following() {
                said.remove(&id);
                continue;
            }
            // a file that cannot be read right now (locked by its writer) is tried again
            let Ok(tail) = s.refresh_from_disk(&AtomicBool::new(false)) else {
                continue;
            };
            let kind = Refresh::kind_of(&tail);
            let news_now = match kind {
                "appended" => true,
                "unchanged" => false,
                _ => said.get(&id) != Some(&kind),
            };
            said.insert(id, kind);
            if news_now {
                news.push(Refresh {
                    kind,
                    info: s.doc.info(id),
                });
            }
        }
        news
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::Document;
    use crate::document::load::load_file;
    use crate::document::registry::lock_doc;
    use crate::editor::MemoryClipboard;
    use crate::editor::model::Command;
    use std::fs::{self, OpenOptions};
    use std::io::Write;
    use std::path::Path;

    fn open(sessions: &Registry<Session>, p: &Path, follow: bool) -> u64 {
        let l = load_file(p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
        let id = sessions.reserve_id();
        let mut s = Session::new(Document::from_loaded(l, p), id);
        if follow {
            s.run(
                Command::SetFollow { follow: true },
                &mut MemoryClipboard::default(),
            )
            .unwrap();
        }
        sessions.insert(id, s);
        id
    }

    fn append(p: &Path, text: &str) {
        // a file system with coarse time stamps must still show a newer one
        std::thread::sleep(Duration::from_millis(15));
        OpenOptions::new()
            .append(true)
            .open(p)
            .unwrap()
            .write_all(text.as_bytes())
            .unwrap();
    }

    fn text(sessions: &Registry<Session>, id: u64) -> String {
        lock_doc(&sessions.get(id).unwrap()).doc.rope().to_string()
    }

    #[test]
    fn looks_only_at_sessions_that_follow_and_reports_every_append() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.log"), dir.path().join("b.log"));
        fs::write(&a, "one\n").unwrap();
        fs::write(&b, "one\n").unwrap();
        let sessions = Registry::default();
        let followed = open(&sessions, &a, true);
        let other = open(&sessions, &b, false);
        let f = Follower::default();
        assert_eq!(f.pass(&sessions), vec![]);
        append(&a, "two\n");
        append(&b, "two\n");
        let news = f.pass(&sessions);
        assert_eq!(news.len(), 1);
        assert_eq!((news[0].kind, news[0].info.id), ("appended", followed));
        assert_eq!(news[0].info.line_count, 3);
        assert!(!news[0].info.dirty);
        assert_eq!(text(&sessions, followed), "one\ntwo\n");
        // the other file is nobody's business until its window gets the focus
        assert_eq!(text(&sessions, other), "one\n");
        assert_eq!(f.pass(&sessions), vec![]);
        append(&a, "three\n");
        assert_eq!(f.pass(&sessions)[0].kind, "appended");
        // following switched off: no more looks
        lock_doc(&sessions.get(followed).unwrap())
            .run(
                Command::SetFollow { follow: false },
                &mut MemoryClipboard::default(),
            )
            .unwrap();
        append(&a, "four\n");
        assert_eq!(f.pass(&sessions), vec![]);
        assert_eq!(text(&sessions, followed), "one\ntwo\nthree\n");
    }

    #[test]
    fn a_file_that_is_gone_or_rewritten_is_news_once() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("app.log");
        fs::write(&p, "one\ntwo\nthree\n").unwrap();
        let sessions = Registry::default();
        let id = open(&sessions, &p, true);
        let f = Follower::default();
        fs::remove_file(&p).unwrap();
        assert_eq!(f.pass(&sessions)[0].kind, "missing");
        assert_eq!(f.pass(&sessions), vec![]);
        // back, but another file (a rotation): the UI reads it whole – until then it is said once
        fs::write(&p, "new\n").unwrap();
        assert_eq!(f.pass(&sessions)[0].kind, "rewritten");
        assert_eq!(f.pass(&sessions), vec![]);
        assert_eq!(text(&sessions, id), "one\ntwo\nthree\n");
        // the UI reloaded it (the session keeps following): from there it goes on
        let l = load_file(&p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
        lock_doc(&sessions.get(id).unwrap()).replace_document(Document::from_loaded(l, &p));
        assert_eq!(f.pass(&sessions), vec![]);
        append(&p, "line\n");
        assert_eq!(f.pass(&sessions)[0].kind, "appended");
        assert_eq!(text(&sessions, id), "new\nline\n");
        // gone again: news again
        fs::remove_file(&p).unwrap();
        assert_eq!(f.pass(&sessions)[0].kind, "missing");
    }

    #[test]
    fn a_busy_session_waits_for_the_next_pass_and_closed_ones_are_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("app.log");
        fs::write(&p, "one\n").unwrap();
        let sessions = Registry::default();
        let id = open(&sessions, &p, true);
        let f = Follower::default();
        append(&p, "two\n");
        let handle = sessions.get(id).unwrap();
        {
            let _busy = lock_doc(&handle);
            assert_eq!(f.pass(&sessions), vec![]);
        }
        assert_eq!(f.pass(&sessions)[0].kind, "appended");
        fs::remove_file(&p).unwrap();
        assert_eq!(f.pass(&sessions)[0].kind, "missing");
        sessions.remove(id);
        assert_eq!(f.pass(&sessions), vec![]);
        assert!(f.said.lock().unwrap().is_empty());
    }
}
