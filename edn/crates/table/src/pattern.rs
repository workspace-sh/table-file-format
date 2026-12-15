//! A field's `pattern`, read as JSON Schema reads it: an ECMA-262 regular expression with the `u`
//! flag, found anywhere in the text unless it's anchored (table-file-format#964). It's written out
//! for `regex-lite`, whose engine takes time linear in the text, so no pattern can stall a check.
//!
//! Written out, nothing is left to read differently: every character is written by its code point,
//! and each class (`.`, `\d`, `\s`, `\w`, `[…]`) as the set of code points ECMA-262 gives it, so
//! `\d` and `\w` are ASCII, as they are there, and `\s` is ECMA-262's white space and line
//! terminators. A pattern that can't be written so exactly (a lookaround, a backreference, `\p{…}`,
//! a repeat too large for the engine), or that isn't a regular expression with the `u` flag at all,
//! is `None`: its field's pattern isn't checked, and the validator says so.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use regex_lite::Regex;

/// Code points, as sorted ranges that don't touch.
type Set = Vec<(u32, u32)>;

const MAX: u32 = 0x10_FFFF;
const DIGIT: &[(u32, u32)] = &[(0x30, 0x39)];
const WORD: &[(u32, u32)] = &[(0x30, 0x39), (0x41, 0x5A), (0x5F, 0x5F), (0x61, 0x7A)];
/// ECMA-262's WhiteSpace (tab, vertical tab, form feed, U+FEFF and Unicode's space separators) and
/// LineTerminator (line feed, carriage return, U+2028, U+2029).
const SPACE: &[(u32, u32)] = &[(0x09, 0x0D), (0x20, 0x20), (0xA0, 0xA0), (0x1680, 0x1680), (0x2000, 0x200A), (0x2028, 0x2029), (0x202F, 0x202F), (0x205F, 0x205F), (0x3000, 0x3000), (0xFEFF, 0xFEFF)];
/// What `.` doesn't match: the line terminators.
const LINE: &[(u32, u32)] = &[(0x0A, 0x0A), (0x0D, 0x0D), (0x2028, 0x2029)];

fn normal(mut s: Set) -> Set {
    s.sort_unstable();
    let mut out: Set = Vec::with_capacity(s.len());
    for (a, b) in s {
        match out.last_mut() {
            Some(last) if a <= last.1.saturating_add(1) => last.1 = last.1.max(b),
            _ => out.push((a, b)),
        }
    }
    out
}

fn complement(s: &[(u32, u32)]) -> Set {
    let mut out = Vec::new();
    let mut next = 0;
    for &(a, b) in s {
        if a > next {
            out.push((next, a - 1));
        }
        next = b + 1;
    }
    if next <= MAX {
        out.push((next, MAX));
    }
    out
}

/// A set as a class the engine reads, every code point by its number (surrogates are no characters).
fn write_set(out: &mut String, s: &[(u32, u32)]) {
    let mut ranges = Vec::new();
    for &(a, b) in s {
        if a < 0xD800 {
            ranges.push((a, b.min(0xD7FF)));
        }
        if b > 0xDFFF {
            ranges.push((a.max(0xE000), b));
        }
    }
    if ranges.is_empty() {
        // Nothing: matches no character.
        out.push_str(r"[^\s\S]");
        return;
    }
    out.push('[');
    for (a, b) in ranges {
        out.push_str(&format!("\\x{{{a:X}}}"));
        if b > a {
            out.push_str(&format!("-\\x{{{b:X}}}"));
        }
    }
    out.push(']');
}

/// An atom of a class or a pattern: one character, or a set (`\d`, `\s`, `\w` and their negations).
enum Atom {
    Char(u32),
    Set(Set),
}

struct Reader {
    p: Vec<char>,
    at: usize,
    out: String,
    names: Vec<String>,
}

impl Reader {
    fn peek(&self) -> Option<char> {
        self.p.get(self.at).copied()
    }

    fn peek_at(&self, n: usize) -> Option<char> {
        self.p.get(self.at + n).copied()
    }

    fn next(&mut self) -> Option<char> {
        let c = self.peek()?;
        self.at += 1;
        Some(c)
    }

    fn eat(&mut self, s: &str) -> bool {
        let n = s.chars().count();
        if self.p.get(self.at..self.at + n).is_some_and(|w| w.iter().copied().eq(s.chars())) {
            self.at += n;
            return true;
        }
        false
    }

    /// Disjunction: alternatives separated by `|`, up to a `)` or the end.
    fn disjunction(&mut self, depth: usize) -> Option<()> {
        if depth > 64 {
            return None;
        }
        loop {
            while !matches!(self.peek(), None | Some('|' | ')')) {
                self.term(depth)?;
            }
            if self.peek() == Some('|') {
                self.at += 1;
                self.out.push('|');
                continue;
            }
            return Some(());
        }
    }

    fn term(&mut self, depth: usize) -> Option<()> {
        let c = self.next()?;
        match c {
            // An assertion is never repeated.
            '^' | '$' => {
                self.out.push(c);
                return self.no_quantifier();
            }
            '\\' if matches!(self.peek(), Some('b' | 'B')) => {
                // An ASCII word boundary, as ECMA-262's is without the `i` flag.
                let b = self.next()?;
                self.out.push('\\');
                self.out.push(b);
                return self.no_quantifier();
            }
            '(' => {
                if self.eat("?:") {
                } else if self.eat("?<") {
                    // A lookbehind, or a group's name.
                    if matches!(self.peek(), Some('=' | '!')) {
                        return None;
                    }
                    let mut name = String::new();
                    loop {
                        match self.next()? {
                            '>' => break,
                            c if c.is_alphanumeric() || c == '_' || c == '$' => name.push(c),
                            _ => return None,
                        }
                    }
                    if name.is_empty() || name.starts_with(|c: char| c.is_numeric()) || self.names.contains(&name) {
                        return None;
                    }
                    self.names.push(name);
                } else if self.peek() == Some('?') {
                    // A lookahead, or a modifier.
                    return None;
                }
                self.out.push_str("(?:");
                self.disjunction(depth + 1)?;
                if self.next()? != ')' {
                    return None;
                }
                self.out.push(')');
            }
            '.' => write_set(&mut self.out, &complement(LINE)),
            '[' => self.class()?,
            '\\' => match self.escape(false)? {
                Atom::Char(c) => self.char(c),
                Atom::Set(s) => write_set(&mut self.out, &s),
            },
            // Nothing to repeat, or (with the `u` flag) a character that must be escaped.
            '*' | '+' | '?' | '{' | '}' | ']' | ')' => return None,
            c => self.char(c as u32),
        }
        self.quantifier()
    }

    fn char(&mut self, c: u32) {
        self.out.push_str(&format!("\\x{{{c:X}}}"));
    }

    fn no_quantifier(&self) -> Option<()> {
        (!matches!(self.peek(), Some('*' | '+' | '?' | '{'))).then_some(())
    }

    fn number(&mut self) -> Option<u32> {
        let start = self.at;
        let mut n: u32 = 0;
        while let Some(d) = self.peek().and_then(|c| c.to_digit(10)) {
            n = n.checked_mul(10)?.checked_add(d)?;
            self.at += 1;
        }
        (self.at > start).then_some(n)
    }

    fn quantifier(&mut self) -> Option<()> {
        match self.peek() {
            Some(c @ ('*' | '+' | '?')) => {
                self.at += 1;
                self.out.push(c);
            }
            Some('{') => {
                self.at += 1;
                let low = self.number()?;
                let high = if self.eat(",") { if self.peek() == Some('}') { None } else { Some(self.number()?) } } else { Some(low) };
                if self.next()? != '}' || high.is_some_and(|h| h < low) {
                    return None;
                }
                self.out.push_str(&match high {
                    Some(h) if h == low => format!("{{{low}}}"),
                    Some(h) => format!("{{{low},{h}}}"),
                    None => format!("{{{low},}}"),
                });
            }
            _ => return Some(()),
        }
        if self.peek() == Some('?') {
            self.at += 1;
            self.out.push('?');
        }
        Some(())
    }

    fn hex(&mut self, n: usize) -> Option<u32> {
        let mut v = 0;
        for _ in 0..n {
            v = v * 16 + self.next()?.to_digit(16)?;
        }
        Some(v)
    }

    /// After a `\`: what it stands for, in a class or out of one.
    fn escape(&mut self, in_class: bool) -> Option<Atom> {
        let c = self.next()?;
        let ch = |c: u32| Some(Atom::Char(c));
        match c {
            'd' => Some(Atom::Set(DIGIT.to_vec())),
            'D' => Some(Atom::Set(complement(DIGIT))),
            'w' => Some(Atom::Set(WORD.to_vec())),
            'W' => Some(Atom::Set(complement(WORD))),
            's' => Some(Atom::Set(SPACE.to_vec())),
            'S' => Some(Atom::Set(complement(SPACE))),
            'f' => ch(0x0C),
            'n' => ch(0x0A),
            'r' => ch(0x0D),
            't' => ch(0x09),
            'v' => ch(0x0B),
            'b' if in_class => ch(0x08),
            '-' if in_class => ch(0x2D),
            'c' => {
                let l = self.next()?;
                l.is_ascii_alphabetic().then_some(Atom::Char(l as u32 % 32))
            }
            '0' if !self.peek().is_some_and(|c| c.is_ascii_digit()) => ch(0),
            'x' => self.hex(2).map(Atom::Char),
            'u' => {
                if self.eat("{") {
                    let start = self.at;
                    let mut v: u32 = 0;
                    while let Some(d) = self.peek().and_then(|c| c.to_digit(16)) {
                        v = v.checked_mul(16)?.checked_add(d)?;
                        self.at += 1;
                    }
                    if self.at == start || self.next()? != '}' || v > MAX || (0xD800..=0xDFFF).contains(&v) {
                        return None;
                    }
                    return ch(v);
                }
                let v = self.hex(4)?;
                match v {
                    // A pair of escapes is one character; a surrogate by itself is none a value holds.
                    0xD800..=0xDBFF if self.peek() == Some('\\') && self.peek_at(1) == Some('u') => {
                        self.at += 2;
                        let low = self.hex(4)?;
                        (0xDC00..=0xDFFF).contains(&low).then(|| Atom::Char(0x10000 + ((v - 0xD800) << 10) + (low - 0xDC00)))
                    }
                    0xD800..=0xDFFF => None,
                    v => ch(v),
                }
            }
            // With the `u` flag only these stand for themselves.
            '^' | '$' | '\\' | '.' | '*' | '+' | '?' | '(' | ')' | '[' | ']' | '{' | '}' | '|' | '/' => ch(c as u32),
            // A backreference, `\p{…}`, or an escape the `u` flag refuses.
            _ => None,
        }
    }

    fn class(&mut self) -> Option<()> {
        let negated = self.eat("^");
        let mut set: Set = Vec::new();
        loop {
            let a = match self.next()? {
                ']' => break,
                '\\' => self.escape(true)?,
                c => Atom::Char(c as u32),
            };
            // A range, unless the `-` is the last thing in the class.
            if self.peek() == Some('-') && self.peek_at(1).is_some_and(|c| c != ']') {
                self.at += 1;
                let b = match self.next()? {
                    '\\' => self.escape(true)?,
                    c => Atom::Char(c as u32),
                };
                match (a, b) {
                    (Atom::Char(a), Atom::Char(b)) if a <= b => set.push((a, b)),
                    _ => return None,
                }
                continue;
            }
            match a {
                Atom::Char(c) => set.push((c, c)),
                Atom::Set(s) => set.extend(s),
            }
        }
        let set = normal(set);
        write_set(&mut self.out, &if negated { complement(&set) } else { set });
        Some(())
    }
}

/// `pattern` written for the engine, or None when it can't be read exactly so.
fn translate(pattern: &str) -> Option<String> {
    let mut r = Reader { p: pattern.chars().collect(), at: 0, out: String::with_capacity(pattern.len() * 2), names: Vec::new() };
    r.disjunction(0)?;
    // A `)` with no group to close.
    (r.at == r.p.len()).then_some(r.out)
}

/// Patterns compiled so far, by their text: each is compiled once, however many fields and checks
/// ask for it. Forgotten all at once past `MOST_PATTERNS`.
static PATTERNS: OnceLock<Mutex<HashMap<String, Option<Arc<Regex>>>>> = OnceLock::new();
const MOST_PATTERNS: usize = 1024;

/// `pattern` compiled, or None when it isn't checked.
pub(crate) fn compiled(pattern: &str) -> Option<Arc<Regex>> {
    let patterns = PATTERNS.get_or_init(Default::default);
    if let Some(found) = patterns.lock().ok().and_then(|p| p.get(pattern).cloned()) {
        return found;
    }
    let regex = translate(pattern).and_then(|p| Regex::new(&p).ok()).map(Arc::new);
    if let Ok(mut p) = patterns.lock() {
        if p.len() >= MOST_PATTERNS {
            p.clear();
        }
        p.insert(pattern.to_string(), regex.clone());
    }
    regex
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matches(p: &str, s: &str) -> bool {
        compiled(p).unwrap_or_else(|| panic!("{p} isn't checked")).is_match(s)
    }

    #[test]
    fn a_pattern_is_read_as_javascript_reads_it_with_the_u_flag() {
        for (p, yes, no) in [
            (r"^\d+$", "123", "١٢٣"),
            (r"^\D$", "a", "1"),
            (r"^\w+$", "ab_1", "é"),
            (r"^\W$", "é", "a"),
            (r"^\s$", "\u{a0}", "x"),
            (r"^\s$", "\u{feff}", "\u{180e}"),
            (r"^\s$", "\u{2029}", "\u{200b}"),
            (r"^\S$", "x", " "),
            (r"^.$", "😀", "\n"),
            (r"^.$", "a", "\u{2028}"),
            (r"^.$", "\u{85}", "\r"),
            (r"b", "abc", "ac"),
            (r"^[^a]$", "😀", "a"),
            (r"^[^]$", "\n", "ab"),
            (r"^(?:a[]|b)$", "b", "a"),
            (r"^(?<y>\d{4})-\d{2}$", "2026-12", "26-12"),
            (r"^a+?b$", "aab", "ba"),
            (r"^a{2,}$", "aaa", "a"),
            (r"^a{2}$", "aa", "aaa"),
            (r"^é$", "é", "e"),
            (r"^[\-a]$", "-", "b"),
            (r"^[a-]$", "-", "b"),
            (r"^[-a]$", "-", "b"),
            (r"^[\d,]+$", "1,2", "1;2"),
            (r"^[\D]$", "a", "1"),
            (r"^[^\s]$", "a", "\t"),
            (r"^[\w-]+$", "a-b_c", "a b"),
            (r"^[😀-😂]$", "😁", "😃"),
            (r"^\u{1F600}$", "😀", "😁"),
            (r"^😀$", "😀", "😁"),
            (r"^\x41B$", "AB", "ab"),
            (r"^\t\n\v\f\r\0$", "\t\n\u{b}\u{c}\r\0", "x"),
            (r"^\cJ$", "\n", "J"),
            (r"^[\b]$", "\u{8}", "b"),
            (r"\bword\b", "a word.", "swordfish"),
            (r"\Bor\B", "word", "or"),
            (r"é\b", "éa", "é"),
            (r"^\/\.\*\+\?\(\)\[\]\{\}\|\\\^\$$", r"/.*+?()[]{}|\^$", "x"),
            (r"^(a|)$", "", "b"),
            (r"^(?:a|b(?:c|d))$", "bd", "bc d"),
            (r"^[.]$", ".", "a"),
            (r"^[$^]+$", "^$", "a"),
            (r"^a|b$", "ax", "xa"),
        ] {
            assert!(matches(p, yes), "{p} {yes:?}");
            assert!(!matches(p, no), "{p} {no:?}");
        }
    }

    #[test]
    fn what_cant_be_read_exactly_isnt_checked() {
        for p in [
            r"a(?=b)",
            r"a(?!b)",
            r"(?<=a)b",
            r"(?<!a)b",
            r"^(?=.*[0-9])[a-z0-9]{4}$",
            r"(a)\1",
            r"(?<n>a)\k<n>",
            r"^\p{L}+$",
            r"^\P{L}+$",
            "(",
            ")",
            "a)",
            "[a",
            "a{",
            "a}",
            "]",
            "a{2,1}",
            "*a",
            "a**",
            "^*",
            r"\b+",
            "(?i)a",
            "(?i:a)",
            r"\e",
            r"\-",
            r"[\d-z]",
            r"[z-a]",
            r"\uD800",
            r"\u{110000}",
            r"\c1",
            r"\01",
            r"(?<a>x)(?<a>y)",
            "(?:a{1000}){1000}",
        ] {
            assert!(compiled(p).is_none(), "{p}");
        }
    }

    #[test]
    fn a_hostile_pattern_costs_no_more_than_any_other() {
        // The engine is linear in the text.
        assert!(!matches("^(a+)+$", &format!("{}!", "a".repeat(5000))));
    }

    #[test]
    fn a_pattern_is_compiled_once() {
        assert!(Arc::ptr_eq(&compiled("^x+$").unwrap(), &compiled("^x+$").unwrap()));
    }
}
