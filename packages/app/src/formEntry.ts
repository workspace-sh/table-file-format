// A form view's entry, sent by whoever has the table open: added as a row
// the way the view's own "new row" does, through the same check an entry
// from outside gets (table-core's acceptEntry), so trying a form tries what
// it will do. Every platform that draws a form view (formAsDrawn.tsx, and
// table-gtk's FormView) sends through this.

import { acceptEntry, makeEntry, type AgreedWording, type FormDefinition, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { FORM_WORDS, type FormAnswer } from "@workspace.sh/table-ui/shared";

export interface FormEntryTarget {
  schema: TableSchema;
  view: View;
  form: FormDefinition;
  /** Every row: an entry is compared with them all. */
  rows: readonly Row[];
  onAddRow: (values?: Record<string, unknown>, agreed?: AgreedWording) => string | void;
}

/** Send an entry: a row added, or why not. */
export function addFormEntry({ schema, view, form, rows, onAddRow }: FormEntryTarget, values: Record<string, unknown>, { consent }: { consent: boolean }): FormAnswer {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const answer = acceptEntry({ schema, rows: [...rows] }, view, makeEntry(form, values, { at: now, consent }), { receivedAt: now });
  if (answer.answer === "already-there") return { ok: true };
  if (answer.answer !== "row") {
    const held = answer.answer === "held" && answer.problems.some((p) => p.code === "entry.held-by-rule");
    return { ok: false, problems: answer.problems, ...(held ? { message: FORM_WORDS.previewHeld } : {}) };
  }
  // The row whole, with the wording it agreed to: one step, so undo takes both.
  const { id: _entry, ...row } = answer.row;
  return typeof onAddRow(row, answer.wording) === "string" ? { ok: true } : { ok: false };
}
