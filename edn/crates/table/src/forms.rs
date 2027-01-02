//! Forms (SPEC section 4, "Forms"; DECISIONS D69): what a form asks for, whether an entry answers it,
//! and an entry as a row. One set of rules for whoever draws a form, whoever receives its entries and
//! whoever adds them to the table, so all three accept and refuse the same ones.
//!
//! - `forms.problems {schema, view}`: why a form can't work as it's written, `[{code, field?, key?}]`.
//! - `forms.definition {schema, view}`: the form as it's given to whoever fills it in: what it asks,
//!   and nothing else of the table.
//! - `forms.check {form, values, consent?, now?}`: what's wrong with `values` (their JSON text) as
//!   answers to a definition, `[{field?, code, details}]`.
//! - `forms.entry {form, values, id, at, consent?}`: the answers as an entry. It isn't checked.
//! - `forms.shown {form, values}`: the names of the questions asked, given the answers so far (`when`).
//! - `forms.shownSections {form, values}`: the ids of the sections shown, the same way.
//! - `forms.wordingId {text}`: the id a consent's wording is kept under.
//! - `profiles.read {text, services, picked?, country?}` and `phones.read {text, country?}`: what was typed,
//!   as it's kept (`{value}`), or why it can't be (`{problem}`).
//! - `forms.accept {schema, view, entry, receivedAt, taken?}`: what adding an entry (its JSON text, as
//!   received) to the table comes to. The rows aren't here, so it's asked twice: without `taken` it
//!   answers `{"answer": "ask", "ask": {id, unique, keys}}`, what to look for among the rows, or that
//!   the entry is refused; with `taken`, what was found, it answers for good. The ask also has
//!   `emails`, each answer written as an email address (`{field, value}`, in lower case) to look for
//!   among the rows and the held entries (`taken.emails`: who has it, or null). Then `many` (the
//!   most a minute, when the receiver has taken more) holds an entry too (SPEC section 4, "Held
//!   entries").
//!
//! The schema's fields need their ids (SPEC section 2: a reader gives one to a field without).
//! Nothing here reads a clock: every time is given.
//!
//! **An entry comes from a stranger, and nothing it says is taken on trust.** What it is (its id, its
//! form, the time) is checked before anything is made of it. A value goes into a field only when the
//! form, as it is now, asks for that field: an `asked` naming any other field of the table, whether the
//! form asked for it once or never did (there's no telling which), writes nothing there, and its value
//! is kept apart with the entry. Sizes are bounded before they're used (an entry by what its form's
//! questions can hold, `Form::most_bytes`; `MOST_ASKED`, `MOST_PROBLEMS`), and serde_json refuses
//! text nested past 128 levels. A key written twice is its last, as JavaScript reads it.
//!
//! **Every question has a limit** (table-file-format#964): a text answer as many characters as what
//! it asks needs (`default_length`), or what the form's creator sets, never past `MOST_CHARACTERS`;
//! several choices as many as there are. The definition says them (`maxLength`, `maxItems`), so the
//! person filling it in is shown them, and they're checked as the field's JSON Schema.

use serde_json::{Map, Value as J};

mod sections;

use crate::encoding::{instant_of, is_date_time, is_duration, is_email, is_uri, is_uuid};
use crate::phones;
use crate::problems::{field_of, keys_of, stringify, truthy, value_details, value_problems, write_js, Code, Field};
use crate::profiles::{self, Service};
use crate::view::{kind_of, Js, Kind, Order, Test};

/// The largest entry any form takes, in bytes of its JSON: past what its own questions can hold
/// (`Form::most_bytes`), and never past this, it's refused unread.
pub const MOST_BYTES: usize = 256 * 1024;
/// The most bytes of answers read to be checked for the person filling a form in: past its questions'
/// limits, so each is said of its own question. What's left of `MOST_BYTES` is for what an entry says of itself.
pub const MOST_VALUES_BYTES: usize = 192 * 1024;
/// The most characters any one text answer may have, whatever a form's creator sets: under the
/// 32,767 a spreadsheet's cell holds, so an export keeps it whole.
pub const MOST_CHARACTERS: f64 = 20_000.0;

/// The most bytes a form's definition may be: what one published to a workspace's
/// members can hold, so a form that works by its link works there too.
pub const MOST_DEFINITION_BYTES: usize = 64 * 1024;

/// The longest a send button's words may be, in characters: a button, not a sentence.
pub const MOST_SEND_LABEL: usize = 40;

/// A form's `send_label` as a button shows it: trimmed, and absent when empty or too long.
fn send_label(v: Option<&J>) -> Option<&str> {
    v.and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= MOST_SEND_LABEL)
}
/// The most bytes a number takes as JSON: `-1.7976931348623157e+308`.
const NUMBER_BYTES: usize = 24;
/// The most fields an entry may say it was asked for.
pub const MOST_ASKED: usize = 1000;
/// The most problems said of one entry: past them there are more, and the entry is no better for it.
pub const MOST_PROBLEMS: usize = 100;
/// An entry's id: 26 characters of z-base-32, as a writer mints a row's (SPEC section 3, "System `id`").
const ID_LENGTH: usize = 26;
const ID_ALPHABET: &str = "ybndrfg8ejkmcpqxot1uwisza345h769";

/// HTML's autofill field names (the HTML standard, "Autofill"), as a question's `autocomplete` may be.
/// Those for passwords, one-time codes and payment cards aren't here: a form is no place for them, and
/// the device of whoever fills one in must never be asked for them.
const AUTOFILL: &[&str] = &[
    "name", "honorific-prefix", "given-name", "additional-name", "family-name", "honorific-suffix", "nickname", "username", "organization-title", "organization", "street-address", "address-line1", "address-line2",
    "address-line3", "address-level1", "address-level2", "address-level3", "address-level4", "country", "country-name", "postal-code", "transaction-currency", "transaction-amount", "language", "bday", "bday-day", "bday-month",
    "bday-year", "sex", "url", "photo", "tel", "tel-country-code", "tel-national", "tel-area-code", "tel-local", "tel-local-prefix", "tel-local-suffix", "tel-extension", "email", "impp",
];

/// Every key of a form view, of a definition and of an entry, each named in one place.
mod key {
    // A view.
    pub const ID: &str = "id";
    pub const NAME: &str = "name";
    pub const LAYOUT: &str = "layout";
    pub const FIELDS: &str = "fields";
    pub const FORM: &str = "form";
    /// The layout that makes a view a form.
    pub const FORM_LAYOUT: &str = "form";
    // A view's `form`.
    pub const TITLE: &str = "title";
    pub const DESCRIPTION: &str = "description";
    /// How each field is asked for, by its name: a `LABEL`, `HELP`, and whether it's `REQUIRED`.
    pub const QUESTIONS: &str = "questions";
    pub const LABEL: &str = "label";
    pub const HELP: &str = "help";
    pub const REQUIRED: &str = "required";
    pub const AUTOCOMPLETE: &str = "autocomplete";
    /// The country a phone number typed without its own is of.
    pub const COUNTRY: &str = "country";
    /// A question's conditions on earlier answers: it is asked only when all are met.
    pub const WHEN: &str = "when";
    /// A definition's: a conditional question that has to be answered when it is asked. Kept from `required`,
    /// so whoever doesn't know `when` requires it from no one.
    pub const REQUIRED_WHEN_ASKED: &str = "required_when_asked";
    pub const MAX_PER_PERSON: &str = "max_per_person";
    pub const CLOSES: &str = "closes";
    pub const CONSENT: &str = "consent";
    pub const CONFIRMATION: &str = "confirmation";
    /// The send button's words, in place of the app's own.
    pub const SEND_LABEL: &str = "send_label";
    pub const TIME_FIELD: &str = "time_field";
    /// The field that says which wording of the consent an entry agreed to.
    pub const CONSENT_FIELD: &str = "consent_field";
    /// Text shown among the questions: a list of sections.
    pub const SECTIONS: &str = "sections";
    pub const TEXT: &str = "text";
    pub const BEFORE: &str = "before";
    pub const FOLDED: &str = "folded";
    /// A definition's, beside `consent` when that takes in sections: the words written beside the box.
    pub const CONSENT_WORDS: &str = "consent_words";
    /// Who's asking, and what people are told of their answers: plain text by the names in `ABOUT_SAYS`, and `LINKS`.
    pub const ABOUT: &str = "about";
    pub const LINKS: &str = "links";
    pub const ADDRESS: &str = "address";
    /// How long an answer is kept, from when it's received: a duration, or `UNTIL_DELETED`.
    pub const RETAIN: &str = "retain";
    pub const UNTIL_DELETED: &str = "until_deleted";
    /// A definition's: which personal detail a question asks for.
    pub const PERSONAL: &str = "personal";
    /// The rules that hold an entry back: a list of `{FILTER: conditions}`.
    pub const HOLD: &str = "hold";
    pub const FILTER: &str = "filter";
    // A definition's fields.
    pub const TYPE: &str = "type";
    pub const FORMAT: &str = "format";
    /// The services a field takes a profile on, in order.
    pub const PROFILES: &str = "profiles";
    pub const CHOICES: &str = "choices";
    pub const CONSTRAINTS: &str = "constraints";
    pub const UNSUPPORTED: &str = "unsupported";
    pub const SCHEMA_VERSION: &str = "schema-version";
    // An entry.
    pub const AT: &str = "at";
    pub const ASKED: &str = "asked";
    pub const VALUES: &str = "values";
}

// --- What a schema and a view say ------------------------------------------------------------------

/// Text that says something.
fn said(v: Option<&J>) -> Option<&str> {
    v.and_then(J::as_str).filter(|s| !s.is_empty())
}

/// What a form's `about` says in words of its own, and the most characters of each. A name goes into an app's
/// own sentences, so it's short.
const ABOUT_SAYS: &[(&str, usize)] = &[("who", 80), ("contact", 254), ("why", 500), ("law", 500), ("must_answer", 500), ("passed_on", 500), ("complain", 500)];
/// The most links of an `about`, and the most characters of one's words.
const MOST_LINKS: usize = 10;
const MOST_LINK_TITLE: usize = 80;

/// Plain text on one line: nothing that breaks it, hides, or turns round what's drawn beside it.
fn line(v: Option<&J>, most: usize) -> Option<String> {
    let turns = |c: char| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{200b}' | '\u{feff}');
    let text = v?.as_str()?.split(|c: char| c.is_whitespace() || c.is_control()).map(|w| w.replace(turns, "")).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    (!text.is_empty() && text.chars().count() <= most).then_some(text)
}

/// A page someone may be sent to: a web address, over a connection nobody between can read or change, that goes
/// where it seems to (`https://example.org@example.net` doesn't).
fn is_web_address(s: &str) -> bool {
    let Some(rest) = s.get(..8).filter(|scheme| scheme.eq_ignore_ascii_case("https://")).and(s.get(8..)) else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    host.contains('.') && !host.contains('@') && !s.contains('\\') && s.is_ascii() && is_uri(s)
}

/// One of an `about`'s links: its words, and where they go.
fn about_link(link: &J) -> Option<(String, &str)> {
    let address = said(link.get(key::ADDRESS)).filter(|a| is_web_address(a) && a.len() <= 2048)?;
    Some((line(link.get(key::TITLE), MOST_LINK_TITLE)?, address))
}

/// What a form's `about` says, as whoever fills it in is given it, and the parts written but not said: too long,
/// not text, or a link that isn't one.
fn about(form: Option<&J>) -> (Option<J>, Vec<&'static str>) {
    let (mut out, mut not) = (Map::new(), Vec::new());
    let Some(about) = form.and_then(|f| f.get(key::ABOUT)).filter(|a| !a.is_null()) else { return (None, not) };
    let nothing = |v: Option<&J>| v.is_none_or(|v| v.is_null() || v.as_str().is_some_and(|s| s.trim().is_empty()));
    for (k, most) in ABOUT_SAYS {
        match line(about.get(*k), *most) {
            Some(text) => put(&mut out, k, text),
            None if nothing(about.get(*k)) => {}
            None => not.push(*k),
        }
    }
    if let Some(links) = about.get(key::LINKS).filter(|l| !l.is_null()) {
        let all = links.as_array().map(Vec::as_slice).unwrap_or_default();
        let given: Vec<J> = all
            .iter()
            .filter_map(about_link)
            .take(MOST_LINKS)
            .map(|(title, address)| {
                let mut l = Map::new();
                put(&mut l, key::TITLE, title);
                put(&mut l, key::ADDRESS, address);
                J::Object(l)
            })
            .collect();
        if !links.is_array() || given.len() < all.len() {
            not.push(key::LINKS);
        }
        if !given.is_empty() {
            put(&mut out, key::LINKS, given);
        }
    }
    ((!out.is_empty()).then_some(J::Object(out)), not)
}

/// How long answers are kept, when the form says it in a way that means something: until they're deleted, or a
/// duration of some length.
fn retain(form: Option<&J>) -> Option<&str> {
    said(form?.get(key::RETAIN)).filter(|r| *r == key::UNTIL_DELETED || (is_duration(r) && r.bytes().any(|b| matches!(b, b'1'..=b'9'))))
}

/// The words of a question that ask for a personal detail and nothing else, in English: a form made in an app has
/// no `autocomplete` to say so.
const PERSONAL_WORDS: &[(&str, &[&str])] = &[
    ("name", &["name", "full name", "first name", "last name", "given name", "family name", "surname", "first and last name", "name and surname"]),
    ("email", &["email", "e-mail", "email address", "e-mail address"]),
    ("phone", &["phone", "phone number", "telephone", "telephone number", "mobile", "mobile number", "mobile phone", "cell phone", "whatsapp number"]),
    ("address", &["address", "home address", "postal address", "street address", "postcode", "postal code", "zip code"]),
    ("birthday", &["birthday", "date of birth", "birth date", "birthdate"]),
];

/// Which personal detail a question asks for: what its field or its `autocomplete` says it holds, else what its
/// words can only mean. None is not a promise that it asks for none.
fn personal(field: &J, autocomplete: Option<&str>, label: &str) -> Option<&'static str> {
    if unsupported(field).is_some() || choices(field).next().is_some() {
        return None;
    }
    let said_so = match autocomplete {
        _ if format(field) == Some("email") => Some("email"),
        _ if format(field) == Some("phone") => Some("phone"),
        _ if !services(field).is_empty() => Some("profile"),
        Some("name" | "given-name" | "additional-name" | "family-name" | "nickname") => Some("name"),
        Some("email") => Some("email"),
        Some(a) if a.starts_with("tel") => Some("phone"),
        Some(a) if a == "street-address" || a == "postal-code" || a.starts_with("address-") => Some("address"),
        Some(a) if a.starts_with("bday") => Some("birthday"),
        _ => None,
    };
    if said_so.is_some() || format(field).is_some() {
        return said_so;
    }
    let holds = match said(field.get("type")).unwrap_or("string") {
        "string" => true,
        "date" => false,
        _ => return None,
    };
    let words = label.to_lowercase().replace('\u{2019}', "'");
    let mut words = words.trim().trim_end_matches(['?', ':', '.', '*', ' ']);
    for opening in ["what is ", "what's ", "your "] {
        words = words.strip_prefix(opening).unwrap_or(words);
    }
    PERSONAL_WORDS.iter().filter(|(what, _)| holds || *what == "birthday").find(|(_, all)| all.contains(&words)).map(|(what, _)| *what)
}

fn names(v: Option<&J>) -> impl Iterator<Item = &str> {
    v.and_then(J::as_array).into_iter().flatten().filter_map(J::as_str)
}

fn put(m: &mut Map<String, J>, k: &str, v: impl Into<J>) {
    m.insert(k.to_string(), v.into());
}

fn is_form(view: &J) -> bool {
    said(view.get(key::LAYOUT)) == Some(key::FORM_LAYOUT)
}

/// A field's choices as it offers them (SPEC section 2, "Choices"): `categories`, or a list kept in `constraints.enum`.
fn choices(field: &J) -> impl Iterator<Item = (&str, Option<&J>)> {
    let list = field.get("categories").and_then(J::as_array).or_else(|| field.get("constraints").and_then(|c| c.get("enum")).and_then(J::as_array));
    list.into_iter().flatten().filter_map(|c| match c {
        J::String(s) => Some((s.as_str(), None)),
        J::Object(o) => o.get("value").and_then(J::as_str).map(|v| (v, Some(c))),
        _ => None,
    })
}

/// How a value has to be written, when its field says so and a form can check it.
fn format(field: &J) -> Option<&'static str> {
    if said(field.get("type")).unwrap_or("string") != "string" {
        return None;
    }
    match said(field.get("format")) {
        Some("email") => Some("email"),
        // `url` as a file from before D68 has it.
        Some("uri" | "url") => Some("uri"),
        Some("uuid") => Some("uuid"),
        // A field's `display`, whose SPEC says how a number is stored.
        _ if said(field.get("display")) == Some("phone") && choices(field).next().is_none() => Some("phone"),
        _ => None,
    }
}

/// The services a field (or a definition's) takes a profile on, in its order, each once: those known here.
/// None: it isn't a field of profiles.
fn services(field: &J) -> Vec<Service> {
    let mut out = Vec::new();
    if format(field) == Some("uri") && choices(field).next().is_none() {
        for s in names(field.get(key::PROFILES)).filter_map(Service::named) {
            if !out.contains(&s) {
                out.push(s);
            }
        }
    }
    out
}

/// Whether an answer to `field` can be a phone number, whose country a question may say.
fn takes_number(field: &J) -> bool {
    format(field) == Some("phone") || services(field).iter().any(|s| matches!(s, Service::WhatsApp | Service::Signal))
}

/// How many characters an answer may have when the form's creator hasn't said, sized to what the
/// question asks (table-file-format#964). None for one with choices, whose options are its limit, and
/// for numbers and yes or no, whose type is.
fn default_length(field: &J, autocomplete: Option<&str>) -> Option<u64> {
    if choices(field).next().is_some() {
        return None;
    }
    let display = said(field.get("display"));
    Some(match said(field.get("type")).unwrap_or("string") {
        "string" => match format(field) {
            // The email standards' limit on an address.
            Some("email") => 254,
            // What browsers take.
            Some("uri") => 2048,
            // E.164's 15 digits, with room for a +, spaces and an extension.
            Some("phone") => 32,
            _ if autocomplete.is_some_and(|a| a.starts_with("tel")) => 32,
            // Microsoft Forms' long answer.
            _ if display == Some("markdown") => 4000,
            // The UK Government Data Standards Catalogue's person full name.
            _ if matches!(autocomplete, Some("name" | "given-name" | "additional-name" | "family-name" | "honorific-prefix" | "honorific-suffix" | "nickname")) => 70,
            // Any other one-line answer: Zoho Creator's single line, the classic text column.
            _ => 255,
        },
        // The value encodings' own lengths, a fraction of a second with nine digits.
        "date" => 10,
        "yearmonth" => 7,
        "time" => 18,
        "datetime" => 35,
        "duration" => 64,
        _ => return None,
    })
}

/// Why an entry can't hold a value of this field yet: None when it can.
fn unsupported(field: &J) -> Option<&'static str> {
    if truthy(field.get("attachment")) {
        return Some("attachment");
    }
    if truthy(field.get("relation")) {
        return Some("relation");
    }
    let held = match said(field.get("type")).unwrap_or("string") {
        "string" => said(field.get("format")) != Some("binary"),
        "number" | "integer" | "boolean" | "date" | "datetime" | "time" | "year" | "yearmonth" | "duration" => true,
        // A list is a choice of some: one with no choices is a list of anything.
        "array" => choices(field).next().is_some(),
        _ => false,
    };
    (!held).then_some("type")
}

/// The schema as a form reads it.
struct Table<'a> {
    fields: &'a [J],
}

impl<'a> Table<'a> {
    fn of(schema: &'a J) -> Result<Table<'a>, String> {
        let fields = schema.get("fields").and_then(J::as_array).ok_or("the schema needs \"fields\"")?;
        Ok(Table { fields })
    }

    fn field(&self, name: &str) -> Option<&'a J> {
        self.fields.iter().find(|f| f.get("name").and_then(J::as_str) == Some(name))
    }
}

/// Whether a person can give a field a value: never the row's own id, nor one worked out or retired.
fn fillable(field: &J) -> bool {
    said(field.get("name")) != Some("id") && !truthy(field.get("computed")) && !truthy(field.get("deprecated"))
}

/// The field given the time an entry was made, when the form names one that can hold it.
fn time_field<'a>(table: &Table<'a>, form: Option<&J>) -> Option<&'a J> {
    let field = table.field(said(form?.get(key::TIME_FIELD))?)?;
    (fillable(field) && said(field.get("type")) == Some("datetime")).then_some(field)
}

/// The fields a form asks for, in order, each once: those it lists that the table has and a person can fill in.
fn asked<'a>(table: &Table<'a>, view: &J) -> Vec<&'a J> {
    let time = view.get(key::FORM).and_then(|f| f.get(key::TIME_FIELD)).and_then(J::as_str);
    let mut seen: Vec<&str> = Vec::new();
    let mut out = Vec::new();
    for name in names(view.get(key::FIELDS)) {
        let Some(field) = table.field(name).filter(|f| fillable(f) && Some(name) != time) else { continue };
        let Some(name) = said(field.get("name")) else { continue };
        if !seen.contains(&name) {
            seen.push(name);
            out.push(field);
        }
    }
    out
}

/// A datetime that names an instant: one with an offset, and not a leap second.
fn instant(text: &str) -> Option<f64> {
    let b = text.as_bytes();
    let offset = is_date_time(text) && (matches!(b.last(), Some(b'Z' | b'z')) || matches!(b.get(b.len().wrapping_sub(6)), Some(b'+' | b'-')));
    Some(instant_of(text)).filter(|t| offset && !t.is_nan())
}

/// One of a form's `hold` rules, ready to ask of a row: None when it's written in a way that can't be worked
/// out (an operator not known, a number compared with text, no conditions at all). What can't be worked
/// out holds an entry back, for a person to look at: it was written to hold something.
fn rule(table: &Table, rule: &J) -> Option<Vec<(String, Test)>> {
    conditions(rule.get(key::FILTER)?, |name| match table.field(name) {
        Some(f) => Some(Some(said(f.get("type")).unwrap_or("string"))),
        None if name == "id" => Some(Some("string")),
        None => Some(None),
    })
}

/// Conditions, written as a view's filter is, ready to ask. `of` says what a name is: None when a condition
/// may not name it, else its field's type (None where no field has it). None when any can't be worked out,
/// or there are none.
fn conditions<'t>(list: &J, of: impl Fn(&str) -> Option<Option<&'t str>>) -> Option<Vec<(String, Test)>> {
    list.as_array()
        .filter(|c| !c.is_empty())?
        .iter()
        .map(|c| {
            let name = c.get("field")?.as_str()?;
            let ty = of(name)?;
            // Half made: compared with nothing, it would hide the question, from everyone or once answered.
            let needs = !matches!(c.get("operator").and_then(J::as_str), Some("empty" | "not_empty"));
            if needs && match c.get("value") {
                None | Some(J::Null) => true,
                Some(J::String(s)) => s.is_empty(),
                Some(J::Array(a)) => a.is_empty(),
                Some(_) => false,
            } {
                return None;
            }
            let test = Test::of(c, |_| {
                let Some(ty) = ty else { return Order::Nothing };
                match kind_of(ty) {
                    // Fixed-width text, most significant first: its order is the value's.
                    _ if ty == "yearmonth" => Order::Of { kind: Kind::Text, datetime: false },
                    Kind::Array | Kind::Opaque => Order::No,
                    kind => Order::Of { kind, datetime: ty == "datetime" },
                }
            })?;
            Some((name.to_string(), test))
        })
        .collect()
}

/// Whether `values` (by field name) meet every test: a name with no value is nothing.
fn meets(tests: &[(String, Test)], values: &Map<String, J>) -> bool {
    tests.iter().all(|(name, test)| {
        let raw = values.get(name).map(written);
        test.passes::<false>(&values.get(name).zip(raw.as_deref()).map_or(Js::Undefined, |(v, raw)| js(v, raw)))
    })
}

/// A question's `when`, as it can be asked: it may name only the fields asked before it (`earlier`), and a
/// field every row needs has none, since its row couldn't be added without an answer.
fn when<'a>(field: &J, question: Option<&'a J>, earlier: &[&J]) -> Option<(&'a J, bool)> {
    let list = question?.get(key::WHEN).filter(|w| !w.is_null())?;
    let required = truthy(field.get("constraints").and_then(|c| c.get("required")));
    let readable = !required
        && conditions(list, |name| earlier.iter().find(|f| said(f.get("name")) == Some(name) && unsupported(f).is_none()).map(|f| Some(said(f.get("type")).unwrap_or("string")))).is_some();
    Some((list, readable))
}

/// Conditions as a definition gives them: key by key, so nothing else written beside one is given away.
fn given_conditions(list: &J) -> Vec<J> {
    list.as_array()
        .into_iter()
        .flatten()
        .map(|c| {
            let mut o = Map::new();
            for k in ["field", "operator", "value"] {
                if let Some(v) = c.get(k) {
                    put(&mut o, k, v.clone());
                }
            }
            J::Object(o)
        })
        .collect()
}

/// A section's conditions, which may name any question the form asks: its text is no one's answer.
fn section_when(list: &J, asks: &[&J]) -> Option<Vec<(String, Test)>> {
    conditions(list, |name| asks.iter().find(|f| said(f.get("name")) == Some(name) && unsupported(f).is_none()).map(|f| Some(said(f.get("type")).unwrap_or("string"))))
}

/// The field a form's `consent_field` names, when it can hold a wording's id: text of its own that
/// the form doesn't ask for and gives nothing else.
fn consent_field<'a>(table: &Table<'a>, view: &J) -> Option<&'a J> {
    let form = view.get(key::FORM);
    let name = said(form.and_then(|f| f.get(key::CONSENT_FIELD)))?;
    let f = table.field(name)?;
    let text = said(f.get("type")).unwrap_or("string") == "string" && format(f).is_none() && choices(f).next().is_none();
    let free = !truthy(f.get("computed")) && !names(view.get(key::FIELDS)).any(|n| n == name) && time_field(table, form).and_then(|t| said(t.get("name"))) != Some(name);
    (name != "id" && text && free).then_some(f)
}

/// A form's `hold` rules as it lists them; what isn't a list is one rule that can't be read.
fn hold(form: Option<&J>) -> &[J] {
    match form.and_then(|f| f.get(key::HOLD)) {
        None | Some(J::Null) => &[],
        Some(J::Array(rules)) => rules,
        Some(other) => std::slice::from_ref(other),
    }
}

// --- Why a form can't work as it's written ---------------------------------------------------------

fn problems(schema: &J, view: &J) -> Result<J, String> {
    let table = Table::of(schema)?;
    let mut out: Vec<J> = Vec::new();
    let mut in_sections: Vec<J> = Vec::new();
    if !is_form(view) {
        return Ok(J::Array(out));
    }
    let mut say = |code: &str, field: Option<&str>, at: Option<&str>| {
        let mut m = Map::new();
        put(&mut m, "code", code);
        if let Some(f) = field {
            put(&mut m, "field", f);
        }
        if let Some(k) = at {
            put(&mut m, "key", k);
        }
        let problem = J::Object(m);
        if !out.contains(&problem) {
            out.push(problem);
        }
    };
    let form = view.get(key::FORM);
    let of = |k: &str| form.and_then(|f| f.get(k));
    let asks = asked(&table, view);
    let listed = |name: &str| names(view.get(key::FIELDS)).any(|n| n == name);
    let asks_for = |name: &str| asks.iter().any(|f| said(f.get("name")) == Some(name));
    if asks.is_empty() {
        say("form.no-fields", None, Some(key::FIELDS));
    }
    for name in names(view.get(key::FIELDS)) {
        match table.field(name) {
            // The row's own id, which the schema needn't have.
            None if name == "id" => say("form.cannot-ask", Some(name), Some(key::FIELDS)),
            None => say("form.no-field", Some(name), Some(key::FIELDS)),
            Some(f) if !asks_for(name) || unsupported(f).is_some() => say("form.cannot-ask", Some(name), Some(key::FIELDS)),
            Some(_) => {}
        }
    }
    for name in of(key::QUESTIONS).and_then(J::as_object).into_iter().flat_map(Map::keys) {
        match table.field(name) {
            None => say("form.no-field", Some(name), Some(key::QUESTIONS)),
            Some(_) if !listed(name) => say("form.question-not-asked", Some(name), Some(key::QUESTIONS)),
            Some(_) => {}
        }
    }
    let time = time_field(&table, form).and_then(|f| said(f.get("name")));
    match of(key::TIME_FIELD) {
        None | Some(J::Null) => {}
        Some(named) => match named.as_str().map(|n| (n, table.field(n))) {
            Some((n, None)) => say("form.no-field", Some(n), Some(key::TIME_FIELD)),
            Some((n, Some(_))) if time.is_none() => say("form.time-field", Some(n), Some(key::TIME_FIELD)),
            Some(_) => {}
            None => say("form.time-field", None, Some(key::TIME_FIELD)),
        },
    }
    // A field each row needs, that an entry can't have.
    for f in table.fields {
        let Some(name) = said(f.get("name")) else { continue };
        if truthy(f.get("constraints").and_then(|c| c.get("required"))) && !truthy(f.get("computed")) && !asks_for(name) && time != Some(name) {
            say("form.schema-required-not-asked", Some(name), Some(key::FIELDS));
        }
    }
    if of(key::CLOSES).is_some_and(|c| !c.is_null() && c.as_str().and_then(instant).is_none()) {
        say("form.closes", None, None);
    }
    if of(key::SEND_LABEL).is_some_and(|l| !l.is_null() && !l.as_str().is_some_and(|t| t.trim().is_empty()) && send_label(Some(l)).is_none()) {
        say("form.send-label", None, None);
    }
    if of(key::RETAIN).is_some_and(|r| !r.is_null()) && retain(form).is_none() {
        say("form.retain", None, None);
    }
    for part in about(form).1 {
        let mut m = Map::new();
        put(&mut m, "code", "form.about");
        put(&mut m, "key", key::ABOUT);
        put(&mut m, "part", part);
        in_sections.push(J::Object(m));
    }
    for (at, field) in asks.iter().enumerate() {
        let Some(name) = said(field.get("name")) else { continue };
        if let Some((_, false)) = when(field, of(key::QUESTIONS).and_then(|q| q.get(name)), &asks[..at]) {
            let required = truthy(field.get("constraints").and_then(|c| c.get("required")));
            say(if required { "form.when-required" } else { "form.when" }, Some(name), Some(key::QUESTIONS));
        }
    }
    for field in &asks {
        let Some(name) = said(field.get("name")) else { continue };
        let country = of(key::QUESTIONS).and_then(|q| q.get(name)).and_then(|q| q.get(key::COUNTRY)).filter(|c| !c.is_null());
        if country.is_some_and(|c| !c.as_str().is_some_and(phones::is_country)) {
            say("form.country", Some(name), Some(key::QUESTIONS));
        }
    }
    let (sections, not_shown) = sections::read(of(key::SECTIONS));
    let consent = said(of(key::CONSENT));
    let agreed = sections::linked(consent, &sections);
    let mut of_section = |code: &str, id: &str| {
        let mut m = Map::new();
        put(&mut m, "code", code);
        put(&mut m, "key", key::SECTIONS);
        if !id.is_empty() {
            put(&mut m, "section", id);
        }
        in_sections.push(J::Object(m));
    };
    for id in not_shown {
        of_section("form.section", id);
    }
    for (section, agreed) in sections.iter().zip(&agreed) {
        if section.before.is_some_and(|name| !asks.iter().any(|f| said(f.get("name")) == Some(name))) {
            of_section("form.section-before", section.id);
        }
        if section.folded && section.title.is_none() {
            of_section("form.section-folded", section.id);
        }
        if section.when.is_some_and(|list| *agreed || section_when(list, &asks).is_none()) {
            of_section("form.section-when", section.id);
        }
    }
    let texts = [consent, said(of(key::DESCRIPTION)), said(of(key::CONFIRMATION))].into_iter().flatten().chain(sections.iter().filter_map(|s| s.text));
    for to in texts.flat_map(sections::links) {
        if !sections.iter().any(|s| s.id == to) {
            of_section("form.link", to);
        }
    }
    for problem in in_sections {
        if !out.contains(&problem) {
            out.push(problem);
        }
    }
    let mut say = |code: &str, field: Option<&str>, at: Option<&str>| {
        let mut m = Map::new();
        put(&mut m, "code", code);
        if let Some(f) = field {
            put(&mut m, "field", f);
        }
        if let Some(k) = at {
            put(&mut m, "key", k);
        }
        let problem = J::Object(m);
        if !out.contains(&problem) {
            out.push(problem);
        }
    };
    let named = said(of(key::CONSENT_FIELD));
    if named.is_some() && consent_field(&table, view).is_none() {
        say("form.consent-field", named, Some(key::CONSENT_FIELD));
    }
    if definition(schema, view).is_ok_and(|d| written(&d).len() > MOST_DEFINITION_BYTES) {
        say("form.too-long", None, None);
    }
    for r in hold(form) {
        for c in r.get(key::FILTER).and_then(J::as_array).into_iter().flatten() {
            if let Some(name) = said(c.get("field")).filter(|n| *n != "id" && table.field(n).is_none()) {
                say("form.no-field", Some(name), Some(key::HOLD));
            }
        }
        if rule(&table, r).is_none() {
            say("form.hold-rule", None, Some(key::HOLD));
        }
    }
    Ok(J::Array(out))
}

/// A column's name as a form shows it when neither the form nor the column says
/// what to call it: `launched_at` and `launchedAt` read "Launched at". Only a
/// name written the way a program writes one is changed; one a person typed
/// (with a space or a capital of its own) is left as it is.
fn words(name: &str) -> String {
    let lower = |c: char| c == '_' || c.is_numeric() || (c.is_alphabetic() && !c.is_uppercase());
    let spaced = if name.chars().all(lower) {
        name.split('_').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
    } else if camel(name) {
        name.char_indices().fold(String::new(), |mut out, (at, c)| {
            if at > 0 && c.is_ascii_uppercase() {
                out.push(' ');
            }
            out.push(c.to_ascii_lowercase());
            out
        })
    } else {
        return name.to_string();
    };
    let mut chars = spaced.chars();
    chars.next().map_or_else(|| name.to_string(), |first| first.to_uppercase().chain(chars).collect())
}

/// `launchedAt`: two lower-case letters or more, then words each with a capital.
fn camel(name: &str) -> bool {
    let b = name.as_bytes();
    let head = b.iter().take_while(|c| c.is_ascii_lowercase()).count();
    let mut at = head;
    while head >= 2 && at < b.len() && b[at].is_ascii_uppercase() {
        let tail = b[at + 1..].iter().take_while(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).count();
        if tail == 0 {
            return false;
        }
        at += tail + 1;
    }
    head >= 2 && at > head && at == b.len()
}

// --- A form as it's given to whoever fills it in ---------------------------------------------------

/// A form's definition: made key by key from what it's allowed to say, never copied from the view or
/// the schema, so a key either gains later (and `hold`, and an `x-` key now) isn't given away.
fn definition(schema: &J, view: &J) -> Result<J, String> {
    if !is_form(view) {
        return Err("the view isn't a form".into());
    }
    let table = Table::of(schema)?;
    let form = view.get(key::FORM);
    let of = |k: &str| form.and_then(|f| f.get(k));
    let mut out = Map::new();
    put(&mut out, key::ID, said(view.get(key::ID)).ok_or("the form needs its view's \"id\"")?);
    put(&mut out, key::TITLE, said(of(key::TITLE)).or(said(view.get(key::NAME))).unwrap_or_default());
    if let Some(d) = said(of(key::DESCRIPTION)) {
        put(&mut out, key::DESCRIPTION, d);
    }
    if let Some(a) = about(form).0 {
        put(&mut out, key::ABOUT, a);
    }
    let mut fields = Vec::new();
    let asks = asked(&table, view);
    for (at, field) in asks.iter().copied().enumerate() {
        let name = said(field.get("name")).unwrap_or_default();
        let mut f = Map::new();
        put(&mut f, key::ID, said(field.get("id")).ok_or_else(|| format!("field {name:?} has no id: a reader gives it one (SPEC section 2)"))?);
        put(&mut f, key::NAME, name);
        put(&mut f, key::TYPE, said(field.get("type")).unwrap_or("string"));
        if let Some(how) = self::format(field) {
            put(&mut f, key::FORMAT, how);
        }
        let services = services(field);
        if !services.is_empty() {
            put(&mut f, key::PROFILES, services.iter().map(|s| J::from(s.token())).collect::<Vec<_>>());
        }
        let question = |k: &str| of(key::QUESTIONS).and_then(|q| q.get(name)).and_then(|q| q.get(k));
        let label = said(question(key::LABEL)).or(said(field.get("title"))).map(str::to_string).unwrap_or_else(|| words(name));
        if let Some(h) = said(question(key::HELP)) {
            put(&mut f, key::HELP, h);
        }
        // One HTML has and a form may ask for; any other is as if it weren't there (SPEC section 4).
        let autocomplete = said(question(key::AUTOCOMPLETE)).and_then(|a| AUTOFILL.iter().find(|n| a.eq_ignore_ascii_case(n))).copied();
        if let Some(a) = autocomplete {
            put(&mut f, key::AUTOCOMPLETE, a);
        }
        if let Some(c) = said(question(key::COUNTRY)).filter(|c| takes_number(field) && phones::is_country(c)) {
            put(&mut f, key::COUNTRY, c);
        }
        if let Some(what) = personal(field, autocomplete, &label) {
            put(&mut f, key::PERSONAL, what);
        }
        put(&mut f, key::LABEL, label);
        let c = field.get("constraints");
        // A question with a `when` that can't be worked out is asked of everyone, and required from no one.
        let condition = when(field, of(key::QUESTIONS).and_then(|q| q.get(name)), &asks[..at]);
        let wanted = question(key::REQUIRED) == Some(&J::Bool(true));
        put(&mut f, key::REQUIRED, truthy(c.and_then(|c| c.get("required"))) || (wanted && condition.is_none()));
        if let Some((list, true)) = condition {
            put(&mut f, key::WHEN, given_conditions(list));
            put(&mut f, key::REQUIRED_WHEN_ASKED, wanted);
        }
        let offered: Vec<J> = choices(field)
            .map(|(value, more)| {
                let mut o = Map::new();
                put(&mut o, "value", value);
                put(&mut o, "label", said(more.and_then(|m| m.get("label"))).unwrap_or(value));
                // Its picture isn't said: a file of whoever asks, which someone with only the link can't read.
                for look in ["color", "icon"] {
                    if let Some(it) = said(more.and_then(|m| m.get(look))) {
                        put(&mut o, look, it);
                    }
                }
                J::Object(o)
            })
            .collect();
        put(&mut f, key::CHOICES, offered);
        let mut bounds = Map::new();
        for k in ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern"] {
            if let Some(v) = c.and_then(|c| c.get(k)) {
                let fits = match k {
                    "pattern" => v.is_string(),
                    "minLength" | "maxLength" => v.is_number(),
                    _ => v.is_number() || v.is_string(),
                };
                if fits {
                    put(&mut bounds, k, v.clone());
                }
            }
        }
        // A creator's limit, up to the ceiling, or the question's own.
        let most = match bounds.get("maxLength").and_then(J::as_f64) {
            Some(set) => Some(set.min(MOST_CHARACTERS)),
            None => default_length(field, autocomplete).map(|n| n as f64),
        };
        if let Some(n) = most {
            put(&mut bounds, "maxLength", if n.fract() == 0.0 { J::from(n as u64) } else { J::from(n) });
        }
        if said(field.get("type")) == Some("array") {
            let n = choices(field).count();
            if n > 0 {
                put(&mut bounds, "maxItems", n);
            }
        }
        put(&mut f, key::CONSTRAINTS, bounds);
        if let Some(why) = unsupported(field) {
            put(&mut f, key::UNSUPPORTED, why);
        }
        fields.push(J::Object(f));
    }
    put(&mut out, key::FIELDS, fields);
    if let Some(most) = of(key::MAX_PER_PERSON).and_then(J::as_f64).filter(|m| *m >= 1.0 && m.fract() == 0.0) {
        put(&mut out, key::MAX_PER_PERSON, most);
    }
    if let Some(c) = said(of(key::CLOSES)).filter(|c| instant(c).is_some()) {
        put(&mut out, key::CLOSES, c);
    }
    let (sections, _) = sections::read(of(key::SECTIONS));
    let consent = said(of(key::CONSENT));
    let agreed = sections::linked(consent, &sections);
    if let Some(words) = consent {
        // What's agreed to is the words and the sections they link to; an entry says it back.
        let wording = sections::wording(words, &sections, &agreed);
        if agreed.contains(&true) {
            put(&mut out, key::CONSENT_WORDS, words);
        }
        put(&mut out, key::CONSENT, wording);
    }
    if let Some(text) = said(of(key::CONFIRMATION)) {
        put(&mut out, key::CONFIRMATION, text);
    }
    let given: Vec<J> = sections
        .iter()
        .zip(&agreed)
        .map(|(section, agreed)| {
            let mut s = Map::new();
            put(&mut s, key::ID, section.id);
            if let Some(t) = section.title {
                put(&mut s, key::TITLE, t);
            }
            if let Some(t) = section.text {
                put(&mut s, key::TEXT, t);
            }
            if let Some(name) = section.before.filter(|name| asks.iter().any(|f| said(f.get("name")) == Some(name))) {
                put(&mut s, key::BEFORE, name);
            }
            if section.folded && section.title.is_some() {
                put(&mut s, key::FOLDED, true);
            }
            // What's agreed to is always there to be read.
            if let Some(list) = section.when.filter(|list| !agreed && section_when(list, &asks).is_some()) {
                put(&mut s, key::WHEN, given_conditions(list));
            }
            J::Object(s)
        })
        .collect();
    if !given.is_empty() {
        put(&mut out, key::SECTIONS, given);
    }
    if let Some(words) = send_label(of(key::SEND_LABEL)) {
        put(&mut out, key::SEND_LABEL, words);
    }
    if let Some(r) = retain(form) {
        put(&mut out, key::RETAIN, r);
    }
    if let Some(v) = schema.get(key::SCHEMA_VERSION).filter(|v| v.is_number()) {
        put(&mut out, key::SCHEMA_VERSION, v.clone());
    }
    Ok(J::Object(out))
}

// --- Checking answers ------------------------------------------------------------------------------

/// A definition's field as its answers are checked.
struct Ask {
    id: String,
    format: Option<String>,
    profiles: Vec<Service>,
    unsupported: Option<String>,
    field: Field,
    /// Asked only when the earlier answers meet all of these.
    when: Option<Vec<(String, Test)>>,
}

/// A definition read back: what both the person's check and the table's ask, so they ask the same.
struct Form {
    id: String,
    asks: Vec<Ask>,
    closes: Option<String>,
    consent: Option<String>,
    schema_version: Option<J>,
    /// Each section's id, and what it takes for it to be shown.
    sections: Vec<(String, Option<Vec<(String, Test)>>)>,
}

impl Form {
    fn read(form: &J) -> Result<Form, String> {
        let text = |v: &J, k: &str| said(v.get(k)).map(str::to_string);
        let mut asks: Vec<Ask> = Vec::new();
        let given = form.get(key::FIELDS).and_then(J::as_array).ok_or("the form needs its \"fields\"")?;
        for (at, f) in given.iter().enumerate() {
            let choices = f.get(key::CHOICES).and_then(J::as_array).into_iter().flatten().filter_map(|c| c.get("value").and_then(J::as_str)).map(str::to_string).collect();
            let mut field = field_of(f, choices).ok_or("a field's length constraint isn't a number")?;
            let when = f.get(key::WHEN).and_then(|list| {
                conditions(list, |name| given[..at].iter().find(|e| said(e.get(key::NAME)) == Some(name)).map(|e| Some(said(e.get(key::TYPE)).unwrap_or("string"))))
            });
            // Required when asked: only of a question whose conditions were read.
            field.required = truthy(f.get(key::REQUIRED)) || (when.is_some() && truthy(f.get(key::REQUIRED_WHEN_ASKED)));
            field.max_items = f.get(key::CONSTRAINTS).and_then(|c| c.get("maxItems")).and_then(J::as_f64);
            asks.push(Ask { id: text(f, key::ID).ok_or("a form's field needs its \"id\"")?, format: text(f, key::FORMAT), profiles: services(f), unsupported: text(f, key::UNSUPPORTED), field, when });
        }
        let sections = form
            .get(key::SECTIONS)
            .and_then(J::as_array)
            .into_iter()
            .flatten()
            .filter_map(|s| {
                let tests = s.get(key::WHEN).and_then(|list| conditions(list, |name| given.iter().find(|e| said(e.get(key::NAME)) == Some(name)).map(|e| Some(said(e.get(key::TYPE)).unwrap_or("string")))));
                Some((text(s, key::ID)?, tests))
            })
            .collect();
        Ok(Form { id: text(form, key::ID).ok_or("the form needs its \"id\"")?, asks, closes: text(form, key::CLOSES), consent: text(form, key::CONSENT), schema_version: form.get(key::SCHEMA_VERSION).filter(|v| v.is_number()).cloned(), sections })
    }

    /// The most bytes an entry to this form can take: the most each question's answer can, added up,
    /// with its name, and what the entry says of itself, as `entry` writes it; never past `MOST_BYTES`.
    /// A choice counts as its longest option.
    fn most_bytes(&self) -> usize {
        let quoted = |s: &str| written(&J::from(s)).len();
        let mut asked = Map::new();
        for ask in &self.asks {
            put(&mut asked, &ask.field.name, ask.id.as_str());
        }
        let mut e = Map::new();
        put(&mut e, key::ID, "x".repeat(ID_LENGTH));
        put(&mut e, key::FORM, self.id.as_str());
        put(&mut e, key::AT, "x".repeat(MOST_AT));
        if let Some(v) = &self.schema_version {
            put(&mut e, key::SCHEMA_VERSION, v.clone());
        }
        put(&mut e, key::ASKED, asked);
        put(&mut e, key::VALUES, Map::new());
        if let Some(c) = &self.consent {
            put(&mut e, key::CONSENT, c.as_str());
        }
        let mut most = written(&J::Object(e)).len();
        for ask in self.asks.iter().filter(|a| a.unsupported.is_none()) {
            let f = &ask.field;
            let longest = f.choices.iter().map(|c| quoted(c)).max();
            // `"name":value,`
            let answer = match (f.ty.as_str(), longest) {
                ("array", Some(l)) => f.max_items.map_or(f.choices.len(), |n| n as usize).saturating_mul(l + 1).saturating_add(2),
                (_, Some(l)) => l,
                ("number" | "integer" | "year", _) => NUMBER_BYTES,
                ("boolean", _) => "false".len(),
                // A character is at most six bytes of JSON (`\u001f`).
                _ => f.max_length.map_or(MOST_BYTES, |n| (n as usize).saturating_mul(6).saturating_add(2)),
            };
            most = most.saturating_add(quoted(&f.name) + 2).saturating_add(answer);
        }
        most.min(MOST_BYTES)
    }

    /// Which questions are asked, given `values` by field name: in the form's order, each on the answers to
    /// the questions asked before it, so one that isn't asked counts as unanswered.
    fn shown(&self, values: impl Fn(&Ask) -> Option<J>) -> Vec<bool> {
        self.answered(values).0
    }

    /// `shown`, and the answers to the questions shown, by name.
    fn answered(&self, values: impl Fn(&Ask) -> Option<J>) -> (Vec<bool>, Map<String, J>) {
        let mut answered = Map::new();
        let shown = self
            .asks
            .iter()
            .map(|ask| {
                let shown = ask.when.as_ref().is_none_or(|tests| meets(tests, &answered));
                if let Some(v) = shown.then(|| values(ask)).flatten() {
                    put(&mut answered, &ask.field.name, v);
                }
                shown
            })
            .collect();
        (shown, answered)
    }

    /// Whether the form is closed at `now`: after `closes`, not at it.
    fn closed(&self, now: f64) -> Option<&str> {
        self.closes.as_deref().filter(|c| instant(c).is_some_and(|c| now > c))
    }
}

/// The problems of an entry, up to the most there's any use in saying.
#[derive(Default)]
struct Said(Vec<J>);

impl Said {
    fn say(&mut self, code: &str, field: Option<&str>, details: Map<String, J>) {
        if self.0.len() >= MOST_PROBLEMS {
            return;
        }
        let mut m = Map::new();
        if let Some(f) = field {
            put(&mut m, "field", f);
        }
        put(&mut m, "code", code);
        put(&mut m, "details", details);
        self.0.push(J::Object(m));
    }
}

fn details(pairs: &[(&str, J)]) -> Map<String, J> {
    pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
}

/// A value as an answer: None when it's empty. Besides what a row calls empty (absent, null, ""), a
/// list with nothing in it is nothing chosen. `false` is an answer.
fn answer(v: Option<&J>) -> Option<&J> {
    v.filter(|v| match v {
        J::Null => false,
        J::String(s) => !s.is_empty(),
        J::Array(xs) => !xs.is_empty(),
        _ => true,
    })
}

/// A value as a row's cell is held, for the checks they share: `raw` is its JSON.
pub(crate) fn js<'a>(v: &'a J, raw: &'a str) -> Js<'a> {
    match v {
        J::Null => Js::Null,
        J::Bool(b) => Js::Bool(*b),
        J::Number(n) => Js::Num(n.as_f64().unwrap_or(f64::NAN)),
        J::String(s) => Js::Str(s.as_str().into()),
        J::Array(_) | J::Object(_) => Js::Json(raw.as_bytes()),
    }
}

fn written(v: &J) -> String {
    let mut raw = String::new();
    write_js(&mut raw, v);
    raw
}

/// A value's problems in its field, each said to `push`, and as its question has it written (`ask`). Whether
/// the value is of its field's type.
fn value_said(field: &Field, ask: Option<&Ask>, value: Option<&J>, push: &mut dyn FnMut(Code, Map<String, J>)) -> bool {
    let nothing = J::Null;
    let v = value.unwrap_or(&nothing);
    // Before anything that may say what was written back.
    if let Some(kind) = ask.and_then(|ask| secret_in(ask, v)) {
        push(Code::Format, not_a_profile(profiles::Wrong::Secret(kind)));
        return true;
    }
    let raw = written(v);
    let cell = || js(v, &raw);
    let mut fits = true;
    value_problems(field, &cell(), &mut |code, item| {
        fits = fits && code != Code::Type;
        let mut d = Map::new();
        value_details(code, field, item, &cell, &mut |k, json| {
            d.insert(k.to_string(), serde_json::from_str(json).unwrap_or(J::Null));
        });
        push(code, d);
    });
    if let (true, Some(ask), J::String(s)) = (fits && !v.as_str().is_some_and(str::is_empty), ask, v) {
        let how = ask.format.as_deref().unwrap_or_default();
        let wrong = match how {
            _ if !ask.profiles.is_empty() => match profiles::read(s, &ask.profiles, None, None) {
                Ok(address) if address == *s => None,
                Ok(_) => Some(not_a_profile(profiles::Wrong::Shape(None))),
                Err(wrong) => Some(not_a_profile(wrong)),
            },
            "phone" if !phones::is_phone(s) => Some(not_a_number(phones::read(s, None).err().unwrap_or(phones::Wrong::Number))),
            "email" if !is_email(s) => Some(details(&[("format", how.into())])),
            "uri" if !is_uri(s) => Some(details(&[("format", how.into())])),
            "uuid" if !is_uuid(s) => Some(details(&[("format", how.into())])),
            _ => None,
        };
        if let Some(d) = wrong {
            push(Code::Format, d);
        }
    }
    fits
}

/// The secret key in an answer to a question that asks for a profile.
fn secret_in(ask: &Ask, v: &J) -> Option<profiles::Secret> {
    (!ask.profiles.is_empty()).then(|| v.as_str().and_then(profiles::secret)).flatten()
}

/// Why an answer isn't a profile the question takes: never with what was written.
fn not_a_profile(wrong: profiles::Wrong) -> Map<String, J> {
    use profiles::{Secret, Wrong};
    let mut d = details(&[("format", "profile".into())]);
    let (reason, service) = match wrong {
        Wrong::Secret(kind) => {
            put(&mut d, "kind", match kind {
                Secret::Key => "key",
                Secret::Hex => "hex",
                Secret::Words => "words",
            });
            ("secret", None)
        }
        Wrong::Service(s) => ("service", Some(s)),
        Wrong::Pick => ("pick", None),
        Wrong::Shape(s) => ("written", s),
    };
    put(&mut d, "reason", reason);
    if let Some(s) = service {
        put(&mut d, "service", s.token());
    }
    d
}

fn not_a_number(wrong: phones::Wrong) -> Map<String, J> {
    details(&[("format", "phone".into()), ("reason", if wrong == phones::Wrong::Country { "country" } else { "number" }.into())])
}

/// What somebody typed as a profile or a phone number, read: `{"value": …}`, or `{"problem": …}`, the details
/// of the `value.format` it would be as an answer. A `country` not known is as if it weren't there.
fn typed(input: &J, read: impl Fn(&str, Option<&str>) -> Result<String, Map<String, J>>) -> Result<J, String> {
    let text = input.get("text").and_then(J::as_str).ok_or("the input needs \"text\"")?;
    let country = said(input.get(key::COUNTRY)).filter(|c| phones::is_country(c));
    Ok(J::Object(match read(text, country) {
        Ok(value) => details(&[("value", value.into())]),
        Err(problem) => details(&[("problem", problem.into())]),
    }))
}

fn read_profile(input: &J) -> Result<J, String> {
    let services: Vec<Service> = names(input.get("services")).filter_map(Service::named).collect();
    let picked = said(input.get("picked")).and_then(Service::named);
    typed(input, |text, country| profiles::read(text, &services, picked, country).map_err(not_a_profile))
}

/// The JSON of `text`, when it's no larger than `most` and can be read.
fn read(text: &str, most: usize) -> Result<J, Map<String, J>> {
    if text.len() > most {
        return Err(details(&[("reason", "size".into()), ("limit", most.into()), ("size", text.len().into())]));
    }
    serde_json::from_str(text).map_err(|_| malformed("json"))
}

/// Why an entry can't be read: `json`, `size`, `shape`, or the key of it that's wrong.
fn malformed(reason: &str) -> Map<String, J> {
    details(&[("reason", reason.into())])
}

/// Answers as they're given: an object by the fields' names.
fn answers(input: &J) -> Result<Map<String, J>, Map<String, J>> {
    let text = input.get(key::VALUES).and_then(J::as_str).ok_or_else(|| malformed(key::VALUES))?;
    match read(text, MOST_VALUES_BYTES)? {
        J::Object(values) => Ok(values),
        _ => Err(malformed(key::VALUES)),
    }
}

fn check(form: &Form, input: &J) -> Result<J, String> {
    let mut out = Said::default();
    let now = match input.get("now").and_then(J::as_str) {
        Some(now) => Some(instant(now).ok_or("\"now\" has to be a datetime with an offset")?),
        None => None,
    };
    match answers(input) {
        Err(why) => out.say("entry.malformed", None, why),
        Ok(values) => {
            let shown = form.shown(|ask| answer(values.get(&ask.field.name)).cloned());
            for (ask, _) in form.asks.iter().zip(shown).filter(|(_, shown)| *shown) {
                let name = ask.field.name.as_str();
                let value = answer(values.get(name));
                match &ask.unsupported {
                    Some(why) if value.is_some() || ask.field.required => out.say("entry.unsupported", Some(name), details(&[("reason", why.as_str().into())])),
                    Some(_) => {}
                    None => {
                        value_said(&ask.field, Some(ask), value, &mut |code, d| out.say(code.name(), Some(name), d));
                    }
                }
            }
        }
    }
    if let Some(closes) = now.and_then(|now| form.closed(now)) {
        out.say("entry.closed", None, details(&[(key::CLOSES, closes.into())]));
    }
    if form.consent.is_some() && input.get(key::CONSENT) != Some(&J::Bool(true)) {
        out.say("entry.consent", None, Map::new());
    }
    Ok(J::Array(out.0))
}

/// The names of the questions asked of answers as they are now, in the form's order: what a page draws.
fn shown_names(form: &Form, input: &J) -> J {
    let values = answers(input).unwrap_or_default();
    let shown = form.shown(|ask| answer(values.get(&ask.field.name)).cloned());
    J::Array(form.asks.iter().zip(shown).filter(|(_, shown)| *shown).map(|(ask, _)| J::from(ask.field.name.as_str())).collect())
}

/// The ids of the sections shown, given the answers as they are now, in the form's order.
fn shown_sections(form: &Form, input: &J) -> J {
    let values = answers(input).unwrap_or_default();
    let (_, answered) = form.answered(|ask| answer(values.get(&ask.field.name)).cloned());
    J::Array(form.sections.iter().filter(|(_, tests)| tests.as_ref().is_none_or(|tests| meets(tests, &answered))).map(|(id, _)| J::from(id.as_str())).collect())
}

// --- Making an entry, and reading one --------------------------------------------------------------

/// A well-formed id: an entry's becomes its row's, and so a file's name.
fn is_id(id: &str) -> bool {
    id.len() == ID_LENGTH && id.bytes().all(|b| ID_ALPHABET.as_bytes().contains(&b))
}

/// The longest an entry's `at` is written.
const MOST_AT: usize = 40;

/// The time an entry was made: an instant in UTC, written no longer than one needs to be.
fn made_at(text: &str) -> Option<f64> {
    (text.len() <= MOST_AT && text.ends_with('Z')).then(|| instant(text)).flatten()
}

fn entry(form: &Form, input: &J) -> Result<J, String> {
    let id = said(input.get(key::ID)).filter(|id| is_id(id)).ok_or("an entry's \"id\" is 26 characters of z-base-32, as a row's is minted")?;
    let at = said(input.get(key::AT)).filter(|at| made_at(at).is_some()).ok_or("an entry's \"at\" is a datetime in UTC, ending in Z")?;
    let given = answers(input).map_err(|_| format!("the values can't be read, or are more than {MOST_VALUES_BYTES} bytes"))?;
    let mut out = Map::new();
    put(&mut out, key::ID, id);
    put(&mut out, key::FORM, form.id.as_str());
    put(&mut out, key::AT, at);
    if let Some(v) = &form.schema_version {
        put(&mut out, key::SCHEMA_VERSION, v.clone());
    }
    let (mut asked, mut values) = (Map::new(), Map::new());
    let shown = form.shown(|ask| answer(given.get(&ask.field.name)).cloned());
    for (ask, shown) in form.asks.iter().zip(shown) {
        put(&mut asked, &ask.field.name, ask.id.as_str());
        if let Some(v) = answer(given.get(&ask.field.name)).filter(|_| shown && ask.unsupported.is_none()) {
            if secret_in(ask, v).is_some() {
                return Err(format!("the answer to {:?} holds a secret key, or what may be one: it isn't sent", ask.field.name));
            }
            put(&mut values, &ask.field.name, v.clone());
        }
    }
    put(&mut out, key::ASKED, asked);
    put(&mut out, key::VALUES, values);
    if let Some(text) = form.consent.as_deref().filter(|_| input.get(key::CONSENT) == Some(&J::Bool(true))) {
        put(&mut out, key::CONSENT, text);
    }
    let out = J::Object(out);
    let (size, most) = (written(&out).len(), form.most_bytes());
    if size > most {
        return Err(format!("the entry is {size} bytes, and one to this form can be {most}"));
    }
    Ok(out)
}

/// An entry as received: its shape is an entry's, its id and time are well formed, and nothing else of it is known.
struct Entry {
    id: String,
    form: String,
    at: String,
    made: f64,
    /// Each field it says it was asked for: the name it had, its id, and the value it's given, if any.
    asked: Vec<(String, String, Option<J>)>,
    consent: Option<String>,
}

impl Entry {
    /// An entry of at most `most` bytes.
    fn read(text: &str, most: usize) -> Result<Entry, Map<String, J>> {
        let J::Object(mut e) = read(text, most)? else { return Err(malformed("shape")) };
        let text = |e: &Map<String, J>, k: &str| said(e.get(k)).map(str::to_string).ok_or_else(|| malformed(k));
        let id = text(&e, key::ID)?;
        if !is_id(&id) {
            return Err(malformed(key::ID));
        }
        let form = text(&e, key::FORM)?;
        let at = text(&e, key::AT)?;
        let made = made_at(&at).ok_or_else(|| malformed(key::AT))?;
        let Some(J::Object(names)) = e.remove(key::ASKED) else { return Err(malformed(key::ASKED)) };
        let Some(J::Object(mut values)) = e.remove(key::VALUES) else { return Err(malformed(key::VALUES)) };
        if names.len() > MOST_ASKED {
            return Err(malformed(key::ASKED));
        }
        let mut seen = std::collections::HashSet::new();
        let mut asked = Vec::with_capacity(names.len());
        for (name, id) in names {
            let J::String(id) = id else { return Err(malformed(key::ASKED)) };
            // Two names for one field: which value is meant can't be known.
            if !seen.insert(id.clone()) {
                return Err(malformed(key::ASKED));
            }
            let value = answer(values.get(&name)).is_some().then(|| values.remove(&name)).flatten();
            asked.push((name, id, value));
        }
        let consent = match e.get(key::CONSENT) {
            None | Some(J::Null) => None,
            Some(J::String(s)) => Some(s.clone()).filter(|s| !s.is_empty()),
            Some(_) => return Err(malformed(key::CONSENT)),
        };
        Ok(Entry { id, form, at, made, asked, consent })
    }
}

fn refused(code: &str, why: Map<String, J>) -> J {
    let mut said = Said::default();
    said.say(code, None, why);
    J::Object(details(&[("answer", "refused".into()), ("problems", J::Array(said.0))]))
}

/// What an entry comes to: see the top of this file.
fn accept(schema: &J, view: &J, input: &J) -> Result<J, String> {
    let received_at = said(input.get("receivedAt")).ok_or("the input needs \"receivedAt\", as text")?;
    let received = instant(received_at).ok_or("\"receivedAt\" has to be a datetime with an offset")?;
    let table = Table::of(schema)?;
    // As large as an entry to the form as it is now can be.
    let most = if is_form(view) { definition(schema, view).ok().and_then(|d| Form::read(&d).ok()).map_or(MOST_BYTES, |f| f.most_bytes()) } else { MOST_BYTES };
    let entry = match Entry::read(input.get("entry").and_then(J::as_str).ok_or("the input needs \"entry\", as its JSON text")?, most) {
        Ok(entry) => entry,
        Err(why) => return Ok(refused("entry.malformed", why)),
    };
    if !is_form(view) || said(view.get(key::ID)) != Some(entry.form.as_str()) {
        return Ok(refused("entry.other-form", Map::new()));
    }
    // The form as a person would be given it now, so what's asked of an entry is what it was asked before it was sent.
    let form = Form::read(&definition(schema, view)?)?;
    let settings = view.get(key::FORM);

    // The row, a value by its field's place in the schema, and what's wrong, in the form's order.
    let mut cells: Vec<Option<J>> = vec![None; table.fields.len()];
    let place = |name: &str| table.fields.iter().position(|f| f.get("name").and_then(J::as_str) == Some(name));
    let mut out = Said::default();
    let mut earlier: Vec<J> = Vec::new();
    let mut keep = |name: &str, id: &str, value: &J| earlier.push(J::Object(details(&[("name", name.into()), ("id", id.into()), ("value", value.clone())])));
    // What's asked of the rows about unique fields: which field, and its value; answered in this order.
    let mut unique: Vec<J> = Vec::new();
    let taken = input.get("taken").filter(|t| !t.is_null());
    let other = |list: &str, at: usize| taken.and_then(|t| t.get(list)).and_then(|l| l.get(at)).and_then(J::as_str);
    // Each answer written as an email address: its field's name, and the address.
    let mut addresses: Vec<(String, String)> = Vec::new();

    let mut set = |field: &Field, value: &J, out: &mut Said| {
        let Some(at) = place(&field.name) else { return };
        cells[at] = Some(value.clone());
        // The schema's to say: a definition doesn't.
        if truthy(table.fields[at].get("constraints").and_then(|c| c.get("unique"))) {
            if let Some(row) = other("unique", unique.len()) {
                out.say(Code::Unique.name(), Some(&field.name), details(&[("field", field.name.as_str().into()), ("value", stringify(&js(value, &written(value))).into()), ("other", row.into())]));
            }
            unique.push(J::Object(details(&[("field", field.name.as_str().into()), ("value", value.clone())])));
        }
    };

    // Worked out again from what was sent: which questions are asked is never the sender's word.
    let shown = form.shown(|ask| entry.asked.iter().find(|(_, id, _)| *id == ask.id).and_then(|(_, _, v)| v.clone()));
    for (ask, shown) in form.asks.iter().zip(shown) {
        let name = ask.field.name.as_str();
        let given = entry.asked.iter().find(|(_, id, _)| *id == ask.id);
        let value = given.and_then(|(_, _, v)| v.as_ref());
        if !shown {
            continue;
        }
        if let Some(why) = &ask.unsupported {
            // Not taken as a value: a file's name or a row's id would point at something of the table's.
            if value.is_some() || ask.field.required {
                out.say("entry.unsupported", Some(name), details(&[("reason", why.as_str().into())]));
            }
            if let (Some((was, id, _)), Some(v)) = (given, value) {
                keep(was, id, v);
            }
            continue;
        }
        let fits = value_said(&ask.field, Some(ask), value, &mut |code, mut d| {
            if code == Code::Type {
                // Asked for, and no longer takes its value: kept with the entry, as from an earlier version.
                put(&mut d, "id", ask.id.as_str());
                out.say("entry.earlier-field", Some(name), d);
            } else {
                out.say(code.name(), Some(name), d);
            }
        });
        match (given, value) {
            // Nothing keeps a secret key: not the row, nor the entry held.
            (_, Some(v)) if secret_in(ask, v).is_some() => {}
            (Some((was, id, _)), Some(v)) if !fits => keep(was, id, v),
            (_, Some(v)) => {
                set(&ask.field, v, &mut out);
                if let (Some("email"), Some(address)) = (ask.format.as_deref(), v.as_str()) {
                    addresses.push((ask.field.name.clone(), address.to_string()));
                }
            }
            _ => {}
        }
    }

    // When it came, by the receiver's clock: nothing about when (or by whom) an entry was made is ever the
    // sender's word, so a sender can't backdate a row, or date it to look like someone else's.
    let time = time_field(&table, settings);
    if let Some(field) = time.and_then(|f| field_of(f, Vec::new())) {
        let at = J::from(received_at);
        value_said(&field, None, Some(&at), &mut |code, d| out.say(code.name(), Some(&field.name), d));
        set(&field, &at, &mut out);
    }

    // What every row needs that this form doesn't ask for.
    for f in table.fields {
        let Some(name) = said(f.get("name")) else { continue };
        let here = form.asks.iter().any(|a| a.field.name == name) || time.is_some_and(|t| said(t.get("name")) == Some(name));
        if !here && truthy(f.get("constraints").and_then(|c| c.get("required"))) && !truthy(f.get("computed")) {
            out.say(Code::Required.name(), Some(name), Map::new());
        }
    }

    // Which words were agreed to: the row says, when the table has a field for it. They're kept with
    // the table at once only when they're the form's own; other words are a stranger's until someone adds them.
    let mut kept: Option<J> = None;
    if let (Some(field), Some(_), Some(words)) = (consent_field(&table, view), &form.consent, &entry.consent) {
        let id = sections::wording_id(words);
        if form.consent.as_ref() == Some(words) {
            kept = Some(J::Object(details(&[("id", id.as_str().into()), ("text", words.as_str().into()), ("since", received_at.into())])));
        }
        if let Some(at) = field.get("name").and_then(J::as_str).and_then(place) {
            cells[at] = Some(id.into());
        }
    }

    let mut row = Map::new();
    put(&mut row, "id", entry.id.as_str());
    for (f, cell) in table.fields.iter().zip(cells) {
        if let (Some(name), Some(v)) = (said(f.get("name")), cell) {
            put(&mut row, name, v);
        }
    }

    // The table's keys: its values for each, null where it has none, answered in this order.
    let mut keys: Vec<J> = Vec::new();
    for (code, fields) in keys_of(schema) {
        let values: Vec<J> = fields.iter().map(|f| row.get(f).cloned().unwrap_or(J::Null)).collect();
        if code == Code::KeyUnique && values.iter().any(J::is_null) {
            continue;
        }
        if let Some(row) = other("keys", keys.len()) {
            out.say(code.name(), None, details(&[("fields", fields.join(",").into()), ("other", row.into())]));
        }
        keys.push(J::Object(details(&[("fields", fields.into()), ("values", values.into())])));
    }

    // An address seen before is asked of the rows and the held entries, by its field, in lower case; one
    // in a field that's unique is asked already.
    let unique_field = |name: &str| truthy(table.field(name).and_then(|f| f.get("constraints")).and_then(|c| c.get("unique")));
    let emails: Vec<J> = addresses
        .iter()
        .filter(|(field, _)| !unique_field(field))
        .map(|(field, address)| J::Object(details(&[("field", field.as_str().into()), ("value", address.to_lowercase().into())])))
        .collect();

    let Some(taken) = taken else {
        let ask = details(&[("id", entry.id.into()), ("unique", unique.into()), ("keys", keys.into()), ("emails", emails.into())]);
        return Ok(J::Object(details(&[("answer", "ask".into()), ("ask", ask.into())])));
    };
    if taken.get("id") == Some(&J::Bool(true)) {
        return Ok(J::Object(details(&[("answer", "already-there".into())])));
    }

    if let Some(closes) = form.closed(received) {
        out.say("entry.closed", None, details(&[(key::CLOSES, closes.into())]));
    }
    // What was agreed to is what the form asks to be agreed to: other words are another agreement, for a person to judge.
    if form.consent.is_some() && form.consent != entry.consent {
        out.say("entry.consent", None, entry.consent.as_deref().map(|agreed| details(&[("agreed", agreed.into())])).unwrap_or_default());
    }
    for (i, r) in hold(settings).iter().enumerate() {
        let tests = rule(&table, r);
        let meets = tests.as_ref().is_none_or(|tests| {
            tests.iter().all(|(name, test)| {
                let raw = row.get(name).map(written);
                test.passes::<false>(&row.get(name).zip(raw.as_deref()).map_or(Js::Undefined, |(v, raw)| js(v, raw)))
            })
        });
        if meets {
            let mut d = details(&[("rule", i.into())]);
            if tests.is_none() {
                put(&mut d, "unreadable", true);
            }
            out.say("entry.held-by-rule", None, d);
        }
    }
    // An address a row or a held entry has already, in the same field.
    for (at, (field, _)) in addresses.iter().filter(|(field, _)| !unique_field(field)).enumerate() {
        if let Some(row) = other("emails", at) {
            out.say("email.repeated", Some(field), details(&[("other", row.into())]));
        }
    }
    // More came through the form's links in a minute than the receiver takes at once.
    if let Some(most) = input.get("many").and_then(J::as_u64) {
        out.say("entry.many", None, details(&[("most", most.into())]));
    }
    // Values for fields this form doesn't ask for: gone from the table, or from the form, or never its to ask for.
    for (name, id, value) in &entry.asked {
        if let Some(v) = value.as_ref().filter(|_| !form.asks.iter().any(|a| a.id == *id)) {
            out.say("entry.earlier-field", Some(name), details(&[("id", id.as_str().into())]));
            // Nor one written for a question that's gone.
            if v.as_str().and_then(profiles::secret) != Some(profiles::Secret::Key) {
                keep(name, id, v);
            }
        }
    }

    let mut answer = Map::new();
    if out.0.is_empty() {
        put(&mut answer, "answer", "row");
        put(&mut answer, "row", row);
    } else {
        put(&mut answer, "answer", "held");
        put(&mut answer, "problems", out.0);
        put(&mut answer, "row", row);
        put(&mut answer, "earlier", earlier);
    }
    if let Some(wording) = kept {
        put(&mut answer, "wording", wording);
    }
    Ok(J::Object(answer))
}

/// The form operation `op`, or None when it isn't one.
pub fn call(op: &str, input: &J) -> Option<Result<String, String>> {
    let named = |k: &str| input.get(k).filter(|v| v.is_object()).ok_or_else(|| format!("the input needs {k:?}"));
    let given = || Form::read(named("form")?);
    let answer = match op {
        "forms.problems" => named("schema").and_then(|s| problems(s, named("view")?)),
        "forms.definition" => named("schema").and_then(|s| definition(s, named("view")?)),
        "forms.check" => given().and_then(|f| check(&f, input)),
        "forms.entry" => given().and_then(|f| entry(&f, input)),
        "forms.shown" => given().map(|f| shown_names(&f, input)),
        "forms.shownSections" => given().map(|f| shown_sections(&f, input)),
        "forms.wordingId" => said(input.get("text")).map(|t| J::from(sections::wording_id(t))).ok_or_else(|| "the input needs \"text\"".to_string()),
        "profiles.read" => read_profile(input),
        "phones.read" => typed(input, |text, country| phones::read(text, country).map_err(not_a_number)),
        "phones.countries" => Ok(J::from(phones::ids())),
        "forms.accept" => named("schema").and_then(|s| accept(s, named("view")?, input)),
        _ => return None,
    };
    Some(answer.map(|v| written(&v)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ID: &str = "yhdiq49pj16qtqm6tf344rtkxd";
    const NOW: &str = "2026-12-13T19:05:00Z";

    fn schema() -> J {
        json!({
            "fields": [
                {"id": "aaaaaaaaaaaaa", "name": "status", "type": "string", "categories": ["new", "joined"]},
                {"id": "bbbbbbbbbbbbb", "name": "email", "type": "string", "title": "Email", "format": "email", "description": "for members", "x-tier": 1, "constraints": {"required": true, "unique": true}},
                {"id": "ccccccccccccc", "name": "size", "type": "integer", "constraints": {"minimum": 1}},
                {"id": "ddddddddddddd", "name": "platforms", "type": "array", "categories": [{"value": "mac", "label": "Mac", "color": "blue", "icon": "home", "image": "secret/mac.png", "x-note": "secret"}, "web"]},
                {"id": "eeeeeeeeeeeee", "name": "made", "type": "datetime"},
                {"id": "fffffffffffff", "name": "notes", "type": "string"},
                {"id": "ggggggggggggg", "name": "cv", "type": "string", "attachment": true},
                {"id": "hhhhhhhhhhhhh", "name": "twice", "type": "number", "computed": {"expr": "(* size 2)", "dialect": "table-expr-v1"}},
                {"id": "jjjjjjjjjjjjj", "name": "news", "type": "boolean"}
            ],
            "schema-version": 3,
            "x-secret": "secret"
        })
    }

    fn view() -> J {
        json!({
            "id": "v2", "name": "Sign up", "layout": "form", "fields": ["email", "size", "platforms", "news"], "x-secret": "secret",
            "filter": [{"field": "notes", "operator": "eq", "value": "secret"}],
            "form": {"questions": {"platforms": {"required": true, "x-note": "secret"}, "size": {"label": "How many?"}}, "consent": "Yes to letters.", "closes": "2027-01-31T23:59:59Z", "time_field": "made", "max_per_person": 2,
                "hold": [{"filter": [{"field": "email", "operator": "ends_with", "value": ".test"}, {"field": "size", "operator": "gt", "value": 100}]}]}
        })
    }

    fn sent(change: impl FnOnce(&mut J)) -> J {
        let mut e = json!({
            "id": ID, "form": "v2", "at": "2026-12-13T19:04:11Z", "asked": {"email": "bbbbbbbbbbbbb", "size": "ccccccccccccc", "platforms": "ddddddddddddd", "news": "jjjjjjjjjjjjj"},
            "values": {"platforms": ["web"], "size": 4, "email": "ada@example.org"}, "consent": "Yes to letters."
        });
        change(&mut e);
        e
    }

    fn answer_to(schema: &J, view: &J, text: &str, taken: J, received: &str) -> J {
        let input = json!({"schema": schema, "view": view, "entry": text, "receivedAt": received, "taken": taken});
        serde_json::from_str(&call("forms.accept", &input).unwrap().unwrap()).unwrap()
    }

    fn accepted(entry: &J) -> J {
        answer_to(&schema(), &view(), &entry.to_string(), json!({}), NOW)
    }

    fn codes(answer: &J) -> Vec<String> {
        answer["problems"].as_array().map(|p| p.iter().map(|p| format!("{}{}", p["code"].as_str().unwrap(), p.get("field").map(|f| format!(" {}", f.as_str().unwrap())).unwrap_or_default())).collect()).unwrap_or_default()
    }

    /// The form with `size` asked only of those on a Mac, and required when it is; `news` only past a size.
    fn branching() -> J {
        let mut v = view();
        v["form"]["questions"] = json!({
            "platforms": {"required": true},
            "size": {"required": true, "when": [{"field": "platforms", "operator": "contains", "value": "mac", "x-note": "secret"}]},
            "news": {"when": [{"field": "size", "operator": "gt", "value": 3}]}
        });
        v["fields"] = json!(["email", "platforms", "size", "news"]);
        v
    }

    fn op(name: &str, input: J) -> J {
        serde_json::from_str(&call(name, &input).unwrap().unwrap()).unwrap()
    }

    #[test]
    fn a_condition_with_no_value_yet_asks_everyone_and_says_so() {
        for half in [json!({"field": "kind", "operator": "eq"}), json!({"field": "kind", "operator": "eq", "value": ""}), json!({"field": "kind", "operator": "in", "value": []}), json!({"field": "kind", "operator": "contains", "value": null})] {
            let list = json!([half]);
            assert!(conditions(&list, |_| Some(Some("string"))).is_none(), "{half}");
        }
        for whole in [json!({"field": "kind", "operator": "empty"}), json!({"field": "kind", "operator": "eq", "value": false}), json!({"field": "kind", "operator": "eq", "value": 0})] {
            let list = json!([whole]);
            assert!(conditions(&list, |_| Some(Some("string"))).is_some(), "{whole}");
        }
    }

    #[test]
    fn a_column_with_nothing_else_to_call_it_is_shown_as_words() {
        for (name, shown) in [("title", "Title"), ("launched_at", "Launched at"), ("launchedAt", "Launched at"), ("éte_2", "Éte 2"), ("Full name", "Full name"), ("iPhone", "iPhone"), ("userID", "userID"), ("e-mail", "e-mail"), ("URL", "URL"), ("_", "_")] {
            assert_eq!(words(name), shown, "{name}");
        }
    }

    #[test]
    fn a_question_is_asked_only_when_the_earlier_answers_call_for_it() {
        let d = definition(&schema(), &branching()).unwrap();
        let size = &d["fields"][2];
        assert_eq!(size["when"], json!([{"field": "platforms", "operator": "contains", "value": "mac"}]), "and nothing written beside it");
        assert_eq!((&size["required"], &size["required_when_asked"]), (&json!(false), &json!(true)), "so a reader that doesn't know `when` requires it from no one");
        let shown = |values: J| op("forms.shown", json!({"form": d, "values": values.to_string()}));
        assert_eq!(shown(json!({})), json!(["email", "platforms"]));
        assert_eq!(shown(json!({"platforms": ["mac"]})), json!(["email", "platforms", "size"]));
        assert_eq!(shown(json!({"platforms": ["mac"], "size": 4})), json!(["email", "platforms", "size", "news"]));
        // One that isn't asked counts as unanswered, whatever was typed into it.
        assert_eq!(shown(json!({"platforms": ["web"], "size": 4})), json!(["email", "platforms"]));
    }

    #[test]
    fn a_question_not_asked_is_neither_required_nor_kept() {
        let d = definition(&schema(), &branching()).unwrap();
        let check = |values: J| codes(&json!({"problems": op("forms.check", json!({"form": d, "values": values.to_string(), "consent": true}))}));
        assert_eq!(check(json!({"email": "ada@example.org", "platforms": ["web"]})), Vec::<String>::new(), "size isn't asked, so it can't stop the send");
        assert_eq!(check(json!({"email": "ada@example.org", "platforms": ["mac"]})), ["value.required size"]);
        // What was typed before the answer changed is left out, and not checked.
        let values = json!({"email": "ada@example.org", "platforms": ["web"], "size": 0, "news": true});
        assert_eq!(check(values.clone()), Vec::<String>::new());
        let e = op("forms.entry", json!({"form": d, "values": values.to_string(), "id": ID, "at": NOW, "consent": true}));
        assert_eq!(e["values"], json!({"email": "ada@example.org", "platforms": ["web"]}));
    }

    #[test]
    fn whoever_adds_an_entry_works_out_again_which_questions_were_asked() {
        let taken = |e: &J| answer_to(&schema(), &branching(), &e.to_string(), json!({}), NOW);
        // A sender that put an answer to a question not asked: it isn't kept, in the row or beside it.
        let a = taken(&sent(|e| e["values"] = json!({"email": "ada@example.org", "platforms": ["web"], "size": 500, "news": true})));
        assert_eq!(a["answer"], "row", "{a}");
        assert_eq!((a["row"].get("size"), a["row"].get("news")), (None, None));
        // One that left out a required answer the conditions call for is held.
        let a = taken(&sent(|e| e["values"] = json!({"email": "ada@example.org", "platforms": ["mac"]})));
        assert_eq!((a["answer"].as_str(), codes(&a)), (Some("held"), vec!["value.required size".to_string()]));
    }

    #[test]
    fn a_condition_that_cant_be_worked_out_asks_everyone_and_requires_no_one() {
        for when in [
            json!([{"field": "platforms", "operator": "like", "value": "mac"}]),
            json!([{"field": "news", "operator": "eq", "value": true}]),
            json!([{"field": "status", "operator": "eq", "value": "new"}]),
            json!([]),
            json!("platforms"),
        ] {
            let mut v = branching();
            v["form"]["questions"]["size"]["when"] = when.clone();
            let d = definition(&schema(), &v).unwrap();
            assert_eq!(d["fields"][2].get("when"), None, "{when}");
            assert_eq!(d["fields"][2]["required"], false, "{when}");
            let found = problems(&schema(), &v).unwrap();
            assert!(found.as_array().unwrap().iter().any(|p| p["code"] == "form.when" && p["field"] == "size"), "{when}: {found}");
        }
        // A field every row needs is always asked.
        let mut v = branching();
        v["form"]["questions"]["email"] = json!({"when": [{"field": "platforms", "operator": "contains", "value": "mac"}]});
        v["fields"] = json!(["platforms", "email", "size", "news"]);
        let d = definition(&schema(), &v).unwrap();
        assert_eq!((d["fields"][1].get("when"), &d["fields"][1]["required"]), (None, &json!(true)));
        assert!(problems(&schema(), &v).unwrap().as_array().unwrap().iter().any(|p| p["code"] == "form.when-required"));
        assert_eq!(problems(&schema(), &branching()).unwrap(), json!([]));
    }

    #[test]
    fn a_definition_gives_away_nothing_but_what_it_asks() {
        let d = definition(&schema(), &view()).unwrap();
        let text = d.to_string();
        for word in ["secret", "for members", "x-", "filter", "hold", "questions", "notes", "status", "made", "time_field", "description"] {
            assert!(!text.contains(word), "{word} in {text}");
        }
        assert_eq!((&d["title"], &d["max_per_person"]), (&json!("Sign up"), &json!(2.0)));
        assert_eq!(d["fields"][1]["label"], "How many?");
        assert_eq!(d["fields"][2], json!({"id": "ddddddddddddd", "name": "platforms", "type": "array", "label": "Platforms", "required": true, "choices": [{"value": "mac", "label": "Mac", "color": "blue", "icon": "home"}, {"value": "web", "label": "web"}], "constraints": {"maxItems": 2}}));
        assert!(definition(&schema(), &json!({"id": "v", "name": "All", "layout": "table"})).is_err());
        for (said, given) in [(json!("email"), json!("email")), (json!("Given-Name"), json!("given-name"))] {
            let mut v = view();
            v["form"]["questions"]["email"] = json!({"autocomplete": said});
            assert_eq!(definition(&schema(), &v).unwrap()["fields"][0]["autocomplete"], given);
        }
        for no in ["current-password", "new-password", "one-time-code", "cc-number", "CC-CSC", "cc-name", "section-a email", "shipping cc-exp", "on", "off", "webauthn", "shoe-size", ""] {
            let mut v = view();
            v["form"]["questions"]["email"] = json!({"autocomplete": no});
            assert_eq!(definition(&schema(), &v).unwrap()["fields"][0].get("autocomplete"), None, "{no}");
        }
        // Asked only sometimes, one day: until then a form never requires it. The schema still can.
        let mut v = view();
        v["form"]["questions"] = json!({"platforms": {"required": true, "when": []}, "email": {"when": null}});
        let d = definition(&schema(), &v).unwrap();
        assert_eq!((&d["fields"][0]["required"], &d["fields"][2]["required"]), (&json!(true), &json!(false)));
    }

    #[test]
    fn a_send_label_is_given_trimmed_and_left_out_when_empty_or_too_long() {
        let given = |label: J| {
            let mut v = view();
            v["form"]["send_label"] = label;
            (definition(&schema(), &v).unwrap().get("send_label").cloned(), problems(&schema(), &v).unwrap().to_string().contains("form.send-label"))
        };
        assert_eq!(definition(&schema(), &view()).unwrap().get("send_label"), None);
        assert_eq!(given(json!("  Join the waitlist ")), (Some(json!("Join the waitlist")), false));
        assert_eq!(given(json!("")), (None, false));
        assert_eq!(given(json!("   ")), (None, false));
        assert_eq!(given(json!("é".repeat(40))), (Some(json!("é".repeat(40))), false));
        assert_eq!(given(json!("x".repeat(41))), (None, true));
        assert_eq!(given(json!(7)), (None, true));
    }

    #[test]
    fn an_entry_becomes_its_row_in_the_schemas_order() {
        let a = accepted(&sent(|_| {}));
        assert_eq!(a.to_string(), format!(r#"{{"answer":"row","row":{{"id":"{ID}","email":"ada@example.org","size":4,"platforms":["web"],"made":"2026-12-13T19:05:00Z"}}}}"#));
        // An answer of no is an answer; nothing chosen, null and "" aren't.
        let a = accepted(&sent(|e| e["values"] = json!({"email": "ada@example.org", "platforms": ["mac"], "news": false, "size": null})));
        assert_eq!(a["row"], json!({"id": ID, "email": "ada@example.org", "platforms": ["mac"], "made": NOW, "news": false}));
        let a = accepted(&sent(|e| e["values"]["platforms"] = json!([])));
        assert_eq!(codes(&a), ["value.required platforms"]);
    }

    #[test]
    fn a_field_the_form_doesnt_ask_for_is_never_written_whatever_an_entry_claims() {
        for (name, id) in [("notes", "fffffffffffff"), ("email2", "aaaaaaaaaaaaa"), ("made", "eeeeeeeeeeeee"), ("twice", "hhhhhhhhhhhhh"), ("id", "yyyyyyyyyyyyy"), ("cv", "ggggggggggggg")] {
            let a = accepted(&sent(|e| {
                e["asked"][name] = json!(id);
                e["values"][name] = json!("mine");
            }));
            assert_eq!(a["answer"], "held", "{name}");
            assert_eq!(codes(&a), [format!("entry.earlier-field {name}")]);
            assert_eq!(a["row"], accepted(&sent(|_| {}))["row"], "{name}");
            assert_eq!(a["earlier"], json!([{"name": name, "id": id, "value": "mine"}]));
        }
        // A name it doesn't say it was asked for is dropped.
        let a = accepted(&sent(|e| {
            e["values"]["notes"] = json!("mine");
            e["values"]["id"] = json!("mine");
        }));
        assert_eq!(a, accepted(&sent(|_| {})));
        // A name of the sender's own, for a field that's asked for: the field is its id's.
        let a = accepted(&sent(|e| {
            e["asked"] = json!({"e-mail": "bbbbbbbbbbbbb", "email": "ccccccccccccc", "platforms": "ddddddddddddd"});
            e["values"] = json!({"e-mail": "ada@example.org", "email": 4, "platforms": ["web"]});
        }));
        assert_eq!(a, accepted(&sent(|_| {})));
    }

    #[test]
    fn every_value_an_entry_was_asked_for_is_in_the_row_or_kept_beside_it() {
        let a = accepted(&sent(|e| {
            e["asked"]["gone"] = json!("zzzzzzzzzzzzz");
            e["values"] = json!({"email": "ada", "size": "four", "platforms": ["mac", "atari"], "gone": {"a": [1]}});
        }));
        assert_eq!(codes(&a), ["value.format email", "entry.earlier-field size", "value.choice platforms", "entry.earlier-field gone"]);
        assert_eq!(a["row"], json!({"id": ID, "email": "ada", "platforms": ["mac", "atari"], "made": NOW}));
        assert_eq!(a["earlier"], json!([{"name": "size", "id": "ccccccccccccc", "value": "four"}, {"name": "gone", "id": "zzzzzzzzzzzzz", "value": {"a": [1]}}]));
        assert_eq!(a["problems"][1]["details"], json!({"expected": "integer", "got": "string", "id": "ccccccccccccc"}));
    }

    #[test]
    fn what_isnt_an_entry_is_refused() {
        type Change = fn(&mut J);
        let cases: &[(&str, Change)] = &[
            ("id", |e| e["id"] = json!("../../etc/passwd")),
            ("id", |e| e["id"] = json!("qx4mfy7wz1cne")),
            ("id", |e| e["id"] = json!("YHDIQ49PJ16QTQM6TF344RTKXD")),
            ("id", |e| e["id"] = json!(7)),
            ("form", |e| e["form"] = J::Null),
            ("at", |e| e["at"] = json!("yesterday")),
            ("at", |e| e["at"] = json!("2026-12-13T19:04:11")),
            ("at", |e| e["at"] = json!("2026-12-13T20:04:11+01:00")),
            ("at", |e| e["at"] = json!("2026-12-31T23:59:60Z")),
            ("at", |e| e["at"] = json!(format!("2026-12-13T19:04:11.{}Z", "0".repeat(1000)))),
            ("asked", |e| e["asked"] = json!(["email"])),
            ("asked", |e| e["asked"]["email"] = json!({"id": "bbbbbbbbbbbbb"})),
            ("asked", |e| e["asked"]["again"] = json!("bbbbbbbbbbbbb")),
            // Past what the form's questions can hold, before the most fields an entry may name.
            ("size", |e| e["asked"] = (0..1001).map(|n| (format!("f{n}"), json!(format!("{n}")))).collect::<Map<String, J>>().into()),
            ("values", |e| e["values"] = json!([1])),
            ("values", |e| e["values"] = J::Null),
            ("consent", |e| e["consent"] = json!(true)),
            ("shape", |e| *e = json!([1])),
            ("shape", |e| *e = J::Null),
            ("size", |e| e["values"]["email"] = json!("a".repeat(MOST_BYTES))),
        ];
        for (reason, change) in cases {
            let a = accepted(&sent(change));
            assert_eq!((a["answer"].as_str(), a["problems"][0]["code"].as_str(), a["problems"][0]["details"]["reason"].as_str()), (Some("refused"), Some("entry.malformed"), Some(*reason)), "{a}");
            assert!(a.get("row").is_none());
        }
        for text in ["", "{", "nul", "\u{0}", &"[".repeat(200_000), &format!("{{\"values\":{}", "{\"a\":".repeat(40_000)), r#"{"id":"\ud800"}"#, "{\"size\":1e999}"] {
            assert_eq!(answer_to(&schema(), &view(), text, json!({}), NOW)["problems"][0]["code"], "entry.malformed");
        }
        assert_eq!(codes(&accepted(&sent(|e| e["form"] = json!("v1")))), ["entry.other-form"]);
        let table = json!({"id": "v2", "name": "All", "layout": "table"});
        assert_eq!(codes(&answer_to(&schema(), &table, &sent(|_| {}).to_string(), json!({}), NOW)), ["entry.other-form"]);
    }

    #[test]
    fn a_key_written_twice_is_its_last_and_lists_of_anything_are_bounded() {
        let text = sent(|_| {}).to_string().replace(r#""size":4"#, r#""size":"x","size":4"#);
        assert_eq!(answer_to(&schema(), &view(), &text, json!({}), NOW)["answer"], "row");
        // Past what the form's questions can hold, an entry is refused unread; checked for the person
        // filling it in, every item is said, up to the most there's any use in saying.
        let a = accepted(&sent(|e| e["values"]["platforms"] = vec![json!("atari"); 5000].into()));
        assert_eq!((a["answer"].as_str(), a["problems"][0]["details"]["reason"].as_str()), (Some("refused"), Some("size")));
        let d = definition(&schema(), &view()).unwrap();
        let values = json!({"platforms": vec![json!("atari"); 5000]}).to_string();
        let found: J = serde_json::from_str(&call("forms.check", &json!({"form": d, "values": values})).unwrap().unwrap()).unwrap();
        assert_eq!(found.as_array().unwrap().len(), MOST_PROBLEMS);
        // Nested as deep as JSON is read, in a field that takes a list and in one that's gone.
        let deep = format!("{}{}", "[".repeat(120), "]".repeat(120));
        let text = sent(|e| e["asked"]["gone"] = json!("zzzzzzzzzzzzz")).to_string().replace(r#"["web"]"#, &format!(r#"{deep},"gone":{deep}"#));
        assert_eq!(codes(&answer_to(&schema(), &view(), &text, json!({}), NOW)), ["value.choice platforms", "entry.earlier-field gone"]);
    }

    #[test]
    fn the_receivers_clock_closes_a_form_and_an_entry_isnt_made_after_it_came() {
        let late = |received: &str| answer_to(&schema(), &view(), &sent(|_| {}).to_string(), json!({}), received);
        assert_eq!(late("2027-01-31T23:59:59Z")["answer"], "row");
        assert_eq!(codes(&late("2027-01-31T23:59:59.001Z")), ["entry.closed"]);
        assert_eq!(codes(&late("2027-02-01T01:00:00+01:00")), ["entry.closed"]);
        // The row's time is when it came, whatever the entry says: neither later, nor earlier.
        assert_eq!(accepted(&sent(|e| e["at"] = json!("2999-01-01T00:00:00Z")))["row"]["made"], NOW);
        assert_eq!(accepted(&sent(|e| e["at"] = json!("2026-11-01T00:00:00Z")))["row"]["made"], NOW);
        let input = json!({"schema": schema(), "view": view(), "entry": "{}", "receivedAt": "2026-12-13T19:05:00"});
        assert!(call("forms.accept", &input).unwrap().is_err());
    }

    #[test]
    fn consent_is_to_the_words_the_form_has() {
        assert_eq!(codes(&accepted(&sent(|e| e["consent"] = json!("")))), ["entry.consent"]);
        assert_eq!(codes(&accepted(&sent(|e| e["consent"] = J::Null))), ["entry.consent"]);
        let a = accepted(&sent(|e| e["consent"] = json!("Something else.")));
        assert_eq!(a["problems"][0]["details"], json!({"agreed": "Something else."}));
    }

    #[test]
    fn rules_hold_an_entry_that_meets_every_condition_and_one_that_cant_be_read_holds_all() {
        assert_eq!(accepted(&sent(|e| e["values"]["email"] = json!("a@b.test")))["answer"], "row");
        let a = accepted(&sent(|e| e["values"] = json!({"email": "a@b.test", "size": 101, "platforms": ["web"]})));
        assert_eq!((codes(&a), &a["problems"][0]["details"]), (vec!["entry.held-by-rule".into()], &json!({"rule": 0})));
        let with = |rules: J| {
            let mut v = view();
            v["form"]["hold"] = rules;
            (answer_to(&schema(), &v, &sent(|_| {}).to_string(), json!({}), NOW), problems(&schema(), &v).unwrap())
        };
        for unread in [json!([{"filter": []}]), json!([{"pattern": "x"}]), json!([{"filter": [{"field": "size", "operator": "gt", "value": "3"}]}]), json!([{"filter": [{"field": "size", "operator": "near", "value": 3}]}]), json!("x"), json!([null])] {
            let (a, p) = with(unread.clone());
            assert_eq!(a["problems"][0]["details"], json!({"rule": 0, "unreadable": true}), "{unread}");
            assert_eq!(p, json!([{"code": "form.hold-rule", "key": "hold"}]), "{unread}");
        }
        // On a list, whether it has the item; on a time, the instant; on a field the table hasn't, nothing.
        assert_eq!(codes(&with(json!([{"filter": [{"field": "platforms", "operator": "contains", "value": "web"}]}])).0), ["entry.held-by-rule"]);
        assert_eq!(codes(&with(json!([{"filter": [{"field": "made", "operator": "gte", "value": "2026-12-13T20:04:11+01:00"}]}])).0), ["entry.held-by-rule"]);
        let (a, p) = with(json!([{"filter": [{"field": "gone", "operator": "gt", "value": 3}]}]));
        assert_eq!((a["answer"].as_str(), p), (Some("row"), json!([{"code": "form.no-field", "field": "gone", "key": "hold"}])));
    }

    #[test]
    fn what_only_the_rows_know_is_asked_then_answered() {
        let mut s = schema();
        s["primaryKey"] = json!(["email", "news"]);
        s["uniqueKeys"] = json!([["size", "email"], ["news"]]);
        let a = answer_to(&s, &view(), &sent(|_| {}).to_string(), J::Null, NOW);
        assert_eq!(
            a,
            json!({"answer": "ask", "ask": {"id": ID, "unique": [{"field": "email", "value": "ada@example.org"}], "keys": [{"fields": ["email", "news"], "values": ["ada@example.org", null]}, {"fields": ["size", "email"], "values": [4, "ada@example.org"]}], "emails": []}})
        );
        let a = answer_to(&s, &view(), &sent(|_| {}).to_string(), json!({"id": false, "unique": ["r1"], "keys": [null, "r2"]}), NOW);
        assert_eq!(codes(&a), ["value.unique email", "key.unique"]);
        assert_eq!(a["problems"][0]["details"], json!({"field": "email", "value": "\"ada@example.org\"", "other": "r1"}));
        assert_eq!(a["problems"][1]["details"], json!({"fields": "size,email", "other": "r2"}));
        assert_eq!(answer_to(&s, &view(), &sent(|_| {}).to_string(), json!({"id": true}), NOW), json!({"answer": "already-there"}));
    }

    #[test]
    fn an_address_seen_before_or_in_a_flood_is_held() {
        // The address isn't unique here, so it's asked as an email seen before.
        let mut s = schema();
        s["fields"][1]["constraints"] = json!({"required": true});
        let e = sent(|e| e["values"]["email"] = json!("Ada@Example.ORG")).to_string();
        let a = answer_to(&s, &view(), &e, J::Null, NOW);
        assert_eq!(a["ask"]["emails"], json!([{"field": "email", "value": "ada@example.org"}]));
        assert_eq!(a["ask"]["unique"], json!([]));
        assert_eq!(answer_to(&s, &view(), &e, json!({"id": false, "emails": [null]}), NOW)["answer"], "row");
        let a = answer_to(&s, &view(), &e, json!({"id": false, "emails": ["r1"]}), NOW);
        assert_eq!(codes(&a), ["email.repeated email"]);
        assert_eq!(a["problems"][0]["details"], json!({"other": "r1"}));
        assert_eq!(a["row"]["email"], "Ada@Example.ORG");
        // A flood: the receiver has taken more than it takes in a minute.
        let input = json!({"schema": s, "view": view(), "entry": e, "receivedAt": NOW, "taken": {"id": false, "emails": [null]}, "many": 20});
        let a: J = serde_json::from_str(&call("forms.accept", &input).unwrap().unwrap()).unwrap();
        assert_eq!(codes(&a), ["entry.many"]);
        assert_eq!(a["problems"][0]["details"], json!({"most": 20}));
        // A unique field's value is asked as unique, not again as an email.
        let a = answer_to(&schema(), &view(), &e, json!({"id": false, "unique": ["r1"], "emails": ["r2"]}), NOW);
        assert_eq!(codes(&a), ["value.unique email"]);
    }

    #[test]
    fn a_row_the_table_couldnt_hold_isnt_added() {
        let mut v = view();
        v["fields"] = json!(["size", "cv"]);
        v["form"]["questions"] = json!({"cv": {"required": true}});
        let a = answer_to(&schema(), &v, &sent(|e| {
            e["asked"] = json!({"size": "ccccccccccccc", "cv": "ggggggggggggg"});
            e["values"] = json!({"size": 1, "cv": "someone-elses.pdf"});
        }).to_string(), json!({}), NOW);
        assert_eq!(codes(&a), ["entry.unsupported cv", "value.required email"]);
        assert_eq!(a["row"], json!({"id": ID, "size": 1, "made": NOW}));
        assert_eq!(a["earlier"][0]["value"], "someone-elses.pdf");
    }

    #[test]
    fn an_entry_made_here_is_one_taken_here() {
        let d = definition(&schema(), &view()).unwrap();
        let values = json!({"email": "ada@example.org", "size": 2, "platforms": ["mac"], "news": false, "notes": "x"}).to_string();
        let ask = |op: &str, extra: J| {
            let mut input = json!({"form": d, "values": values, "consent": true});
            input.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            call(op, &input).unwrap().map(|t| serde_json::from_str::<J>(&t).unwrap())
        };
        assert_eq!(ask("forms.check", json!({"now": NOW})).unwrap(), json!([]));
        let e = ask("forms.entry", json!({"id": ID, "at": NOW})).unwrap();
        assert_eq!(e["values"], json!({"email": "ada@example.org", "size": 2, "platforms": ["mac"], "news": false}));
        assert_eq!((&e["schema-version"], &e["consent"], e["asked"].as_object().unwrap().len()), (&json!(3), &json!("Yes to letters."), 4));
        assert_eq!(accepted(&e)["answer"], "row");
        assert!(ask("forms.entry", json!({"id": "x", "at": NOW})).is_err() && ask("forms.entry", json!({"id": ID, "at": "now"})).is_err());
        let a = ask("forms.check", json!({"now": "2027-02-01T00:00:00Z", "consent": false, "values": "{\"size\":0}"})).unwrap();
        assert_eq!(codes(&json!({"problems": a})), ["value.required email", "value.minimum size", "value.required platforms", "entry.closed", "entry.consent"]);
        for values in ["[]", "{", &format!("{{\"email\":\"{}\"}}", "a".repeat(MOST_VALUES_BYTES))] {
            assert_eq!(codes(&json!({"problems": ask("forms.check", json!({"values": values})).unwrap()})), ["entry.malformed"]);
        }
    }

    #[test]
    fn sections_are_given_with_a_form_and_a_consent_takes_in_what_it_links_to() {
        let mut v = view();
        v["form"]["consent"] = json!("I agree to [this](#privacy).");
        v["form"]["sections"] = json!([
            {"id": "about", "title": "About you", "before": "email"},
            {"id": "privacy", "title": "Privacy", "text": "Kept a year. See [us](#about).", "folded": true, "when": [{"field": "size", "operator": "gt", "value": 1}]},
            {"id": "big", "text": "For large teams.", "before": "nowhere", "when": [{"field": "size", "operator": "gt", "value": 10}]},
            {"id": "big", "title": "Twice"}
        ]);
        let d = definition(&schema(), &v).unwrap();
        assert_eq!(d["consent_words"], json!("I agree to [this](#privacy)."));
        assert_eq!(d["consent"], json!("I agree to [this](#privacy).\n\n## About you\n\n## Privacy\n\nKept a year. See [us](#about)."));
        let sections = d["sections"].as_array().unwrap();
        assert_eq!(sections.iter().map(|s| s["id"].as_str().unwrap()).collect::<Vec<_>>(), ["about", "privacy", "big"]);
        // What's agreed to is always shown; a place naming no question is left out.
        assert_eq!((sections[1].get("when"), &sections[1]["folded"], sections[2].get("before")), (None, &json!(true), None));
        let shown = |values: J| op("forms.shownSections", json!({"form": d, "values": values.to_string()}));
        assert_eq!(shown(json!({"size": 2})), json!(["about", "privacy"]));
        assert_eq!(shown(json!({"size": 11})), json!(["about", "privacy", "big"]));
        let found = problems(&schema(), &v).unwrap();
        let codes: Vec<&str> = found.as_array().unwrap().iter().filter_map(|p| p["code"].as_str()).collect();
        assert_eq!(codes, ["form.section", "form.section-when", "form.section-before"]);
        v["form"]["description"] = json!("[gone](#nowhere)");
        assert!(problems(&schema(), &v).unwrap().as_array().unwrap().iter().any(|p| p["code"] == "form.link" && p["section"] == "nowhere"));
        // Without a link, the consent is only its words.
        v["form"]["consent"] = json!("I agree.");
        let plain = definition(&schema(), &v).unwrap();
        assert_eq!((&plain["consent"], plain.get("consent_words")), (&json!("I agree."), None));
    }

    #[test]
    fn a_form_that_cant_work_says_why() {
        assert_eq!(problems(&schema(), &view()).unwrap(), json!([]));
        assert_eq!(problems(&schema(), &json!({"id": "v", "name": "All", "layout": "table", "fields": ["gone"]})).unwrap(), json!([]));
        let mut s = schema();
        s["fields"][0]["constraints"] = json!({"required": true});
        s["fields"][5]["deprecated"] = json!(true);
        let v = json!({"id": "v", "name": "F", "layout": "form", "fields": ["gone", "twice", "notes", "cv", "made", 7], "form": {
            "questions": {"size": {"required": true}, "lost": {}, "twice": {"label": "x"}}, "time_field": "size", "retain": "a year", "about": {"contact": 7}, "closes": "2027-01-31T23:59:59"
        }});
        let said: Vec<String> = problems(&s, &v).unwrap().as_array().unwrap().iter().map(|p| format!("{} {} {}", p["code"].as_str().unwrap(), p["field"].as_str().unwrap_or("-"), p["key"].as_str().unwrap_or("-"))).collect();
        assert_eq!(
            said,
            [
                "form.no-field gone fields", "form.cannot-ask twice fields", "form.cannot-ask notes fields", "form.cannot-ask cv fields", "form.question-not-asked size questions", "form.no-field lost questions",
                "form.time-field size time_field", "form.schema-required-not-asked status fields", "form.schema-required-not-asked email fields", "form.closes - -", "form.retain - -",
                "form.about - about"
            ]
        );
        let none = problems(&schema(), &json!({"id": "v", "name": "F", "layout": "form", "form": 5})).unwrap();
        assert_eq!(none[0], json!({"code": "form.no-fields", "key": "fields"}));
    }

    #[test]
    fn a_form_says_whos_asking() {
        let about = |a: J| {
            let mut v = view();
            v["form"]["about"] = a;
            let said: Vec<String> = problems(&schema(), &v).unwrap().as_array().unwrap().iter().filter(|p| p["code"] == "form.about").map(|p| p["part"].as_str().unwrap().to_string()).collect();
            (definition(&schema(), &v).unwrap().get("about").cloned().unwrap_or_default(), said)
        };
        // What it knows, on one line each; what it doesn't stays the owners'.
        let all = json!({"who": " Example\n Studio ", "contact": "hello@example.org", "why": "To choose.", "law": "You agree to it.", "links": [{"title": "Privacy", "address": "https://example.org/privacy", "note": "ours"}], "note": "ours"});
        assert_eq!(about(all), (json!({"who": "Example Studio", "contact": "hello@example.org", "why": "To choose.", "law": "You agree to it.", "links": [{"title": "Privacy", "address": "https://example.org/privacy"}]}), vec![]));
        // Nothing that turns round the words beside it.
        assert_eq!(about(json!({"who": "Ex\u{202e}ample"})).0, json!({"who": "Example"}));
        // Too long, or not text: not said, and it's a problem. Empty is only empty.
        assert_eq!(about(json!({"who": "x".repeat(81), "why": 7, "law": "  ", "contact": null})), (J::Null, vec!["who".into(), "why".into()]));
        // A link goes to a web page, and where it seems to.
        for not in ["http://example.org", "javascript:alert(1)", "https://", "example.org", "https://example.org@example.net/", "https://example.org\\@example.net", "https://ex\u{430}mple.org"] {
            assert_eq!(about(json!({"links": [{"title": "Read", "address": not}]})), (J::Null, vec!["links".into()]), "{not}");
        }
        assert_eq!(about(json!("words")), (J::Null, vec![]));
    }

    #[test]
    fn how_long_answers_are_kept_needs_no_field_for_when_they_came() {
        let kept = |r: &str| {
            let mut v = view();
            v["form"]["retain"] = json!(r);
            v["form"].as_object_mut().unwrap().remove("time_field");
            let wrong = problems(&schema(), &v).unwrap().as_array().unwrap().iter().any(|p| p["code"] == "form.retain");
            (definition(&schema(), &v).unwrap().get("retain").cloned().unwrap_or_default(), wrong)
        };
        for r in ["P1Y", "P30D", "until_deleted"] {
            assert_eq!(kept(r), (json!(r), false));
        }
        for r in ["P0D", "a year", "until deleted"] {
            assert_eq!(kept(r), (J::Null, true), "{r}");
        }
    }

    #[test]
    fn a_question_says_which_personal_detail_it_asks_for() {
        let schema = json!({"fields": [
            {"id": "a1", "name": "contact", "type": "string", "format": "email"},
            {"id": "a2", "name": "ring", "type": "string", "display": "phone"},
            {"id": "a3", "name": "your_name", "type": "string"},
            {"id": "a4", "name": "called", "type": "string"},
            {"id": "a5", "name": "home", "type": "string"},
            {"id": "a6", "name": "pet_name", "type": "string"},
            {"id": "a7", "name": "name", "type": "string", "attachment": true},
            {"id": "a8", "name": "born", "type": "date", "title": "What\u{2019}s your date of birth?"},
            {"id": "a9", "name": "mobile", "type": "integer"},
            {"id": "b1", "name": "address", "type": "string", "format": "uri"}
        ]});
        let names: Vec<J> = schema["fields"].as_array().unwrap().iter().map(|f| f["name"].clone()).collect();
        let view = json!({"id": "f", "name": "F", "layout": "form", "fields": names, "form": {"questions": {"called": {"autocomplete": "given-name"}, "home": {"autocomplete": "address-line1"}}}});
        let d = definition(&schema, &view).unwrap();
        let said: Vec<Option<&str>> = d["fields"].as_array().unwrap().iter().map(|f| f.get("personal").and_then(J::as_str)).collect();
        assert_eq!(said, [Some("email"), Some("phone"), Some("name"), Some("name"), Some("address"), None, None, Some("birthday"), None, None]);
    }

    #[test]
    fn nothing_makes_it_panic() {
        let shapes = [J::Null, json!(1), json!("x"), json!([]), json!([1, null, {}]), json!({}), json!({"a": 1}), json!(true), json!(-1.5)];
        let ops = ["forms.problems", "forms.definition", "forms.check", "forms.entry", "forms.accept", "rowFiles.appendedRow"];
        for shape in &shapes {
            for k in ["fields", "primaryKey", "uniqueKeys", "schema-version"] {
                let mut s = schema();
                s[k] = shape.clone();
                let _ = answered(&ops, &s, &view(), shape);
            }
            for k in ["id", "name", "type", "categories", "constraints", "format", "relation"] {
                let mut s = schema();
                s["fields"][1][k] = shape.clone();
                let _ = answered(&ops, &s, &view(), shape);
            }
            for k in ["questions", "consent", "closes", "time_field", "hold", "max_per_person", "confirmation", "send_label", "about", "retain"] {
                let mut v = view();
                v["form"][k] = shape.clone();
                let _ = answered(&ops, &schema(), &v, shape);
            }
            for k in ["id", "layout", "fields", "form"] {
                let mut v = view();
                v[k] = shape.clone();
                let _ = answered(&ops, &schema(), &v, shape);
            }
            for k in ["email", "size", "platforms", "news"] {
                let a = accepted(&sent(|e| e["values"][k] = shape.clone()));
                assert!(a["answer"] == "row" || a["answer"] == "held");
            }
        }
    }

    #[test]
    fn every_question_has_a_limit_sized_to_what_it_asks() {
        let schema = json!({"fields": [
            {"id": "a1", "name": "name", "type": "string"},
            {"id": "a2", "name": "email", "type": "string", "format": "email"},
            {"id": "a3", "name": "site", "type": "string", "format": "uri"},
            {"id": "a4", "name": "phone", "type": "string", "display": "phone"},
            {"id": "a5", "name": "about", "type": "string", "display": "markdown"},
            {"id": "a6", "name": "line", "type": "string"},
            {"id": "a7", "name": "short", "type": "string", "constraints": {"maxLength": 12}},
            {"id": "a8", "name": "huge", "type": "string", "constraints": {"maxLength": 1_000_000}},
            {"id": "a9", "name": "stage", "type": "string", "categories": ["a", "b"]},
            {"id": "b1", "name": "tags", "type": "array", "categories": ["a", "b", "c"]},
            {"id": "b2", "name": "n", "type": "integer"},
            {"id": "b3", "name": "day", "type": "date"}
        ]});
        let view = json!({"id": "f", "name": "F", "layout": "form", "fields": ["name", "email", "site", "phone", "about", "line", "short", "huge", "stage", "tags", "n", "day"], "form": {"questions": {"name": {"autocomplete": "name"}}}});
        let d = definition(&schema, &view).unwrap();
        let most: Vec<(String, J, J)> = d["fields"].as_array().unwrap().iter().map(|f| (f["name"].as_str().unwrap().to_string(), f["constraints"]["maxLength"].clone(), f["constraints"]["maxItems"].clone())).collect();
        let want = [("name", json!(70)), ("email", json!(254)), ("site", json!(2048)), ("phone", json!(32)), ("about", json!(4000)), ("line", json!(255)), ("short", json!(12)), ("huge", json!(20000)), ("stage", J::Null), ("tags", J::Null), ("n", J::Null), ("day", json!(10))];
        for ((name, length, _), (n, l)) in most.iter().zip(want) {
            assert_eq!((name.as_str(), length), (n, &l));
        }
        assert_eq!(most[9].2, json!(3));
        // Checked as the field's JSON Schema, for the person filling it in and for whoever receives it.
        let check = |values: J| -> Vec<String> {
            let found: J = serde_json::from_str(&call("forms.check", &json!({"form": d, "values": values.to_string()})).unwrap().unwrap()).unwrap();
            codes(&json!({"problems": found}))
        };
        assert_eq!(check(json!({"name": "x".repeat(71), "line": "x".repeat(255), "tags": ["a", "a", "b", "c"]})), ["value.max-length name", "value.max-items tags"]);
        // An entry as large as its questions allow, every character the most JSON writes for one, is taken.
        let form = Form::read(&d).unwrap();
        let mut values = Map::new();
        for f in &form.asks {
            let v = match f.field.ty.as_str() {
                "string" if f.field.choices.is_empty() => J::from("\u{1}".repeat(f.field.max_length.unwrap() as usize)),
                "string" => J::from("a"),
                "array" => json!(["a", "b", "c"]),
                "integer" => json!(-9_007_199_254_740_991_i64),
                _ => json!("2026-12-15"),
            };
            values.insert(f.field.name.clone(), v);
        }
        let e = call("forms.entry", &json!({"form": d, "values": J::Object(values).to_string(), "id": ID, "at": "2026-12-15T10:00:00.123456789012345678Z"})).unwrap();
        assert!(e.is_ok(), "{e:?}");
        assert!(written(&serde_json::from_str(&e.unwrap()).unwrap()).len() <= form.most_bytes());
        assert!(form.most_bytes() < MOST_BYTES);
    }

    #[test]
    fn a_form_of_fifty_choices_takes_a_small_entry() {
        let options: Vec<J> = (0..6).map(|n| J::from(format!("{n}{}", "o".repeat(99)))).collect();
        let fields: Vec<J> = (0..50).map(|n| json!({"id": format!("q{n:012}"), "name": format!("question_{n}"), "type": "string", "categories": options})).collect();
        let names: Vec<J> = (0..50).map(|n| J::from(format!("question_{n}"))).collect();
        let view = json!({"id": "f", "name": "F", "layout": "form", "fields": names});
        let form = Form::read(&definition(&json!({"fields": fields}), &view).unwrap()).unwrap();
        let most = form.most_bytes();
        assert!(most < 8 * 1024, "{most}");
        // And an entry answering every one, at its longest, is taken.
        let mut s = json!({"fields": fields});
        s["fields"][0]["constraints"] = json!({"required": true});
        let values: Map<String, J> = (0..50).map(|n| (format!("question_{n}"), options[5].clone())).collect();
        let ids: Map<String, J> = (0..50).map(|n| (format!("question_{n}"), J::from(format!("q{n:012}")))).collect();
        let entry = json!({"id": ID, "form": "f", "at": NOW, "asked": ids, "values": values});
        assert_eq!(answer_to(&s, &view, &entry.to_string(), json!({}), NOW)["answer"], "row");
        let mut over = entry.clone();
        over["values"]["question_0"] = J::from("x".repeat(most));
        assert_eq!(answer_to(&s, &view, &over.to_string(), json!({}), NOW)["problems"][0]["details"]["reason"], "size");
    }

    fn answered(ops: &[&str], schema: &J, view: &J, shape: &J) -> usize {
        let form = definition(schema, view).unwrap_or_else(|_| shape.clone());
        ops.iter().map(|op| crate::call(op, &json!({"schema": schema, "view": view, "form": form, "values": shape.to_string(), "id": ID, "at": NOW, "entry": sent(|_| {}).to_string(), "receivedAt": NOW, "taken": shape, "row": shape, "files": shape}).to_string()).len()).sum()
    }
}
