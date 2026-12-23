//! A file that grew (design 038 A): what was appended is read from where the document ends,
//! instead of reading the whole file again – 1 GB with three new lines costs three lines.
//!
//! Only when that is certain enough: the document is unchanged, the file is longer, and the old
//! content is still there – checked on samples (the start of the file and the part right before
//! the old end, each re-encoded from the document and compared with the bytes on disk), not on
//! the whole file. A rotated or rewritten file fails that check; so does a document whose bytes
//! cannot be reproduced from its text (unreadable bytes, an encoding with two spellings of a
//! character). Everything else is [`Tail::Rewritten`]: the caller reads the file whole – or
//! asks, when the document is changed.

use super::load::{CHUNK, LineEndingCounter, LineEndingStats, MAX_FILE_BYTES};
use super::{Document, EditBatch, save};
use crate::error::{FsError, FsErrorCode};
use encoding_rs::{
    BIG5, DecoderResult, EUC_JP, EUC_KR, Encoding, GB18030, GBK, SHIFT_JIS, UTF_8, UTF_16BE,
    UTF_16LE,
};
use ropey::Rope;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, Ordering};

/// Characters at the start and before the old end that are compared with the file.
const SAMPLE_CHARS: usize = 4096;

/// What happened to the file since the document last saw it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Tail {
    /// Nothing (same size, same modification time) – or an unnamed document.
    Unchanged,
    /// It grew and the new part is in the document now: `bytes` appended, `read` bytes read
    /// from disk for it (the samples and the new part – never the old content).
    Appended { bytes: u64, read: u64 },
    /// Changed in another way, or appending is not certain: read it whole (or ask).
    Rewritten,
    /// The file is gone.
    Missing,
}

/// Encodings a decoder can start in at any character boundary (no state between characters).
fn appendable(e: &'static Encoding) -> bool {
    e == UTF_8
        || e == UTF_16LE
        || e == UTF_16BE
        || e.is_single_byte()
        || [SHIFT_JIS, EUC_JP, EUC_KR, GBK, GB18030, BIG5].contains(&e)
}

fn read_at(file: &mut File, at: u64, buf: &mut [u8]) -> io::Result<usize> {
    file.seek(SeekFrom::Start(at))?;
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

/// What decoding the new part gave so far.
struct Decoded {
    /// Bytes of the file that became text.
    consumed: u64,
    chars: usize,
}

impl Document {
    /// Looks at the file and, if it only grew, appends what is new (see the module). Not an
    /// edit: no undo step, the document stays unchanged ("not dirty"); size, modification time
    /// and revision follow. `cancel` stops a long append (`cancelled`, nothing appended).
    pub fn refresh_from_disk(&mut self, cancel: &AtomicBool) -> Result<Tail, FsError> {
        let Some(path) = self.path.clone() else {
            return Ok(Tail::Unchanged);
        };
        let meta = match fs::metadata(&path) {
            Ok(m) if m.is_file() => m,
            Ok(_) => return Ok(Tail::Missing),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Tail::Missing),
            Err(e) => return Err(FsError::from_io(&e, &path)),
        };
        let (size, mtime) = (meta.len(), meta.modified().ok());
        if size == self.file_size && mtime == self.disk_mtime {
            return Ok(Tail::Unchanged);
        }
        let certain = !self.dirty()
            && size > self.file_size
            && size <= MAX_FILE_BYTES
            && !self.decode_errors
            && !self.inexact
            && appendable(self.encoding);
        if !certain {
            return Ok(Tail::Rewritten);
        }
        let io_err = |e: io::Error| FsError::from_io(&e, &path);
        let mut file = File::open(&path).map_err(io_err)?;
        let mut read = 0u64;
        if !self.samples_match(&mut file, &mut read).map_err(io_err)? {
            return Ok(Tail::Rewritten);
        }
        // from here the rope changes; a clone shares its text and brings it back on failure
        let before = self.rope.clone();
        let old_chars = before.len_chars();
        let old_last_line = before.len_lines().saturating_sub(1);
        let ends_with_cr = old_chars > 0 && before.char(old_chars - 1) == '\r';
        let mut counter = if ends_with_cr {
            LineEndingCounter::after_cr()
        } else {
            LineEndingCounter::default()
        };
        let decoded = match self.append_decoded(&mut file, size, cancel, &mut counter, &mut read) {
            Ok(Some(d)) => d,
            Ok(None) => {
                // bytes that are no text in this encoding: the whole file decides what it is
                self.rope = before;
                return Ok(Tail::Rewritten);
            }
            Err(e) => {
                self.rope = before;
                return Err(match e.kind() {
                    io::ErrorKind::Interrupted => {
                        FsError::new(FsErrorCode::Cancelled, "cancelled", Some(&path))
                    }
                    _ => io_err(e),
                });
            }
        };
        if decoded.consumed == 0 {
            // only the first bytes of a character arrived: the next look brings it whole
            return Ok(Tail::Unchanged);
        }
        self.count_breaks(counter.finish(), ends_with_cr, old_last_line == 0);
        self.changed_from = Some(
            self.changed_from
                .map_or(old_last_line, |l| l.min(old_last_line)),
        );
        if let Some(log) = self.edits.as_mut() {
            log.push(EditBatch::Changes(vec![(
                old_chars,
                old_chars,
                decoded.chars,
            )]));
        }
        self.revision += 1;
        // up to here the file is in the document; bytes held back keep it "changed on disk"
        self.file_size += decoded.consumed;
        self.disk_mtime = mtime;
        Ok(Tail::Appended {
            bytes: decoded.consumed,
            read,
        })
    }

    /// Are the start of the file and the part before the old end still what the document has?
    fn samples_match(&self, file: &mut File, read: &mut u64) -> io::Result<bool> {
        let chars = self.rope.len_chars();
        let n = chars.min(SAMPLE_CHARS);
        let encoded = |from: usize, to: usize, bom: bool| -> Option<Vec<u8>> {
            let part = Rope::from(self.rope.slice(from..to));
            let mut out = Vec::new();
            save::encode(&part, self.encoding, bom, &mut out).ok()?;
            Some(out)
        };
        let mut same = |at: u64, want: &[u8], read: &mut u64| -> io::Result<bool> {
            let mut have = vec![0u8; want.len()];
            let got = read_at(file, at, &mut have)?;
            *read += got as u64;
            Ok(got == want.len() && have == want)
        };
        let Some(head) = encoded(0, n, self.bom) else {
            return Ok(false);
        };
        if head.len() as u64 > self.file_size || !same(0, &head, read)? {
            return Ok(false);
        }
        let Some(tail) = encoded(chars - n, chars, false) else {
            return Ok(false);
        };
        let at = match self.file_size.checked_sub(tail.len() as u64) {
            Some(at) => at,
            None => return Ok(false),
        };
        same(at, &tail, read)
    }

    /// Decodes the file from the old end to `size` and appends the text. `None`: the bytes are
    /// not text in the document's encoding. An incomplete character at the very end is left
    /// for the next time (the writer is in the middle of it).
    fn append_decoded(
        &mut self,
        file: &mut File,
        size: u64,
        cancel: &AtomicBool,
        counter: &mut LineEndingCounter,
        read: &mut u64,
    ) -> io::Result<Option<Decoded>> {
        let enc = self.encoding;
        let mut decoder = enc.new_decoder_without_bom_handling();
        let mut buf = vec![0u8; CHUNK.min((size - self.file_size) as usize) + 8];
        // bytes of an incomplete character from the block before (UTF-8, UTF-16)
        let mut carry: Vec<u8> = Vec::new();
        let mut text = String::new();
        let mut at = self.file_size;
        let mut chars = 0usize;
        while at < size {
            if cancel.load(Ordering::Relaxed) {
                return Err(io::Error::from(io::ErrorKind::Interrupted));
            }
            let want = (buf.len() - carry.len()).min((size - at) as usize);
            buf[..carry.len()].copy_from_slice(&carry);
            let got = read_at(file, at, &mut buf[carry.len()..carry.len() + want])?;
            if got == 0 {
                break; // the file got shorter meanwhile
            }
            *read += got as u64;
            at += got as u64;
            let last = at >= size;
            let block = &buf[..carry.len() + got];
            text.clear();
            let used = if enc == UTF_8 {
                match std::str::from_utf8(block) {
                    Ok(s) => {
                        text.push_str(s);
                        block.len()
                    }
                    // cut inside a character at the end of the block
                    Err(e) if e.error_len().is_none() => {
                        let whole = std::str::from_utf8(&block[..e.valid_up_to()]);
                        text.push_str(whole.unwrap_or(""));
                        e.valid_up_to()
                    }
                    Err(_) => return Ok(None),
                }
            } else if enc == UTF_16LE || enc == UTF_16BE {
                let mut units: Vec<u16> = block
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|p| {
                        if enc == UTF_16LE {
                            u16::from_le_bytes([p[0], p[1]])
                        } else {
                            u16::from_be_bytes([p[0], p[1]])
                        }
                    })
                    .collect();
                // half a surrogate pair waits for its other half
                if units.last().is_some_and(|u| (0xD800..=0xDBFF).contains(u)) {
                    units.pop();
                }
                for c in char::decode_utf16(units.iter().copied()) {
                    match c {
                        Ok(c) => text.push(c),
                        Err(_) => return Ok(None),
                    }
                }
                units.len() * 2
            } else {
                text.reserve(decoder.max_utf8_buffer_length(block.len()).unwrap_or(0));
                let (result, used) =
                    decoder.decode_to_string_without_replacement(block, &mut text, last);
                if result != DecoderResult::InputEmpty {
                    return Ok(None);
                }
                used
            };
            carry.clear();
            carry.extend_from_slice(&block[used..]);
            if carry.len() > 4 {
                return Ok(None);
            }
            if !text.is_empty() {
                counter.feed(&text);
                chars += text.chars().count();
                let end = self.rope.len_chars();
                self.rope.insert(end, &text);
            }
        }
        // what is still carried was read but is not in the document
        Ok(Some(Decoded {
            consumed: (at - self.file_size) - carry.len() as u64,
            chars,
        }))
    }

    /// The line endings after an append: `new` counts what was appended (and the CR the old
    /// text ended with, if it did); `single_line`: the old text had no line break.
    fn count_breaks(&mut self, new: LineEndingStats, ended_with_cr: bool, single_line: bool) {
        match self.break_stats.as_mut() {
            // the text is what was loaded: exact
            Some(all) => {
                if ended_with_cr {
                    // counted again in `new`, as a CRLF or on its own
                    all.cr = all.cr.saturating_sub(1);
                }
                all.lf += new.lf;
                all.crlf += new.crlf;
                all.cr += new.cr;
                let all = *all;
                if single_line || all.dominant().is_some_and(|d| d != self.line_ending) {
                    self.line_ending = all.dominant().unwrap_or(self.line_ending);
                }
                self.mixed_line_endings = all.mixed();
            }
            // edited and saved since it was loaded: the counts are gone, the flags follow
            None => {
                if single_line {
                    self.line_ending = new.dominant().unwrap_or(self.line_ending);
                    self.mixed_line_endings = new.mixed();
                } else if let Some(d) = new.dominant() {
                    self.mixed_line_endings |= new.mixed() || d != self.line_ending;
                }
            }
        }
    }
}
