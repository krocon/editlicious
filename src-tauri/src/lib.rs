//! editlicious – Tauri backend.
//!
//! Module overview:
//! - [`error`]         structured, serialisable errors (`FsError { code, message, path }`)
//! - [`model`]         DTOs shared with the frontend
//! - [`config_file`], [`fs_atomic`] loader of small config files / atomic writes (from files-and-folders)
//! - [`document`]      the document model: rope, load (encodings), view, edits, undo, save (design 002)
//! - [`settings`]      settings.json (design 009)
//! - [`session_file`]  open files, recent files and tab mode between starts (design 004)
//! - [`app_menu`]      native menu bar of macOS from the frontend's menu model (design 005)
//! - [`keymap_file`]   the user's shortcut overrides `keymap.json` (design 005)
//! - [`user_words`]    the user's own word lists for the completion `words/*.txt` (design 023)
//! - [`path_input`]    "Open path…": typed paths (`~`, quotes, `file://`) and their completion (prompt 024)
//! - [`about`]         data for the About dialog (version, platform)
//! - [`export`]        "Export as video…" with the renderer of `ed-video` (design 017)
//! - [`mcp`]           AI control: bridge server for the MCP sidecar and its tools (design 016)
//! - [`playback`]      recordings and scripts: read, save, play in real time (design 015)
//! - [`commands`]      thin Tauri command layer (validate, `spawn_blocking`, never synchronous)

pub mod about;
pub mod app_menu;
pub mod commands;
pub mod config_file;
#[cfg(test)]
mod contract_tests;
pub use ed_core::{document, editor, error, highlight, search};
pub mod export;
pub mod follow;
pub mod fs_atomic;
pub mod keymap_file;
pub mod mcp;
pub mod model;
pub mod path_input;
pub mod playback;
pub mod recovery;
pub mod session_file;
pub mod settings;
pub mod user_words;

/// The end-to-end checks (`scripts/app-e2e.mjs`) start a debug build next to an editlicious
/// that may be running: with `EDITLICIOUS_E2E` set it does not hand over to that one. Release
/// builds ignore the variable.
fn own_instance() -> bool {
    cfg!(debug_assertions) && std::env::var_os("EDITLICIOUS_E2E").is_some()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    if !own_instance() {
        // a second start (Windows/Linux "open with") hands its files to the running app
        // (design 012 E3) – must be the first plugin
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let paths = commands::paths_from_args(
                argv.into_iter().skip(1),
                Some(std::path::Path::new(&cwd)),
            );
            commands::files_opened(app, paths);
            if let Some(w) = tauri::Manager::get_webview_window(app, "main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    builder
        // only the Rust API is used (open/save dialogs) – the WebView gets no `dialog:` permission
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::AppState::default())
        // unsaved files: the frontend asks first (design 004 E4) – once it has said it will
        // native menu (macOS): a click is an action of the frontend; Quit asks there too
        // (unsaved files) – unless the frontend never took over closing
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            let id = event.id().0.clone();
            if id == "app.quit" && !commands::close_handled(app) {
                app.exit(0);
            } else if app_menu::valid_id(&id) {
                let _ = app.emit(app_menu::EVENT, app_menu::MenuAction { id });
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && commands::close_handled(tauri::Manager::app_handle(window))
            {
                use tauri::Emitter;
                api.prevent_close();
                let _ = window.emit("close-requested", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::open_document,
            commands::cancel_load,
            commands::new_document,
            commands::close_document,
            commands::document_info,
            commands::editor_command,
            commands::count_matches,
            commands::count_marker,
            commands::overview,
            commands::list_encodings,
            commands::list_languages,
            commands::save_document,
            commands::startup_paths,
            commands::reload_document,
            commands::disk_state,
            commands::pick_open_files,
            commands::pick_save_path,
            commands::open_path_start,
            commands::resolve_open_path,
            commands::complete_open_path,
            commands::read_clipboard_text,
            commands::write_clipboard_text,
            commands::load_session,
            commands::load_settings,
            commands::save_settings,
            commands::save_session,
            commands::set_title,
            commands::take_over_close,
            commands::quit_app,
            commands::toggle_fullscreen,
            commands::set_app_menu,
            commands::load_keymap_overrides,
            commands::start_recording,
            commands::stop_recording,
            commands::save_recording,
            commands::check_playback,
            commands::play,
            commands::playback_control,
            commands::mcp_enable,
            commands::mcp_info,
            commands::mcp_set_actions,
            commands::mcp_set_active,
            commands::mcp_disconnect,
            commands::export_video,
            commands::cancel_export,
            commands::file_names,
            commands::refresh_document,
            commands::extract_lines,
            commands::mcp_set_pending,
            commands::recovery_configure,
            commands::recovery_flush,
            commands::recovery_list,
            commands::recovery_restore,
            commands::recovery_discard,
            commands::recovery_auto_answer,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // a clean end leaves no journal behind (design 036); a crash never gets here
            if let tauri::RunEvent::Exit = _event {
                commands::clean_exit(_app);
            }
            // macOS hands files from Finder ("open with", double click) as an event
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls
                    .into_iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                commands::files_opened(_app, paths);
            }
        });
}
