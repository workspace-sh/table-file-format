//! A value checked against its field's JSON Schema (table-file-format#964): what table-core's
//! `rowJsonSchema()` asks of a filled value of it, asked here keyword by keyword, each keyword a
//! problem code (`maxLength` is `value.max-length`), in the order and with the details table-core's
//! `valueProblems` gives. The conformance suite's rows cases run through Ajv and through the engine,
//! and both agree with every case.
//!
//! The keywords are few and plain: a value's JSON type (with the value encodings' patterns, which the
//! encodings' own checks match: `the_value_patterns_say_what_the_encodings_do`), `enum`, a number's
//! bounds, `minLength` and `maxLength` in characters (Unicode code points), `pattern`, `minItems` on a
//! required multi-select and `maxItems`. Lengths and a pattern hold any value that's text, whatever
//! its field's type. What JSON Schema can't say is asked beside them (SPEC section 9): whether a value
//! is empty (absent, null or ""), a date or datetime being a real day, bounds on dates, datetimes,
//! times and year-months (compared as values of those types), and `geojson` kept as text being
//! GeoJSON. Unique values and keys compare rows, and are `problems.rs`'s.
//!
//! `pattern` is ECMA-262 with the `u` flag, written out for a linear-time engine (`pattern.rs`). A
//! pattern it can't write exactly isn't guessed at: its field is one whose pattern isn't checked
//! (`pattern_unchecked`).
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

use std::collections::HashMap;
use std::sync::Arc;

use regex_lite::Regex;
use serde_json::Value as J;

use crate::pattern::compiled;
use crate::problems::{field_of, value_details, value_problems, write_js, Code, Field};

/// What's compiled of a field: its pattern.
pub(crate) struct Column {
    /// Its pattern, compiled once for every field and check that asks for it.
    pub(crate) pattern: Option<Arc<Regex>>,
    /// Its pattern can't be read as JavaScript reads it, and isn't checked.
    pub(crate) pattern_unchecked: bool,
}

/// A field's column.
pub(crate) fn column_of(field: &Field) -> Column {
    let pattern = field.pattern.as_ref().and_then(|p| compiled(p.as_str()?));
    Column { pattern_unchecked: field.pattern.is_some() && pattern.is_none(), pattern }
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
    let more = field.computed
        || field.relation_many
        || !field.choices.is_empty()
        || field.bounds.iter().any(Option::is_some)
        || field.min_length.is_some()
        || field.max_length.is_some()
        || field.max_items.is_some()
        || field.column().pattern.is_some();
    if more {
        return None;
    }
    // Null, a boolean, a number, text, a list, an object.
    let by = match field.ty.as_str() {
        "string" => [false, false, false, true, false, false],
        "number" => [false, false, true, false, false, false],
        "boolean" => [false, true, false, false, false, false],
        "array" => [false, false, false, false, true, false],
        "object" => [false, false, false, false, false, true],
        // Integers, the value encodings and the geographic types ask more than their kind.
        "integer" | "year" | "date" | "datetime" | "time" | "yearmonth" | "duration" | "geopoint" | "geojson" => return None,
        _ => [true; 6],
    };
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
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use crate::encoding::{is_date, is_date_time, is_duration, is_time, is_year_month};

    /// The value encodings' patterns (SPEC section 2), as table-core's `VALUE_PATTERNS` and
    /// schema/schema.schema.json write them. None has a lookaround, so the linear-time engine reads all.
    const VALUE_PATTERNS: [(&str, &str); 5] = [
        ("date", "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$"),
        ("datetime", "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])[Tt]([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?([Zz]|[+-]([01][0-9]|2[0-3]):[0-5][0-9])?$"),
        ("time", "^([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\\.[0-9]+)?$"),
        ("yearmonth", "^[0-9]{4}-(0[1-9]|1[0-2])$"),
        (
            "duration",
            "^P(([0-9]+([.,][0-9]+)?Y([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?W)?([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?W)?([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?W([0-9]+([.,][0-9]+)?D)?|[0-9]+([.,][0-9]+)?D)(T([0-9]+([.,][0-9]+)?H([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?S))?|T([0-9]+([.,][0-9]+)?H([0-9]+([.,][0-9]+)?M)?([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?M([0-9]+([.,][0-9]+)?S)?|[0-9]+([.,][0-9]+)?S))$",
        ),
    ];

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
    fn a_pattern_holds_text_or_isnt_checked() {
        let f = json!({"name": "s", "type": "string", "constraints": {"pattern": "^\\d+$"}});
        assert!(problems(f.clone(), json!("123")).is_empty());
        assert_eq!(problems(f, json!("١٢٣")), ["value.pattern"]);
        // On a field of another type, a value that's text; a number isn't.
        let any = json!({"name": "a", "type": "any", "constraints": {"pattern": "^a", "maxLength": 1}});
        assert_eq!(problems(any.clone(), json!("ba")), ["value.max-length", "value.pattern"]);
        assert!(problems(any, json!(12)).is_empty());
        for p in [r"a(?=b)", r"(a)\1", r"^\p{L}+$", "(", "(?i)a"] {
            let f = super::field(&json!({"name": "s", "type": "string", "constraints": {"pattern": p}})).unwrap();
            assert!(f.column().pattern_unchecked, "{p}");
            assert!(problems(json!({"name": "s", "type": "string", "constraints": {"pattern": p}}), json!("zzz")).is_empty(), "{p}");
        }
    }

    #[test]
    fn the_value_patterns_say_what_the_encodings_do() {
        // Every short text of the characters these encodings are written in.
        let alphabet = ['0', '1', '2', '3', '6', '9', '-', ':', '.', ',', 'T', 'Z', '+', 'P', 'Y', 'M', 'W', 'D', 'H', 'S'];
        type Says = fn(&str) -> bool;
        let validators: Vec<(&str, Arc<Regex>, Says)> = [("time", is_time as Says), ("yearmonth", is_year_month), ("duration", is_duration), ("date", is_date), ("datetime", is_date_time)]
            .into_iter()
            .map(|(t, f)| (t, compiled(VALUE_PATTERNS.iter().find(|p| p.0 == t).unwrap().1).unwrap(), f))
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
                let ok = v.is_match(&s);
                if matches!(*t, "date" | "datetime") {
                    assert!(ok || !f(&s), "{t} {s}");
                } else {
                    assert_eq!(ok, f(&s), "{t} {s}");
                }
            }
        }
        for (t, s) in [("duration", "P1Y2M3W4DT5H6M7.5S"), ("duration", "PT1H"), ("duration", "P1,5D"), ("time", "23:59:60.25"), ("datetime", "2026-04-01t09:30:00z")] {
            assert!(validators.iter().find(|v| v.0 == t).unwrap().1.is_match(s), "{t} {s}");
        }
        for s in ["P", "PT", "P1DT", "P1H", "PT1D", "1D"] {
            assert!(!validators[2].1.is_match(s), "{s}");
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
    fn a_pattern_is_compiled_once() {
        let f = super::field(&json!({"name": "s", "type": "string", "constraints": {"pattern": "^a"}})).unwrap();
        let g = super::field(&json!({"name": "t", "type": "date", "constraints": {"pattern": "^a"}})).unwrap();
        assert!(Arc::ptr_eq(f.column().pattern.as_ref().unwrap(), g.column().pattern.as_ref().unwrap()));
    }
}
