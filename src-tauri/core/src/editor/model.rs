//! Commands and frames of the editor session (design 003). Mirror:
//! `src/app/core/editor/editor.models.ts`.

pub use super::ops::{CaseChange, SortMode, SortOptions};
use crate::document::model::{DocInfo, LineEnding, Pos, Sel};
use crate::search::Query;
use serde::{Deserialize, Serialize};

/// What the UI asks the session to do. Positions from the mouse come as line + cell (float:
/// the click may be anywhere in a cell).
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Command {
    /// Only render (after opening, after a theme change …).
    Frame,
    Resize {
        lines: f64,
        cols: f64,
    },
    /// Settings (design 009): `detect` = indentation like the file (spaces and width when the
    /// file is indented with spaces, else `tab_width` and `insert_spaces`).
    Configure {
        tab_width: Option<usize>,
        insert_spaces: Option<bool>,
        #[serde(default)]
        detect: bool,
        /// Soft wrap at the view width (design 010 E4); `None` = unchanged.
        #[serde(default)]
        wrap: Option<bool>,
        /// Colour swatches in the gutter (design 018); `None` = unchanged.
        #[serde(default)]
        colors: Option<bool>,
        /// Weights of the word boundaries for repeated double clicks (prompt 018a): a character
        /// or `space`/`tab`/`punctuation` → 1–9; `None` = unchanged, empty = the defaults.
        #[serde(default)]
        expand_weights: Option<std::collections::HashMap<String, f64>>,
        /// Arithmetic hints and suggestions (prompt 020); `None` = unchanged.
        #[serde(default)]
        math: Option<MathConfig>,
        /// Word completion (prompt 023); `None` = unchanged.
        #[serde(default)]
        words: Option<WordConfig>,
    },
    Scroll {
        lines: f64,
        cells: f64,
    },
    ScrollTo {
        top: Option<f64>,
        left: Option<f64>,
    },
    Move {
        to: Motion,
        #[serde(default)]
        select: bool,
    },
    SelectAll,
    /// Puts the caret at a position (session restore, "go to line").
    GoTo {
        line: usize,
        ch: usize,
        #[serde(default)]
        select: bool,
    },
    Click {
        line: f64,
        cell: f64,
        /// 1 = place caret, 2 = word, 3 = line.
        #[serde(default = "one")]
        count: u8,
        /// Shift-click: extend the selection.
        #[serde(default)]
        extend: bool,
        /// Alt-click: one more caret (design 007 E5).
        #[serde(default)]
        add: bool,
    },
    Drag {
        line: f64,
        cell: f64,
        /// Alt-drag: column selection from the click (design 007 E4).
        #[serde(default)]
        column: bool,
    },
    /// Typed text (one keystroke or a finished IME composition).
    Type {
        text: String,
    },
    /// Text to insert as one step (paste from the UI, drop).
    Insert {
        text: String,
    },
    Newline,
    Backspace,
    Delete,
    DeleteWordLeft,
    DeleteWordRight,
    Indent,
    Outdent,
    ToggleOverwrite,
    Undo,
    Redo,
    Copy,
    Cut,
    /// Paste from the system clipboard (read in Rust – nothing big crosses the bridge).
    Paste,
    /// Selects the next (previous) match and highlights all visible ones (design 006).
    /// `incremental`: search from the start of the selection (typing in the find field).
    Find {
        query: Query,
        #[serde(default)]
        backwards: bool,
        #[serde(default)]
        incremental: bool,
    },
    ClearSearch,
    /// Replaces the selected match (if it is one) and selects the next.
    Replace {
        query: Query,
        replacement: String,
    },
    /// Replaces every match as one undo step.
    ReplaceAll {
        query: Query,
        replacement: String,
    },
    // ---- design 007
    SortLines {
        options: SortOptions,
    },
    ChangeCase {
        to: CaseChange,
    },
    DuplicateLines,
    DeleteLines,
    MoveLines {
        up: bool,
    },
    JoinLines,
    TrimTrailingWhitespace,
    ConvertIndentation {
        spaces: bool,
    },
    /// Alt+Shift+arrows: grow a column selection by cells/lines.
    BlockMove {
        dx: isize,
        dy: isize,
    },
    AddNextOccurrence,
    SingleCursor,
    ToggleMarker,
    ClearMarkers,
    /// Language by name (`None` = plain text), design 008.
    /// Converts every line break (design 010 E2).
    SetLineEnding {
        line_ending: LineEnding,
    },
    /// Copies the selection (or the whole line) as HTML with the colours of the view
    /// (design 010 E5). `styles[i]` = CSS declarations of style class i, `base` = of the text.
    CopyHtml {
        line_numbers: bool,
        styles: Vec<String>,
        base: String,
        gutter: String,
        /// Colours of the ten word markers as the view shows them (CSS) and the editor
        /// background: the engine mixes them to solid colours for e-mail (design 019 E1).
        #[serde(default)]
        markers: Vec<String>,
        #[serde(default)]
        background: String,
    },
    SetLanguage {
        name: Option<String>,
    },
    /// Sets the selections – one cursor per entry, the last one primary (recordings, scripts,
    /// design 015 E2).
    Select {
        sels: Vec<Sel>,
    },
    /// The colour value under the caret into its next notation (design 018).
    ConvertColor,
    /// Marks the word at the caret (or the selection) in colour `colour` 0–9 (design 019).
    SetMarker {
        colour: usize,
    },
    /// The next (previous) occurrence of the marked word at the caret (design 019).
    MarkerStep {
        #[serde(default)]
        backwards: bool,
    },
    /// Puts back the markers of a document (session restore, design 019): text per colour.
    SetMarkers {
        words: Vec<Option<String>>,
    },
    /// Shows the suggestions for the expression at the caret (prompt 020).
    Complete,
    /// Takes suggestion `index` (one undo step).
    ApplyCompletion {
        index: usize,
    },
    CloseCompletion,
    /// Replaces the expression at the caret by its result.
    Evaluate,
    /// The result of the expression at the caret to the clipboard.
    CopyResult,
    /// Read-only (design 025 E1): every command that changes the text fails with `read_only`;
    /// moving, selecting, copying, finding and markers keep working.
    SetReadOnly {
        read_only: bool,
    },
    /// Follow the end of the file (design 038 B): the session is read-only while it follows,
    /// the caret goes to the end; what is appended on disk comes in with
    /// `Session::refresh_from_disk`.
    SetFollow {
        follow: bool,
    },
    /// Inserts a snippet with placeholders (design 030): `$1`, `${2:default}`, `$0`, `$NAME` …
    /// in place of `from..to` (default: the primary selection) as one undo step; Tab and
    /// Shift+Tab then go from placeholder to placeholder.
    InsertSnippet {
        template: String,
        #[serde(default)]
        from: Option<Pos>,
        #[serde(default)]
        to: Option<Pos>,
        /// Values of the template's variables (`$TABLE`).
        #[serde(default)]
        vars: std::collections::HashMap<String, String>,
    },
    /// Replaces the markers of one owner (design 029): underlines, gutter symbols, tinted lines
    /// the page puts on the text. They follow the text; not recorded.
    SetDecorations {
        owner: String,
        items: Vec<super::deco::DecoSpec>,
    },
    /// Removes the markers of an owner (`None`: all of them).
    ClearDecorations {
        #[serde(default)]
        owner: Option<String>,
    },
    /// The caret to the next (previous) marker, around the ends of the text.
    DecorationStep {
        #[serde(default)]
        backwards: bool,
        #[serde(default)]
        owner: Option<String>,
    },
    /// Replaces the text between two positions as one undo step (design 027 E3); the same text
    /// changes nothing. The cursors stay where they are in the text (moved along with it);
    /// `caret`: one caret behind the new text instead.
    ReplaceRange {
        from: Pos,
        to: Pos,
        text: String,
        #[serde(default)]
        caret: bool,
    },
    /// Comments the lines of the cursors out, or in again when every line with text is a
    /// comment already (prompt 031); one undo step. Without a line comment for the language:
    /// notice `no_line_comment`.
    ToggleComment,
    /// Formats JSON or XML – or, with `minify`, takes out the white space between its tokens
    /// (design 039): every selection on its own, the whole document without one; one undo
    /// step. Nothing but white space changes. Notices: `invalid_json:line:col`,
    /// `invalid_xml:line:col` (nothing is changed), `format_unknown`, `format_too_large`.
    Reformat {
        #[serde(default)]
        minify: bool,
    },
    /// What starts a line comment, given from outside (prompt 031 E7): the first mark is set,
    /// all are recognised when removing. `None` (or no marks) = those of the language.
    SetLineComment {
        #[serde(default)]
        marks: Option<Vec<String>>,
    },
}

/// Settings of the arithmetic (prompt 020).
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MathConfig {
    pub hints: bool,
    pub suggest: bool,
    /// Fixed decimal places, `None` = as needed.
    #[serde(default)]
    pub decimals: Option<usize>,
    /// Decimal comma in results.
    #[serde(default)]
    pub comma: bool,
}

/// Settings of the word completion (prompt 023).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordConfig {
    /// Open the list while typing (from two characters).
    pub auto: bool,
    /// Offer the words of the language's lexicon.
    pub keywords: bool,
}

/// The arithmetic hint at the caret (prompt 020): where, the expression, the result.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MathHint {
    pub line: usize,
    /// Cell where the expression starts (the hint sits below it).
    pub cell: usize,
    pub expr: String,
    /// `None` = not defined (division by zero, NaN).
    pub result: Option<String>,
    pub hex: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionItem {
    /// `result`, `replace`, `rounded`, `hex` (prompt 020), `word`, `keyword` (prompt 023).
    pub kind: String,
    pub label: String,
}

/// The open suggestion list (prompt 020).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Completion {
    pub line: usize,
    /// Cell the list hangs below: the start of the word (prompt 023), else the caret.
    pub cell: usize,
    pub items: Vec<CompletionItem>,
}

/// What a completion provider of the page needs to know about the caret (design 028 E2) – a
/// few characters, never the text.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionContext {
    pub line: usize,
    pub ch: usize,
    /// One caret without a selection (completion only makes sense then).
    pub single: bool,
    /// The line up to the caret – its last [`CONTEXT_CHARS`] characters at most.
    pub before: String,
    /// Where the word left of the caret starts (`ch` when there is none) and its cell.
    pub word_from: usize,
    pub word_cell: usize,
    pub revision: u64,
    /// The word completion's candidates for that word (when asked for): text, from the lexicon.
    pub words: Vec<(String, bool)>,
}

/// Most characters of the line a [`CompletionContext`] hands out.
pub const CONTEXT_CHARS: usize = 2_000;

impl Command {
    /// Only changes the view (size, scroll, settings, colours) – not recorded (design 015 E1),
    /// allowed while a playback runs (E10).
    pub fn is_view_only(&self) -> bool {
        matches!(
            self,
            Command::Frame
                | Command::Resize { .. }
                | Command::Scroll { .. }
                | Command::ScrollTo { .. }
                | Command::Configure { .. }
                | Command::CopyHtml { .. }
                | Command::Copy
                | Command::CopyResult
                | Command::SetReadOnly { .. }
                | Command::SetFollow { .. }
                | Command::SetLineComment { .. }
                | Command::SetDecorations { .. }
                | Command::ClearDecorations { .. }
        )
    }

    /// Changes the text (or inserts a suggestion) – refused while the session is read-only
    /// (design 025 E1).
    pub fn is_edit(&self) -> bool {
        matches!(
            self,
            Command::Type { .. }
                | Command::Insert { .. }
                | Command::Newline
                | Command::Backspace
                | Command::Delete
                | Command::DeleteWordLeft
                | Command::DeleteWordRight
                | Command::Indent
                | Command::Outdent
                | Command::Undo
                | Command::Redo
                | Command::Cut
                | Command::Paste
                | Command::Replace { .. }
                | Command::ReplaceAll { .. }
                | Command::SortLines { .. }
                | Command::ChangeCase { .. }
                | Command::DuplicateLines
                | Command::DeleteLines
                | Command::MoveLines { .. }
                | Command::JoinLines
                | Command::TrimTrailingWhitespace
                | Command::ConvertIndentation { .. }
                | Command::SetLineEnding { .. }
                | Command::ConvertColor
                | Command::Complete
                | Command::ApplyCompletion { .. }
                | Command::Evaluate
                | Command::ReplaceRange { .. }
                | Command::InsertSnippet { .. }
                | Command::ToggleComment
                | Command::Reformat { .. }
        )
    }
}

fn one() -> u8 {
    1
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Motion {
    Left,
    Right,
    Up,
    Down,
    WordLeft,
    WordRight,
    /// Smart: first non-blank, then column 0.
    LineStart,
    LineEnd,
    PageUp,
    PageDown,
    DocStart,
    DocEnd,
}

/// Kind of a run of a frame line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RunKind {
    /// Characters of one cell each (combining marks included).
    Text,
    /// Characters of two cells each.
    Wide,
    /// A tab (`text` is empty, `width` cells).
    Tab,
    /// Control characters, drawn as control pictures (`text` holds the pictures).
    Ctrl,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Run {
    /// First cell (absolute in the line).
    pub cell: usize,
    pub width: usize,
    pub kind: RunKind,
    pub text: String,
    /// Style class (`highlight::CLASSES`), 0 = plain (design 008).
    pub style: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameLine {
    pub line: usize,
    pub runs: Vec<Run>,
    /// Selected cell ranges `[from, to)` of this line (absolute cells).
    pub sel: Vec<[usize; 2]>,
    /// The selection goes on past the end of the line (draw the line break selected).
    pub sel_eol: bool,
    /// Width of the line in cells.
    pub width: usize,
    /// Long line (design 002 E3): one cell per character, shown as a window.
    pub long: bool,
    /// Search matches `[from, to, kind]` in cells; kind 1 = the selected one (design 006).
    pub marks: Vec<[usize; 3]>,
    /// Marked words `[from, to, colour 0…9]` in cells (design 007 E6).
    pub markers: Vec<[usize; 3]>,
    /// Width of the leading whitespace in cells (indentation guides, design 009); blank lines
    /// take the indentation of the line above.
    pub indent: usize,
    /// Rows from the top of the view to this line (negative: partly scrolled away).
    pub row: f64,
    /// Soft wrap: first cells of the rows after the first (runs never cross them).
    pub wraps: Vec<usize>,
    /// Colour values `[from, to, rgba]`: characters, colour as 0xRRGGBBAA (design 018).
    pub colors: Vec<[u32; 3]>,
    /// Markers of the page `[from, to, index into Frame::decos]` in cells (design 029).
    pub decos: Vec<[usize; 3]>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CaretPos {
    pub line: usize,
    /// Absolute cell in the line.
    pub cell: usize,
}

/// Where a caret is drawn: rows from the top of the view, cell within its row.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CaretXY {
    pub row: f64,
    pub x: usize,
}

/// The line of the caret as the input field of the view holds it (design 040): a screen reader
/// reads line, word and character there with its own means. Never more than
/// [`MIRROR_CHARS`](super::MIRROR_CHARS) characters – of a long line a window around the caret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mirror {
    /// 0-based line of the caret.
    pub line: usize,
    /// The character of the line `text` starts at (0 unless the line is long).
    pub start: usize,
    pub text: String,
    /// The selection inside `text`, counted in UTF-16 units as a text field counts: where it
    /// began and where the caret is (equal: no selection). A selection that reaches into other
    /// lines ends at the start or the end of `text`.
    pub anchor: usize,
    pub head: usize,
}

/// Everything the UI needs to draw the editor (design 003 E1).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub seq: u64,
    pub info: DocInfo,
    /// Scroll position: first visible line (fraction = part of a line scrolled away).
    pub top: f64,
    /// Scroll position in cells.
    pub left: f64,
    pub first_line: usize,
    pub lines: Vec<FrameLine>,
    /// Widest line seen so far (horizontal scroll range).
    pub max_width: usize,
    /// Carets in document order.
    pub carets: Vec<CaretPos>,
    /// Where each caret is drawn (same order as `carets`).
    pub caret_xy: Vec<CaretXY>,
    /// Index of the primary caret (IME window, status bar).
    pub primary: usize,
    /// Primary caret as line/character (0-based) for the status bar.
    pub caret_line: usize,
    pub caret_ch: usize,
    /// Where the primary selection started (0-based; the caret when nothing is selected) – with
    /// the caret it gives the selection's range (design 027 E4).
    pub anchor_line: usize,
    pub anchor_ch: usize,
    pub sel_chars: usize,
    pub sel_lines: usize,
    pub overwrite: bool,
    pub tab_width: usize,
    pub insert_spaces: bool,
    /// A hint for the UI: `clipboard_empty`, `no_match`, `replaced:N`, `invalid_search` …
    pub notice: Option<String>,
    /// A search is active (matches are highlighted).
    pub search: bool,
    /// More than one cursor (Escape goes back to one).
    pub multi: bool,
    /// Language of the highlighting, `None` = plain text.
    pub language: Option<String>,
    /// The highlighting of the view started fresh (far jump in a big file, design 008 E3).
    pub approx_highlight: bool,
    /// The primary selection when it is short and on one line (to prefill the find field).
    pub selection_text: Option<String>,
    /// Soft wrap is on (no horizontal scrolling except for long lines).
    pub wrap: bool,
    /// Changes when search or markers change (the overview asks again, design 010 E3).
    pub deco: u64,
    /// The gutter has a column of colour swatches: once a colour showed up in this document it
    /// stays, so the gutter does not jump while scrolling (design 018).
    pub color_column: bool,
    /// The colour value at the primary caret (`#rrggbb[aa]`) for the status bar.
    pub caret_color: Option<String>,
    /// The marked words by colour (session file, design 019).
    pub marker_words: Vec<Option<String>>,
    /// Colour of the marked word at the primary caret (status bar count, design 019).
    pub caret_marker: Option<usize>,
    /// Arithmetic at the caret (prompt 020).
    pub hint: Option<MathHint>,
    pub completion: Option<Completion>,
    /// The session refuses edits (design 025 E1).
    pub read_only: bool,
    /// The session follows the end of its file (design 038 B).
    pub follow: bool,
    /// The line of the caret for the input field of the view, where a screen reader reads it
    /// (design 040) – `None` with several cursors or a block selection.
    pub mirror: Option<Mirror>,
    /// A snippet is being filled in: Tab goes to the next placeholder, Escape ends it (030).
    pub snippet: bool,
    /// The markers of the page in view (design 029); the lines point into this list.
    pub decos: Vec<super::deco::DecoInfo>,
    /// The gutter has a column for marker symbols.
    pub deco_column: bool,
}
