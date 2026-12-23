//! Measurements of prompt 013 (ignored tests, release build):
//!
//! ```text
//! cd src-tauri && cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013
//! ED_MEASURE_MB=1000 …   (size of the big file, default 1000 MB; any size runs through)
//! ED_MEASURE_LIMITS=1 …  (fail when a step is far slower than it should be – weekly in CI)
//! ```
//!
//! Every step goes through the same session commands as the app; memory is the resident set of
//! the test process (Linux: /proc, other Unix: `ps` and `getrusage`, Windows: not shown).

use crate::document::Document;
use crate::document::load::load_file;
use crate::document::model::{LineEnding, SaveRequest};
use crate::editor::model::{Command, Motion};
use crate::editor::ops::MAX_SORT_BYTES;
use crate::editor::{MemoryClipboard, Session};
use crate::search::{self, Query};
use std::io::Write;
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

/// Resident set now and at its peak, in MB – `None` where the platform does not tell.
fn memory() -> Option<(u64, u64)> {
    #[cfg(target_os = "linux")]
    {
        let s = std::fs::read_to_string("/proc/self/status").ok()?;
        let get = |k: &str| {
            s.lines()
                .find(|l| l.starts_with(k))
                .and_then(|l| l.split_whitespace().nth(1))
                .and_then(|n| n.parse::<u64>().ok())
                .map(|kb| kb >> 10)
        };
        Some((get("VmRSS:")?, get("VmHWM:")?))
    }
    #[cfg(all(unix, not(target_os = "linux")))]
    {
        // macOS and the BSDs: the peak from getrusage (bytes on macOS, KB elsewhere), the
        // current size from `ps` (KB)
        // SAFETY: a zeroed rusage is a valid out value for getrusage
        let peak = unsafe {
            let mut u: libc::rusage = std::mem::zeroed();
            if libc::getrusage(libc::RUSAGE_SELF, &mut u) != 0 {
                return None;
            }
            u.ru_maxrss as u64
        };
        let peak = if cfg!(target_os = "macos") {
            peak >> 20
        } else {
            peak >> 10
        };
        let out = std::process::Command::new("ps")
            .args(["-o", "rss=", "-p", &std::process::id().to_string()])
            .output()
            .ok()?;
        let now = String::from_utf8_lossy(&out.stdout)
            .trim()
            .parse::<u64>()
            .ok()?
            >> 10;
        Some((now, peak))
    }
    #[cfg(not(unix))]
    {
        None
    }
}

fn rss() -> String {
    match memory() {
        Some((now, peak)) => format!("RSS {now} MB (peak {peak} MB)"),
        None => String::new(),
    }
}

/// Generous limits for a run with `ED_MEASURE_MB=100` (design 035 C): milliseconds a step may
/// take before the weekly run turns red. About ten times what a 2-core CI runner needs, so only
/// a gross regression trips them (an accidental O(n²), a copy of the whole text per key). Steps
/// that grow with the file are scaled with its size; the others are fixed. Steps not listed
/// have no limit (generators, the 100 MB line – its size does not follow `ED_MEASURE_MB`).
const LIMITS: &[(&str, f64, bool)] = &[
    ("open", 3_000.0, true),
    ("first frame", 500.0, false),
    ("jump to the end", 500.0, false),
    ("jump to the middle", 500.0, false),
    ("100 keystrokes in the middle", 5_000.0, false),
    ("  … same without highlighting", 1_000.0, false),
    ("  … same with the recovery journal", 1_000.0, false),
    ("snapshot of the whole text (recovery)", 10_000.0, true),
    ("find next from the middle", 1_000.0, true),
    ("count all matches", 2_000.0, true),
    ("replace all", 3_000.0, true),
    ("undo replace all", 1_000.0, true),
    ("save as (atomic)", 10_000.0, true),
    ("convert line endings to CRLF", 10_000.0, true),
    ("undo it", 10_000.0, true),
    ("sort all lines", 20_000.0, true),
    ("undo the sort", 10_000.0, true),
    ("end of the line (window)", 500.0, false),
    ("100 keystrokes at its end", 1_000.0, false),
    ("find backwards from the end", 5_000.0, false),
];

/// Steps that were slower than their limit (only filled with `ED_MEASURE_LIMITS`).
static TOO_SLOW: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn megabytes() -> usize {
    std::env::var("ED_MEASURE_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1000)
}

fn step<T>(what: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let r = f();
    let ms = t.elapsed().as_secs_f64() * 1e3;
    println!("{what:<44} {ms:>10.1} ms   {}", rss());
    if std::env::var_os("ED_MEASURE_LIMITS").is_some()
        && let Some(&(_, limit, grows)) = LIMITS.iter().find(|l| what.starts_with(l.0))
    {
        let scale = if grows {
            (megabytes() as f64 / 100.0).max(1.0)
        } else {
            1.0
        };
        if ms > limit * scale {
            let line = format!("{what}: {ms:.0} ms (limit {:.0} ms)", limit * scale);
            TOO_SLOW.lock().unwrap().push(line);
        }
    }
    r
}

fn run(s: &mut Session, cmd: Command) {
    s.run(cmd, &mut MemoryClipboard::default()).unwrap();
}

fn open(p: &Path) -> Session {
    let l = load_file(p, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    let mut s = Session::new(Document::from_loaded(l, p), 1);
    run(
        &mut s,
        Command::Resize {
            lines: 45.0,
            cols: 140.0,
        },
    );
    s
}

fn q(p: &str) -> Query {
    Query {
        pattern: p.into(),
        ..Default::default()
    }
}

/// `lines` lines of ~100 bytes; every 1000th has "needle".
fn write_big(p: &Path, lines: usize) {
    let mut f = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(p).unwrap());
    for i in 0..lines {
        let lvl = ["INFO ", "DEBUG", "WARN ", "ERROR"][i % 4];
        let tag = if i % 1000 == 0 { "needle" } else { "hay" };
        writeln!(
            f,
            "2026-10-26 08:{:02}:{:02}.{:03} {lvl} [worker-{}] request {i:>9} served {tag:>6} in {:>4} ms",
            (i / 60_000) % 60,
            (i / 1000) % 60,
            i % 1000,
            i % 8,
            (i * 7919) % 1000
        )
        .unwrap();
    }
}

#[test]
#[ignore]
fn measure_013() {
    let mb = megabytes();
    let dir = tempfile::tempdir().unwrap();
    println!(
        "start                                                         {}",
        rss()
    );

    // ---------------------------------------------------------------- 1 GB, 10 M lines
    let lines = mb * 10_000;
    let big = dir.path().join("big.log");
    step(
        &format!("write {mb} MB / {lines} lines (generator)"),
        || write_big(&big, lines),
    );
    let mut s = step("open", || open(&big));
    step("first frame", || run(&mut s, Command::Frame));
    step("jump to the end", || {
        run(
            &mut s,
            Command::Move {
                to: Motion::DocEnd,
                select: false,
            },
        )
    });
    step("jump to the middle (go to line)", || {
        run(
            &mut s,
            Command::GoTo {
                line: lines / 2,
                ch: 0,
                select: false,
            },
        )
    });
    step("100 keystrokes in the middle", || {
        for _ in 0..100 {
            run(&mut s, Command::Type { text: "x".into() });
        }
    });
    step("  … same without highlighting", || {
        run(&mut s, Command::SetLanguage { name: None });
        for _ in 0..100 {
            run(&mut s, Command::Type { text: "x".into() });
        }
    });
    // the recovery journal (design 036): the same keystrokes with every change kept and
    // written to the journal file – in the app the writing happens every two seconds, off the
    // typing path
    {
        use crate::document::journal::{Base, Header, Writer, file_id};
        s.doc.journal(true);
        let header = Header::of(&s.doc, Base::File, file_id(&s.doc));
        let mut w = Writer::create(&dir.path().join("big.edj"), &header, None).unwrap();
        let before = w.len();
        step("  … same with the recovery journal", || {
            for _ in 0..100 {
                run(&mut s, Command::Type { text: "x".into() });
            }
            let pending = s.doc.take_journal();
            w.append(&pending.records).unwrap();
        });
        println!(
            "    journal: {} bytes for 100 keystrokes (≈ {:.1} MB for an hour at 5 keys a second)",
            w.len() - before,
            (w.len() - before) as f64 * 180.0 / 1e6
        );
        let header = Header::of(&s.doc, Base::Snapshot, file_id(&s.doc));
        let rope = s.doc.rope().clone();
        let snap = dir.path().join("snapshot.edj");
        step("snapshot of the whole text (recovery)", || {
            Writer::create(&snap, &header, Some(&rope)).unwrap()
        });
        let _ = std::fs::remove_file(&snap);
        s.doc.journal(false);
    }
    step("find next from the middle", || {
        run(
            &mut s,
            Command::Find {
                query: q("needle"),
                backwards: false,
                incremental: false,
            },
        )
    });
    let (rope, _, _) = s.search_snapshot();
    let re = search::compile(&q("needle")).unwrap();
    let n = step("count all matches (1 per 1000 lines)", || {
        search::count(&rope, &re, 0, &AtomicBool::new(false))
            .unwrap()
            .0
    });
    assert_eq!(n, lines / 1000);
    drop(rope);
    step("replace all (10 000 per GB)", || {
        run(
            &mut s,
            Command::ReplaceAll {
                query: q("needle"),
                replacement: "NEEDLE".into(),
            },
        )
    });
    step("undo replace all", || run(&mut s, Command::Undo));
    let saved = dir.path().join("saved.log");
    step("save as (atomic)", || {
        s.doc
            .save(&SaveRequest {
                path: Some(saved.to_string_lossy().into_owned()),
                ..Default::default()
            })
            .unwrap()
    });
    let _ = std::fs::remove_file(&saved);
    step("convert line endings to CRLF", || {
        run(
            &mut s,
            Command::SetLineEnding {
                line_ending: LineEnding::Crlf,
            },
        )
    });
    step("undo it", || run(&mut s, Command::Undo));
    // refused above 512 MB (a notice instead of running out of memory), else sorted
    let too_large = s.doc.rope().len_bytes() > MAX_SORT_BYTES;
    step("sort all lines (refused above 512 MB)", || {
        run(&mut s, Command::SelectAll);
        let f = s
            .run(
                Command::SortLines {
                    options: Default::default(),
                },
                &mut MemoryClipboard::default(),
            )
            .unwrap();
        let refused = f.notice.as_deref() == Some("sort_too_large");
        assert_eq!(refused, too_large, "{:?}", f.notice);
    });
    if too_large {
        step("sort 2 M lines (~200 MB)", || {
            run(
                &mut s,
                Command::GoTo {
                    line: 0,
                    ch: 0,
                    select: false,
                },
            );
            run(
                &mut s,
                Command::GoTo {
                    line: 2_000_000,
                    ch: 0,
                    select: true,
                },
            );
            run(
                &mut s,
                Command::SortLines {
                    options: Default::default(),
                },
            )
        });
    }
    step("undo the sort", || run(&mut s, Command::Undo));
    drop(s);
    let _ = std::fs::remove_file(&big);
    println!(
        "after closing                                                 {}",
        rss()
    );

    // ---------------------------------------------------------------- one 100 MB line
    let long = dir.path().join("long.txt");
    {
        let mut f = std::io::BufWriter::new(std::fs::File::create(&long).unwrap());
        for i in 0..10_000_000u32 {
            write!(f, "{:09},", i).unwrap();
        }
        writeln!(f).unwrap();
    }
    let mut s = step("open a 100 MB line", || open(&long));
    step("end of the line (window)", || {
        run(
            &mut s,
            Command::Move {
                to: Motion::LineEnd,
                select: false,
            },
        )
    });
    step("100 keystrokes at its end", || {
        for _ in 0..100 {
            run(&mut s, Command::Type { text: "y".into() });
        }
    });
    step("find backwards from the end", || {
        run(
            &mut s,
            Command::Find {
                query: q("000000001,"),
                backwards: true,
                incremental: false,
            },
        )
    });
    step("save in place", || {
        s.doc.save(&SaveRequest::default()).unwrap()
    });
    drop(s);

    // ---------------------------------------------------------------- mixed line endings
    let mixed = dir.path().join("mixed.txt");
    {
        let mut f = std::io::BufWriter::new(std::fs::File::create(&mixed).unwrap());
        for i in 0..1_000_000 {
            let le = ["\n", "\r\n", "\r"][i % 3];
            write!(f, "line {i} with mixed endings{le}").unwrap();
        }
    }
    let mut s = step("open 1 M lines with LF/CRLF/CR", || open(&mixed));
    assert!(s.doc.info(1).mixed_line_endings);
    step("convert all to LF", || {
        run(
            &mut s,
            Command::SetLineEnding {
                line_ending: LineEnding::Lf,
            },
        )
    });
    step("save", || s.doc.save(&SaveRequest::default()).unwrap());

    let slow = TOO_SLOW.lock().unwrap();
    assert!(
        slow.is_empty(),
        "far slower than expected:\n{}",
        slow.join("\n")
    );
}

/// Files that grow (design 038): what the new end of a big file costs compared with reading
/// the file again, following a file that gets 1 MB per second, and pulling lines out.
#[test]
#[ignore]
fn measure_038() {
    use crate::document::tail::Tail;
    use std::io::Write as _;
    let mb = megabytes();
    let dir = tempfile::tempdir().unwrap();
    let lines = mb * 10_000;
    let big = dir.path().join("big.log");
    step(
        &format!("write {mb} MB / {lines} lines (generator)"),
        || write_big(&big, lines),
    );
    let mut s = step("open", || open(&big));
    let cancel = AtomicBool::new(false);
    step("look at the unchanged file", || {
        assert_eq!(s.refresh_from_disk(&cancel).unwrap(), Tail::Unchanged)
    });
    let append = |bytes: usize| {
        let mut f = std::fs::OpenOptions::new().append(true).open(&big).unwrap();
        let line = "2026-12-23 10:00:00.000 INFO  [worker-1] appended line, about a hundred bytes long ............\n";
        let mut left = bytes;
        while left > 0 {
            let n = left.min(line.len());
            // whole lines only: the last one is cut to the byte count at a line's end
            f.write_all(&line.as_bytes()[line.len() - n..]).unwrap();
            left -= n;
        }
    };
    append(1024);
    let tail = step("the new end: 1 KB appended", || {
        s.refresh_from_disk(&cancel).unwrap()
    });
    let Tail::Appended { bytes, read } = tail else {
        panic!("not appended: {tail:?}");
    };
    println!("    appended {bytes} bytes, read {read} bytes from disk");
    assert_eq!(bytes, 1024);
    assert!(read < 64 * 1024);
    assert!(!s.doc.dirty());
    // a minute of a log that gets 1 MB per second
    run(&mut s, Command::SetFollow { follow: true });
    let before = memory();
    let t = Instant::now();
    let mut slowest = 0.0f64;
    for _ in 0..60 {
        append(1 << 20);
        let one = Instant::now();
        assert!(matches!(
            s.refresh_from_disk(&cancel).unwrap(),
            Tail::Appended { .. }
        ));
        run(&mut s, Command::Frame);
        slowest = slowest.max(one.elapsed().as_secs_f64() * 1e3);
    }
    println!(
        "follow: 60 × 1 MB appended                   {:>10.1} ms   slowest look + frame {slowest:.1} ms   {}",
        t.elapsed().as_secs_f64() * 1e3,
        rss()
    );
    if let (Some(a), Some(b)) = (before, memory()) {
        println!(
            "    memory grew by {} MB for 60 MB of text",
            b.0.saturating_sub(a.0)
        );
    }
    // the colours of what was appended: how fast the highlighter catches up in the background
    {
        let lang = crate::highlight::detect(Some("big.log"), "").unwrap();
        let mut h = crate::highlight::Highlighter::new(&lang).unwrap();
        let all = s.doc.line_count();
        let t = Instant::now();
        let _ = h.styles(&s.doc, all - 45, all - 1);
        let want = (all - 45) / crate::highlight::CHECKPOINT_EVERY - 1;
        while h.checkpoint_count() < want && t.elapsed().as_secs() < 300 {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let secs = t.elapsed().as_secs_f64();
        println!(
            "    highlighting: {all} log lines in the background in {:.0} ms ({:.0} lines/s)",
            secs * 1e3,
            all as f64 / secs
        );
    }
    run(&mut s, Command::SetFollow { follow: false });
    step("  … for comparison: the whole file again", || {
        let l = load_file(&big, &cancel, &mut |_, _| {}).unwrap();
        s.replace_document(Document::from_loaded(l, &big));
    });
    // lines into a new document
    let re = search::compile(&Query {
        pattern: "needle".into(),
        case_sensitive: true,
        ..Default::default()
    })
    .unwrap();
    let made = step(
        "lines with “needle” (1 of 1000) into a new document",
        || {
            s.extraction()
                .into_session(&re, false, 2, &cancel, &mut |_, _| {})
                .unwrap()
                .unwrap()
        },
    );
    assert_eq!(made.doc.line_count(), lines / 1000 + 1);
    drop(made);
    let made = step("lines without it into a new document", || {
        s.extraction()
            .into_session(&re, true, 3, &cancel, &mut |_, _| {})
            .unwrap()
            .unwrap()
    });
    assert!(made.doc.line_count() > lines - lines / 1000);
}

/// Format and minify (design 039): one line of JSON of `ED_MEASURE_MB` megabytes (default
/// 100 here – set the variable for another size) becomes lines, and one line again.
#[test]
#[ignore]
fn measure_039() {
    let mb = std::env::var("ED_MEASURE_MB")
        .ok()
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(100);
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("line.json");
    step(
        &format!("write one line of JSON, {mb} MB (generator)"),
        || {
            let mut f =
                std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&p).unwrap());
            write!(f, "{{\"items\":[").unwrap();
            let mut written = 10usize;
            let mut i = 0usize;
            while written < mb << 20 {
                let item = format!(
                    "{}{{\"id\":{i},\"name\":\"item {i} é😀\",\"tags\":[\"a\",\"b\"],\"price\":{}.{:02},\"nested\":{{\"ok\":true,\"none\":null}}}}",
                    if i == 0 { "" } else { "," },
                    i % 1000,
                    i % 100
                );
                written += item.len();
                f.write_all(item.as_bytes()).unwrap();
                i += 1;
            }
            write!(f, "]}}").unwrap();
        },
    );
    let mut s = step("open", || open(&p));
    assert_eq!(s.doc.line_count(), 1);
    let before = s.doc.rope().clone();
    let size = before.len_bytes();
    step("format", || {
        run(&mut s, Command::Reformat { minify: false })
    });
    println!(
        "    {} lines, {} MB (was {} MB)",
        s.doc.line_count(),
        s.doc.rope().len_bytes() >> 20,
        size >> 20
    );
    assert!(s.doc.line_count() > 1000);
    step("first frame after it", || run(&mut s, Command::Frame));
    step("undo", || run(&mut s, Command::Undo));
    assert!(*s.doc.rope() == before, "undo brings the line back");
    step("redo", || run(&mut s, Command::Redo));
    step("minify", || run(&mut s, Command::Reformat { minify: true }));
    assert!(
        *s.doc.rope() == before,
        "minify(format(x)) is x for a minified x"
    );
    drop(before);
    println!("    at the end {}", rss());
}
