//! Random tests (design 035 B): sequences nobody thought of when the other tests were written.
//!
//! - edits, undo and redo on the document against a plain `String`;
//! - random editor commands: the document stays sound, "undo everything" gives the start back;
//! - loading and saving random bytes and random texts in every encoding: the same bytes come
//!   back, or the document says that it could not read them (never a silent loss);
//! - search against `regex` on the whole text (block borders), sorting against `sort`.
//!
//! Every case has a seed; a failure prints it. `ED_RANDOM_SEED=<n>` runs that one case again,
//! `ED_RANDOM_RUNS=<n>` sets the number of cases. `cargo test` runs a few seconds' worth; the
//! ignored test `random_many` runs many (weekly in CI).

use crate::document::load::{LoadOptions, load_file_as, load_file_with};
use crate::document::model::{EditKind, LineEnding, Pos, SaveRequest, Sel};
use crate::document::{Document, ENCODINGS, encoding_for_label};
use crate::editor::model::{CaseChange, Command, Motion, SortMode, SortOptions};
use crate::editor::ops::{natural_cmp, sort_lines};
use crate::editor::playback::Rng;
use crate::editor::{MemoryClipboard, Session};
use crate::error::FsErrorCode;
use crate::search::{self, Query};
use encoding_rs::{UTF_8, UTF_16BE, UTF_16LE};
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::sync::atomic::AtomicBool;

// ---------------------------------------------------------------- the generator

pub(crate) struct Gen(pub(crate) Rng);

/// What texts are made of: everything that has gone wrong in editors before.
const PIECES: &[&str] = &[
    "a",
    "b",
    "Word",
    "x_y",
    "foo",
    "foo",
    "bar",
    " ",
    " ",
    "  ",
    "\t",
    "\n",
    "\n",
    "\n",
    "\r\n",
    "\r\n",
    "\r",
    "é",
    "e\u{301}",
    "ß",
    "日本",
    "語",
    "😀",
    "👨\u{200d}👩\u{200d}👧",
    "🇩🇪",
    "0",
    "42",
    "007",
    "-3.5",
    "//",
    "#",
    "\"",
    "(",
    ")",
    "{",
    "}",
    ".",
    ",",
    "\0",
    "\u{feff}",
    "Ünï",
    "ｆｕｌｌ",
    "€",
    "Ж",
];

impl Gen {
    pub(crate) fn new(seed: u64) -> Self {
        Gen(Rng::new(
            seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ 0x1234_5678,
        ))
    }
    /// In `0..n` (`n` > 0).
    pub(crate) fn below(&mut self, n: usize) -> usize {
        (self.0.next_u64() % n.max(1) as u64) as usize
    }
    pub(crate) fn chance(&mut self, p: f64) -> bool {
        self.0.unit() < p
    }
    fn pick<'a, T>(&mut self, of: &'a [T]) -> &'a T {
        &of[self.below(of.len())]
    }
    /// Up to `max` pieces.
    fn text(&mut self, max: usize) -> String {
        let n = self.below(max + 1);
        (0..n).map(|_| *self.pick(PIECES)).collect()
    }
    /// A text of several lines; now and then (`long`: how often) with one very long line.
    pub(crate) fn document(&mut self, long: f64) -> String {
        let mut text = self.text(120);
        if self.chance(long) {
            let at = self.char_pos(&text);
            let long: String = (0..12_000)
                .map(|i| if i % 7 == 0 { ' ' } else { 'x' })
                .collect();
            let byte = text.char_indices().nth(at).map_or(text.len(), |(b, _)| b);
            text.insert_str(byte, &long);
        }
        text
    }
    fn char_pos(&mut self, text: &str) -> usize {
        self.below(text.chars().count() + 1)
    }
    fn bytes(&mut self, max: usize) -> Vec<u8> {
        let n = self.below(max + 1);
        (0..n).map(|_| self.0.next_u64() as u8).collect()
    }
}

/// Runs `case` for every seed; a failure names the seed and how to run it again. `test` is
/// the name of the test function, `what` says which kind of case it was.
pub(crate) fn each_seed(test: &str, what: &str, runs: u64, case: impl Fn(u64)) {
    let env = |k: &str| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok());
    let seeds: Vec<u64> = match env("ED_RANDOM_SEED") {
        Some(seed) => vec![seed],
        None => (1..=env("ED_RANDOM_RUNS").unwrap_or(runs)).collect(),
    };
    for seed in seeds {
        if let Err(panic) = catch_unwind(AssertUnwindSafe(|| case(seed))) {
            eprintln!(
                "\nrandom test `{test}` ({what}) failed with seed {seed}\n\
                 run it again: ED_RANDOM_SEED={seed} cargo test -p ed-core --release -- \
                 --include-ignored {test}\n"
            );
            resume_unwind(panic);
        }
    }
}

// ---------------------------------------------------------------- document against a String

/// The model: the text as characters, and the undo history as whole texts.
struct Model {
    text: Vec<char>,
    past: Vec<Vec<char>>,
    future: Vec<Vec<char>>,
}

impl Model {
    fn edit(&mut self, changes: &[(usize, usize, String)]) {
        self.past.push(self.text.clone());
        self.future.clear();
        // positions are those before the edit: apply from the back
        let mut sorted = changes.to_vec();
        sorted.sort_by_key(|c| std::cmp::Reverse(c.0));
        for (a, b, t) in sorted {
            self.text.splice(a..b, t.chars());
        }
    }
    fn undo(&mut self) -> bool {
        match self.past.pop() {
            Some(t) => {
                self.future.push(std::mem::replace(&mut self.text, t));
                true
            }
            None => false,
        }
    }
    fn redo(&mut self) -> bool {
        match self.future.pop() {
            Some(t) => {
                self.past.push(std::mem::replace(&mut self.text, t));
                true
            }
            None => false,
        }
    }
    fn string(&self) -> String {
        self.text.iter().collect()
    }
    /// Lines as the editor counts them: LF, CR and CRLF end a line.
    fn line_count(&self) -> usize {
        let t = &self.text;
        1 + (0..t.len())
            .filter(|&i| t[i] == '\n' || (t[i] == '\r' && t.get(i + 1) != Some(&'\n')))
            .count()
    }
}

/// A line break of any kind becomes the document's (what `Document` does with inserted text).
fn with_breaks(text: &str, le: &str) -> String {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\n', le)
}

fn document_case(seed: u64, steps: usize) {
    let mut g = Gen::new(seed);
    let start = g.document(0.15);
    let mut doc = Document::from_text(&start);
    let le = doc.line_ending.as_str();
    let mut model = Model {
        text: start.chars().collect(),
        past: Vec::new(),
        future: Vec::new(),
    };
    for step in 0..steps {
        let at = format!("seed {seed} step {step}");
        match g.below(10) {
            0..=5 => {
                // one to three ranges that do not overlap, in positions before the edit
                let len = model.text.len();
                let mut cuts: Vec<usize> = (0..2 * (1 + g.below(3)))
                    .map(|_| g.below(len + 1))
                    .collect();
                cuts.sort_unstable();
                let changes: Vec<(usize, usize, String)> = cuts
                    .chunks(2)
                    .map(|c| (c[0], c[1], with_breaks(&g.text(4), le)))
                    .filter(|c| c.0 != c.1 || !c.2.is_empty())
                    .collect();
                // touching ranges are one edit for the user, not two
                let apart = changes.windows(2).all(|w| w[0].1 < w[1].0);
                if changes.is_empty() || !apart {
                    continue;
                }
                model.edit(&changes);
                doc.apply_chars(changes, Vec::new(), None, EditKind::Other)
                    .unwrap_or_else(|e| panic!("{at}: {e:?}"));
            }
            6 | 7 => assert_eq!(doc.undo().is_some(), model.undo(), "{at}: undo"),
            _ => assert_eq!(doc.redo().is_some(), model.redo(), "{at}: redo"),
        }
        assert!(
            doc.rope() == model.string().as_str(),
            "{at}: the text differs"
        );
        let info = doc.info(1);
        assert_eq!(info.char_count, model.text.len(), "{at}");
        assert_eq!(info.line_count, model.line_count(), "{at}");
        assert_eq!(info.can_undo, !model.past.is_empty(), "{at}");
        assert_eq!(info.can_redo, !model.future.is_empty(), "{at}");
        assert_eq!(info.dirty, !model.past.is_empty(), "{at}: dirty");
    }
    // everything undone is the start, character for character, and "not changed"
    while doc.undo().is_some() {}
    assert!(doc.rope() == start.as_str(), "seed {seed}: undo all");
    assert!(!doc.dirty(), "seed {seed}: clean after undoing everything");
}

#[test]
fn random_document_edits_match_a_string() {
    each_seed(
        "random_document_edits_match_a_string",
        "cases",
        150,
        |seed| document_case(seed, 40),
    );
}

// ---------------------------------------------------------------- editor commands

const MOTIONS: &[Motion] = &[
    Motion::Left,
    Motion::Right,
    Motion::Up,
    Motion::Down,
    Motion::WordLeft,
    Motion::WordRight,
    Motion::LineStart,
    Motion::LineEnd,
    Motion::PageUp,
    Motion::PageDown,
    Motion::DocStart,
    Motion::DocEnd,
];

fn random_pos(g: &mut Gen, s: &Session) -> Pos {
    let line = g.below(s.doc.line_count());
    // now and then beyond the end of the line: the engine has to clamp
    let ch = g.below(s.doc.line_len(line) + 2);
    Pos::new(line, ch)
}

pub(crate) fn random_command(g: &mut Gen, s: &Session) -> Command {
    let query = Query {
        pattern: (*g.pick(&["foo", "a", "x+", "\\d+", " ", "日", "(a)(b)?", "^", "o$"])).into(),
        regex: g.chance(0.5),
        case_sensitive: g.chance(0.5),
        whole_word: g.chance(0.2),
    };
    match g.below(46) {
        0..=5 => Command::Type { text: g.text(2) },
        6 => Command::Insert { text: g.text(6) },
        7 => Command::Newline,
        8 | 9 => Command::Backspace,
        10 => Command::Delete,
        11 => Command::DeleteWordLeft,
        12 => Command::DeleteWordRight,
        13 => Command::Indent,
        14 => Command::Outdent,
        15..=18 => Command::Move {
            to: *g.pick(MOTIONS),
            select: g.chance(0.4),
        },
        19 => Command::SelectAll,
        20 => {
            let p = random_pos(g, s);
            Command::GoTo {
                line: p.line,
                ch: p.ch,
                select: g.chance(0.3),
            }
        }
        // several cursors: clicks that add one, double and triple clicks
        21 | 22 => Command::Click {
            line: g.below(s.doc.line_count() + 1) as f64,
            cell: g.below(40) as f64,
            count: 1 + g.below(3) as u8,
            extend: g.chance(0.2),
            add: g.chance(0.6),
        },
        // block selection
        23 => Command::Drag {
            line: g.below(s.doc.line_count() + 1) as f64,
            cell: g.below(40) as f64,
            column: g.chance(0.7),
        },
        24 => Command::BlockMove {
            dx: g.below(5) as isize - 2,
            dy: g.below(5) as isize - 2,
        },
        25 => Command::AddNextOccurrence,
        26 => Command::SingleCursor,
        27 => Command::DuplicateLines,
        28 => Command::DeleteLines,
        29 => Command::MoveLines { up: g.chance(0.5) },
        30 => Command::JoinLines,
        31 => Command::TrimTrailingWhitespace,
        32 => Command::ConvertIndentation {
            spaces: g.chance(0.5),
        },
        33 => Command::ChangeCase {
            to: *g.pick(&[
                CaseChange::Upper,
                CaseChange::Lower,
                CaseChange::Title,
                CaseChange::Toggle,
            ]),
        },
        34 => Command::SortLines {
            options: SortOptions {
                descending: g.chance(0.5),
                mode: *g.pick(&[SortMode::Natural, SortMode::Text, SortMode::Numeric]),
                ignore_case: g.chance(0.5),
                unique: g.chance(0.3),
            },
        },
        35 if g.chance(0.5) => Command::ToggleComment,
        35 => Command::Reformat {
            minify: g.chance(0.5),
        },
        36 => {
            let (from, to) = (random_pos(g, s), random_pos(g, s));
            Command::ReplaceRange {
                from,
                to,
                text: g.text(3),
                caret: g.chance(0.5),
            }
        }
        37 => {
            let n = 1 + g.below(3);
            let sels = (0..n)
                .map(|_| Sel {
                    anchor: random_pos(g, s),
                    head: random_pos(g, s),
                })
                .collect();
            Command::Select { sels }
        }
        38 => Command::SetLineEnding {
            line_ending: *g.pick(&[LineEnding::Lf, LineEnding::Crlf, LineEnding::Cr]),
        },
        39 => g
            .pick(&[Command::Copy, Command::Cut, Command::Paste])
            .clone(),
        40 => Command::Find {
            query,
            backwards: g.chance(0.5),
            incremental: g.chance(0.5),
        },
        41 => Command::Replace {
            query,
            replacement: g.text(2),
        },
        42 => Command::ReplaceAll {
            query,
            replacement: g.text(2),
        },
        43 => Command::ToggleMarker,
        44 => Command::InsertSnippet {
            template: (*g.pick(&["a${1:b}c$0", "$1 $2", "plain", "${1:x} ${1}"])).into(),
            from: None,
            to: None,
            vars: Default::default(),
        },
        _ => Command::ToggleOverwrite,
    }
}

fn check_session(s: &Session, at: &str) {
    let rope = s.doc.rope();
    let info = s.doc.info(1);
    assert_eq!(info.char_count, rope.len_chars(), "{at}");
    assert_eq!(info.line_count, rope.len_lines(), "{at}");
    assert!(!s.cursors().is_empty(), "{at}: no cursor");
    for c in s.cursors() {
        for p in [c.anchor, c.head] {
            assert!(p.line < s.doc.line_count(), "{at}: cursor line {p:?}");
            assert!(p.ch <= s.doc.line_len(p.line), "{at}: cursor column {p:?}");
        }
    }
}

fn session_case(seed: u64, steps: usize) {
    let mut g = Gen::new(seed);
    // a long line makes every frame slow in a debug build: rarely here, often in `random_many`
    let start = g.document(if steps > 100 { 0.15 } else { 0.04 });
    let mut s = Session::new(Document::from_text(&start), 1);
    let mut clip = MemoryClipboard::default();
    // mostly without a language: highlighting is not what these cases are about
    let lang = *g.pick(&[None, None, None, None, Some("Rust"), Some("SQL")]);
    let setup = [
        Command::Resize {
            lines: 20.0,
            cols: 60.0,
        },
        Command::SetLanguage {
            name: lang.map(str::to_owned),
        },
        Command::Configure {
            tab_width: Some(*g.pick(&[2usize, 4, 8])),
            insert_spaces: Some(g.chance(0.5)),
            detect: false,
            wrap: Some(g.chance(0.3)),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    ];
    for cmd in setup {
        s.run(cmd, &mut clip).unwrap();
    }
    for step in 0..steps {
        let cmd = random_command(&mut g, &s);
        let at = format!("seed {seed} step {step} {cmd:?}");
        let before = s.doc.rope().to_string();
        if std::env::var_os("ED_RANDOM_TRACE").is_some() {
            eprintln!(
                "{step}: {cmd:?}\n   cursors {:?}\n   text {:?}",
                s.cursors(),
                before
            );
        }
        match s.run(cmd.clone(), &mut clip) {
            Ok(frame) => assert_eq!(frame.info.revision, s.doc.revision(), "{at}"),
            // a pattern that does not compile is the one refusal the generator can cause
            Err(e) => assert_eq!(e.code, FsErrorCode::InvalidSearch, "{at}: {e:?}"),
        }
        check_session(&s, &at);
        // what an edit did, undo takes back (together with the steps it was merged with:
        // typing, deleting) and redo brings back
        if s.doc.rope() != before.as_str() && g.chance(0.3) {
            let after = s.doc.rope().to_string();
            assert!(
                s.doc.info(1).can_undo,
                "{at}: the text changed without an undo step"
            );
            s.run(Command::Undo, &mut clip).unwrap();
            assert!(s.doc.rope() != after.as_str(), "{at}: undo changed nothing");
            check_session(&s, &at);
            s.run(Command::Redo, &mut clip).unwrap();
            assert!(
                s.doc.rope() == after.as_str(),
                "{at}: redo does not bring the edit back"
            );
            check_session(&s, &at);
        }
    }
    let end = s.doc.rope().to_string();
    let mut guard = 0;
    while s.doc.info(1).can_undo {
        s.run(Command::Undo, &mut clip).unwrap();
        guard += 1;
        assert!(guard <= steps * 3 + 10, "seed {seed}: undo never ends");
    }
    assert!(
        s.doc.rope() == start.as_str(),
        "seed {seed}: undoing everything is not the start"
    );
    assert!(
        !s.doc.dirty(),
        "seed {seed}: clean after undoing everything"
    );
    while s.doc.info(1).can_redo {
        s.run(Command::Redo, &mut clip).unwrap();
    }
    assert!(
        s.doc.rope() == end.as_str(),
        "seed {seed}: redoing everything is not the end"
    );
}

#[test]
fn random_commands_keep_the_document_sound() {
    each_seed(
        "random_commands_keep_the_document_sound",
        "cases",
        30,
        |seed| session_case(seed, 40),
    );
}

// ---------------------------------------------------------------- load and save

fn load_save_case(seed: u64, dir: &std::path::Path) {
    let mut g = Gen::new(seed);
    let p = dir.join(format!("f{seed}"));
    let never = AtomicBool::new(false);
    let saved_as_loaded = |bytes: &[u8], opts: LoadOptions, what: &str| {
        std::fs::write(&p, bytes).unwrap();
        let loaded = match load_file_with(&p, &opts, &never, &mut |_, _| {}) {
            Ok(l) => l,
            Err(e) => {
                assert_eq!(e.code, FsErrorCode::BinaryFile, "seed {seed} {what}: {e:?}");
                assert!(
                    !opts.as_text && opts.encoding.is_none(),
                    "seed {seed} {what}"
                );
                return;
            }
        };
        // bytes that could not be read, or that the encoding would write differently: the
        // document says so and saving asks first
        if loaded.decode_errors || loaded.inexact {
            return;
        }
        let name = loaded.encoding.name();
        let mut doc = Document::from_loaded(loaded, &p);
        if let Err(e) = doc.save(&SaveRequest::default()) {
            // refused instead of written differently: the user is asked (save as UTF-8)
            assert_eq!(
                e.code,
                FsErrorCode::UnmappableCharacter,
                "seed {seed} {what} as {name}"
            );
            return;
        }
        assert!(
            std::fs::read(&p).unwrap() == bytes,
            "seed {seed} {what}: read as {name} without a complaint, saved differently"
        );
    };

    // random bytes of several kinds
    let mut noise = g.bytes(300);
    saved_as_loaded(&noise, LoadOptions::default(), "random bytes");
    let as_text = LoadOptions {
        encoding: None,
        as_text: true,
    };
    saved_as_loaded(&noise, as_text, "random bytes as text");
    for b in &mut noise {
        if g.chance(0.9) {
            *b = b' ' + (*b % 90);
        }
    }
    saved_as_loaded(&noise, LoadOptions::default(), "mostly ASCII");
    saved_as_loaded(&noise, as_text, "mostly ASCII as text");
    // text with a few broken bytes
    let mut broken = g.text(60).into_bytes();
    for _ in 0..g.below(4) {
        let at = g.below(broken.len() + 1);
        broken.insert(at, g.0.next_u64() as u8);
    }
    saved_as_loaded(&broken, LoadOptions::default(), "text with broken bytes");

    // a random text in every encoding it fits into, with and without a BOM
    let text = g.text(60);
    for label in ENCODINGS {
        let enc = encoding_for_label(label).unwrap();
        let mut bytes = if enc == UTF_16LE || enc == UTF_16BE {
            text.encode_utf16()
                .flat_map(|u| {
                    if enc == UTF_16LE {
                        u.to_le_bytes()
                    } else {
                        u.to_be_bytes()
                    }
                })
                .collect()
        } else {
            let (bytes, _, unmappable) = enc.encode(&text);
            if unmappable {
                continue;
            }
            bytes.into_owned()
        };
        let bom: &[u8] = match enc {
            e if e == UTF_8 => b"\xEF\xBB\xBF",
            e if e == UTF_16LE => b"\xFF\xFE",
            e if e == UTF_16BE => b"\xFE\xFF",
            _ => b"",
        };
        if !bom.is_empty() && g.chance(0.5) {
            bytes.splice(0..0, bom.iter().copied());
        }
        // read in its encoding: nothing may be lost
        std::fs::write(&p, &bytes).unwrap();
        let l = load_file_as(&p, enc, &never, &mut |_, _| {}).unwrap();
        // a text that starts with U+FEFF and has no BOM reads the same as one with a BOM
        let ambiguous = text.starts_with('\u{feff}');
        if !ambiguous {
            assert!(!l.decode_errors, "seed {seed} {label}: decode errors");
            assert!(
                l.rope == text.as_str(),
                "seed {seed} {label}: the text differs"
            );
        }
        let mut doc = Document::from_loaded(l, &p);
        doc.save(&SaveRequest::default()).unwrap();
        assert!(
            std::fs::read(&p).unwrap() == bytes,
            "seed {seed} {label}: bytes differ"
        );
        // … and when the encoding is guessed: the same bytes, or a complaint
        saved_as_loaded(&bytes, LoadOptions::default(), label);
    }
}

#[test]
fn random_bytes_and_texts_survive_load_and_save() {
    let dir = tempfile::tempdir().unwrap();
    each_seed(
        "random_bytes_and_texts_survive_load_and_save",
        "cases",
        60,
        |seed| load_save_case(seed, dir.path()),
    );
}

// ---------------------------------------------------------------- search and sort

/// Patterns that cannot match across a line break (the search works line block by line block).
const PATTERNS: &[(&str, bool)] = &[
    ("foo", false),
    ("Word", false),
    ("日本", false),
    (".", false),
    ("(", false),
    ("fo+", true),
    ("[0-9]+", true),
    ("^[ \t]+", true),
    ("[a-z]+$", true),
    ("a.*b", true),
    ("\\bbar\\b", true),
    ("x_y|42", true),
    ("😀", false),
];

/// `patterns`: how many of [`PATTERNS`] (picked by the seed), `probes`: next/previous lookups.
fn search_case(seed: u64, bytes: usize, patterns: usize, probes: usize) {
    let mut g = Gen::new(seed);
    let mut text = String::with_capacity(bytes + 64);
    while text.len() < bytes {
        // no lone CR at a border of pieces: "\r" + "\n" would make a CRLF the model splits
        let piece = *g.pick(PIECES);
        if piece == "\r" || piece == "\0" {
            continue;
        }
        text.push_str(piece);
    }
    let rope = ropey::Rope::from_str(&text);
    let first = g.below(PATTERNS.len());
    for i in 0..patterns.min(PATTERNS.len()) {
        let (pattern, regex) = PATTERNS[(first + i) % PATTERNS.len()];
        let q = Query {
            pattern: pattern.into(),
            regex,
            case_sensitive: g.chance(0.5),
            whole_word: false,
        };
        let re = search::compile(&q).unwrap();
        // the model: `regex` on the whole text at once
        let model: Vec<(usize, usize)> = re
            .find_iter(&text)
            .filter(|m| !m.is_empty())
            .map(|m| (rope.byte_to_char(m.start()), rope.byte_to_char(m.end())))
            .collect();
        let at = format!("seed {seed} pattern {pattern:?}");
        let found = search::first_matches(&rope, &re, usize::MAX);
        assert!(
            found == model,
            "{at}: {} matches, regex finds {}",
            found.len(),
            model.len()
        );
        let total = search::count(&rope, &re, 0, &AtomicBool::new(false))
            .unwrap()
            .0;
        assert_eq!(total, model.len(), "{at}: count");
        for _ in 0..probes {
            let from = g.below(rope.len_chars() + 1);
            let next = model
                .iter()
                .find(|m| m.0 >= from)
                .or(model.first())
                .copied();
            assert_eq!(
                search::find_next(&rope, &re, from),
                next,
                "{at}: next from {from}"
            );
            let prev = model
                .iter()
                .rev()
                .find(|m| m.0 < from)
                .or(model.last())
                .copied();
            assert_eq!(
                search::find_prev(&rope, &re, from),
                prev,
                "{at}: previous before {from}"
            );
        }
    }
}

#[test]
fn random_search_finds_what_regex_finds() {
    // a search block (1 MiB) and a bit: matches at and behind the block border
    each_seed("random_search_finds_what_regex_finds", "cases", 1, |seed| {
        search_case(seed, search::BLOCK + (64 << 10), 4, 3)
    });
    // many small texts, every pattern
    each_seed(
        "random_search_finds_what_regex_finds",
        "cases",
        40,
        |seed| search_case(seed + 1000, 600, PATTERNS.len(), 8),
    );
}

fn replace_all_case(seed: u64) {
    let mut g = Gen::new(seed);
    let text = g.text(200).replace('\r', "");
    let needle = *g.pick(&["foo", "a", "日本", " ", "😀", "\t"]);
    let with = g.text(2).replace(['\r', '\n'], "");
    let mut s = Session::new(Document::from_text(&text), 1);
    let query = Query {
        pattern: needle.into(),
        regex: false,
        case_sensitive: true,
        whole_word: false,
    };
    let cmd = Command::ReplaceAll {
        query,
        replacement: with.clone(),
    };
    s.run(cmd, &mut MemoryClipboard::default()).unwrap();
    assert!(
        s.doc.rope() == text.replace(needle, &with).as_str(),
        "seed {seed}: replace all {needle:?} → {with:?}"
    );
}

#[test]
fn random_replace_all_matches_str_replace() {
    each_seed(
        "random_replace_all_matches_str_replace",
        "cases",
        200,
        replace_all_case,
    );
}

fn sort_case(seed: u64) {
    let mut g = Gen::new(seed);
    let lines: Vec<String> = (0..g.below(40))
        .map(|_| g.text(4).replace(['\r', '\n'], ""))
        .collect();
    let o = SortOptions {
        descending: g.chance(0.5),
        mode: *g.pick(&[SortMode::Natural, SortMode::Text, SortMode::Numeric]),
        ignore_case: g.chance(0.5),
        unique: g.chance(0.4),
    };
    let at = format!("seed {seed} {o:?}");
    let mut sorted: Vec<&str> = lines.iter().map(String::as_str).collect();
    sort_lines(&mut sorted, o);

    // nothing invented, nothing lost (without `unique`: the same lines)
    let mut have: Vec<&str> = sorted.clone();
    let mut want: Vec<&str> = lines.iter().map(String::as_str).collect();
    have.sort_unstable();
    want.sort_unstable();
    if o.unique {
        want.dedup();
        let mut distinct = have.clone();
        distinct.dedup();
        assert_eq!(distinct, have, "{at}: a line is there twice");
    }
    assert_eq!(have, want, "{at}: other lines than before");
    // sorting what is sorted changes nothing
    let mut again = sorted.clone();
    sort_lines(&mut again, o);
    assert_eq!(again, sorted, "{at}: not stable under sorting again");

    // text order is the order of `sort` on the lines
    if o.mode == SortMode::Text {
        let mut model: Vec<&str> = lines.iter().map(String::as_str).collect();
        let lower = |s: &str| s.chars().flat_map(char::to_lowercase).collect::<String>();
        if o.ignore_case {
            model.sort_by(|a, b| lower(a).cmp(&lower(b)).then_with(|| a.cmp(b)));
        } else {
            model.sort();
        }
        if o.unique {
            model.dedup();
        }
        if o.descending {
            model.reverse();
        }
        assert_eq!(sorted, model, "{at}");
    }
    // natural order: neighbours are in order
    if o.mode == SortMode::Natural {
        for w in sorted.windows(2) {
            let ord = natural_cmp(w[0], w[1], o.ignore_case);
            let ok = if o.descending {
                ord.is_ge()
            } else {
                ord.is_le()
            };
            assert!(ok, "{at}: {:?} before {:?}", w[0], w[1]);
        }
    }

    // through the editor: the lines of the document, its last empty line stays last
    let text = lines.join("\n");
    let mut s = Session::new(Document::from_text(&text), 1);
    let mut clip = MemoryClipboard::default();
    s.run(Command::SortLines { options: o }, &mut clip).unwrap();
    let mut doc_lines: Vec<&str> = text.split('\n').collect();
    let tail = if doc_lines.len() > 1 && doc_lines.last() == Some(&"") {
        doc_lines.pop()
    } else {
        None
    };
    if doc_lines.len() > 1 {
        sort_lines(&mut doc_lines, o);
    }
    doc_lines.extend(tail);
    assert!(
        s.doc.rope() == doc_lines.join("\n").as_str(),
        "{at}: sorted in the editor"
    );
}

#[test]
fn random_sorting_matches_sort_on_the_lines() {
    each_seed(
        "random_sorting_matches_sort_on_the_lines",
        "cases",
        300,
        sort_case,
    );
}

// ---------------------------------------------------------------- many (weekly)

/// `cargo test -p ed-core --release -- --ignored random_many` – many more cases of each kind.
#[test]
#[ignore]
fn random_many() {
    let dir = tempfile::tempdir().unwrap();
    each_seed("random_many", "documents", 5_000, |seed| {
        document_case(seed + 10_000, 80)
    });
    each_seed("random_many", "commands", 3_000, |seed| {
        session_case(seed + 10_000, 120)
    });
    each_seed("random_many", "load and save", 2_000, |seed| {
        load_save_case(seed + 10_000, dir.path())
    });
    each_seed("random_many", "search", 20, |seed| {
        search_case(seed + 10_000, search::BLOCK * 3 + 99, PATTERNS.len(), 8)
    });
    each_seed("random_many", "small searches", 2_000, |seed| {
        search_case(seed + 20_000, 800, PATTERNS.len(), 8)
    });
    each_seed("random_many", "replace all", 5_000, |seed| {
        replace_all_case(seed + 10_000)
    });
    each_seed("random_many", "sorting", 10_000, |seed| {
        sort_case(seed + 10_000)
    });
    each_seed("random_many", "format and minify", 20_000, |seed| {
        format_case(seed + 10_000)
    });
}

// ---------------------------------------------------------------- format and minify (039)

use crate::editor::format::{self, Kind, Style};

fn random_space(g: &mut Gen) -> String {
    let n = g.below(4);
    (0..n)
        .map(|_| *g.pick(&[" ", "  ", "\n", "\t", "\r\n"]))
        .collect()
}

/// A JSON value with white space and now and then a comment between its tokens; `atoms` gets
/// every string and number as it stands in the text.
fn random_json(g: &mut Gen, depth: usize, atoms: &mut Vec<String>, out: &mut String) {
    out.push_str(&random_space(g));
    if g.chance(0.05) {
        out.push_str("/* note */");
        out.push_str(&random_space(g));
    }
    let leaf = depth == 0 || g.chance(0.4);
    match (leaf, g.below(6)) {
        (true, 0 | 1) => {
            let s = (*g.pick(&[
                "\"\"",
                "\"a b\"",
                "\"{[,:]}\"",
                "\"é😀e\u{301}\"",
                "\"\\u00e9\\ud83d\\ude00\"",
                "\"q\\\"uo\\\\te\"",
                "\"// no comment\"",
                "\"日本語\"",
            ]))
            .to_owned();
            atoms.push(s.clone());
            out.push_str(&s);
        }
        (true, 2 | 3) => {
            let n = (*g.pick(&[
                "0",
                "-1",
                "1.0",
                "1e400",
                "12345678901234567890",
                "0.10",
                "-0.0",
                "6.02E23",
            ]))
            .to_owned();
            atoms.push(n.clone());
            out.push_str(&n);
        }
        (true, _) => out.push_str(g.pick(&["true", "false", "null"])),
        (false, k) => {
            let object = k < 3;
            out.push(if object { '{' } else { '[' });
            let n = g.below(4);
            for i in 0..n {
                if i > 0 {
                    out.push_str(&random_space(g));
                    out.push(',');
                }
                if object {
                    out.push_str(&random_space(g));
                    let key = format!("\"k{i}\"");
                    atoms.push(key.clone());
                    out.push_str(&key);
                    out.push_str(&random_space(g));
                    out.push(':');
                }
                random_json(g, depth - 1, atoms, out);
            }
            if n > 0 && g.chance(0.1) {
                out.push_str(" // last\n");
            }
            out.push_str(&random_space(g));
            out.push(if object { '}' } else { ']' });
        }
    }
    out.push_str(&random_space(g));
}

/// An XML element with attributes, text, comments and CDATA; `atoms` gets every text, CDATA
/// and attribute value as it stands.
fn random_xml(g: &mut Gen, depth: usize, atoms: &mut Vec<String>, out: &mut String) {
    let name = *g.pick(&["a", "item", "x:b", "名前"]);
    out.push('<');
    out.push_str(name);
    if g.chance(0.3) {
        let v = (*g.pick(&["\"1\"", "'a > b'", "\"é😀\"", "\"<q>\""])).to_owned();
        out.push_str(" k=");
        out.push_str(&v);
        atoms.push(v);
    }
    if g.chance(0.05) {
        out.push_str(" xml:space=\"preserve\"");
    }
    if depth == 0 || g.chance(0.2) {
        out.push_str("/>");
        return;
    }
    out.push('>');
    for _ in 0..g.below(4) {
        out.push_str(&random_space(g));
        match g.below(8) {
            0 | 1 => {
                let t = (*g.pick(&["text", " padded ", "é😀", "a &amp; b", "e\u{301}"])).to_owned();
                out.push_str(&t);
                atoms.push(t);
            }
            2 => out.push_str("<!-- a <b> comment -->"),
            3 => {
                let c = (*g.pick(&["<![CDATA[ <raw> ]]>", "<![CDATA[]]>"])).to_owned();
                out.push_str(&c);
                atoms.push(c);
            }
            4 => out.push_str("<?pi do ?>"),
            _ => random_xml(g, depth - 1, atoms, out),
        }
    }
    out.push_str(&random_space(g));
    out.push_str("</");
    out.push_str(name);
    out.push('>');
}

fn format_case(seed: u64) {
    let mut g = Gen::new(seed);
    let indent = *g.pick(&["  ", "    ", "\t"]);
    let le = *g.pick(&["\n", "\r\n", "\r"]);
    let style = |minify| Style {
        indent,
        le,
        base: "",
        minify,
        limit: usize::MAX,
    };
    let run =
        |kind, text: &str, minify| format::reformat(kind, std::iter::once(text), &style(minify));
    let mut atoms = Vec::new();
    let mut text = String::new();
    let kind = if g.chance(0.5) {
        for _ in 0..1 + g.below(3) {
            random_json(&mut g, 4, &mut atoms, &mut text);
        }
        Kind::Json
    } else {
        if g.chance(0.5) {
            text.push_str("<?xml version=\"1.0\"?>");
        }
        random_xml(&mut g, 4, &mut atoms, &mut text);
        Kind::Xml
    };
    let what = format!("seed {seed}, {kind:?}: {text:?}");
    let f = run(kind, &text, false).expect(&what);
    let m = run(kind, &text, true).expect(&what);
    assert_eq!(
        run(kind, &f, true).as_ref(),
        Ok(&m),
        "minify(format): {what}"
    );
    assert_eq!(
        run(kind, &f, false).as_ref(),
        Ok(&f),
        "format(format): {what}"
    );
    assert_eq!(
        run(kind, &m, true).as_ref(),
        Ok(&m),
        "minify(minify): {what}"
    );
    // (format(minify(x)) is format(x) only without comments: a comment stays on the line it
    // stood on, and minifying takes the line breaks away)
    // every string, number, text stands in both results, unchanged and in its order
    for result in [&f, &m] {
        let mut from = 0;
        for a in &atoms {
            let at = result[from..]
                .find(a.as_str())
                .unwrap_or_else(|| panic!("{a:?} is missing in {result:?} – {what}"));
            from += at + a.len();
        }
    }
    // nothing but white space was added or taken away
    let bare = |s: &str| s.chars().filter(|c| !c.is_whitespace()).collect::<String>();
    if kind == Kind::Json {
        assert_eq!(bare(&f), bare(&m), "{what}");
    }
    assert!(m.len() <= text.len() + le.len() * 4, "{what}");

    // anything at all: no panic, and what is accepted keeps the same properties
    let junk = g.document(0.1);
    for kind in [Kind::Json, Kind::Xml] {
        if let (Ok(f), Ok(m)) = (run(kind, &junk, false), run(kind, &junk, true)) {
            assert_eq!(
                run(kind, &f, true).as_ref(),
                Ok(&m),
                "junk {kind:?}: {junk:?}"
            );
            assert_eq!(
                run(kind, &f, false).as_ref(),
                Ok(&f),
                "junk {kind:?}: {junk:?}"
            );
        }
    }
}

#[test]
fn random_json_and_xml_survive_format_and_minify() {
    each_seed(
        "random_json_and_xml_survive_format_and_minify",
        "cases",
        300,
        format_case,
    );
}
