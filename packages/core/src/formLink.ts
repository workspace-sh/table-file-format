// A form answered over a link, by an app that has the table open (SPEC
// section 4, "Forms"). The app's own link carries the questions out and the
// entries back; this says what each comes to, for any of its tables.
//
// Whoever sent an entry is waiting for the answer, and that answer MUST NOT
// tell them what's in the table. So a form that could hold an entry for
// something only its owners can see (a value another row has, a `hold` rule)
// can't be linked yet: there's nowhere to keep a held entry, and saying no
// would tell a stranger that the row is there.

import type { BundleChange } from "./changes.js";
import { acceptEntry, checkEntry, formDefinition, formProblems, type FormDefinition, type FormProblem } from "./forms.js";
import { audienceOf, type ParsedBundle, type ParsedTable, type View } from "./types.js";

/** Why a form can't be given a link: for whoever is making one. `message` is in English, for logs. */
export interface FormLinkProblem {
  code:
    | FormProblem["code"]
    /** Its `audience` isn't `link`: nobody said strangers may fill it in. */
    | "link.audience"
    /** It has `hold` rules, and entries they hold have nowhere to go yet. */
    | "link.hold"
    /** It asks for a field no two rows may share (`field`), and an entry with a value another row has would be held. */
    | "link.unique";
  field?: string;
  message: string;
}

/** What taking an entry in comes to. Nothing here says anything of the table's rows, so it can be told to whoever sent it. */
export type TakenEntry =
  /** `changes` add the row: the entry's id is the row's, so two devices given one entry add one row. */
  | { answer: "added"; changes: BundleChange[] }
  /** It was added before. */
  | { answer: "already" }
  | { answer: "closed" }
  /** It doesn't answer the form. */
  | { answer: "invalid" }
  /** It was made for questions, or a consent, that the form doesn't have now. */
  | { answer: "changed" };

type Tables = Pick<ParsedBundle, "tables">;

/** The form view with this id, and its table. Null when there's none, and when two tables have one: an entry must never go in the wrong one. */
function formIn(bundle: Tables, view: string): { name: string; table: ParsedTable; view: View } | null {
  const found = Object.entries(bundle.tables).flatMap(([name, table]) =>
    table.views.filter((v) => v.id === view && v.layout === "form").map((v) => ({ name, table, view: v })),
  );
  return found.length === 1 ? found[0]! : null;
}

/** A form's problems that change only how it looks, never whether it can be shared or answered: the app's own words stand in. */
const COSMETIC: ReadonlySet<FormProblem["code"]> = new Set(["form.send-label"]);

function problemsOf(table: ParsedTable, view: View): FormLinkProblem[] {
  const out: FormLinkProblem[] = formProblems(table.schema, view).filter((p) => !COSMETIC.has(p.code));
  if (audienceOf(view) !== "link") out.push({ code: "link.audience", message: "the form isn't for anyone with a link to it" });
  if (view.form?.hold?.length) out.push({ code: "link.hold", message: "the form holds some entries back, and a linked form can't yet" });
  const keys = [...(table.schema.primaryKey ? [table.schema.primaryKey] : []), ...(table.schema.uniqueKeys ?? [])];
  for (const name of view.fields ?? []) {
    const field = table.schema.fields.find((f) => f.name === name);
    if (field?.constraints?.unique === true || keys.some((key) => key.includes(name))) {
      out.push({ code: "link.unique", field: name, message: `"${name}" is unique, and a linked form can't keep back an entry with a value that's taken yet` });
    }
  }
  return out;
}

/** The forms meant for anyone with a link, for someone choosing one to share: each view's id and heading. */
export function formsForLinks(bundle: Tables): { view: string; title: string }[] {
  return Object.values(bundle.tables).flatMap((table) =>
    table.views.filter((v) => v.layout === "form" && audienceOf(v) === "link").map((v) => ({ view: v.id, title: v.form?.title || v.name })),
  );
}

/** Why a form can't be given a link: nothing when it can. Null when the bundle has no such form. */
export function formLinkProblems(bundle: Tables, view: string): FormLinkProblem[] | null {
  const at = formIn(bundle, view);
  return at === null ? null : problemsOf(at.table, at.view);
}

const isClosed = (form: FormDefinition, now: string): boolean => checkEntry(form, {}, { now }).some((p) => p.code === "entry.closed");

/** Whether it may be answered over a link now, whatever it was when the link was made. */
const isForLinks = (table: ParsedTable, view: View): boolean => !problemsOf(table, view).some((p) => p.code.startsWith("link."));

/**
 * A linked form's questions, for whoever opened the link: `closed` once it
 * takes no entries, and null when the bundle has no such form. `now` is a
 * datetime with an offset.
 */
export function formLinkQuestions(bundle: Tables, view: string, given: { now: string }): FormDefinition | "closed" | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  if (!isForLinks(at.table, at.view)) return "closed";
  const form = formDefinition(at.table.schema, at.view);
  return isClosed(form, given.now) ? "closed" : form;
}

/**
 * Take in an entry someone sent over a link: `entry` is its JSON text, trusted
 * in nothing, and `id` the id the link carried it under, which has to be its
 * own. Null when the bundle has no such form. Every row of the form's table
 * has to be in memory (`RowsNotLoadedError`).
 */
export function takeLinkedEntry(bundle: Tables, view: string, entry: string, given: { id: string; receivedAt: string }): TakenEntry | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  if (!isForLinks(at.table, at.view)) return { answer: "closed" };
  // A stranger's word for when they sent it is never kept: the row's time is when it arrived here.
  return taken(at, entry, given, true);
}

/**
 * An entry a workspace member sent to form `view`, published to the
 * workspace's members (workspace-protocol#166), as a device that writes the
 * table takes it: the same checks as an entry from a link, for a form view
 * whoever its link audience is. Who could send it was the workspace's to
 * decide, before it reached here.
 */
export function takeMemberEntry(bundle: Tables, view: string, entry: string, given: { id: string; receivedAt: string }): TakenEntry | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  return taken(at, entry, given);
}

function taken(at: { name: string; table: ParsedTable; view: View }, entry: string, given: { id: string; receivedAt: string }, receivedTime = false): TakenEntry {
  const { name, table } = at;
  const result = acceptEntry(table, at.view, entry, { receivedAt: given.receivedAt });
  if (idOf(entry) !== given.id) return { answer: "invalid" };
  switch (result.answer) {
    case "already-there":
      return { answer: "already" };
    case "refused":
      return { answer: "invalid" };
    case "held": {
      const has = (code: string) => result.problems.some((p) => p.code === code);
      if (has("entry.closed")) return { answer: "closed" };
      return { answer: has("entry.earlier-field") || has("entry.consent") ? "changed" : "invalid" };
    }
    case "row": {
      const timeField = (at.view as { form?: { time_field?: string } }).form?.time_field;
      const row = receivedTime && timeField !== undefined && timeField in result.row ? { ...result.row, [timeField]: given.receivedAt } : result.row;
      return { answer: "added", changes: [{ op: "insert", table: name, row: row.id, values: row, after: table.rows.at(-1)?.id ?? null }] };
    }
  }
}

function idOf(entry: string): unknown {
  try {
    return (JSON.parse(entry) as { id?: unknown } | null)?.id;
  } catch {
    return undefined;
  }
}
