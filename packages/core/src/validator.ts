import type { CellFormula, Field, Row, TableSchema, ValidationError } from "./types.js";
import { cellFormulas } from "./cells.js";
import { call } from "./engine.js";
import { enumValues } from "./types.js";
import { isDate, isDateTime, isDuration, isGeoJSON, isGeopoint, isTime, isYearMonth } from "./encoding.js";

export function validate(schema: TableSchema, rows: Row[], cells?: CellFormula[]): ValidationError[] {
  const errors: ValidationError[] = [];
  // A cell with its own formula is checked as a computed field's is: not at all, and it's filled (SPEC section 9, D52).
  const own = cellFormulas(schema, rows, cells);
  const seenIds = new Set<string>();
  // Each row's values, asked of the engine at once (and kept for each row object).
  const values = rowValueProblems(schema, rows);
  const pkSeen = new Map<string, number>();
  // `unique` fields: each value held, and the first row that held it. Empty values don't count (SPEC section 2).
  const uniqueKeys = (schema.uniqueKeys ?? []).filter((k) => Array.isArray(k) && k.length > 0).map((fields) => ({ fields, seen: new Map<string, number>() }));
  const uniques = schema.fields.filter((f) => f.constraints?.unique && !f.computed).map((f) => ({ name: f.name, seen: new Map<string, number>() }));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    if (typeof row.id !== "string" || row.id.length === 0) {
      errors.push({ rowIndex: i, message: "row is missing system id" });
    } else if (seenIds.has(row.id)) {
      errors.push({ rowIndex: i, rowId: row.id, message: `duplicate system id: ${row.id}` });
    } else {
      seenIds.add(row.id);
    }

    for (const e of values[i]!) {
      if (own.get(row.id)?.has(e.field)) continue;
      errors.push({ rowIndex: i, rowId: row.id, field: e.field, message: e.message });
    }

    for (const u of uniques) {
      const value = row[u.name];
      if (value === undefined || value === null || value === "") continue;
      const key = JSON.stringify(value);
      const prior = u.seen.get(key);
      if (prior !== undefined) errors.push({ rowIndex: i, rowId: row.id, field: u.name, message: `${u.name} must be unique: row ${prior} has the same value` });
      else u.seen.set(key, i);
    }

    // uniqueKeys (D67): as primaryKey, but a row with any of the fields empty isn't checked.
    for (const k of uniqueKeys) {
      const values = k.fields.map((f) => row[f]);
      if (values.some((v) => v === undefined || v === null || v === "")) continue;
      const key = values.map((v) => JSON.stringify(v)).join("\u0000");
      const prior = k.seen.get(key);
      if (prior !== undefined) errors.push({ rowIndex: i, rowId: row.id, message: `unique key collision with row ${prior} on [${k.fields.join(", ")}]` });
      else k.seen.set(key, i);
    }

    if (schema.primaryKey && schema.primaryKey.length > 0) {
      const key = schema.primaryKey.map((f) => JSON.stringify(row[f])).join("\u0000");
      const prior = pkSeen.get(key);
      if (prior !== undefined) {
        errors.push({
          rowIndex: i,
          rowId: row.id,
          message: `primary key collision with row ${prior} on [${schema.primaryKey.join(", ")}]`,
        });
      } else {
        pkSeen.set(key, i);
      }
    }
  }

  // Two fields with one id (D62): a writer gives the second another, but as read it isn't valid.
  const fieldIds = new Set<string>();
  for (const f of schema.fields) {
    if (typeof f.id !== "string") continue;
    if (fieldIds.has(f.id)) errors.push({ rowIndex: -1, field: f.name, message: `field ${f.name} has the id ${f.id}, which another field has` });
    fieldIds.add(f.id);
  }

  // A line of cells/ for a row or field the table hasn't: kept by the writer, but not valid (SPEC section 9).
  const ids = new Set(rows.map((r) => r.id));
  const names = new Set(schema.fields.map((f) => f.name));
  for (const c of cells ?? []) {
    if (!ids.has(c.id)) errors.push({ rowIndex: -1, rowId: c.id, field: c.field, message: `cells/ has a formula for row ${c.id}, which isn't there` });
    else if (!names.has(c.field) || c.field === "id") errors.push({ rowIndex: -1, rowId: c.id, field: c.field, message: `cells/ has a formula for field ${c.field}, which isn't there` });
  }

  return errors;
}

/** Whether `field` can hold `value` by its type: what a cell's formula's result is checked against (D52). Constraints aren't asked. */
export function holds(field: Field, value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (field.relation?.cardinality === "many") return Array.isArray(value) && value.every((v) => typeof v === "string");
  return typeMatches(field.type, value);
}

/**
 * Each row's value problems, kept for the row object: a row is never changed in place (an edit
 * makes a new one), so an edit to one row of a million checks one row's fields, and the rest are
 * found again. The rows not yet checked are asked of the engine at once.
 */
const valueProblemMemo = new WeakMap<TableSchema, WeakMap<Row, RowValueProblem[]>>();
const NO_PROBLEMS: RowValueProblem[] = [];

/** A value problem of a row's, with its field's name. */
export interface RowValueProblem extends ValueProblem {
  field: string;
}

/**
 * The value problems of each row in `rows`, in the schema's fields' order: what `valueProblems`
 * says of each value but a computed field's, asked of the engine for all the rows at once, a column
 * at a time. Of a field that asks nothing of a value but its JSON kind, only values of a kind it
 * doesn't take are sent (`values.kinds`).
 */
export function rowValueProblems(schema: TableSchema, rows: readonly Row[]): RowValueProblem[][] {
  let memo = valueProblemMemo.get(schema);
  if (!memo) valueProblemMemo.set(schema, (memo = new WeakMap()));
  const asked: Row[] = [];
  const at: number[] = [];
  const out: RowValueProblem[][] = rows.map((row, i) => {
    const found = memo!.get(row);
    if (found) return found;
    if (schema.fields.some((f) => !f.computed && notJson(row[f.name]))) {
      // A number JSON can't carry: each value asked by itself.
      const one = schema.fields.filter((f) => !f.computed).flatMap((f) => valueProblems(f, row[f.name]).map((p) => ({ ...p, field: f.name })));
      memo!.set(row, one.length === 0 ? NO_PROBLEMS : one);
      return one;
    }
    asked.push(row);
    at.push(i);
    return NO_PROBLEMS;
  });
  if (asked.length > 0) {
    const fields = schema.fields.filter((f) => !f.computed);
    const kinds = kindsOf(schema, fields);
    // A few thousand rows at a time: what crosses to the engine and back stays small.
    for (let from = 0; from < asked.length; from += VALUE_BATCH) {
      const batch = asked.slice(from, from + VALUE_BATCH);
      batchValueProblems(fields, kinds, batch).forEach((problems, n) => {
        const kept = problems.length === 0 ? NO_PROBLEMS : problems;
        memo!.set(batch[n]!, kept);
        out[at[from + n]!] = kept;
      });
    }
  }
  return out;
}

/** Rows asked of the engine at a time. */
const VALUE_BATCH = 8192;

/** The value problems of each of `rows` in `fields`, asked of the engine at once, a column at a time. */
function batchValueProblems(fields: readonly Field[], kinds: readonly (boolean[] | null)[], rows: readonly Row[]): RowValueProblem[][] {
  const columns = fields.map((f, i) => {
    const takes = kinds[i];
    if (!takes) return { values: rows.map((row) => row[f.name] ?? null) };
    const column: { rows: number[]; values: unknown[] } = { rows: [], values: [] };
    rows.forEach((row, n) => {
      const value = row[f.name];
      if (!takes[kindOf(value)]) {
        column.rows.push(n);
        column.values.push(value ?? null);
      }
    });
    return column;
  });
  const { said, found } = call<{ said: [number, ValueProblem["code"], ValueProblem["details"]][]; found: number[] }>("values.columns", { schema: { fields: fields.map(engineField) }, columns });
  // A problem said the same of many values is one object; a type's words are of its value.
  const shared = said.map(([i, code, details]) => (code === "value.type" ? null : { field: fields[i]!.name, code, details, message: valueMessage(code, details, fields[i]!, undefined) }));
  const each: RowValueProblem[][] = rows.map(() => []);
  for (let k = 0; k < found.length; k += 2) {
    const n = found[k]!;
    const at = found[k + 1]!;
    const [i, code, details] = said[at]!;
    const field = fields[i]!;
    each[n]!.push(shared[at] ?? { field: field.name, code, details, message: valueMessage(code, details, field, rows[n]![field.name]) });
  }
  return each;
}

/** What the engine says each field's values can be by their JSON kind, when that's all it asks (by `kindOf`). */
const kindsMemo = new WeakMap<TableSchema, (boolean[] | null)[]>();
function kindsOf(schema: TableSchema, fields: readonly Field[]): (boolean[] | null)[] {
  let kinds = kindsMemo.get(schema);
  if (!kinds) kindsMemo.set(schema, (kinds = call<(boolean[] | null)[]>("values.kinds", { schema: { fields: fields.map(engineField) } })));
  return kinds;
}

/** A value's JSON kind, as `values.kinds` says them: empty, a boolean, a number, text, a list, an object. */
function kindOf(value: unknown): number {
  if (value === undefined || value === null || value === "") return 0;
  switch (typeof value) {
    case "boolean":
      return 1;
    case "number":
      return 2;
    case "string":
      return 3;
    default:
      return Array.isArray(value) ? 4 : 5;
  }
}

/** A field as the engine reads it: its choices beside it (SPEC section 2, "Choices"). */
const engineField = (field: Field) => ({ ...field, choices: enumValues(field) });

/** A number JSON has no form for (NaN, Infinity), which can't cross to the engine. */
const notJson = (value: unknown): boolean => typeof value === "number" && !Number.isFinite(value);

/**
 * Check that every entry in `bodies` has a matching row.id. Bodies present
 * without a corresponding row are reported as orphans. Rows missing a body
 * are NOT reported — bodies are optional.
 */
export function validateBodies(
  rows: Row[],
  bodies: Record<string, string> | undefined,
): ValidationError[] {
  if (!bodies) return [];
  const rowIds = new Set(rows.map((r) => r.id));
  const errors: ValidationError[] = [];
  for (const id of Object.keys(bodies)) {
    if (!rowIds.has(id)) {
      errors.push({
        rowIndex: -1,
        rowId: id,
        message: `orphaned body: bodies/${id}.md has no matching row`,
      });
    }
  }
  return errors;
}

/** One thing wrong with a value, by its code (a `ProblemCode`), with what it was checked against. */
export interface ValueProblem {
  code: "value.required" | "value.type" | "value.choice" | "value.minimum" | "value.maximum" | "value.exclusive-minimum" | "value.exclusive-maximum" | "value.min-length" | "value.max-length" | "value.pattern" | "value.max-items";
  message: string;
  details: Record<string, string | number | boolean | null>;
}

/**
 * A value problem said in English, from its code and details (and, for a relation's ids, the value):
 * the one place its words are written, for what's found here and what the engine finds (#867).
 */
export function valueMessage(code: ValueProblem["code"], details: ValueProblem["details"], field: Pick<Field, "type" | "relation">, value: unknown): string {
  switch (code) {
    case "value.required":
      return "required field is missing";
    case "value.type":
      if (field.relation?.cardinality === "many") return Array.isArray(value) ? "relation array must contain only string ids" : "expected an array of relation ids (cardinality: many)";
      return `expected type ${field.type}, got ${String(details["got"])}`;
    case "value.choice":
      return `value not in enum: ${String(details["value"])}`;
    case "value.minimum":
      return `below minimum ${String(details["limit"])}`;
    case "value.maximum":
      return `above maximum ${String(details["limit"])}`;
    case "value.exclusive-minimum":
      return `not above exclusiveMinimum ${String(details["limit"])}`;
    case "value.exclusive-maximum":
      return `not below exclusiveMaximum ${String(details["limit"])}`;
    case "value.min-length":
      return `below minLength ${String(details["limit"])}`;
    case "value.max-length":
      return `above maxLength ${String(details["limit"])}`;
    case "value.pattern":
      return `fails pattern ${String(details["limit"])}`;
    case "value.max-items":
      return `above maxItems ${String(details["limit"])}`;
  }
}

/**
 * What is wrong with `value` in `field` by its type and constraints (SPEC section 9, rule 2), as the
 * engine finds it: the value checked against the field's JSON Schema (`rowJsonSchema`), and what
 * JSON Schema can't say (a date's real day, bounds on dates and times) checked beside it
 * (table-file-format#964). A field's `pattern` the engine can't read as JavaScript does isn't
 * checked (`patternsNotChecked`). Lengths count characters (Unicode code points), as JSON Schema does.
 */
export function valueProblems(field: Field, value: unknown): ValueProblem[] {
  // JSON has no NaN or Infinity: written, they'd become null (SPEC section 2, "Numbers").
  if (notJson(value)) {
    const details = { expected: field.type, got: "number" };
    return [{ code: "value.type", message: valueMessage("value.type", details, field, value), details }];
  }
  const found = call<Omit<ValueProblem, "message">[]>("values.check", { field: engineField(field), ...(value === undefined ? {} : { value }) });
  return found.map((p) => ({ ...p, message: valueMessage(p.code, p.details, field, value) }));
}

/** The fields whose `pattern` the engine can't read as JavaScript does, and so doesn't check, by name. */
export function patternsNotChecked(schema: TableSchema): string[] {
  return call<string[]>("values.unchecked", { schema: { fields: schema.fields.map(engineField) } });
}

/** The JSON Schema the engine checks a filled value of `field` against: `rowJsonSchema`'s for it. */
export function engineValueSchema(field: Field): unknown {
  return call("values.schema", { field: engineField(field) });
}

function typeMatches(type: Field["type"], value: unknown): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "date":
      return typeof value === "string" && isDate(value);
    case "datetime":
      return typeof value === "string" && isDateTime(value);
    case "time":
      return typeof value === "string" && isTime(value);
    case "duration":
      return typeof value === "string" && isDuration(value);
    case "yearmonth":
      return typeof value === "string" && isYearMonth(value);
    case "geojson":
      return isGeoJSON(value);
    case "any":
      // Any JSON value (D56): only a number JSON can't write is refused.
      return typeof value !== "number" || Number.isFinite(value);
    case "number":
      // Infinity and NaN have no JSON form: written, they'd become null.
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
    case "year":
      // Beyond ±(2^53 − 1) JSON parsers round silently (SPEC "Numbers").
      return typeof value === "number" && Number.isSafeInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    case "geopoint":
      return isGeopoint(value);
    default:
      return true;
  }
}
