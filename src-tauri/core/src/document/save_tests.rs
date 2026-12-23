//! Tests of design 033: saving a file keeps what hangs on it – long names work, extended
//! attributes, creation date, owner/group and hard links stay. Per platform; what a file
//! system cannot do is skipped with a note.

use super::save::{SaveError, write_file};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

fn save(path: &Path, bytes: &[u8]) -> Result<(), SaveError> {
    write_file(path, &|w: &mut dyn Write| Ok(w.write_all(bytes)?))
}

/// Nothing of ours is left in the folder.
fn assert_no_temp(dir: &Path) {
    let left: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|n| n.contains(".editlicious-"))
        .collect();
    assert!(left.is_empty(), "temp files left: {left:?}");
}

/// A file in a fresh folder.
fn file_in(dir: &tempfile::TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let p = dir.path().join(name);
    fs::write(&p, bytes).unwrap();
    p
}

// ---------------------------------------------------------------- A: long names

#[test]
fn a_file_with_the_longest_possible_name_can_be_saved() {
    let dir = tempfile::tempdir().unwrap();
    for name in [
        "n".repeat(255),
        // multi-byte characters up to the limit (255 bytes on Unix, 255 UTF-16 units on Windows)
        format!("{}x", "ä".repeat(127)),
        format!("{}.txt", "日".repeat(83)),
        "😀".repeat(63),
    ] {
        let p = file_in(&dir, &name, b"old");
        save(&p, b"new content").unwrap_or_else(|e| panic!("{} bytes: {e:?}", name.len()));
        assert_eq!(fs::read(&p).unwrap(), b"new content");
        assert_no_temp(dir.path());
    }
    // … and a new file with such a name
    let p = dir.path().join("m".repeat(255));
    save(&p, b"fresh").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"fresh");
}

#[test]
fn the_temp_name_is_short_and_recognisable() {
    for name in ["a.txt", &"ä".repeat(127), &"😀".repeat(63), ".hidden", ""] {
        let t = super::save::temp_name(Path::new(name));
        let t = t.to_str().expect("cut at a character boundary");
        assert!(t.len() <= 100, "{t}");
        assert!(t.starts_with('.') && t.ends_with(".tmp") && t.contains(".editlicious-"));
        assert!(!t.contains('/') && !t.contains('\\'));
    }
    // unique per call
    let p = Path::new("same.txt");
    assert_ne!(super::save::temp_name(p), super::save::temp_name(p));
    // a piece of the name stays (whose file a leftover was)
    let t = super::save::temp_name(Path::new("report-2026.txt"));
    assert!(
        t.to_str()
            .unwrap()
            .starts_with(".report-2026.txt.editlicious-")
    );
}

// ---------------------------------------------------------------- B: what replacing keeps

#[cfg(unix)]
#[test]
fn the_mode_stays() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "mode.txt", b"old");
    fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
    save(&p, b"new").unwrap();
    assert_eq!(
        fs::metadata(&p).unwrap().permissions().mode() & 0o7777,
        0o640
    );
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[test]
fn extended_attributes_stay() {
    use super::meta::xattr;
    use std::ffi::OsStr;
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "tagged.txt", b"old");
    // the Finder keeps its tags in the first one; on Linux only `user.*` is free for all
    let names: &[&str] = if cfg!(target_os = "macos") {
        &["com.apple.metadata:_kMDItemUserTags", "de.krocon.note"]
    } else {
        &["user.xdg.tags", "user.de.krocon.note"]
    };
    let big = vec![7u8; 3000];
    let values: [&[u8]; 2] = [b"bplist00\xa1\x01Ured\n6", &big];
    if xattr::set(&p, OsStr::new(names[0]), values[0]).is_err() {
        eprintln!("skipped: this file system has no extended attributes");
        return;
    }
    xattr::set(&p, OsStr::new(names[1]), values[1]).unwrap();
    save(&p, b"new").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"new");
    for (name, value) in names.iter().zip(values) {
        assert_eq!(
            xattr::get(&p, OsStr::new(name)).ok().as_deref(),
            Some(value),
            "{name}"
        );
    }
    // saved again: still there
    save(&p, b"newer").unwrap();
    assert!(xattr::list(&p).unwrap().len() >= 2);
}

#[cfg(target_os = "macos")]
#[test]
fn a_large_resource_fork_is_copied_in_pieces() {
    use super::meta::xattr;
    use std::ffi::OsStr;
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "fork.txt", b"old");
    let fork: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
    let name = OsStr::new("com.apple.ResourceFork");
    if xattr::set(&p, name, &fork).is_err() {
        eprintln!("skipped: this file system has no resource forks");
        return;
    }
    save(&p, b"new").unwrap();
    assert!(xattr::get(&p, name).unwrap() == fork);
}

#[cfg(target_os = "macos")]
#[test]
fn the_hidden_flag_and_the_acl_stay() {
    use std::os::macos::fs::MetadataExt;
    use std::process::Command;
    let dir = tempfile::tempdir().unwrap();
    // the second entry forbids replacing the file: it is written in place instead
    for (name, entry) in [
        ("read.txt", "everyone allow read"),
        ("keep.txt", "everyone deny delete"),
    ] {
        let p = file_in(&dir, name, b"old");
        assert!(
            Command::new("chflags")
                .arg("hidden")
                .arg(&p)
                .status()
                .unwrap()
                .success()
        );
        let acl = Command::new("chmod")
            .args(["+a", entry])
            .arg(&p)
            .status()
            .unwrap()
            .success();
        save(&p, b"new").unwrap_or_else(|e| panic!("{entry}: {e:?}"));
        assert_eq!(fs::read(&p).unwrap(), b"new");
        assert_ne!(
            fs::metadata(&p).unwrap().st_flags() & 0x8000,
            0,
            "UF_HIDDEN"
        );
        if acl {
            let ls = Command::new("ls").arg("-le").arg(&p).output().unwrap();
            let ls = String::from_utf8_lossy(&ls.stdout).into_owned();
            assert!(ls.contains(entry), "{ls}");
        } else {
            eprintln!("skipped: this file system has no ACLs");
        }
        assert_no_temp(dir.path());
        // the folder can be removed again
        let _ = Command::new("chmod").arg("-N").arg(&p).status();
    }
}

#[cfg(any(target_os = "macos", windows))]
#[test]
fn the_creation_date_stays() {
    use std::time::{Duration, SystemTime};
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "born.txt", b"old");
    // a creation date in the past, so a new file would clearly differ
    let born = SystemTime::now() - Duration::from_secs(86_400 * 400);
    let f = fs::File::options().write(true).open(&p).unwrap();
    #[cfg(target_os = "macos")]
    use std::os::macos::fs::FileTimesExt;
    #[cfg(windows)]
    use std::os::windows::fs::FileTimesExt;
    f.set_times(fs::FileTimes::new().set_created(born)).unwrap();
    drop(f);
    let before = fs::metadata(&p).unwrap().created().unwrap();
    assert!(before < SystemTime::now() - Duration::from_secs(86_400 * 399));
    save(&p, b"new").unwrap();
    let after = fs::metadata(&p).unwrap();
    assert_eq!(after.created().unwrap(), before);
    // … while the modification date is the save's
    assert!(after.modified().unwrap() > SystemTime::now() - Duration::from_secs(60));
}

#[test]
fn every_name_of_a_hard_linked_file_sees_the_new_content() {
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "one.txt", b"old content");
    let other = dir.path().join("two.txt");
    if fs::hard_link(&p, &other).is_err() {
        eprintln!("skipped: this file system has no hard links");
        return;
    }
    save(&p, b"new").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"new");
    assert_eq!(fs::read(&other).unwrap(), b"new");
    assert_eq!(super::meta::link_count(&p, &fs::metadata(&p).unwrap()), 2);
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        assert_eq!(
            fs::metadata(&p).unwrap().ino(),
            fs::metadata(&other).unwrap().ino()
        );
    }
    assert_no_temp(dir.path());
    // saved through the other name: the same
    save(&other, b"newer and longer").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"newer and longer");
}

#[cfg(unix)]
#[test]
fn the_group_stays() {
    use std::os::unix::fs::MetadataExt;
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "group.txt", b"old");
    let own = fs::metadata(&p).unwrap().gid();
    // another group this user belongs to
    let groups = std::process::Command::new("id").arg("-G").output().unwrap();
    let other = String::from_utf8_lossy(&groups.stdout)
        .split_whitespace()
        .filter_map(|g| g.parse::<u32>().ok())
        .find(|&g| g != own && std::os::unix::fs::chown(&p, None, Some(g)).is_ok());
    let Some(other) = other else {
        eprintln!("skipped: this user has no second group");
        return;
    };
    assert_eq!(fs::metadata(&p).unwrap().gid(), other);
    save(&p, b"new").unwrap();
    assert_eq!(fs::metadata(&p).unwrap().gid(), other);
    assert_eq!(fs::read(&p).unwrap(), b"new");
}

#[cfg(windows)]
#[test]
fn hidden_and_alternate_data_streams_stay() {
    use std::os::windows::fs::MetadataExt;
    use std::process::Command;
    const HIDDEN: u32 = 0x2;
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "win.txt", b"old");
    // a stream next to the content (where "downloaded from the internet" lives)
    let stream = PathBuf::from(format!("{}:note", p.display()));
    if fs::write(&stream, b"kept").is_err() {
        eprintln!("skipped: this file system has no alternate data streams");
        return;
    }
    assert!(
        Command::new("attrib")
            .arg("+h")
            .arg(&p)
            .status()
            .unwrap()
            .success()
    );
    save(&p, b"new").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"new");
    assert_eq!(fs::read(&stream).unwrap(), b"kept");
    assert_ne!(fs::metadata(&p).unwrap().file_attributes() & HIDDEN, 0);
}

#[test]
fn an_interrupted_write_in_place_leaves_the_complete_new_content_beside() {
    let dir = tempfile::tempdir().unwrap();
    let p = file_in(&dir, "linked.txt", b"old content");
    let tmp = file_in(
        &dir,
        ".linked.txt.editlicious-1-1.tmp",
        b"the complete new content",
    );
    // the copy breaks after the target was truncated
    let broken = |_: &mut fs::File, to: &mut fs::File| -> std::io::Result<u64> {
        to.write_all(b"the comp")?;
        Err(std::io::Error::other("disk full"))
    };
    match super::save::overwrite_in_place(&tmp, &p, &broken) {
        Err(SaveError::Interrupted { kept, .. }) => {
            assert_eq!(kept, tmp);
            assert_eq!(fs::read(&kept).unwrap(), b"the complete new content");
        }
        other => panic!("{other:?}"),
    }
    // a target that cannot be opened is not touched, and nothing is left beside it
    let missing = dir.path().join("no-such-folder").join("x.txt");
    let tmp2 = file_in(&dir, ".x.editlicious-1-2.tmp", b"new");
    let copy = |from: &mut fs::File, to: &mut fs::File| std::io::copy(from, to);
    assert!(matches!(
        super::save::overwrite_in_place(&tmp2, &missing, &copy),
        Err(SaveError::Io(_))
    ));
    assert!(!tmp2.exists());
    // and the good case
    let tmp3 = file_in(&dir, ".linked.txt.editlicious-1-3.tmp", b"all of it");
    super::save::overwrite_in_place(&tmp3, &p, &copy).unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"all of it");
    assert!(!tmp3.exists());
}
