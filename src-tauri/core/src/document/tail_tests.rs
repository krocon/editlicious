//! Tests of design 038 A: a file that grew is read from where the document ends – only when
//! that is certain enough, and never into a changed document.

use super::load::load_file;
use super::model::{EditKind, LineEnding, SaveRequest};
use super::tail::Tail;
use super::*;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn doc_of(p: &Path) -> Document {
    let l = load_file(p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    Document::from_loaded(l, p)
}

fn file(dir: &tempfile::TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let p = dir.path().join(name);
    fs::write(&p, bytes).unwrap();
    p
}

fn append(p: &Path, bytes: &[u8]) {
    // a file system with coarse time stamps must still show a newer one
    std::thread::sleep(std::time::Duration::from_millis(15));
    OpenOptions::new()
        .append(true)
        .open(p)
        .unwrap()
        .write_all(bytes)
        .unwrap();
}

fn refresh(d: &mut Document) -> Tail {
    d.refresh_from_disk(&AtomicBool::new(false)).unwrap()
}

fn text(d: &Document) -> String {
    d.rope().to_string()
}

fn utf16(s: &str) -> Vec<u8> {
    s.encode_utf16().flat_map(|u| u.to_le_bytes()).collect()
}

#[test]
fn what_was_appended_is_read_and_nothing_else() {
    let dir = tempfile::tempdir().unwrap();
    // 5 MB, so "only the end" shows in the number of bytes read
    let line = "2026-12-23 10:00:00 INFO a line of the log, ünïcödé included 😀\n";
    let old = line.repeat(70_000);
    let p = file(&dir, "app.log", old.as_bytes());
    let mut d = doc_of(&p);
    let revision = d.revision();
    assert_eq!(refresh(&mut d), Tail::Unchanged);
    let new = "three\nnew lines\nat the end\n";
    append(&p, new.as_bytes());
    assert!(d.disk_state().changed);
    match refresh(&mut d) {
        Tail::Appended { bytes, read } => {
            assert_eq!(bytes, new.len() as u64);
            assert!(
                read < 64 * 1024,
                "{read} bytes read for {} appended",
                new.len()
            );
        }
        other => panic!("{other:?}"),
    }
    assert!(d.rope() == format!("{old}{new}").as_str());
    assert_eq!(d.info(1).line_count, 70_004);
    // not an edit: clean, nothing to undo, the file is the one we know again
    let info = d.info(1);
    assert!(!info.dirty && !info.can_undo);
    assert!(d.revision() > revision);
    assert_eq!(info.file_size, (old.len() + new.len()) as u64);
    assert!(!d.disk_state().changed);
    assert_eq!(refresh(&mut d), Tail::Unchanged);
    // saved again: the same bytes
    d.save(&SaveRequest::default()).unwrap();
    assert!(fs::read(&p).unwrap() == format!("{old}{new}").as_bytes());
}

#[test]
fn anything_else_than_an_append_is_not_appended() {
    let dir = tempfile::tempdir().unwrap();
    let old = "one\ntwo\nthree\n".repeat(1000);
    let p = file(&dir, "a.log", old.as_bytes());
    let fresh = |content: &[u8]| {
        fs::write(&p, &old).unwrap();
        let d = doc_of(&p);
        std::thread::sleep(std::time::Duration::from_millis(15));
        fs::write(&p, content).unwrap();
        d
    };
    // shorter, the same size with another content, longer with another start, longer with
    // another end of the old part, rotated (a new log that is longer already)
    let mut longer_other_start = old.clone().into_bytes();
    longer_other_start[0] = b'O';
    longer_other_start.extend(b"more\n");
    let mut longer_other_end = old.clone().into_bytes();
    let n = longer_other_end.len();
    longer_other_end[n - 3] = b'E';
    longer_other_end.extend(b"more\n");
    let rotated = "a new log that happens to be longer\n".repeat(1000);
    for (what, content) in [
        ("shorter", &old.as_bytes()[..100]),
        ("same size", old.replace("two", "TWO").as_bytes()),
        ("other start", &longer_other_start),
        ("other end", &longer_other_end),
        ("rotated", rotated.as_bytes()),
    ] {
        let mut d = fresh(content);
        assert_eq!(refresh(&mut d), Tail::Rewritten, "{what}");
        assert!(
            d.rope() == old.as_str(),
            "{what}: the document is untouched"
        );
    }
    // gone
    let mut d = fresh(b"x");
    fs::remove_file(&p).unwrap();
    assert_eq!(refresh(&mut d), Tail::Missing);
}

#[test]
fn a_changed_document_is_never_appended_to() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "a.log", b"one\ntwo\n");
    let mut d = doc_of(&p);
    d.apply_chars(vec![(0, 3, "ONE".into())], vec![], None, EditKind::Other)
        .unwrap();
    append(&p, b"three\n");
    assert_eq!(refresh(&mut d), Tail::Rewritten);
    assert_eq!(text(&d), "ONE\ntwo\n");
    // undone: clean again, the append goes in – and the history before it still works
    d.undo();
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    assert_eq!(text(&d), "one\ntwo\nthree\n");
    d.redo();
    assert_eq!(text(&d), "ONE\ntwo\nthree\n");
    assert!(d.dirty());
    d.undo();
    assert!(!d.dirty());
}

#[test]
fn the_old_end_inside_a_character_means_reading_it_all() {
    let dir = tempfile::tempdir().unwrap();
    // the writer was in the middle of the last "€" (E2 82 AC) when the file was read
    let p = file(
        &dir,
        "cut.log",
        "5 €, 6 €, 7 €\nprice 5 \u{20ac}"
            .as_bytes()
            .split_last()
            .unwrap()
            .1,
    );
    let mut d = doc_of(&p);
    assert!(d.decode_errors);
    append(&p, b"\xAC\nnext\n");
    assert_eq!(refresh(&mut d), Tail::Rewritten);
    // UTF-16 with an odd length: the same
    let mut odd = utf16("ab\n");
    odd.push(b'c');
    let p = file(&dir, "odd.log", &odd);
    let mut d = doc_of(&p);
    append(&p, b"\x00d\x00");
    assert_eq!(refresh(&mut d), Tail::Rewritten);
}

#[test]
fn an_append_that_ends_inside_a_character_waits_for_the_rest() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "a.log", "start\n".as_bytes());
    let mut d = doc_of(&p);
    // "5 €" arrives in two writes, cut inside the "€"
    append(&p, b"5 \xE2\x82");
    assert!(matches!(refresh(&mut d), Tail::Appended { bytes: 2, .. }));
    assert_eq!(text(&d), "start\n5 ");
    assert!(!d.decode_errors);
    append(&p, b"\xAC done\n");
    assert!(matches!(refresh(&mut d), Tail::Appended { bytes: 9, .. }));
    assert_eq!(text(&d), "start\n5 € done\n");
    assert!(!d.disk_state().changed);
    // bytes that are no UTF-8 at all: not appended – a full reload decides what the file is
    append(&p, b"caf\xE9 au lait\n");
    assert_eq!(refresh(&mut d), Tail::Rewritten);
    assert_eq!(text(&d), "start\n5 € done\n");

    // UTF-16: an odd number of bytes and half a surrogate pair wait as well
    let p = file(&dir, "u16.log", &utf16("a\n"));
    let mut d = doc_of(&p);
    assert_eq!(d.encoding.name(), "UTF-16LE");
    let smile = utf16("b😀\n");
    append(&p, &smile[..5]);
    assert!(matches!(refresh(&mut d), Tail::Appended { bytes: 2, .. }));
    assert_eq!(text(&d), "a\nb");
    append(&p, &smile[5..]);
    assert!(matches!(refresh(&mut d), Tail::Appended { bytes: 6, .. }));
    assert_eq!(text(&d), "a\nb😀\n");
}

#[test]
fn a_line_break_split_between_the_old_end_and_the_new_part() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "crlf.log", b"one\r\ntwo\r");
    let mut d = doc_of(&p);
    // read in the middle of a CRLF: for now the CR is a line break of its own
    assert!(d.mixed_line_endings);
    assert_eq!(d.info(1).line_count, 3);
    append(&p, b"\nthree\r\n");
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    assert_eq!(text(&d), "one\r\ntwo\r\nthree\r\n");
    assert_eq!(d.info(1).line_count, 4);
    assert_eq!(d.line_ending, LineEnding::Crlf);
    assert!(!d.mixed_line_endings, "the CR was the first half of a CRLF");
    // other line ends in what is appended: mixed from now on
    append(&p, b"four\nfive\n");
    refresh(&mut d);
    assert!(d.mixed_line_endings);
    assert_eq!(d.line_ending, LineEnding::Crlf);
    // a file without a line break gets the line ending of what is appended
    let p = file(&dir, "single.log", b"no break yet");
    let mut d = doc_of(&p);
    append(&p, b"\r\nnow\r\n");
    refresh(&mut d);
    assert_eq!(d.line_ending, LineEnding::Crlf);
    assert!(!d.mixed_line_endings);
}

#[test]
fn appending_in_other_encodings() {
    let dir = tempfile::tempdir().unwrap();
    // a BOM stays where it is
    let p = file(&dir, "bom.log", b"\xEF\xBB\xBFone\n");
    let mut d = doc_of(&p);
    append(&p, "zwei ä\n".as_bytes());
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    assert_eq!(text(&d), "one\nzwei ä\n");
    assert!(d.bom);
    // single-byte
    let (old, _, _) =
        encoding_rs::WINDOWS_1252.encode("Grüße aus Königstein, schöne Äpfel für Öl.\n");
    let p = file(&dir, "w.log", &old);
    let mut d = doc_of(&p);
    assert_eq!(d.encoding.name(), "windows-1252");
    append(&p, &encoding_rs::WINDOWS_1252.encode("Süße Grüße\n").0);
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    assert!(text(&d).ends_with("Öl.\nSüße Grüße\n"));
    // multi-byte without a state between characters
    let japanese = "エラー: ファイルが見つかりません。パスを確認して、もう一度お試しください。\n";
    let p = file(
        &dir,
        "sjis.log",
        &encoding_rs::SHIFT_JIS.encode(&japanese.repeat(5)).0,
    );
    let mut d = doc_of(&p);
    assert_eq!(d.encoding.name(), "Shift_JIS");
    let more = encoding_rs::SHIFT_JIS.encode("もう一度\n").0;
    append(&p, &more);
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    assert!(text(&d).ends_with("ください。\nもう一度\n"));
    // … but half a character at the end is not guessed at
    append(&p, &more[..1]);
    assert_eq!(refresh(&mut d), Tail::Rewritten);
    // an encoding with a state (escape sequences) is always read whole
    let iso = encoding_rs::ISO_2022_JP.encode("日本語\n").0;
    let p = file(&dir, "iso.log", &iso);
    let l = super::load::load_file_as(
        &p,
        encoding_rs::ISO_2022_JP,
        &AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    let mut d = Document::from_loaded(l, &p);
    append(&p, &iso);
    assert_eq!(refresh(&mut d), Tail::Rewritten);
}

#[test]
fn those_who_follow_positions_and_the_highlighter_learn_of_it() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "a.log", b"one\ntwo\n");
    let mut d = doc_of(&p);
    d.take_changed_from();
    d.track_edits(true);
    append(&p, b"three\n");
    refresh(&mut d);
    // highlighting goes on from the old last line, positions before it stay
    assert_eq!(d.take_changed_from(), Some(2));
    match d.take_edits().as_slice() {
        [EditBatch::Changes(c)] => assert_eq!(c.as_slice(), &[(8, 8, 6)]),
        other => panic!("{other:?}"),
    }
    // the recovery journal has nothing to say: the text is what is on disk
    d.journal(true);
    append(&p, b"four\n");
    refresh(&mut d);
    assert!(d.take_journal().is_empty());
}

#[test]
fn an_append_can_be_cancelled_and_an_empty_file_grows() {
    let dir = tempfile::tempdir().unwrap();
    let p = file(&dir, "a.log", b"one\n");
    let mut d = doc_of(&p);
    append(&p, b"two\n");
    let e = d.refresh_from_disk(&AtomicBool::new(true)).unwrap_err();
    assert_eq!(e.code, crate::error::FsErrorCode::Cancelled);
    assert_eq!(text(&d), "one\n");
    assert!(matches!(refresh(&mut d), Tail::Appended { .. }));
    // from nothing
    let p = file(&dir, "empty.log", b"");
    let mut d = doc_of(&p);
    append(&p, b"first\n");
    assert!(matches!(refresh(&mut d), Tail::Appended { bytes: 6, .. }));
    assert_eq!(text(&d), "first\n");
    // an unnamed document has no file
    assert_eq!(refresh(&mut Document::from_text("x")), Tail::Unchanged);
}
