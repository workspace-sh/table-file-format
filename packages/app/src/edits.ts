// Edits to a table, as an app makes them from its views: each takes a
// table and returns the table after the edit, never changing the one it
// was given. The web and Linux demos both apply these, so an edit means
// the same thing, and bumps the schema version the same way, everywhere.

import type { CellFormula, Field, ParsedTable, Row, TableSchema, View } from "@workspace.sh/table-core";
import { AFTER_ERASING, afterErasing, categoriesPatch, rawChoices, rowWith, shortened, withAnswers } from "@workspace.sh/table-core";

/** A field with its `undefined` keys removed, as a written patch leaves it. */
function withoutUndefined(field: Field): Field {
  return Object.fromEntries(Object.entries(field).filter(([, v]) => v !== undefined)) as Field;
}
import { isSheet, newFieldId, renameProblem, renamesInIndex } from "@workspace.sh/table-core";
import { insertRowAt, sheetDependents } from "@workspace.sh/table-ui/shared";

import { newRetain, shorterPrompt } from "./answerKept.ts";
import { bundleOf, bundleTables, tableNameOf } from "./bundles.ts";
import { CANCEL, type Confirm } from "./confirm.ts";

/** Apply `edit` to the table at `key` in an app's `bundle/table` map. */
export function onTable(
  tables: Record<string, ParsedTable>,
  key: string,
  edit: (table: ParsedTable) => ParsedTable,
): Record<string, ParsedTable> {
  const table = tables[key];
  if (!table) return tables;
  const next = edit(table);
  return next === table ? tables : { ...tables, [key]: next };
}

/** One more schema version: a structural change (SPEC section 2). Advisory outside single-writer use (D22). */
export function bumpSchemaVersion(schema: TableSchema): TableSchema {
  const current = (schema["schema-version"] as number | undefined) ?? 1;
  return { ...schema, "schema-version": current + 1 };
}

export function withCell(table: ParsedTable, rowId: string, field: string, value: unknown): ParsedTable {
  const next = { ...table, rows: table.rows.map((row) => (row.id === rowId ? { ...rowWith(table, row, field, value), [field]: value } : row)) };
  // A value typed into a cell with its own formula takes its place (D52).
  return table.cells?.some((c) => c.id === rowId && c.field === field && c.expr !== undefined) ? withCellFormula(next, rowId, field, null) : next;
}

/**
 * A cell given its own formula (D52), in the stored form, or `null` to take
 * it away. The row's value goes with a formula set: the formula stands in
 * for it, and its result is never stored.
 */
export function withCellFormula(table: ParsedTable, rowId: string, field: string, expr: string | null): ParsedTable {
  const was = table.cells?.find((c) => c.id === rowId && c.field === field);
  const others = (table.cells ?? []).filter((c) => !(c.id === rowId && c.field === field));
  // The cell's note stays, with or without a formula (D57).
  const note = was?.note;
  // In a cell whose field was erased, what's written now says it came after that.
  const after = afterErasing(table, rowId, field);
  const cells = expr === null && note === undefined ? others : [...others, { id: rowId, field, ...(expr !== null ? { expr } : {}), ...(note !== undefined ? { note } : {}), ...(after ? { [AFTER_ERASING]: after } : {}) }];
  const rows =
    expr === null
      ? table.rows
      : table.rows.map((row) => {
          if (row.id !== rowId || !(field in row)) return row;
          const { [field]: _gone, ...rest } = row;
          return rest as typeof row;
        });
  const { cells: _was, ...rest } = table;
  return { ...rest, rows, ...(cells.length > 0 ? { cells } : {}) };
}

/**
 * A row's long-form body; empty removes it. A row that isn't there gets
 * none: a page's last save can land after its row was deleted.
 */
export function withBody(table: ParsedTable, rowId: string, content: string): ParsedTable {
  if (content.length > 0 && !table.rows.some((row) => row.id === rowId)) return table;
  const bodies = { ...(table.bodies ?? {}) };
  if (content.length === 0) delete bodies[rowId];
  else bodies[rowId] = content;
  return { ...table, bodies };
}

/**
 * A new row is just an id (D23), at the end of the file. The view it
 * lands in decides where it shows; a filter may hide it until its cells
 * are filled in.
 */
export function withRow(table: ParsedTable, id: string): ParsedTable {
  return { ...table, rows: [...table.rows, { id }] };
}

/**
 * A row at a place in a Sheet view (D41), where file order means
 * something: on the line above or below `anchor`, or into the view's
 * manual order. Unchanged when the view decides order another way.
 */
export function withRowAt(table: ParsedTable, viewId: string, anchor: string, where: "above" | "below", id: string): ParsedTable {
  const view = table.views.find((v) => v.id === viewId) ?? table.views[0];
  if (!view) return table;
  const placed = insertRowAt(table.rows, view, anchor, where, { id });
  if (!placed) return table;
  const views = placed.order ? table.views.map((v) => (v.id === view.id ? { ...v, order: placed.order } : v)) : table.views;
  return { ...table, rows: placed.rows, views };
}

/** Without the row, its body, and its cells' own formulas (D52). */
export function withoutRow(table: ParsedTable, rowId: string): ParsedTable {
  const next: ParsedTable = { ...table, rows: table.rows.filter((r) => r.id !== rowId) };
  if (table.cells?.some((c) => c.id === rowId)) {
    const cells = table.cells.filter((c) => c.id !== rowId);
    if (cells.length > 0) next.cells = cells;
    else delete next.cells;
  }
  if (!table.bodies) return next;
  const bodies = { ...table.bodies };
  delete bodies[rowId];
  return { ...next, bodies };
}

/**
 * A field changed. A title or description is cosmetic; constraints,
 * deprecation, a relation or a formula change what the column means, so
 * they bump the schema version.
 */
export function withFieldPatch(table: ParsedTable, name: string, patch: Partial<Field>): ParsedTable {
  const fields = table.schema.fields.map((f) => (f.name === name ? { ...f, ...patch } : f));
  const structural = "type" in patch || "constraints" in patch || "deprecated" in patch || "relation" in patch || "computed" in patch;
  const schema = { ...table.schema, fields };
  return { ...table, schema: structural ? bumpSchemaVersion(schema) : schema };
}

/** A new choice for a field. Unchanged when it already has it. */
export function withChoice(table: ParsedTable, name: string, value: string): ParsedTable {
  const field = table.schema.fields.find((f) => f.name === name);
  const existing = rawChoices(field) ?? [];
  if (!field || existing.some((o) => (typeof o === "string" ? o : o.value) === value)) return table;
  const fields = table.schema.fields.map((f) => (f.name === name ? withoutUndefined({ ...f, ...categoriesPatch(f, [...existing, value]) }) : f));
  return { ...table, schema: bumpSchemaVersion({ ...table.schema, fields }) };
}

/**
 * Without a choice: gone from the field's list, and from every row that
 * held it. A list keeps its other items; one left with none has no value.
 */
export function withoutChoice(table: ParsedTable, name: string, value: string): ParsedTable {
  const field = table.schema.fields.find((f) => f.name === name);
  const existing = rawChoices(field) ?? [];
  const kept = existing.filter((o) => (typeof o === "string" ? o : o.value) !== value);
  if (!field || kept.length === existing.length) return table;
  const fields = table.schema.fields.map((f) => (f.name === name ? withoutUndefined({ ...f, ...categoriesPatch(f, kept) }) : f));
  const rows = table.rows.map((r) => {
    const held = r[name];
    if (held === value) return withoutKey(r, name);
    if (Array.isArray(held) && held.includes(value)) {
      const rest = held.filter((v) => v !== value);
      return rest.length ? { ...r, [name]: rest } : withoutKey(r, name);
    }
    return r;
  });
  return { ...table, schema: bumpSchemaVersion({ ...table.schema, fields }), rows };
}

/** How many rows hold `value` in `name` (as their value, or in their list). */
export function rowsHolding(table: ParsedTable, name: string, value: string): number {
  return table.rows.filter((r) => r[name] === value || (Array.isArray(r[name]) && (r[name] as unknown[]).includes(value))).length;
}

/** Asking before a choice that rows hold is removed; null when none hold it. */
export function removingChoice(table: ParsedTable, name: string, value: string): Confirm | null {
  const n = rowsHolding(table, name, value);
  if (n === 0) return null;
  const field = table.schema.fields.find((f) => f.name === name);
  const label = enumLabel(field, value);
  return {
    heading: `Remove “${label}”?`,
    body: `${n} row${n === 1 ? " has" : "s have"} it; ${n === 1 ? "it is" : "they are"} cleared.`,
    responses: [CANCEL, { id: "remove", label: "Remove", destructive: true }],
  };
}

/**
 * Without the field: gone from the schema, from every row, and from every
 * view that names it (its columns, sorts, filters, grouping, widths and
 * totals). A formula that used it shows its error until it's changed.
 */
export function withoutField(table: ParsedTable, name: string): ParsedTable {
  if (!table.schema.fields.some((f) => f.name === name)) return table;
  const fields = table.schema.fields.filter((f) => f.name !== name);
  const primaryKey = table.schema.primaryKey?.filter((k) => k !== name);
  const schema = { ...table.schema, fields, ...(table.schema.primaryKey ? { primaryKey } : {}) };
  const rows = table.rows.map((r) => (name in r ? withoutKey(r, name) : r));
  const cells = table.cells?.filter((c) => c.field !== name);
  return { ...table, schema: bumpSchemaVersion(schema), rows, views: table.views.map((v) => viewWithoutField(v, name)), ...(cells ? { cells } : {}) };
}

function viewWithoutField(view: View, name: string): View {
  const next: View = { ...view };
  if (view.fields) next.fields = view.fields.filter((f) => f !== name);
  if (view.sort) next.sort = view.sort.filter((s) => s.field !== name);
  if (view.filter) next.filter = view.filter.filter((f) => f.field !== name);
  if (view.group?.field === name) delete next.group;
  if (view.columnWidths && name in view.columnWidths) next.columnWidths = withoutKey(view.columnWidths, name);
  if (view.totals && name in view.totals) next.totals = withoutKey(view.totals, name);
  // A colour rule that colours the field's cell, or asks about it, goes whole: one condition less would colour other rows (D53).
  if (Array.isArray(view.colors)) {
    const colors = view.colors.filter((r) => r.field !== name && !r.filter.some((f) => f.field === name));
    if (colors.length > 0) next.colors = colors;
    else delete next.colors;
  }
  // A merged block with a corner in the field goes: without that corner it isn't the block it was (D58).
  if (view.merged) {
    const merged = view.merged.filter((m) => m.from.field !== name && m.to.field !== name);
    if (merged.length > 0) next.merged = merged;
    else delete next.merged;
  }
  for (const k of ["board_field", "gallery_field", "calendar_field", "calendar_end_field"] as const) if (view[k] === name) delete next[k];
  return next;
}

/**
 * Why field `name` can't be renamed `to`, or null when it can. A table held
 * in the index is renamed there (#709), once it's read, unless its formulas
 * read other rows (renamesInIndex).
 */
export function fieldRenameProblem(table: ParsedTable, name: string, to: string): string | null {
  if (table.loading) return "This table is still being read.";
  if (table.indexed && !renamesInIndex(table.schema, name, to)) return "A field of this table can't be renamed while it's this large.";
  return renameProblem(table, name, to);
}

/** Asking before a field is deleted. */
export function deletingField(table: ParsedTable, name: string): Confirm {
  const field = table.schema.fields.find((f) => f.name === name);
  const used = table.rows.filter((r) => r[name] !== undefined && r[name] !== null && r[name] !== "").length;
  return {
    heading: `Delete “${field?.title ?? name}”?`,
    body: used > 0
      ? `The field and its value${used === 1 ? "" : "s"} in ${used} row${used === 1 ? "" : "s"} are removed from the file.`
      : "The field is removed from the file.",
    responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
  };
}

function withoutKey<T extends Record<string, unknown>>(obj: T, key: string): T {
  const { [key]: _gone, ...rest } = obj;
  return rest as T;
}

function enumLabel(field: Field | undefined, value: string): string {
  const o = (rawChoices(field) ?? []).find((e) => (typeof e === "string" ? e : e.value) === value);
  return typeof o === "object" && o?.label ? o.label : value;
}

/** A field one place earlier or later. Unchanged at either end. */
export function withFieldMoved(table: ParsedTable, name: string, delta: -1 | 1): ParsedTable {
  const from = table.schema.fields.findIndex((f) => f.name === name);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= table.schema.fields.length) return table;
  const fields = table.schema.fields.slice();
  const [moved] = fields.splice(from, 1);
  fields.splice(to, 0, moved!);
  return { ...table, schema: bumpSchemaVersion({ ...table.schema, fields }) };
}

/**
 * A new field, at the end. A view that lists its fields shows only those,
 * so the field joins the view it was added from (`fromView`), or it would
 * never appear where it was added; other views are left as they are.
 */
/** Where a new field goes: beside another, on its start (`before`) or end (`after`) side. */
export interface FieldPlace {
  name: string;
  side: "before" | "after";
}

/** `items` with `item` beside `place.name`, or at the end when that isn't there. */
function insertBeside<T>(items: T[], item: T, nameOf: (t: T) => string, place?: FieldPlace): T[] {
  const at = place ? items.findIndex((t) => nameOf(t) === place.name) : -1;
  if (at < 0) return [...items, item];
  const i = place!.side === "before" ? at : at + 1;
  return [...items.slice(0, i), item, ...items.slice(i)];
}

/**
 * With a new field: at the end, or beside another (a column's "Insert
 * Field Left/Right"), in the schema and in the view it was added from when
 * that view lists its fields.
 */
export function withField(table: ParsedTable, field: Field, fromView?: string, place?: FieldPlace): ParsedTable {
  if (table.schema.fields.some((f) => f.name === field.name)) return table;
  const views = table.views.map((v) =>
    // A form asks only what it lists, so one that lists nothing yet starts its list with this.
    v.id === fromView && (Array.isArray(v.fields) || v.layout === "form") && !v.fields?.includes(field.name)
      ? { ...v, fields: insertBeside(v.fields ?? [], field.name, (n) => n, place) }
      : v,
  );
  // A new field's id is random (D62): two people adding "notes" on two devices make two fields.
  const added: Field = field.id ? field : { id: newFieldId(), ...field };
  const fields = insertBeside(table.schema.fields, added, (f) => f.name, place);
  return { ...table, schema: bumpSchemaVersion({ ...table.schema, fields }), views };
}

export function withViewPatch(table: ParsedTable, viewId: string, patch: Partial<View>): ParsedTable {
  const views = table.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v));
  // A shorter time a form keeps answers for is for those it has already, too (SPEC section 4).
  const retain = newRetain(table.views.find((v) => v.id === viewId), patch);
  return { ...(retain === undefined ? table : withAnswers(table, shortened(table, viewId, retain))), views };
}

export function withView(table: ParsedTable, view: View): ParsedTable {
  return { ...table, views: [...table.views, view] };
}

/** Without the view. A table keeps at least one: the last is never removed. */
export function withoutView(table: ParsedTable, viewId: string): ParsedTable {
  if (table.views.length <= 1) return table;
  return { ...table, views: table.views.filter((v) => v.id !== viewId) };
}

/** A row as a person would name it: its first text field, else its id. For confirmations. */
export function rowTitleFor(table: ParsedTable, rowId: string): string {
  return rowNameFor(table, rowId) ?? rowId;
}

/** A row's first text field, or null when it has none: an id is no name a person would know it by. */
export function rowNameFor(table: ParsedTable, rowId: string): string | null {
  const row: Row | undefined = table.rows.find((r) => r.id === rowId);
  if (!row) return null;
  for (const field of table.schema.fields) {
    if (field.type === "string") {
      const v = row[field.name];
      if (typeof v === "string" && v.length > 0) return v;
    }
  }
  return null;
}

/** How many formulas read view `view` of table `key` by place (D41): none unless it's a Sheet view. */
export function sheetReaders(tables: Record<string, ParsedTable>, key: string, view: View): number {
  return isSheet(view) ? sheetDependents(bundleTables(tables, bundleOf(key)), tableNameOf(key), view.id).length : 0;
}

/**
 * What to ask before changing a view's settings, or null when nothing is
 * lost and the change can simply be made. Turning a Sheet view into
 * anything else loses its grid, so formulas that read it by place will
 * show #REF! (D41); the answer to go ahead is `stop`.
 */
export function viewPatchPrompt(
  tables: Record<string, ParsedTable>,
  key: string,
  view: View,
  patch: Partial<View>,
): Confirm | null {
  const shorter = tables[key] ? shorterPrompt(tables[key], view, patch) : null;
  if (shorter) return shorter;
  if (!isSheet(view) || isSheet({ ...view, ...patch })) return null;
  const readers = sheetReaders(tables, key, view);
  if (readers === 0) return null;
  return {
    heading: `${readers === 1 ? "A formula reads" : `${readers} formulas read`} this sheet by place and will show #REF!.`,
    body: "Stop showing it as a sheet?",
    responses: [CANCEL, { id: "stop", label: "Stop", destructive: true }],
  };
}

/**
 * What to ask before deleting a view: the rows stay, only this way of
 * showing them goes; and, for a Sheet view, how many formulas read it by
 * place and will show #REF! (D41). Null when it's the table's last view,
 * which can't be deleted.
 */
export function deleteViewPrompt(tables: Record<string, ParsedTable>, key: string, view: View): Confirm | null {
  const table = tables[key];
  if (!table || table.views.length <= 1) return null;
  const readers = sheetReaders(tables, key, view);
  const losing = readers > 0 ? ` ${readers === 1 ? "A formula reads" : `${readers} formulas read`} it by place and will show #REF!.` : "";
  return {
    heading: `Delete the view “${view.name}”?`,
    body: `The rows stay; only this way of showing them goes.${losing}`,
    responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
  };
}

/**
 * Deleting a view: what to ask, and which view shows after (the table's
 * first other view). Null when it's the table's last view, which can't be
 * deleted.
 */
export function deletingView(
  tables: Record<string, ParsedTable>,
  key: string,
  view: View,
): { prompt: Confirm; nextViewId: string } | null {
  const prompt = deleteViewPrompt(tables, key, view);
  const next = tables[key]?.views.find((v) => v.id !== view.id);
  return prompt && next ? { prompt, nextViewId: next.id } : null;
}

/**
 * Deleting a row: what to ask (its page goes with it), and whether the
 * page open now is that row's, so the app closes it once the row goes.
 */
export function deletingRow(table: ParsedTable, rowId: string, openBody: string | null): { prompt: Confirm; closeBody: boolean } {
  const hasBody = table.bodies?.[rowId] !== undefined;
  const name = rowNameFor(table, rowId);
  // The heading names the row as a person knows it; its id, which they don't, is in the body only.
  return {
    prompt: {
      heading: name === null ? "Delete this row?" : `Delete “${name}”?`,
      // Its id only where nothing else says which row it is.
      body: `${hasBody ? "The row and its page are removed from the file." : "The row is removed from the file."}${name === null ? `\nRow ID: ${rowId}` : ""}`,
      responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
    },
    closeBody: openBody === rowId,
  };
}

/** Several rows at once, from a range of cells selected: one question for them all. */
export function deletingRows(table: ParsedTable, rowIds: string[]): Confirm {
  if (rowIds.length === 1) return deletingRow(table, rowIds[0]!, null).prompt;
  const pages = rowIds.filter((id) => table.bodies?.[id] !== undefined).length;
  return {
    heading: `Delete ${rowIds.length} rows?`,
    body: pages > 0 ? `The rows and ${pages === 1 ? "a page" : `${pages} pages`} are removed from the file.` : "The rows are removed from the file.",
    responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
  };
}

/** What to ask before erasing for good (SPEC section 15): rows, or one field of a row. Undo doesn't reach it, so it's said. */
export function erasing(table: ParsedTable, what: readonly { row: string; field?: string }[]): Confirm {
  const [only] = what;
  const name = only && what.length === 1 ? rowNameFor(table, only.row) : null;
  const field = only?.field === undefined ? undefined : (table.schema.fields.find((f) => f.name === only.field)?.title ?? only.field);
  const it = field !== undefined ? `“${field}”${name === null ? "" : ` of “${name}”`}` : what.length > 1 ? `${what.length} rows` : name === null ? "this row" : `“${name}”`;
  return {
    heading: `Erase ${it} for good?`,
    body: `${what.length > 1 ? "They go" : "It goes"} from the table, its history, and every device that has the table, the next time each connects. Nobody can bring ${what.length > 1 ? "them" : "it"} back, you included. To be able to change your mind later, delete ${what.length > 1 ? "them" : "it"} instead.`,
    responses: [CANCEL, { id: "erase", label: "Erase", destructive: true }],
  };
}

/** Several fields at once, from a range of cells selected: one question for them all. */
export function deletingFields(table: ParsedTable, names: string[]): Confirm {
  if (names.length === 1) return deletingField(table, names[0]!);
  const titles = names.map((n) => `“${table.schema.fields.find((f) => f.name === n)?.title ?? n}”`);
  return {
    heading: `Delete ${names.length} fields?`,
    body: `${titles.join(", ")} and their values are removed from the file.`,
    responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
  };
}

/**
 * A table's loops worked out by repeating the calculation (D60): at most
 * `max` passes, until nothing changes by more than `change`; null, a loop
 * is #REF! again.
 */
export function withIteration(table: ParsedTable, iteration: { max: number; change: number } | null): ParsedTable {
  const { iteration: _was, ...meta } = table.meta ?? {};
  return { ...table, meta: iteration ? { ...meta, iteration } : meta };
}

/** A cell's note set, or taken away (an empty note); its formula, if it has one, stays (D57). */
export function withCellNote(table: ParsedTable, rowId: string, field: string, note: string): ParsedTable {
  const was = table.cells?.find((c) => c.id === rowId && c.field === field);
  const others = (table.cells ?? []).filter((c) => !(c.id === rowId && c.field === field));
  const kept = note.trim() === "" ? undefined : note;
  const line: CellFormula | undefined = was || kept !== undefined ? { ...(was ?? { id: rowId, field }), ...(kept !== undefined ? { note: kept } : {}) } : undefined;
  if (line && kept === undefined) delete (line as { note?: string }).note;
  // In a cell whose field was erased, what's written now says it came after that.
  const after = afterErasing(table, rowId, field);
  if (line && after) line[AFTER_ERASING] = after;
  const cells = line && (line.expr !== undefined || line.note !== undefined) ? [...others, line] : others;
  const { cells: _was, ...rest } = table;
  return { ...rest, ...(cells.length > 0 ? { cells } : {}) };
}

