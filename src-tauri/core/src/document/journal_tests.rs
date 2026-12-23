//! Tests of the recovery journal (design 036): what is written while the user works comes back
//! as the same text – also when the end of the journal is cut off, never when the file it
//! builds on changed.

use super::journal::{
    Base, Header, PENDING_CAP, Pending, Record, Writer, file_id, file_matches, recover,
    sample_hash, summary,
};
use super::load::load_file;
use super::model::LineEnding;
use super::*;
use crate::editor::model::Command;
use crate::editor::{MemoryClipboard, Session};
use crate::error::FsErrorCode;
use crate::random_tests::{Gen, each_seed, random_command};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn doc_of(p: &Path) -> Document {
    let l = load_file(p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    Document::from_loaded(l, p)
}

fn file(dir: &tempfile::TempDir, name: &str, text: &str) -> PathBuf {
    let p = dir.path().join(name);
    fs::write(&p, text).unwrap();
    p
}

/// Takes what the document journalled and appends it.
fn flush(doc: &mut Document, w: &mut Writer) {
    let pending = doc.take_journal();
    assert!(!pending.overflow);
    w.append(&pending.records).unwrap();
}

fn text(d: &Document) -> String {
    d.rope().to_string()
}

// ---------------------------------------------------------------- round trips

#[test]
fn typing_into_a_file_comes_back_after_a_crash() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "notes.txt", "one\ntwo\nthree\n");
    let mut doc = doc_of(&p);
    doc.journal(true);
    let j = dir.path().join("a.edj");
    let mut w = Writer::create(&j, &Header::of(&doc, Base::File, file_id(&doc)), None).unwrap();
    doc.apply_chars(vec![(4, 7, "TWO 😀".into())], vec![], None, EditKind::Other)
        .unwrap();
    doc.apply_chars(vec![(0, 0, "zero\n".into())], vec![], None, EditKind::Other)
        .unwrap();
    flush(&mut doc, &mut w);
    doc.undo();
    flush(&mut doc, &mut w);
    // typed after the last flush: lost with the process
    doc.apply_chars(vec![(0, 0, "lost".into())], vec![], None, EditKind::Other)
        .unwrap();
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), "one\nTWO 😀\nthree\n");
    assert!(r.complete && !r.detached);
    // open, changed, nothing to undo, the file untouched
    assert_eq!(r.doc.path.as_deref(), Some(p.as_path()));
    let info = r.doc.info(1);
    assert!(info.dirty && !info.can_undo && !info.can_redo);
    assert_eq!(fs::read_to_string(&p).unwrap(), "one\ntwo\nthree\n");
    assert!(!r.doc.disk_state().changed);
    let s = summary(&j).unwrap();
    assert!(s.base_intact && !s.snapshot);
}

#[test]
fn a_new_document_and_a_snapshot_come_back() {
    let dir = tempfile::tempdir().unwrap();
    // unnamed, seen empty: the records are the text
    let mut doc = Document::new_empty(LineEnding::Crlf);
    doc.journal(true);
    let j = dir.path().join("new.edj");
    let mut w = Writer::create(&j, &Header::of(&doc, Base::Empty, None), None).unwrap();
    doc.apply_chars(
        vec![(0, 0, "héllo\r\nwörld".into())],
        vec![],
        None,
        EditKind::Other,
    )
    .unwrap();
    flush(&mut doc, &mut w);
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), "héllo\r\nwörld");
    assert!(r.doc.path.is_none() && r.doc.dirty() && r.complete && !r.detached);
    assert_eq!(r.doc.line_ending, LineEnding::Crlf);

    // a snapshot of a named document, then more records on top
    let p = file(&dir, "big.txt", "base\n");
    let mut doc = doc_of(&p);
    doc.apply_chars(
        vec![(0, 0, "unseen ".into())],
        vec![],
        None,
        EditKind::Other,
    )
    .unwrap();
    doc.journal(true);
    let j = dir.path().join("snap.edj");
    let header = Header::of(&doc, Base::Snapshot, file_id(&doc));
    let mut w = Writer::create(&j, &header, Some(doc.rope())).unwrap();
    doc.apply_chars(vec![(7, 11, "BASE".into())], vec![], None, EditKind::Other)
        .unwrap();
    flush(&mut doc, &mut w);
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), "unseen BASE\n");
    assert_eq!(r.doc.path.as_deref(), Some(p.as_path()));
    assert!(r.doc.dirty() && !r.detached);
    assert!(summary(&j).unwrap().snapshot);
}

#[test]
fn a_large_snapshot_is_written_in_pieces_and_checked() {
    let dir = tempfile::tempdir().unwrap();
    let big = "line of a larger text with ünïcödé 😀\n".repeat(120_000); // ~5 MB
    let mut doc = Document::from_text(&big);
    doc.journal(true);
    let j = dir.path().join("large.edj");
    Writer::create(
        &j,
        &Header::of(&doc, Base::Snapshot, None),
        Some(doc.rope()),
    )
    .unwrap();
    let r = recover(&j).unwrap();
    assert!(r.doc.rope() == big.as_str());
    // a snapshot that lost a piece is no snapshot
    let mut bytes = fs::read(&j).unwrap();
    let cut = bytes.len() / 2;
    bytes[cut] ^= 0xFF;
    fs::write(&j, &bytes).unwrap();
    assert_eq!(recover(&j).unwrap_err().code, FsErrorCode::RecoveryDamaged);
}

#[test]
fn line_ending_conversions_are_journalled() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "mixed.txt", "a\r\nb\nc\rd\n");
    let mut s = Session::new(doc_of(&p), 1);
    let mut clip = MemoryClipboard::default();
    s.doc.journal(true);
    let j = dir.path().join("le.edj");
    let header = Header::of(&s.doc, Base::File, file_id(&s.doc));
    let mut w = Writer::create(&j, &header, None).unwrap();
    let to_crlf = Command::SetLineEnding {
        line_ending: LineEnding::Crlf,
    };
    s.run(to_crlf, &mut clip).unwrap();
    flush(&mut s.doc, &mut w);
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), "a\r\nb\r\nc\r\nd\r\n");
    assert_eq!(r.doc.line_ending, LineEnding::Crlf);
    assert!(!r.doc.mixed_line_endings);
    // undone: the kinds of the breaks as they were
    s.run(Command::Undo, &mut clip).unwrap();
    s.run(Command::Type { text: "x".into() }, &mut clip)
        .unwrap();
    flush(&mut s.doc, &mut w);
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), text(&s.doc));
    assert!(text(&r.doc).contains("b\nc\rd"));
    assert!(r.doc.mixed_line_endings);
}

#[test]
fn a_group_and_its_undo_are_journalled() {
    // a playback is one undo step made of many (design 015 E8)
    let dir = tempfile::tempdir().unwrap();
    let mut doc = Document::new_empty(LineEnding::Lf);
    doc.journal(true);
    let j = dir.path().join("g.edj");
    let mut w = Writer::create(&j, &Header::of(&doc, Base::Empty, None), None).unwrap();
    doc.apply_chars(vec![(0, 0, "kept ".into())], vec![], None, EditKind::Other)
        .unwrap();
    doc.begin_group();
    for word in ["one ", "two ", "three "] {
        let at = doc.rope().len_chars();
        doc.apply_chars(vec![(at, at, word.into())], vec![], None, EditKind::Type)
            .unwrap();
    }
    doc.end_group();
    flush(&mut doc, &mut w);
    assert_eq!(text(&recover(&j).unwrap().doc), "kept one two three ");
    doc.undo();
    flush(&mut doc, &mut w);
    assert_eq!(text(&recover(&j).unwrap().doc), "kept ");
    doc.redo();
    flush(&mut doc, &mut w);
    assert_eq!(text(&recover(&j).unwrap().doc), "kept one two three ");
}

/// The random commands of design 035 with a flush now and then: the journal gives the text
/// of the last flush – for a file, for a new document, and after a snapshot in between.
fn journal_case(seed: u64, steps: usize, dir: &Path) {
    let mut g = Gen::new(seed);
    let start = g.document(0.03);
    let named = g.chance(0.6);
    let user_file = dir.join(format!("f{seed}.txt"));
    let j = dir.join(format!("j{seed}.edj"));
    let doc = if named {
        fs::write(&user_file, &start).unwrap();
        doc_of(&user_file)
    } else {
        Document::new_empty(LineEnding::Lf)
    };
    let mut s = Session::new(doc, 1);
    let mut clip = MemoryClipboard::default();
    s.run(
        Command::Resize {
            lines: 20.0,
            cols: 60.0,
        },
        &mut clip,
    )
    .unwrap();
    s.doc.journal(true);
    let base = if named { Base::File } else { Base::Empty };
    let header = Header::of(&s.doc, base, file_id(&s.doc));
    let mut w = Writer::create(&j, &header, None).unwrap();
    let mut flushed = s.doc.rope().to_string();
    for step in 0..steps {
        let cmd = random_command(&mut g, &s);
        let _ = s.run(cmd, &mut clip);
        if g.chance(0.25) {
            let pending = s.doc.take_journal();
            if g.chance(0.1) || pending.overflow {
                // a new generation: the whole text, then records again
                let header = Header::of(&s.doc, Base::Snapshot, file_id(&s.doc));
                w = Writer::create(&j, &header, Some(s.doc.rope())).unwrap();
            } else {
                w.append(&pending.records).unwrap();
            }
            flushed = s.doc.rope().to_string();
            let r = recover(&j).unwrap_or_else(|e| panic!("seed {seed} step {step}: {e:?}"));
            assert!(
                r.doc.rope() == flushed.as_str(),
                "seed {seed} step {step}: the journal gives another text"
            );
            assert!(r.complete, "seed {seed} step {step}");
            assert_eq!(
                r.doc.line_ending, s.doc.line_ending,
                "seed {seed} step {step}"
            );
        }
    }
    // the crash: what was not flushed is gone, the rest is there
    let r = recover(&j).unwrap();
    assert!(r.doc.rope() == flushed.as_str(), "seed {seed}: at the end");
    if named {
        assert_eq!(
            fs::read_to_string(&user_file).unwrap(),
            start,
            "seed {seed}"
        );
    }
}

#[test]
fn random_journals_give_the_text_back() {
    let dir = tempfile::tempdir().unwrap();
    each_seed("random_journals_give_the_text_back", "cases", 40, |seed| {
        journal_case(seed, 40, dir.path())
    });
}

/// `cargo test -p ed-core --release -- --ignored random_journals_many`
#[test]
#[ignore]
fn random_journals_many() {
    let dir = tempfile::tempdir().unwrap();
    each_seed("random_journals_many", "cases", 500, |seed| {
        journal_case(seed + 30_000, 120, dir.path())
    });
}

// ---------------------------------------------------------------- damage

/// A journal of three flushes; returns its path, the texts after each flush and where each
/// flush ends in the file.
fn three_flushes(dir: &tempfile::TempDir) -> (PathBuf, Vec<String>, Vec<u64>) {
    let p = file(dir, "base.txt", "0123456789\n");
    let mut doc = doc_of(&p);
    doc.journal(true);
    let j = dir.path().join("three.edj");
    let mut w = Writer::create(&j, &Header::of(&doc, Base::File, file_id(&doc)), None).unwrap();
    let mut texts = vec![text(&doc)];
    let mut ends = vec![w.len()];
    for word in ["first ", "second 😀 ", "third "] {
        doc.apply_chars(vec![(0, 0, word.into())], vec![], None, EditKind::Other)
            .unwrap();
        flush(&mut doc, &mut w);
        texts.push(text(&doc));
        ends.push(w.len());
    }
    (j, texts, ends)
}

#[test]
fn a_journal_cut_off_anywhere_gives_what_was_whole() {
    let dir = tempfile::tempdir().unwrap();
    let (j, texts, ends) = three_flushes(&dir);
    let whole = fs::read(&j).unwrap();
    assert_eq!(*ends.last().unwrap(), whole.len() as u64);
    let cut = dir.path().join("cut.edj");
    for len in ends[0] as usize..=whole.len() {
        fs::write(&cut, &whole[..len]).unwrap();
        let r = recover(&cut).unwrap_or_else(|e| panic!("cut at {len}: {e:?}"));
        // the records that end before the cut count
        let n = ends.iter().filter(|&&e| e <= len as u64).count() - 1;
        assert_eq!(text(&r.doc), texts[n], "cut at {len}");
        assert_eq!(r.complete, ends.contains(&(len as u64)), "cut at {len}");
        assert_eq!(r.valid_len, ends[n], "cut at {len}");
    }
    // cut inside the header: no journal
    for len in [0, 5, ends[0] as usize - 1] {
        fs::write(&cut, &whole[..len]).unwrap();
        assert_eq!(
            recover(&cut).unwrap_err().code,
            FsErrorCode::RecoveryDamaged
        );
    }
}

#[test]
fn a_damaged_record_ends_the_journal_there() {
    let dir = tempfile::tempdir().unwrap();
    let (j, texts, ends) = three_flushes(&dir);
    let mut bytes = fs::read(&j).unwrap();
    // one byte in the second record
    let at = (ends[1] + 20) as usize;
    bytes[at] ^= 0x01;
    fs::write(&j, &bytes).unwrap();
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), texts[1]);
    assert!(!r.complete);
    assert_eq!(r.valid_len, ends[1]);
    // going on after the recovery cuts the damaged tail off
    let mut doc = r.doc;
    doc.journal(true);
    let mut w = Writer::resume(&j, r.valid_len).unwrap();
    doc.apply_chars(vec![(0, 0, "again ".into())], vec![], None, EditKind::Other)
        .unwrap();
    flush(&mut doc, &mut w);
    let r = recover(&j).unwrap();
    assert_eq!(text(&r.doc), format!("again {}", texts[1]));
    assert!(r.complete);
    // garbage and another version are no journals
    fs::write(&j, b"this is not a journal at all").unwrap();
    assert_eq!(recover(&j).unwrap_err().code, FsErrorCode::RecoveryDamaged);
    assert_eq!(summary(&j).unwrap_err().code, FsErrorCode::RecoveryDamaged);
}

#[test]
fn records_that_do_not_fit_the_text_are_refused() {
    let mut d = Document::from_text("abc\ndef");
    for bad in [
        Record::Changes(vec![(5, 4, String::new())]),
        Record::Changes(vec![(0, 99, String::new())]),
        Record::Changes(vec![(2, 4, "x".into()), (3, 5, "y".into())]),
        Record::BreakKinds(vec![0, 0], LineEnding::Lf, false),
        Record::BreakKinds(vec![7], LineEnding::Lf, false),
    ] {
        assert!(!d.replay(&bad), "{bad:?}");
        assert_eq!(text(&d), "abc\ndef");
    }
    assert!(d.replay(&Record::Changes(vec![
        (0, 1, "A".into()),
        (4, 4, "!".into())
    ])));
    assert_eq!(text(&d), "Abc\n!def");
    assert!(d.replay(&Record::BreakKinds(vec![1], LineEnding::Crlf, false)));
    assert_eq!(text(&d), "Abc\r\n!def");
    assert_eq!(d.line_ending, LineEnding::Crlf);
}

// ---------------------------------------------------------------- the file underneath

#[test]
fn a_changed_file_is_not_touched_by_its_journal() {
    let dir = tempfile::tempdir().unwrap();
    let (j, _, _) = three_flushes(&dir);
    let p = dir.path().join("base.txt");
    assert!(summary(&j).unwrap().base_intact);
    // another program wrote the file: same size, other content
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(&p, "9876543210\n").unwrap();
    assert!(!summary(&j).unwrap().base_intact);
    assert_eq!(
        recover(&j).unwrap_err().code,
        FsErrorCode::RecoveryBaseChanged
    );
    fs::remove_file(&p).unwrap();
    assert_eq!(
        recover(&j).unwrap_err().code,
        FsErrorCode::RecoveryBaseChanged
    );

    // with a snapshot the text comes back all the same – without the file's name
    let p = file(&dir, "snap.txt", "base\n");
    let mut doc = doc_of(&p);
    doc.apply_chars(vec![(0, 0, "mine ".into())], vec![], None, EditKind::Other)
        .unwrap();
    let j = dir.path().join("s.edj");
    let header = Header::of(&doc, Base::Snapshot, file_id(&doc));
    Writer::create(&j, &header, Some(doc.rope())).unwrap();
    fs::write(&p, "theirs, longer\n").unwrap();
    let s = summary(&j).unwrap();
    assert!(s.snapshot && !s.base_intact);
    let r = recover(&j).unwrap();
    assert!(r.detached && r.doc.path.is_none() && r.doc.dirty());
    assert_eq!(text(&r.doc), "mine base\n");
    assert_eq!(fs::read_to_string(&p).unwrap(), "theirs, longer\n");
}

#[test]
fn the_sample_hash_sees_changes_at_the_start_the_end_and_between() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("big.bin");
    let mut bytes = vec![b'x'; 3 << 20];
    fs::write(&p, &bytes).unwrap();
    let h = sample_hash(&p).unwrap();
    let len = bytes.len();
    for at in [
        0,
        100,
        len - 1,
        len - 60_000,
        len / 17 + 10,
        len / 17 * 16 + 4000,
    ] {
        bytes[at] = b'y';
        fs::write(&p, &bytes).unwrap();
        assert_ne!(sample_hash(&p).unwrap(), h, "a change at {at} is seen");
        bytes[at] = b'x';
    }
    fs::write(&p, &bytes).unwrap();
    assert_eq!(sample_hash(&p).unwrap(), h);
    // the identity is size, time and samples together
    let doc = doc_of(&p);
    let id = file_id(&doc).unwrap();
    assert!(file_matches(&p, &id));
    let mut other = id.clone();
    other.mtime_ns = other.mtime_ns.map(|t| t + 1);
    assert!(!file_matches(&p, &other));
    // a document whose file changed has no identity to build on
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(&p, b"short").unwrap();
    assert!(file_id(&doc).is_none());
}

// ---------------------------------------------------------------- limits and rights

#[test]
fn changes_too_large_to_journal_ask_for_a_snapshot() {
    let mut p = Pending::default();
    p.push(100, || Record::Changes(vec![(0, 0, "x".repeat(100))]));
    assert!(!p.overflow && p.records.len() == 1);
    p.push(PENDING_CAP, || unreachable!("too large: not even built"));
    assert!(p.overflow && p.records.is_empty());
    p.push(10, || unreachable!("after an overflow nothing is kept"));
    // through a document: one huge insert
    let mut d = Document::from_text("start");
    d.journal(true);
    d.apply_chars(
        vec![(0, 0, "y".repeat(PENDING_CAP + 1))],
        vec![],
        None,
        EditKind::Other,
    )
    .unwrap();
    let pending = d.take_journal();
    assert!(pending.overflow && pending.records.is_empty());
    // taken: the next records are kept again
    d.apply_chars(vec![(0, 1, String::new())], vec![], None, EditKind::Other)
        .unwrap();
    let pending = d.take_journal();
    assert!(!pending.overflow && pending.records.len() == 1);
    // not journalling: nothing is kept
    d.journal(false);
    d.apply_chars(vec![(0, 1, String::new())], vec![], None, EditKind::Other)
        .unwrap();
    assert!(d.take_journal().is_empty() && !d.journaling());
}

#[cfg(unix)]
#[test]
fn only_the_user_can_read_a_journal() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let doc = Document::from_text("secret");
    let j = dir.path().join("p.edj");
    let mut w = Writer::create(
        &j,
        &Header::of(&doc, Base::Snapshot, None),
        Some(doc.rope()),
    )
    .unwrap();
    w.append(&[Record::Changes(vec![(0, 0, "more ".into())])])
        .unwrap();
    assert_eq!(
        fs::metadata(&j).unwrap().permissions().mode() & 0o777,
        0o600
    );
    // no temp file is left behind
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    assert_eq!(super::journal::EXTENSION, "edj");
}
