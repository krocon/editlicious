//! The journal of unsaved changes for recovery after a crash (design 036): what was done to a
//! document since it was loaded or saved, written to a file of its own – never next to the
//! user's file – so that the text can be rebuilt after the process died.
//!
//! One file is one *generation* of one document: a header, optionally the whole text (a
//! snapshot), then records appended as the user works. The text of a generation is its base
//! with the records applied in order:
//!
//! - base **file**: the user's file as it was loaded (path, size, modification time and a hash
//!   over samples of it; read again in the same encoding) – a 1 GB file is never copied;
//! - base **snapshot**: the text itself, in the journal file (small documents, unnamed ones
//!   that were not seen empty, and after a change too large to journal);
//! - base **empty**: a new document.
//!
//! Format: frames `[length u32 LE][FNV-1a 64 of the payload, LE][payload]`, the payload starting
//! with a tag byte – `H` header (JSON), `T` a piece of snapshot text (UTF-8), `E` end of the
//! snapshot (JSON), `R` a record (JSON). A frame that is cut off or does not match its hash
//! ends the journal: everything before it counts (the last seconds before a crash may be
//! missing, never the rest).
//!
//! Pure file and text work, no Tauri. The WebAssembly build compiles it and never calls it.

use super::load::{LoadOptions, load_file_with};
use super::model::LineEnding;
use super::{Document, encoding_for_label};
use crate::error::{FsError, FsErrorCode};
/// The text type of a snapshot (for crates that do not depend on `ropey` themselves).
pub use ropey::Rope;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{SystemTime, UNIX_EPOCH};

pub const VERSION: u32 = 1;
/// File name ending of a journal.
pub const EXTENSION: &str = "edj";
/// Records kept in memory between two flushes at most; beyond it the document asks for a
/// snapshot instead (a "replace all" in 1 GB is not journalled change by change).
pub const PENDING_CAP: usize = 32 << 20;
/// A generation grows to this size at most, then a snapshot starts the next one.
pub const JOURNAL_CAP: u64 = 64 << 20;
/// Documents up to this size are written whole at every flush – no dependence on their file.
pub const SMALL_TEXT: usize = 1 << 20;
/// Largest frame that is believed (a broken length must not allocate gigabytes).
const MAX_FRAME: usize = 16 << 20;
/// Snapshot text is written in pieces of about this size.
const TEXT_PIECE: usize = 1 << 20;
/// Bytes at the start and the end of a file, and of each of the samples between, that go into
/// its hash.
const SAMPLE_EDGE: usize = 64 << 10;
const SAMPLE_BLOCK: usize = 4 << 10;
const SAMPLES: u64 = 16;

// ---------------------------------------------------------------- records

/// One step from one text state to the next.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Record {
    /// Sorted, non-overlapping changes `(from, to, text)` in character offsets of the text
    /// before them.
    #[serde(rename = "c")]
    Changes(Vec<(usize, usize, String)>),
    /// Every line break becomes this one.
    #[serde(rename = "b")]
    AllBreaks(LineEnding),
    /// The kind of every line break in order (0 = LF, 1 = CRLF, 2 = CR) – the undo of
    /// [`Record::AllBreaks`] –, the document's line ending for new lines and whether its line
    /// endings are mixed.
    #[serde(rename = "k")]
    BreakKinds(Vec<u8>, LineEnding, bool),
}

impl Record {
    /// Roughly what the record costs in memory and on disk.
    fn bytes(&self) -> usize {
        match self {
            Record::Changes(c) => c.iter().map(|c| c.2.len() + 24).sum::<usize>() + 16,
            Record::AllBreaks(_) => 16,
            Record::BreakKinds(k, _, _) => k.len() * 2 + 16,
        }
    }
}

/// The records of a document since they were last taken ([`Document::take_journal`]).
#[derive(Debug, Default)]
pub struct Pending {
    pub records: Vec<Record>,
    pub bytes: usize,
    /// More happened than [`PENDING_CAP`] holds: the records are gone, a snapshot is needed.
    pub overflow: bool,
}

impl Pending {
    /// Keeps a record – or gives up on records when they get too large.
    pub(super) fn push(&mut self, size: usize, make: impl FnOnce() -> Record) {
        if self.overflow {
            return;
        }
        if self.bytes + size > PENDING_CAP {
            self.records.clear();
            self.bytes = 0;
            self.overflow = true;
            return;
        }
        let r = make();
        self.bytes += r.bytes();
        self.records.push(r);
    }

    pub fn is_empty(&self) -> bool {
        self.records.is_empty() && !self.overflow
    }
}

// ---------------------------------------------------------------- header

/// What identifies the user's file as the one the journal was made on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileId {
    pub size: u64,
    /// Modification time in nanoseconds since 1970; `None` where the platform has none.
    pub mtime_ns: Option<u64>,
    /// [`sample_hash`] of the file.
    pub sample: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Base {
    /// A new document.
    Empty,
    /// The user's file ([`Header::path`]) as identified by [`Header::file`].
    File,
    /// The text follows the header in this file.
    Snapshot,
}

/// The first frame of a journal: what the document is and what the records build on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub version: u32,
    pub base: Base,
    /// The user's file, if the document has one.
    pub path: Option<String>,
    /// The file as it was when the document was loaded or saved – for base `File` the text the
    /// records build on, else what "the file is still the one we knew" is checked against.
    pub file: Option<FileId>,
    pub encoding: String,
    pub bom: bool,
    pub line_ending: LineEnding,
    /// Milliseconds since 1970 when this generation was started.
    pub created_ms: u64,
}

impl Header {
    /// The header for `doc`; `file`: the identity of its file on disk, if it still is the one
    /// the document was loaded from.
    pub fn of(doc: &Document, base: Base, file: Option<FileId>) -> Self {
        Self {
            version: VERSION,
            base,
            path: doc.path.as_ref().map(|p| p.to_string_lossy().into_owned()),
            file,
            encoding: doc.encoding.name().to_owned(),
            bom: doc.bom,
            line_ending: doc.line_ending,
            created_ms: now_ms(),
        }
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn mtime_ns(t: Option<SystemTime>) -> Option<u64> {
    t.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos() as u64)
}

fn fnv(h: u64, bytes: &[u8]) -> u64 {
    bytes.iter().fold(h, |h, &b| {
        (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

const FNV_START: u64 = 0xcbf2_9ce4_8422_2325;

/// A hash over samples of a file: its start, its end and sixteen blocks between – at most
/// about 200 KiB are read, whatever the size. Together with size and modification time it
/// says "this is still the file" without reading a gigabyte.
pub fn sample_hash(path: &Path) -> io::Result<u64> {
    let mut f = File::open(path)?;
    let size = f.metadata()?.len();
    let mut h = fnv(FNV_START, &size.to_le_bytes());
    let mut buf = vec![0u8; SAMPLE_EDGE];
    let mut take = |f: &mut File, at: u64, len: usize, h: &mut u64| -> io::Result<()> {
        f.seek(SeekFrom::Start(at))?;
        let mut filled = 0;
        while filled < len {
            match f.read(&mut buf[filled..len])? {
                0 => break,
                n => filled += n,
            }
        }
        *h = fnv(*h, &buf[..filled]);
        Ok(())
    };
    take(&mut f, 0, SAMPLE_EDGE, &mut h)?;
    if size > SAMPLE_EDGE as u64 {
        for i in 1..=SAMPLES {
            take(&mut f, size / (SAMPLES + 1) * i, SAMPLE_BLOCK, &mut h)?;
        }
        take(&mut f, size - SAMPLE_EDGE as u64, SAMPLE_EDGE, &mut h)?;
    }
    Ok(h)
}

/// The identity of the file `doc` was loaded from – `None` when there is none or it is no
/// longer what the document knows (changed or deleted by another program).
pub fn file_id(doc: &Document) -> Option<FileId> {
    let path = doc.path.as_ref()?;
    let state = doc.disk_state();
    if state.changed || state.missing {
        return None;
    }
    Some(FileId {
        size: doc.file_size,
        mtime_ns: mtime_ns(doc.disk_mtime),
        sample: sample_hash(path).ok()?,
    })
}

/// Is the file at `path` still the one `id` describes?
pub fn file_matches(path: &Path, id: &FileId) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    meta.is_file()
        && meta.len() == id.size
        && mtime_ns(meta.modified().ok()) == id.mtime_ns
        && sample_hash(path).is_ok_and(|h| h == id.sample)
}

// ---------------------------------------------------------------- writing

fn write_frame(w: &mut impl Write, tag: u8, body: &[u8]) -> io::Result<u64> {
    let len = body.len() + 1;
    let hash = fnv(fnv(FNV_START, &[tag]), body);
    w.write_all(&(len as u32).to_le_bytes())?;
    w.write_all(&hash.to_le_bytes())?;
    w.write_all(&[tag])?;
    w.write_all(body)?;
    Ok(12 + len as u64)
}

fn json<T: Serialize>(value: &T) -> io::Result<Vec<u8>> {
    serde_json::to_vec(value).map_err(io::Error::other)
}

#[derive(Serialize, Deserialize)]
struct SnapshotEnd {
    bytes: u64,
    hash: u64,
}

/// A journal file open for appending.
#[derive(Debug)]
pub struct Writer {
    file: File,
    path: PathBuf,
    len: u64,
}

impl Writer {
    /// Starts a generation at `path`: header and – for base `Snapshot` – the text. Written to a
    /// temporary name and renamed, so a journal that exists is complete up to here. Only the
    /// user can read it.
    pub fn create(path: &Path, header: &Header, snapshot: Option<&Rope>) -> io::Result<Self> {
        let tmp = path.with_extension("tmp");
        let _ = fs::remove_file(&tmp);
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let result = (|| {
            let mut w = BufWriter::with_capacity(1 << 20, opts.open(&tmp)?);
            let mut len = write_frame(&mut w, b'H', &json(header)?)?;
            if let Some(rope) = snapshot {
                let (mut bytes, mut hash) = (0u64, FNV_START);
                let mut piece = String::with_capacity(TEXT_PIECE + 4096);
                let flush = |piece: &mut String, w: &mut BufWriter<File>| -> io::Result<u64> {
                    let n = write_frame(w, b'T', piece.as_bytes())?;
                    piece.clear();
                    Ok(n)
                };
                for chunk in rope.chunks() {
                    bytes += chunk.len() as u64;
                    hash = fnv(hash, chunk.as_bytes());
                    piece.push_str(chunk);
                    if piece.len() >= TEXT_PIECE {
                        len += flush(&mut piece, &mut w)?;
                    }
                }
                if !piece.is_empty() {
                    len += flush(&mut piece, &mut w)?;
                }
                len += write_frame(&mut w, b'E', &json(&SnapshotEnd { bytes, hash })?)?;
            }
            let file = w.into_inner().map_err(|e| e.into_error())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&tmp, path)?;
            Ok(len)
        })();
        match result {
            Ok(len) => Ok(Self {
                file: OpenOptions::new().append(true).open(path)?,
                path: path.to_path_buf(),
                len,
            }),
            Err(e) => {
                let _ = fs::remove_file(&tmp);
                Err(e)
            }
        }
    }

    /// Opens an existing journal to go on with it (after a recovery); `valid_len`: where its
    /// last good frame ends – a damaged tail is cut off.
    pub fn resume(path: &Path, valid_len: u64) -> io::Result<Self> {
        let file = OpenOptions::new().write(true).open(path)?;
        file.set_len(valid_len)?;
        drop(file);
        Ok(Self {
            file: OpenOptions::new().append(true).open(path)?,
            path: path.to_path_buf(),
            len: valid_len,
        })
    }

    /// Appends records and makes sure they are on disk.
    pub fn append(&mut self, records: &[Record]) -> io::Result<()> {
        if records.is_empty() {
            return Ok(());
        }
        let mut buf = Vec::with_capacity(4096);
        for r in records {
            write_frame(&mut buf, b'R', &json(r)?)?;
        }
        self.file.write_all(&buf)?;
        self.file.sync_data()?;
        self.len += buf.len() as u64;
        Ok(())
    }

    pub fn len(&self) -> u64 {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

// ---------------------------------------------------------------- reading

struct Frames<R: Read> {
    input: R,
    /// Where the last good frame ends.
    good: u64,
}

impl<R: Read> Frames<R> {
    /// The next frame as `(tag, body)`; `None` at the end – or at the first frame that is cut
    /// off or does not match its hash.
    fn next(&mut self) -> Option<(u8, Vec<u8>)> {
        let mut head = [0u8; 12];
        self.input.read_exact(&mut head).ok()?;
        let len = u32::from_le_bytes(head[..4].try_into().ok()?) as usize;
        let hash = u64::from_le_bytes(head[4..].try_into().ok()?);
        if len == 0 || len > MAX_FRAME {
            return None;
        }
        let mut payload = vec![0u8; len];
        self.input.read_exact(&mut payload).ok()?;
        if fnv(FNV_START, &payload) != hash {
            return None;
        }
        self.good += 12 + len as u64;
        let body = payload.split_off(1);
        Some((payload[0], body))
    }
}

/// What the offer at the next start needs to know about a journal – without reading its text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Summary {
    pub header: Header,
    /// The journal holds the whole text (it can be recovered whatever happened to the file).
    pub snapshot: bool,
    /// The user's file is still the one the journal was made on (`true` for unnamed documents).
    pub base_intact: bool,
}

fn damaged(path: &Path, why: &str) -> FsError {
    FsError::new(FsErrorCode::RecoveryDamaged, why, Some(path))
}

fn read_header(path: &Path) -> Result<(Header, Frames<BufReader<File>>), FsError> {
    let file = File::open(path).map_err(|e| FsError::from_io(&e, path))?;
    let mut frames = Frames {
        input: BufReader::with_capacity(1 << 20, file),
        good: 0,
    };
    let header: Header = match frames.next() {
        Some((b'H', body)) => serde_json::from_slice(&body).map_err(|_| damaged(path, "header"))?,
        _ => return Err(damaged(path, "no header")),
    };
    if header.version != VERSION {
        return Err(damaged(path, "version"));
    }
    Ok((header, frames))
}

/// Reads only the header of a journal and looks at the user's file.
pub fn summary(path: &Path) -> Result<Summary, FsError> {
    let (header, _) = read_header(path)?;
    let base_intact = match (&header.path, &header.file) {
        (None, _) => true,
        (Some(p), Some(id)) => file_matches(Path::new(p), id),
        (Some(_), None) => false,
    };
    Ok(Summary {
        snapshot: header.base == Base::Snapshot,
        base_intact,
        header,
    })
}

/// A document rebuilt from a journal.
#[derive(Debug)]
pub struct Recovered {
    /// Open, changed ("dirty"), nothing written anywhere; without an undo history.
    pub doc: Document,
    /// `false`: the end of the journal was cut off or damaged – the text is the state at the
    /// last record that was whole.
    pub complete: bool,
    /// The document lost its file: it changed or is gone, the text comes back unnamed.
    pub detached: bool,
    /// Where the last good frame of the journal ends (for [`Writer::resume`]).
    pub valid_len: u64,
    /// The header of the journal as it was read.
    pub header: Header,
}

/// Rebuilds the document of the journal at `path`. Errors: `recovery_damaged` (not a journal,
/// or its snapshot is incomplete), `recovery_base_changed` (the records build on a file that
/// is no longer what it was – nothing can be rebuilt), or what reading the file gives.
pub fn recover(path: &Path) -> Result<Recovered, FsError> {
    let (header, mut frames) = read_header(path)?;
    let encoding = encoding_for_label(&header.encoding).map_err(|_| damaged(path, "encoding"))?;
    let user_file = header.path.as_ref().map(PathBuf::from);
    let intact = match (&user_file, &header.file) {
        (Some(p), Some(id)) => file_matches(p, id),
        _ => false,
    };
    let mut detached = false;
    let mut doc = match header.base {
        Base::File => {
            let p = user_file.as_ref().ok_or_else(|| damaged(path, "no path"))?;
            if !intact {
                return Err(FsError::new(
                    FsErrorCode::RecoveryBaseChanged,
                    "the file changed since the journal was written",
                    Some(p),
                ));
            }
            let opts = LoadOptions {
                encoding: Some(encoding),
                as_text: true,
            };
            let loaded = load_file_with(p, &opts, &AtomicBool::new(false), &mut |_, _| {})?;
            Document::from_loaded(loaded, p)
        }
        Base::Empty | Base::Snapshot => {
            let rope = if header.base == Base::Snapshot {
                read_snapshot(&mut frames).ok_or_else(|| damaged(path, "snapshot"))?
            } else {
                Rope::new()
            };
            let mut doc = Document::new_empty(header.line_ending);
            doc.encoding = encoding;
            doc.bom = header.bom;
            match (&user_file, &header.file) {
                // the file is the one we knew: the document is that file, changed
                (Some(p), Some(id)) if intact => {
                    doc.path = Some(p.clone());
                    doc.file_size = id.size;
                    doc.disk_mtime = fs::metadata(p).ok().and_then(|m| m.modified().ok());
                }
                (Some(_), _) => detached = true,
                (None, _) => {}
            }
            doc.restore_text(rope);
            doc
        }
    };
    // the records, as far as they are whole and fit the text
    let mut valid_len = frames.good;
    let complete = loop {
        match frames.next() {
            Some((b'R', body)) => {
                let fits = serde_json::from_slice::<Record>(&body)
                    .ok()
                    .is_some_and(|r| doc.replay(&r));
                if !fits {
                    break false;
                }
                valid_len = frames.good;
            }
            Some(_) => break false,
            // the end of the file – or a frame that is cut off or broken
            None => break frames.good == fs::metadata(path).map_or(0, |m| m.len()),
        }
    };
    doc.mark_restored();
    Ok(Recovered {
        doc,
        complete,
        detached,
        valid_len,
        header,
    })
}

fn read_snapshot(frames: &mut Frames<BufReader<File>>) -> Option<Rope> {
    let mut b = ropey::RopeBuilder::new();
    let (mut bytes, mut hash) = (0u64, FNV_START);
    loop {
        match frames.next()? {
            (b'T', body) => {
                let text = std::str::from_utf8(&body).ok()?;
                bytes += body.len() as u64;
                hash = fnv(hash, &body);
                b.append(text);
            }
            (b'E', body) => {
                let end: SnapshotEnd = serde_json::from_slice(&body).ok()?;
                return (end.bytes == bytes && end.hash == hash).then(|| b.finish());
            }
            _ => return None,
        }
    }
}
