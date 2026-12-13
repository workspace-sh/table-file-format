// Forms (SPEC section 4, "Forms"; D69): what a form asks for, whether an
// entry answers it, and an entry as a row. No UI and no networking. The
// engine answers (edn/crates/table/src/forms.rs), so every app and the form
// service accept and refuse the same entries; only `pattern`, which is a
// JavaScript RegExp, is asked here.

import type { Field, Row } from "./types.js";

/** One field as a form asks for it: what a person filling it in is given, and nothing else of the table. */
export interface FormField {
  /** The field's permanent id (D62), which an entry is matched by. */
  id: string;
  name: string;
  type: Field["type"];
  /** How a value has to be written: `email`, `uri`, `uuid`. */
  format?: string;
  /** What it's called here: the form's label, else the field's title, else its name. */
  label: string;
  help?: string;
  /** Required by the schema or by the form. */
  required: boolean;
  /** Its choices, in order; empty for none. On an `array` field, any number of them. */
  choices: { value: string; label: string; color?: string }[];
  /** The bounds its schema sets (SPEC section 2), for a control to show; checking them is `checkEntry`'s. */
  constraints: Pick<NonNullable<Field["constraints"]>, "minimum" | "maximum" | "exclusiveMinimum" | "exclusiveMaximum" | "minLength" | "maxLength" | "pattern">;
  /**
   * Set when entries can't hold this kind of value yet, and why. It's still
   * shown, saying so (SPEC: never left out silently).
   */
  unsupported?: "attachment" | "relation" | "type";
}

/**
 * A form as it's given to whoever fills it in. It carries nothing the person
 * shouldn't have: not the form's `filters`, not the table's other fields.
 */
export interface FormDefinition {
  /** The form view's id. */
  id: string;
  title: string;
  /** Markdown. */
  description?: string;
  fields: FormField[];
  entries: "one" | "many";
  max?: number;
  closes?: string;
  /** Markdown. */
  consent?: string;
  /** Markdown. */
  submitted?: string;
  retain?: string;
  "schema-version"?: number;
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
    | "value.min-length" | "value.max-length" | "value.pattern"
    /** It has to be agreed to, and wasn't. */
    | "entry.consent"
    /** Asked for, but entries can't hold this kind of value yet. */
    | "entry.unsupported"
    /** The form is closed. */
    | "entry.closed"
    // Only by whoever adds the entry to the table.
    | "value.unique" | "key.primary" | "key.unique"
    /** A filter of the form's held it back; `details.filter` is its place in the list. */
    | "entry.filtered"
    /** A field it was asked for has gone, or no longer takes its value. */
    | "entry.earlier-field"
    /** Not an entry for this form, or not an entry at all. */
    | "entry.malformed" | "entry.other-form";
  details: Record<string, string | number | boolean | null>;
  message: string;
}

/** Why a form can't work as it's written (SPEC section 9's warning): a problem of the view's, for whoever makes the form. */
export interface FormProblem {
  code: "form.no-fields" | "form.no-field" | "form.cannot-ask" | "form.required-not-asked" | "form.schema-required-not-asked" | "form.time-field" | "form.retain-without-time" | "form.closes" | "form.retain";
  /** The field's name, when it's about one. */
  field?: string;
  /** The form's key it's in: `fields`, `required`, `labels`, `help`, `time_field`, `filters`. */
  key?: string;
  message: string;
}

/** What adding an entry to a table comes to. */
export type EntryAnswer =
  /** It can be added: the row, with the form's fields and its time, and no others. */
  | { answer: "row"; row: Row }
  /** Its id is already a row's: the same entry again. Nothing to do. */
  | { answer: "already-there" }
  /** Kept apart for an owner: every problem, and the row it would be, with the values that fit. */
  | { answer: "held"; problems: EntryProblem[]; row: Row; earlier: { name: string; id: string; value: unknown }[] }
  /** Not an entry that can be read. */
  | { answer: "refused"; problems: EntryProblem[] };

/*
The functions, and the engine operations behind them (`call`):

  formProblems(schema: TableSchema, view: View): FormProblem[]                              forms.problems   { schema, view }
  formDefinition(schema: TableSchema, view: View): FormDefinition                           forms.definition { schema, view }
  checkEntry(form: FormDefinition, values, given: { consent?: boolean; now?: string }): EntryProblem[]
                                                                                            forms.check      { form, values, consent, now }
  makeEntry(form: FormDefinition, values, given: { id?: string; at?: string; consent?: boolean }): FormEntry
                                                                                            forms.entry      { form, values, id, at, consent }
  acceptEntry(table: Pick<ParsedTable, "schema" | "rows">, view: View, entry: unknown, given: { receivedAt: string }): EntryAnswer
                                                                                            forms.accept     { schema, view, entry, receivedAt, taken }
  appendRow(fs: TableFs, tableDir: string, row: Row): Promise<void>                         files; no engine
*/
