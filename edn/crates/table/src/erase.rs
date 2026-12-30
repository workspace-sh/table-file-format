//! What was erased from a held table (SPEC section 15), as table-core's `erase.ts` asks of it: its
//! rows, the lines kept to write back, and every step it could undo or redo.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value as J};

use crate::edit::{apply_carrying, render, values, Carried, AFTER_ERASING};
use crate::rows::Rows;

/// Erasures, ready to ask of a row.
pub struct Erased {
    rows: HashSet<String>,
    /// By row, then by the field's id: the erasures a value there has to name.
    fields: HashMap<String, HashMap<String, Vec<String>>>,
    /// Each field's id, by its name.
    ids: HashMap<String, String>,
}

fn text(v: &J, key: &str) -> Result<String, String> {
    v.get(key).and_then(J::as_str).map(str::to_string).ok_or_else(|| format!("an erasure needs \"{key}\", as text"))
}

impl Erased {
    /// `erased` as `erased.ndjson` has them, those `which` says yes to; `fields`, each with its `id` and `name`.
    pub fn new(input: &J, which: impl Fn(&str) -> bool) -> Result<Erased, String> {
        let mut out = Erased { rows: HashSet::new(), fields: HashMap::new(), ids: HashMap::new() };
        for e in input.get("erased").and_then(J::as_array).ok_or("the input needs \"erased\", a list")? {
            let (id, row) = (text(e, "id")?, text(e, "row")?);
            if !which(&id) {
                continue;
            }
            match e.get("field").and_then(J::as_str) {
                None => {
                    out.rows.insert(row);
                }
                Some(f) => out.fields.entry(row).or_default().entry(f.to_string()).or_default().push(id),
            }
        }
        for f in input.get("fields").and_then(J::as_array).ok_or("the input needs \"fields\", each with its id and name")? {
            out.ids.insert(text(f, "name")?, text(f, "id")?);
        }
        Ok(out)
    }

    fn has(&self, row: &str) -> bool {
        self.rows.contains(row) || self.fields.contains_key(row)
    }

    /// Whether a value of a row's field stands, naming the erasures `after`. In a row with an erased
    /// field, a name the table hasn't may be that field's before it was renamed.
    fn stands(&self, row: &str, field: &str, after: Option<&J>) -> bool {
        if self.rows.contains(row) {
            return false;
        }
        let Some(mine) = self.fields.get(row) else { return true };
        let Some(id) = self.ids.get(field) else { return false };
        let seen: HashSet<&str> = after.and_then(J::as_array).into_iter().flatten().filter_map(J::as_str).collect();
        mine.get(id).is_none_or(|names| names.iter().all(|n| seen.contains(n.as_str())))
    }

    /// A row's keys whose values were erased.
    fn gone_of(&self, row: &str, values: &Map<String, J>) -> Vec<String> {
        values.keys().filter(|k| *k != "id" && *k != AFTER_ERASING && !self.stands(row, k, values.get(AFTER_ERASING))).cloned().collect()
    }

    /// Whether a line nobody could read names a row something was erased of: whole, so `p1` isn't in `p10`.
    fn named_in(&self, line: &str) -> bool {
        let part = |c: char| c.is_alphanumeric() || c == '_' || c == '-';
        self.rows.iter().chain(self.fields.keys()).any(|id| {
            line.match_indices(id.as_str()).any(|(at, _)| !line[..at].chars().next_back().is_some_and(part) && !line[at + id.len()..].chars().next().is_some_and(part))
        })
    }

    /// A slot's row without its erased values: the slot itself, or a new one holding it.
    fn slot(&self, rows: &mut Rows, slot: usize) -> Result<usize, String> {
        let row = rows.slot_id(slot);
        if !self.fields.contains_key(&row) {
            return Ok(slot);
        }
        let mut target = values(rows, slot)?;
        let gone = self.gone_of(&row, &target);
        if gone.is_empty() {
            return Ok(slot);
        }
        for k in &gone {
            target.shift_remove(k);
        }
        let line = render(rows.origin_line(slot), &target);
        let origin = rows.origin_of(slot);
        rows.push_line(&line, Some(origin))
    }

    fn cells(&self, row: &str, cells: &[J]) -> Vec<J> {
        cells.iter().filter(|c| c.get("field").and_then(J::as_str).is_some_and(|f| self.stands(row, f, c.get(AFTER_ERASING)))).cloned().collect()
    }

    /// A step's changes, without what would put back something erased.
    pub fn step(&self, rows: &mut Rows, changes: &[J]) -> Result<Vec<J>, String> {
        let mut out = Vec::with_capacity(changes.len());
        for c in changes {
            let row = c.get("row").and_then(J::as_str).unwrap_or_default().to_string();
            if self.rows.contains(&row) {
                continue;
            }
            if !self.has(&row) {
                out.push(c.clone());
                continue;
            }
            // A value kept to put back was there before the erasure, whatever it named.
            if let Some(field) = c.get("field").and_then(J::as_str) {
                if field != AFTER_ERASING && !self.stands(&row, field, None) {
                    continue;
                }
            }
            let mut c = c.clone();
            if let Some(slot) = c.get("slot").and_then(J::as_u64) {
                c["slot"] = self.slot(rows, slot as usize)?.into();
            }
            if let Some(cells) = c.get("cells").and_then(J::as_array) {
                c["cells"] = self.cells(&row, cells).into();
            }
            out.push(c);
        }
        Ok(out)
    }

    /// The rows a batch under way took out, without what was erased: it can bring back only what's left.
    pub fn carried(&self, rows: &mut Rows, carried: &mut Carried) -> Result<(), String> {
        carried.retain(|id, _| !self.rows.contains(id));
        for (id, gone) in carried.iter_mut().filter(|(id, _)| self.fields.contains_key(*id)) {
            gone.slot = self.slot(rows, gone.slot)?;
            gone.cells = self.cells(id, &gone.cells);
        }
        Ok(())
    }

    /// The table's rows, and the lines it keeps, without what was erased. Whether anything was.
    pub fn rows(&self, rows: &mut Rows) -> Result<bool, String> {
        let mut changes = Vec::new();
        for id in self.rows.iter().chain(self.fields.keys()) {
            let Some(slot) = rows.slot_of(id) else { continue };
            if self.rows.contains(id) {
                changes.push(json!({ "op": "delete", "row": id }));
                continue;
            }
            for k in self.gone_of(id, &values(rows, slot)?) {
                changes.push(json!({ "op": "set", "row": id, "field": k }));
            }
        }
        let mut changed = !changes.is_empty();
        if changed {
            apply_carrying(rows, &json!({ "changes": changes }), &mut Carried::new())?;
        }
        // Not even known as a row that was taken out: one given again with its id is no put-back.
        for id in &self.rows {
            rows.forget_gone(id);
        }
        // A line that can't be read and names an erased row goes; another copy of a row, as a line
        // kept aside, is kept without what was erased.
        changed |= rows.keep_lines(|line| {
            let row = serde_json::from_str::<J>(line).ok().and_then(|v| v.as_object().cloned());
            let id = row.as_ref().and_then(|m| m.get("id")).and_then(J::as_str).filter(|id| !id.is_empty()).map(str::to_string);
            match (row, id) {
                (Some(_), Some(id)) if self.rows.contains(&id) => None,
                (Some(mut m), Some(id)) => {
                    let gone = self.gone_of(&id, &m);
                    if gone.is_empty() {
                        return Some(None);
                    }
                    for k in &gone {
                        m.shift_remove(k);
                    }
                    Some(Some(crate::edit::json(&J::Object(m))))
                }
                _ if self.named_in(line) => None,
                _ => Some(None),
            }
        })?;
        Ok(changed)
    }
}

#[cfg(test)]
mod tests {
    use crate::{call, call_bytes, window};
    use serde_json::{json, Value as J};

    fn ask(op: &str, input: J) -> J {
        let answer: J = serde_json::from_str(&call(op, &input.to_string())).unwrap();
        assert!(answer.get("error").is_none(), "{op}: {answer}");
        answer["value"].clone()
    }

    fn held(lines: &[&str]) -> J {
        let h = ask("rows.new", json!({ "fields": ["name", "phone"] }));
        call_bytes("rows.read", &json!({ "handle": h, "file": "rows/0001.ndjson" }).to_string(), lines.join("\n").as_bytes());
        h
    }

    /// Everything the table would write to its rows files.
    fn files(h: &J) -> String {
        window("rows.files", &json!({ "handle": h, "names": ["0001.ndjson"] }).to_string()).unwrap().texts
    }

    fn erase(h: &J, erased: J) -> J {
        ask("rows.erase", json!({ "handle": h, "erased": erased, "fields": [{ "id": "f1", "name": "name" }, { "id": "f2", "name": "phone" }] }))
    }

    #[test]
    fn an_erased_row_isnt_undone_redone_or_written_back() {
        let h = held(&[r#"{"id":"a","name":"Marigold"}"#, r#"{"id":"b","name":"Bo"}"#, r#"{"id":"a","name":"Marigold copy"}"#, r#"{"id":"a","name":"Marigold cut"#]);
        ask("rows.apply", json!({ "handle": h, "changes": [{ "op": "set", "row": "a", "field": "name", "to": "Marigold two" }] }));
        ask("rows.apply", json!({ "handle": h, "changes": [{ "op": "set", "row": "b", "field": "name", "to": "Bea" }, { "op": "delete", "row": "a" }] }));
        let dropped = erase(&h, json!([{ "id": "e1", "row": "a" }]));
        // The step that only changed the erased row went; the other undoes what's left of it.
        assert_eq!(dropped, json!({ "dropped": [1] }));
        ask("rows.undo", json!({ "handle": h }));
        assert_eq!(files(&h), "0001.ndjson{\"id\":\"b\",\"name\":\"Bo\"}\n");
        assert_eq!(ask("rows.undo", json!({ "handle": h })), J::Null);
        ask("rows.redo", json!({ "handle": h }));
        assert!(!files(&h).contains("Marigold"));
        ask("rows.free", json!({ "handle": h }));
    }

    #[test]
    fn an_erased_field_isnt_undone_and_a_value_written_after_it_is() {
        let h = held(&[r#"{"id":"a","name":"Ada","phone":"555 0100"}"#, r#"{"id":"a","name":"Ada B","phone":"555 0101"}"#]);
        ask("rows.apply", json!({ "handle": h, "changes": [{ "op": "set", "row": "a", "field": "phone", "to": "555 0102" }] }));
        ask("rows.apply", json!({ "handle": h, "changes": [{ "op": "delete", "row": "a" }] }));
        let erased = json!([{ "id": "e1", "row": "a", "field": "f2" }]);
        assert_eq!(erase(&h, erased.clone()), json!({ "dropped": [1] }));
        ask("rows.undo", json!({ "handle": h }));
        assert_eq!(files(&h), "0001.ndjson{\"id\":\"a\",\"name\":\"Ada\"}\n{\"id\":\"a\",\"name\":\"Ada B\"}\n");
        // A new value names the erasure, and saying the erasure again leaves it and its undo alone.
        for to in ["555 0200", "555 0201"] {
            ask("rows.apply", json!({ "handle": h, "changes": [{ "op": "set", "row": "a", "field": "phone", "to": to }, { "op": "set", "row": "a", "field": "erased.after", "to": ["e1"] }] }));
        }
        assert_eq!(erase(&h, erased), json!({ "dropped": [] }));
        ask("rows.undo", json!({ "handle": h }));
        assert!(files(&h).contains("555 0200") && !files(&h).contains("555 010"));
        ask("rows.free", json!({ "handle": h }));
    }
}
