//! Saving a rope (design 002 E8): encode block by block in the document's encoding (UTF-16 by
//! hand), refuse characters the encoding cannot hold, write atomically next to the target while
//! keeping its permissions and symlinks – and what else hangs on the file (design 033).

use super::meta;
use encoding_rs::{EncoderResult, Encoding, UTF_8, UTF_16BE, UTF_16LE};
use ropey::Rope;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug)]
pub enum SaveError {
    Io(io::Error),
    /// Character index (in the rope) of the first character the encoding cannot hold.
    Unmappable(usize),
    /// Writing in place broke off; the complete new content lies in `kept` (design 033 E4).
    Interrupted {
        kept: PathBuf,
        error: io::Error,
    },
}

impl From<io::Error> for SaveError {
    fn from(e: io::Error) -> Self {
        SaveError::Io(e)
    }
}

/// Writes `rope` in `encoding` (with a BOM if wanted) to `out`.
pub fn encode(
    rope: &Rope,
    encoding: &'static Encoding,
    bom: bool,
    out: &mut dyn Write,
) -> Result<(), SaveError> {
    if encoding == UTF_8 {
        if bom {
            out.write_all(b"\xEF\xBB\xBF")?;
        }
        for chunk in rope.chunks() {
            out.write_all(chunk.as_bytes())?;
        }
        return Ok(());
    }
    if encoding == UTF_16LE || encoding == UTF_16BE {
        let le = encoding == UTF_16LE;
        if bom {
            out.write_all(if le { b"\xFF\xFE" } else { b"\xFE\xFF" })?;
        }
        let mut buf = Vec::with_capacity(64 * 1024);
        for chunk in rope.chunks() {
            buf.clear();
            for unit in chunk.encode_utf16() {
                buf.extend_from_slice(&if le {
                    unit.to_le_bytes()
                } else {
                    unit.to_be_bytes()
                });
            }
            out.write_all(&buf)?;
        }
        return Ok(());
    }
    let mut encoder = encoding.new_encoder();
    let mut buf = vec![0u8; 64 * 1024];
    let mut chars_before = 0usize;
    let mut chunks = rope.chunks().peekable();
    loop {
        let (chunk, last) = match chunks.next() {
            Some(c) => (c, chunks.peek().is_none()),
            None => ("", true),
        };
        let mut src = chunk;
        let mut done_chars = 0usize;
        loop {
            let (result, read, written) =
                encoder.encode_from_utf8_without_replacement(src, &mut buf, last);
            out.write_all(&buf[..written])?;
            let consumed = &src[..read];
            match result {
                EncoderResult::InputEmpty => break,
                EncoderResult::OutputFull => {
                    done_chars += consumed.chars().count();
                    src = &src[read..];
                }
                EncoderResult::Unmappable(_) => {
                    // `read` includes the unmappable character
                    let index = chars_before + done_chars + consumed.chars().count() - 1;
                    return Err(SaveError::Unmappable(index));
                }
            }
        }
        chars_before += chunk.chars().count();
        if last {
            break;
        }
    }
    Ok(())
}

/// The file that is really written: a symlink is followed so it stays a symlink.
pub fn resolve_target(path: &Path) -> PathBuf {
    match fs::symlink_metadata(path) {
        Ok(m) if m.file_type().is_symlink() => fs::canonicalize(path).unwrap_or(path.to_path_buf()),
        _ => path.to_path_buf(),
    }
}

/// Bytes of the file name that stay in the temp name (cut at a character boundary).
const TEMP_NAME_PIECE: usize = 40;

/// The name of the temp file next to `target` (design 033 E1): short whatever the length of
/// the file name – a name of 255 bytes leaves no room for a suffix –, unique per call (process
/// id and counter), and recognisable: `.<start of the name>.editlicious-<pid>-<n>.tmp`.
pub fn temp_name(target: &Path) -> std::ffi::OsString {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let name = name.trim_start_matches('.');
    let mut cut = name.len().min(TEMP_NAME_PIECE);
    while !name.is_char_boundary(cut) {
        cut -= 1;
    }
    format!(
        ".{}.editlicious-{}-{}.tmp",
        &name[..cut],
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    )
    .into()
}

/// Writes atomically: temp file in the target's folder, `fsync`, then the temp file takes the
/// place of the old one – after it was handed what the old file carries besides its bytes
/// (permissions, owner, extended attributes, ACL, creation date: design 033, `meta.rs`).
///
/// Three cases are written in place instead, from the complete temp file: a file with several
/// names (hard links – all of them must see the new content), one whose owner or group a new
/// file could not keep, and one that may be written but not replaced (an ACL denies deleting). If the folder is not writable but the file is, the file is overwritten
/// directly (no temp file possible there). On error the old file stays as it was – or, when
/// writing in place broke off, the complete new content lies beside it ([`SaveError::Interrupted`]).
pub fn write_file(
    path: &Path,
    write: &dyn Fn(&mut dyn Write) -> Result<(), SaveError>,
) -> Result<(), SaveError> {
    let target = resolve_target(path);
    let dir = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "file has no folder"))?;
    let old_meta = fs::metadata(&target).ok();
    let tmp = dir.join(temp_name(&target));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    // the copy of an existing file is never more readable than the original while it is
    // written (design 013 review #8): owner-only until its permissions are copied; a new file
    // gets the usual ones (umask)
    #[cfg(unix)]
    if old_meta.is_some() {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let file = match opts.open(&tmp) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied && old_meta.is_some() => {
            return write_in_place(&target, write);
        }
        Err(e) => return Err(e.into()),
    };
    let result = (|| {
        let mut w = BufWriter::with_capacity(1 << 20, file);
        write(&mut w)?;
        let file = w.into_inner().map_err(|e| e.into_error())?;
        file.sync_all()?;
        drop(file);
        let Some(meta) = &old_meta else {
            return Ok(fs::rename(&tmp, &target)?);
        };
        if meta::link_count(&target, meta) > 1 || !meta::carry_over(&target, meta, &tmp)? {
            return overwrite_in_place(&tmp, &target, &|from, to| io::copy(from, to));
        }
        match meta::replace(&tmp, &target) {
            // the file may be written but not replaced (an ACL that denies deleting it)
            Err(e) if e.kind() == io::ErrorKind::PermissionDenied => {
                overwrite_in_place(&tmp, &target, &|from, to| io::copy(from, to))
            }
            other => Ok(other?),
        }
    })();
    // an interrupted write in place keeps the temp file: it is the only complete copy
    if matches!(result, Err(SaveError::Io(_) | SaveError::Unmappable(_))) {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// Copies the complete new content from `tmp` over `target`, keeping the file itself (its
/// inode, names, owner and everything else), then removes `tmp`. If the target cannot be
/// opened nothing was touched. If the copy breaks off, the target is incomplete – `tmp` stays
/// and the error says where it is.
pub fn overwrite_in_place(
    tmp: &Path,
    target: &Path,
    copy: &dyn Fn(&mut File, &mut File) -> io::Result<u64>,
) -> Result<(), SaveError> {
    let opened = File::open(tmp).and_then(|from| {
        let to = File::options().write(true).truncate(true).open(target)?;
        Ok((from, to))
    });
    let (mut from, mut to) = match opened {
        Ok(files) => files,
        Err(e) => {
            let _ = fs::remove_file(tmp);
            return Err(e.into());
        }
    };
    match copy(&mut from, &mut to).and_then(|_| to.sync_all()) {
        Ok(()) => {
            let _ = fs::remove_file(tmp);
            Ok(())
        }
        Err(error) => Err(SaveError::Interrupted {
            kept: tmp.to_path_buf(),
            error,
        }),
    }
}

fn write_in_place(
    target: &Path,
    write: &dyn Fn(&mut dyn Write) -> Result<(), SaveError>,
) -> Result<(), SaveError> {
    // no second chance once the file is truncated: find unmappable characters first
    write(&mut io::sink())?;
    let file = File::options().write(true).truncate(true).open(target)?;
    let mut w = BufWriter::with_capacity(1 << 20, file);
    write(&mut w)?;
    let file = w.into_inner().map_err(|e| e.into_error())?;
    file.sync_all()?;
    Ok(())
}
