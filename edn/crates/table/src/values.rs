//! A value checked against its field's JSON Schema (table-file-format#964), with the maintained
//! `jsonschema` crate, which runs the JSON Schema Test Suite. Each field's schema is what
//! table-core's `rowJsonSchema()` makes for a filled value of it, compiled once and kept. A value it
//! doesn't take is asked of each of the schema's keywords by itself, compiled too, and each keyword
//! it fails is its problem code (`maxLength` is `value.max-length`), in the order and with the details
//! table-core's `valueProblems` gave. (Asked so, no error is made: the validator's errors carry their
//! paths and the value, which is slower than asking again.)
//!
//! What JSON Schema can't say stays here (SPEC section 9): whether a value is empty (absent, null or
//! ""), a date or datetime being a real day, bounds on dates, datetimes, times and year-months
//! (compared as values of those types), and `geojson` kept as text being GeoJSON. Unique values and
//! keys compare rows, and are `problems.rs`'s.
//!
//! `pattern` is read as ECMA-262 with the `u` flag, as JSON Schema reads it, by the linear-time
//! `regex` engine, so no pattern can stall a check. A pattern that engine can't read as JavaScript
//! does (a lookaround, a backreference, `\b`, `\p{…}`, or one that isn't a regular expression at
//! all) isn't guessed at: its field is one whose pattern isn't checked (`pattern_unchecked`).
//!
//! - `values.check {field, value}`: a value's problems, `[{code, details}]`.
//! - `values.kinds {schema}`: for each field, null, or what a value of it can be by its JSON kind
//!   (empty, a boolean, a number, text, a list, an object) when that's all that's asked of it.
//! - `values.columns {schema, columns}`: the problems of many rows' values, a column for each of the
//!   schema's fields, `{values}` (row by row) or `{rows, values}` (only those rows'), as
//!   `{said: [[field, code, details]], found: [row, said, row, said, …]}`: each different problem
//!   once (`field` being its place in the schema), then each found, by the row's place and the
//!   problem's in `said`. Each row's are in the schema's order, as `valueProblems` gives them.
//! - `values.unchecked {schema}`: the fields whose pattern isn't checked, by name.
//! - `values.schema {field}`: the JSON Schema a filled value of the field is checked against.

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use jsonschema::{Draft, PatternOptions, Validator};
use serde_json::{json, Map, Value as J};

use crate::encoding::{is_date, is_date_time, is_geojson_text};
use crate::problems::{field_of, value_details, value_problems, write_js, Code, Field, NONE};
use crate::view::Js;

/// ±(2⁵³−1): the integers every JSON parser reads exactly (SPEC section 2, "Numbers").
const SAFE: i64 = 9_007_199_254_740_991;

/// The value encodings' patterns (SPEC section 2), as table-core's `VALUE_PATTERNS` and
/// schema/schema.schema.json write them. None has a lookaround, so the linear-time engine reads all.
pub(crate) const VALUE_PATTERNS: [(&str, &str); 5] = [
    ("date", "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$"),
    ("datetime", "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])[Tt]([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?([Zz]|[+-]([01][0-9]|2[0-3]):[0-5][0-9])?$"),
    ("time", "^([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?$"),
    ("yearmonth", "^[0-9]{4}-(0[1-9]|1[0-2])$"),
    (
        "duration",
        "^P(([0-9]+([.,][0-9]+)?Y([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?W)?([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?W)?([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?W([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?D)(T([0-9]+([.,][0-9]+)?H([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?S))?|T([0-9]+([.,][0-9]+)?H([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?S))$",
    ),
];

/// One keyword of a field's schema (or its type's schema, whole), and so which problem a value it
/// doesn't take has.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Probe {
    /// What a value of the type is: `value.type`.
    Type,
    /// `minItems: 1` on a required list: `value.required`.
    Required,
    /// The choices, of the value itself: `value.choice`.
    Choice,
    /// The choices, of each item of a list (a multi-select): `value.choice` for each.
    Choices,
    /// `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, as `Field::bounds` holds them.
    Bound(usize),
    MinLength,
    MaxLength,
    Pattern,
    /// How many items a list may have (a form's several choices).
    MaxItems,
}

/// A field's schema, compiled: what's asked of each value of it.
pub(crate) struct Column {
    validator: Validator,
    /// Each keyword of the schema by itself, compiled, to say which a value it doesn't take fails.
    probes: Vec<(Probe, Validator, Option<[bool; 6]>)>,
    /// Whether the schema is asked whole before its keywords one by one: not when it asks one keyword
    /// besides its JSON type, which is then asked once (the type being `by_type`'s, of each probe).
    whole_first: bool,
    /// When the schema asks nothing of a value but its JSON type, the validator's verdict on each
    /// (null, boolean, number, string, array, object): asked once, as the schema was compiled.
    by_type: Option<[bool; 6]>,
    /// Its field's pattern can't be read as JavaScript reads it, and isn't checked.
    pub(crate) pattern_unchecked: bool,
}

/// What a filled value of `field` is checked against (table-core's `filledSchema`), with each part's
/// kind, and its pattern when it has one.
fn schema_of(field: &Field, with_pattern: bool) -> (J, Vec<(J, Probe)>) {
    let mut parts: Vec<J> = Vec::new();
    let mut probes: Vec<(J, Probe)> = Vec::new();
    if field.relation_many {
        let ty = json!({"type": "array", "items": {"type": "string"}});
        let mut s = ty.clone();
        probes.push((ty, Probe::Type));
        if field.required {
            s["minItems"] = 1.into();
            probes.push((json!({"minItems": 1}), Probe::Required));
        }
        parts.push(s);
    } else {
        let ty = type_schema(&field.ty);
        parts.push(ty.clone());
        probes.push((ty, Probe::Type));
        if !field.choices.is_empty() {
            let choices = json!({"enum": field.choices});
            let s = if field.ty == "array" {
                let mut s = json!({"type": "array", "items": choices});
                probes.push((json!({"type": "array"}), Probe::Type));
                probes.push((choices, Probe::Choices));
                if field.required {
                    s["minItems"] = 1.into();
                    probes.push((json!({"minItems": 1}), Probe::Required));
                }
                s
            } else {
                probes.push((choices.clone(), Probe::Choice));
                choices
            };
            parts.push(s);
        }
        if matches!(field.ty.as_str(), "number" | "integer" | "year") {
            let mut bounds = Map::new();
            for (i, (k, limit)) in ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"].iter().zip(&field.bounds).enumerate() {
                if let Some(n @ J::Number(_)) = limit {
                    bounds.insert(k.to_string(), n.clone());
                    // A bound asks nothing of a value that isn't a number.
                    probes.push((json!({ *k: n }), Probe::Bound(i)));
                }
            }
            if !bounds.is_empty() {
                let mut s = Map::from_iter([("type".to_string(), J::from("number"))]);
                s.extend(bounds);
                parts.push(J::Object(s));
            }
        }
        let mut text = Map::new();
        for (k, n, probe) in [("minLength", field.min_length, Probe::MinLength), ("maxLength", field.max_length, Probe::MaxLength)] {
            if let Some(n) = n {
                text.insert(k.to_string(), number(n));
                probes.push((json!({ k: number(n) }), probe));
            }
        }
        if let (true, Some(p)) = (with_pattern, &field.pattern) {
            text.insert("pattern".into(), p.clone());
            probes.push((json!({ "pattern": p }), Probe::Pattern));
        }
        if !text.is_empty() {
            let mut then = Map::from_iter([("type".to_string(), J::from("string"))]);
            then.extend(text);
            // Any value written as text is held to them: on a field of another type, a value that's text.
            parts.push(if field.ty == "string" { J::Object(then) } else { json!({"if": {"type": "string"}, "then": then}) });
        }
        if let Some(n) = field.max_items {
            parts.push(json!({"maxItems": number(n)}));
            probes.push((json!({"maxItems": number(n)}), Probe::MaxItems));
        }
    }
    let schema = if parts.len() == 1 { parts.pop().unwrap_or_default() } else { json!({ "allOf": parts }) };
    (schema, probes)
}

/// A whole number as JSON writes it, a fraction as itself.
fn number(n: f64) -> J {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        J::from(n as i64)
    } else {
        serde_json::Number::from_f64(n).map_or(J::Null, J::Number)
    }
}

/// What a value of `ty` is, before constraints (table-core's `typeSchema`).
fn type_schema(ty: &str) -> J {
    match ty {
        "string" => json!({"type": "string"}),
        "number" => json!({"type": "number"}),
        "integer" | "year" => json!({"type": "integer", "minimum": -SAFE, "maximum": SAFE}),
        "boolean" => json!({"type": "boolean"}),
        "array" => json!({"type": "array"}),
        "object" => json!({"type": "object"}),
        "geopoint" => json!({
            "type": "array",
            "prefixItems": [{"type": "number", "minimum": -180, "maximum": 180}, {"type": "number", "minimum": -90, "maximum": 90}],
            "minItems": 2,
            "maxItems": 2
        }),
        // Writers write the object; readers still accept its text (SPEC section 2).
        "geojson" => json!({"anyOf": [{"type": "object", "required": ["type"], "properties": {"type": {"type": "string"}}}, {"type": "string", "contentMediaType": "application/geo+json"}]}),
        _ => match VALUE_PATTERNS.iter().find(|(t, _)| *t == ty) {
            Some((_, p)) => json!({"type": "string", "pattern": p}),
            None => json!({}),
        },
    }
}

/// How every schema here is compiled: 2020-12, patterns read as ECMA-262 by the linear-time engine,
/// and `format` an annotation (a form asks its own formats of a value).
fn compile(schema: &J) -> Option<Validator> {
    jsonschema::options().with_draft(Draft::Draft202012).with_pattern_options(PatternOptions::regex()).should_validate_formats(false).build(schema).ok()
}

/// Whether the linear-time engine reads `pattern` as JavaScript does with the `u` flag: it's a
/// regular expression there, the engine compiles it, and it has nothing the engine reads otherwise
/// (`\b` and `\B` are Unicode word boundaries in Rust and ASCII ones in JavaScript; `\p{…}` names
/// Unicode's tables, whose versions differ).
pub(crate) fn pattern_checked(pattern: &J) -> bool {
    let Some(p) = pattern.as_str() else { return false };
    if !jsonschema_regex::is_valid_ecma_regex(p) {
        return false;
    }
    let (mut class, mut chars) = (false, p.chars());
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next() {
                Some('p' | 'P') => return false,
                Some('b' | 'B') if !class => return false,
                _ => {}
            },
            '[' => class = true,
            ']' => class = false,
            _ => {}
        }
    }
    compile(&json!({"pattern": p})).is_some()
}

/// A value's JSON type, as `by_type` holds its verdicts.
fn json_type(v: &Js) -> usize {
    match v {
        Js::Undefined | Js::Null => 0,
        Js::Bool(_) => 1,
        Js::Num(_) => 2,
        Js::Str(_) => 3,
        Js::Json(raw) if raw.first() == Some(&b'[') => 4,
        Js::Json(_) => 5,
    }
}

/// A JSON value's type, as `json_type` numbers them.
fn kind_of(v: &J) -> usize {
    match v {
        J::Null => 0,
        J::Bool(_) => 1,
        J::Number(_) => 2,
        J::String(_) => 3,
        J::Array(_) => 4,
        J::Object(_) => 5,
    }
}

/// Columns compiled so far, by their schema's text: each field's schema is compiled once, however
/// many checks ask for it. Forgotten all at once past `MOST_COLUMNS`.
static COLUMNS: OnceLock<Mutex<HashMap<String, Arc<Column>>>> = OnceLock::new();
const MOST_COLUMNS: usize = 1024;

/// A field's column, compiled once.
pub(crate) fn column_of(field: &Field) -> Arc<Column> {
    let checked = field.pattern.as_ref().is_none_or(pattern_checked);
    let (schema, probes) = schema_of(field, checked);
    // A field whose pattern is left out isn't one without a pattern.
    let key = if checked { schema.to_string() } else { format!("{schema} without its pattern") };
    let columns = COLUMNS.get_or_init(Default::default);
    if let Some(c) = columns.lock().ok().and_then(|c| c.get(&key).cloned()) {
        return c;
    }
    // Every schema made here compiles; were one not to, no value of it would be found wrong.
    let validator = compile(&schema).unwrap_or_else(|| compile(&json!({})).expect("the empty schema compiles"));
    let type_only = probes.len() == 1
        && match schema.as_object() {
            Some(o) if o.is_empty() => true,
            Some(o) if o.len() == 1 => matches!(o.get("type").and_then(J::as_str), Some("string" | "number" | "boolean" | "array" | "object")),
            // A date's or a datetime's pattern says less than whether it's a real day, which is asked
            // beside it (`own_type_matches`): text it doesn't take is never a real day
            // (the_value_patterns_say_what_the_encodings_do), so the text is asked only that.
            _ => matches!(field.ty.as_str(), "date" | "datetime") && !field.relation_many,
        };
    let by_type = type_only.then(|| {
        let mut by = [J::Null, J::Bool(true), json!(0.5), json!("x"), json!([]), json!({})].map(|v| validator.is_valid(&v));
        by[3] |= matches!(field.ty.as_str(), "date" | "datetime");
        by
    });
    // A keyword asking only a value's JSON type is asked once of each, as `by_type` is.
    let probes = probes
        .into_iter()
        .filter_map(|(s, p)| {
            let v = compile(&s)?;
            let simple = matches!(s.as_object(), Some(o) if o.len() == 1 && matches!(o.get("type").and_then(J::as_str), Some("string" | "number" | "boolean" | "array" | "object")));
            let by = simple.then(|| [J::Null, J::Bool(true), json!(0.5), json!("x"), json!([]), json!({})].map(|x| v.is_valid(&x)));
            Some((p, v, by))
        })
        .collect::<Vec<_>>();
    let whole_first = probes.iter().filter(|(_, _, by)| by.is_none()).count() > 1;
    let column = Arc::new(Column { validator, probes, whole_first, by_type, pattern_unchecked: !checked });
    if let Ok(mut c) = columns.lock() {
        if c.len() >= MOST_COLUMNS {
            c.clear();
        }
        c.insert(key, column.clone());
    }
    column
}

/// What the validator found wrong with a filled value, by problem.
#[derive(Default)]
pub(crate) struct Failed {
    pub(crate) ty: bool,
    pub(crate) required: bool,
    /// The choices not among the field's: an item's place in a list, or NONE for the value itself.
    pub(crate) choices: Vec<u32>,
    pub(crate) bounds: [bool; 4],
    pub(crate) min_length: bool,
    pub(crate) max_length: bool,
    pub(crate) pattern: bool,
    pub(crate) max_items: bool,
}

/// A cell as a JSON value, for the validator.
fn json_of(v: &Js) -> J {
    match v {
        Js::Undefined | Js::Null => J::Null,
        Js::Bool(b) => J::Bool(*b),
        Js::Num(n) => serde_json::Number::from_f64(*n).map_or(J::Null, J::Number),
        Js::Str(s) => J::String(s.to_string()),
        Js::Json(raw) => serde_json::from_slice(raw).unwrap_or(J::Null),
    }
}

thread_local! {
    /// Text being checked: one string, written over, rather than one made for each value.
    static TEXT: RefCell<J> = const { RefCell::new(J::String(String::new())) };
}

/// `f` of a cell as a JSON value.
fn with_json<R>(v: &Js, f: impl FnOnce(&J) -> R) -> R {
    match v {
        Js::Str(s) => TEXT.with(|text| {
            let mut text = text.borrow_mut();
            if let J::String(t) = &mut *text {
                t.clear();
                t.push_str(s);
            }
            f(&text)
        }),
        _ => f(&json_of(v)),
    }
}

impl Column {
    /// What's wrong with a filled value `v`, as the validator says it: a value it doesn't take is
    /// asked of each keyword by itself, each keyword being its problem.
    pub(crate) fn check(&self, v: &Js) -> Failed {
        let mut out = Failed::default();
        if let Some(by) = self.by_type {
            out.ty = !by[json_type(v)];
            return out;
        }
        with_json(v, |value| {
            if self.whole_first && self.validator.is_valid(value) {
                return;
            }
            for (probe, validator, by_type) in &self.probes {
                if let (Probe::Choices, J::Array(items)) = (probe, value) {
                    out.choices.extend(items.iter().enumerate().filter(|(_, item)| !validator.is_valid(item)).map(|(i, _)| i as u32));
                    continue;
                }
                if by_type.map_or_else(|| validator.is_valid(value), |by| by[kind_of(value)]) {
                    continue;
                }
                match probe {
                    // Nothing else is said of a value of the wrong type, or of a required list that's empty.
                    Probe::Type => {
                        out.ty = true;
                        break;
                    }
                    Probe::Required => {
                        out.required = true;
                        break;
                    }
                    Probe::Choice => out.choices.push(NONE),
                    Probe::Choices => {}
                    Probe::Bound(i) => out.bounds[*i] = true,
                    Probe::MinLength => out.min_length = true,
                    Probe::MaxLength => out.max_length = true,
                    Probe::Pattern => out.pattern = true,
                    Probe::MaxItems => out.max_items = true,
                }
            }
        });
        out
    }
}

/// What JSON Schema can't say of a value its type's schema takes: a date or datetime being a real
/// day, and GeoJSON kept as text being GeoJSON (SPEC section 9).
pub(crate) fn own_type_matches(ty: &str, v: &Js) -> bool {
    match (ty, v) {
        ("date", Js::Str(s)) => is_date(s),
        ("datetime", Js::Str(s)) => is_date_time(s),
        ("geojson", Js::Str(s)) => is_geojson_text(s),
        _ => true,
    }
}

// --- The operations --------------------------------------------------------------------------------

/// A field as it's asked about here: `choices` beside it, as table-core sends a schema's.
fn field(f: &J) -> Result<Field, String> {
    let choices = f.get("choices").and_then(J::as_array).map(|x| x.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    field_of(f, choices).ok_or_else(|| "a field's length constraint isn't a number".to_string())
}

/// A value's problems in `field`, each said to `each` as its code and its details' JSON.
fn said(field: &Field, v: &J, each: &mut impl FnMut(&str, &str)) {
    // Only a list or an object is read as its text.
    let mut raw = String::new();
    if matches!(v, J::Array(_) | J::Object(_)) {
        write_js(&mut raw, v);
    }
    let cell = || crate::forms::js(v, &raw);
    let mut out = String::new();
    value_problems(field, &cell(), &mut |code: Code, item| {
        out.clear();
        out.push('{');
        let mut first = true;
        value_details(code, field, item, &cell, &mut |k, json| {
            if !first {
                out.push(',');
            }
            first = false;
            workspace_edn::formula::json_string(&mut out, k);
            out.push(':');
            out.push_str(json);
        });
        out.push('}');
        each(code.name(), &out);
    });
}

/// What a value of `field` can be, by its JSON kind (empty, a boolean, a number, text, a list, an
/// object), when that's all that's asked of it: a caller holding many values asks only those of a kind
/// it can't be. None when more is asked (choices, bounds, lengths, a pattern, a real day).
fn kinds(field: &Field) -> Option<[bool; 6]> {
    if field.computed || matches!(field.ty.as_str(), "date" | "datetime" | "geojson") || field.bounds.iter().any(Option::is_some) {
        return None;
    }
    let by = field.column().by_type?;
    Some([!field.required, by[1], by[2], by[3], by[4], by[5]])
}

/// The values operation `op`, or None when it isn't one.
pub fn call(op: &str, input: &J) -> Option<Result<String, String>> {
    let fields = || -> Result<Vec<Field>, String> { input.get("schema").and_then(|s| s.get("fields")).and_then(J::as_array).ok_or("the input needs \"schema\" with its \"fields\"")?.iter().map(field).collect() };
    Some(match op {
        "values.check" => (|| {
            let f = field(input.get("field").ok_or("the input needs \"field\"")?)?;
            let mut out = String::from("[");
            said(&f, input.get("value").unwrap_or(&J::Null), &mut |code, details| {
                if out.len() > 1 {
                    out.push(',');
                }
                out.push_str("{\"code\":\"");
                out.push_str(code);
                out.push_str("\",\"details\":");
                out.push_str(details);
                out.push('}');
            });
            out.push(']');
            Ok(out)
        })(),
        "values.kinds" => fields().map(|fields| J::from(fields.iter().map(|f| kinds(f).map_or(J::Null, |k| J::from(k.to_vec()))).collect::<Vec<_>>()).to_string()),
        "values.columns" => (|| {
            let fields = fields()?;
            let columns = input.get("columns").and_then(J::as_array).ok_or("the input needs \"columns\"")?;
            // Each different problem said once (`[field, code, details]`), and each row's by its place.
            let (mut said_at, mut out_said) = (HashMap::<String, u32>::new(), String::from("{\"said\":["));
            let mut found: Vec<(u64, u32, u32)> = Vec::new();
            let mut one = String::new();
            for (i, (f, column)) in fields.iter().zip(columns).enumerate() {
                // A computed field's value isn't checked: writers drop it.
                if f.computed {
                    continue;
                }
                let values = column.get("values").and_then(J::as_array).ok_or("a column needs \"values\"")?;
                let rows = column.get("rows").and_then(J::as_array);
                for (k, v) in values.iter().enumerate() {
                    let row = match rows {
                        Some(rows) => rows.get(k).and_then(J::as_u64).ok_or("a column's \"rows\" are its values' places")?,
                        None => k as u64,
                    };
                    said(f, v, &mut |code, details| {
                        one.clear();
                        one.push('[');
                        one.push_str(&i.to_string());
                        one.push_str(",\"");
                        one.push_str(code);
                        one.push_str("\",");
                        one.push_str(details);
                        one.push(']');
                        let at = match said_at.get(one.as_str()) {
                            Some(&at) => at,
                            None => {
                                let at = said_at.len() as u32;
                                if at > 0 {
                                    out_said.push(',');
                                }
                                out_said.push_str(&one);
                                said_at.insert(one.clone(), at);
                                at
                            }
                        };
                        found.push((row, i as u32, at));
                    });
                }
            }
            // Each row's in the fields' order; a value's own in the order they were found.
            found.sort_by_key(|&(row, i, _)| (row, i));
            let mut out = out_said;
            out.reserve(found.len() * 12 + 16);
            out.push_str("],\"found\":[");
            for (n, (row, _, at)) in found.iter().enumerate() {
                if n > 0 {
                    out.push(',');
                }
                out.push_str(&row.to_string());
                out.push(',');
                out.push_str(&at.to_string());
            }
            out.push_str("]}");
            Ok(out)
        })(),
        "values.unchecked" => fields().map(|fields| {
            let names: Vec<J> = fields.iter().filter(|f| !f.computed && f.column().pattern_unchecked).map(|f| J::from(f.name.as_str())).collect();
            J::from(names).to_string()
        }),
        "values.schema" => field(input.get("field").unwrap_or(&J::Null)).map(|f| schema_of(&f, true).0.to_string()),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encoding::{is_duration, is_time, is_year_month};

    fn problems(field: J, value: J) -> Vec<String> {
        let found = call("values.check", &json!({"field": field, "value": value})).unwrap().unwrap();
        serde_json::from_str::<Vec<J>>(&found).unwrap().iter().map(|p| p["code"].as_str().unwrap().to_string()).collect()
    }

    #[test]
    fn each_keyword_is_its_problem_in_the_order_valueproblems_gives() {
        let f = json!({"name": "n", "type": "number", "constraints": {"minimum": 5, "exclusiveMaximum": 3}});
        assert_eq!(problems(f.clone(), json!(4)), ["value.minimum", "value.exclusive-maximum"]);
        assert_eq!(problems(f, json!("4")), ["value.type"]);
        let tags = json!({"name": "t", "type": "array", "choices": ["a", "b"], "constraints": {"required": true}});
        assert_eq!(problems(tags.clone(), json!(["x", "a", "y"])), ["value.choice", "value.choice"]);
        assert_eq!(problems(tags.clone(), json!([])), ["value.required"]);
        assert_eq!(problems(tags, json!(null)), ["value.required"]);
        let s = json!({"name": "s", "type": "string", "constraints": {"minLength": 3, "maxLength": 2, "pattern": "^[a-z]+$"}});
        assert_eq!(problems(s, json!("A")), ["value.min-length", "value.pattern"]);
        let i = json!({"name": "i", "type": "integer"});
        assert_eq!(problems(i.clone(), json!(9_007_199_254_740_992.0)), ["value.type"]);
        assert_eq!(problems(i, json!(4.0)), Vec::<String>::new());
        let many = json!({"name": "m", "relation": {"table": "x", "cardinality": "many"}, "constraints": {"required": true}});
        assert_eq!(problems(many.clone(), json!([])), ["value.required"]);
        assert_eq!(problems(many, json!(["a", 1])), ["value.type"]);
    }

    #[test]
    fn lengths_count_characters_as_json_schema_does() {
        let f = json!({"name": "s", "type": "string", "constraints": {"maxLength": 2}});
        assert!(problems(f.clone(), json!("😀😀")).is_empty());
        assert_eq!(problems(f, json!("😀😀😀")), ["value.max-length"]);
    }

    #[test]
    fn what_json_schema_cant_say_is_still_found() {
        assert_eq!(problems(json!({"name": "d", "type": "date"}), json!("2026-02-30")), ["value.type"]);
        assert_eq!(problems(json!({"name": "d", "type": "date", "constraints": {"maximum": "2026-01-01"}}), json!("2026-02-01")), ["value.maximum"]);
        assert_eq!(problems(json!({"name": "g", "type": "geojson"}), json!("{\"type\":\"Point\"}")), Vec::<String>::new());
        assert_eq!(problems(json!({"name": "g", "type": "geojson"}), json!("not json")), ["value.type"]);
    }

    #[test]
    fn a_pattern_is_read_as_javascript_reads_it_or_not_checked() {
        for (p, yes, no) in [
            (r"^\d+$", "123", "١٢٣"),
            (r"^\w+$", "ab_1", "é"),
            (r"^\s$", "\u{a0}", "x"),
            (r"^.$", "😀", "\n"),
            (r"^.$", "a", "\u{2028}"),
            (r"b", "abc", "ac"),
            (r"^[^a]$", "😀", "a"),
            (r"^(?<y>\d{4})-\d{2}$", "2026-12", "26-12"),
            (r"^a+?b$", "aab", "ba"),
            (r"^é$", "é", "e"),
            (r"^[\-a]$", "-", "b"),
        ] {
            let f = json!({"name": "s", "type": "string", "constraints": {"pattern": p}});
            assert!(problems(f.clone(), json!(yes)).is_empty(), "{p} {yes}");
            assert_eq!(problems(f, json!(no)), ["value.pattern"], "{p} {no}");
        }
        for p in [r"a(?=b)", r"^(?=.*[0-9])[a-z0-9]{4}$", r"^(?=a)a$", r"(a)\1", r"\bword", r"^\p{L}+$", r"(?<=a)b", "(", "[^]", "(?i)a"] {
            let f = super::field(&json!({"name": "s", "type": "string", "constraints": {"pattern": p}})).unwrap();
            assert!(f.column().pattern_unchecked, "{p}");
            assert!(problems(json!({"name": "s", "type": "string", "constraints": {"pattern": p}}), json!("zzz")).is_empty(), "{p}");
        }
        // A hostile pattern costs no more than any other: the engine is linear in the text.
        let f = json!({"name": "s", "type": "string", "constraints": {"pattern": "^(a+)+$"}});
        assert_eq!(problems(f, J::String(format!("{}!", "a".repeat(5000)))), ["value.pattern"]);
    }

    #[test]
    fn the_value_patterns_say_what_the_encodings_do() {
        // Every short text of the characters these encodings are written in.
        let alphabet = ['0', '1', '2', '3', '6', '9', '-', ':', '.', ',', 'T', 'Z', '+', 'P', 'Y', 'M', 'W', 'D', 'H', 'S'];
        type Says = fn(&str) -> bool;
        let validators: Vec<(&str, Validator, Says)> = [("time", is_time as Says), ("yearmonth", is_year_month), ("duration", is_duration), ("date", is_date), ("datetime", is_date_time)]
            .into_iter()
            .map(|(t, f)| (t, compile(&type_schema(t)).unwrap(), f))
            .collect();
        let mut seed: u64 = 0x964;
        for _ in 0..200_000 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let len = (seed >> 60) as usize + 1;
            let mut s = String::new();
            let mut x = seed;
            for _ in 0..len {
                x = x.wrapping_mul(6364136223846793005).wrapping_add(1);
                s.push(alphabet[(x >> 59) as usize % alphabet.len()]);
            }
            for (t, v, f) in &validators {
                // A date's and a datetime's real day are the encoding's own: the pattern can only be wider.
                let ok = v.is_valid(&J::String(s.clone()));
                if matches!(*t, "date" | "datetime") {
                    assert!(ok || !f(&s), "{t} {s}");
                } else {
                    assert_eq!(ok, f(&s), "{t} {s}");
                }
            }
        }
        for (t, s) in [("duration", "P1Y2M3W4DT5H6M7.5S"), ("duration", "PT1H"), ("duration", "P1,5D"), ("time", "23:59:60.25"), ("datetime", "2026-04-01t09:30:00z")] {
            assert!(validators.iter().find(|v| v.0 == t).unwrap().1.is_valid(&J::from(s)), "{t} {s}");
        }
        for s in ["P", "PT", "P1DT", "P1H", "PT1D", "1D"] {
            assert!(!validators[2].1.is_valid(&J::from(s)), "{s}");
        }
    }

    #[test]
    fn every_rows_conformance_case_is_valid_or_not_as_it_says() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../conformance/json-schema/rows.cases.json");
        let cases: J = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let mut n = 0;
        for t in cases["tables"].as_array().unwrap() {
            let fields: Vec<Field> = t["schema"]["fields"].as_array().unwrap().iter().map(|f| {
                let mut f = f.clone();
                // As table-core sends a schema: each field's choices beside it.
                let choices = f.get("categories").or_else(|| f.get("constraints").and_then(|c| c.get("enum"))).and_then(J::as_array).map(|c| c.iter().filter_map(|c| c.as_str().or_else(|| c.get("value").and_then(J::as_str))).map(J::from).collect::<Vec<_>>()).unwrap_or_default();
                f["choices"] = choices.into();
                super::field(&f).unwrap()
            }).collect();
            for c in t["cases"].as_array().unwrap() {
                let row = &c["row"];
                let id = matches!(row.get("id"), Some(J::String(s)) if !s.is_empty());
                let mut valid = id;
                for f in fields.iter().filter(|f| !f.computed) {
                    assert!(!f.column().pattern_unchecked, "{}", f.name);
                    let v = row.get(&f.name).unwrap_or(&J::Null);
                    let mut raw = String::new();
                    write_js(&mut raw, v);
                    value_problems(f, &crate::forms::js(v, &raw), &mut |_, _| valid = false);
                }
                assert_eq!(valid, c["valid"].as_bool().unwrap(), "{}: {}", t["description"], c["description"]);
                n += 1;
            }
        }
        assert!(n > 80, "only {n} cases");
    }

    #[test]
    fn many_rows_are_asked_a_column_at_a_time() {
        let schema = json!({"fields": [
            {"name": "title", "type": "string", "constraints": {"required": true}},
            {"name": "stage", "type": "string", "choices": ["lead", "won"]},
            {"name": "n", "type": "number", "constraints": {"maximum": 5}},
            {"name": "made", "type": "date"},
        ]});
        // Only what the title's JSON kind says of it; the rest ask more.
        let kinds: J = serde_json::from_str(&call("values.kinds", &json!({"schema": schema})).unwrap().unwrap()).unwrap();
        assert_eq!(kinds, json!([[false, false, false, true, false, false], null, null, null]));
        let columns = json!([
            {"rows": [1], "values": [7]},
            {"values": ["lead", "lost", "won"]},
            {"values": [9, 1, 6]},
            {"values": ["2026-02-30", null, "2026-02-28"]},
        ]);
        let answer: J = serde_json::from_str(&call("values.columns", &json!({"schema": schema, "columns": columns})).unwrap().unwrap()).unwrap();
        let said: Vec<(u64, String)> = answer["found"].as_array().unwrap().chunks(2).map(|f| {
            let p = &answer["said"][f[1].as_u64().unwrap() as usize];
            (f[0].as_u64().unwrap(), format!("{} {}", schema["fields"][p[0].as_u64().unwrap() as usize]["name"].as_str().unwrap(), p[1].as_str().unwrap()))
        }).collect();
        // Row by row, each row's in the fields' order; the same problem said once.
        assert_eq!(said, [(0, "n value.maximum"), (0, "made value.type"), (1, "title value.type"), (1, "stage value.choice"), (2, "n value.maximum")].map(|(r, p)| (r, p.to_string())));
        assert_eq!(answer["said"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn a_schema_is_compiled_once() {
        let f = super::field(&json!({"name": "s", "type": "string", "choices": ["a"]})).unwrap();
        let g = super::field(&json!({"name": "t", "type": "string", "choices": ["a"]})).unwrap();
        assert!(std::ptr::eq(f.column(), g.column()));
    }
}
