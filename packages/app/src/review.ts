// "To review": a table's held answers (SPEC section 4, "Held entries") as
// one more of its views. A view with `held: true` shows them in place of
// its rows, with the table's own fields and a Reason in plain words,
// grouped by it; a table with held answers and no such view is offered
// one. The grid, its row menu, its selection and undo are the ones every
// view has: Add to Table and Delete are what can be done to its rows.
// Pure, as the rest of table-app is.

import { enumOptions, HELD_FIELDS, heldEntries, heldTable, type EnumColor, type EnumOption, type Field, type ParsedTable, type Row, type View } from "@workspace.sh/table-core";

import { CANCEL, type Confirm } from "./confirm.ts";

/** The id of the view offered to a table with held answers and no view of its own for them. */
export const REVIEW_VIEW_ID = "to-review";

/** What it's called, in the views menu and over its rows. */
export const REVIEW_VIEW_NAME = "To review";

/** A held view: it shows the table's held answers, not its rows. */
export const isReview = (view: View | undefined): boolean => view?.held === true;

/** How many answers wait to be added or deleted. A table held in its index keeps its rows there, so none are shown. */
export function waitingCount(table: ParsedTable | undefined): number {
  if (!table || table.indexed || !table.heldEntries?.length) return 0;
  return heldEntries(table).length;
}

/**
 * The form whose answers wait because too many came at once, if any do: the
 * one with most of them. Its stronger check against spam (`extra_check`) is
 * offered beside them, and whether it's on.
 */
export function floodedForm(table: ParsedTable): { form: string; extraCheck: boolean } | null {
  if (table.indexed) return null;
  const counts = new Map<string, number>();
  for (const e of heldEntries(table)) if (e.reasons.some((r) => r.code === "entry.many")) counts.set(e.form, (counts.get(e.form) ?? 0) + 1);
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  const view = most && table.views.find((v) => v.id === most[0] && v.layout === "form");
  return view ? { form: view.id, extraCheck: view.form?.extra_check === true } : null;
}

/** A reason's code in a person's words, as its pill and its group say it. */
export function reasonWords(code: string): string {
  switch (code) {
    case "entry.held-by-rule":
      return "Matches your hold rule";
    case "email.repeated":
      return "Someone has already answered with this email address";
    case "value.unique":
    case "key.primary":
    case "key.unique":
      return "A row has this value already, and each has to have its own";
    case "entry.many":
      return "Many answers at once";
    case "entry.closed":
      return "Came after the form closed";
    case "entry.earlier-field":
      return "Answers an older form";
    case "entry.consent":
      return "Consent doesn't match";
    default:
      // Any other problem of an entry's: it doesn't answer the form as it is now. A code
      // nobody here knows is said to be one, never as no reason (SPEC section 4).
      return code.startsWith("value.") || code.startsWith("entry.") ? "Doesn't fit the form now" : "Another reason";
  }
}

const REASON_COLORS: Record<string, EnumColor> = {
  "entry.held-by-rule": "purple",
  "email.repeated": "yellow",
  "value.unique": "orange",
  "key.primary": "orange",
  "key.unique": "orange",
  "entry.many": "red",
  "entry.closed": "gray",
  "entry.earlier-field": "blue",
};

const reasonOption = (code: string): EnumOption => ({ value: code, label: reasonWords(code), color: REASON_COLORS[code] ?? "gray" });

const TITLES: Record<string, string> = {
  [HELD_FIELDS.reason]: "Reason",
  [HELD_FIELDS.reasons]: "Reasons",
  [HELD_FIELDS.received]: "Received",
  [HELD_FIELDS.form]: "Form",
};

const reviewed = new WeakMap<ParsedTable, ParsedTable>();

/**
 * The table's held answers as a table to draw (core's heldTable), its own
 * fields named for a person: a Reason whose choices read as words, and the
 * form each came through by its name. The same object for the same table,
 * so a draw that changes nothing works nothing out again.
 */
export function reviewTable(table: ParsedTable): ParsedTable {
  const had = reviewed.get(table);
  if (had) return had;
  const held = heldTable(table);
  const formName = (id: string) => table.views.find((v) => v.id === id)?.name ?? id;
  const own = new Set<string>(Object.values(HELD_FIELDS));
  const fields = held.schema.fields.map((f): Field => {
    if (!own.has(f.name)) return f;
    const codes = enumOptions(f).map((o) => o.value);
    const categories =
      f.name === HELD_FIELDS.reason || f.name === HELD_FIELDS.reasons
        ? codes.map(reasonOption)
        : f.name === HELD_FIELDS.form
          ? codes.map((id) => ({ value: id, label: formName(id) }))
          : undefined;
    return { ...f, title: TITLES[f.name] ?? f.name, ...(categories ? { categories } : {}) };
  });
  const out = { ...held, schema: { ...held.schema, fields } };
  reviewed.set(table, out);
  return out;
}

/**
 * The view offered for a table's held answers when it has none of its own:
 * the table's fields the forms ask for (all of them, when no form names
 * any), with Reason first and when each arrived last, grouped by reason,
 * oldest first. Shown to people who can edit the table only.
 */
export function defaultReviewView(table: ParsedTable): View {
  const named = new Set(table.schema.fields.map((f) => f.name));
  const forms = new Set(heldEntries(table).map((e) => e.form));
  const asked = table.views.filter((v) => forms.has(v.id)).flatMap((v) => v.fields ?? []);
  const own = [...new Set(asked)].filter((n) => named.has(n) && !(Object.values(HELD_FIELDS) as string[]).includes(n));
  const fields = own.length > 0 ? own : table.schema.fields.map((f) => f.name).filter((n) => !(Object.values(HELD_FIELDS) as string[]).includes(n));
  return {
    id: REVIEW_VIEW_ID,
    name: REVIEW_VIEW_NAME,
    layout: "table",
    audience: "owners",
    held: true,
    fields: [HELD_FIELDS.reason, ...fields, HELD_FIELDS.received],
    group: { field: HELD_FIELDS.reason },
    sort: [{ field: HELD_FIELDS.received, direction: "asc" }],
  };
}

/**
 * The views a person who can edit the table is offered, in its order: its
 * own, a held view only while there are answers to review (or while it's
 * the one on screen, `shown`, so deleting the last doesn't take it away
 * under them), and the one offered when it has held answers and no held
 * view of its own, last. `editor` false (they can't edit it): no held view.
 */
export function viewsOffered(table: ParsedTable, options: { shown?: string; editor?: boolean } = {}): View[] {
  const editor = options.editor ?? true;
  const waiting = editor ? waitingCount(table) : 0;
  const views = table.views.filter((v) => !isReview(v) || (editor && (waiting > 0 || v.id === options.shown)));
  if (!editor || table.views.some(isReview)) return views;
  if (waiting === 0 && options.shown !== REVIEW_VIEW_ID) return views;
  return [...views, defaultReviewView(table)];
}

/** The view by its id among those offered, or undefined. */
export function offeredView(table: ParsedTable, id: string | undefined, options: { editor?: boolean } = {}): View | undefined {
  if (id === undefined) return undefined;
  return viewsOffered(table, { shown: id, ...options }).find((v) => v.id === id);
}

/** The views menu's word for a view: a held view says how many wait ("To review (3)"). */
export function offeredName(view: View, table: ParsedTable): string {
  if (!isReview(view)) return view.name;
  const n = waitingCount(table);
  return n > 0 ? `${view.name} (${n.toLocaleString("en")})` : view.name;
}

/** The form a held answer came through, for the questions it was asked, in their order; or the table's fields, where that form has gone. */
export function heldAsAsked(table: ParsedTable, id: string): View {
  const entry = heldEntries(table).find((e) => e.id === id);
  return table.views.find((v) => v.id === entry?.form && v.layout === "form") ?? defaultReviewView(table);
}

/** Answers `ids` added as rows, in the order given, after the table's last row (SPEC section 4, "Adding it"), with `values` put right as it was looked at. */
export function withHeldAdded(table: ParsedTable, ids: readonly string[], values: Record<string, unknown> = {}): ParsedTable {
  const held = new Map(heldEntries(table).map((e) => [e.id, e]));
  const rows: Row[] = [];
  const taken = new Set<string>();
  for (const id of ids) {
    const entry = held.get(id);
    if (!entry || taken.has(id)) continue;
    taken.add(id);
    // An answer as it's to be: what was emptied goes.
    rows.push(Object.fromEntries(Object.entries({ ...entry.row, ...values, id }).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Row);
  }
  if (rows.length === 0) return table;
  return { ...table, rows: [...table.rows, ...rows], heldEntries: (table.heldEntries ?? []).filter((e) => !taken.has(e.id)) };
}

/** Answers `ids` deleted, never added (SPEC section 4, "Deleting it"). */
export function withoutHeld(table: ParsedTable, ids: readonly string[]): ParsedTable {
  const gone = new Set(ids);
  const kept = (table.heldEntries ?? []).filter((e) => !gone.has(e.id));
  return kept.length === (table.heldEntries ?? []).length ? table : { ...table, heldEntries: kept };
}

/** What an edit adding `n` answers is called, as Undo names it. */
export const addingName = (n: number): string => (n === 1 ? "Add to Table" : `Add ${n.toLocaleString("en")} to Table`);

/** What deleting `n` answers is called. */
export const deletingName = (n: number): string => (n === 1 ? "Delete Answer" : "Delete Answers");

/** The question before answers are deleted: as deleting rows asks it, and undone the same way. */
export function deletingHeld(table: ParsedTable, ids: readonly string[]): Confirm {
  const n = ids.length;
  const shown = reviewTable(table);
  const row = n === 1 ? shown.rows.find((r) => r.id === ids[0]) : undefined;
  const title = row ? titleOf(table, row) : null;
  return {
    heading: n === 1 ? (title ? `Delete “${title}”?` : "Delete this answer?") : `Delete ${n.toLocaleString("en")} answers?`,
    body: n === 1 ? "The answer is deleted, and not added to the table." : "The answers are deleted, and not added to the table.",
    responses: [CANCEL, { id: "delete", label: "Delete", destructive: true }],
  };
}

/** An answer as a person knows it: the first of the table's text fields it fills. */
function titleOf(table: ParsedTable, row: Row): string | null {
  for (const f of table.schema.fields) {
    if (f.type !== "string") continue;
    const v = row[f.name];
    if (typeof v === "string" && v.trim() !== "") return v.trim().length > 60 ? `${v.trim().slice(0, 59)}…` : v.trim();
  }
  return null;
}

/** The table with `view` among its own: a held view offered but not saved is saved as it's first changed. */
export function withOffered(table: ParsedTable, view: View | undefined): ParsedTable {
  if (!view || table.views.some((v) => v.id === view.id)) return table;
  return { ...table, views: [...table.views, view] };
}
