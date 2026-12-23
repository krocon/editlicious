//! What a file carries besides its bytes (design 033): saving writes a new file next to the
//! old one and puts it in its place, so everything that hangs on the old file has to be handed
//! to the new one – owner and group, extended attributes (Finder tags, POSIX ACL, SELinux
//! label), the macOS "hidden" flag and ACL, the creation date. On Windows `ReplaceFileW` does
//! that itself. Platform code behind `cfg`; elsewhere (WebAssembly) nothing is carried.

use std::fs::Metadata;
use std::io;
use std::path::Path;

/// How many names the file has (hard links); 1 where the platform cannot tell.
pub fn link_count(path: &Path, meta: &Metadata) -> u64 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let _ = path;
        meta.nlink()
    }
    #[cfg(windows)]
    {
        let _ = meta;
        windows::link_count(path).unwrap_or(1)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (path, meta);
        1
    }
}

/// Hands what `old` carries to `tmp` (the complete new file, not yet in place). `Ok(false)`:
/// owner or group cannot be kept on a new file – the caller writes in place instead. What
/// cannot be copied otherwise (an attribute the system manages, a file system without
/// attributes) is left out; it never fails a save.
pub fn carry_over(old: &Path, old_meta: &Metadata, tmp: &Path) -> io::Result<bool> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let now = std::fs::metadata(tmp)?;
        if (now.uid(), now.gid()) != (old_meta.uid(), old_meta.gid())
            && std::os::unix::fs::chown(tmp, Some(old_meta.uid()), Some(old_meta.gid())).is_err()
        {
            return Ok(false);
        }
    }
    // after chown: it may clear set-user-ID bits
    std::fs::set_permissions(tmp, old_meta.permissions())?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    xattr::copy_all(old, tmp);
    #[cfg(target_os = "macos")]
    macos::carry_over(old_meta, tmp);
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    let _ = old;
    Ok(true)
}

/// Puts `tmp` in the place of `target` (which exists). Unix: `rename`; on macOS the ACL of the
/// old file follows afterwards (an ACL on the temp file could forbid the rename itself).
/// Windows: `ReplaceFileW` – the file keeps its ACL, attributes ("hidden"), alternate data
/// streams and creation date – and `rename` where that is not possible (some network drives).
pub fn replace(tmp: &Path, target: &Path) -> io::Result<()> {
    #[cfg(windows)]
    if windows::replace_file(tmp, target).is_ok() {
        return Ok(());
    }
    // the old file stays readable through this handle after it lost its name
    #[cfg(target_os = "macos")]
    let old = std::fs::File::open(target).ok();
    std::fs::rename(tmp, target)?;
    #[cfg(target_os = "macos")]
    if let Some(old) = old {
        macos::copy_acl(&old, target);
    }
    Ok(())
}

/// Extended attributes by path (symlinks are followed). Also used by the tests.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub mod xattr {
    use std::ffi::{CString, OsStr, OsString};
    use std::io;
    use std::os::unix::ffi::{OsStrExt, OsStringExt};
    use std::path::Path;

    /// Larger attributes are copied piece by piece (macOS resource forks can be huge).
    #[cfg(target_os = "macos")]
    const PIECE: usize = 1 << 20;
    #[cfg(target_os = "macos")]
    const RESOURCE_FORK: &str = "com.apple.ResourceFork";

    fn c_path(path: &Path) -> io::Result<CString> {
        CString::new(path.as_os_str().as_bytes()).map_err(io::Error::other)
    }

    fn c_name(name: &OsStr) -> io::Result<CString> {
        CString::new(name.as_bytes()).map_err(io::Error::other)
    }

    fn check(n: libc::ssize_t) -> io::Result<usize> {
        if n < 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(n as usize)
        }
    }

    unsafe fn raw_list(path: &CString, buf: *mut libc::c_char, len: usize) -> libc::ssize_t {
        #[cfg(target_os = "macos")]
        // SAFETY: the caller passes a valid path and a buffer of `len` bytes (or null and 0)
        unsafe {
            libc::listxattr(path.as_ptr(), buf, len, 0)
        }
        #[cfg(target_os = "linux")]
        // SAFETY: as above
        unsafe {
            libc::listxattr(path.as_ptr(), buf, len)
        }
    }

    /// `at`: offset in the value – only the macOS resource fork has one, else 0.
    unsafe fn raw_get(
        path: &CString,
        name: &CString,
        buf: *mut libc::c_void,
        len: usize,
        at: u32,
    ) -> libc::ssize_t {
        #[cfg(target_os = "macos")]
        // SAFETY: valid strings and a buffer of `len` bytes (or null and 0)
        unsafe {
            libc::getxattr(path.as_ptr(), name.as_ptr(), buf, len, at, 0)
        }
        #[cfg(target_os = "linux")]
        // SAFETY: as above
        unsafe {
            let _ = at;
            libc::getxattr(path.as_ptr(), name.as_ptr(), buf, len)
        }
    }

    unsafe fn raw_set(path: &CString, name: &CString, value: &[u8], at: u32) -> libc::c_int {
        let ptr = value.as_ptr().cast::<libc::c_void>();
        #[cfg(target_os = "macos")]
        // SAFETY: valid strings and `value.len()` readable bytes
        unsafe {
            libc::setxattr(path.as_ptr(), name.as_ptr(), ptr, value.len(), at, 0)
        }
        #[cfg(target_os = "linux")]
        // SAFETY: as above
        unsafe {
            let _ = at;
            libc::setxattr(path.as_ptr(), name.as_ptr(), ptr, value.len(), 0)
        }
    }

    /// The names of the attributes of `path`.
    pub fn list(path: &Path) -> io::Result<Vec<OsString>> {
        let path = c_path(path)?;
        loop {
            // SAFETY: null buffer of length 0 asks for the size
            let len = check(unsafe { raw_list(&path, std::ptr::null_mut(), 0) })?;
            if len == 0 {
                return Ok(Vec::new());
            }
            let mut buf = vec![0u8; len];
            // SAFETY: `buf` has `len` writable bytes
            match check(unsafe { raw_list(&path, buf.as_mut_ptr().cast(), len) }) {
                Ok(n) => {
                    buf.truncate(n);
                    return Ok(buf
                        .split(|&b| b == 0)
                        .filter(|n| !n.is_empty())
                        .map(|n| OsString::from_vec(n.to_vec()))
                        .collect());
                }
                // an attribute was added meanwhile: ask again
                Err(e) if e.raw_os_error() == Some(libc::ERANGE) => {}
                Err(e) => return Err(e),
            }
        }
    }

    fn size(path: &CString, name: &CString) -> io::Result<usize> {
        // SAFETY: null buffer of length 0 asks for the size
        check(unsafe { raw_get(path, name, std::ptr::null_mut(), 0, 0) })
    }

    /// The value of the attribute `name`.
    pub fn get(path: &Path, name: &OsStr) -> io::Result<Vec<u8>> {
        let (path, name) = (c_path(path)?, c_name(name)?);
        loop {
            let len = size(&path, &name)?;
            let mut buf = vec![0u8; len];
            // SAFETY: `buf` has `len` writable bytes
            match check(unsafe { raw_get(&path, &name, buf.as_mut_ptr().cast(), len, 0) }) {
                Ok(n) => {
                    buf.truncate(n);
                    return Ok(buf);
                }
                Err(e) if e.raw_os_error() == Some(libc::ERANGE) => {}
                Err(e) => return Err(e),
            }
        }
    }

    /// Sets the attribute `name` to `value`.
    pub fn set(path: &Path, name: &OsStr, value: &[u8]) -> io::Result<()> {
        let (path, name) = (c_path(path)?, c_name(name)?);
        // SAFETY: valid strings and a readable slice
        if unsafe { raw_set(&path, &name, value, 0) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// The macOS resource fork is the one attribute read and written at an offset: copied in
    /// pieces, so a fork of hundreds of megabytes is never in memory at once.
    #[cfg(target_os = "macos")]
    fn copy_in_pieces(from: &CString, to: &CString, name: &CString, len: usize) -> io::Result<()> {
        let mut buf = vec![0u8; PIECE.min(len)];
        let mut at = 0usize;
        while at < len {
            let want = buf.len().min(len - at);
            // SAFETY: `buf` has at least `want` writable bytes
            let n =
                check(unsafe { raw_get(from, name, buf.as_mut_ptr().cast(), want, at as u32) })?;
            if n == 0 {
                break;
            }
            // SAFETY: the first `n` bytes of `buf` were just written
            if unsafe { raw_set(to, name, &buf[..n], at as u32) } != 0 {
                return Err(io::Error::last_os_error());
            }
            at += n;
        }
        Ok(())
    }

    fn copy_one(from: &Path, to: &Path, name: &OsStr) -> io::Result<()> {
        #[cfg(target_os = "macos")]
        if name == RESOURCE_FORK {
            let (f, t, n) = (c_path(from)?, c_path(to)?, c_name(name)?);
            let len = size(&f, &n)?;
            if len > PIECE {
                return copy_in_pieces(&f, &t, &n, len);
            }
        }
        set(to, name, &get(from, name)?)
    }

    /// Copies every attribute of `from` to `to`. One that cannot be read or set (managed by
    /// the system like `com.apple.provenance`, `security.*` without the right) is skipped, and
    /// so is everything on a file system without attributes.
    pub fn copy_all(from: &Path, to: &Path) {
        for name in list(from).unwrap_or_default() {
            let _ = copy_one(from, to, &name);
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::CString;
    use std::fs::{File, FileTimes, Metadata};
    use std::os::fd::AsRawFd;
    use std::os::macos::fs::{FileTimesExt, MetadataExt};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    /// Flags a new file may take over: "hidden" (Finder) and "no dump". Never the immutable
    /// and append-only ones – the new file still has to be renamed.
    const CARRIED_FLAGS: u32 = libc::UF_HIDDEN | libc::UF_NODUMP;

    /// Flags and creation date; each on its own, none fails the save.
    pub fn carry_over(old_meta: &Metadata, tmp: &Path) {
        let flags = old_meta.st_flags() & CARRIED_FLAGS;
        if flags != 0
            && let Ok(to) = CString::new(tmp.as_os_str().as_bytes())
        {
            // SAFETY: a valid path
            unsafe {
                libc::chflags(to.as_ptr(), flags);
            }
        }
        if let (Ok(created), Ok(file)) = (old_meta.created(), File::options().write(true).open(tmp))
        {
            let _ = file.set_times(FileTimes::new().set_created(created));
        }
    }

    /// Copies the ACL of `old` (an open file, maybe without a name by now) to `new`.
    pub fn copy_acl(old: &File, new: &Path) {
        if let Ok(new) = File::open(new) {
            // SAFETY: two open descriptors; no state object is needed for copying the ACL
            unsafe {
                libc::fcopyfile(
                    old.as_raw_fd(),
                    new.as_raw_fd(),
                    std::ptr::null_mut(),
                    libc::COPYFILE_ACL,
                );
            }
        }
    }
}

#[cfg(windows)]
mod windows {
    use std::fs::File;
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::AsRawHandle;
    use std::path::Path;
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle, REPLACEFILE_IGNORE_ACL_ERRORS,
        REPLACEFILE_IGNORE_MERGE_ERRORS, ReplaceFileW,
    };

    fn wide(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().chain(Some(0)).collect()
    }

    pub fn link_count(path: &Path) -> io::Result<u64> {
        let file = File::open(path)?;
        // SAFETY: a zeroed BY_HANDLE_FILE_INFORMATION is a valid out value
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        // SAFETY: the handle is open for the whole call, `info` is writable
        if unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(u64::from(info.nNumberOfLinks))
    }

    /// `ReplaceFileW`: `target` keeps its identity (ACL, attributes, streams, creation date)
    /// and gets the content of `tmp`, which is gone afterwards.
    pub fn replace_file(tmp: &Path, target: &Path) -> io::Result<()> {
        let (to, from) = (wide(target), wide(tmp));
        // SAFETY: two NUL-terminated wide strings; no backup file, the reserved arguments null
        let ok = unsafe {
            ReplaceFileW(
                to.as_ptr(),
                from.as_ptr(),
                std::ptr::null(),
                REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS,
                std::ptr::null(),
                std::ptr::null(),
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
