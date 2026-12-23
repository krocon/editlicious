//! Loading a text file into a rope (design 002 E4/E5): streamed in blocks, encoding from the BOM,
//! strict UTF-8 or a guess (`chardetng`), line endings counted on the way, cancellable.
//!
//! Design 032: UTF-16 without a BOM is recognised in the head block (E1), a few NUL bytes in
//! text do not make a file binary (E2), and the legacy encoding is guessed where the file
//! stops being UTF-8 instead of at its start (E3).

use super::model::LineEnding;
use crate::error::{FsError, FsErrorCode};
use encoding_rs::{
    BIG5, DecoderResult, EUC_JP, EUC_KR, Encoder, EncoderResult, Encoding, GB18030, GBK, SHIFT_JIS,
    UTF_8, UTF_16BE, UTF_16LE, WINDOWS_1252,
};
use ropey::{Rope, RopeBuilder};
use std::fs::{self, File, Metadata};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};
use web_time::Instant;

/// Size of a read block.
pub const CHUNK: usize = 4 << 20;
/// Larger files are refused (design 002 E4).
pub const MAX_FILE_BYTES: u64 = 4 << 30;
/// UTF-16 without a BOM is looked for in this much of the head block (design 032 E1).
const UTF16_SAMPLE: usize = 64 << 10;
/// Guessing a legacy encoding (design 032 E3): how far back the line start is looked for, …
const SNIFF_BACK: usize = 64 << 10;
/// … how much valid UTF-8 before the first broken byte is counted, …
const SNIFF_HISTORY: usize = 1 << 20;
/// … how much is read after it at most (the cost must not grow with the file), …
const SNIFF_MAX: usize = 8 << 20;
/// … and how many non-ASCII bytes are enough for `chardetng`.
const SNIFF_ENOUGH: usize = 16 << 10;
/// Read step while sniffing.
const SNIFF_STEP: usize = 64 << 10;
/// Progress events at most this often.
const PROGRESS_EVERY: Duration = Duration::from_millis(50);

/// How often each line ending occurs.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct LineEndingStats {
    pub lf: u64,
    pub crlf: u64,
    pub cr: u64,
}

impl LineEndingStats {
    /// The most frequent line ending; ties go to LF, then CRLF. `None` for a single-line text.
    pub fn dominant(&self) -> Option<LineEnding> {
        if self.lf == 0 && self.crlf == 0 && self.cr == 0 {
            return None;
        }
        Some(if self.lf >= self.crlf && self.lf >= self.cr {
            LineEnding::Lf
        } else if self.crlf >= self.cr {
            LineEnding::Crlf
        } else {
            LineEnding::Cr
        })
    }

    pub fn mixed(&self) -> bool {
        [self.lf, self.crlf, self.cr]
            .iter()
            .filter(|&&n| n > 0)
            .count()
            > 1
    }
}

/// Counts line endings in a text that arrives in pieces (a CRLF may be split between two).
#[derive(Debug, Default)]
pub struct LineEndingCounter {
    stats: LineEndingStats,
    pending_cr: bool,
}

impl LineEndingCounter {
    /// A counter for text that follows a CR: that CR is counted here – as a CRLF if the text
    /// starts with LF, else on its own (design 038: a file read in the middle of a CRLF).
    pub fn after_cr() -> Self {
        Self {
            stats: LineEndingStats::default(),
            pending_cr: true,
        }
    }

    pub fn feed(&mut self, text: &str) {
        let bytes = text.as_bytes();
        if bytes.is_empty() {
            return;
        }
        let mut start = 0;
        if self.pending_cr {
            self.pending_cr = false;
            if bytes[0] == b'\n' {
                self.stats.crlf += 1;
                start = 1;
            } else {
                self.stats.cr += 1;
            }
        }
        let rest = &bytes[start..];
        let mut hits = memchr::memchr2_iter(b'\n', b'\r', rest);
        while let Some(i) = hits.next() {
            if rest[i] == b'\n' {
                self.stats.lf += 1;
            } else if i + 1 == rest.len() {
                // a CR at the end of a piece waits for the next piece
                self.pending_cr = true;
            } else if rest[i + 1] == b'\n' {
                self.stats.crlf += 1;
                hits.next(); // the LF of this CRLF
            } else {
                self.stats.cr += 1;
            }
        }
    }

    pub fn finish(mut self) -> LineEndingStats {
        if self.pending_cr {
            self.stats.cr += 1;
        }
        self.stats
    }
}

/// A file decoded into a rope.
#[derive(Debug)]
pub struct Loaded {
    pub rope: Rope,
    pub encoding: &'static Encoding,
    pub bom: bool,
    pub stats: LineEndingStats,
    pub decode_errors: bool,
    /// The head block holds NUL bytes that were kept as text (design 032 E2).
    pub nul_bytes: bool,
    /// The encoding would write this text with other bytes than the file has (design 035 E9):
    /// saving without a change would change the file – it asks first.
    pub inexact: bool,
    pub file_size: u64,
    pub mtime: Option<SystemTime>,
}

/// What the user decided about a file (design 032 E5): read it in this encoding, or read it
/// as text although it does not look like text.
#[derive(Debug, Clone, Copy, Default)]
pub struct LoadOptions {
    pub encoding: Option<&'static Encoding>,
    pub as_text: bool,
}

struct Decoded {
    rope: Rope,
    stats: LineEndingStats,
    errors: bool,
    /// The encoding the text was read in – a guess when strict UTF-8 failed.
    encoding: &'static Encoding,
    inexact: bool,
}

/// Checks while a file is decoded that encoding the text again gives the bytes of the file
/// (design 035 E9, found by the random tests). Only the multi-byte legacy encodings need it:
/// they know some characters under two byte sequences (Shift_JIS "≒": 0x81E0 and 0x8790), and
/// GBK and gb18030 share one decoder but write "€" and everything beyond GBK differently.
/// Single-byte encodings and UTF-8/16 are exact by construction.
struct RoundTrip {
    /// The encodings that may turn out to be the file's, each with its encoder; one that wrote
    /// other bytes is dropped.
    candidates: Vec<(&'static Encoding, Encoder)>,
    /// Bytes of the file the decoder has taken but not yet turned into text (the start of a
    /// character at the end of a block).
    carry: Vec<u8>,
    scratch: Vec<u8>,
}

impl RoundTrip {
    /// `guessed`: the encoding was not chosen by the user – its sibling may fit better.
    fn new(encoding: &'static Encoding, guessed: bool) -> Option<Self> {
        let multi_byte = [SHIFT_JIS, EUC_JP, EUC_KR, GBK, GB18030, BIG5];
        if !multi_byte.contains(&encoding) {
            return None;
        }
        let mut list = vec![encoding];
        if guessed && encoding == GBK {
            list.push(GB18030);
        }
        Some(Self {
            candidates: list.into_iter().map(|e| (e, e.new_encoder())).collect(),
            carry: Vec::new(),
            scratch: vec![0u8; 64 << 10],
        })
    }

    /// `src`: the bytes just decoded, `text`: what they became.
    fn feed(&mut self, src: &[u8], text: &str, last: bool) {
        if self.candidates.is_empty() {
            return;
        }
        self.carry.extend_from_slice(src);
        let file = std::mem::take(&mut self.carry);
        let scratch = &mut self.scratch;
        let mut matched = 0;
        self.candidates.retain_mut(|(_, encoder)| {
            let (mut rest, mut at) = (text, 0usize);
            loop {
                let (result, read, written) =
                    encoder.encode_from_utf8_without_replacement(rest, scratch, last);
                if file.get(at..at + written) != Some(&scratch[..written]) {
                    return false;
                }
                at += written;
                rest = &rest[read..];
                match result {
                    EncoderResult::InputEmpty => break,
                    EncoderResult::OutputFull => {}
                    EncoderResult::Unmappable(_) => return false,
                }
            }
            matched = at;
            // what is left is the start of one character at most
            file.len() - at <= 8 && (!last || at == file.len())
        });
        self.carry = file[matched.min(file.len())..].to_vec();
    }

    /// The encoding that reproduces the file, if any.
    fn exact(&self) -> Option<&'static Encoding> {
        self.candidates.first().map(|(e, _)| *e)
    }
}

/// Reads `path` as text. `progress(loaded, total)` is called at most every 50 ms;
/// `cancel` stops the work (error `cancelled`).
pub fn load_file(
    path: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Loaded, FsError> {
    load_file_with(path, &LoadOptions::default(), cancel, progress)
}

/// Reads `path` in the given encoding ("reopen with encoding", design 010 E2): no guessing,
/// no binary check; a BOM of that encoding is skipped and kept.
pub fn load_file_as(
    path: &Path,
    encoding: &'static Encoding,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Loaded, FsError> {
    let opts = LoadOptions {
        encoding: Some(encoding),
        as_text: false,
    };
    load_file_with(path, &opts, cancel, progress)
}

/// A regular file that is not too large.
fn file_meta(path: &Path) -> Result<Metadata, FsError> {
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&e, path))?;
    if meta.is_dir() {
        return Err(FsError::new(
            FsErrorCode::IsADirectory,
            "is a directory",
            Some(path),
        ));
    }
    if !meta.is_file() {
        // /dev/zero would be read forever, a FIFO blocks (design 013 review #5)
        return Err(FsError::new(
            FsErrorCode::NotAFile,
            "not a regular file",
            Some(path),
        ));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(FsError::new(
            FsErrorCode::FileTooLarge,
            format!("{} bytes", meta.len()),
            Some(path),
        ));
    }
    Ok(meta)
}

/// Reads `path` as text the way `opts` says (design 032 E5): with `encoding` there is no
/// guessing and no binary check; with `as_text` a file that does not look like text is read
/// anyway (BOM, UTF-16, UTF-8 or a guess, as usual).
pub fn load_file_with(
    path: &Path,
    opts: &LoadOptions,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Loaded, FsError> {
    let io_err = |e: io::Error| FsError::from_io(&e, path);
    let meta = file_meta(path)?;
    let total = meta.len();
    let mut head = vec![0u8; CHUNK.min(total as usize)];
    let n = read_up_to(&mut File::open(path).map_err(io_err)?, &mut head).map_err(io_err)?;
    head.truncate(n);

    let mut nul_bytes = false;
    let (encoding, bom_len, strict) = if let Some(encoding) = opts.encoding {
        let bom_len = match Encoding::for_bom(&head) {
            Some((enc, len)) if enc == encoding => len,
            _ => 0,
        };
        (encoding, bom_len, false)
    } else if let Some((enc, len)) = Encoding::for_bom(&head) {
        (enc, len, false)
    } else if memchr::memchr(0, &head).is_none() {
        (UTF_8, 0, true)
    } else if let Some(enc) = detect_utf16(&head, head.len() as u64 == total) {
        (enc, 0, false)
    } else if opts.as_text || looks_like_text(&head) {
        // a NUL stays a NUL: a character like any other (shown as ␀)
        nul_bytes = true;
        (UTF_8, 0, true)
    } else {
        return Err(FsError::new(
            FsErrorCode::BinaryFile,
            "does not look like text",
            Some(path),
        ));
    };
    drop(head);
    let chosen = opts.encoding.is_some();
    let d = decode(
        path, encoding, bom_len, strict, !chosen, total, cancel, progress,
    )?;
    Ok(Loaded {
        rope: d.rope,
        encoding: d.encoding,
        bom: bom_len > 0,
        stats: d.stats,
        decode_errors: d.errors,
        nul_bytes,
        inexact: d.inexact,
        file_size: total,
        mtime: meta.modified().ok(),
    })
}

/// UTF-16 without a BOM (design 032 E1), judged on the first 64 KiB read as 16-bit units in
/// each byte order – see [`utf16_evidence`]. If both byte orders pass, the clearer one wins;
/// without a clear winner nothing is detected (the user is asked instead).
pub fn detect_utf16(head: &[u8], whole_file: bool) -> Option<&'static Encoding> {
    let cut = head.len() > UTF16_SAMPLE || !whole_file;
    let sample = &head[..head.len().min(UTF16_SAMPLE) & !1];
    if sample.is_empty() {
        return None;
    }
    let le = utf16_evidence(sample, true, cut);
    let be = utf16_evidence(sample, false, cut);
    match (le, be) {
        (Some(_), None) => Some(UTF_16LE),
        (None, Some(_)) => Some(UTF_16BE),
        (Some(l), Some(b)) if l > 2 * b => Some(UTF_16LE),
        (Some(l), Some(b)) if b > 2 * l => Some(UTF_16BE),
        _ => None,
    }
}

/// A byte of plain ASCII text.
fn ascii_text_byte(b: u8) -> bool {
    matches!(b, 0x09 | 0x0A | 0x0D | 0x20..=0x7E)
}

/// How much `sample` looks like UTF-16 text in this byte order: `None` = it does not, else
/// the number of ASCII characters (white space counted twice).
///
/// - It must hold nothing that text never holds: U+0000, other control characters, lone
///   surrogates, non-characters. Binary data and UTF-32 fail here.
/// - Either at least half of it is ASCII (every second byte is 0),
/// - or it has white space, at least one ASCII character in 512, and at most 90 % of the
///   other units are two bytes of ASCII text – that is what single-byte text with a stray
///   NUL byte looks like, while CJK, Cyrillic or Greek in UTF-16 never comes close.
fn utf16_evidence(sample: &[u8], le: bool, cut: bool) -> Option<usize> {
    let units = sample.len() / 2;
    let unit = |i: usize| {
        let pair = [sample[2 * i], sample[2 * i + 1]];
        if le {
            u16::from_le_bytes(pair)
        } else {
            u16::from_be_bytes(pair)
        }
    };
    let (mut ascii, mut white, mut two_ascii) = (0usize, 0usize, 0usize);
    let mut i = 0;
    while i < units {
        let u = unit(i);
        i += 1;
        match u {
            0x09 | 0x0A | 0x0D | 0x20 => {
                ascii += 1;
                white += 1;
            }
            0x21..=0x7E => ascii += 1,
            // control characters (NUL above all) and non-characters: not text
            0x00..=0x1F | 0x7F..=0x9F | 0xFFFE | 0xFFFF => return None,
            0xD800..=0xDBFF => {
                if i < units {
                    if !(0xDC00..=0xDFFF).contains(&unit(i)) {
                        return None;
                    }
                    i += 1;
                } else if !cut {
                    return None;
                }
            }
            0xDC00..=0xDFFF => return None,
            _ => {
                if ascii_text_byte((u >> 8) as u8) && ascii_text_byte(u as u8) {
                    two_ascii += 1;
                }
            }
        }
    }
    let mostly_ascii = ascii * 2 >= units;
    let other_script = white > 0 && ascii * 512 >= units && two_ascii * 10 <= (units - ascii) * 9;
    (mostly_ascii || other_script).then_some(ascii + white)
}

/// A head block with NUL bytes that is text all the same (design 032 E2): a log with some
/// NUL bytes left by a crash. Text has next to no other control bytes (at most 1 % of what
/// is not NUL – tab, line breaks, form feed and ESC do not count), and NUL is not most of it.
pub fn looks_like_text(head: &[u8]) -> bool {
    let (mut nul, mut ctrl) = (0usize, 0usize);
    for &b in head {
        match b {
            0 => nul += 1,
            0x09 | 0x0A | 0x0C | 0x0D | 0x1B => {}
            0x01..=0x1F | 0x7F => ctrl += 1,
            _ => {}
        }
    }
    nul * 2 <= head.len() && ctrl * 100 <= head.len() - nul
}

/// What a file is that failed strict UTF-8 (design 032 E3).
#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    /// Valid multi-byte characters clearly outnumber the broken bytes: UTF-8 with "�".
    MostlyUtf8,
    Legacy(&'static Encoding),
}

/// Number of multi-byte characters in valid UTF-8 (their lead bytes).
fn multibyte_chars(valid: &[u8]) -> usize {
    valid.iter().filter(|&&b| b >= 0xC0).count()
}

/// Valid multi-byte characters and broken sequences in `bytes` (a cut at the end is neither).
fn utf8_stats(bytes: &[u8]) -> (usize, usize) {
    let (mut good, mut bad) = (0usize, 0usize);
    let mut rest = bytes;
    loop {
        match std::str::from_utf8(rest) {
            Ok(s) => return (good + multibyte_chars(s.as_bytes()), bad),
            Err(e) => {
                good += multibyte_chars(&rest[..e.valid_up_to()]);
                match e.error_len() {
                    Some(len) => {
                        bad += 1;
                        rest = &rest[e.valid_up_to() + len..];
                    }
                    None => return (good, bad),
                }
            }
        }
    }
}

/// Judges the file around `fail_at`, the first byte that is not UTF-8: is it UTF-8 with a few
/// broken bytes, or a legacy encoding – and which? `chardetng` reads from the start of that
/// line (so no multi-byte character is cut) until it has seen enough non-ASCII bytes; at
/// most [`SNIFF_MAX`] bytes, wherever in the file that is.
fn sniff(path: &Path, fail_at: u64, total: u64) -> Result<Verdict, FsError> {
    let io_err = |e: io::Error| FsError::from_io(&e, path);
    let mut file = File::open(path).map_err(io_err)?;
    // valid UTF-8 before the first broken byte
    let back = (SNIFF_HISTORY as u64).min(fail_at);
    file.seek(SeekFrom::Start(fail_at - back)).map_err(io_err)?;
    let mut history = vec![0u8; back as usize];
    let n = read_up_to(&mut file, &mut history).map_err(io_err)?;
    history.truncate(n);
    let near = &history[history.len().saturating_sub(SNIFF_BACK)..];
    let line_start = memchr::memrchr(b'\n', near).map_or(0, |i| i + 1);

    let mut det = chardetng::EncodingDetector::new(chardetng::Iso2022JpDetection::Deny);
    det.feed(&near[line_start..], false);
    let mut good = multibyte_chars(&history);
    drop(history);

    let mut window: Vec<u8> = Vec::new();
    let mut non_ascii = 0usize;
    let mut eof = false;
    while !eof && window.len() < SNIFF_MAX && non_ascii < SNIFF_ENOUGH {
        let from = window.len();
        window.resize(from + SNIFF_STEP, 0);
        let n = read_up_to(&mut file, &mut window[from..]).map_err(io_err)?;
        window.truncate(from + n);
        eof = n < SNIFF_STEP || fail_at + window.len() as u64 >= total;
        non_ascii += window[from..].iter().filter(|&&b| b >= 0x80).count();
        det.feed(&window[from..], eof);
    }
    let (more_good, bad) = utf8_stats(&window);
    good += more_good;
    if good > 0 && bad * 10 <= good {
        return Ok(Verdict::MostlyUtf8);
    }
    let guess = det.guess(None, chardetng::Utf8Detection::Deny);
    Ok(Verdict::Legacy(if guess == UTF_8 {
        WINDOWS_1252
    } else {
        guess
    }))
}

/// Decodes the file into a rope. `strict` = UTF-8 that must be valid: at the first broken
/// byte the file is judged there ([`sniff`]) and read on as UTF-8 with "�" or in the guessed
/// legacy encoding – in place when everything before was ASCII, else from the start.
#[allow(clippy::too_many_arguments)]
fn decode(
    path: &Path,
    encoding: &'static Encoding,
    skip: usize,
    strict: bool,
    guessed: bool,
    total: u64,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Decoded, FsError> {
    let io_err = |e: io::Error| FsError::from_io(&e, path);
    let output_full = || FsError::new(FsErrorCode::Io, "decoder output full", Some(path));
    let mut file = File::open(path).map_err(io_err)?;
    let mut encoding = encoding;
    let mut decoder = encoding.new_decoder_without_bom_handling();
    let mut strict = strict;
    // a BOM-less file read in a legacy encoding straight away (chosen, or a BOM said so)
    let mut verify = if strict || skip > 0 {
        None
    } else {
        RoundTrip::new(encoding, guessed)
    };
    let mut ascii_so_far = true;
    let mut builder = RopeBuilder::new();
    let mut counter = LineEndingCounter::default();
    let mut buf = vec![0u8; CHUNK];
    let mut out = String::new();
    let mut loaded = 0u64;
    let mut errors = false;
    let mut last_progress = Instant::now();
    let mut skip = skip;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(FsError::new(
                FsErrorCode::Cancelled,
                "cancelled",
                Some(path),
            ));
        }
        let n = read_up_to(&mut file, &mut buf).map_err(io_err)?;
        let last = n < buf.len();
        let src_at = loaded + skip.min(n) as u64;
        loaded += n as u64;
        if loaded > MAX_FILE_BYTES {
            // the file grows while we read it
            return Err(FsError::new(
                FsErrorCode::FileTooLarge,
                format!("{loaded} bytes"),
                Some(path),
            ));
        }
        let mut src = &buf[skip.min(n)..n];
        skip = 0;
        out.clear();
        let need = decoder
            .max_utf8_buffer_length(src.len())
            .ok_or_else(|| FsError::new(FsErrorCode::FileTooLarge, "buffer", Some(path)))?;
        out.reserve(need);
        if strict {
            let (result, read) = decoder.decode_to_string_without_replacement(src, &mut out, last);
            match result {
                DecoderResult::InputEmpty => {
                    ascii_so_far = ascii_so_far && src.is_ascii();
                    src = &[];
                }
                DecoderResult::Malformed(bad_len, extra) => {
                    // the broken sequence may have begun in the block before
                    let seq_end = read - extra as usize;
                    let seq_start = seq_end.checked_sub(bad_len as usize);
                    let fail_at = (src_at + seq_end as u64).saturating_sub(bad_len as u64);
                    strict = false;
                    match sniff(path, fail_at, total)? {
                        Verdict::MostlyUtf8 => {
                            out.push('\u{FFFD}');
                            errors = true;
                            src = &src[read..];
                        }
                        Verdict::Legacy(guess) => match seq_start {
                            Some(start) if ascii_so_far && src[..start].is_ascii() => {
                                // ASCII reads the same in every encoding guessed: go on here
                                encoding = guess;
                                decoder = guess.new_decoder_without_bom_handling();
                                // the ASCII before is the same bytes in all of them
                                verify = RoundTrip::new(guess, true);
                                src = &src[start..];
                            }
                            _ => {
                                return decode(
                                    path, guess, 0, false, true, total, cancel, progress,
                                );
                            }
                        },
                    }
                }
                DecoderResult::OutputFull => return Err(output_full()),
            }
        }
        if !strict {
            let need = decoder
                .max_utf8_buffer_length(src.len())
                .ok_or_else(|| FsError::new(FsErrorCode::FileTooLarge, "buffer", Some(path)))?;
            out.reserve(need);
            let before = out.len();
            let (result, _read, had_errors) = decoder.decode_to_string(src, &mut out, last);
            if result != encoding_rs::CoderResult::InputEmpty {
                return Err(output_full());
            }
            errors |= had_errors;
            if let Some(v) = &mut verify {
                v.feed(src, &out[before..], last);
            }
        }
        counter.feed(&out);
        builder.append(&out);
        if last_progress.elapsed() >= PROGRESS_EVERY {
            progress(loaded, total);
            last_progress = Instant::now();
        }
        if last {
            break;
        }
    }
    progress(loaded, total);
    // the sibling that reproduces the bytes (gb18030 for a file guessed as GBK), else a note
    let exact = verify.as_ref().map(RoundTrip::exact);
    Ok(Decoded {
        rope: builder.finish(),
        stats: counter.finish(),
        errors,
        encoding: exact.flatten().unwrap_or(encoding),
        // unreadable bytes are reported on their own
        inexact: exact == Some(None) && !errors,
    })
}

/// Fills `buf` as far as the file allows; returns the number of bytes read.
fn read_up_to(file: &mut File, buf: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0;
    while filled < buf.len() {
        match file.read(&mut buf[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(filled)
}
