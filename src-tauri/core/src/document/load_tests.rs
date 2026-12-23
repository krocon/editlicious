//! Tests of design 032: UTF-16 without a BOM, NUL bytes in text, guessing the encoding where
//! the file stops being UTF-8, and "load → save → the same bytes" for all of them.

use super::load::{self, LoadOptions, detect_utf16, load_file, load_file_with, looks_like_text};
use super::model::*;
use super::*;
use crate::error::{FsError, FsErrorCode};
use encoding_rs::{Encoding, UTF_8, UTF_16BE, UTF_16LE};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn write(dir: &tempfile::TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let p = dir.path().join(name);
    fs::write(&p, bytes).unwrap();
    p
}

fn load(p: &Path) -> Result<load::Loaded, FsError> {
    load_file(p, &AtomicBool::new(false), &mut |_, _| {})
}

fn load_with(p: &Path, opts: LoadOptions) -> Result<load::Loaded, FsError> {
    load_file_with(p, &opts, &AtomicBool::new(false), &mut |_, _| {})
}

fn utf16(text: &str, le: bool) -> Vec<u8> {
    text.encode_utf16()
        .flat_map(|u| if le { u.to_le_bytes() } else { u.to_be_bytes() })
        .collect()
}

/// Loads, saves without a change and compares the bytes on disk.
fn assert_round_trip(p: &Path, bytes: &[u8], opts: LoadOptions) -> Document {
    let l = load_with(p, opts).unwrap();
    let mut d = Document::from_loaded(l, p);
    d.save(&SaveRequest::default()).unwrap();
    assert!(
        fs::read(p).unwrap() == bytes,
        "bytes changed: {}",
        p.display()
    );
    d
}

/// A small deterministic generator (no dependency needed for a few random bytes).
fn noise(len: usize, mut seed: u64) -> Vec<u8> {
    (0..len)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed >> 24) as u8
        })
        .collect()
}

// ---------------------------------------------------------------- A: UTF-16 without a BOM

const ASCII_TEXT: &str = "Hello Wörld\r\nZeile 2\r\n";
const CJK_TEXT: &str =
    "日本語のテキストです。\n漢字とひらがなとカタカナ、一二三。\n　字下げした段落。\n";

#[test]
fn utf16_without_bom_is_recognised_in_both_byte_orders() {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in [
        ("ascii-crlf", ASCII_TEXT.to_owned()),
        ("ascii-lf", ASCII_TEXT.replace("\r\n", "\n")),
        ("cjk-lf", CJK_TEXT.to_owned()),
        ("cjk-crlf", CJK_TEXT.replace('\n', "\r\n")),
        ("emoji", "a 😀 b\n".to_owned()),
    ] {
        for (le, enc) in [(true, UTF_16LE), (false, UTF_16BE)] {
            let bytes = utf16(&text, le);
            let p = write(&dir, &format!("{name}-{le}.txt"), &bytes);
            let l = load(&p).unwrap_or_else(|e| panic!("{name} le={le}: {e:?}"));
            assert_eq!(l.encoding, enc, "{name} le={le}");
            assert!(!l.bom, "{name}");
            assert!(!l.decode_errors, "{name}");
            assert!(!l.nul_bytes, "{name}");
            assert_eq!(l.rope.to_string(), text, "{name} le={le}");
            // saved again without a BOM: the same bytes
            let d = assert_round_trip(&p, &bytes, LoadOptions::default());
            assert_eq!(d.info(1).encoding, enc.name());
        }
    }
}

#[test]
fn utf16_very_short_and_odd_length() {
    let dir = tempfile::tempdir().unwrap();
    // one character
    let l = load(&write(&dir, "a", &utf16("A", true))).unwrap();
    assert_eq!((l.encoding, l.rope.to_string()), (UTF_16LE, "A".to_owned()));
    let l = load(&write(&dir, "b", &utf16("Hi", false))).unwrap();
    assert_eq!(
        (l.encoding, l.rope.to_string()),
        (UTF_16BE, "Hi".to_owned())
    );
    // one byte too many: still UTF-16, the stray byte is "�" and saving asks first
    let mut odd = utf16("odd length\n", true);
    odd.push(b'x');
    let l = load(&write(&dir, "odd", &odd)).unwrap();
    assert_eq!(l.encoding, UTF_16LE);
    assert!(l.decode_errors);
    assert_eq!(l.rope.to_string(), "odd length\n\u{FFFD}");
}

#[test]
fn utf16_surrogate_pair_across_the_block_border() {
    let dir = tempfile::tempdir().unwrap();
    for le in [true, false] {
        // CHUNK/2 - 1 units, then a pair: its two halves lie in different blocks
        let mut text = "line of text\n".repeat(load::CHUNK / 2 / 13 + 1);
        text.truncate(load::CHUNK / 2 - 1);
        text.push_str("😀 end\n");
        let bytes = utf16(&text, le);
        assert!(bytes.len() > load::CHUNK);
        let p = write(&dir, "pair.txt", &bytes);
        let l = load(&p).unwrap();
        assert_eq!(l.encoding, if le { UTF_16LE } else { UTF_16BE });
        assert!(!l.decode_errors);
        assert!(l.rope.to_string().ends_with("😀 end\n"));
        assert_round_trip(&p, &bytes, LoadOptions::default());
    }
}

#[test]
fn utf16_detection_stays_careful() {
    // UTF-32: every second unit is U+0000
    let utf32: Vec<u8> = "Hi there\n"
        .chars()
        .flat_map(|c| (c as u32).to_le_bytes())
        .collect();
    assert_eq!(detect_utf16(&utf32, true), None);
    // binary data with many zeros
    assert_eq!(detect_utf16(b"PK\x03\x04\x00\x00abc\x00", true), None);
    assert_eq!(detect_utf16(&[0u8; 4096], true), None);
    let mut exe = noise(8192, 7);
    for b in exe.iter_mut().step_by(3) {
        *b = 0;
    }
    assert_eq!(detect_utf16(&exe, true), None);
    // 16-bit numbers that are no text: nothing text nearly always has
    let numbers: Vec<u8> = (0..2000u16)
        .flat_map(|n| (0x3000 + n).to_le_bytes())
        .collect();
    assert_eq!(detect_utf16(&numbers, true), None);
    // single-byte text with stray NUL bytes is not UTF-16, wherever they stand
    assert_eq!(detect_utf16(b"plain text\0 with a NUL\n", true), None);
    assert_eq!(detect_utf16(b"plain text!\0 with a NUL\n", true), None);
    let mut log = "2026-12-23 INFO some line of a log\n"
        .repeat(200)
        .into_bytes();
    for at in [101, 1000, 2001, 3000, 4443] {
        log[at] = 0;
    }
    assert_eq!(detect_utf16(&log, true), None);
    // … also in a double-byte encoding, with the NUL right before a line break
    let japanese = JAPANESE.repeat(20);
    let mut sjis = encoding_rs::SHIFT_JIS.encode(&japanese).0.into_owned();
    let line_end = memchr::memchr(b'\n', &sjis).unwrap();
    sjis[line_end - 1] = 0;
    assert_eq!(detect_utf16(&sjis, true), None);
    sjis.insert(0, b' ');
    assert_eq!(detect_utf16(&sjis, true), None);
    // a lone surrogate is no text, a pair cut by the sample is fine
    assert_eq!(detect_utf16(&utf16("ab\n", true)[..], true), Some(UTF_16LE));
    let mut lone = utf16("ab\n", true);
    lone.extend([0x00, 0xD8]);
    assert_eq!(detect_utf16(&lone, true), None);
    assert_eq!(detect_utf16(&lone, false), Some(UTF_16LE));
}

// ---------------------------------------------------------------- B: NUL bytes

fn log_with_nuls() -> Vec<u8> {
    let mut log = Vec::new();
    for i in 0..2000 {
        log.extend(format!("2026-12-23 10:00:{:02} INFO request {i} done\n", i % 60).bytes());
        if i == 1000 {
            log.extend([0u8; 16]);
        }
    }
    log
}

#[test]
fn a_log_with_some_nul_bytes_opens_and_keeps_them() {
    let dir = tempfile::tempdir().unwrap();
    let bytes = log_with_nuls();
    let p = write(&dir, "app.log", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding, UTF_8);
    assert!(l.nul_bytes);
    assert!(!l.decode_errors);
    assert_eq!(l.rope.len_lines(), 2001);
    assert_eq!(l.rope.chars().filter(|&c| c == '\0').count(), 16);
    let d = assert_round_trip(&p, &bytes, LoadOptions::default());
    // searching finds them
    let text = d.rope().to_string();
    assert_eq!(text.matches('\0').count(), 16);
}

#[test]
fn what_does_not_look_like_text_is_refused_unless_asked_for() {
    let dir = tempfile::tempdir().unwrap();
    let mut bin = noise(100_000, 42);
    bin[10] = 0;
    assert!(!looks_like_text(&bin));
    let p = write(&dir, "video.bin", &bin);
    assert_eq!(load(&p).unwrap_err().code, FsErrorCode::BinaryFile);
    // mostly NUL
    let mut sparse = vec![0u8; 1000];
    sparse.extend(b"tail\n");
    assert!(!looks_like_text(&sparse));
    // ANSI colours and form feeds are text
    assert!(looks_like_text(b"\x1b[31mred\x1b[0m\x0c\0\n"));

    // "open as text": nothing breaks – the bytes stay, or saving asks first
    let opts = LoadOptions {
        encoding: None,
        as_text: true,
    };
    let l = load_with(&p, opts).unwrap();
    assert!(l.nul_bytes);
    let lossy = l.decode_errors;
    let mut d = Document::from_loaded(l, &p);
    assert_eq!(d.info(1).decode_errors, lossy);
    if !lossy {
        d.save(&SaveRequest::default()).unwrap();
        assert!(fs::read(&p).unwrap() == bin);
    }
    // … and with a chosen single-byte encoding every byte comes back
    for label in ["windows-1252", "IBM866"] {
        let enc = Encoding::for_label(label.as_bytes()).unwrap();
        let opts = LoadOptions {
            encoding: Some(enc),
            as_text: false,
        };
        let l = load_with(&p, opts).unwrap();
        if !l.decode_errors {
            assert_round_trip(&p, &bin, opts);
        }
    }
}

#[test]
fn every_byte_survives_windows_1252() {
    // the fallback encoding has a character for each of the 256 bytes
    let dir = tempfile::tempdir().unwrap();
    let all: Vec<u8> = (0..=255u8).cycle().take(1024).collect();
    let p = write(&dir, "all.bin", &all);
    let opts = LoadOptions {
        encoding: Some(encoding_rs::WINDOWS_1252),
        as_text: false,
    };
    let d = assert_round_trip(&p, &all, opts);
    assert!(!d.info(1).decode_errors);
}

#[test]
fn mixed_line_endings_survive() {
    let dir = tempfile::tempdir().unwrap();
    let bytes = b"one\r\ntwo\nthree\rfour\0\r\n";
    let p = write(&dir, "mixed.txt", bytes);
    let d = assert_round_trip(&p, bytes, LoadOptions::default());
    assert!(d.info(1).mixed_line_endings);
}

// ---------------------------------------------------------------- C: guess where it breaks

const CYRILLIC: &str = "Ошибка: файл не найден. Проверьте путь и повторите попытку ещё раз.\n";
const JAPANESE: &str =
    "エラー: ファイルが見つかりません。パスを確認して、もう一度お試しください。\n";
const CHINESE: &str = "错误：找不到文件。请检查路径，然后再试一次。我们无法打开这个文档。\n";
const CZECH: &str =
    "Chyba: soubor nebyl nalezen. Příliš žluťoučký kůň úpěl ďábelské ódy. Zkontrolujte cestu.\n";

/// `ascii` bytes of ASCII lines, then `text` in `label` a few hundred times.
fn late(label: &str, text: &str, ascii: usize) -> Vec<u8> {
    let enc = Encoding::for_label(label.as_bytes()).unwrap();
    let line = b"2026-12-23 10:00:00 INFO plain ascii line without anything special\n";
    let mut bytes: Vec<u8> = line.iter().copied().cycle().take(ascii).collect();
    bytes.push(b'\n');
    let (tail, _, bad) = enc.encode(text);
    assert!(!bad, "{label}");
    for _ in 0..300 {
        bytes.extend(tail.iter());
    }
    bytes
}

#[test]
fn guesses_the_encoding_where_the_file_stops_being_utf8() {
    let dir = tempfile::tempdir().unwrap();
    for (label, text) in [
        ("windows-1251", CYRILLIC),
        ("Shift_JIS", JAPANESE),
        ("GBK", CHINESE),
        ("windows-1250", CZECH),
    ] {
        // 1.5 MiB of ASCII first (the finding), and the first other byte beyond a block
        for ascii in [3 << 19, load::CHUNK + 12_345] {
            let bytes = late(label, text, ascii);
            let p = write(&dir, "late.txt", &bytes);
            let l = load(&p).unwrap();
            assert_eq!(l.encoding.name(), label, "{label} after {ascii}");
            assert!(!l.decode_errors, "{label}");
            let s = l.rope.to_string();
            assert!(s.ends_with(text), "{label} after {ascii}");
            assert_eq!(s.len(), ascii + 1 + 300 * text.len());
            assert_round_trip(&p, &bytes, LoadOptions::default());
        }
    }
}

#[test]
fn legacy_text_after_valid_utf8_is_read_from_the_start() {
    // a few bytes that happen to be valid UTF-8 ("Ã¤" in windows-1252) come first: the file
    // is decoded again from the start in the guessed encoding
    let dir = tempfile::tempdir().unwrap();
    let mut bytes = b"caf\xc3\xa4 - ".to_vec();
    let (tail, _, _) = encoding_rs::WINDOWS_1252
        .encode("Grüße aus Königstein – schön, Äpfel für Öl. Übermäßig süße Früchte.\n");
    for _ in 0..50 {
        bytes.extend(tail.iter());
    }
    let p = write(&dir, "w.txt", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding.name(), "windows-1252");
    assert!(l.rope.to_string().starts_with("cafÃ¤ - Grüße"));
    assert_round_trip(&p, &bytes, LoadOptions::default());
}

#[test]
fn almost_utf8_stays_utf8_with_replacement_characters() {
    let dir = tempfile::tempdir().unwrap();
    let line = "2026-12-23 Größe geändert, Übertragung läuft – schön.\n";
    let mut bytes = line.repeat(500).into_bytes();
    // a cut character and a stray byte in the middle of the log
    let at = line.len() * 250 + 13;
    assert_eq!(bytes[at], 0xC3);
    bytes.remove(at + 1);
    bytes.insert(line.len() * 300, 0xFF);
    let p = write(&dir, "almost.log", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding, UTF_8);
    assert!(l.decode_errors);
    let s = l.rope.to_string();
    assert_eq!(s.matches('\u{FFFD}').count(), 2);
    assert!(s.starts_with(line));
    assert!(s.ends_with(line));
    // a file cut in the middle of its last character
    let mut cut = line.repeat(3).into_bytes();
    cut.extend(b"Gr\xc3");
    let l = load(&write(&dir, "cut.log", &cut)).unwrap();
    assert_eq!(l.encoding, UTF_8);
    assert!(l.decode_errors);
    assert!(l.rope.to_string().ends_with("Gr\u{FFFD}"));
    // broken bytes in a block after the first one
    let mut big = line.repeat(load::CHUNK / line.len() + 10).into_bytes();
    let n = big.len();
    big[n - 20] = 0xFF;
    let l = load(&write(&dir, "big.log", &big)).unwrap();
    assert_eq!(l.encoding, UTF_8);
    assert!(l.decode_errors);
    assert_eq!(l.rope.len_bytes(), n + 2);
}

#[test]
fn a_broken_sequence_split_between_blocks() {
    // the lead byte ends a block, the next block does not continue it
    let dir = tempfile::tempdir().unwrap();
    let (tail, _, _) = encoding_rs::WINDOWS_1251.encode(CYRILLIC);
    let mut bytes = vec![b'x'; load::CHUNK - 1];
    bytes.extend(tail.iter().cycle().take(tail.len() * 100));
    let p = write(&dir, "split.txt", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding.name(), "windows-1251");
    assert!(l.rope.to_string().ends_with(CYRILLIC));
    assert_round_trip(&p, &bytes, LoadOptions::default());
}

/// `cargo test -p ed-core --release -- --ignored --nocapture guess_beyond_1_gb`
#[test]
#[ignore]
fn guess_beyond_1_gb() {
    use std::io::Write;
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("huge.log");
    let line = b"2026-12-23 10:00:00 INFO plain ascii line without anything special\n";
    let block: Vec<u8> = line
        .iter()
        .copied()
        .cycle()
        .take(line.len() * 16_000)
        .collect();
    let mut f = std::io::BufWriter::new(fs::File::create(&p).unwrap());
    let mut written = 0u64;
    while written < (1 << 30) + (1 << 20) {
        f.write_all(&block).unwrap();
        written += block.len() as u64;
    }
    let (tail, _, _) = encoding_rs::WINDOWS_1251.encode(CYRILLIC);
    for _ in 0..300 {
        f.write_all(&tail).unwrap();
    }
    f.into_inner().unwrap().sync_all().unwrap();
    let t = std::time::Instant::now();
    let l = load(&p).unwrap();
    println!(
        "guess_beyond_1_gb: {written} bytes of ASCII first, loaded in {:?}",
        t.elapsed()
    );
    assert_eq!(l.encoding.name(), "windows-1251");
    assert!(!l.decode_errors);
    let n = l.rope.len_lines();
    assert_eq!(l.rope.line(n - 2).to_string(), CYRILLIC);
}

// ---------------------------------------------------------------- 035: bytes that would change

/// Found by the random tests (design 035): a gb18030 text was guessed as GBK – the same
/// decoder, another encoder. Saved without a change, "€" came back as one byte instead of two
/// and an emoji could not be saved at all.
#[test]
fn gb18030_is_not_saved_as_gbk() {
    let dir = tempfile::tempdir().unwrap();
    let text = "价格：100 € 😀\n错误：找不到文件。请检查路径，然后再试一次。\n".repeat(20);
    let (bytes, _, bad) = encoding_rs::GB18030.encode(&text);
    assert!(!bad);
    let p = write(&dir, "gb.txt", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding.name(), "gb18030");
    assert!(!l.decode_errors && !l.inexact);
    assert!(l.rope == text.as_str());
    assert_round_trip(&p, &bytes, LoadOptions::default());
    // plain GBK stays GBK (its "€" is the single byte 0x80)
    let text = "价格：100 €\n错误：找不到文件。\n".repeat(20);
    let (bytes, _, bad) = encoding_rs::GBK.encode(&text);
    assert!(!bad);
    let p = write(&dir, "gbk.txt", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding.name(), "GBK");
    assert!(!l.inexact);
    assert_round_trip(&p, &bytes, LoadOptions::default());
}

/// A text some of whose characters the encoding writes with other bytes than the file has
/// (Shift_JIS knows "≒" twice: 0x81E0 and, from NEC, 0x8790) is marked: saving asks first.
#[test]
fn bytes_the_encoding_would_write_differently_are_noticed() {
    let dir = tempfile::tempdir().unwrap();
    let japanese = JAPANESE.repeat(10);
    let clean = encoding_rs::SHIFT_JIS.encode(&japanese).0.into_owned();
    let mut bytes = clean.clone();
    bytes.extend([0x87, 0x90, b'\n']);
    let p = write(&dir, "nec.txt", &bytes);
    let l = load(&p).unwrap();
    assert_eq!(l.encoding.name(), "Shift_JIS");
    assert!(l.rope.to_string().ends_with("≒\n"));
    assert!(!l.decode_errors);
    assert!(l.inexact, "0x8790 is written back as 0x81E0");
    let mut d = Document::from_loaded(l, &p);
    assert!(d.info(1).inexact_encoding);
    // the user said "save anyway": the flag is gone, the text is clean Shift_JIS now
    d.save(&SaveRequest::default()).unwrap();
    assert!(!d.info(1).inexact_encoding);
    let saved = fs::read(&p).unwrap();
    assert!(saved.ends_with(&[0x81, 0xE0, b'\n']));
    // the same without that character: nothing to notice, also across block borders
    let mut big = Vec::new();
    while big.len() < load::CHUNK + 1000 {
        big.extend(&clean);
    }
    big.insert(0, b'x'); // the two-byte characters straddle the border
    let p = write(&dir, "clean.txt", &big);
    let opts = LoadOptions {
        encoding: Some(encoding_rs::SHIFT_JIS),
        as_text: false,
    };
    let l = load_with(&p, opts).unwrap();
    assert!(!l.inexact && !l.decode_errors);
    assert_round_trip(&p, &big, opts);
}
