//! The contract between the engine and the frontend (design 035): examples of every DTO the
//! engine sends, written as a TypeScript module that must satisfy the hand-written types, and
//! everything the frontend can send, read into the Rust types.

use crate::contract::{Sample, check_file, check_requests, render};
use crate::document::DiskState;
use crate::document::model::{DocInfo, LineEnding, LoadEvent, Pos, SaveRequest};
use crate::editor::deco::DecoInfo;
use crate::editor::model::{
    CaretPos, CaretXY, Command, Completion, CompletionContext, CompletionItem, Frame, FrameLine,
    MathHint, Run, RunKind,
};
use crate::editor::playback::Tempo;
use crate::error::{FsError, FsErrorCode};
use crate::search::{MatchCount, Query};
use std::path::Path;

/// Every field filled, every flag set.
fn doc_info() -> DocInfo {
    DocInfo {
        id: 7,
        path: Some("/home/me/notes.txt".into()),
        name: "notes.txt".into(),
        encoding: "windows-1252".into(),
        bom: true,
        line_ending: LineEnding::Crlf,
        mixed_line_endings: true,
        decode_errors: true,
        inexact_encoding: true,
        line_count: 12,
        char_count: 345,
        file_size: 678,
        revision: 9,
        dirty: true,
        can_undo: true,
        can_redo: true,
    }
}

fn frame_line() -> FrameLine {
    FrameLine {
        line: 3,
        runs: vec![
            Run {
                cell: 0,
                width: 2,
                kind: RunKind::Text,
                text: "fn".into(),
                style: 3,
            },
            Run {
                cell: 2,
                width: 2,
                kind: RunKind::Tab,
                text: String::new(),
                style: 0,
            },
            Run {
                cell: 4,
                width: 4,
                kind: RunKind::Wide,
                text: "日本".into(),
                style: 5,
            },
            Run {
                cell: 8,
                width: 1,
                kind: RunKind::Ctrl,
                text: "\u{2400}".into(),
                style: 0,
            },
        ],
        sel: vec![[0, 2]],
        sel_eol: true,
        width: 9,
        long: true,
        marks: vec![[4, 8, 1]],
        markers: vec![[0, 2, 9]],
        indent: 4,
        row: 3.5,
        wraps: vec![40, 80],
        colors: vec![[4, 8, 0xFF8800]],
        decos: vec![[0, 2, 0]],
    }
}

fn frame() -> Frame {
    Frame {
        seq: 42,
        info: doc_info(),
        top: 2.5,
        left: 1.0,
        first_line: 3,
        lines: vec![frame_line()],
        max_width: 120,
        carets: vec![CaretPos { line: 3, cell: 2 }],
        caret_xy: vec![CaretXY { row: 3.5, x: 2 }],
        primary: 0,
        caret_line: 3,
        caret_ch: 2,
        anchor_line: 3,
        anchor_ch: 0,
        sel_chars: 2,
        sel_lines: 1,
        overwrite: true,
        tab_width: 4,
        insert_spaces: true,
        notice: Some("sort_too_large".into()),
        search: true,
        multi: true,
        language: Some("Rust".into()),
        approx_highlight: true,
        selection_text: Some("fn".into()),
        wrap: true,
        deco: 5,
        color_column: true,
        caret_color: Some("#ff8800".into()),
        marker_words: vec![Some("row".into()), None],
        caret_marker: Some(1),
        hint: Some(MathHint {
            line: 3,
            cell: 9,
            expr: "255/8".into(),
            result: Some("31.875".into()),
            hex: Some("0x1F".into()),
        }),
        completion: Some(Completion {
            line: 3,
            cell: 0,
            items: vec![CompletionItem {
                kind: "keyword".into(),
                label: "fn".into(),
            }],
        }),
        read_only: true,
        follow: true,
        mirror: Some(crate::editor::model::Mirror {
            line: 6,
            start: 0,
            text: "let é = 😀;".into(),
            anchor: 4,
            head: 9,
        }),
        snippet: true,
        decos: vec![DecoInfo {
            owner: "lint".into(),
            index: 0,
            severity: "error".into(),
            message: Some("unknown column".into()),
            gutter: Some("!".into()),
            line: true,
            from: Pos::new(3, 0),
            to: Pos::new(3, 2),
        }],
        deco_column: true,
    }
}

/// The same frame with everything optional absent: `null` must be allowed where Rust has `None`.
fn bare_frame() -> Frame {
    let mut info = doc_info();
    info.path = None;
    Frame {
        info,
        lines: Vec::new(),
        carets: Vec::new(),
        caret_xy: Vec::new(),
        notice: None,
        language: None,
        selection_text: None,
        caret_color: None,
        marker_words: Vec::new(),
        caret_marker: None,
        hint: Some(MathHint {
            line: 0,
            cell: 0,
            expr: "1/0".into(),
            result: None,
            hex: None,
        }),
        completion: None,
        decos: vec![DecoInfo {
            owner: "lint".into(),
            index: 1,
            severity: "info".into(),
            message: None,
            gutter: None,
            line: false,
            from: Pos::new(0, 0),
            to: Pos::new(0, 0),
        }],
        ..frame()
    }
}

fn errors() -> Vec<FsError> {
    let mut all: Vec<FsError> = FsErrorCode::ALL
        .iter()
        .map(|&code| FsError::new(code, "details for the log", Some(Path::new("/tmp/a.txt"))))
        .collect();
    all.push(FsError::new(FsErrorCode::Io, "no path", None));
    all
}

#[test]
fn contract_examples_of_the_engine_are_up_to_date() {
    let ctx = CompletionContext {
        line: 2,
        ch: 16,
        single: true,
        before: "SELECT * FROM or".into(),
        word_from: 14,
        word_cell: 14,
        revision: 9,
        words: vec![("orders".into(), false), ("ORDER".into(), true)],
    };
    let samples = [
        Sample::new("DOC_INFO", "DocInfo", doc_info()),
        Sample::new("FRAME", "Frame", frame()),
        Sample::new("FRAME_BARE", "Frame", bare_frame()),
        Sample::new(
            "LOAD_EVENTS",
            "LoadEvent[]",
            vec![
                LoadEvent::Progress {
                    loaded: 10,
                    total: 20,
                },
                LoadEvent::NulBytes,
            ],
        ),
        Sample::new(
            "DISK_STATE",
            "DiskState",
            DiskState {
                changed: true,
                missing: true,
            },
        ),
        Sample::new(
            "MATCH_COUNT",
            "MatchCount",
            MatchCount {
                total: 12,
                current: 3,
            },
        ),
        Sample::new("FS_ERRORS", "FsError[]", errors()),
        Sample::new("COMPLETION_CONTEXT", "EngineCompletionContext", ctx),
    ];
    let ts = render(
        "the contract tests of ed-core (src-tauri/core/src/contract_tests.rs)",
        &[
            (
                "../../app/core/editor/editor.models",
                &["DiskState", "DocInfo", "Frame", "LoadEvent", "MatchCount"],
            ),
            ("../../app/core/errors/fs-error", &["FsError"]),
            (
                "../../app/embed/wasm-editor-api",
                &["EngineCompletionContext"],
            ),
        ],
        &samples,
    );
    check_file("src/testing/contract/engine.samples.ts", &ts);
}

#[test]
fn contract_every_request_of_the_frontend_can_be_read() {
    // every variant of `Command` and every command of the action catalogue
    check_requests::<Command>("commands");
    check_requests::<Command>("actionCommands");
    check_requests::<Query>("queries");
    check_requests::<SaveRequest>("saveRequests");
    check_requests::<Tempo>("tempos");
}
