// A form answered over a link, by an app that has the table open (SPEC
// section 4, "Forms"). The app's own link carries the questions out and the
// entries back; this says what each comes to, for any of its tables.
//
// Whoever sent an entry is waiting for the answer, and that answer MUST NOT
// tell them what's in the table. So an entry held for something only the
// table's editors can see (a value another row has, an email address seen
// before, a `hold` rule, a flood) is kept in the table's held entries (SPEC
// section 4, "Held entries"), and its sender is told it was received, as for
// one that's added.

import { agreedChange, agreedWording } from "./agreed.js";
import { answerChange, lastDay, sooner } from "./answers.js";
import type { BundleChange } from "./changes.js";
import { missingForPublic, type PublicPart } from "./formAbout.js";
import { acceptEntry, checkEntry, formDefinition, formProblems, informationText, wordingId, type FormDefinition, type FormProblem } from "./forms.js";
import { heldEntries, holdChange, MOST_HELD } from "./held.js";
import { audienceOf, type AgreedWording, type ParsedBundle, type ParsedTable, type View } from "./types.js";

/** Why a form can't be given a link: for whoever is making one. `message` is in English, for logs. */
export interface FormLinkProblem {
  code:
    | FormProblem["code"]
    /** Its `audience` isn't `link`: nobody said strangers may fill it in. */
    | "link.audience"
    /** It doesn't say all that a form open to anyone has to (SPEC section 4, "Who's asking"): what's `missing`. */
    | "link.about";
  field?: string;
  missing?: PublicPart[];
  message: string;
}

/** What taking an entry in comes to. Nothing here says anything of the table's rows, so it can be told to whoever sent it. */
export type TakenEntry =
  /** `changes` add the row: the entry's id is the row's, so two devices given one entry add one row. */
  | { answer: "added"; changes: BundleChange[] }
  /**
   * `changes` hold it for the table's editors (`held` with `to`): its sender is told it was received, in
   * the same words as for `added`.
   */
  | { answer: "held"; changes: BundleChange[] }
  /** It was added or held before, whether or not it has been deleted since: which isn't said. */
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

/** A form's problems that change only how it looks, never whether it can be shared or answered: the app's own words stand in, or what a link needs is asked for (`link.about`). */
const COSMETIC: ReadonlySet<FormProblem["code"]> = new Set(["form.send-label", "form.about", "form.retain"]);

function problemsOf(table: ParsedTable, view: View): FormLinkProblem[] {
  const out: FormLinkProblem[] = formProblems(table.schema, view).filter((p) => !COSMETIC.has(p.code));
  if (audienceOf(view) !== "link") out.push({ code: "link.audience", message: "the form isn't for anyone with a link to it" });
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
  if (at === null) return null;
  const missing = missingForPublic(formDefinition(at.table.schema, at.view));
  // Asked as a link is made, and only then: one people have already been given goes on working.
  return [...problemsOf(at.table, at.view), ...(missing.length > 0 ? [{ code: "link.about" as const, missing, message: `the form doesn't say ${missing.join(", ")}` }] : [])];
}

const isClosed = (form: FormDefinition, now: string): boolean => checkEntry(form, {}, { now }).some((p) => p.code === "entry.closed");

/** Whether it may be answered over a link now, whatever it was when the link was made. */
const isForLinks = (table: ParsedTable, view: View): boolean => !problemsOf(table, view).some((p) => p.code.startsWith("link."));

/** Whether its table holds as many entries as it keeps (`mostHeld`, else `MOST_HELD`): then its links answer as closed. */
const isFull = (table: ParsedTable, mostHeld: number | undefined): boolean => heldEntries(table).length >= (mostHeld ?? MOST_HELD);

/**
 * A linked form's questions, for whoever opened the link: `closed` once it
 * takes no entries, and null when the bundle has no such form. `now` is a
 * datetime with an offset. `mostHeld` is how many held entries its table
 * keeps before its links close (`MOST_HELD` unless given).
 */
export function formLinkQuestions(bundle: Tables, view: string, given: { now: string; mostHeld?: number }): FormDefinition | "closed" | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  if (!isForLinks(at.table, at.view) || isFull(at.table, given.mostHeld)) return "closed";
  const form = formDefinition(at.table.schema, at.view);
  return isClosed(form, given.now) ? "closed" : form;
}

/**
 * Take in an entry someone sent over a link: `entry` is its JSON text, trusted
 * in nothing, and `id` the id the link carried it under, which has to be its
 * own. Null when the bundle has no such form. Every row of the form's table
 * has to be in memory (`RowsNotLoadedError`).
 *
 * An entry that answers the form and is held for what only the table's
 * editors can see is held (`held`). `many` is set when this receiver has
 * taken more than that many through the form's links in the last minute,
 * which holds it too. With `mostHeld` (`MOST_HELD` unless given) held
 * already, the link answers as closed.
 *
 * `log` is every change the table's log holds: an entry it has had is never
 * added again, though it has been edited or deleted since (`already`).
 */
export function takeLinkedEntry(bundle: Tables, view: string, entry: string, given: { id: string; receivedAt: string; log: readonly BundleChange[]; many?: number; mostHeld?: number }): TakenEntry | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  if (!isForLinks(at.table, at.view)) return { answer: "closed" };
  return taken(at, entry, given, false);
}

/**
 * An entry a workspace member sent to form `view`, published to the
 * workspace's members (workspace-protocol#166), as a device that writes the
 * table takes it: the same checks as an entry from a link, for a form view
 * whoever its link audience is. Who could send it was the workspace's to
 * decide, before it reached here.
 *
 * Its sender was told it was sent, and nobody can be told otherwise now. So
 * whatever is wrong with it, it's held for the table's editors, however many
 * wait already, and never let go of unsaid: `invalid` is only for what isn't
 * an answer to this form at all, and `changed` and `closed` are for links.
 */
export function takeMemberEntry(bundle: Tables, view: string, entry: string, given: { id: string; receivedAt: string; log: readonly BundleChange[] }): TakenEntry | null {
  const at = formIn(bundle, view);
  if (at === null) return null;
  return taken(at, entry, given, true);
}

/** What holds an entry for its table's editors, rather than being said to its sender. */
const HELD_FOR_EDITORS: ReadonlySet<string> = new Set(["entry.held-by-rule", "value.unique", "key.primary", "key.unique", "email.repeated", "entry.many"]);

/** Keeping the wording an entry agreed to, when the table hasn't it. */
function keeping(name: string, table: ParsedTable, wording: AgreedWording | undefined): BundleChange[] {
  return wording && !agreedWording(table, wording.id) ? [agreedChange(name, wording)] : [];
}

/**
 * Whether the log has had entry `id`, as a row or held, or has deleted or erased it. By
 * the id alone, which a deletion names too: what was deleted needn't be kept
 * to know it by.
 */
function hasHad(log: readonly BundleChange[], id: string): boolean {
  return log.some((c) => ((c.op === "insert" || c.op === "delete") && c.row === id) || (c.op === "held" && c.id === id) || (c.op === "erase" && c.erasure.row === id));
}

/** An id made from a text: short, and nothing that could hold a message. */
const VERSION = /^[\w-]{1,128}$/;

/**
 * What's kept of an answer (SPEC section 4, "What is kept of an answer"), whether it's added or
 * held. Its last day is counted from the day it was received, for as long as its sender was told, or
 * as the form says now where that's shorter.
 */
function kept({ name, table, view }: { name: string; table: ParsedTable; view: View }, id: string, entry: string, receivedAt: string): BundleChange[] {
  const received = new Date(receivedAt).toISOString().slice(0, 10);
  const { information, retain } = JSON.parse(entry) as { information?: unknown; retain?: unknown };
  const until = [view.form?.retain, retain].map((d) => (typeof d === "string" ? lastDay(received, d) : undefined)).reduce(sooner);
  const version = typeof information === "string" && VERSION.test(information) ? information : undefined;
  // What it says is kept once, under that id, while the form still says it.
  const text = version === undefined ? undefined : informationText(formDefinition(table.schema, view));
  const now = text !== undefined && wordingId(text) === version ? { id: version!, text, since: receivedAt } : undefined;
  return [...keeping(name, table, now), answerChange(name, { id, form: view.id, received, ...(until !== undefined ? { until } : {}), ...(version !== undefined ? { information: version } : {}) })];
}

/** `sent`: its sender has been told it was, so it's held whatever is wrong with it. */
function taken(at: { name: string; table: ParsedTable; view: View }, entry: string, given: { id: string; receivedAt: string; log: readonly BundleChange[]; many?: number; mostHeld?: number }, sent: boolean): TakenEntry {
  const { name, table } = at;
  if (idOf(entry) !== given.id) return { answer: "invalid" };
  // Erased, or taken and deleted since, it's never taken again: a folder with no log still says so.
  if (hasHad(given.log, given.id) || table.erased?.some((e) => e.row === given.id) || table.answers?.some((a) => a.id === given.id)) return { answer: "already" };
  const result = acceptEntry(table, at.view, entry, { receivedAt: given.receivedAt, ...(given.many !== undefined ? { many: given.many } : {}) });
  switch (result.answer) {
    case "already-there":
      return { answer: "already" };
    case "refused":
      return { answer: "invalid" };
    case "held": {
      const has = (code: string) => result.problems.some((p) => p.code === code);
      if (!sent && has("entry.closed")) return { answer: "closed" };
      if (sent || result.problems.every((p) => HELD_FOR_EDITORS.has(p.code))) {
        if (!sent && isFull(table, given.mostHeld)) return { answer: "closed" };
        const id = result.row.id;
        const madeAt = sentAt(entry);
        return {
          answer: "held",
          changes: [
            ...keeping(name, table, result.wording),
            holdChange(name, {
              id,
              form: at.view.id,
              received: given.receivedAt,
              ...(madeAt !== undefined ? { at: madeAt } : {}),
              reasons: result.problems.map(({ message: _, ...p }) => p),
              row: result.row,
              ...(result.earlier.length > 0 ? { earlier: result.earlier } : {}),
            }),
            ...kept(at, id, entry, given.receivedAt),
          ],
        };
      }
      return { answer: has("entry.earlier-field") || has("entry.consent") ? "changed" : "invalid" };
    }
    case "row": {
      const { row } = result;
      return { answer: "added", changes: [...keeping(name, table, result.wording), { op: "insert", table: name, row: row.id, values: row, after: table.rows.at(-1)?.id ?? null }, ...kept(at, row.id, entry, given.receivedAt)] };
    }
  }
}

/** When its sender says it was made: the engine has checked it's a time. */
function sentAt(entry: string): string | undefined {
  try {
    const at = (JSON.parse(entry) as { at?: unknown } | null)?.at;
    return typeof at === "string" ? at : undefined;
  } catch {
    return undefined;
  }
}

function idOf(entry: string): unknown {
  try {
    return (JSON.parse(entry) as { id?: unknown } | null)?.id;
  } catch {
    return undefined;
  }
}
