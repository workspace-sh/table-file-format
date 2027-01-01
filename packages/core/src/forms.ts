// Forms (SPEC section 4, "Forms"; D69): what a form asks for, whether an
// entry answers it, and an entry as a row. No UI and no networking. The
// engine answers (edn/crates/table/src/forms.rs), so every app and the form
// service accept and refuse the same entries.

import { RowsNotLoadedError } from "./changes.js";
import { call, formulaEngineSet } from "./engine.js";
import { withFieldIds } from "./fieldIds.js";
import { newId } from "./id.js";
import { heldEntries } from "./held.js";
import type { AgreedWording, FormPages, ViewFilter, Field, ParsedTable, Row, TableSchema, View } from "./types.js";
import { valueMessage, type ValueProblem } from "./validator.js";

/** One field as a form asks for it: what a person filling it in is given, and nothing else of the table. */
export interface FormField {
  /** The field's permanent id (D62), which an entry is matched by. */
  id: string;
  name: string;
  type: Field["type"];
  /** How a value has to be written: `email`, `uri` or `uuid`. */
  format?: string;
  /** What it's called here: the form's label, else the field's title, else its name. */
  label: string;
  help?: string;
  /** What it asks of the person themselves, as HTML's autofill names it (`email`, `given-name`), for a control to offer. Never one for a password, a one-time code or a payment card. */
  autocomplete?: string;
  /** Required by the schema or by the form. A question with `when` isn't: see `required_when_asked`. */
  required: boolean;
  /** Asked only when the answers to earlier questions meet all of these (`shownFields`). */
  when?: { field: string; operator: string; value?: unknown }[];
  /** A question with `when` that has to be answered whenever it is asked. */
  required_when_asked?: boolean;
  /**
   * The personal detail it asks for: what its field or its `autocomplete` says it holds, else what its words can
   * only mean. Absent: nothing says it's one, which isn't to say that it isn't.
   */
  personal?: PersonalDetail;
  /** Its choices, in order; empty for none. On an `array` field, any number of them. */
  choices: { value: string; label: string; color?: string }[];
  /**
   * The bounds its schema sets (SPEC section 2), for a control to show; checking them is `checkEntry`'s.
   * `maxLength` is always there for text: the form's creator's, up to 20,000 characters, or one sized
   * to what the question asks (SPEC section 4, "Every question has a limit"). `maxItems` is a list's:
   * as many as its choices.
   */
  constraints: Pick<NonNullable<Field["constraints"]>, "minimum" | "maximum" | "exclusiveMinimum" | "exclusiveMaximum" | "minLength" | "maxLength" | "pattern"> & { maxItems?: number };
  /**
   * Set when entries can't hold this kind of value yet, and why. It's still
   * shown, saying so (SPEC: never left out silently).
   */
  unsupported?: "attachment" | "relation" | "type";
}

/** What a question can be known to ask of a person. */
export type PersonalDetail = "name" | "email" | "phone" | "address" | "birthday";

/** What a form says of whoever is asking (SPEC section 4, "Who's asking"), as it's given to the person filling it in: each one line of plain text. */
export interface FormAbout {
  who?: string;
  contact?: string;
  why?: string;
  law?: string;
  must_answer?: string;
  passed_on?: string;
  complain?: string;
  links?: { title: string; address: string }[];
}

/**
 * A form as it's given to whoever fills it in. It carries nothing the person
 * shouldn't have: not the form's `hold` rules, not the table's other fields.
 */
export interface FormDefinition {
  /** The form view's id. */
  id: string;
  title: string;
  /** Markdown. */
  description?: string;
  about?: FormAbout;
  fields: FormField[];
  /** How many entries each person may add; any number when absent. */
  max_per_person?: number;
  closes?: string;
  /** Markdown: everything that's agreed to, the sections the consent links to among it. An entry says it back. */
  consent?: string;
  /** Beside `consent` when that takes in sections: the words written beside the box. */
  consent_words?: string;
  /** Text shown among the questions, in the form's order. */
  sections?: FormSection[];
  /** Markdown, shown once an entry is sent. */
  confirmation?: string;
  /** The send button's words, trimmed; the app's own when absent. */
  send_label?: string;
  /** How long an answer is kept, as whoever is asking says: `until_deleted`, or an ISO 8601 duration from when it's received. */
  retain?: string;
  /** When one may be kept longer than that, in the words of whoever is asking. Absent: never. */
  retain_longer?: string;
  /** An entry through a link needs the app's stronger check against spam: a page asks the person for it. */
  extra_check?: true;
  /** Shown a section or a question at a time; on one page when absent. */
  pages?: FormPages;
  "schema-version"?: number;
}

/** Text among a form's questions (SPEC section 4, "Text in a form"). */
export interface FormSection {
  /** What a link within the form names: `[words](#id)`. */
  id: string;
  title?: string;
  /** Markdown. */
  text?: string;
  /** The question it's shown above; absent: after the last. */
  before?: string;
  /** Only its title shows until it's opened. */
  folded?: true;
  /** Shown only when earlier answers meet these; `shownSections` decides. */
  when?: ViewFilter[];
}

/** An entry as it travels (SPEC section 4, "An entry"). */
export interface FormEntry {
  id: string;
  form: string;
  at: string;
  "schema-version"?: number;
  /** Each field asked for: its name then, and its id. */
  asked: Record<string, string>;
  values: Record<string, unknown>;
  consent?: string;
  /** Which version of the form's information whoever filled it in was shown, by its id. */
  information?: string;
  /** How long they were told it's kept: the form's `retain` then. */
  retain?: string;
}

/**
 * One thing wrong with an entry. `code` is stable and `details` are what it
 * was checked against: an app writes its own words from them, as it does for
 * a table's problems (`tableProblems`). `message` is in English, for logs.
 */
export interface EntryProblem {
  /** The field's name; absent for the entry as a whole (`entry.*`). */
  field?: string;
  code:
    | "value.required" | "value.type" | "value.choice" | "value.format"
    | "value.minimum" | "value.maximum" | "value.exclusive-minimum" | "value.exclusive-maximum"
    | "value.min-length" | "value.max-length" | "value.pattern" | "value.max-items"
    /** It has to be agreed to, and wasn't; `details.agreed` is what was agreed to, when that was other words than the form has now. */
    | "entry.consent"
    /** Asked for, but entries can't hold this kind of value yet; `details.reason` is the field's `unsupported`. */
    | "entry.unsupported"
    /** The form is closed. */
    | "entry.closed"
    // Only by whoever adds the entry to the table.
    | "value.unique" | "key.primary" | "key.unique"
    /** An answer written as an email address is a row's or a held entry's already, in the same field, its letters' case ignored; `details.other` is whose. Not said of a field that's `unique`. */
    | "email.repeated"
    /** More came through the form's links in a minute than its receiver takes at once (`details.most`). */
    | "entry.many"
    /**
     * A `hold` rule of the form's held it back; `details.rule` is its place in the list, from 0.
     * `details.unreadable` is true when the rule can't be worked out: it holds every entry.
     */
    | "entry.held-by-rule"
    /**
     * A field it was asked for isn't one the form asks for now, or no longer takes its value (then
     * `details` has `expected` and `got`). `field` is its name, and `details.id` the id it was asked by.
     */
    | "entry.earlier-field"
    /** Not an entry for this form, or not an entry at all (`details.reason` says what of it can't be read). */
    | "entry.malformed" | "entry.other-form";
  details: Record<string, string | number | boolean | null>;
  message: string;
}

/** Why a form can't work as it's written (SPEC section 9's warning): a problem of the view's, for whoever makes the form. */
export interface FormProblem {
  code:
    /** It asks for nothing. */
    | "form.no-fields"
    /** It names a field the table hasn't. */
    | "form.no-field"
    /** It asks for a field nobody can fill in, or that entries can't hold yet. */
    | "form.cannot-ask"
    /** It has a question about a field it doesn't ask for. */
    | "form.question-not-asked"
    /** It doesn't ask for a field every row needs. */
    | "form.schema-required-not-asked"
    /** Its `time_field` can't hold the time. */
    | "form.time-field"
    /** Its `closes` isn't a datetime with an offset, so it never closes. */
    | "form.closes"
    /** Its `retain` is neither a length of time nor `until_deleted`. */
    | "form.retain"
    /** A `part` of its `about` is too long, isn't text, or is a link that isn't a web page's: it isn't shown. */
    | "form.about"
    /** Its `send_label` isn't words of at most 40 characters, so the app's own are shown. */
    | "form.send-label"
    /** A `hold` rule that can't be worked out, so every entry is held. */
    | "form.hold-rule"
    /** A question's `when` that can't be worked out, so it is asked of everyone and required from no one. */
    | "form.when"
    /** A `when` on a field every row needs, which is always asked. */
    | "form.when-required"
    /** A section that can't be shown: no id of its own, or nothing to show. */
    | "form.section"
    /** A section placed above a question the form doesn't ask: it's shown after the last. */
    | "form.section-before"
    /** A folded section with no title: it isn't folded. */
    | "form.section-folded"
    /** A section's condition that can't be worked out, or on one that's agreed to: it's always shown. */
    | "form.section-when"
    /** A link to a section there isn't. */
    | "form.link"
    /** Its `consent_field` can't hold which wording was agreed to. */
    | "form.consent-field"
    /** Longer than a form can be published or linked at. */
    | "form.too-long";
  /** The section's id, when it's about one. */
  section?: string;
  /** The field's name, when it's about one. */
  field?: string;
  /** Where the form says it. */
  key?: "fields" | "questions" | "time_field" | "hold" | "sections" | "consent_field" | "about";
  /** Which of `about`'s, for `form.about`. */
  part?: keyof FormAbout;
  message: string;
}

/** What adding an entry to a table comes to. */
export type EntryAnswer =
  /** It can be added: the row, with the form's fields and its time, and no others. */
  | { answer: "row"; row: Row; wording?: AgreedWording }
  /** Its id is already a row's: the same entry again. Nothing to do. */
  | { answer: "already-there" }
  /**
   * Kept apart for an owner: every problem, and the row it would be, with the values its fields can
   * hold, whatever else is wrong with them. The rest are `earlier`, with the name and id they were
   * asked by: between the two, no value the entry was asked for is lost.
   */
  | { answer: "held"; problems: EntryProblem[]; row: Row; earlier: { name: string; id: string; value: unknown }[]; wording?: AgreedWording }
  /** Not an entry that can be read. */
  | { answer: "refused"; problems: EntryProblem[] };

type Values = Readonly<Record<string, unknown>>;
type Details = EntryProblem["details"];
/** A problem as the engine finds it: its words are written here. */
type Found = Omit<EntryProblem, "message">;

/** The id a consent's wording is kept under: what a row's `consent_field` holds. */
export function wordingId(text: string): string {
  return call<string>("forms.wordingId", { text });
}

/**
 * The fields some form view of a table fills: its questions, and its `time_field`. Such a field holds
 * only values of its type, never a formula (SPEC section 9, "Forms"): in an editor `=` there is plain text,
 * and a cell formula there is a problem.
 */
export function formQuestionFields(views: readonly View[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const v of views ?? []) {
    if (v.layout !== "form") continue;
    for (const f of v.fields ?? []) out.add(f);
    const time = (v as { form?: { time_field?: unknown } }).form?.time_field;
    if (typeof time === "string") out.add(time);
  }
  return out;
}

const NO_QUESTIONS: readonly string[] = [];
const listed = new WeakMap<readonly View[], readonly string[]>();

/**
 * formQuestionFields as a list for a view's `formQuestions`: the same array for as long as the views are
 * the same, so a renderer can ask for it on every draw without its views seeing a new prop.
 */
export function formQuestionList(views: readonly View[] | undefined): readonly string[] {
  if (!Array.isArray(views)) return NO_QUESTIONS;
  let list = listed.get(views);
  if (!list) {
    const asked = formQuestionFields(views);
    list = asked.size === 0 ? NO_QUESTIONS : [...asked];
    listed.set(views, list);
  }
  return list;
}

/**
 * Why a form can't work as it's written, for whoever makes it (SPEC section 9): nothing when it can,
 * and nothing for a view that isn't a form. `tableProblems` says the same, as warnings.
 */
export function formProblems(schema: TableSchema, view: View): FormProblem[] {
  return call<Omit<FormProblem, "message">[]>("forms.problems", { schema, view }).map((p) => ({ ...p, message: formMessage(p) }));
}

/** The longest `retain_longer`, in characters: what `about`'s other texts may be. */
const MOST_LONGER = 500;

/**
 * A form as it's given to whoever fills it in. Safe to send to anyone: it holds only what the form
 * asks, and nothing else of the table. Throws when the view isn't a form.
 */
export function formDefinition(schema: TableSchema, view: View): FormDefinition {
  const definition = call<FormDefinition>("forms.definition", { schema: withFieldIds(schema), view });
  // Said of a length of time only, and in full or not at all.
  const { retain_longer: said, extra_check: extra, pages } = view.form ?? {};
  const longer = typeof said === "string" && definition.retain?.startsWith("P") ? said.trim() : "";
  return {
    ...definition,
    ...(longer !== "" && [...longer].length <= MOST_LONGER ? { retain_longer: longer } : {}),
    ...(extra === true ? { extra_check: true as const } : {}),
    ...(pages === "sections" || pages === "questions" ? { pages } : {}),
  };
}

/**
 * What's wrong with `values` (by the fields' names) as answers to a form, in the form's order, then
 * what's wrong with the entry as a whole. Nothing: it can be sent.
 *
 * - An empty value (absent, null, "", or a list with nothing in it) is no answer, and fails only a
 *   field that's required.
 * - `false` is an answer, and fills a required field. A control with two states, a checkbox, gives
 *   `false` while it's unticked; one that can be left alone gives nothing until it's answered.
 * - A value that can't be read as its field's type (text typed in a number's control) is given as it
 *   was typed, so that it's said to be wrong. Seconds are completed first (`completeSeconds`).
 * - `now`, a datetime with an offset, asks whether the form has closed. Not asked without it.
 *
 * `values` not in the form are left alone: `makeEntry` leaves them out.
 */
export function checkEntry(form: FormDefinition, values: Values, given: { consent?: boolean; now?: string } = {}): EntryProblem[] {
  const found = call<Found[]>("forms.check", { form, values: jsonOf(values), consent: given.consent === true, ...(given.now !== undefined ? { now: given.now } : {}) });
  if (found.some((p) => p.code === "entry.malformed")) return found.map((p) => said(p));
  return found.map((p) => said(p, own(values, p.field ?? "")));
}

/**
 * What a form tells people before they send (SPEC section 4, "Who's asking"), the whole of it as one
 * text: who's asking and why, how long it's kept, and its sections. Undefined where it tells nothing.
 * Two forms that say the same have the same text, so its id (`wordingId`) is a version of it.
 */
export function informationText(form: FormDefinition): string | undefined {
  const { about, retain, retain_longer } = form;
  if (!about && retain === undefined) return undefined;
  const said = (["who", "contact", "why", "law", "must_answer", "passed_on", "complain"] as const).flatMap((k) => (about?.[k] === undefined ? [] : [[k, about[k]] as const]));
  return JSON.stringify({
    ...(about ? { about: { ...Object.fromEntries(said), ...(about.links ? { links: about.links.map(({ title, address }) => ({ title, address })) } : {}) } } : {}),
    ...(retain !== undefined ? { retain } : {}),
    ...(retain_longer !== undefined ? { retain_longer } : {}),
    ...(form.sections?.length ? { sections: form.sections.map(({ title, text }) => ({ ...(title !== undefined ? { title } : {}), ...(text !== undefined ? { text } : {}) })) } : {}),
  });
}

/** Which version that is: the id its text is kept under. */
export function informationId(form: FormDefinition): string | undefined {
  const text = informationText(form);
  return text === undefined ? undefined : wordingId(text);
}

/**
 * `values` as an entry to send. It isn't checked (`checkEntry`), and leaves out empty values and any
 * not in the form. `id` is a new one unless it's given, and `at` (UTC, ending in `Z`) the time now:
 * an entry sent again has to have the id it had, so it's added once. It says which
 * version of the form's information they were shown, and how long they were told it's kept.
 */
export function makeEntry(form: FormDefinition, values: Values, given: { id?: string; at?: string; consent?: boolean } = {}): FormEntry {
  const information = informationId(form);
  const entry = call<FormEntry>("forms.entry", {
    form,
    values: jsonOf(values),
    id: given.id ?? newId(),
    at: given.at ?? new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    consent: given.consent === true,
  });
  return { ...entry, ...(information !== undefined ? { information } : {}), ...(form.retain !== undefined ? { retain: form.retain } : {}) };
}

/**
 * The fields a form asks for, given the answers so far (by name): what to draw, and to redraw as
 * answers change. A question with `when` is left out until the earlier answers call for it.
 */
export function shownFields(form: FormDefinition, values: Values): FormField[] {
  if (!form.fields.some((f) => f.when)) return form.fields;
  // Before the engine has loaded (a page draws the form while it's on its way), a question that waits on an
  // answer waits for it too.
  if (!formulaEngineSet()) return form.fields.filter((f) => !f.when);
  const names = new Set(call<string[]>("forms.shown", { form, values: jsonOf(values) }));
  // One that has to be answered while it's asked is drawn and marked as required.
  return form.fields.filter((f) => names.has(f.name)).map((f) => (f.required_when_asked ? { ...f, required: true } : f));
}

/**
 * The sections shown, given the answers so far, in the form's order. As with
 * questions, one that waits on an answer waits for the engine too.
 */
export function shownSections(form: FormDefinition, values: Values): FormSection[] {
  const all = form.sections ?? [];
  if (!all.some((s) => s.when)) return all;
  if (!formulaEngineSet()) return all.filter((s) => !s.when);
  const ids = new Set(call<string[]>("forms.shownSections", { form, values: jsonOf(values) }));
  return all.filter((s) => ids.has(s.id));
}

/** Text with half of a surrogate pair in it: not Unicode, and so not JSON. */
const HALF_A_PAIR = /[\uD800-\uDFFF]/u;

/**
 * What adding `entry` to a table comes to. `entry` is whatever was received, its JSON text or what
 * that parses to, and is trusted in nothing: whatever it is, there's an answer.
 *
 * - The form is `view` as it is now. An entry goes in as a row when it answers that, and is held when
 *   it doesn't; a value goes only into a field the form asks for now, by the id it was asked by.
 * - `receivedAt` (a datetime with an offset) is the receiver's own clock: an entry received after the
 *   form closed is held whatever time it says it was made. The row's `time_field` is the time it says,
 *   or `receivedAt` when that's earlier.
 * - A row is compared with the table's for `unique`, `primaryKey` and `uniqueKeys`, so `table.rows`
 *   has to be all of them: a table whose rows aren't in memory is refused (`RowsNotLoadedError`).
 *   An email address is compared with the rows' and the held entries' too (`email.repeated`), and an
 *   entry whose id is held already is `already-there`.
 * - `many`: set by a receiver that has taken more than this many through the form's links in the last
 *   minute, which holds it (`entry.many`).
 */
export function acceptEntry(table: Pick<ParsedTable, "schema" | "rows" | "heldEntries">, view: View, entry: unknown, given: { receivedAt: string; many?: number }): EntryAnswer {
  const { indexed, loading, path } = table as Partial<ParsedTable>;
  if (indexed || loading) throw new RowsNotLoadedError(path ?? "");
  const text = typeof entry === "string" ? entry : jsonOf(entry);
  const input = { schema: withFieldIds(table.schema), view, entry: HALF_A_PAIR.test(text) ? "" : text, receivedAt: given.receivedAt, ...(given.many !== undefined ? { many: given.many } : {}) };
  type Answer = { answer: "row"; row: Row; wording?: AgreedWording } | { answer: "already-there" } | { answer: "held"; problems: Found[]; row: Row; earlier: { name: string; id: string; value: unknown }[]; wording?: AgreedWording } | { answer: "refused"; problems: Found[] };
  // Asked first what to look for among the rows, then for good with what was found.
  const asked = call<Answer | { answer: "ask"; ask: Ask }>("forms.accept", input);
  const answer = asked.answer === "ask" ? call<Answer>("forms.accept", { ...input, taken: lookFor(asked.ask, table.rows, heldEntries(table)) }) : asked;
  if (answer.answer === "already-there") return answer;
  if (answer.answer === "refused") return { answer: "refused", problems: answer.problems.map((p) => said(p)) };

  if (answer.answer === "row") return answer;
  const { row } = answer;
  const field = new Map(table.schema.fields.map((f) => [f.name, f]));
  return { answer: "held", problems: answer.problems.map((p) => said(p, own(row, p.field ?? ""), field.get(p.field ?? ""))), row, earlier: answer.earlier, ...(answer.wording ? { wording: answer.wording } : {}) };
}

/** What the engine asks of a table's rows: whether one has the id, and which hold a unique field's value or a key's values already. */
interface Ask {
  id: string;
  unique: { field: string; value: unknown }[];
  /** A null value is a field the row hasn't. */
  keys: { fields: string[]; values: unknown[] }[];
  /** Answers written as email addresses, in lower case, to look for among the rows and the held entries. */
  emails?: { field: string; value: string }[];
}

/** The answer, each in the order asked: the row (or held entry) that holds it, or null. */
function lookFor(ask: Ask, rows: readonly Row[], held: readonly { row: Row }[]): { id: boolean; unique: (string | null)[]; keys: (string | null)[]; emails: (string | null)[] } {
  const unique: (string | null)[] = ask.unique.map(() => null);
  const keys: (string | null)[] = ask.keys.map(() => null);
  const asked = ask.emails ?? [];
  const emails: (string | null)[] = asked.map(() => null);
  const lookEmails = (row: Row) =>
    asked.forEach((e, i) => {
      const v = own(row, e.field);
      if (emails[i] === null && typeof v === "string" && v.toLowerCase() === e.value) emails[i] = row.id;
    });
  if (held.some((e) => e.row.id === ask.id)) return { id: true, unique, keys, emails };
  const compared = ask.unique.length > 0 || ask.keys.length > 0;
  for (const row of rows) {
    if (row.id === ask.id) return { id: true, unique, keys, emails };
    lookEmails(row);
    if (!compared) continue;
    ask.unique.forEach((u, i) => {
      if (unique[i] === null && sameStored(own(row, u.field), u.value)) unique[i] = row.id;
    });
    ask.keys.forEach((k, i) => {
      if (keys[i] === null && k.fields.every((f, n) => sameStored(own(row, f), k.values[n] ?? undefined))) keys[i] = row.id;
    });
  }
  for (const e of held) lookEmails(e.row);
  return { id: false, unique, keys, emails };
}

/** Whether two values are the same as validating a table compares them: by their JSON (SPEC section 2). */
const sameStored = (a: unknown, b: unknown): boolean => a === b || (typeof a === "object" && typeof b === "object" && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

const own = (values: Values, name: string): unknown => (Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined);

/** A value as JSON text. One that can't be written (it holds itself, or is nested past what a stack takes) is as one that can't be read. */
function jsonOf(value: unknown): string {
  try {
    // JSON has no NaN or Infinity, and would have null for them: a number that isn't one is said to be wrong, not left out.
    return JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : v)) ?? "";
  } catch {
    return "";
  }
}

const VALUE_CODES: ReadonlySet<string> = new Set<ValueProblem["code"]>([
  "value.required", "value.type", "value.choice", "value.minimum", "value.maximum", "value.exclusive-minimum", "value.exclusive-maximum", "value.min-length", "value.max-length", "value.pattern", "value.max-items",
]);

/** A problem with its words, in English, for logs. */
function said(p: Found, value?: unknown, field?: Field): EntryProblem {
  return { ...(p.field !== undefined ? { field: p.field } : {}), code: p.code, details: p.details, message: entryMessage(p.code, p.details, value, field) };
}

function entryMessage(code: EntryProblem["code"], details: Details, value: unknown, field: Field | undefined): string {
  if (VALUE_CODES.has(code)) return valueMessage(code as ValueProblem["code"], details, field ?? { type: String(details["expected"]) as Field["type"] }, value);
  switch (code) {
    case "value.format":
      return `isn't written as ${details["format"] === "uuid" ? "a UUID" : details["format"] === "uri" ? "a URI, with its scheme" : "an email address"}`;
    case "value.unique":
      return `must be unique: row ${details["other"]} has the same value`;
    case "key.primary":
    case "key.unique":
      return `${code === "key.primary" ? "primary key" : "unique key"} [${details["fields"]}] is the same as row ${details["other"]}'s`;
    case "entry.consent":
      return details["agreed"] === undefined ? "what the form asks to be agreed to wasn't" : "what was agreed to isn't what the form asks now";
    case "entry.unsupported":
      return `an entry can't hold this kind of value yet (${details["reason"]})`;
    case "entry.closed":
      return `the form closed at ${details["closes"]}`;
    case "entry.held-by-rule":
      return details["unreadable"] ? `the form's hold rule ${details["rule"]} can't be worked out, so it holds every entry` : `held by the form's hold rule ${details["rule"]}`;
    case "entry.earlier-field":
      return details["expected"] === undefined ? "the form doesn't ask for this field now" : `the field no longer takes this: expected type ${details["expected"]}, got ${details["got"]}`;
    case "email.repeated":
      return `the same email address as ${details["other"]}'s`;
    case "entry.many":
      return `more than ${details["most"]} answers came in a minute`;
    case "entry.other-form":
      return "it isn't an entry for this form";
    case "entry.malformed":
      return `it can't be read as an entry (${details["reason"]})`;
    default:
      return code;
  }
}

function formMessage(p: Omit<FormProblem, "message">): string {
  switch (p.code) {
    case "form.no-fields":
      return "the form asks for nothing: its fields name none a person can fill in";
    case "form.no-field":
      return `the form's ${p.key} names ${p.field}, which the table hasn't`;
    case "form.cannot-ask":
      return `the form asks for ${p.field}, which can't be filled in`;
    case "form.question-not-asked":
      return `the form has a question about ${p.field}, which isn't among its fields`;
    case "form.schema-required-not-asked":
      return `the form doesn't ask for ${p.field}, which every row needs: each entry will be held`;
    case "form.time-field":
      return `the form's time_field${p.field === undefined ? "" : `, ${p.field},`} isn't a datetime field it can fill in`;
    case "form.closes":
      return "the form's closes isn't a datetime with an offset, so it never closes";
    case "form.retain":
      return "the form's retain is neither an ISO 8601 duration of some length nor until_deleted";
    case "form.about":
      return `the form's about.${p.part} can't be shown: it's too long, isn't text, or has a link that isn't an https page's with words of its own`;
    case "form.send-label":
      return "the form's send_label isn't words of at most 40 characters, so the app's own are shown";
    case "form.hold-rule":
      return "one of the form's hold rules can't be worked out, so it holds every entry";
    case "form.when":
      return `the condition on ${p.field} can't be worked out (it may name only questions above it, and needs a value to compare with), so it's asked of everyone and required from no one`;
    case "form.section":
      return `a section of the form${p.section === undefined ? "" : ` (${p.section})`} can't be shown: it needs an id of its own, and a title or text`;
    case "form.section-before":
      return `the section ${p.section} is placed above a question the form doesn't ask, so it's shown after the last`;
    case "form.section-folded":
      return `the section ${p.section} has no title, so it can't be folded`;
    case "form.section-when":
      return `the condition on the section ${p.section} can't be used (it can't be worked out, or the section is agreed to), so it's always shown`;
    case "form.link":
      return `the form links to #${p.section}, and it has no such section`;
    case "form.consent-field":
      return `the form's consent_field, ${p.field}, can't hold which wording was agreed to: it needs a text field the form doesn't ask for`;
    case "form.too-long":
      return "the form is longer than one can be shared at (64 KiB)";
    case "form.when-required":
      return `${p.field} has a condition, but every row needs it, so it's always asked`;
  }
}
