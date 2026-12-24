//! A form's sections (SPEC section 4, "Text in a form"): text shown among its
//! questions, the links to them from within the form, what a consent that links
//! to them comes to, and the id a wording is kept under.

use sha2::{Digest, Sha256};
use serde_json::Value as J;

use super::{said, truthy, ID_ALPHABET, ID_LENGTH};

/// A section of a form view, as far as it can be shown.
pub(super) struct Section<'a> {
    pub id: &'a str,
    pub title: Option<&'a str>,
    pub text: Option<&'a str>,
    /// The question it's shown above, as written.
    pub before: Option<&'a str>,
    /// Folded, as written: it counts only with a title.
    pub folded: bool,
    /// Its conditions, as written.
    pub when: Option<&'a J>,
}

/// What names a section: lower-case letters, digits and hyphens.
fn is_section_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// A form's `sections`, in order: those with an id of their own and something to
/// show. And the ids of those that can't be shown (`""` for one with none).
pub(super) fn read(list: Option<&J>) -> (Vec<Section<'_>>, Vec<&str>) {
    let mut out: Vec<Section> = Vec::new();
    let mut not = Vec::new();
    let list: &[J] = match list {
        None | Some(J::Null) => &[],
        Some(J::Array(list)) => list,
        Some(_) => return (out, vec![""]),
    };
    for s in list {
        let id = said(s.get("id")).unwrap_or_default();
        let (title, text) = (said(s.get("title")), said(s.get("text")));
        if !is_section_id(id) || (title.is_none() && text.is_none()) || out.iter().any(|o| o.id == id) {
            not.push(id);
            continue;
        }
        out.push(Section { id, title, text, before: said(s.get("before")), folded: truthy(s.get("folded")), when: s.get("when").filter(|w| !w.is_null()) });
    }
    (out, not)
}

/// The sections a markdown text links to within its form: what follows each
/// `#` in `[words](#id)`, and in a definition written apart (`[name]: #id`).
pub(super) fn links(markdown: &str) -> Vec<&str> {
    let mut out = Vec::new();
    for opening in ["](#", "](<#", "]: #"] {
        for (at, _) in markdown.match_indices(opening) {
            let rest = &markdown[at + opening.len()..];
            let end = rest.find(|c: char| c == ')' || c == '>' || c.is_whitespace()).unwrap_or(rest.len());
            out.push(&rest[..end]);
        }
    }
    out
}

/// Which sections the consent links to, directly or through one of them: a mark for each.
pub(super) fn linked(consent: Option<&str>, sections: &[Section]) -> Vec<bool> {
    let mut out = vec![false; sections.len()];
    let mut to: Vec<&str> = consent.map(links).unwrap_or_default();
    while let Some(id) = to.pop() {
        if let Some(at) = sections.iter().position(|s| s.id == id).filter(|at| !out[*at]) {
            out[at] = true;
            to.extend(sections[at].text.map(links).unwrap_or_default());
        }
    }
    out
}

/// What a person agrees to: the consent's words, and each section they link to
/// after them, in the form's order.
pub(super) fn wording(consent: &str, sections: &[Section], linked: &[bool]) -> String {
    let mut out = consent.to_string();
    for (s, _) in sections.iter().zip(linked).filter(|(_, linked)| **linked) {
        if let Some(title) = s.title {
            out.push_str("\n\n## ");
            out.push_str(title);
        }
        if let Some(text) = s.text {
            out.push_str("\n\n");
            out.push_str(text);
        }
    }
    out
}

/// The id a wording is kept under: 130 bits of its SHA-256, written as a row's
/// id is. The same words are the same id wherever they're met.
pub(super) fn wording_id(text: &str) -> String {
    let hash = Sha256::digest(text.as_bytes());
    let alphabet = ID_ALPHABET.as_bytes();
    let (mut bits, mut have, mut bytes) = (0u32, 0u32, hash.iter());
    let mut out = String::with_capacity(ID_LENGTH);
    while out.len() < ID_LENGTH {
        if have < 5 {
            bits = (bits << 8) | u32::from(*bytes.next().unwrap_or(&0));
            have += 8;
        }
        have -= 5;
        out.push(char::from(alphabet[(bits >> have) as usize & 31]));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_section_needs_an_id_of_its_own_and_something_to_show() {
        let list = json!([{"id": "a", "title": "A"}, {"id": "a", "text": "again"}, {"id": "B", "title": "B"}, {"id": "c"}, {"title": "no id"}, {"id": "d-2", "text": "D"}]);
        let (shown, not) = read(Some(&list));
        assert_eq!(shown.iter().map(|s| s.id).collect::<Vec<_>>(), ["a", "d-2"]);
        assert_eq!(not, ["a", "B", "c", ""]);
        assert_eq!(read(Some(&json!("text"))).1, [""]);
        assert!(read(None).0.is_empty() && read(None).1.is_empty());
    }

    #[test]
    fn links_within_a_form_are_found_however_markdown_writes_them() {
        assert_eq!(links("[a](#one), [b](#two \"title\") and [c](<#three>).\n\n[d]: #four\n"), ["one", "two", "three", "four"]);
        assert!(links("[a](https://example.org/#one) and # not a link").is_empty());
    }

    #[test]
    fn a_consent_takes_in_what_it_links_to_and_what_that_links_to() {
        let list = json!([{"id": "keep", "title": "Keeping", "text": "A year."}, {"id": "other", "text": "Not agreed to."}, {"id": "privacy", "text": "See [how long](#keep), and [this](#privacy)."}]);
        let (sections, _) = read(Some(&list));
        let consent = "I agree to [this](#privacy).";
        let marks = linked(Some(consent), &sections);
        assert_eq!(marks, [true, false, true]);
        assert_eq!(wording(consent, &sections, &marks), "I agree to [this](#privacy).\n\n## Keeping\n\nA year.\n\nSee [how long](#keep), and [this](#privacy).");
        assert_eq!(wording("Yes.", &sections, &linked(Some("Yes."), &sections)), "Yes.");
    }

    #[test]
    fn a_wording_has_one_id() {
        let id = wording_id("I agree.");
        assert_eq!(id.len(), ID_LENGTH);
        assert!(id.bytes().all(|b| ID_ALPHABET.as_bytes().contains(&b)));
        assert_eq!(id, wording_id("I agree."));
        assert_ne!(id, wording_id("I agree"));
    }
}
