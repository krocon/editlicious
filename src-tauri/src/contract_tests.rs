//! The contract between the app's commands and the frontend (design 035) – the part that is not
//! the engine's: settings, session, about, path completion, recording and playback, AI control,
//! video export. Same procedure as `ed-core/src/contract_tests.rs`.

use crate::commands::{FileName, McpInfo, file_name_of};
use crate::config_file::{ConfigWarning, Loaded};
use crate::export::{ExportEvent, ExportOptions};
use crate::follow::Refresh;
use crate::mcp::payload;
use crate::model::AppInfo;
use crate::path_input::{PathCompletion, PathEntry};
use crate::playback::{PlaybackCheck, PlaybackEvent, RecordingInfo, Source};
use crate::recovery::{RecoveredDoc, RecoveryItem, RecoveryStatus};
use crate::session_file::{SessionEntry, SessionFile};
use crate::settings::Settings;
use ed_core::contract::{Sample, check_file, check_requests, render};
use ed_core::document::Document;
use ed_core::editor::model::Command;
use ed_core::editor::{MemoryClipboard, Session};
use serde_json::{Value, json};

/// Every setting away from its default.
fn settings() -> Settings {
    Settings {
        version: 1,
        language: "pl".into(),
        scheme: "moss".into(),
        font_family: "JetBrains Mono".into(),
        font_size: 17,
        tab_width: 8,
        indent_with: "tabs".into(),
        line_numbers: "relative".into(),
        indent_guides: false,
        highlight_current_line: false,
        show_tabs: false,
        new_line_ending: "crlf".into(),
        restore_session: false,
        menu_bar: true,
        status_bar: false,
        word_wrap: true,
        overview: false,
        color_swatches: false,
        expand_weights: [("_".to_owned(), 2.0), ("space".to_owned(), 5.0)].into(),
        mcp: true,
        ffmpeg_path: "/usr/local/bin/ffmpeg".into(),
        math_hints: false,
        math_suggest: false,
        math_decimals: 3,
        decimal_separator: "comma".into(),
        word_suggest: true,
        keyword_suggest: false,
        crash_recovery: false,
    }
}

fn session() -> SessionFile {
    SessionFile {
        version: 1,
        files: vec![SessionEntry {
            path: "/home/me/notes.txt".into(),
            line: 12,
            ch: 3,
            top: 4.5,
            markers: vec![Some("row".into()), None],
            encoding: Some("windows-1251".into()),
            as_text: true,
        }],
        active: 0,
        recent: vec!["/home/me/notes.txt".into()],
        tabs: "show".into(),
        find_history: vec!["fo+".into()],
        replace_history: vec!["bar".into()],
    }
}

/// The frontend adds `kind` to the payload of the event `mcp-<kind>`.
fn mcp_event(kind: &str, mut payload: Value) -> Value {
    payload["kind"] = json!(kind);
    payload
}

#[test]
fn contract_examples_of_the_app_are_up_to_date() {
    let mut s = Session::new(Document::from_text("one\ntwo\n"), 7);
    let frame = s
        .run(Command::Frame, &mut MemoryClipboard::default())
        .unwrap();
    let info = frame.info.clone();
    let playback = vec![
        PlaybackEvent::Frame {
            frame: Box::new(frame),
        },
        PlaybackEvent::Progress {
            done: 3,
            total: 10,
            paused: true,
        },
        PlaybackEvent::Done {
            reason: "finished".into(),
        },
    ];
    let mcp = vec![
        mcp_event("opened", payload::opened(&info, true)),
        mcp_event("activate", payload::activate(7)),
        mcp_event("changed", payload::changed(7)),
        mcp_event("action", payload::action(7, "edit.sortLines")),
        mcp_event("recording", payload::recording(7, true)),
        mcp_event("playback", payload::playback(7, &playback[1])),
        mcp_event("status", payload::status(2)),
    ];
    let samples = [
        Sample::new(
            "SETTINGS",
            "LoadedSettings",
            Loaded {
                value: settings(),
                warning: Some(ConfigWarning {
                    code: "broken".into(),
                    path: Some("/home/me/.config/settings.json.bad".into()),
                }),
                persist: false,
            },
        ),
        Sample::new(
            "SETTINGS_FINE",
            "LoadedSettings",
            Loaded {
                value: Settings::default(),
                warning: None,
                persist: false,
            },
        ),
        Sample::new("SESSION", "SessionFile", session()),
        Sample::new("SESSION_EMPTY", "SessionFile", SessionFile::default()),
        Sample::new(
            "APP_INFO",
            "AppInfo",
            AppInfo {
                name: "editlicious".into(),
                version: "1.2.3".into(),
                os: "macos".into(),
                arch: "aarch64".into(),
            },
        ),
        Sample::new(
            "PATH_COMPLETION",
            "PathCompletion",
            PathCompletion {
                entries: vec![PathEntry {
                    label: "notes/".into(),
                    value: "~/notes/".into(),
                    dir: true,
                }],
                common: Some("~/no".into()),
                more: true,
            },
        ),
        Sample::new(
            "PATH_COMPLETION_EMPTY",
            "PathCompletion",
            PathCompletion::default(),
        ),
        Sample::new(
            "RECORDING_INFO",
            "RecordingInfo",
            RecordingInfo {
                steps: 12,
                duration_ms: 3400,
                dropped: 1,
            },
        ),
        Sample::new(
            "PLAYBACK_CHECKS",
            "PlaybackCheck[]",
            vec![
                PlaybackCheck {
                    kind: "recording".into(),
                    steps: 12,
                    duration_ms: 3400,
                    other_text: true,
                },
                PlaybackCheck {
                    kind: "script".into(),
                    steps: 3,
                    duration_ms: 900,
                    other_text: false,
                },
            ],
        ),
        Sample::new("PLAYBACK_EVENTS", "PlaybackEvent[]", playback),
        Sample::new(
            "EXPORT_EVENTS",
            "ExportEvent[]",
            vec![
                ExportEvent::Progress { done: 3, total: 10 },
                ExportEvent::Done {
                    reason: "finished".into(),
                },
            ],
        ),
        Sample::new(
            "MCP_INFO",
            "McpInfo",
            McpInfo {
                enabled: true,
                connections: 2,
                sidecar: Some(
                    "/Applications/editlicious.app/Contents/MacOS/editlicious-mcp".into(),
                ),
            },
        ),
        Sample::new("MCP_EVENTS", "McpEvent[]", mcp),
        Sample::new(
            "FILE_NAMES",
            "FileName[]",
            vec![
                FileName {
                    name: "notes.txt".into(),
                    exists: true,
                },
                file_name_of("/no/such/folder/gone.txt"),
            ],
        ),
        Sample::new(
            "REFRESHES",
            "Refresh[]",
            ["unchanged", "appended", "rewritten", "missing"]
                .into_iter()
                .map(|kind| Refresh {
                    kind,
                    info: info.clone(),
                })
                .collect::<Vec<_>>(),
        ),
        Sample::new(
            "RECOVERY_ITEMS",
            "RecoveryItem[]",
            ["ready", "detached", "baseChanged", "damaged"]
                .into_iter()
                .map(|state| RecoveryItem {
                    key: "4711-1766500000000-0~3~2.edj".into(),
                    path: (state != "damaged").then(|| "/home/me/notes.txt".to_owned()),
                    name: "notes.txt".into(),
                    saved_ms: 1_766_500_000_000,
                    state,
                })
                .collect::<Vec<_>>(),
        ),
        Sample::new(
            "RECOVERED_DOC",
            "RecoveredDoc",
            RecoveredDoc {
                info: info.clone(),
                complete: true,
                detached: true,
            },
        ),
        Sample::new(
            "RECOVERY_STATUS",
            "RecoveryStatus[]",
            vec![
                RecoveryStatus::Failed { id: 7 },
                RecoveryStatus::Resumed { id: 7 },
            ],
        ),
    ];
    let ts = render(
        "the contract tests of the app (src-tauri/src/contract_tests.rs)",
        &[
            ("../../app/core/about/about.models", &["AppInfo"]),
            ("../../app/core/editor/editor.models", &["Refresh"]),
            ("../../app/core/mcp/mcp-api", &["McpEvent", "McpInfo"]),
            (
                "../../app/core/recording/recording.models",
                &[
                    "ExportEvent",
                    "PlaybackCheck",
                    "PlaybackEvent",
                    "RecordingInfo",
                ],
            ),
            (
                "../../app/core/settings/settings.models",
                &["LoadedSettings"],
            ),
            (
                "../../app/core/workspace/workspace.models",
                &[
                    "FileName",
                    "PathCompletion",
                    "RecoveredDoc",
                    "RecoveryItem",
                    "RecoveryStatus",
                    "SessionFile",
                ],
            ),
        ],
        &samples,
    );
    check_file("src/testing/contract/app.samples.ts", &ts);
}

#[test]
fn contract_every_request_of_the_frontend_can_be_read() {
    check_requests::<Settings>("settings");
    check_requests::<SessionFile>("session");
    check_requests::<Source>("playbackSources");
    check_requests::<ExportOptions>("exportOptions");
    // the examples are valid: cleaning them up changes nothing
    let sent = ed_core::contract::requests("settings").remove(0);
    let read: Settings = serde_json::from_value(sent.clone()).unwrap();
    let clean = serde_json::to_value(crate::settings::sanitize(read)).unwrap();
    ed_core::contract::contains(&clean, &sent, "settings").unwrap();
}
