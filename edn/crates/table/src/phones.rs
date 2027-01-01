//! Phone numbers (SPEC section 2, "Phone numbers"): what somebody types, read as one whole number, `+`
//! and digits (E.164), with an extension after `;ext=` (RFC 3966).
//!
//! A number is one its own country could give: as long as they are there, and starting as they do. Whether
//! anybody has it isn't known. The countries are libphonenumber's (`phones.txt`).

use regex_lite::Regex;

const COUNTRIES: &str = include_str!("phones.txt");

/// The most characters read: a number, spaced, with an extension.
const MOST: usize = 64;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Wrong {
    /// It doesn't say which country it's of, and nothing else does.
    Country,
    /// No number of its country's.
    Number,
}

/// A country's numbers: a line of `phones.txt`.
struct Country {
    id: &'static str,
    code: &'static str,
    /// What's dialled there before a number of another country.
    abroad: &'static str,
    /// What's dialled there before a number of its own, and what that is without it.
    dialled: &'static str,
    rewritten: &'static str,
    pattern: &'static str,
}

fn countries() -> impl Iterator<Item = Country> {
    COUNTRIES.lines().filter(|l| !l.starts_with('#')).filter_map(|line| {
        let mut part = line.split('\t');
        let mut next = || part.next();
        Some(Country { id: next()?, code: next()?, abroad: next()?, dialled: next()?, rewritten: next()?, pattern: next()? })
    })
}

impl Country {
    fn has(&self, number: &str) -> bool {
        Regex::new(&format!("^(?:{})$", self.pattern)).is_ok_and(|r| r.is_match(number))
    }

    /// `number` as it is from abroad: without what's dialled before it at home, unless it's part of the number.
    fn from_home(&self, number: &str) -> Option<String> {
        let without = (!self.dialled.is_empty()).then(|| Regex::new(&format!("^(?:{})", self.dialled)).ok()).flatten().and_then(|r| {
            let found = r.captures(number)?;
            let rest = &number[found.get(0)?.end()..];
            // What's rewritten takes its digits from the last group, when it was there.
            let last = found.len() > 1 && found.get(found.len() - 1).is_some();
            Some(if self.rewritten.is_empty() || !last {
                rest.to_string()
            } else {
                let mut start = String::new();
                found.expand(&braced(self.rewritten), &mut start);
                start + rest
            })
        });
        without.filter(|n| self.has(n)).or_else(|| self.has(number).then(|| number.to_string()))
    }
}

/// `9$1` as `9${1}`, so a digit or a letter after a group isn't read as its name.
fn braced(template: &str) -> String {
    let mut out = String::new();
    let mut chars = template.chars().peekable();
    while let Some(c) = chars.next() {
        out.push(c);
        if let ('$', Some(n)) = (c, chars.peek().copied().filter(char::is_ascii_digit)) {
            out.push('{');
            out.push(n);
            out.push('}');
            chars.next();
        }
    }
    out
}

/// Every country here, by its two capital letters (ISO 3166-1).
pub fn ids() -> Vec<&'static str> {
    countries().map(|c| c.id).filter(|id| id.len() == 2).collect()
}

/// Whether `id` is a country here.
pub fn is_country(id: &str) -> bool {
    id.len() == 2 && countries().any(|c| c.id == id)
}

/// The number typed as `text`, whole. One typed without its country's code is of `country`.
pub fn read(text: &str, country: Option<&str>) -> Result<String, Wrong> {
    let text = text.trim();
    if text.chars().count() > MOST {
        return Err(Wrong::Number);
    }
    let text = text.get(..4).filter(|s| s.eq_ignore_ascii_case("tel:")).map_or(text, |_| &text[4..]);
    let (number, extension) = parted(text).ok_or(Wrong::Number)?;
    let (international, digits) = digits(number).ok_or(Wrong::Number)?;
    let home = country.and_then(|id| countries().find(|c| c.id == id));
    let whole = if international {
        from_abroad(&digits)
    } else {
        let home = home.ok_or(if digits.len() < 4 { Wrong::Number } else { Wrong::Country })?;
        let abroad = if home.abroad.is_empty() { "00" } else { home.abroad };
        let past = Regex::new(&format!("^(?:{abroad})")).ok().and_then(|r| r.find(&digits).map(|m| m.end()));
        home.from_home(&digits)
            .map(|n| format!("+{}{n}", home.code))
            .or_else(|| past.and_then(|at| from_abroad(&digits[at..])))
            // Its calling code without the +.
            .or_else(|| digits.strip_prefix(home.code).and_then(|n| home.from_home(n)).map(|n| format!("+{}{n}", home.code)))
    }
    .ok_or(Wrong::Number)?;
    Ok(extension.map_or(whole.clone(), |e| format!("{whole};ext={e}")))
}

/// Whether `text` is a whole number as `read` writes it.
pub fn is_phone(text: &str) -> bool {
    text.starts_with('+') && read(text, None).is_ok_and(|n| n == text)
}

/// A number that starts with a calling code.
fn from_abroad(digits: &str) -> Option<String> {
    countries().filter(|c| digits.starts_with(c.code)).find_map(|c| c.from_home(&digits[c.code.len()..]).map(|n| format!("+{}{n}", c.code)))
}

/// A digit of any of the scripts a phone's keyboard may write one in.
fn digit(c: char) -> Option<char> {
    let zero = match c {
        '0'..='9' => '0',
        '\u{660}'..='\u{669}' => '\u{660}',
        '\u{6f0}'..='\u{6f9}' => '\u{6f0}',
        '\u{966}'..='\u{96f}' => '\u{966}',
        '\u{9e6}'..='\u{9ef}' => '\u{9e6}',
        '\u{ff10}'..='\u{ff19}' => '\u{ff10}',
        _ => return None,
    };
    char::from_digit(c as u32 - zero as u32, 10)
}

/// Marks that hide, as a number copied from elsewhere may have round it.
fn hidden(c: char) -> bool {
    matches!(c, '\u{ad}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
}

/// The digits of a number, and whether it starts with a `+`. None when anything in it isn't what a number is written with.
fn digits(number: &str) -> Option<(bool, String)> {
    let mut plus = false;
    let mut out = String::new();
    for c in number.chars() {
        match c {
            '+' | '\u{ff0b}' if out.is_empty() && !plus => plus = true,
            _ if hidden(c) || c.is_whitespace() => {}
            '(' | ')' | '-' | '.' | '/' | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{ff08}' | '\u{ff09}' | '\u{ff0d}' => {}
            _ => out.push(digit(c)?),
        }
    }
    (!out.is_empty()).then_some((plus, out))
}

/// A number and its extension: after `;ext=`, `ext.`, `x` or `#`. None when what follows isn't one.
fn parted(text: &str) -> Option<(&str, Option<String>)> {
    let Some(at) = text.find(|c: char| matches!(c, ';' | 'e' | 'E' | 'x' | 'X' | '#')) else { return Some((text, None)) };
    let (number, after) = text.split_at(at);
    let lower = after.to_ascii_lowercase();
    let rest = [";ext=", "extension", "extn", "ext", "x", "#"].iter().find_map(|m| lower.strip_prefix(m))?;
    let extension: String = rest.chars().filter(|c| !matches!(c, '.' | ':' | ' ' | '\u{a0}') && !hidden(*c)).map(digit).collect::<Option<_>>()?;
    (1..=10).contains(&extension.len()).then_some((number, Some(extension)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_typed_any_way_is_one_number() {
        for (country, want, typed) in [
            (Some("GB"), "+442079460000", &["020 7946 0000", "(020) 7946-0000", "+44 20 7946 0000", "+44 (0)20 7946 0000", "0044 20 7946 0000", "442079460000", "tel:+442079460000", "\u{202a}+44 20 7946 0000\u{202c}", "０２０ ７９４６ ００００"][..]),
            (Some("US"), "+12025550143", &["(202) 555-0143", "1-202-555-0143", "+1 202.555.0143", "2025550143"]),
            (Some("US"), "+442079460000", &["011 44 20 7946 0000", "+44 20 7946 0000"]),
            (Some("IT"), "+390612345678", &["06 1234 5678", "+39 06 12345678"]),
            (Some("AR"), "+5491123456789", &["011 15 2345-6789", "+54 9 11 2345 6789"]),
            (Some("FR"), "+33123456789", &["01 23 45 67 89", "+33 (0)1 23 45 67 89"]),
            (None, "+442079460000", &["+44 20 7946 0000"]),
            (Some("GB"), "+442079460000;ext=204", &["020 7946 0000 ext. 204", "020 7946 0000 x204", "+442079460000;ext=204", "020 7946 0000 #204", "020 7946 0000 Extension 204"]),
        ] {
            for t in typed {
                assert_eq!(read(t, country), Ok(want.to_string()), "{t}");
            }
            assert!(is_phone(want), "{want}");
        }
    }

    #[test]
    fn what_isnt_a_number_isnt() {
        for (t, country, why) in [
            ("020 7946 0000", None, Wrong::Country),
            ("020 7946 000", Some("GB"), Wrong::Number),
            ("020 7946 00000", Some("GB"), Wrong::Number),
            ("+44 20 7946 000", None, Wrong::Number),
            ("+999 1234567", None, Wrong::Number),
            ("999", Some("GB"), Wrong::Number),
            ("0800 FLOWERS", Some("GB"), Wrong::Number),
            ("ada@example.org", Some("GB"), Wrong::Number),
            ("+", Some("GB"), Wrong::Number),
            ("", None, Wrong::Number),
            ("020 7946 0000 ext. four", Some("GB"), Wrong::Number),
            ("+44+20 7946 0000", None, Wrong::Number),
            ("+1 202 555 0143, +1 202 555 0144", None, Wrong::Number),
        ] {
            assert_eq!(read(t, country), Err(why), "{t}");
        }
        assert!(!is_phone("442079460000") && !is_phone("+44 2079460000") && !is_phone("+4402079460000"));
    }

    #[test]
    fn every_country_can_be_read() {
        let mut n = 0;
        for c in countries() {
            for p in [c.pattern, c.dialled, c.abroad] {
                assert!(Regex::new(p).is_ok(), "{}: {p}", c.id);
            }
            assert!(c.code.bytes().all(|b| b.is_ascii_digit()) && !c.pattern.is_empty(), "{}", c.id);
            n += 1;
        }
        assert!(n > 240, "{n}");
        assert!(is_country("GB") && is_country("JE") && !is_country("001") && !is_country("gb") && !is_country("ZZ"));
    }

    #[test]
    fn whatever_is_read_is_read_back_as_itself() {
        let mut seed = 11u32;
        let all: Vec<&str> = countries().map(|c| c.id).collect();
        for _ in 0..20_000 {
            let mut next = |n: usize| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                seed as usize % n
            };
            let pieces = ["+", "0", "1", "44", "7", "9", "20", "555", " ", "x", "-", "00", "3", "٣"];
            let text: String = (0..2 + next(12)).map(|_| pieces[next(pieces.len())]).collect();
            if let Ok(number) = read(&text, Some(all[next(all.len())])) {
                assert!(is_phone(&number), "{text:?} gave {number:?}");
            }
        }
    }
}
