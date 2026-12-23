//! Formatting and minifying JSON and XML (design 039): pure functions over the pieces of a
//! text, byte by byte, without a tree in memory and without recursion – a line of 100 MB or a
//! million levels of nesting are just a longer loop.
//!
//! Nothing but white space between tokens is ever written anew: strings, numbers, literals,
//! comments, text, CDATA stay byte for byte what they are. `minify(format(x)) == minify(x)` and
//! `format(format(x)) == format(x)` hold for every input the functions accept.

/// What a text is taken for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Json,
    Xml,
}

/// Why nothing was changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FormatError {
    /// A string, comment, bracket or tag that is not closed (or a bracket that closes another
    /// kind): the character (0-based, counted in `char`s from the start of the input) where it
    /// begins.
    Invalid(usize),
    /// The result would be larger than the limit.
    TooLarge,
}

/// How the result is laid out.
#[derive(Debug, Clone, Copy)]
pub struct Style<'a> {
    /// One level of indentation (spaces or a tab).
    pub indent: &'a str,
    /// The line break of the document.
    pub le: &'a str,
    /// Written after every line break before the indentation (a selection inside a line that
    /// is indented itself).
    pub base: &'a str,
    /// `true`: no line breaks and no indentation where they are not needed.
    pub minify: bool,
    /// The result may not grow beyond this many bytes.
    pub limit: usize,
}

/// Deeper levels are indented like this one: a million levels of nesting would otherwise
/// write a million times half a million indents.
pub const MAX_INDENT_LEVELS: usize = 64;

/// JSON or XML? The first character that is not white space decides (`<` is XML, `{` and `[`
/// are JSON), then the language of the document.
pub fn detect<'a>(chunks: impl Iterator<Item = &'a str>, language: Option<&str>) -> Option<Kind> {
    let first = chunks
        .flat_map(str::chars)
        .find(|c| !c.is_whitespace() && *c != '\u{feff}');
    match first {
        None => None,
        Some('<') => Some(Kind::Xml),
        Some('{' | '[') => Some(Kind::Json),
        Some(_) => {
            let l = language?.to_ascii_lowercase();
            if l.contains("json") {
                Some(Kind::Json)
            } else if l.contains("xml") {
                Some(Kind::Xml)
            } else {
                None
            }
        }
    }
}

/// Formats or minifies `chunks` (the pieces of one text, each valid UTF-8) as `kind`.
pub fn reformat<'a>(
    kind: Kind,
    chunks: impl Iterator<Item = &'a str>,
    style: &Style<'_>,
) -> Result<String, FormatError> {
    let mut out = match kind {
        Kind::Json => json(chunks, style)?,
        Kind::Xml => xml(chunks, style)?,
    };
    // the buffer grew by doubling: give back what is not used (up to as much again)
    out.shrink_to_fit();
    // only whole pieces of the input and ASCII were written, in their order
    String::from_utf8(out).map_err(|_| FormatError::Invalid(0))
}

struct Out<'a> {
    bytes: Vec<u8>,
    style: &'a Style<'a>,
}

impl Out<'_> {
    /// A line break and the indentation of `depth` – nothing when minifying.
    fn line(&mut self, depth: usize) -> Result<(), FormatError> {
        if self.style.minify {
            return Ok(());
        }
        self.bytes.extend_from_slice(self.style.le.as_bytes());
        self.bytes.extend_from_slice(self.style.base.as_bytes());
        for _ in 0..depth.min(MAX_INDENT_LEVELS) {
            self.bytes.extend_from_slice(self.style.indent.as_bytes());
        }
        self.check()
    }

    /// A line break that also minifying needs (after a line comment, between two documents).
    fn hard_line(&mut self, depth: usize) -> Result<(), FormatError> {
        if self.style.minify {
            self.bytes.extend_from_slice(self.style.le.as_bytes());
            self.check()
        } else {
            self.line(depth)
        }
    }

    fn check(&self) -> Result<(), FormatError> {
        if self.bytes.len() > self.style.limit {
            Err(FormatError::TooLarge)
        } else {
            Ok(())
        }
    }
}

/// `true` for the first byte of a character (not a UTF-8 continuation byte).
fn starts_char(b: u8) -> bool {
    b & 0xC0 != 0x80
}

// ---------------------------------------------------------------- JSON

/// What was written last – it decides what comes before the next token.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Prev {
    Start,
    Open,
    Comma,
    Colon,
    Value,
    LineComment,
    BlockComment,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum JsonMode {
    Between,
    Str {
        escape: bool,
    },
    Token,
    /// A `/` that may start a comment.
    Slash {
        in_token: bool,
    },
    LineComment,
    BlockComment {
        star: bool,
    },
}

fn json<'a>(
    chunks: impl Iterator<Item = &'a str>,
    style: &Style<'_>,
) -> Result<Vec<u8>, FormatError> {
    let mut out = Out {
        bytes: Vec::new(),
        style,
    };
    // the open brackets and where they are – for "closes another kind" and "never closed"
    let mut stack: Vec<(u8, usize)> = Vec::new();
    let mut prev = Prev::Start;
    let mut mode = JsonMode::Between;
    let mut at = 0usize; // characters before the current byte
    let mut began = 0usize; // where the string or comment that is open began
    let mut broke = false; // a line break since the last token
    let mut owed = false;

    // what stands before a value (a string, a bare token, an opening bracket)
    // `owed`: a block comment stands on the line of a comma or an opening bracket – the line
    // break that belongs after those comes after the comment
    fn before_value(
        out: &mut Out<'_>,
        prev: Prev,
        depth: usize,
        owed: bool,
    ) -> Result<(), FormatError> {
        match prev {
            Prev::Start => Ok(()),
            Prev::Open | Prev::Comma => out.line(depth),
            Prev::BlockComment if owed => out.line(depth),
            Prev::Colon | Prev::BlockComment => {
                if !out.style.minify {
                    out.bytes.push(b' ');
                }
                Ok(())
            }
            // two values without a comma: JSON Lines at the top, lenient inside
            Prev::Value if depth == 0 => out.hard_line(0),
            Prev::Value => {
                out.bytes.push(b' ');
                Ok(())
            }
            Prev::LineComment => out.hard_line(depth),
        }
    }
    // a comment stays on the line of the token before it when it stood there
    fn before_comment(
        out: &mut Out<'_>,
        prev: Prev,
        depth: usize,
        own_line: bool,
    ) -> Result<(), FormatError> {
        match prev {
            Prev::Start => Ok(()),
            Prev::Open | Prev::Comma if own_line => out.line(depth),
            Prev::Open | Prev::Comma => {
                if !out.style.minify {
                    out.bytes.push(b' ');
                }
                Ok(())
            }
            Prev::LineComment => out.hard_line(depth),
            Prev::Colon | Prev::Value | Prev::BlockComment => {
                if !out.style.minify {
                    out.bytes.push(b' ');
                }
                Ok(())
            }
        }
    }

    for chunk in chunks {
        for &b in chunk.as_bytes() {
            let here = at;
            if starts_char(b) {
                at += 1;
            }
            // a `/` decides with the byte after it
            if let JsonMode::Slash { in_token } = mode {
                match b {
                    b'/' | b'*' => {
                        began = here - 1;
                        if in_token {
                            prev = Prev::Value;
                        }
                        owed = match prev {
                            Prev::Open | Prev::Comma => !broke,
                            Prev::BlockComment => owed,
                            _ => false,
                        };
                        before_comment(&mut out, prev, stack.len(), broke)?;
                        out.bytes.push(b'/');
                        out.bytes.push(b);
                        mode = if b == b'/' {
                            JsonMode::LineComment
                        } else {
                            JsonMode::BlockComment { star: false }
                        };
                        continue;
                    }
                    _ => {
                        if !in_token {
                            before_value(&mut out, prev, stack.len(), owed)?;
                        }
                        out.bytes.push(b'/');
                        mode = JsonMode::Token;
                    }
                }
            }
            match mode {
                JsonMode::Str { escape } => {
                    out.bytes.push(b);
                    if escape {
                        mode = JsonMode::Str { escape: false };
                    } else if b == b'\\' {
                        mode = JsonMode::Str { escape: true };
                    } else if b == b'"' {
                        mode = JsonMode::Between;
                        prev = Prev::Value;
                        broke = false;
                    }
                    continue;
                }
                JsonMode::LineComment => {
                    if b == b'\n' || b == b'\r' {
                        mode = JsonMode::Between;
                        prev = Prev::LineComment;
                        broke = true;
                    } else {
                        out.bytes.push(b);
                    }
                    continue;
                }
                JsonMode::BlockComment { star } => {
                    out.bytes.push(b);
                    if star && b == b'/' {
                        mode = JsonMode::Between;
                        prev = Prev::BlockComment;
                        broke = false;
                    } else {
                        mode = JsonMode::BlockComment { star: b == b'*' };
                    }
                    continue;
                }
                JsonMode::Token | JsonMode::Between | JsonMode::Slash { .. } => {}
            }
            let in_token = mode == JsonMode::Token;
            match b {
                b' ' | b'\t' | b'\n' | b'\r' => {
                    if in_token {
                        mode = JsonMode::Between;
                        prev = Prev::Value;
                    }
                    broke |= b == b'\n' || b == b'\r';
                    continue;
                }
                b'/' => {
                    mode = JsonMode::Slash { in_token };
                    continue;
                }
                b'"' | b'{' | b'[' | b'}' | b']' | b',' | b':' => {
                    if in_token {
                        mode = JsonMode::Between;
                        prev = Prev::Value;
                    }
                    match b {
                        b'"' => {
                            began = here;
                            before_value(&mut out, prev, stack.len(), owed)?;
                            out.bytes.push(b);
                            mode = JsonMode::Str { escape: false };
                        }
                        b'{' | b'[' => {
                            before_value(&mut out, prev, stack.len(), owed)?;
                            out.bytes.push(b);
                            stack.push((b, here));
                            prev = Prev::Open;
                        }
                        b'}' | b']' => {
                            let open = if b == b'}' { b'{' } else { b'[' };
                            match stack.pop() {
                                Some((o, _)) if o == open => {}
                                _ => return Err(FormatError::Invalid(here)),
                            }
                            match prev {
                                Prev::Open => {}
                                Prev::LineComment => out.hard_line(stack.len())?,
                                _ => out.line(stack.len())?,
                            }
                            out.bytes.push(b);
                            prev = Prev::Value;
                        }
                        _ => {
                            if prev == Prev::LineComment {
                                out.hard_line(stack.len())?;
                            }
                            out.bytes.push(b);
                            prev = if b == b',' { Prev::Comma } else { Prev::Colon };
                        }
                    }
                }
                _ => {
                    if !in_token {
                        before_value(&mut out, prev, stack.len(), owed)?;
                        mode = JsonMode::Token;
                    }
                    out.bytes.push(b);
                }
            }
            broke = false;
        }
        out.check()?;
    }
    match mode {
        JsonMode::Str { .. } | JsonMode::BlockComment { .. } => {
            return Err(FormatError::Invalid(began));
        }
        JsonMode::Slash { in_token } => {
            if !in_token {
                before_value(&mut out, prev, stack.len(), owed)?;
            }
            out.bytes.push(b'/');
        }
        _ => {}
    }
    if let Some(&(_, open)) = stack.last() {
        return Err(FormatError::Invalid(open));
    }
    Ok(out.bytes)
}

// ---------------------------------------------------------------- XML

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Markup {
    Open,
    Close,
    Empty,
    Comment,
    Pi,
    Doctype,
    Cdata,
}

/// What the scanner is in.
#[derive(Clone, Copy, PartialEq, Eq)]
enum XmlMode {
    Text,
    /// The first bytes of a markup: its kind is not known yet.
    Begin,
    Tag {
        quote: u8,
    },
    Comment,
    Cdata,
    Pi,
    Doctype {
        quote: u8,
        brackets: usize,
    },
}

fn xml<'a>(
    chunks: impl Iterator<Item = &'a str>,
    style: &Style<'_>,
) -> Result<Vec<u8>, FormatError> {
    let mut out = Out {
        bytes: Vec::new(),
        style,
    };
    let mut mode = XmlMode::Text;
    let mut depth = 0usize;
    // inside `xml:space="preserve"`: the depth at which it ends
    let mut preserve: Option<usize> = None;
    // the markup before the text that is being read (`None`: the start of the input)
    let mut prev: Option<Markup> = None;
    // text since the last markup, while it is white space only; real text goes out at once
    let mut gap: Vec<u8> = Vec::new();
    let mut gap_has_text = false;
    // the markup being read: all of a tag, the first bytes of anything else
    let mut tok: Vec<u8> = Vec::new();
    let mut kind = Markup::Open;
    let mut began = 0usize;
    let mut at = 0usize;

    // what stands between the markup before and this one
    #[allow(clippy::too_many_arguments)]
    fn between(
        out: &mut Out<'_>,
        gap: &mut Vec<u8>,
        gap_has_text: bool,
        prev: Option<Markup>,
        kind: Markup,
        depth: usize,
        preserved: bool,
    ) -> Result<(), FormatError> {
        let verbatim = preserved
            || gap_has_text
            || kind == Markup::Cdata
            || prev == Some(Markup::Cdata)
            // the white space between `<a>` and `</a>` is all the element holds
            || (prev == Some(Markup::Open) && kind == Markup::Close);
        if verbatim {
            out.bytes.append(gap);
            return Ok(());
        }
        gap.clear();
        if prev.is_none() {
            return Ok(()); // white space before the first markup
        }
        out.line(if kind == Markup::Close {
            depth.saturating_sub(1)
        } else {
            depth
        })
    }

    for chunk in chunks {
        for &b in chunk.as_bytes() {
            let here = at;
            if starts_char(b) {
                at += 1;
            }
            match mode {
                XmlMode::Text => {
                    if b == b'<' {
                        began = here;
                        tok.clear();
                        tok.push(b);
                        mode = XmlMode::Begin;
                    } else if gap_has_text {
                        out.bytes.push(b);
                    } else if matches!(b, b' ' | b'\t' | b'\n' | b'\r') {
                        gap.push(b);
                    } else {
                        // text: it and the white space around it stay as they are
                        gap_has_text = true;
                        out.bytes.append(&mut gap);
                        out.bytes.push(b);
                    }
                }
                XmlMode::Begin => {
                    tok.push(b);
                    // enough to tell `<![CDATA[` from `<!--` from `<!DOCTYPE` from a tag
                    let known = if tok.starts_with(b"<!--") {
                        Some((Markup::Comment, XmlMode::Comment))
                    } else if tok.starts_with(b"<![CDATA[") {
                        Some((Markup::Cdata, XmlMode::Cdata))
                    } else if b"<![CDATA[".starts_with(&tok) || b"<!--".starts_with(&tok) {
                        None
                    } else if tok.starts_with(b"<!") {
                        Some((
                            Markup::Doctype,
                            XmlMode::Doctype {
                                quote: 0,
                                brackets: 0,
                            },
                        ))
                    } else if tok.starts_with(b"<?") {
                        Some((Markup::Pi, XmlMode::Pi))
                    } else {
                        Some((Markup::Open, XmlMode::Tag { quote: 0 }))
                    };
                    let Some((k, m)) = known else {
                        continue;
                    };
                    kind = k;
                    mode = m;
                    match k {
                        // a tag is kept whole until its end says what it is
                        Markup::Open => {
                            let last = tok.pop().unwrap_or(b'<');
                            // (its second byte is looked at again as part of the tag)
                            match tag_byte(&mut tok, last, &mut mode) {
                                TagEnd::No => {}
                                TagEnd::Yes => {
                                    end_tag(
                                        &mut out,
                                        &mut gap,
                                        &mut gap_has_text,
                                        &mut prev,
                                        &mut depth,
                                        &mut preserve,
                                        &tok,
                                    )?;
                                    mode = XmlMode::Text;
                                }
                            }
                        }
                        _ => {
                            let preserved = preserve.is_some();
                            between(&mut out, &mut gap, gap_has_text, prev, k, depth, preserved)?;
                            gap_has_text = false;
                            out.bytes.extend_from_slice(&tok);
                            // the doctype looks at the bytes it has already
                            if let XmlMode::Doctype { .. } = mode {
                                let (mut quote, mut brackets) = (0u8, 0usize);
                                let mut ended = false;
                                for &t in &tok[2..] {
                                    ended = doctype_byte(t, &mut quote, &mut brackets);
                                }
                                if ended {
                                    prev = Some(k);
                                    mode = XmlMode::Text;
                                } else {
                                    mode = XmlMode::Doctype { quote, brackets };
                                }
                            }
                        }
                    }
                }
                XmlMode::Tag { .. } => {
                    if let TagEnd::Yes = tag_byte(&mut tok, b, &mut mode) {
                        end_tag(
                            &mut out,
                            &mut gap,
                            &mut gap_has_text,
                            &mut prev,
                            &mut depth,
                            &mut preserve,
                            &tok,
                        )?;
                        mode = XmlMode::Text;
                    }
                }
                XmlMode::Comment | XmlMode::Cdata | XmlMode::Pi => {
                    out.bytes.push(b);
                    let end: &[u8] = match mode {
                        XmlMode::Comment => b"-->",
                        XmlMode::Cdata => b"]]>",
                        _ => b"?>",
                    };
                    // (`tok` holds the start: a comment is at least `<!---->`)
                    tok.push(b);
                    if tok.len() > 16 {
                        tok.drain(..tok.len() - 8);
                    }
                    let min = match mode {
                        XmlMode::Comment => 7,
                        XmlMode::Cdata => 12,
                        _ => 4,
                    };
                    if b == b'>' && tok.ends_with(end) && (at - began) >= min {
                        prev = Some(kind);
                        mode = XmlMode::Text;
                    }
                }
                XmlMode::Doctype {
                    mut quote,
                    mut brackets,
                } => {
                    out.bytes.push(b);
                    if doctype_byte(b, &mut quote, &mut brackets) {
                        prev = Some(kind);
                        mode = XmlMode::Text;
                    } else {
                        mode = XmlMode::Doctype { quote, brackets };
                    }
                }
            }
        }
        out.check()?;
    }
    if mode != XmlMode::Text {
        return Err(FormatError::Invalid(began));
    }
    // text at the end stays; white space after the last markup goes
    Ok(out.bytes)
}

enum TagEnd {
    No,
    Yes,
}

/// One byte of a tag; `>` outside quotes ends it.
fn tag_byte(tok: &mut Vec<u8>, b: u8, mode: &mut XmlMode) -> TagEnd {
    tok.push(b);
    let XmlMode::Tag { quote } = mode else {
        return TagEnd::No;
    };
    if *quote != 0 {
        if b == *quote {
            *quote = 0;
        }
    } else if b == b'"' || b == b'\'' {
        *quote = b;
    } else if b == b'>' {
        return TagEnd::Yes;
    }
    TagEnd::No
}

/// One byte of a `<!…>` declaration; `true`: it ends here (`>` outside quotes and `[ ]`).
fn doctype_byte(b: u8, quote: &mut u8, brackets: &mut usize) -> bool {
    if *quote != 0 {
        if b == *quote {
            *quote = 0;
        }
    } else {
        match b {
            b'"' | b'\'' => *quote = b,
            b'[' => *brackets += 1,
            b']' => *brackets = brackets.saturating_sub(1),
            b'>' if *brackets == 0 => return true,
            _ => {}
        }
    }
    false
}

/// A whole tag was read: what stands before it, the tag, and what it does to the depth.
fn end_tag(
    out: &mut Out<'_>,
    gap: &mut Vec<u8>,
    gap_has_text: &mut bool,
    prev: &mut Option<Markup>,
    depth: &mut usize,
    preserve: &mut Option<usize>,
    tok: &[u8],
) -> Result<(), FormatError> {
    let kind = if tok.starts_with(b"</") {
        Markup::Close
    } else if tok.ends_with(b"/>") {
        Markup::Empty
    } else {
        Markup::Open
    };
    let preserved = preserve.is_some();
    let verbatim = preserved
        || *gap_has_text
        || *prev == Some(Markup::Cdata)
        || (*prev == Some(Markup::Open) && kind == Markup::Close);
    if verbatim {
        out.bytes.append(gap);
    } else {
        gap.clear();
        if prev.is_some() {
            out.line(if kind == Markup::Close {
                depth.saturating_sub(1)
            } else {
                *depth
            })?;
        }
    }
    *gap_has_text = false;
    out.bytes.extend_from_slice(tok);
    match kind {
        Markup::Open => {
            *depth += 1;
            if preserve.is_none() && says_preserve(tok) {
                *preserve = Some(*depth);
            }
        }
        Markup::Close => {
            if *preserve == Some(*depth) {
                *preserve = None;
            }
            *depth = depth.saturating_sub(1);
        }
        _ => {}
    }
    *prev = Some(kind);
    Ok(())
}

/// Does an opening tag carry `xml:space="preserve"`?
fn says_preserve(tag: &[u8]) -> bool {
    const KEY: &[u8] = b"xml:space";
    let Some(i) = tag.windows(KEY.len()).position(|w| w == KEY) else {
        return false;
    };
    let rest: Vec<u8> = tag[i + KEY.len()..]
        .iter()
        .copied()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    rest.starts_with(b"=\"preserve\"") || rest.starts_with(b"='preserve'")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn style(minify: bool) -> Style<'static> {
        Style {
            indent: "  ",
            le: "\n",
            base: "",
            minify,
            limit: usize::MAX,
        }
    }

    fn run(kind: Kind, text: &str, minify: bool) -> Result<String, FormatError> {
        // in pieces of three bytes cut at character borders: every state crosses a border
        let mut pieces = Vec::new();
        let mut rest = text;
        while !rest.is_empty() {
            let mut n = 3.min(rest.len());
            while !rest.is_char_boundary(n) {
                n += 1;
            }
            pieces.push(&rest[..n]);
            rest = &rest[n..];
        }
        let cut = reformat(kind, pieces.into_iter(), &style(minify));
        assert_eq!(cut, reformat(kind, std::iter::once(text), &style(minify)));
        cut
    }

    #[derive(serde::Deserialize, serde::Serialize)]
    struct Case {
        name: String,
        kind: String,
        input: String,
        format: String,
        minify: String,
    }

    #[test]
    fn the_cases_of_the_test_data_in_both_directions() {
        let mut cases: Vec<Case> =
            serde_json::from_str(include_str!("../../testdata/format.cases.json")).unwrap();
        assert!(cases.len() >= 20);
        // UPDATE_FORMAT_CASES=1 writes what the functions give – read the diff before keeping it
        if std::env::var_os("UPDATE_FORMAT_CASES").is_some() {
            for c in &mut cases {
                let kind = if c.kind == "json" {
                    Kind::Json
                } else {
                    Kind::Xml
                };
                c.format = run(kind, &c.input, false).unwrap();
                c.minify = run(kind, &c.input, true).unwrap();
            }
            let path = concat!(env!("CARGO_MANIFEST_DIR"), "/testdata/format.cases.json");
            let text = serde_json::to_string_pretty(&cases).unwrap() + "\n";
            std::fs::write(path, text).unwrap();
        }
        for c in cases {
            let kind = if c.kind == "json" {
                Kind::Json
            } else {
                Kind::Xml
            };
            let f = run(kind, &c.input, false).unwrap();
            assert_eq!(f, c.format, "format: {}", c.name);
            let m = run(kind, &c.input, true).unwrap();
            assert_eq!(m, c.minify, "minify: {}", c.name);
            // nothing is lost and nothing wanders
            assert_eq!(
                run(kind, &f, true).unwrap(),
                m,
                "minify(format): {}",
                c.name
            );
            assert_eq!(
                run(kind, &f, false).unwrap(),
                f,
                "format(format): {}",
                c.name
            );
            assert_eq!(
                run(kind, &m, true).unwrap(),
                m,
                "minify(minify): {}",
                c.name
            );
            assert_eq!(
                run(kind, &m, false).unwrap(),
                f,
                "format(minify): {}",
                c.name
            );
        }
    }

    #[test]
    fn numbers_escapes_and_unicode_stay_byte_for_byte() {
        let text = r#"{"n":[1.0,1e400,12345678901234567890,-0,0.10],"s":"\u00e9\ud83d\ude00 \" \\ é😀 e\u0301","t":true,"z":null}"#;
        let f = run(Kind::Json, text, false).unwrap();
        for part in [
            "1.0",
            "1e400",
            "12345678901234567890",
            "-0",
            "0.10",
            r#""\u00e9\ud83d\ude00 \" \\ é😀 e\u0301""#,
        ] {
            assert!(f.contains(part), "{part} in {f}");
        }
        assert_eq!(run(Kind::Json, &f, true).unwrap(), text);
    }

    #[test]
    fn broken_input_names_the_place_and_changes_nothing() {
        let bad = |kind, text: &str| run(kind, text, false).unwrap_err();
        // the string that is not closed starts at character 6
        assert_eq!(bad(Kind::Json, r#"{"a": "open"#), FormatError::Invalid(6));
        // the bracket that is not closed
        assert_eq!(bad(Kind::Json, r#"{"a": [1, 2"#), FormatError::Invalid(6));
        assert_eq!(bad(Kind::Json, "é{"), FormatError::Invalid(1));
        // a bracket that closes another kind, one too many
        assert_eq!(bad(Kind::Json, "[1}"), FormatError::Invalid(2));
        assert_eq!(bad(Kind::Json, "[]]"), FormatError::Invalid(2));
        assert_eq!(bad(Kind::Json, "[1] /* open"), FormatError::Invalid(4));
        assert_eq!(bad(Kind::Xml, "<a><b attr=\"x>"), FormatError::Invalid(3));
        assert_eq!(bad(Kind::Xml, "<a><!-- open"), FormatError::Invalid(3));
        assert_eq!(bad(Kind::Xml, "<a><![CDATA[ x ]]"), FormatError::Invalid(3));
        assert_eq!(bad(Kind::Xml, "<?xml"), FormatError::Invalid(0));
        // minifying is as strict
        assert_eq!(
            run(Kind::Json, "[", true).unwrap_err(),
            FormatError::Invalid(0)
        );
    }

    #[test]
    fn a_million_levels_deep_is_only_a_longer_loop() {
        let n = 1_000_000;
        let deep = format!("{}{}", "[".repeat(n), "]".repeat(n));
        assert_eq!(
            reformat(Kind::Json, std::iter::once(deep.as_str()), &style(true)).unwrap(),
            deep
        );
        // formatted, every level is a line – indented at most MAX_INDENT_LEVELS deep
        let f = reformat(
            Kind::Json,
            std::iter::once(&deep[n - 1000..n + 1000]),
            &style(false),
        )
        .unwrap();
        assert_eq!(f.lines().count(), 1999);
        let widest = f.lines().map(str::len).max().unwrap();
        assert_eq!(widest, MAX_INDENT_LEVELS * 2 + 2); // the innermost `[]`
        let xml = format!("{}{}", "<a>".repeat(n), "</a>".repeat(n));
        assert_eq!(
            reformat(Kind::Xml, std::iter::once(xml.as_str()), &style(true)).unwrap(),
            xml
        );
        // a limit instead of a result nobody can hold
        let small = Style {
            limit: 1 << 20,
            ..style(false)
        };
        assert_eq!(
            reformat(Kind::Json, std::iter::once(deep.as_str()), &small),
            Err(FormatError::TooLarge)
        );
    }

    #[test]
    fn indentation_line_break_and_base_come_from_the_style() {
        let s = Style {
            indent: "\t",
            le: "\r\n",
            base: "    ",
            minify: false,
            limit: usize::MAX,
        };
        assert_eq!(
            reformat(Kind::Json, std::iter::once(r#"{"a":[1]}"#), &s).unwrap(),
            "{\r\n    \t\"a\": [\r\n    \t\t1\r\n    \t]\r\n    }"
        );
        assert_eq!(
            reformat(Kind::Xml, std::iter::once("<a><b/></a>"), &s).unwrap(),
            "<a>\r\n    \t<b/>\r\n    </a>"
        );
    }

    #[test]
    fn detects_by_the_first_character_then_by_the_language() {
        let d = |t: &str, l: Option<&str>| detect(std::iter::once(t), l);
        assert_eq!(d("  \n{\"a\":1}", None), Some(Kind::Json));
        assert_eq!(d("\u{feff}[1]", Some("XML")), Some(Kind::Json));
        assert_eq!(d(" <a/>", Some("JSON")), Some(Kind::Xml));
        assert_eq!(d("// c\n{}", Some("JSON")), Some(Kind::Json));
        assert_eq!(d("\"just a string\"", Some("JSON")), Some(Kind::Json));
        assert_eq!(d("text", Some("XML")), Some(Kind::Xml));
        assert_eq!(d("12", None), None);
        assert_eq!(d("hello", Some("Rust")), None);
        assert_eq!(d("  \n ", Some("JSON")), None);
    }
}
