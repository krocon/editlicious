//! Tests of the editor session (design 003).

use super::layout::{LineLayout, next_grapheme, prev_grapheme};
use super::model::{CaseChange, Command, Motion, RunKind, SortMode, SortOptions};
use super::*;

fn session(text: &str) -> Session {
    let mut s = Session::new(Document::from_text(text), 1);
    let mut clip = MemoryClipboard::default();
    s.run(
        Command::Resize {
            lines: 10.0,
            cols: 40.0,
        },
        &mut clip,
    )
    .unwrap();
    s
}

fn run(s: &mut Session, cmd: Command) -> Frame {
    s.run(cmd, &mut MemoryClipboard::default()).unwrap()
}

fn text(s: &Session) -> String {
    s.doc.rope().to_string()
}

fn caret(s: &Session) -> (usize, usize) {
    let h = s.cursors()[0].head;
    (h.line, h.ch)
}

fn put(s: &mut Session, line: usize, ch: usize) {
    s.set_cursors(vec![Cursor::caret(Pos::new(line, ch))]);
}

fn mv(s: &mut Session, to: Motion) {
    run(s, Command::Move { to, select: false });
}

fn typ(s: &mut Session, t: &str) {
    run(s, Command::Type { text: t.into() });
}

// ---------------------------------------------------------------- layout

#[test]
fn layout_tabs_wide_and_combining() {
    let l = LineLayout::new("a\tb日e\u{301}x", 4);
    // a=0, tab 1..4, b=4, 日=5..7, e=7, combining=8 (0 wide), x=8
    assert_eq!(l.cells, vec![0, 1, 4, 5, 7, 8, 8, 9]);
    assert_eq!(l.width(), 9);
    assert_eq!(l.ch_at(0.4), 0);
    assert_eq!(l.ch_at(0.6), 1);
    assert_eq!(l.ch_at(2.0), 1, "first half of the tab");
    assert_eq!(l.ch_at(3.0), 2, "second half of the tab");
    assert_eq!(l.ch_at(5.9), 3, "first half of the wide char");
    assert_eq!(l.ch_at(6.1), 4);
    assert_eq!(l.ch_at(7.6), 6, "never between e and its accent");
    assert_eq!(l.ch_at_or_before(6), 3);
    assert_eq!(l.ch_at_or_before(100), 7);
}

#[test]
fn graphemes() {
    let s = "a👍🏽b"; // thumbs up + skin tone = 2 chars, 1 grapheme
    assert_eq!(next_grapheme(s, 1), Some(3));
    assert_eq!(prev_grapheme(s, 3), Some(1));
    assert_eq!(next_grapheme(s, 4), None);
    assert_eq!(prev_grapheme(s, 0), None);
}

// ---------------------------------------------------------------- motion

#[test]
fn left_right_cross_lines_and_graphemes() {
    let mut s = session("ab\r\n👍🏽c");
    put(&mut s, 0, 2);
    mv(&mut s, Motion::Right);
    assert_eq!(caret(&s), (1, 0));
    mv(&mut s, Motion::Right);
    assert_eq!(
        caret(&s),
        (1, 2),
        "skin tone modifier is part of the grapheme"
    );
    mv(&mut s, Motion::Left);
    assert_eq!(caret(&s), (1, 0));
    mv(&mut s, Motion::Left);
    assert_eq!(caret(&s), (0, 2), "CRLF is one step");
    mv(&mut s, Motion::DocStart);
    mv(&mut s, Motion::Left);
    assert_eq!(caret(&s), (0, 0));
}

#[test]
fn left_right_collapse_selection() {
    let mut s = session("hello");
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 1),
        head: Pos::new(0, 4),
        goal: None,
    }]);
    mv(&mut s, Motion::Left);
    assert_eq!(caret(&s), (0, 1));
    assert!(s.cursors()[0].is_empty());
}

#[test]
fn vertical_moves_keep_the_goal_cell() {
    let mut s = session("abcdef\nab\n\tx\nabcdefgh");
    put(&mut s, 0, 5);
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (1, 2));
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (2, 2), "goal cell 5: tab 0..4, x 4..5");
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (3, 5));
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (3, 8), "down on the last line goes to its end");
    mv(&mut s, Motion::DocStart);
    mv(&mut s, Motion::Right);
    mv(&mut s, Motion::Up);
    assert_eq!(caret(&s), (0, 0), "up on the first line goes to its start");
}

#[test]
fn word_moves() {
    let mut s = session("foo.bar  baz_1(x)\nnext");
    put(&mut s, 0, 0);
    let mut stops = vec![];
    for _ in 0..8 {
        mv(&mut s, Motion::WordRight);
        stops.push(caret(&s));
    }
    assert_eq!(
        stops,
        vec![
            (0, 3),
            (0, 4),
            (0, 7),
            (0, 14),
            (0, 15),
            (0, 16),
            (0, 17),
            (1, 0)
        ]
    );
    let mut back = vec![];
    for _ in 0..4 {
        mv(&mut s, Motion::WordLeft);
        back.push(caret(&s));
    }
    assert_eq!(back, vec![(0, 17), (0, 16), (0, 15), (0, 14)]);
    mv(&mut s, Motion::WordLeft);
    assert_eq!(caret(&s), (0, 9), "skips the spaces, then the word");
}

#[test]
fn smart_line_start_and_end() {
    let mut s = session("    indented");
    put(&mut s, 0, 8);
    mv(&mut s, Motion::LineStart);
    assert_eq!(caret(&s), (0, 4));
    mv(&mut s, Motion::LineStart);
    assert_eq!(caret(&s), (0, 0));
    mv(&mut s, Motion::LineEnd);
    assert_eq!(caret(&s), (0, 12));
}

#[test]
fn page_moves_scroll() {
    let text: String = (0..100).map(|i| format!("line {i}\n")).collect();
    let mut s = session(&text);
    mv(&mut s, Motion::PageDown);
    assert_eq!(caret(&s).0, 9);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.top, 9.0);
    mv(&mut s, Motion::DocEnd);
    let f = run(&mut s, Command::Frame);
    assert_eq!(caret(&s), (100, 0));
    assert_eq!(f.top, 91.0, "last line at the bottom");
}

#[test]
fn select_with_shift_moves() {
    let mut s = session("one two");
    run(
        &mut s,
        Command::Move {
            to: Motion::WordRight,
            select: true,
        },
    );
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.sel_chars, 3);
    assert_eq!(f.lines[0].sel, vec![[0, 3]]);
}

// ---------------------------------------------------------------- typing

#[test]
fn typing_replaces_selection_and_undo_is_one_step() {
    let mut s = session("hello world");
    run(&mut s, Command::SelectAll);
    for c in ["n", "e", "w"] {
        typ(&mut s, c);
    }
    assert_eq!(text(&s), "new");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "hello world");
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.sel_chars, 11, "selection before the edit comes back");
}

#[test]
fn newline_keeps_indentation_and_line_ending() {
    let mut s = session("\tif x {\r\n}");
    put(&mut s, 0, 7);
    run(&mut s, Command::Newline);
    assert_eq!(text(&s), "\tif x {\r\n\t\r\n}");
    assert_eq!(caret(&s), (1, 1));
}

#[test]
fn backspace_and_delete() {
    let mut s = session("ab\ncd");
    put(&mut s, 1, 0);
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "abcd");
    assert_eq!(caret(&s), (0, 2));
    run(&mut s, Command::Delete);
    assert_eq!(text(&s), "abd");
    run(&mut s, Command::DeleteWordLeft);
    assert_eq!(text(&s), "d");
    put(&mut s, 0, 0);
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "d", "nothing before the start");
}

#[test]
fn backspace_removes_a_soft_tab() {
    let mut s = session("x");
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(4),
            insert_spaces: Some(true),
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    put(&mut s, 0, 0);
    run(&mut s, Command::Indent);
    run(&mut s, Command::Indent);
    assert_eq!(text(&s), "        x");
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "    x");
}

#[test]
fn overwrite_mode() {
    let mut s = session("abcd");
    run(&mut s, Command::ToggleOverwrite);
    put(&mut s, 0, 1);
    typ(&mut s, "X");
    typ(&mut s, "Y");
    assert_eq!(text(&s), "aXYd");
    put(&mut s, 0, 4);
    typ(&mut s, "Z");
    assert_eq!(text(&s), "aXYdZ", "appends at the line end");
}

#[test]
fn indent_and_outdent_lines() {
    let mut s = session("a\n\nb\nc");
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(2),
            insert_spaces: Some(true),
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 1),
        head: Pos::new(3, 0),
        goal: None,
    }]);
    run(&mut s, Command::Indent);
    assert_eq!(
        text(&s),
        "  a\n\n  b\nc",
        "empty lines and the line at column 0 stay"
    );
    assert_eq!(s.cursors()[0].anchor, Pos::new(0, 3));
    run(&mut s, Command::Outdent);
    assert_eq!(text(&s), "a\n\nb\nc");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "  a\n\n  b\nc");
}

// ---------------------------------------------------------------- clipboard

#[test]
fn copy_cut_paste() {
    let mut s = session("one\ntwo");
    let mut clip = MemoryClipboard::default();
    put(&mut s, 0, 1);
    s.run(Command::Cut, &mut clip).unwrap();
    assert_eq!(text(&s), "two", "cut without selection takes the line");
    assert_eq!(clip.0.as_deref(), Some("one\n"));
    put(&mut s, 0, 3);
    s.run(Command::Paste, &mut clip).unwrap();
    assert_eq!(text(&s), "twoone\n");
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 0),
        head: Pos::new(0, 3),
        goal: None,
    }]);
    s.run(Command::Copy, &mut clip).unwrap();
    assert_eq!(clip.0.as_deref(), Some("two"));
    let f = s
        .run(Command::Paste, &mut MemoryClipboard::default())
        .unwrap();
    assert_eq!(f.notice.as_deref(), Some("clipboard_empty"));
}

// ---------------------------------------------------------------- mouse

#[test]
fn clicks_words_lines_and_drags() {
    let mut s = session("alpha beta\ngamma");
    run(
        &mut s,
        Command::Click {
            line: 0.5,
            cell: 7.2,
            count: 2,
            extend: false,
            add: false,
        },
    );
    let c = s.cursors()[0];
    assert_eq!((c.anchor, c.head), (Pos::new(0, 6), Pos::new(0, 10)));
    run(
        &mut s,
        Command::Drag {
            line: 0.2,
            cell: 1.0,
            column: false,
        },
    );
    let c = s.cursors()[0];
    assert_eq!((c.start(), c.end()), (Pos::new(0, 0), Pos::new(0, 10)));
    run(
        &mut s,
        Command::Click {
            line: 1.0,
            cell: 2.0,
            count: 3,
            extend: false,
            add: false,
        },
    );
    let c = s.cursors()[0];
    assert_eq!((c.anchor, c.head), (Pos::new(1, 0), Pos::new(1, 5)));
    run(
        &mut s,
        Command::Click {
            line: 0.0,
            cell: 2.4,
            count: 1,
            extend: false,
            add: false,
        },
    );
    run(
        &mut s,
        Command::Click {
            line: 1.0,
            cell: 99.0,
            count: 1,
            extend: true,
            add: false,
        },
    );
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.lines[0].sel, vec![[2, 10]]);
    assert!(f.lines[0].sel_eol);
    assert_eq!(f.lines[1].sel, vec![[0, 5]]);
    // below the last line: end of the document
    run(
        &mut s,
        Command::Click {
            line: 50.0,
            cell: 0.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    assert_eq!(caret(&s), (1, 5));
}

// ---------------------------------------------------------------- frames

#[test]
fn frame_runs_by_kind() {
    let mut s = session("a\tb日本\u{1}é");
    let f = run(&mut s, Command::Frame);
    let kinds: Vec<(usize, RunKind, &str, usize)> = f.lines[0]
        .runs
        .iter()
        .map(|r| (r.cell, r.kind, r.text.as_str(), r.width))
        .collect();
    assert_eq!(
        kinds,
        vec![
            (0, RunKind::Text, "a", 1),
            (1, RunKind::Tab, "", 3),
            (4, RunKind::Text, "b", 1),
            (5, RunKind::Wide, "日本", 4),
            (9, RunKind::Ctrl, "\u{2401}", 1),
            (10, RunKind::Text, "é", 1),
        ]
    );
    assert_eq!(f.lines[0].width, 11);
}

#[test]
fn frame_only_holds_the_visible_window() {
    let line = "x".repeat(5_000);
    let mut s = session(&format!("{line}\n"));
    run(
        &mut s,
        Command::Move {
            to: Motion::LineEnd,
            select: false,
        },
    );
    let f = run(&mut s, Command::Frame);
    let run0 = &f.lines[0].runs[0];
    assert!(run0.text.len() < 100, "only around the visible cells");
    assert!(f.left > 4_900.0);
    assert!(run0.cell <= f.left as usize && run0.cell + run0.width >= 5_000);
    assert_eq!(f.lines[0].width, 5_000);
}

#[test]
fn long_lines_are_windows_and_typing_at_the_end_is_fast() {
    let line = "y".repeat(3_000_000);
    let mut s = session(&line);
    mv(&mut s, Motion::LineEnd);
    assert_eq!(caret(&s), (0, 3_000_000));
    let t = std::time::Instant::now();
    for _ in 0..50 {
        typ(&mut s, "z");
    }
    let f = run(&mut s, Command::Frame);
    assert!(f.lines[0].long);
    assert_eq!(f.lines[0].width, 3_000_050);
    assert_eq!(f.carets[0].cell, 3_000_050);
    assert!(f.lines[0].runs[0].text.ends_with("zzzz"));
    // debug build: generous bound, the release numbers are in docs/architecture.md
    assert!(t.elapsed().as_millis() < 2_000, "{:?}", t.elapsed());
    mv(&mut s, Motion::WordLeft);
    assert_eq!(caret(&s), (0, 0), "one word of 3 M characters");
}

#[test]
fn scrolling_is_clamped() {
    let mut s = session("a\nb\nc");
    let f = run(
        &mut s,
        Command::Scroll {
            lines: 50.0,
            cells: -3.0,
        },
    );
    assert_eq!(f.top, 2.0);
    assert_eq!(f.left, 0.0);
    let f = run(
        &mut s,
        Command::ScrollTo {
            top: Some(-1.0),
            left: None,
        },
    );
    assert_eq!(f.top, 0.0);
}

#[test]
fn several_cursors_type_together_and_merge() {
    let mut s = session("ab\ncd");
    s.set_cursors(vec![
        Cursor::caret(Pos::new(0, 2)),
        Cursor::caret(Pos::new(1, 2)),
        Cursor::caret(Pos::new(1, 2)),
    ]);
    assert_eq!(s.cursors().len(), 2, "duplicates merge");
    typ(&mut s, ";");
    assert_eq!(text(&s), "ab;\ncd;");
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.carets.len(), 2);
}

#[test]
fn detects_indentation() {
    let s = session("fn x() {\n\tlet a;\n\tlet b;\n}");
    let f = s.doc.info(1);
    let _ = f;
    let mut s = s;
    let f = run(&mut s, Command::Frame);
    assert!(!f.insert_spaces);
    let mut s = session("a:\n  b:\n    c\n  d");
    let f = run(&mut s, Command::Frame);
    assert!(f.insert_spaces);
    assert_eq!(f.tab_width, 2);
}

// ---------------------------------------------------------------- search (design 006)

fn query(p: &str) -> crate::search::Query {
    crate::search::Query {
        pattern: p.into(),
        ..Default::default()
    }
}

#[test]
fn find_selects_and_highlights() {
    let mut s = session(
        "one two one
three one",
    );
    let f = run(
        &mut s,
        Command::Find {
            query: query("one"),
            backwards: false,
            incremental: true,
        },
    );
    assert_eq!(f.sel_chars, 3);
    assert_eq!(f.lines[0].marks, vec![[0, 3, 1], [8, 11, 0]]);
    assert_eq!(f.lines[1].marks, vec![[6, 9, 0]]);
    assert!(f.search);
    assert_eq!(f.selection_text.as_deref(), Some("one"));
    let next = Command::Find {
        query: query("one"),
        backwards: false,
        incremental: false,
    };
    run(&mut s, next.clone());
    run(&mut s, next.clone());
    assert_eq!(caret(&s), (1, 9));
    run(&mut s, next);
    assert_eq!(caret(&s), (0, 3), "wraps");
    run(
        &mut s,
        Command::Find {
            query: query("one"),
            backwards: true,
            incremental: false,
        },
    );
    assert_eq!(caret(&s), (1, 9));
    let f = run(&mut s, Command::ClearSearch);
    assert!(f.lines[0].marks.is_empty());
}

#[test]
fn find_reports_no_match_and_bad_patterns() {
    let mut s = session("abc");
    let f = run(
        &mut s,
        Command::Find {
            query: query("zzz"),
            backwards: false,
            incremental: true,
        },
    );
    assert_eq!(f.notice.as_deref(), Some("no_match"));
    let f = run(
        &mut s,
        Command::Find {
            query: crate::search::Query {
                pattern: "[".into(),
                regex: true,
                ..Default::default()
            },
            backwards: false,
            incremental: true,
        },
    );
    assert_eq!(f.notice.as_deref(), Some("invalid_search"));
    assert!(!f.search);
}

#[test]
fn replace_one_and_all() {
    let mut s = session(
        "cat cat
cat",
    );
    let r = |s: &mut Session| {
        run(
            s,
            Command::Replace {
                query: query("cat"),
                replacement: "dog".into(),
            },
        )
    };
    r(&mut s); // selects the first match
    assert_eq!(
        text(&s),
        "cat cat
cat"
    );
    r(&mut s);
    assert_eq!(
        text(&s),
        "dog cat
cat"
    );
    assert_eq!(caret(&s), (0, 7), "next match selected");
    let f = run(
        &mut s,
        Command::ReplaceAll {
            query: crate::search::Query {
                pattern: "(c)at".into(),
                regex: true,
                ..Default::default()
            },
            replacement: "${1}ow".into(),
        },
    );
    assert_eq!(
        text(&s),
        "dog cow
cow"
    );
    assert_eq!(f.notice.as_deref(), Some("replaced:2"));
    run(&mut s, Command::Undo);
    assert_eq!(
        text(&s),
        "dog cat
cat",
        "one undo step"
    );
}

#[test]
fn find_far_away_centres_the_match() {
    let mut text: String = (0..200).map(|i| format!("line {i}\n")).collect();
    text.push_str("target\n");
    let mut s = session(&text);
    let f = run(
        &mut s,
        Command::Find {
            query: query("target"),
            backwards: false,
            incremental: true,
        },
    );
    assert_eq!(caret(&s), (200, 6));
    assert_eq!(f.top, 195.0, "middle of 10 rows");
}

// ---------------------------------------------------------------- design 007

#[test]
fn sort_selection_or_document() {
    let mut s = session("b10\nb9\na\n");
    let opts = SortOptions::default();
    run(&mut s, Command::SortLines { options: opts });
    assert_eq!(text(&s), "a\nb9\nb10\n", "final empty line stays last");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "b10\nb9\na\n");
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 1),
        head: Pos::new(1, 1),
        goal: None,
    }]);
    run(
        &mut s,
        Command::SortLines {
            options: SortOptions {
                descending: true,
                mode: SortMode::Text,
                ..Default::default()
            },
        },
    );
    assert_eq!(text(&s), "b9\nb10\na\n");
}

#[test]
fn case_of_selection_and_word() {
    let mut s = session("hello world");
    put(&mut s, 0, 2);
    run(
        &mut s,
        Command::ChangeCase {
            to: CaseChange::Toggle,
        },
    );
    assert_eq!(text(&s), "HELLO world");
    run(&mut s, Command::SelectAll);
    run(
        &mut s,
        Command::ChangeCase {
            to: CaseChange::Title,
        },
    );
    assert_eq!(text(&s), "Hello World");
}

#[test]
fn duplicate_move_delete_join_lines() {
    let mut s = session("one\ntwo\nthree");
    put(&mut s, 1, 1);
    run(&mut s, Command::DuplicateLines);
    assert_eq!(text(&s), "one\ntwo\ntwo\nthree");
    assert_eq!(caret(&s), (2, 1));
    run(&mut s, Command::MoveLines { up: true });
    run(&mut s, Command::MoveLines { up: true });
    assert_eq!(text(&s), "two\none\ntwo\nthree");
    assert_eq!(caret(&s), (0, 1));
    run(&mut s, Command::MoveLines { up: true });
    assert_eq!(text(&s), "two\none\ntwo\nthree", "nothing above");
    put(&mut s, 3, 0);
    run(&mut s, Command::MoveLines { up: false });
    assert_eq!(text(&s), "two\none\ntwo\nthree", "nothing below");
    run(&mut s, Command::DeleteLines);
    assert_eq!(text(&s), "two\none\ntwo");
    put(&mut s, 0, 0);
    run(&mut s, Command::DeleteLines);
    assert_eq!(text(&s), "one\ntwo");
    run(&mut s, Command::JoinLines);
    assert_eq!(text(&s), "one two");
    assert_eq!(caret(&s), (0, 3));
}

#[test]
fn whitespace_commands() {
    let mut s = session("a  \n\tb\t\n    c");
    let f = run(&mut s, Command::TrimTrailingWhitespace);
    assert_eq!(text(&s), "a\n\tb\n    c");
    assert_eq!(f.notice.as_deref(), Some("trimmed:2"));
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(4),
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    run(&mut s, Command::ConvertIndentation { spaces: true });
    assert_eq!(text(&s), "a\n    b\n    c");
    run(&mut s, Command::ConvertIndentation { spaces: false });
    assert_eq!(text(&s), "a\n\tb\n\tc");
}

#[test]
fn column_selection_types_on_every_line() {
    let mut s = session("abcd\nab\nabcd");
    put(&mut s, 0, 1);
    run(&mut s, Command::BlockMove { dx: 0, dy: 2 });
    let f = run(&mut s, Command::BlockMove { dx: 2, dy: 0 });
    assert_eq!(f.carets.len(), 3);
    assert_eq!(f.lines[1].sel, vec![[1, 2]], "short line: up to its end");
    typ(&mut s, "X");
    assert_eq!(text(&s), "aXd\naX\naXd");
    // the cursors stay after typing; Escape goes back to one
    let f = run(&mut s, Command::Frame);
    assert!(f.multi);
    run(&mut s, Command::SingleCursor);
    assert_eq!(s.cursors().len(), 1);
}

#[test]
fn alt_drag_and_alt_click() {
    let mut s = session("aaaa\nbbbb\ncccc");
    run(
        &mut s,
        Command::Click {
            line: 0.2,
            cell: 1.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    run(
        &mut s,
        Command::Drag {
            line: 2.3,
            cell: 3.0,
            column: true,
        },
    );
    assert_eq!(s.cursors().len(), 3);
    assert_eq!(s.cursors()[2].head, Pos::new(2, 3));
    run(
        &mut s,
        Command::Click {
            line: 0.0,
            cell: 0.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    run(
        &mut s,
        Command::Click {
            line: 2.0,
            cell: 4.0,
            count: 1,
            extend: false,
            add: true,
        },
    );
    typ(&mut s, "!");
    assert_eq!(text(&s), "!aaaa\nbbbb\ncccc!");
}

#[test]
fn next_occurrence_adds_cursors() {
    let mut s = session("foo bar foo foo");
    put(&mut s, 0, 1);
    run(&mut s, Command::AddNextOccurrence);
    assert_eq!(s.cursors()[0].end(), Pos::new(0, 3), "word selected first");
    run(&mut s, Command::AddNextOccurrence);
    run(&mut s, Command::AddNextOccurrence);
    assert_eq!(s.cursors().len(), 3);
    let f = run(&mut s, Command::AddNextOccurrence);
    assert_eq!(f.notice.as_deref(), Some("no_more_matches"));
    typ(&mut s, "baz");
    assert_eq!(text(&s), "baz bar baz baz");
}

#[test]
fn paste_one_line_per_cursor() {
    let mut s = session("a\nb");
    s.set_cursors(vec![
        Cursor::caret(Pos::new(0, 1)),
        Cursor::caret(Pos::new(1, 1)),
    ]);
    let mut clip = MemoryClipboard(Some("1\n2\n".into()));
    s.run(Command::Paste, &mut clip).unwrap();
    assert_eq!(text(&s), "a1\nb2");
}

#[test]
fn markers_colour_words() {
    let mut s = session("let x = x + xx;");
    put(&mut s, 0, 4);
    let f = run(&mut s, Command::ToggleMarker);
    assert_eq!(
        f.lines[0].markers,
        vec![[4, 5, 0], [8, 9, 0]],
        "whole words only"
    );
    put(&mut s, 0, 0);
    let f = run(&mut s, Command::ToggleMarker);
    assert_eq!(f.lines[0].markers.len(), 3);
    assert_eq!(f.lines[0].markers[2], [0, 3, 1]);
    put(&mut s, 0, 4);
    let f = run(&mut s, Command::ToggleMarker);
    assert_eq!(f.lines[0].markers, vec![[0, 3, 1]], "again = unmark");
    let f = run(&mut s, Command::ClearMarkers);
    assert!(f.lines[0].markers.is_empty());
}

// ---------------------------------------------------------------- highlighting (design 008)

#[test]
fn frames_carry_styles_by_language() {
    let mut s = session("// hi\nlet x = 1;");
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.language, None, "no path, plain first line");
    let f = run(
        &mut s,
        Command::SetLanguage {
            name: Some("Rust".into()),
        },
    );
    assert_eq!(f.language.as_deref(), Some("Rust"));
    assert_eq!(f.lines[0].runs[0].style, 1, "comment");
    assert!(
        f.lines[1]
            .runs
            .iter()
            .any(|r| r.style == 4 && r.text == "1")
    );
    // typing invalidates from the changed line on
    put(&mut s, 0, 0);
    typ(&mut s, "x");
    let f = run(&mut s, Command::Frame);
    assert_eq!(
        f.lines[0]
            .runs
            .iter()
            .map(|r| r.text.as_str())
            .collect::<String>(),
        "x// hi"
    );
    let f = run(&mut s, Command::SetLanguage { name: None });
    assert!(f.lines[1].runs.iter().all(|r| r.style == 0));
}

/// `cargo test -p ed-core --release -- --ignored --nocapture measure_` (design 008).
#[test]
#[ignore]
fn measure_highlighting() {
    use std::time::Instant;
    let code = "fn main() {\n    let s = \"text\"; // comment\n    println!(\"{}\", s + 42);\n}\n";
    let mut s = session(&code.repeat(25_000)); // 100 000 lines
    run(
        &mut s,
        Command::SetLanguage {
            name: Some("Rust".into()),
        },
    );
    run(
        &mut s,
        Command::Resize {
            lines: 50.0,
            cols: 120.0,
        },
    );
    let t = Instant::now();
    run(&mut s, Command::Frame);
    println!("first frame: {:?}", t.elapsed());
    put(&mut s, 2_000, 4);
    let t = Instant::now();
    typ(&mut s, "x");
    println!("first keystroke at line 2000 (catch up): {:?}", t.elapsed());
    let t = Instant::now();
    for _ in 0..20 {
        typ(&mut s, "x");
    }
    println!("20 keystrokes with highlighting: {:?}", t.elapsed());
    mv(&mut s, Motion::DocEnd);
    let t = Instant::now();
    let f = run(&mut s, Command::Frame);
    println!(
        "frame at the end (approx {}): {:?}",
        f.approx_highlight,
        t.elapsed()
    );
}

#[test]
fn configure_detect_follows_the_file() {
    // indented with two spaces: the file wins over the setting
    let mut s = session("a\n  b\n    c\n");
    let f = run(
        &mut s,
        Command::Configure {
            tab_width: Some(8),
            insert_spaces: Some(false),
            detect: true,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    assert!(f.insert_spaces);
    assert_eq!(f.tab_width, 2);
    // not indented: the settings stay
    let mut s = session("a\nb\n");
    let f = run(
        &mut s,
        Command::Configure {
            tab_width: Some(8),
            insert_spaces: Some(false),
            detect: true,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    assert!(!f.insert_spaces);
    assert_eq!(f.tab_width, 8);
    // tabs: tabs, width from the setting
    let mut s = session("a\n\tb\n");
    let f = run(
        &mut s,
        Command::Configure {
            tab_width: Some(3),
            insert_spaces: Some(true),
            detect: true,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    assert!(!f.insert_spaces);
    assert_eq!(f.tab_width, 3);
}

#[test]
fn frame_lines_carry_their_indentation() {
    let mut s = session("a\n    b\n\n\tc\n  \n");
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(4),
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    let f = run(&mut s, Command::Frame);
    let ind: Vec<usize> = f.lines.iter().map(|l| l.indent).collect();
    // blank lines take the indentation of the line above
    assert_eq!(ind, vec![0, 4, 4, 4, 4, 4]);
}

// ---------------------------------------------------------------- soft wrap (design 010 E4)

fn wrapped(text: &str, lines: f64, cols: f64) -> Session {
    let mut s = session(text);
    run(&mut s, Command::Resize { lines, cols });
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(4),
            insert_spaces: None,
            detect: false,
            wrap: Some(true),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    s
}

#[test]
fn wrap_splits_lines_into_rows() {
    // view 11 cells → rows of 10
    let mut s = wrapped("aaaa bbbb cccc dddd\nshort\n", 10.0, 11.0);
    let f = run(&mut s, Command::Frame);
    assert!(f.wrap);
    assert_eq!(f.lines[0].wraps, vec![10]);
    assert_eq!(f.lines[0].row, 0.0);
    assert_eq!(f.lines[1].row, 2.0);
    // runs never cross a row start
    for r in &f.lines[0].runs {
        assert!(!(r.cell < 10 && r.cell + r.width > 10), "{r:?}");
    }
    // the caret at the end of the first line is on its second row
    put(&mut s, 0, 19);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.caret_xy[0].row, 1.0);
    assert_eq!(f.caret_xy[0].x, 9);
    assert_eq!(f.left, 0.0);
}

#[test]
fn wrap_moves_by_rows() {
    let mut s = wrapped("aaaa bbbb cccc dddd\nxy\n", 10.0, 11.0);
    put(&mut s, 0, 2);
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (0, 12)); // second row, same x
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s), (1, 2));
    mv(&mut s, Motion::Up);
    assert_eq!(caret(&s), (0, 12));
    mv(&mut s, Motion::Up);
    assert_eq!(caret(&s), (0, 2));
    // the goal stays before the row break
    put(&mut s, 1, 2);
    run(
        &mut s,
        Command::Move {
            to: Motion::LineEnd,
            select: false,
        },
    );
    put(&mut s, 0, 9); // "aaaa bbbb |" end of first row (break after the space at 10)
    mv(&mut s, Motion::Down);
    assert_eq!(caret(&s).0, 0);
}

#[test]
fn wrap_scrolls_and_clicks_by_rows() {
    // 30 lines of 3 rows each, view of 5 rows
    let line = "aaaaaaaa bbbbbbbb cccccccc";
    let text = vec![line; 30].join("\n");
    let mut s = wrapped(&text, 5.0, 11.0);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.lines[0].wraps.len(), 2);
    run(
        &mut s,
        Command::Scroll {
            lines: 4.0,
            cells: 0.0,
        },
    );
    let f = run(&mut s, Command::Frame);
    // 4 rows down: line 1, second row
    assert_eq!(f.first_line, 1);
    assert_eq!(f.lines[0].row, -1.0);
    // a click on view row 0 is line 1, row 1
    let top = f.top;
    run(
        &mut s,
        Command::Click {
            line: top,
            cell: 2.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    assert_eq!(caret(&s), (1, 11));
    // the caret far below: reveal scrolls by rows, the caret ends on the last view row
    put(&mut s, 20, 0);
    run(
        &mut s,
        Command::Move {
            to: Motion::Right,
            select: false,
        },
    );
    let f = run(&mut s, Command::Frame);
    let xy = f.caret_xy[f.primary];
    assert!(xy.row >= 0.0 && xy.row < 5.0, "{xy:?}");
    // page down moves the caret by rows too
    put(&mut s, 0, 0);
    run(
        &mut s,
        Command::ScrollTo {
            top: Some(0.0),
            left: None,
        },
    );
    mv(&mut s, Motion::PageDown);
    assert_eq!(caret(&s), (1, 9)); // 4 rows down
    // wrap off again: one row per line
    run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: Some(false),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    let f = run(&mut s, Command::Frame);
    assert!(f.lines.iter().all(|l| l.wraps.is_empty()));
}

#[test]
fn wrap_leaves_long_lines_alone() {
    let long = "x".repeat(crate::document::FULL_LINE_LIMIT + 5);
    let mut s = wrapped(&format!("{long}\nab\n"), 10.0, 11.0);
    let f = run(&mut s, Command::Frame);
    assert!(f.lines[0].long);
    assert!(f.lines[0].wraps.is_empty());
    assert_eq!(f.lines[1].row, 1.0);
}

// ---------------------------------------------------------------- line endings, HTML (design 010)

#[test]
fn line_endings_convert_in_one_undo_step() {
    let mut s = session("a\r\nb\nc\rd");
    put(&mut s, 2, 1);
    let f = run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Crlf,
        },
    );
    assert_eq!(text(&s), "a\r\nb\r\nc\r\nd");
    assert_eq!(caret(&s), (2, 1));
    assert!(f.info.dirty);
    assert!(!f.info.mixed_line_endings);
    // new lines follow
    typ(&mut s, "x");
    run(&mut s, Command::Newline);
    assert!(text(&s).contains("cx\r\n"));
    run(&mut s, Command::Undo);
    run(&mut s, Command::Undo);
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "a\r\nb\nc\rd");
    // lone CRs anywhere, also at the very end and twice in a row
    let mut s = session("a\r\rb\r");
    run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Lf,
        },
    );
    assert_eq!(text(&s), "a\n\nb\n");
    // nothing to do: still fine
    let mut s = session("a\nb");
    run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Lf,
        },
    );
    assert!(!s.doc.dirty());
}

#[derive(Default)]
struct HtmlClip {
    html: Option<String>,
    text: Option<String>,
}

impl Clipboard for HtmlClip {
    fn get(&mut self) -> Option<String> {
        self.text.clone()
    }
    fn set(&mut self, text: String) -> bool {
        self.text = Some(text);
        true
    }
    fn set_html(&mut self, html: String, alt: String) -> bool {
        self.html = Some(html);
        self.text = Some(alt);
        true
    }
}

#[test]
fn copy_as_html_with_styles_and_line_numbers() {
    let mut s = Session::new(
        Document::from_text("fn main() {\n    let a = \"<x>\";\n}\n"),
        1,
    );
    let mut clip = HtmlClip::default();
    s.run(
        Command::SetLanguage {
            name: Some("Rust".into()),
        },
        &mut clip,
    )
    .unwrap();
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 0),
        head: Pos::new(2, 0),
        goal: None,
    }]);
    let styles: Vec<String> = (0..30).map(|i| format!("color:#{i:06}")).collect();
    s.run(
        Command::CopyHtml {
            line_numbers: true,
            styles,
            base: "color:black;background:white".into(),
            gutter: "color:gray".into(),
            markers: vec![],
            background: String::new(),
        },
        &mut clip,
    )
    .unwrap();
    let html = clip.html.unwrap();
    assert!(html.starts_with("<pre style=\"color:black;background:white;tab-size:4"));
    assert!(html.contains("&quot;&lt;x&gt;&quot;"), "{html}");
    assert!(html.contains("<span style=\"color:gray;user-select:none\">1 </span>"));
    assert!(html.contains("<span style=\"color:#"), "styled: {html}");
    // two lines (the end at the start of line 3 does not count)
    assert_eq!(html.matches("user-select:none").count(), 2);
    assert_eq!(clip.text.unwrap(), "fn main() {\n    let a = \"<x>\";");
}

#[test]
#[ignore]
fn measure_wrap_and_line_endings() {
    use std::time::Instant;
    let line = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ";
    let text = format!("{}\n", line.repeat(3)).repeat(1_000_000); // 1M lines, ~240 MB? no: 237 chars × 1M
    let mut s = session(&text);
    run(
        &mut s,
        Command::Resize {
            lines: 50.0,
            cols: 100.0,
        },
    );
    run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: Some(true),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    let t = Instant::now();
    run(&mut s, Command::Frame);
    println!("wrapped frame: {:?}", t.elapsed());
    let t = Instant::now();
    for _ in 0..50 {
        run(
            &mut s,
            Command::Scroll {
                lines: 3.0,
                cells: 0.0,
            },
        );
    }
    println!("50 wrapped scroll steps: {:?}", t.elapsed());
    let t = Instant::now();
    run(
        &mut s,
        Command::Move {
            to: Motion::DocEnd,
            select: false,
        },
    );
    println!("jump to the end (wrapped): {:?}", t.elapsed());
    let t = Instant::now();
    run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Crlf,
        },
    );
    println!("1M line breaks to CRLF: {:?}", t.elapsed());
    let t = Instant::now();
    run(&mut s, Command::Undo);
    println!("undo of it: {:?}", t.elapsed());
}

#[test]
fn wrap_width_follows_the_view() {
    // configured before the first resize (default view): later frames use the real width
    let mut s = Session::new(Document::from_text(&"word ".repeat(100)), 1);
    let mut clip = MemoryClipboard::default();
    s.run(
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: Some(true),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
        &mut clip,
    )
    .unwrap();
    let f = s
        .run(
            Command::Resize {
                lines: 10.0,
                cols: 41.0,
            },
            &mut clip,
        )
        .unwrap();
    assert!(f.max_width <= 40, "{}", f.max_width);
    assert_eq!(f.lines[0].wraps[0], 40);
}

#[test]
fn line_ending_conversion_undoes_and_redoes_compactly() {
    let orig = "a\r\nb\nc\rd\r\re\n";
    let mut s = session(orig);
    assert!(s.doc.mixed_line_endings);
    run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Lf,
        },
    );
    assert_eq!(text(&s), "a\nb\nc\nd\n\ne\n");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), orig);
    assert!(s.doc.mixed_line_endings);
    assert!(!s.doc.dirty());
    run(&mut s, Command::Redo);
    assert_eq!(text(&s), "a\nb\nc\nd\n\ne\n");
    assert_eq!(s.doc.line_ending, crate::document::model::LineEnding::Lf);
    assert!(s.doc.dirty());
}

// ---------------------------------------------------------------- review fixes (design 013)

fn rq(p: &str) -> crate::search::Query {
    crate::search::Query {
        pattern: p.into(),
        regex: true,
        ..Default::default()
    }
}

#[test]
fn regex_groups_are_taken_in_context() {
    let mut s = session("ab cd");
    run(
        &mut s,
        Command::ReplaceAll {
            query: rq(r"\B(\w)"),
            replacement: "<$1>".into(),
        },
    );
    assert_eq!(text(&s), "a<b> c<d>");
    let mut s = session("ab cd");
    put(&mut s, 0, 0);
    run(
        &mut s,
        Command::Find {
            query: rq(r"\B(\w)"),
            backwards: false,
            incremental: false,
        },
    );
    run(
        &mut s,
        Command::Replace {
            query: rq(r"\B(\w)"),
            replacement: "[$1]".into(),
        },
    );
    assert_eq!(text(&s), "a[b] cd");
}

#[test]
fn replace_all_can_cut_into_crlf() {
    let mut s = session("a\r\nb\r\nc");
    run(
        &mut s,
        Command::ReplaceAll {
            query: rq(r"\r"),
            replacement: String::new(),
        },
    );
    assert_eq!(text(&s), "a\nb\nc");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "a\r\nb\r\nc");
}

/// Design 018: colour values in the frame, the column that stays, converting under the caret.
#[test]
fn colour_swatches_and_converting() {
    let mut s = session("plain\nbg=\"ffffff00\" x\na { color: #2f98e1; }");
    let f = run(&mut s, Command::Frame);
    assert!(f.lines[0].colors.is_empty());
    assert_eq!(f.lines[1].colors, vec![[4, 12, 0xffff00ff]]);
    assert_eq!(f.lines[2].colors, vec![[11, 18, 0x2f98e1ff]]);
    assert!(f.color_column);
    assert_eq!(f.caret_color, None);
    put(&mut s, 2, 14);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.caret_color.as_deref(), Some("#2f98e1"));
    run(&mut s, Command::ConvertColor);
    assert_eq!(
        text(&s).lines().nth(2),
        Some("a { color: rgb(47, 152, 225); }")
    );
    run(&mut s, Command::ConvertColor);
    assert!(text(&s).contains("hsl(205, 75%, 53%)"));
    run(&mut s, Command::Undo);
    assert!(text(&s).contains("rgb(47, 152, 225)"));
    // nothing under the caret
    put(&mut s, 0, 1);
    assert_eq!(
        run(&mut s, Command::ConvertColor).notice.as_deref(),
        Some("no_color")
    );
    // switched off: no colours, no column
    let f = run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: Some(false),
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    assert!(f.lines.iter().all(|l| l.colors.is_empty()));
    assert!(!f.color_column);
}

/// Measures the colour scan of a full screen (ignored; `measure_` in the release run).
#[test]
#[ignore]
fn measure_colours_per_frame() {
    let line = r#"  .a { color: #2f98e1; background: rgba(0, 0, 0, 0.5); border: 1px solid hsl(10, 50%, 50%) }"#;
    let text = vec![line; 10_000].join("\n");
    let mut s = session(&text);
    run(
        &mut s,
        Command::Resize {
            lines: 100.0,
            cols: 200.0,
        },
    );
    let t = web_time::Instant::now();
    for i in 0..100 {
        s.run(
            Command::ScrollTo {
                top: Some(i as f64 * 50.0),
                left: None,
            },
            &mut MemoryClipboard::default(),
        )
        .unwrap();
    }
    let per = t.elapsed() / 100;
    let mut off = session(&text);
    run(
        &mut off,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: Some(false),
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    run(
        &mut off,
        Command::Resize {
            lines: 100.0,
            cols: 200.0,
        },
    );
    let t = web_time::Instant::now();
    for i in 0..100 {
        off.run(
            Command::ScrollTo {
                top: Some(i as f64 * 50.0),
                left: None,
            },
            &mut MemoryClipboard::default(),
        )
        .unwrap();
    }
    println!(
        "frame of 100 lines with 300 colours: {per:?} (without colours {:?})",
        t.elapsed() / 100
    );
}

// ---------------------------------------------------------------- progressive double click (018a)

/// A double click like the browser sends it: a click (detail 1), then detail 2.
fn dbl(s: &mut Session, line: usize, cell: usize) -> String {
    for count in [1, 2] {
        run(
            s,
            Command::Click {
                line: line as f64,
                cell: cell as f64 + 0.2,
                count,
                extend: false,
                add: false,
            },
        );
    }
    sel_text(s)
}

fn sel_text(s: &Session) -> String {
    let c = s.primary();
    s.doc.text(c.start(), c.end()).unwrap()
}

#[test]
fn repeated_double_clicks_grow_step_by_step_and_start_over() {
    let mut s = session("let x = user_profile_name;\nnext");
    // every step, then the line, then the paragraph, then the word again
    let got: Vec<String> = (0..7).map(|_| dbl(&mut s, 0, 15)).collect();
    assert_eq!(
        got,
        [
            "profile",
            "user_profile",
            "user_profile_name",
            "user_profile_name;",
            "= user_profile_name;",
            "x = user_profile_name;",
            "let x = user_profile_name;",
        ]
    );
    assert_eq!(dbl(&mut s, 0, 15), "let x = user_profile_name;\nnext");
    assert_eq!(
        dbl(&mut s, 0, 15),
        "profile",
        "after the largest: the word again"
    );
}

#[test]
fn start_middle_and_end_of_a_token_and_slow_repeats() {
    for cell in [4, 7, 10] {
        let mut s = session("com.example.service");
        assert_eq!(dbl(&mut s, 0, cell), "example");
        // slow: a click between the double clicks keeps the sequence as long as it is inside
        run(
            &mut s,
            Command::Click {
                line: 0.0,
                cell: 9.0,
                count: 1,
                extend: false,
                add: false,
            },
        );
        assert_eq!(dbl(&mut s, 0, cell), "com.example", "cell {cell}");
        assert_eq!(dbl(&mut s, 0, cell), "com.example.service");
    }
}

#[test]
fn another_place_or_any_other_action_starts_with_the_word() {
    let mut s = session("my-component-name other_thing");
    assert_eq!(dbl(&mut s, 0, 4), "component");
    assert_eq!(dbl(&mut s, 0, 4), "my-component");
    // another place
    assert_eq!(dbl(&mut s, 0, 26), "thing");
    // a cursor move in between
    assert_eq!(dbl(&mut s, 0, 26), "other_thing");
    mv(&mut s, Motion::Left);
    assert_eq!(dbl(&mut s, 0, 26), "thing");
    // typing (a text change) in between
    assert_eq!(dbl(&mut s, 0, 4), "component");
    run(
        &mut s,
        Command::Move {
            to: Motion::DocEnd,
            select: false,
        },
    );
    typ(&mut s, "!");
    assert_eq!(dbl(&mut s, 0, 4), "component");
    // a change of the text by undo also starts over
    assert_eq!(dbl(&mut s, 0, 4), "my-component");
    run(&mut s, Command::Undo);
    assert_eq!(dbl(&mut s, 0, 4), "component");
    // a triple click still takes the line
    run(
        &mut s,
        Command::Click {
            line: 0.0,
            cell: 4.0,
            count: 3,
            extend: false,
            add: false,
        },
    );
    assert_eq!(sel_text(&s), "my-component-name other_thing");
}

#[test]
fn double_clicks_with_umlauts_emoji_and_wide_characters() {
    let mut s = session("Straße: Königs_straße 🙂中文_x");
    // cells: wide characters take two
    assert_eq!(dbl(&mut s, 0, 10), "Königs");
    assert_eq!(dbl(&mut s, 0, 10), "Königs_straße");
    let mut s = session("Straße: Königs_straße 🙂中文_x");
    assert_eq!(dbl(&mut s, 0, 24), "🙂中文");
    assert_eq!(dbl(&mut s, 0, 24), "🙂中文_x");
}

#[test]
fn custom_weights_from_the_settings() {
    let mut s = session("a.b_c");
    let mut w = std::collections::HashMap::new();
    w.insert(".".to_string(), 1.0);
    w.insert("_".to_string(), 3.5);
    run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: Some(w),
            math: None,
            words: None,
        },
    );
    assert_eq!(dbl(&mut s, 0, 0), "a");
    assert_eq!(dbl(&mut s, 0, 0), "a.b");
    assert_eq!(dbl(&mut s, 0, 0), "a.b_c");
}

// ---------------------------------------------------------------- markers (design 019)

fn html_of(s: &mut Session, markers: Vec<String>, bg: &str) -> String {
    #[derive(Default)]
    struct Clip(Option<String>);
    impl Clipboard for Clip {
        fn get(&mut self) -> Option<String> {
            None
        }
        fn set(&mut self, _: String) -> bool {
            true
        }
        fn set_html(&mut self, html: String, _: String) -> bool {
            self.0 = Some(html);
            true
        }
    }
    let mut clip = Clip::default();
    s.run(
        Command::CopyHtml {
            line_numbers: false,
            styles: vec![],
            base: "color:#222".into(),
            gutter: String::new(),
            markers,
            background: bg.into(),
        },
        &mut clip,
    )
    .unwrap();
    clip.0.unwrap()
}

#[test]
fn copy_as_html_keeps_markers_in_solid_colours() {
    let mut s = session("let row = col + row;\nrow");
    put(&mut s, 0, 5);
    run(&mut s, Command::SetMarker { colour: 6 }); // row: yellow
    put(&mut s, 0, 11);
    run(&mut s, Command::SetMarker { colour: 1 }); // col: blue
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 0),
        head: Pos::new(1, 3),
        goal: None,
    }]);
    let mut markers = vec!["rgb(0 0 0 / 0%)".to_string(); 10];
    markers[6] = "rgba(230, 200, 0, 0.34)".into();
    markers[1] = "rgb(54 162 235 / 30%)".into();
    let html = html_of(&mut s, markers, "rgb(251, 250, 247)");
    // 230*0.34 + 251*0.66 = 243.9 → f4; 200*.34+250*.66 = 233 → e9; 0*.34+247*.66=163 → a3
    assert!(html.contains("background-color:#f4e9a3"), "{html}");
    assert_eq!(
        html.matches("background-color:#f4e9a3").count(),
        3,
        "row ×3: {html}"
    );
    assert!(html.contains("background-color:#c0dff3"), "col: {html}");
    assert!(
        html.starts_with("<pre style=\"color:#222;background-color:#fbfaf7"),
        "{html}"
    );
    // without marker colours: as before
    let plain = html_of(&mut s, vec![], "");
    assert!(!plain.contains("background-color"), "{plain}");
}

#[test]
fn fixed_colours_steps_and_restore() {
    let mut s = session("a row b\nrow\nx row");
    put(&mut s, 0, 3);
    run(&mut s, Command::SetMarker { colour: 4 });
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.marker_words[4].as_deref(), Some("row"));
    assert_eq!(f.caret_marker, Some(4));
    // the same word in another colour moves
    run(&mut s, Command::SetMarker { colour: 2 });
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.marker_words[2].as_deref(), Some("row"));
    assert_eq!(f.marker_words[4], None);
    // next / previous occurrence, wrapping
    run(&mut s, Command::MarkerStep { backwards: false });
    assert_eq!(sel_text(&s), "row");
    assert_eq!(s.primary().start(), Pos::new(1, 0));
    run(&mut s, Command::MarkerStep { backwards: false });
    assert_eq!(s.primary().start(), Pos::new(2, 2));
    run(&mut s, Command::MarkerStep { backwards: false });
    assert_eq!(s.primary().start(), Pos::new(0, 2));
    run(&mut s, Command::MarkerStep { backwards: true });
    assert_eq!(s.primary().start(), Pos::new(2, 2));
    // not on a marker
    put(&mut s, 0, 0);
    assert_eq!(
        run(&mut s, Command::MarkerStep { backwards: false })
            .notice
            .as_deref(),
        Some("no_marker")
    );
    // a selection (not a whole word) can be marked
    s.set_cursors(vec![Cursor {
        anchor: Pos::new(0, 1),
        head: Pos::new(0, 4),
        goal: None,
    }]);
    run(&mut s, Command::ToggleMarker);
    let f = run(&mut s, Command::Frame);
    assert!(f.marker_words.iter().any(|w| w.as_deref() == Some(" ro")));
    // restore in another session
    let mut t = session("a row b\nrow\nx row");
    run(
        &mut t,
        Command::SetMarkers {
            words: f.marker_words.clone(),
        },
    );
    let g = run(&mut t, Command::Frame);
    let mut want = f.marker_words.clone();
    while want.last() == Some(&None) {
        want.pop();
    }
    assert_eq!(g.marker_words, want);
    assert!(!g.lines[1].markers.is_empty());
}

#[test]
fn whitespace_is_not_marked() {
    let mut s = session("a   b");
    put(&mut s, 0, 2);
    run(&mut s, Command::ToggleMarker);
    run(&mut s, Command::SetMarker { colour: 3 });
    let f = run(&mut s, Command::Frame);
    assert!(f.marker_words.iter().all(Option::is_none));
}

// ---------------------------------------------------------------- arithmetic (prompt 020)

#[test]
fn math_hint_at_the_caret() {
    let mut s = session("x = 3\n");
    put(&mut s, 1, 0);
    typ(&mut s, "255/8");
    let f = run(&mut s, Command::Frame);
    let h = f.hint.expect("hint");
    assert_eq!((h.line, h.cell, h.expr.as_str()), (1, 0, "255 / 8"));
    assert_eq!(h.result.as_deref(), Some("31.875"));
    assert!(f.completion.is_none());
    // variables of the lines above
    typ(&mut s, " + 2x");
    let h = run(&mut s, Command::Frame).hint.unwrap();
    assert_eq!(h.result.as_deref(), Some("37.875"));
    // too large: ∞; division by zero: "not defined"
    let mut z = session("");
    typ(&mut z, "fac(171)+1");
    assert_eq!(
        run(&mut z, Command::Frame).hint.unwrap().result.as_deref(),
        Some("∞")
    );
    let mut z = session("");
    typ(&mut z, "1/0");
    assert_eq!(run(&mut z, Command::Frame).hint.unwrap().result, None);
    // no hint for data
    let mut d = session("");
    typ(&mut d, "2026-10-26");
    assert!(run(&mut d, Command::Frame).hint.is_none());
}

#[test]
fn equals_offers_the_result_and_taking_it_is_one_undo_step() {
    let mut s = session("");
    typ(&mut s, "(1+2)*3=");
    let f = run(&mut s, Command::Frame);
    let c = f.completion.expect("suggestions after =");
    assert_eq!(c.items[0].label, "9");
    assert!(f.hint.is_none(), "the list replaces the hint");
    run(&mut s, Command::ApplyCompletion { index: 0 });
    assert_eq!(text(&s), "(1+2)*3=9");
    assert_eq!(caret(&s), (0, 9));
    assert!(run(&mut s, Command::Frame).completion.is_none());
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "(1+2)*3=");
    // 2^3^2 = 512; typing on closes the list
    let mut s = session("");
    typ(&mut s, "2^3^2=");
    assert_eq!(
        run(&mut s, Command::Frame).completion.unwrap().items[0].label,
        "512"
    );
    typ(&mut s, " ");
    assert!(run(&mut s, Command::Frame).completion.is_none());
    // replace the expression by its result
    let mut s = session("");
    typ(&mut s, "255/8=");
    let items = run(&mut s, Command::Frame).completion.unwrap().items;
    let i = items.iter().position(|i| i.kind == "replace").unwrap();
    run(&mut s, Command::ApplyCompletion { index: i });
    assert_eq!(text(&s), "31.875");
}

#[test]
fn complete_evaluate_and_copy_result() {
    let mut s = session("a 255/8 b");
    put(&mut s, 0, 7);
    let f = run(&mut s, Command::Complete);
    let labels: Vec<_> = f
        .completion
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.label)
        .collect();
    assert_eq!(labels, ["= 31.875", "31.875", "31.88"]);
    run(&mut s, Command::CloseCompletion);
    let mut clip = MemoryClipboard::default();
    let f = s.run(Command::CopyResult, &mut clip).unwrap();
    assert_eq!(f.notice.as_deref(), Some("result_copied"));
    assert_eq!(clip.get().as_deref(), Some("31.875"));
    run(&mut s, Command::Evaluate);
    assert_eq!(text(&s), "a 31.875 b");
    assert_eq!(caret(&s), (0, 8));
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "a 255/8 b");
    // nothing there: neither arithmetic nor words (design 023 E12)
    put(&mut s, 0, 1);
    assert_eq!(
        run(&mut s, Command::Complete).notice.as_deref(),
        Some("no_suggestions")
    );
    assert_eq!(
        run(&mut s, Command::Evaluate).notice.as_deref(),
        Some("no_expression")
    );
    // switched off: no hint, no list after "="
    run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: Some(model::MathConfig {
                hints: false,
                suggest: false,
                decimals: Some(1),
                comma: true,
            }),
            words: None,
        },
    );
    put(&mut s, 0, 7);
    assert!(run(&mut s, Command::Frame).hint.is_none());
    typ(&mut s, "=");
    assert!(run(&mut s, Command::Frame).completion.is_none());
    // the settings shape the result
    let f = run(&mut s, Command::Complete);
    assert_eq!(f.completion.unwrap().items[0].label, "31,9");
}

#[test]
fn completion_is_dropped_when_the_text_changed() {
    let mut s = session("");
    typ(&mut s, "1+1=");
    run(&mut s, Command::Frame);
    // an edit that does not close the list on its own way (undo) makes it stale
    run(&mut s, Command::Undo);
    assert!(
        run(&mut s, Command::ApplyCompletion { index: 0 })
            .completion
            .is_none()
    );
    assert!(!text(&s).contains('2'));
}

#[test]
fn arithmetic_is_recorded_as_the_edit_it_makes() {
    let mut s = session("");
    s.start_recording("test");
    typ(&mut s, "(1+2)*3=");
    run(&mut s, Command::ApplyCompletion { index: 0 });
    run(&mut s, Command::Complete);
    run(&mut s, Command::CloseCompletion);
    let rec = s.stop_recording().unwrap();
    let cmds: Vec<_> = rec.steps.iter().map(|s| &s.cmd).collect();
    assert!(matches!(cmds[0], Command::Type { .. }));
    assert!(matches!(cmds[1], Command::Select { .. }));
    assert_eq!(cmds[2], &Command::Insert { text: "9".into() });
    assert_eq!(cmds.len(), 3);
}

// ---------------------------------------------------------------- word completion (prompt 023)

fn labels(f: &Frame) -> Vec<(String, String)> {
    f.completion
        .as_ref()
        .map(|c| {
            c.items
                .iter()
                .map(|i| (i.label.clone(), i.kind.clone()))
                .collect()
        })
        .unwrap_or_default()
}

fn words_config(auto: bool, keywords: bool) -> Command {
    Command::Configure {
        tab_width: None,
        insert_spaces: None,
        detect: false,
        wrap: None,
        colors: None,
        expand_weights: None,
        math: None,
        words: Some(model::WordConfig { auto, keywords }),
    }
}

#[test]
fn completes_words_of_the_document() {
    let mut s = session("printLine(x);\nprintAll();\nint pri");
    put(&mut s, 2, 7);
    let f = run(&mut s, Command::Complete);
    // nearest line first
    assert_eq!(
        labels(&f),
        [
            ("printAll".to_string(), "word".to_string()),
            ("printLine".to_string(), "word".to_string())
        ]
    );
    run(&mut s, Command::ApplyCompletion { index: 1 });
    assert_eq!(text(&s), "printLine(x);\nprintAll();\nint printLine");
    assert_eq!(caret(&s), (2, 13));
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "printLine(x);\nprintAll();\nint pri");
}

#[test]
fn a_single_word_goes_in_right_away_and_is_recorded() {
    let mut s = session("configuration\ncon");
    put(&mut s, 1, 3);
    s.start_recording("test");
    let f = run(&mut s, Command::Complete);
    assert!(f.completion.is_none());
    assert_eq!(text(&s), "configuration\nconfiguration");
    assert_eq!(caret(&s), (1, 13));
    let rec = s.stop_recording().unwrap();
    let cmds: Vec<_> = rec.steps.iter().map(|s| &s.cmd).collect();
    assert_eq!(cmds.len(), 2);
    assert!(matches!(cmds[0], Command::Select { .. }));
    assert_eq!(
        cmds[1],
        &Command::Insert {
            text: "configuration".into()
        }
    );
    // nothing to complete: a notice, no change
    let mut s = session("zzz qq");
    put(&mut s, 0, 3);
    let f = run(&mut s, Command::Complete);
    assert_eq!(f.notice.as_deref(), Some("no_suggestions"));
    assert_eq!(text(&s), "zzz qq");
}

#[test]
fn typing_filters_the_open_list() {
    let mut s = session("alpha alpine album\nal");
    put(&mut s, 1, 2);
    let f = run(&mut s, Command::Complete);
    assert_eq!(labels(&f).len(), 3);
    typ(&mut s, "p");
    let f = run(&mut s, Command::Frame);
    let l: Vec<_> = labels(&f).into_iter().map(|x| x.0).collect();
    assert_eq!(l, ["alpha", "alpine"]);
    // the list stays below the start of the word (design 023 E14)
    assert_eq!(f.completion.as_ref().unwrap().cell, 0);
    run(&mut s, Command::Backspace);
    assert_eq!(labels(&run(&mut s, Command::Frame)).len(), 3);
    // a move closes it, as does a character that is no word character
    mv(&mut s, Motion::Left);
    assert!(run(&mut s, Command::Frame).completion.is_none());
    put(&mut s, 1, 2);
    run(&mut s, Command::Complete);
    typ(&mut s, " ");
    assert!(run(&mut s, Command::Frame).completion.is_none());
    // without an open list typing opens nothing (auto is off by default)
    typ(&mut s, "al");
    assert!(run(&mut s, Command::Frame).completion.is_none());
}

#[test]
fn auto_mode_opens_from_two_characters() {
    let mut s = session("visible value\n");
    run(&mut s, words_config(true, true));
    put(&mut s, 1, 0);
    typ(&mut s, "v");
    assert!(run(&mut s, Command::Frame).completion.is_none());
    typ(&mut s, "i");
    let f = run(&mut s, Command::Frame);
    assert_eq!(labels(&f), [("visible".to_string(), "word".to_string())]);
    // a single candidate is never put in by itself while typing
    assert_eq!(text(&s), "visible value\nvi");
    // arithmetic still wins after "="
    typ(&mut s, " 2+3=");
    let f = run(&mut s, Command::Frame);
    assert_eq!(labels(&f)[0].1, "result");
    // arithmetic hangs below the caret
    assert_eq!(f.completion.unwrap().cell, 7);
}

#[test]
fn lexicon_of_the_language() {
    let mut s = session("class A {\n  pr\n}");
    run(
        &mut s,
        Command::SetLanguage {
            name: Some("Java".into()),
        },
    );
    put(&mut s, 1, 4);
    let f = run(&mut s, Command::Complete);
    let l = labels(&f);
    assert!(l.contains(&("private".to_string(), "keyword".to_string())));
    assert!(l.contains(&("println".to_string(), "keyword".to_string())));
    run(&mut s, Command::CloseCompletion);
    // switched off: nothing left
    run(&mut s, words_config(false, false));
    let f = run(&mut s, Command::Complete);
    assert!(f.completion.is_none());
    assert_eq!(f.notice.as_deref(), Some("no_suggestions"));
    // SQL: the spelling follows the prefix, a single keyword goes in right away
    let mut s = session("sel");
    run(
        &mut s,
        Command::SetLanguage {
            name: Some("SQL".into()),
        },
    );
    put(&mut s, 0, 3);
    run(&mut s, Command::Complete);
    assert_eq!(text(&s), "select");
    // CSS: words with "-"
    let mut s = session("a { background-co }");
    run(
        &mut s,
        Command::SetLanguage {
            name: Some("CSS".into()),
        },
    );
    put(&mut s, 0, 17);
    run(&mut s, Command::Complete);
    assert_eq!(text(&s), "a { background-color }");
}

#[test]
fn several_cursors_selections_and_long_lines_get_no_words() {
    let mut s = session("alpha\nal\nal");
    s.set_cursors(vec![
        Cursor::caret(Pos::new(1, 2)),
        Cursor::caret(Pos::new(2, 2)),
    ]);
    assert_eq!(
        run(&mut s, Command::Complete).notice.as_deref(),
        Some("no_suggestions")
    );
    let long = format!("alpha\n{} al", "x".repeat(2_000_000));
    let mut s = session(&long);
    put(&mut s, 1, 2_000_003);
    assert!(run(&mut s, Command::Complete).completion.is_none());
}

#[test]
fn words_in_a_big_file_cost_a_bounded_window() {
    // 200 000 lines; the word far away is not looked at, the near one is
    let mut t = String::from("faraway\n");
    for _ in 0..200_000 {
        t.push_str("lorem ipsum dolor sit amet\n");
    }
    t.push_str("nearby\nn");
    let mut s = session(&t);
    let last = s.doc.line_count() - 1;
    put(&mut s, last, 1);
    let start = std::time::Instant::now();
    run(&mut s, Command::Complete);
    assert!(start.elapsed().as_millis() < 2_000);
    assert!(s.doc.line_string(last).starts_with("nearby"));
    let far = format!("{}\nf", t.trim_end_matches("nearby\nn"));
    let mut s = session(&far);
    put(&mut s, last, 1);
    assert_eq!(
        run(&mut s, Command::Complete).notice.as_deref(),
        Some("no_suggestions")
    );
}

// ---------------------------------------------------------------- read-only (design 025 E1)

#[test]
fn read_only_refuses_edits_and_keeps_viewing() {
    let mut s = session("beta\nalpha\nbeta 255/8\n");
    let f = run(&mut s, Command::SetReadOnly { read_only: true });
    assert!(f.read_only);
    let q = || crate::search::Query {
        pattern: "beta".into(),
        regex: false,
        case_sensitive: false,
        whole_word: false,
    };
    let edits = vec![
        Command::Type { text: "x".into() },
        Command::Insert { text: "x".into() },
        Command::Newline,
        Command::Backspace,
        Command::Delete,
        Command::DeleteWordLeft,
        Command::Indent,
        Command::Undo,
        Command::Cut,
        Command::Paste,
        Command::Replace {
            query: q(),
            replacement: "x".into(),
        },
        Command::ReplaceAll {
            query: q(),
            replacement: "x".into(),
        },
        Command::SortLines {
            options: SortOptions {
                mode: SortMode::Natural,
                descending: false,
                ignore_case: false,
                unique: false,
            },
        },
        Command::ChangeCase {
            to: CaseChange::Upper,
        },
        Command::DuplicateLines,
        Command::DeleteLines,
        Command::JoinLines,
        Command::Complete,
        Command::ApplyCompletion { index: 0 },
        Command::Evaluate,
    ];
    let mut clip = MemoryClipboard(Some("pasted".into()));
    for c in edits {
        assert!(c.is_edit(), "{c:?}");
        let e = s.run(c.clone(), &mut clip).unwrap_err();
        assert_eq!(e.code, crate::error::FsErrorCode::ReadOnly, "{c:?}");
    }
    assert_eq!(text(&s), "beta\nalpha\nbeta 255/8\n");
    assert!(!s.doc.info(1).dirty);
    // viewing, selecting, copying, finding and markers still work
    let views = vec![
        Command::Move {
            to: Motion::Down,
            select: false,
        },
        Command::Click {
            line: 0.0,
            cell: 1.0,
            count: 2,
            extend: false,
            add: false,
        },
        Command::Copy,
        Command::Find {
            query: q(),
            backwards: false,
            incremental: false,
        },
        Command::ToggleMarker,
        Command::GoTo {
            line: 2,
            ch: 10,
            select: false,
        },
        Command::SelectAll,
        Command::ToggleOverwrite,
    ];
    for c in views {
        assert!(!c.is_edit(), "{c:?}");
        s.run(c.clone(), &mut clip)
            .unwrap_or_else(|e| panic!("{c:?}: {e:?}"));
    }
    assert_eq!(clip.0.as_deref(), Some("beta"));
    assert_eq!(text(&s), "beta\nalpha\nbeta 255/8\n");
    // off again: edits work
    let f = run(&mut s, Command::SetReadOnly { read_only: false });
    assert!(!f.read_only);
    put(&mut s, 0, 0);
    typ(&mut s, "x");
    assert!(text(&s).starts_with('x'));
}

// ---------------------------------------------------------------- ranges from outside (design 027)

fn replace_range(s: &mut Session, from: (usize, usize), to: (usize, usize), t: &str, caret: bool) {
    run(
        s,
        Command::ReplaceRange {
            from: Pos::new(from.0, from.1),
            to: Pos::new(to.0, to.1),
            text: t.into(),
            caret,
        },
    );
}

#[test]
fn range_text_is_exact_with_emoji_combining_marks_and_crlf() {
    // 👍 is one character (two UTF-16 units), e + U+0301 are two, a CRLF is no column
    let s = session("a👍b\r\ne\u{301}x\r\nlast");
    assert_eq!(s.doc.line_len(0), 3);
    let all = s.range_text(Pos::new(0, 1), Pos::new(1, 2)).unwrap();
    assert_eq!(all, "👍b\r\ne\u{301}");
    // either order, clamped
    assert_eq!(
        s.range_text(Pos::new(9, 9), Pos::new(1, 2)).unwrap(),
        "x\r\nlast"
    );
    assert_eq!(s.range_text(Pos::new(0, 2), Pos::new(0, 2)).unwrap(), "");
}

#[test]
fn selections_come_in_document_order_with_the_primary_one() {
    let mut s = session("one two\nthree four\n");
    run(
        &mut s,
        Command::Select {
            sels: vec![
                Sel {
                    anchor: Pos::new(1, 0),
                    head: Pos::new(1, 5),
                },
                Sel {
                    anchor: Pos::new(0, 7),
                    head: Pos::new(0, 4),
                },
            ],
        },
    );
    let (sels, primary) = s.selections();
    assert_eq!(sels.len(), 2);
    assert_eq!(sels[0].head, Pos::new(0, 4));
    assert_eq!(sels[1].head, Pos::new(1, 5));
    assert_eq!(primary, 0, "the last one given is primary");
    let f = run(&mut s, Command::Frame);
    assert_eq!((f.caret_line, f.caret_ch), (0, 4));
    assert_eq!((f.anchor_line, f.anchor_ch), (0, 7));
}

#[test]
fn replace_range_is_one_undo_step_and_the_same_text_changes_nothing() {
    let mut s = session("SELECT *\r\nFROM t👍;\r\n");
    let rev = s.doc.revision();
    // the same text (line breaks as they would be inserted): no change, no undo step
    replace_range(&mut s, (0, 7), (1, 4), "*\nFROM", false);
    assert_eq!(s.doc.revision(), rev);
    assert!(!s.doc.info(1).can_undo);
    replace_range(&mut s, (0, 7), (0, 8), "id,\n  name", false);
    assert_eq!(text(&s), "SELECT id,\r\n  name\r\nFROM t👍;\r\n");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "SELECT *\r\nFROM t👍;\r\n");
    assert!(!s.doc.info(1).can_undo, "one step");
    run(&mut s, Command::Redo);
    assert_eq!(text(&s), "SELECT id,\r\n  name\r\nFROM t👍;\r\n");
}

#[test]
fn replace_range_keeps_the_cursors_in_their_text() {
    let mut s = session("ab cd ef\n");
    // a selection behind the range moves along, a caret before it stays
    run(
        &mut s,
        Command::Select {
            sels: vec![
                Sel::caret(Pos::new(0, 1)),
                Sel {
                    anchor: Pos::new(0, 6),
                    head: Pos::new(0, 8),
                },
            ],
        },
    );
    replace_range(&mut s, (0, 3), (0, 5), "LONGER\n", false);
    assert_eq!(text(&s), "ab LONGER\n ef\n");
    let (sels, _) = s.selections();
    assert_eq!(sels[0], Sel::caret(Pos::new(0, 1)));
    assert_eq!(
        sels[1],
        Sel {
            anchor: Pos::new(1, 1),
            head: Pos::new(1, 3)
        }
    );
    // a caret inside the range lands behind the new text; `caret` asks for that
    put(&mut s, 0, 5);
    replace_range(&mut s, (0, 3), (0, 9), "x", false);
    assert_eq!(caret(&s), (0, 4));
    put(&mut s, 0, 0);
    replace_range(&mut s, (0, 0), (0, 2), "abc", true);
    assert_eq!(caret(&s), (0, 3));
    assert_eq!(s.cursors().len(), 1);
}

#[test]
fn replace_range_is_refused_read_only() {
    let mut s = session("abc");
    run(&mut s, Command::SetReadOnly { read_only: true });
    let err = s
        .run(
            Command::ReplaceRange {
                from: Pos::new(0, 0),
                to: Pos::new(0, 1),
                text: "x".into(),
                caret: false,
            },
            &mut MemoryClipboard::default(),
        )
        .unwrap_err();
    assert_eq!(err.code, crate::error::FsErrorCode::ReadOnly);
}

/// `cargo test -p ed-core --release -- --ignored --nocapture measure_027`
#[test]
#[ignore]
fn measure_027_small_selection_in_five_million_lines() {
    let mut text = String::with_capacity(5_000_000 * 24);
    for i in 0..5_000_000 {
        text.push_str("line of some text ");
        text.push_str(&(i % 1000).to_string());
        text.push('\n');
    }
    let mut s = session(&text);
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(4_000_000, 3),
                head: Pos::new(4_000_002, 7),
            }],
        },
    );
    let t0 = std::time::Instant::now();
    let mut n = 0;
    for _ in 0..1000 {
        let (sels, p) = s.selections();
        n += s.range_text(sels[p].anchor, sels[p].head).unwrap().len();
    }
    let per = t0.elapsed().as_secs_f64() * 1e6 / 1000.0;
    println!("027: selection text in 5 M lines: {per:.2} µs per call ({n} bytes)");
    assert!(per < 200.0);
}

// ---------------------------------------------------------------- snippets (design 030)

fn snippet(s: &mut Session, template: &str) -> Frame {
    run(
        s,
        Command::InsertSnippet {
            template: template.into(),
            from: None,
            to: None,
            vars: Default::default(),
        },
    )
}

fn selected(s: &Session) -> Vec<String> {
    s.cursors()
        .iter()
        .map(|c| s.doc.text(c.start(), c.end()).unwrap())
        .collect()
}

#[test]
fn a_snippet_is_filled_in_with_tab_and_typing_only() {
    let mut s = session("");
    let f = snippet(&mut s, "SELECT ${1:*} FROM ${2:table} WHERE ${3:1=1};$0");
    assert!(f.snippet);
    assert_eq!(text(&s), "SELECT * FROM table WHERE 1=1;");
    assert_eq!(selected(&s), ["*"]);
    typ(&mut s, "i");
    typ(&mut s, "d");
    run(&mut s, Command::Indent);
    assert_eq!(selected(&s), ["table"]);
    typ(&mut s, "orders");
    // back and forth: the placeholders followed the typing
    run(&mut s, Command::Outdent);
    assert_eq!(selected(&s), ["id"]);
    run(&mut s, Command::Indent);
    assert_eq!(selected(&s), ["orders"]);
    run(&mut s, Command::Indent);
    assert_eq!(selected(&s), ["1=1"]);
    typ(&mut s, "x");
    let f = run(&mut s, Command::Indent);
    assert_eq!(text(&s), "SELECT id FROM orders WHERE x;");
    assert_eq!(caret(&s), (0, 30), "the caret ends at $0");
    assert!(!f.snippet, "the last stop ends the mode");
    // Tab is a tab again
    run(&mut s, Command::Indent);
    assert_ne!(text(&s), "SELECT id FROM orders WHERE x;");
}

#[test]
fn the_same_number_in_three_places_is_typed_together() {
    let mut s = session("");
    snippet(&mut s, "for (${1:i} = 0; $1 < n; $1++) {$0}");
    assert_eq!(text(&s), "for (i = 0; i < n; i++) {}");
    assert_eq!(s.cursors().len(), 3);
    typ(&mut s, "i");
    typ(&mut s, "d");
    typ(&mut s, "x");
    assert_eq!(text(&s), "for (idx = 0; idx < n; idx++) {}");
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "for (id = 0; id < n; id++) {}");
    let f = run(&mut s, Command::Indent);
    assert_eq!(s.cursors().len(), 1);
    assert_eq!(caret(&s), (0, 28));
    assert!(!f.snippet);
}

#[test]
fn a_snippet_is_one_undo_step_and_its_mode_survives_undo_and_redo() {
    let mut s = session("x\n");
    put(&mut s, 1, 0);
    snippet(&mut s, "a ${1:one} b ${2:two}");
    assert!(s.doc.info(1).can_undo);
    typ(&mut s, "Q");
    assert_eq!(text(&s), "x\na Q b two");
    // undo the typing: the placeholder is selected again and Tab still knows the next one
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "x\na one b two");
    assert_eq!(selected(&s), ["one"]);
    let f = run(&mut s, Command::Redo);
    assert!(f.snippet);
    run(&mut s, Command::Indent);
    assert_eq!(selected(&s), ["two"]);
    // undo back before the snippet: one step for the insertion, the mode is over
    run(&mut s, Command::Undo);
    let f = run(&mut s, Command::Undo);
    assert_eq!(text(&s), "x\n");
    assert!(!f.snippet);
    assert!(!s.doc.info(1).can_undo);
}

#[test]
fn escape_or_leaving_the_placeholder_ends_the_mode() {
    let mut s = session("\n");
    snippet(&mut s, "${1:a} ${2:b}");
    let f = run(&mut s, Command::SingleCursor);
    assert!(!f.snippet);
    // moving inside the placeholder keeps it, moving out ends it
    let mut s = session("\nother");
    snippet(&mut s, "${1:abc} ${2:b}");
    let f = run(
        &mut s,
        Command::Move {
            to: Motion::Left,
            select: false,
        },
    );
    assert!(f.snippet);
    let f = run(
        &mut s,
        Command::Move {
            to: Motion::Down,
            select: false,
        },
    );
    assert!(!f.snippet);
    run(&mut s, Command::Indent);
    assert!(text(&s).contains("other"), "a plain tab now");
    assert_ne!(text(&s), "abc b\nother");
}

#[test]
fn a_snippet_takes_the_indentation_variables_and_the_selection() {
    let mut s = session("    word\r\n");
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(2),
            insert_spaces: Some(true),
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(0, 4),
                head: Pos::new(0, 8),
            }],
        },
    );
    let mut vars = std::collections::HashMap::new();
    vars.insert("TABLE".to_owned(), "orders".to_owned());
    run(
        &mut s,
        Command::InsertSnippet {
            template: "BEGIN\n\t${1:$SELECTION} $TABLE\nEND$0".into(),
            from: None,
            to: None,
            vars,
        },
    );
    assert_eq!(text(&s), "    BEGIN\r\n      word orders\r\n    END\r\n");
    assert_eq!(selected(&s), ["word"]);
    // an explicit range replaces that text instead of the selection
    let mut s = session("abc def");
    run(
        &mut s,
        Command::InsertSnippet {
            template: "[${1:x}]".into(),
            from: Some(Pos::new(0, 4)),
            to: Some(Pos::new(0, 7)),
            vars: Default::default(),
        },
    );
    assert_eq!(text(&s), "abc [x]");
    assert_eq!(selected(&s), ["x"]);
    // no placeholder: just text, caret behind it, no mode
    let mut s = session("");
    let f = snippet(&mut s, r"costs \$5");
    assert_eq!(text(&s), "costs $5");
    assert_eq!(caret(&s), (0, 8));
    assert!(!f.snippet);
}

#[test]
fn adjacent_and_nested_placeholders_keep_apart() {
    // typing at the end of 1 does not grow 2 right behind it
    let mut s = session("");
    snippet(&mut s, "${1:a}${2:b}");
    typ(&mut s, "x");
    typ(&mut s, "y");
    run(&mut s, Command::Indent);
    assert_eq!(selected(&s), ["b"]);
    assert_eq!(text(&s), "xyb");
    // typing in an inner placeholder grows the outer one
    let mut s = session("");
    snippet(&mut s, "${1:f(${2:x})} $0");
    run(&mut s, Command::Indent);
    typ(&mut s, "abc");
    run(&mut s, Command::Outdent);
    assert_eq!(selected(&s), ["f(abc)"]);
}

// ---------------------------------------------------------------- completion from outside (design 028)

#[test]
fn the_completion_context_is_the_caret_its_line_and_the_word_begun() {
    let mut s = session("alpha beta\n  SELECT nam FROM t👍 al\n");
    put(&mut s, 1, 12);
    let c = s.completion_context(true);
    assert_eq!((c.line, c.ch), (1, 12));
    assert_eq!(c.before, "  SELECT nam");
    assert_eq!(c.word_from, 9);
    assert_eq!(c.word_cell, 9);
    assert!(c.single);
    assert!(c.words.is_empty(), "no other word starts with nam");
    // candidates of the word completion come along when asked for
    put(&mut s, 1, 23);
    let c = s.completion_context(true);
    assert_eq!(c.word_from, 21, "characters, the emoji is one");
    assert_eq!(c.words, vec![("alpha".to_owned(), false)]);
    assert!(s.completion_context(false).words.is_empty());
    // after a blank or a dot there is no word: it starts at the caret
    put(&mut s, 1, 9);
    let c = s.completion_context(true);
    assert_eq!(c.word_from, 9);
    // a selection or several carets: not a place to complete
    run(&mut s, Command::SelectAll);
    assert!(!s.completion_context(true).single);
}

#[test]
fn the_completion_context_of_a_huge_line_is_small() {
    let mut s = session(&"x ".repeat(400_000));
    put(&mut s, 0, 700_001);
    let c = s.completion_context(true);
    assert_eq!(c.before.chars().count(), model::CONTEXT_CHARS);
    assert_eq!(c.word_from, 700_000);
}

// ---------------------------------------------------------------- markers from outside (design 029)

fn mark(from: (usize, usize), to: (usize, usize), severity: &str) -> deco::DecoSpec {
    deco::DecoSpec {
        from: Pos::new(from.0, from.1),
        to: Pos::new(to.0, to.1),
        severity: Some(severity.into()),
        message: Some(format!("{severity} here")),
        gutter: None,
        line: false,
        on_edit: deco::OnEdit::Track,
    }
}

fn set_marks(s: &mut Session, owner: &str, items: Vec<deco::DecoSpec>) -> Frame {
    run(
        s,
        Command::SetDecorations {
            owner: owner.into(),
            items,
        },
    )
}

fn marks(s: &mut Session, owner: Option<&str>) -> Vec<((usize, usize), (usize, usize))> {
    s.decorations(owner)
        .iter()
        .map(|d| ((d.from.line, d.from.ch), (d.to.line, d.to.ch)))
        .collect()
}

#[test]
fn a_marker_stays_on_its_word_when_lines_are_inserted_before_it() {
    let mut s = session("one\ntwo\nSELECT nmae FROM t\nfour\n");
    let f = set_marks(&mut s, "sql-error", vec![mark((2, 7), (2, 11), "error")]);
    assert_eq!(f.decos.len(), 1);
    assert_eq!(f.decos[0].message.as_deref(), Some("error here"));
    assert_eq!(f.lines[2].decos, vec![[7, 11, 0]]);
    assert!(!s.doc.info(1).can_undo, "setting markers is no edit");
    // lines before it
    put(&mut s, 0, 0);
    typ(&mut s, "zero\nmore\n");
    let f = run(&mut s, Command::Frame);
    assert_eq!(marks(&mut s, None), [((4, 7), (4, 11))]);
    assert_eq!(f.lines[4].decos, vec![[7, 11, 0]]);
    assert_eq!(s.doc.text(Pos::new(4, 7), Pos::new(4, 11)).unwrap(), "nmae");
    // text before it in its line, and undo
    put(&mut s, 4, 0);
    typ(&mut s, "  ");
    assert_eq!(marks(&mut s, None), [((4, 9), (4, 13))]);
    run(&mut s, Command::Undo);
    run(&mut s, Command::Undo);
    assert_eq!(marks(&mut s, None), [((2, 7), (2, 11))]);
}

#[test]
fn text_inside_a_marker_adjusts_it_or_removes_it() {
    let mut s = session("abc WORD xyz");
    let mut gone = mark((0, 4), (0, 8), "warning");
    gone.on_edit = deco::OnEdit::Remove;
    set_marks(&mut s, "track", vec![mark((0, 4), (0, 8), "error")]);
    set_marks(&mut s, "remove", vec![gone]);
    // typing at the edges belongs to neither
    put(&mut s, 0, 4);
    typ(&mut s, ">");
    put(&mut s, 0, 9);
    typ(&mut s, "<");
    assert_eq!(text(&s), "abc >WORD< xyz");
    assert_eq!(marks(&mut s, Some("track")), [((0, 5), (0, 9))]);
    assert_eq!(marks(&mut s, Some("remove")), [((0, 5), (0, 9))]);
    // typing inside: one grows, the other goes
    put(&mut s, 0, 7);
    typ(&mut s, "__");
    assert_eq!(marks(&mut s, Some("track")), [((0, 5), (0, 11))]);
    assert_eq!(marks(&mut s, Some("remove")), []);
    // deleting part of it shrinks it, deleting all of it removes it
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(0, 3),
                head: Pos::new(0, 7),
            }],
        },
    );
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "abc__RD< xyz");
    assert_eq!(marks(&mut s, Some("track")), [((0, 3), (0, 7))]);
    run(&mut s, Command::SelectAll);
    run(&mut s, Command::Backspace);
    assert_eq!(marks(&mut s, None), []);
}

#[test]
fn owners_keep_apart_and_a_new_text_drops_all() {
    let mut s = session("aaa bbb\nccc ddd\n");
    set_marks(&mut s, "a", vec![mark((0, 0), (0, 3), "error")]);
    set_marks(
        &mut s,
        "b",
        vec![
            mark((1, 0), (1, 3), "running"),
            mark((0, 4), (0, 7), "hint"),
        ],
    );
    assert_eq!(marks(&mut s, None).len(), 3);
    // setting an owner again replaces only its own
    set_marks(&mut s, "a", vec![mark((1, 4), (1, 7), "warning")]);
    assert_eq!(marks(&mut s, Some("a")), [((1, 4), (1, 7))]);
    assert_eq!(marks(&mut s, Some("b")).len(), 2);
    let f = run(
        &mut s,
        Command::ClearDecorations {
            owner: Some("a".into()),
        },
    );
    assert_eq!(marks(&mut s, Some("a")), []);
    assert_eq!(f.decos.len(), 2);
    assert_eq!(f.decos[0].owner, "b");
    assert_eq!(f.decos[0].index, 1, "the index is the one in the list set");
    assert_eq!(marks(&mut s, Some("nobody")), []);
    run(&mut s, Command::ClearDecorations { owner: None });
    assert!(marks(&mut s, None).is_empty());
    set_marks(&mut s, "a", vec![mark((0, 0), (0, 3), "error")]);
    s.replace_document(Document::from_text("new"));
    assert!(marks(&mut s, None).is_empty());
}

#[test]
fn markers_in_the_frame_cover_lines_cells_and_the_gutter() {
    let mut s = session("\tab\n\nlast 日本");
    let mut multi = mark((0, 2), (2, 4), "running");
    multi.line = true;
    multi.gutter = Some(String::new());
    let f = set_marks(
        &mut s,
        "x",
        vec![
            multi,
            mark((2, 5), (2, 7), "error"),
            mark((2, 7), (2, 7), "hint"),
        ],
    );
    assert!(f.deco_column);
    assert_eq!(f.decos.len(), 3);
    assert!(f.decos[0].line);
    assert_eq!(f.decos[0].gutter.as_deref(), Some(""));
    // cells: the tab is four wide; an empty line and an empty range still show one cell
    assert_eq!(f.lines[0].decos, vec![[5, 6, 0]]);
    assert_eq!(f.lines[1].decos, vec![[0, 1, 0]]);
    assert_eq!(
        f.lines[2].decos,
        vec![[0, 4, 0], [5, 9, 1], [9, 10, 2]],
        "wide characters are two cells"
    );
    // a range that ends at the start of a line leaves that line alone
    let f = set_marks(&mut s, "x", vec![mark((0, 0), (2, 0), "running")]);
    assert_eq!(f.lines[1].decos.len(), 1);
    assert!(f.lines[2].decos.is_empty());
    let f = run(&mut s, Command::ClearDecorations { owner: None });
    assert!(!f.deco_column);
    assert!(f.lines.iter().all(|l| l.decos.is_empty()));
}

#[test]
fn stepping_goes_from_marker_to_marker_around_the_text() {
    let mut s = session("a b c d\ne f g h\n");
    set_marks(
        &mut s,
        "p",
        vec![
            mark((0, 2), (0, 3), "error"),
            mark((1, 4), (1, 5), "warning"),
        ],
    );
    set_marks(&mut s, "q", vec![mark((1, 0), (1, 1), "info")]);
    let step = |s: &mut Session, backwards: bool, owner: Option<&str>| {
        run(
            s,
            Command::DecorationStep {
                backwards,
                owner: owner.map(str::to_owned),
            },
        );
        caret(s)
    };
    assert_eq!(step(&mut s, false, None), (0, 2));
    assert_eq!(step(&mut s, false, None), (1, 0));
    assert_eq!(step(&mut s, false, None), (1, 4));
    assert_eq!(step(&mut s, false, None), (0, 2), "around the end");
    assert_eq!(step(&mut s, true, None), (1, 4), "around the start");
    assert_eq!(step(&mut s, true, Some("p")), (0, 2));
    assert_eq!(step(&mut s, false, Some("q")), (1, 0));
    let f = run(
        &mut s,
        Command::DecorationStep {
            backwards: false,
            owner: Some("nobody".into()),
        },
    );
    assert_eq!(f.notice.as_deref(), Some("no_note"));
}

#[test]
fn the_overview_and_line_ending_changes_keep_the_markers() {
    let mut s = session("a\nb\nc\nd\n");
    assert!(s.overview_decos(4).is_none());
    let before = run(&mut s, Command::Frame).deco;
    let f = set_marks(
        &mut s,
        "o",
        vec![mark((0, 0), (0, 1), "error"), mark((3, 0), (3, 1), "other")],
    );
    assert_ne!(f.deco, before, "the overview asks again");
    let o = s.overview_decos(5).unwrap();
    assert_eq!(o[0], deco::OVERVIEW_ERROR);
    assert_eq!(o[3], deco::OVERVIEW_OTHER);
    // CRLF adds a character per line: line and column stay
    run(
        &mut s,
        Command::SetLineEnding {
            line_ending: crate::document::model::LineEnding::Crlf,
        },
    );
    assert_eq!(marks(&mut s, None), [((0, 0), (0, 1)), ((3, 0), (3, 1))]);
    run(&mut s, Command::Undo);
    assert_eq!(marks(&mut s, None), [((0, 0), (0, 1)), ((3, 0), (3, 1))]);
    // read-only: markers are not edits
    run(&mut s, Command::SetReadOnly { read_only: true });
    set_marks(&mut s, "o", vec![mark((1, 0), (1, 1), "info")]);
    assert_eq!(marks(&mut s, None), [((1, 0), (1, 1))]);
}

/// `cargo test -p ed-core --release -- --ignored --nocapture measure_029`
#[test]
#[ignore]
fn measure_029_a_hundred_thousand_markers() {
    let lines = 1_000_000;
    let mut text = String::with_capacity(lines * 28);
    for i in 0..lines {
        text.push_str("select name from table_");
        text.push_str(&(i % 1000).to_string());
        text.push('\n');
    }
    let time = |s: &mut Session, what: &str| {
        // typing in the middle and drawing, scrolling through the text
        put(s, lines / 2, 3);
        let t0 = std::time::Instant::now();
        for _ in 0..200 {
            typ(s, "x");
        }
        let typing = t0.elapsed().as_secs_f64() * 1e6 / 200.0;
        let t0 = std::time::Instant::now();
        for i in 0..200 {
            run(
                s,
                Command::ScrollTo {
                    top: Some((i * 4000) as f64),
                    left: None,
                },
            );
        }
        let scrolling = t0.elapsed().as_secs_f64() * 1e6 / 200.0;
        println!("029 {what}: typing {typing:.0} µs/key, scrolling {scrolling:.0} µs/frame");
        (typing, scrolling)
    };
    let mut s = session(&text);
    let (t0, s0) = time(&mut s, "without markers");
    let items: Vec<deco::DecoSpec> = (0..100_000)
        .map(|i| {
            mark(
                (i * 10, 7),
                (i * 10, 11),
                if i % 3 == 0 { "error" } else { "warning" },
            )
        })
        .collect();
    let t = std::time::Instant::now();
    set_marks(&mut s, "many", items);
    println!(
        "029 setting 100 000 markers: {:.1} ms",
        t.elapsed().as_secs_f64() * 1e3
    );
    let (t1, s1) = time(&mut s, "with 100 000 markers");
    assert_eq!(s.decorations(None).len(), 100_000);
    run(&mut s, Command::ClearDecorations { owner: None });
    let (t2, _) = time(&mut s, "after clearing them");
    // a keystroke and a frame stay far below a display frame; without markers nothing is slower
    assert!(t1 < 4_000.0 && s1 < 4_000.0, "{t1} {s1}");
    assert!(t2 < t0 * 1.5 + 50.0, "{t0} {t2}");
    let _ = s0;
}

// ---------------------------------------------------------------- view after shortening (prompt 031)

/// A line of 200 cells and a short one; the caret at the end of the long one (view scrolled).
fn scrolled_right() -> Session {
    let mut s = session(&format!("{}\nshort", "x".repeat(200)));
    mv(&mut s, Motion::LineEnd);
    let f = run(&mut s, Command::Frame);
    assert!(f.left > 100.0, "{}", f.left);
    assert_eq!(f.max_width, 200);
    s
}

#[test]
fn replace_range_that_shortens_the_widest_line_shows_column_one() {
    let mut s = scrolled_right();
    replace_range(&mut s, (0, 0), (0, 200), "a\nbb\nccc", true);
    let f = run(&mut s, Command::Frame);
    assert_eq!(caret(&s), (2, 3));
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5, "the widest line now: short");
    // the cursors staying in their text: the same
    let mut s = scrolled_right();
    replace_range(&mut s, (0, 0), (0, 200), "a\nbb\nccc", false);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5);
}

#[test]
fn typing_over_the_widest_line_shows_column_one() {
    let mut s = scrolled_right();
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(0, 0),
                head: Pos::new(0, 200),
            }],
        },
    );
    assert!(s.scroll().1 > 100.0);
    let f = run(
        &mut s,
        Command::Type {
            text: "word".into(),
        },
    );
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5);
}

#[test]
fn deleting_the_widest_line_shows_column_one() {
    let mut s = scrolled_right();
    let f = run(&mut s, Command::DeleteLines);
    assert_eq!(text(&s), "short");
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5);
}

#[test]
fn undo_brings_the_wide_line_and_the_view_back_redo_shows_column_one() {
    let mut s = scrolled_right();
    replace_range(&mut s, (0, 0), (0, 200), "a", true);
    assert_eq!(s.scroll().1, 0.0);
    let f = run(&mut s, Command::Undo);
    assert_eq!(f.max_width, 200);
    let cell = s.cell_of(s.primary().head) as f64;
    assert!(
        f.left <= cell && cell < f.left + 40.0,
        "the caret is in view: {cell} at {}",
        f.left
    );
    let f = run(&mut s, Command::Redo);
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5);
}

#[test]
fn a_change_elsewhere_does_not_move_the_view() {
    let mut s = session(&format!("{}\nshort\nlast", "x".repeat(200)));
    let left = run(
        &mut s,
        Command::GoTo {
            line: 0,
            ch: 100,
            select: false,
        },
    )
    .left;
    assert!(left > 50.0);
    replace_range(&mut s, (2, 0), (2, 4), "other text", false);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.left, left);
    assert_eq!(f.max_width, 200);
}

#[test]
fn typing_at_the_end_of_a_wide_line_follows_the_caret_steadily() {
    let mut s = scrolled_right();
    let mut left = s.scroll().1;
    for _ in 0..50 {
        let f = run(&mut s, Command::Type { text: "y".into() });
        assert_eq!(f.left, left + 1.0, "one cell per key, never back");
        left = f.left;
    }
    // … and back again with Backspace: the view never shows less than the caret
    for _ in 0..50 {
        let f = run(&mut s, Command::Backspace);
        let cell = s.cell_of(s.primary().head) as f64;
        assert!(f.left <= cell && cell < f.left + 40.0);
    }
}

#[test]
fn the_view_is_never_scrolled_past_a_short_text_by_its_caret() {
    // the caret alone does not hold the view to the right: only as far as it needs to be seen
    let mut s = scrolled_right();
    replace_range(&mut s, (0, 0), (0, 200), "0123456789", true);
    let f = run(&mut s, Command::Frame);
    assert_eq!(caret(&s), (0, 10));
    assert_eq!(f.left, 0.0);
}

#[test]
fn wrapped_view_after_shortening_a_long_line() {
    use crate::document::FULL_LINE_LIMIT;
    let long = "x".repeat(FULL_LINE_LIMIT + 5_000);
    let mut s = session(&format!("{long}\nshort"));
    run(
        &mut s,
        Command::Configure {
            tab_width: None,
            insert_spaces: None,
            detect: false,
            wrap: Some(true),
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    mv(&mut s, Motion::LineEnd);
    assert!(run(&mut s, Command::Frame).left > 10_000.0);
    // still a long line, but shorter: the view goes back to its end
    let n = FULL_LINE_LIMIT + 5_000;
    replace_range(&mut s, (0, FULL_LINE_LIMIT + 100), (0, n), "", false);
    put(&mut s, 1, 0);
    put(&mut s, 0, 5);
    let f = run(
        &mut s,
        Command::ScrollTo {
            top: None,
            left: Some(1e9),
        },
    );
    assert_eq!(f.max_width, FULL_LINE_LIMIT + 100);
    assert_eq!(f.left, (FULL_LINE_LIMIT + 100) as f64 - 40.0 + 2.0);
    // a short line instead: wrapped lines never scroll sideways
    mv(&mut s, Motion::LineEnd);
    replace_range(&mut s, (0, 0), (0, FULL_LINE_LIMIT + 100), "a\nb", true);
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.left, 0.0);
    assert_eq!(f.max_width, 5);
}

/// Design 032 E2: a NUL is a character like any other – shown as ␀, found, copied, typed over.
#[test]
fn nul_characters_are_shown_found_and_copied() {
    let mut s = session("log\0\0line\nnext\0\n");
    let f = run(&mut s, Command::Frame);
    let ctrl: Vec<(usize, &str)> = f.lines[0]
        .runs
        .iter()
        .filter(|r| r.kind == RunKind::Ctrl)
        .map(|r| (r.cell, r.text.as_str()))
        .collect();
    assert_eq!(ctrl, vec![(3, "\u{2400}\u{2400}")]);
    // found with a regular expression and literally
    for (pattern, regex) in [("\\x00+", true), ("\0", false)] {
        let f = run(
            &mut s,
            Command::Find {
                query: crate::search::Query {
                    pattern: pattern.into(),
                    regex,
                    ..Default::default()
                },
                backwards: false,
                incremental: true,
            },
        );
        assert_eq!((f.caret_line, f.anchor_ch), (0, 3), "{pattern:?}");
    }
    // copied as it is
    let mut clip = MemoryClipboard::default();
    s.run(Command::SelectAll, &mut clip).unwrap();
    s.run(Command::Copy, &mut clip).unwrap();
    assert_eq!(clip.0.as_deref(), Some("log\0\0line\nnext\0\n"));
    assert_eq!(text(&s), "log\0\0line\nnext\0\n");
}

/// Found by the random tests (design 035): the mouse went down, the text got shorter by a key,
/// the mouse moved on – the selection started where no text was any more.
#[test]
fn a_drag_after_the_text_got_shorter_stays_inside_the_text() {
    let mut s = session("a long first line\nsecond");
    run(
        &mut s,
        Command::Click {
            line: 0.0,
            cell: 15.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    run(&mut s, Command::SelectAll);
    run(&mut s, Command::Type { text: "x".into() });
    let f = run(
        &mut s,
        Command::Drag {
            line: 0.0,
            cell: 1.0,
            column: false,
        },
    );
    for c in s.cursors() {
        for p in [c.anchor, c.head] {
            assert!(p.line == 0 && p.ch <= 1, "{p:?}");
        }
    }
    assert_eq!((f.anchor_line, f.anchor_ch), (0, 1));
}

/// Found by the random tests (design 035): descending was "ascending, then turned around" –
/// lines with the same number changed places every time the lines were sorted again.
#[test]
fn sorting_descending_twice_is_sorting_once() {
    let numeric = SortOptions {
        descending: true,
        mode: SortMode::Numeric,
        ..Default::default()
    };
    let mut lines = vec!["2 b", "1 x", "2 a", "no number", "2 c", "none either"];
    super::ops::sort_lines(&mut lines, numeric);
    // equal numbers keep the order they had
    assert_eq!(
        lines,
        ["no number", "none either", "2 b", "2 a", "2 c", "1 x"]
    );
    let once = lines.clone();
    super::ops::sort_lines(&mut lines, numeric);
    assert_eq!(lines, once);
}

/// The same for a block selection (design 035): its origin line may be gone.
#[test]
fn a_block_drag_after_lines_were_removed_stays_inside_the_text() {
    let mut s = session("one\ntwo\nthree\nfour");
    run(
        &mut s,
        Command::Click {
            line: 3.0,
            cell: 2.0,
            count: 1,
            extend: false,
            add: false,
        },
    );
    run(&mut s, Command::SelectAll);
    run(&mut s, Command::Type { text: "x".into() });
    run(
        &mut s,
        Command::Drag {
            line: 0.0,
            cell: 5.0,
            column: true,
        },
    );
    assert_eq!(s.doc.line_count(), 1);
    for c in s.cursors() {
        assert!(c.anchor.line == 0 && c.head.line == 0, "{c:?}");
        assert!(c.anchor.ch <= 1 && c.head.ch <= 1, "{c:?}");
    }
}

/// Found by the random tests (design 035): "remove duplicates" only looked at neighbours, and
/// in numeric order equal lines need not be neighbours.
#[test]
fn unique_removes_duplicates_that_are_not_neighbours() {
    let o = SortOptions {
        mode: SortMode::Numeric,
        unique: true,
        ..Default::default()
    };
    let mut lines = vec!["2 b", "2 a", "2 b", "x", "y", "x", "1"];
    super::ops::sort_lines(&mut lines, o);
    assert_eq!(lines, ["1", "2 b", "2 a", "x", "y"]);
    let mut lines = vec!["2 B", "2 a", "2 b", "X", "x"];
    super::ops::sort_lines(
        &mut lines,
        SortOptions {
            ignore_case: true,
            ..o
        },
    );
    assert_eq!(lines, ["2 B", "2 a", "X"]);
}

/// Found by the random tests (design 035): two cursors whose deletions overlap made the whole
/// key fail with `invalid_edit` – nothing happened.
#[test]
fn overlapping_edits_of_several_cursors_are_one_edit() {
    let sel = |a: usize, b: usize| Cursor {
        anchor: Pos::new(0, a),
        head: Pos::new(0, b),
        goal: None,
    };
    // a selection and a caret right behind it: Backspace
    let mut s = session("x");
    s.set_cursors(vec![sel(0, 1), sel(1, 1)]);
    run(&mut s, Command::Backspace);
    assert_eq!(text(&s), "");
    assert_eq!(s.cursors().len(), 1);
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "x");
    // two carets in one word: delete the word to the left
    let mut s = session("hello world");
    s.set_cursors(vec![sel(3, 3), sel(5, 5)]);
    run(&mut s, Command::DeleteWordLeft);
    assert_eq!(text(&s), " world");
    // … and to the right
    let mut s = session("hello world");
    s.set_cursors(vec![sel(0, 0), sel(2, 2)]);
    run(&mut s, Command::DeleteWordRight);
    assert_eq!(text(&s), " world");
    // overwriting two characters at carets that are one apart
    let mut s = session("abcdef");
    s.set_cursors(vec![sel(0, 0), sel(1, 1)]);
    run(&mut s, Command::ToggleOverwrite);
    run(&mut s, Command::Type { text: "XY".into() });
    assert_eq!(text(&s), "XYXYdef");
}

/// Found by the random tests (design 035): two carets in one word changed its case twice –
/// overlapping changes, the command failed.
#[test]
fn change_case_with_two_carets_in_one_word() {
    let mut s = session("hello world");
    let caret = |ch: usize| Cursor::caret(Pos::new(0, ch));
    s.set_cursors(vec![caret(1), caret(3), caret(8)]);
    run(
        &mut s,
        Command::ChangeCase {
            to: CaseChange::Upper,
        },
    );
    assert_eq!(text(&s), "HELLO WORLD");
    // a selection and a caret in the word it ends in
    let mut s = session("hello world");
    s.set_cursors(vec![
        Cursor {
            anchor: Pos::new(0, 0),
            head: Pos::new(0, 7),
            goal: None,
        },
        caret(9),
    ]);
    run(
        &mut s,
        Command::ChangeCase {
            to: CaseChange::Upper,
        },
    );
    assert_eq!(text(&s), "HELLO WORLD");
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), "hello world");
}

// ---------------------------------------------------------------- 038: growing files

fn log_session(dir: &tempfile::TempDir, lines: usize) -> (std::path::PathBuf, Session) {
    let p = dir.path().join("app.log");
    let text: String = (0..lines).map(|i| format!("line {i}\n")).collect();
    std::fs::write(&p, text).unwrap();
    let l = crate::document::load::load_file(
        &p,
        &std::sync::atomic::AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    let mut s = Session::new(Document::from_loaded(l, &p), 1);
    run(
        &mut s,
        Command::Resize {
            lines: 10.0,
            cols: 40.0,
        },
    );
    (p, s)
}

fn append_to(p: &std::path::Path, text: &str) {
    use std::io::Write;
    std::thread::sleep(std::time::Duration::from_millis(15));
    std::fs::OpenOptions::new()
        .append(true)
        .open(p)
        .unwrap()
        .write_all(text.as_bytes())
        .unwrap();
}

/// Design 038 B: following a file – read-only, the view stays at the end while it is there.
#[test]
fn following_keeps_the_view_at_the_end_until_the_user_scrolls_up() {
    use crate::document::tail::Tail;
    let never = std::sync::atomic::AtomicBool::new(false);
    let dir = tempfile::tempdir().unwrap();
    let (p, mut s) = log_session(&dir, 100);
    let f = run(&mut s, Command::SetFollow { follow: true });
    assert!(f.follow && f.read_only);
    // the caret and the view went to the end
    assert_eq!(f.caret_line, 100);
    assert!(f.top >= 90.0, "{}", f.top);
    // typing is refused while following
    let e = s
        .run(
            Command::Type { text: "x".into() },
            &mut MemoryClipboard::default(),
        )
        .unwrap_err();
    assert_eq!(e.code, crate::error::FsErrorCode::ReadOnly);

    append_to(&p, "new 1\nnew 2\nnew 3\n");
    assert!(matches!(
        s.refresh_from_disk(&never).unwrap(),
        Tail::Appended { .. }
    ));
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.info.line_count, 104);
    assert!(!f.info.dirty);
    assert_eq!(f.caret_line, 103);
    assert!(
        f.lines.iter().any(|l| l.line == 102),
        "the new lines are in view"
    );

    // scrolled up: what is appended does not move the view
    run(
        &mut s,
        Command::ScrollTo {
            top: Some(20.0),
            left: None,
        },
    );
    append_to(&p, "new 4\n");
    s.refresh_from_disk(&never).unwrap();
    let f = run(&mut s, Command::Frame);
    assert_eq!(f.top, 20.0);
    assert_eq!(f.info.line_count, 105);
    // back at the end: it follows again
    run(
        &mut s,
        Command::ScrollTo {
            top: Some(1e9),
            left: None,
        },
    );
    append_to(&p, "new 5\n");
    s.refresh_from_disk(&never).unwrap();
    let f = run(&mut s, Command::Frame);
    assert!(f.lines.iter().any(|l| l.line == 105));

    // the action again ends both
    let f = run(&mut s, Command::SetFollow { follow: false });
    assert!(!f.follow && !f.read_only);
    run(&mut s, Command::Type { text: "x".into() });
    // … and a changed document is not appended to
    append_to(&p, "new 6\n");
    assert_eq!(s.refresh_from_disk(&never).unwrap(), Tail::Rewritten);
}

/// A reload from disk (rotation) keeps the session following.
#[test]
fn following_survives_a_reload() {
    let dir = tempfile::tempdir().unwrap();
    let (p, mut s) = log_session(&dir, 5);
    run(&mut s, Command::SetFollow { follow: true });
    std::fs::write(&p, "rotated\n").unwrap();
    let l = crate::document::load::load_file(
        &p,
        &std::sync::atomic::AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    s.replace_document(Document::from_loaded(l, &p));
    let f = run(&mut s, Command::Frame);
    assert!(f.follow && f.read_only && s.following());
    assert_eq!(f.info.line_count, 2);
}

// ---------------------------------------------------------------- format and minify (039)

fn reformat(s: &mut Session, minify: bool) -> Frame {
    run(s, Command::Reformat { minify })
}

#[test]
fn format_makes_a_long_json_line_readable_and_undo_brings_it_back() {
    let line = r#"{"name":"é😀","n":[1.0,1e400,12345678901234567890],"deep":{"a":null}}"#;
    let mut s = session(&format!("{line}\n"));
    let f = reformat(&mut s, false);
    assert_eq!(f.notice, None);
    assert_eq!(
        text(&s),
        "{\n    \"name\": \"é😀\",\n    \"n\": [\n        1.0,\n        1e400,\n        12345678901234567890\n    ],\n    \"deep\": {\n        \"a\": null\n    }\n}\n"
    );
    // the caret stands at the start of what was formatted
    assert_eq!(caret(&s), (0, 0));
    // one step back: the one line, character for character
    run(&mut s, Command::Undo);
    assert_eq!(text(&s), format!("{line}\n"));
    run(&mut s, Command::Redo);
    // and small again: the same as minifying the original
    reformat(&mut s, true);
    assert_eq!(text(&s), format!("{line}\n"));
    // nothing to do is no undo step
    let rev = s.doc.revision();
    reformat(&mut s, true);
    assert_eq!(s.doc.revision(), rev);
}

#[test]
fn format_uses_the_indentation_and_line_ending_of_the_document() {
    let mut s = session("{\"a\":[1]}\r\n");
    run(
        &mut s,
        Command::Configure {
            tab_width: Some(2),
            insert_spaces: Some(false),
            detect: false,
            wrap: None,
            colors: None,
            expand_weights: None,
            math: None,
            words: None,
        },
    );
    reformat(&mut s, false);
    assert_eq!(text(&s), "{\r\n\t\"a\": [\r\n\t\t1\r\n\t]\r\n}\r\n");
}

#[test]
fn broken_json_or_xml_stays_as_it_is_and_the_notice_names_the_place() {
    let broken = "{\n  \"a\": [1, 2,\n  \"b\": \"open\n}\n";
    let mut s = session(broken);
    let rev = s.doc.revision();
    let f = reformat(&mut s, false);
    // the string that is never closed begins in line 3, column 8
    assert_eq!(f.notice.as_deref(), Some("invalid_json:3:8"));
    assert_eq!(text(&s), broken);
    assert_eq!(s.doc.revision(), rev);
    let f = reformat(&mut s, true);
    assert_eq!(f.notice.as_deref(), Some("invalid_json:3:8"));
    let mut s = session("<a>\n  <b attr=\"x>\n</a>");
    let f = reformat(&mut s, false);
    assert_eq!(f.notice.as_deref(), Some("invalid_xml:2:3"));
    assert_eq!(text(&s), "<a>\n  <b attr=\"x>\n</a>");
    // what is neither says so
    let mut s = session("just words");
    assert_eq!(
        reformat(&mut s, false).notice.as_deref(),
        Some("format_unknown")
    );
    // nothing there: nothing happens
    for empty in ["", "  \n\t\n"] {
        let mut s = session(empty);
        assert_eq!(reformat(&mut s, false).notice, None);
        assert_eq!(text(&s), empty);
    }
}

#[test]
fn format_takes_every_selection_on_its_own_or_the_whole_document() {
    let mut s = session("const a = {\"x\":[1,2]};\n    let b = <r><i/></r>;\nrest {\"y\":1}\n");
    run(
        &mut s,
        Command::Select {
            sels: vec![
                Sel {
                    anchor: Pos::new(0, 10),
                    head: Pos::new(0, 21),
                },
                Sel {
                    anchor: Pos::new(1, 12),
                    head: Pos::new(1, 23),
                },
            ],
        },
    );
    let f = reformat(&mut s, false);
    assert_eq!(f.notice, None);
    // JSON in the first, XML in the second (the first character decides); the second stands in
    // an indented line and keeps that indentation; the rest is untouched
    assert_eq!(
        text(&s),
        "const a = {\n    \"x\": [\n        1,\n        2\n    ]\n};\n    let b = <r>\n        <i/>\n    </r>;\nrest {\"y\":1}\n"
    );
    run(&mut s, Command::Undo);
    assert_eq!(
        text(&s),
        "const a = {\"x\":[1,2]};\n    let b = <r><i/></r>;\nrest {\"y\":1}\n"
    );
    // a broken selection: nothing changes anywhere
    run(
        &mut s,
        Command::Select {
            sels: vec![
                Sel {
                    anchor: Pos::new(0, 10),
                    head: Pos::new(0, 21),
                },
                Sel {
                    anchor: Pos::new(2, 5),
                    head: Pos::new(2, 9),
                },
            ],
        },
    );
    let f = reformat(&mut s, false);
    assert_eq!(f.notice.as_deref(), Some("invalid_json:3:6"));
    assert!(text(&s).starts_with("const a = {\"x\":[1,2]};"));
}

#[test]
fn format_keeps_a_byte_order_mark_and_respects_read_only() {
    let mut s = session("\u{feff}{\"a\":1}");
    reformat(&mut s, false);
    assert_eq!(text(&s), "\u{feff}{\n    \"a\": 1\n}");
    reformat(&mut s, true);
    assert_eq!(text(&s), "\u{feff}{\"a\":1}");
    run(&mut s, Command::SetReadOnly { read_only: true });
    let e = s
        .run(
            Command::Reformat { minify: false },
            &mut MemoryClipboard::default(),
        )
        .unwrap_err();
    assert_eq!(e.code, crate::error::FsErrorCode::ReadOnly);
    assert_eq!(text(&s), "\u{feff}{\"a\":1}");
}

#[test]
fn format_knows_xml_by_its_first_character_and_keeps_every_character_of_text() {
    let xml =
        "<?xml version=\"1.0\"?><doc><p>Text  with <b>two</b>  spaces </p><empty/><v> 1 </v></doc>";
    let mut s = session(xml);
    reformat(&mut s, false);
    assert_eq!(
        text(&s),
        "<?xml version=\"1.0\"?>\n<doc>\n    <p>Text  with <b>two</b>  spaces </p>\n    <empty/>\n    <v> 1 </v>\n</doc>"
    );
    reformat(&mut s, true);
    assert_eq!(text(&s), xml);
}

// ---------------------------------------------------------------- the caret's line for screen readers (040)

#[test]
fn the_frame_carries_the_line_of_the_caret_with_its_selection() {
    let mut s = session("first\nlet é = 😀;\n\nlast");
    put(&mut s, 1, 4);
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!((m.line, m.start, m.text.as_str()), (1, 0, "let é = 😀;"));
    assert_eq!((m.anchor, m.head), (4, 4));
    // a selection, counted as a text field counts (the emoji is two units)
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(1, 10),
                head: Pos::new(1, 4),
            }],
        },
    );
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!((m.anchor, m.head), (11, 4));
    // a selection that reaches into other lines ends at the borders of the line
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(0, 2),
                head: Pos::new(1, 3),
            }],
        },
    );
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!((m.line, m.anchor, m.head), (1, 0, 3));
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel {
                anchor: Pos::new(3, 1),
                head: Pos::new(1, 3),
            }],
        },
    );
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!(
        (m.anchor, m.head),
        ("let é = 😀;".encode_utf16().count(), 3)
    );
    // an empty line; typing shows at once
    put(&mut s, 2, 0);
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!((m.line, m.text.as_str(), m.head), (2, "", 0));
    let m = run(&mut s, Command::Type { text: "ab".into() })
        .mirror
        .unwrap();
    assert_eq!((m.text.as_str(), m.anchor, m.head), ("ab", 2, 2));
}

#[test]
fn the_mirror_is_bounded_and_does_not_need_the_line_in_view() {
    // a long line: a window around the caret that moves along
    let long: String = (0..50_000)
        .map(|i| char::from(b'a' + (i % 26) as u8))
        .collect();
    let mut s = session(&format!("{long}\n{}", "x\n".repeat(500)));
    put(&mut s, 0, 0);
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!(
        (m.start, m.text.chars().count(), m.head),
        (0, MIRROR_CHARS, 0)
    );
    put(&mut s, 0, 20_000);
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!(m.start, 20_000 - MIRROR_CHARS / 2);
    assert_eq!(m.text.chars().count(), MIRROR_CHARS);
    assert_eq!(m.head, MIRROR_CHARS / 2);
    assert_eq!(m.text, long[m.start..m.start + MIRROR_CHARS]);
    put(&mut s, 0, 50_000);
    let m = run(&mut s, Command::Frame).mirror.unwrap();
    assert_eq!((m.start, m.head), (50_000 - MIRROR_CHARS, MIRROR_CHARS));
    // the view scrolls away: the caret's line still comes along
    put(&mut s, 2, 1);
    let f = run(
        &mut s,
        Command::Scroll {
            lines: 400.0,
            cells: 0.0,
        },
    );
    assert!(f.top > 100.0);
    assert_eq!(f.mirror.unwrap().line, 2);
    // several cursors or a block selection: nothing to mirror – the view announces instead
    run(
        &mut s,
        Command::Select {
            sels: vec![Sel::caret(Pos::new(1, 0)), Sel::caret(Pos::new(2, 0))],
        },
    );
    assert_eq!(run(&mut s, Command::Frame).mirror, None);
}
