// Editing a cell, whatever draws the editor: which editor a field gets,
// the text an edit starts from, and what saving a draft does (D42). The
// web views and table-gtk both run these, so a value is refused, asked
// about or saved the same way on every platform.

import { displayOf } from "@workspace.sh/table-core";
import { CELL_NOTES, compileFormula, enumOptions, OWN_FORMULAS, printFormula, type CellFormula, type Field, type Grid, type ParsedTable } from "@workspace.sh/table-core";

import { checkEntry, type CellCheck } from "./cellCheck";
import { relationLabel } from "./display";

/**
 * The editor a field gets. A computed field is derived on read and never
 * stored, so there's nothing to edit; a relation is picked, not typed.
 */
export type EditorKind = "readonly" | "boolean" | "list" | "choice" | "relation" | "attachment" | "text";

export function editorKind(field: Field | undefined): EditorKind {
  if (field?.computed !== undefined) return "readonly";
  if (field?.type === "boolean") return "boolean";
  if (field?.relation) return "relation";
  if (field?.attachment) return "attachment";
  if (field?.type === "array" && !field.relation) return "list";
  if (enumOptions(field).length > 0) return "choice";
  return "text";
}

/** The kind of text input a field is typed in (the HTML input types; other toolkits map them). */
export type InputKind = "number" | "date" | "datetime-local" | "time" | "text";

export function inputKind(field: Field | undefined): InputKind {
  switch (field?.type) {
    case "integer":
    case "number":
      return "number";
    case "date":
      return "date";
    case "datetime":
      return "datetime-local";
    case "time":
      return "time";
    default:
      return "text";
  }
}

/** The text an edit starts from: the stored value (an object as its JSON), or nothing. */
export function draftOf(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "object" && !Array.isArray(value)) return JSON.stringify(value);
  return String(value);
}

/**
 * A currency field's symbol, shown beside its input so it's clear what the
 * number is in; the stored value is a plain number. Null for an unknown
 * ISO 4217 code or a field without a currency format.
 */
export function currencySymbolOf(field: Field | undefined, locale?: string): string | null {
  const format = displayOf(field);
  if (!format?.startsWith("currency:")) return null;
  try {
    const nf = new Intl.NumberFormat(locale, { style: "currency", currency: format.slice("currency:".length) });
    // formatToParts isn't in every engine (Hermes on iOS lacks it): there,
    // zero formatted with its digits, separators and spaces taken away.
    const part = typeof nf.formatToParts === "function" ? nf.formatToParts(0).find((p) => p.type === "currency")?.value : undefined;
    const symbol = part ?? nf.format(0).replace(/[\d.,\s\u00a0\u202f\u2212-]/g, "");
    return symbol || null;
  } catch {
    return null;
  }
}

/** What saving a draft comes to. */
export type Commit =
  /** Saved: the value changed. */
  | { kind: "save"; value: unknown }
  /** Nothing to save: the draft is what's stored. The editor closes. */
  | { kind: "unchanged" }
  /**
   * Not saved: the editor stays open with the reason. When `confirmable`,
   * the same draft saved again is kept (an early year, D42): `queried`
   * is the draft to pass back as `queried` next time.
   */
  | { kind: "problem"; check: CellCheck & { ok: false }; queried: string | null }
  /** Left by moving away with a draft the column can't hold: dropped, as there's no one to ask. */
  | { kind: "dropped" }
  /** `=…` typed: the cell's own formula (D52), in the stored form. */
  | { kind: "formula"; expr: string };

/** Typing `=…` in a cell gives it its own formula (D52): what that needs, and the formula it has now. */
export interface CellFormulaEntry {
  /** The table's fields, for the formula's names. */
  fields: Field[];
  /** The Sheet view's grid, for `=B7`. */
  grid?: Grid;
  /** The cell's own formula now, stored form: what an edit starts from. */
  own?: string;
}

/**
 * The cell's own formula, by row and field: the one a row read out of an
 * index carries (OWN_FORMULAS), else the first among a table's `cells` (D54).
 */
export function ownFormula(cells: readonly CellFormula[] | undefined, rowId: string, field: string, row?: Record<string, unknown>): string | undefined {
  const carried = row?.[OWN_FORMULAS] as Record<string, string> | undefined;
  if (carried) return carried[field];
  return cells?.find((c) => c.id === rowId && c.field === field)?.expr;
}

/** A cell's note (D57): the one a row read out of an index carries (CELL_NOTES), else its line's among a table's `cells`. */
export function ownNote(cells: readonly CellFormula[] | undefined, rowId: string, field: string, row?: Record<string, unknown>): string | undefined {
  const carried = row?.[CELL_NOTES] as Record<string, string> | undefined;
  if (carried) return carried[field];
  return cells?.find((c) => c.id === rowId && c.field === field && c.note !== undefined)?.note;
}

/**
 * A cell's own formula as it's edited, without its `=`: in Excel syntax its
 * Excel text, in stored syntax the stored form exactly as the file has it.
 * The editor draws the `=` before the text, outside it, as it draws a
 * currency's symbol, and puts it back on saving (FORMULA_PREFIX).
 */
export function cellFormulaText(own: string, grid?: Grid, syntax?: "excel" | "stored"): string {
  if (syntax === "stored") return own;
  const shown = printFormula(own, { grid, syntax: "excel" });
  return shown.startsWith("=") ? shown.slice(1) : shown;
}

/** What a formula's text begins with, drawn before it while it's edited (cellFormulaText): D52's sign of a formula. */
export const FORMULA_PREFIX = "=";

/** What a cell with its own formula shows when it's edited: `=` and the formula, in the reader's syntax. */
export function cellFormulaDraft(own: string, grid?: Grid, syntax?: "excel" | "stored"): string {
  const shown = printFormula(own, { grid, ...(syntax ? { syntax } : {}) });
  return shown.startsWith("=") ? shown : `=${shown}`;
}

/**
 * Save `raw` into a cell holding `current`, from a key (Enter, Tab) or by
 * leaving the editor (`blur`). `queried` is the draft already asked about.
 *
 * What's typed is never refused for good, as a spreadsheet keeps it (D65):
 * a key asks once about a problem, and the same draft entered again is kept;
 * leaving keeps it at once. A value the column can't hold is kept as typed,
 * and the cell says so; a formula is kept as it reads (an unknown function
 * shows #NAME?), or as typed when it doesn't (the cell says it can't be read).
 */
export function commitDraft(
  field: Field | undefined,
  current: unknown,
  raw: string,
  how: "key" | "blur",
  queried: string | null,
  formula?: CellFormulaEntry,
): Commit {
  const keep = how === "blur" || queried === raw;
  // Left as it was shown: nothing was edited, so nothing is saved. A value that already breaks the column's
  // rules (150 where 100 is the most) would otherwise be read again from its text and kept as text. Checked
  // first, so text that merely starts with "=" (a form's answer, say) isn't made a formula by opening its cell.
  if (formula?.own === undefined && current !== undefined && current !== null && raw === draftOf(current)) return { kind: "unchanged" };
  // `=` begins a formula, in a stored field's cell, where the view can give it one (D52).
  if (formula && field && !field.computed && raw.trimStart().startsWith("=")) {
    const fields = formula.fields.map((f) => f.name);
    const compiled = compileFormula(raw, { fields, ...(formula.grid ? { grid: formula.grid } : {}) });
    if (!compiled.ok && !keep) return { kind: "problem", check: { ok: false, message: `${compiled.message} ${AGAIN}` }, queried: raw };
    const expr = compiled.ok ? compiled.stored : storedAsTyped(raw, fields, formula.grid);
    return expr === formula.own ? { kind: "unchanged" } : { kind: "formula", expr };
  }
  const check = checkEntry(field, raw, keep);
  if (!check.ok) {
    if (!keep) return { kind: "problem", check: { ...check, message: check.confirmable ? check.message : `${check.message} ${AGAIN}` }, queried: raw };
    // Kept as typed: the column can't hold it, and the cell says so.
    const typed = raw.trim() === "" ? undefined : raw;
    return typed !== current ? { kind: "save", value: typed } : { kind: "unchanged" };
  }
  // A cell with its own formula: whatever's typed over it (nothing, too) is saved, and takes its place.
  if (formula?.own !== undefined) return { kind: "save", value: check.value };
  return check.value !== current ? { kind: "save", value: check.value } : { kind: "unchanged" };
}

/** Said after a problem a key met: entering the same again keeps it. */
const AGAIN = "Press Enter again to keep it as typed.";

/**
 * A formula kept from an unfinished or refused edit (D65): as it reads, an unknown function
 * kept as a call to it; else as typed, without its `=`, for the cells to say it can't be read.
 */
export function storedAsTyped(raw: string, fields: string[], grid?: Grid): string {
  const kept = compileFormula(raw, { fields, ...(grid ? { grid } : {}), keepUnknownFunctions: true });
  return kept.ok ? kept.stored : raw.trim().replace(/^=\s*/, "");
}

// ─── Lists ─────────────────────────────────────────────────────────────

/** A list cell's items, as text. */
export function listItems(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

/** A plain list as it's typed: "a, b, c". */
export function listText(value: unknown): string {
  return listItems(value).join(", ");
}

/** Typed "a, b, c" as the list it stores; nothing typed is no value. */
export function listFromText(text: string): string[] | undefined {
  const next = text.split(",").map((t) => t.trim()).filter((t) => t.length > 0);
  return next.length ? next : undefined;
}

/**
 * A multi-select's value with `choice` toggled, in the choice list's order,
 * so the same set is always written the same way. None left is no value.
 */
export function listToggled(field: Field | undefined, value: unknown, choice: string): string[] | undefined {
  const items = listItems(value);
  const next = items.includes(choice) ? items.filter((i) => i !== choice) : [...items, choice];
  const ordered = enumOptions(field).map((o) => o.value).filter((v) => next.includes(v));
  return ordered.length ? ordered : undefined;
}

// ─── Relations ─────────────────────────────────────────────────────────

/** Whether a relation holds many rows (an array of ids) rather than one. */
export function relatesMany(field: Field | undefined): boolean {
  return field?.relation?.cardinality === "many" || (field?.type === "array" && !!field?.relation);
}

/**
 * The rows a relation cell can point at, in the related table's order,
 * each labelled as a relation cell shows it (relationLabel). Empty when
 * the related table isn't loaded.
 */
export function relationOptions(field: Field | undefined, relatedTables: Record<string, ParsedTable> | undefined): { value: string; label: string }[] {
  const relation = field?.relation;
  const target = relation ? relatedTables?.[relation.table] : undefined;
  if (!relation || !target) return [];
  return target.rows.map((r) => ({ value: r.id, label: relationLabel(relation, r.id, relatedTables) ?? r.id }));
}

/**
 * A many-relation's value with row `id` added or taken away, kept in the
 * related table's order so the same set is always written the same way.
 * None left is no value.
 */
export function relationToggled(field: Field | undefined, value: unknown, id: string, relatedTables: Record<string, ParsedTable> | undefined): string[] | undefined {
  const items = listItems(value);
  const next = items.includes(id) ? items.filter((i) => i !== id) : [...items, id];
  const order = relationOptions(field, relatedTables).map((o) => o.value);
  // Ids the related table doesn't have (dangling) stay, after the rest.
  const ordered = [...order.filter((v) => next.includes(v)), ...next.filter((v) => !order.includes(v))];
  return ordered.length ? ordered : undefined;
}
