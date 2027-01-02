// What was just deleted, for a light toast that says so and offers Undo.
// Nothing is asked before a delete that Undo brings back whole: the toast is
// there instead, for a while, and the app's own Undo after it.

import { rawChoices, type ParsedTable, type View } from "@workspace.sh/table-core";
import { rowNameFor, rowsHolding } from "./edits.ts";

/** What the toast says, as departed.ts' words are: what was done first, as an app says it of a file ("Deleted “Ada”", "Deleted 3 Rows"). */
export interface DeletedWords {
  lead: string;
  rest: string;
}

/** A delete on the table under `key`, while it's the last edit there. */
export interface Deleted extends DeletedWords {
  key: string;
  /** One more each time: the toast starts its time again. */
  n: number;
}

const quoted = (name: string) => `“${name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name}”`;
/** One thing by its name, where it has one. */
const one = (name: string | null | undefined, what: string): DeletedWords => ({ lead: `Deleted ${name ? quoted(name) : what}`, rest: "" });
const many = (n: number, what: string): DeletedWords => ({ lead: `Deleted ${n.toLocaleString("en")} ${what}`, rest: "" });
/** Formulas that read a Sheet view by place, once it isn't one (D41). */
const showsRef = (n: number): DeletedWords => ({ lead: n === 1 ? "1 formula" : `${n.toLocaleString("en")} formulas`, rest: ` now show${n === 1 ? "s" : ""} #REF!` });

export const deletedRows = (table: ParsedTable, ids: readonly string[]): DeletedWords => (ids.length === 1 ? one(rowNameFor(table, ids[0]!), "Row") : many(ids.length, "Rows"));

export const deletedFields = (table: ParsedTable, names: readonly string[]): DeletedWords =>
  names.length === 1 ? one(table.schema.fields.find((f) => f.name === names[0])?.title ?? names[0], "Field") : many(names.length, "Fields");

/** `held`: the table as it's shown in To review. */
export const deletedAnswers = (held: ParsedTable, ids: readonly string[]): DeletedWords => (ids.length === 1 ? one(rowNameFor(held, ids[0]!), "Answer") : many(ids.length, "Answers"));

export const deletedPage = (): DeletedWords => one(null, "Page");

/** A choice gone: and how many rows had it, which it's cleared from. */
export function deletedChoice(table: ParsedTable, field: string, value: string): DeletedWords {
  const choice = (rawChoices(table.schema.fields.find((f) => f.name === field)) ?? []).find((c) => (typeof c === "string" ? c : c.value) === value);
  const label = typeof choice === "object" && choice.label ? choice.label : value;
  const n = rowsHolding(table, field, value);
  return { lead: `Removed ${quoted(label)}`, rest: n === 0 ? "" : ` from ${n.toLocaleString("en")} ${n === 1 ? "Row" : "Rows"}` };
}

/** A view gone; `readers`: the formulas that read it by place. */
export function deletedView(view: View, readers: number): DeletedWords {
  const gone = one(view.name, "View");
  if (readers === 0) return gone;
  const ref = showsRef(readers);
  return { lead: gone.lead, rest: `${gone.rest}. ${ref.lead}${ref.rest}` };
}

/** A Sheet view made another kind of view, which formulas read by place: null when none did. */
export const sheetStopped = (readers: number): DeletedWords | null => (readers === 0 ? null : showsRef(readers));
