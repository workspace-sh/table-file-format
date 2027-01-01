// Filling in a form (SPEC section 4, "Forms"; D69), whatever draws it: which
// control a question gets, what's typed as a value, which problems are said
// and when, and where focus goes. Whether an answer is right is not decided
// here: `check` says (table-core's forms, worked out by the engine), so a
// form accepts what the table will. Free of any renderer, as shared.ts.

import { completeSeconds, displayOf, formulaEngineSet, readPhone, readProfile, serviceOf, shownFields, shownSections, type ContactRead, type EntryProblem, type Field, type FormDefinition, type FormField, type FormSection, type ProfileService } from "@workspace.sh/table-core";

import { dateOfStored, storedOfDate } from "./dateEntry";
import type { DurationUnit, FormWords } from "./formWords";
import { inputHints, inputModeOf, type InputHints } from "./inputHints";

/**
 * What a question is answered with. `line` and `lines` are text, one line or
 * several; `one` is a list to choose from, all shown, and `pick` one that
 * opens; `list` is several values typed, one on each line; `profile` is a
 * name or a link, beside the service it's on (one service alone is a `line`).
 */
export type FormControl = "line" | "lines" | "number" | "checkbox" | "yesNo" | "date" | "datetime" | "time" | "month" | "duration" | "profile" | "one" | "pick" | "many" | "list" | "unsupported";

/**
 * Text allowed to be longer than this gets several lines to be written in: past the 255 characters
 * every one-line answer is allowed unless its form says otherwise (SPEC section 4).
 */
export const LONG_TEXT = 255;
/** More choices than this, for one answer, open as a list rather than filling the page. */
export const MOST_SHOWN_CHOICES = 8;

export function formControl(field: FormField): FormControl {
  if (field.unsupported) return "unsupported";
  if (field.type === "array") return field.choices.length > 0 ? "many" : "list";
  if (field.choices.length > 0) return field.choices.length > MOST_SHOWN_CHOICES ? "pick" : "one";
  switch (field.type) {
    case "string":
    case "any":
      if (namedServices(field).length > 1) return "profile";
      return field.format === undefined && (field.constraints.maxLength ?? 0) > LONG_TEXT ? "lines" : "line";
    case "number":
    case "integer":
    case "year":
      return "number";
    case "boolean":
      // A box left empty means no. Where an answer is needed, nobody's silence is taken for one.
      return field.required ? "yesNo" : "checkbox";
    case "date":
    case "datetime":
    case "time":
    case "duration":
      return field.type;
    case "yearmonth":
      return "month";
    default:
      return "unsupported";
  }
}

/** Whether nobody can send this form from here: an answer it needs can't be given. */
export function cannotSend(form: FormDefinition): boolean {
  return form.fields.some((f) => f.required && formControl(f) === "unsupported");
}

/** Which questions have to be answered, said above them: all, all but those marked, or nothing to say. */
export function requiredNote(form: FormDefinition): "all" | "some" | null {
  const asked = form.fields.filter((f) => formControl(f) !== "unsupported");
  if (asked.length < 2) return null;
  const needed = asked.filter((f) => f.required).length;
  return needed === asked.length ? "all" : needed === 0 ? null : "some";
}

// ---- What's typed ----

/**
 * An answer as it's being given: text as typed, a box ticked, or the choices
 * chosen. Two-part answers are one text: a month as "2026-05" with either
 * half empty, a duration as "90 minutes", a profile as "x @ada", its service
 * left out until one is picked.
 */
export type FormDraft = string | boolean | readonly string[];
export type FormDrafts = Readonly<Record<string, FormDraft | undefined>>;

const text = (draft: FormDraft | undefined): string => (typeof draft === "string" ? draft : "");

/** A value as the draft its question's control holds: for a form filled in before it's drawn. */
export function draftOf(field: FormField, value: unknown): FormDraft | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "boolean") return formControl(field) === "yesNo" ? (value ? "yes" : "no") : value;
  const typed = String(value);
  if (formControl(field) === "profile") return profileDraft("", typed);
  if (field.type === "date") return typed.slice(0, 10);
  if (field.type === "datetime") return typed.slice(0, 16);
  return typed;
}

/** The drafts a form starts with: what's known of the entry, for the questions it asks. */
export function initialDrafts(form: FormDefinition, values: Record<string, unknown> | undefined): FormDrafts {
  return Object.fromEntries(form.fields.flatMap((f) => {
    const draft = draftOf(f, values?.[f.name]);
    return draft === undefined ? [] : [[f.name, draft]];
  }));
}

/** Whether anything has been typed or chosen since a form started as `start`. */
export function draftsChanged(start: FormDrafts, now: FormDrafts): boolean {
  const said = (drafts: FormDrafts) => JSON.stringify(Object.entries(drafts).filter(([, v]) => v !== undefined && v !== "" && v !== false && !(Array.isArray(v) && v.length === 0)).sort(([a], [b]) => a.localeCompare(b)));
  return said(start) !== said(now);
}

/** The first question that's typed into, which a form opened to add something starts at. */
export function firstTyped(form: FormDefinition): string | undefined {
  return form.fields.find((f) => ["line", "lines", "number"].includes(formControl(f)))?.name;
}

/** A month's two halves, either of them empty. */
export function monthParts(draft: FormDraft | undefined): { year: string; month: string } {
  const typed = text(draft);
  const at = typed.lastIndexOf("-");
  return at < 0 ? { year: typed, month: "" } : { year: typed.slice(0, at), month: typed.slice(at + 1) };
}
export const monthDraft = (year: string, month: string): string => (year === "" && month === "" ? "" : `${year}-${month}`);

export const DURATION_UNITS: readonly DurationUnit[] = ["minutes", "hours", "days", "weeks", "months", "years"];

/** A duration's amount and unit; the unit its bounds are written in until one is chosen. */
export function durationParts(field: FormField, draft: FormDraft | undefined): { amount: string; unit: DurationUnit } {
  const typed = text(draft);
  const at = typed.lastIndexOf(" ");
  const unit = DURATION_UNITS.find((u) => u === typed.slice(at + 1));
  if (at >= 0 && unit) return { amount: typed.slice(0, at), unit };
  const bound = [field.constraints.maximum, field.constraints.exclusiveMaximum, field.constraints.minimum, field.constraints.exclusiveMinimum].find((b) => typeof b === "string") as string | undefined;
  return { amount: typed, unit: unitOf(bound) ?? "hours" };
}
export const durationDraft = (amount: string, unit: DurationUnit): string => `${amount} ${unit}`;

function unitOf(iso: string | undefined): DurationUnit | undefined {
  if (!iso) return undefined;
  const [day = "", time = ""] = iso.slice(1).split("T");
  const last = (time || day).at(-1);
  return time ? (last === "H" ? "hours" : "minutes") : ({ Y: "years", M: "months", W: "weeks", D: "days" } as const)[last as "Y"];
}

// ---- Profiles and phone numbers (SPEC section 2; D74) ----

/** The services a name can be on, which a person may have to pick from. Any other link says what it is. */
export const namedServices = (field: FormField): ProfileService[] => (field.profiles ?? []).filter((s) => s !== "other");

export const profileDraft = (service: ProfileService | "", typed: string): string => (service === "" && typed === "" ? "" : `${service} ${typed}`);

/** A profile's two halves: what's typed, and its service, which is what the typed text says by itself before the one picked. */
export function profileParts(field: FormField, draft: FormDraft | undefined): { service: ProfileService | ""; typed: string } {
  const all = text(draft);
  const at = all.indexOf(" ");
  const typed = at < 0 ? "" : all.slice(at + 1);
  const picked = (at < 0 ? all : all.slice(0, at)) as ProfileService | "";
  const says = typed.trim() === "" || !formulaEngineSet() ? undefined : readProfile(typed, field.profiles ?? []).value;
  return { service: (says !== undefined ? serviceOf(says, field.profiles) : undefined) ?? picked, typed };
}

/**
 * What's typed as a profile or a phone number, as it's sent, or why it can't be. Null for a question that
 * asks for neither, an answer not given, and while the engine is on its way. `locale` says the country of a
 * number typed without one, where the question doesn't.
 */
export function contactRead(field: FormField, draft: FormDraft | undefined, locale?: string): ContactRead | null {
  const phone = field.format === "phone";
  if ((!phone && !field.profiles?.length) || !formulaEngineSet()) return null;
  const { service, typed } = formControl(field) === "profile" ? profileParts(field, draft) : { service: "" as const, typed: text(draft) };
  if (typed.trim() === "") return null;
  const country = field.country ?? regionOf(locale);
  if (phone) return readPhone(typed, country);
  return readProfile(typed, field.profiles!, { ...(service ? { picked: service } : {}), ...(country ? { country } : {}) });
}

/** The country a locale names ("en-GB"), and none guessed for one that doesn't. */
function regionOf(locale: string | undefined): string | undefined {
  let named = locale;
  try {
    named ??= Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    // No locale: no country.
  }
  return /[-_]([A-Z]{2})(?![A-Za-z])/.exec(named ?? "")?.[1];
}

/** What an answer will be sent as, where that isn't what's typed: to be looked over before it goes. */
export function sentAs(field: FormField, draft: FormDraft | undefined, locale?: string): string | null {
  const value = contactRead(field, draft, locale)?.value;
  const typed = formControl(field) === "profile" ? profileParts(field, draft).typed : text(draft);
  return value !== undefined && value !== typed.trim() ? value : null;
}

/** Stands for a secret key wherever an answer goes: refused as one, and nobody's. */
const NOT_KEPT = "nsec1notkeptnotkept";

const MINUTES = { minutes: 1, hours: 60, days: 1440, weeks: 10080 } as const;

/** "1.5 hours" as "PT1H30M". Undefined for part of a month or a year, which has no one length. */
export function durationOf(amount: number, unit: DurationUnit): string | undefined {
  if (amount < 0 || !Number.isFinite(amount)) return undefined;
  if (unit === "months" || unit === "years" || Number.isInteger(amount)) {
    if (!Number.isInteger(amount)) return undefined;
    return { minutes: `PT${amount}M`, hours: `PT${amount}H`, days: `P${amount}D`, weeks: `P${amount}W`, months: `P${amount}M`, years: `P${amount}Y` }[unit];
  }
  let seconds = Math.round(amount * MINUTES[unit] * 60);
  const take = (size: number) => {
    const n = Math.floor(seconds / size);
    seconds -= n * size;
    return n;
  };
  const parts = (pairs: [number, string][]) => pairs.map(([n, u]) => (n > 0 ? `${n}${u}` : "")).join("");
  const days = parts([[take(86400), "D"]]);
  const time = parts([[take(3600), "H"], [take(60), "M"], [take(1), "S"]]);
  return days || time ? `P${days}${time ? `T${time}` : ""}` : "PT0S";
}

/**
 * A number as someone writes one: "1,200", "1 200,50", "−3", in their own
 * digits. What can't be read as one is null, never a guess: "1.5" is one and
 * a half in every language, since only a mark with three digits after it
 * that the language groups by can be grouping.
 */
export function readNumber(typed: string, locale?: string): number | null {
  let s = typed
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".")
    .replace(/[٬'’\s  ]/g, "")
    .replace(/^[−–]/, "-");
  const marks = s.replace(/[^.,]/g, "");
  if (marks !== "") {
    const last = marks.at(-1)!;
    const other = last === "." ? "," : ".";
    const count = marks.split(last).length - 1;
    if (marks.includes(other)) {
      // Both: the last is the decimal point, and the other groups.
      if (count > 1) return null;
      if (!grouped(s.slice(0, s.indexOf(last)), other)) return null;
      s = s.split(other).join("").replace(last, ".");
    } else if (count > 1 || (last === groupMark(locale) && grouped(s, last))) {
      if (!grouped(s, last)) return null;
      s = s.split(last).join("");
    } else {
      s = s.replace(last, ".");
    }
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const grouped = (s: string, mark: string) => new RegExp(`^[+-]?\\d{1,3}(\\${mark}\\d{3})+$`).test(s);

function groupMark(locale?: string): "," | "." | null {
  try {
    const shown = new Intl.NumberFormat(locale).format(1234567);
    return shown.includes(",") ? "," : shown.includes(".") ? "." : null;
  } catch {
    return ",";
  }
}

/** A web address typed without its "https://" is given it. Anything else stays as typed. */
export function tidyAddress(typed: string): string {
  const s = typed.trim();
  return /^[^\s/:@]+\.[^\s/:@.]{2,}(:\d+)?([/?#]\S*)?$/.test(s) ? `https://${s}` : s;
}

/** The answer as its field stores it; undefined for none. What can't be one is kept as typed, for `check` to refuse. */
export function entryValue(field: FormField, draft: FormDraft | undefined, locale?: string): unknown {
  const typed = text(draft).trim();
  const number = (s: string) => readNumber(s, locale) ?? s;
  switch (formControl(field)) {
    case "unsupported":
      return undefined;
    case "checkbox":
      return draft === true;
    case "yesNo":
      return typed === "" ? undefined : typed === "yes";
    case "many": {
      const chosen = Array.isArray(draft) ? (draft as readonly string[]) : [];
      const inOrder = field.choices.map((c) => c.value).filter((v) => chosen.includes(v));
      return inOrder.length > 0 ? inOrder : undefined;
    }
    case "list": {
      const lines = text(draft).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
      return lines.length > 0 ? lines : undefined;
    }
    case "one":
    case "pick":
      if (typed === "") return undefined;
      return field.type === "integer" || field.type === "number" || field.type === "year" ? number(typed) : typed;
    case "number":
      return typed === "" ? undefined : number(typed);
    case "time":
      return typed === "" ? undefined : completeSeconds("time", typed);
    case "datetime": {
      if (typed === "") return undefined;
      // Typed as a time where the person is, and sent as the moment it is, so it means the same to whoever reads it.
      const date = dateOfStored("datetime", typed);
      return date ? storedOfDate("datetime", date) : typed;
    }
    case "month": {
      const { year, month } = monthParts(draft);
      return year.trim() === "" || month === "" ? undefined : `${year.trim().padStart(4, "0")}-${month}`;
    }
    case "duration": {
      const { amount, unit } = durationParts(field, draft);
      if (amount.trim() === "") return undefined;
      const n = readNumber(amount, locale);
      return (n === null ? undefined : durationOf(n, unit)) ?? amount.trim();
    }
    case "profile":
    default: {
      const read = contactRead(field, draft, locale);
      if (read?.value !== undefined) return read.value;
      if (read?.problem.reason === "secret") return NOT_KEPT;
      const given = formControl(field) === "profile" ? profileParts(field, draft).typed.trim() : typed;
      if (given === "") return undefined;
      return field.format === "uri" && !field.profiles ? tidyAddress(given) : given;
    }
  }
}

/** Every answer given, by field name: what `check` and `onSubmit` are handed. */
export function entryValues(form: FormDefinition, drafts: FormDrafts, locale?: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of form.fields) {
    const value = entryValue(field, drafts[field.name], locale);
    if (value !== undefined) values[field.name] = value;
  }
  return values;
}

/** The longest limit that says something of how much is wanted. Past it (a form that set none can allow 20,000) it's only a limit. */
const WANTED = 5_000;

/** What's said of that: a count from the start where there are lines to write in ("740/1,000"), and words where it's only near the end. `spoken` is how a count is read out. */
export function roomSaid(field: FormField, left: number, words: Pick<FormWords, "charactersLeft" | "charactersOf" | "charactersOver">): { text: string; spoken: string; over: boolean } {
  if (left < 0) return { text: words.charactersOver(-left), spoken: words.charactersOver(-left), over: true };
  const spoken = words.charactersLeft(left);
  const most = field.constraints.maxLength ?? 0;
  return { text: most <= WANTED && formControl(field) === "lines" ? words.charactersOf(left, most) : spoken, spoken, over: false };
}

/**
 * How much room is left in an answer with a limit, where it's worth saying:
 * from the start where there are lines to write, as it says how much is
 * wanted; and near the end, or past it, on one line.
 */
export function roomLeft(field: FormField, draft: FormDraft | undefined): number | null {
  const most = field.constraints.maxLength;
  // What's typed isn't what's limited.
  if (field.format === "phone" || field.profiles) return null;
  if (most === undefined || (draft !== undefined && typeof draft !== "string")) return null;
  // Characters as the check counts them: Unicode code points, not UTF-16's units.
  const left = most - Array.from((draft ?? "").trim()).length;
  if (most <= WANTED && formControl(field) === "lines") return left;
  return left <= Math.max(10, Math.min(50, Math.floor(most / 5))) ? left : null;
}

// ---- The keyboard ----

/** Passwords, one-time codes and payment cards, which a form is no place for (SPEC section 4, "Forms"). */
const NEVER_FILLED_IN = /password|one-time-code|(^|\s)cc-/;

export interface FormInputHints extends Omit<InputHints, "autocapitalize"> {
  autocapitalize: "none" | "sentences" | "words";
  mode: ReturnType<typeof inputModeOf>;
  /** One of HTML's autofill field names, which other platforms map to their own content types. Absent: whatever the browser does by itself. */
  autocomplete?: string;
}

export function formInputHints(field: FormField): FormInputHints {
  // Only what the form says, or what the format leaves no doubt about: a guess from a field's name fills in the wrong thing.
  const said = field.autocomplete !== undefined && !NEVER_FILLED_IN.test(field.autocomplete) ? field.autocomplete : undefined;
  const profile = (field.profiles?.length ?? 0) > 0;
  const autocomplete = said ?? (field.format === "email" ? "email" : field.format === "phone" ? "tel" : field.format === "uri" && !profile ? "url" : undefined);
  const as: Field = { name: field.name, type: field.type, constraints: field.constraints };
  // A profile is a name as often as a link, and a WhatsApp one a number.
  if (profile ? field.profiles!.every((s) => s === "whatsapp") : field.format === "phone") as.display = "phone";
  else if (field.format && !profile) as.format = field.format;
  if (autocomplete !== undefined && /^tel(-national)?$/.test(autocomplete)) as.display = "phone";
  const hints = inputHints(as, { then: "next" });
  // A code, and nobody's year of birth needs a minus sign.
  const kind = field.type === "year" && !(Number(field.constraints.minimum) < 0) ? "integer" : hints.kind;
  const name = autocomplete !== undefined && /(^|-)name$/.test(autocomplete);
  const plain = kind !== "text" || displayOf(as) !== undefined || field.format !== undefined;
  return {
    ...hints,
    kind,
    mode: inputModeOf(kind),
    autocapitalize: name ? "words" : plain ? "none" : "sentences",
    autocorrect: !plain && !name,
    ...(autocomplete ? { autocomplete } : {}),
  };
}

// ---- Problems, and when they're said ----

/** The box a person ticks to agree, among the form's questions: no field's name, which can't hold a NUL. */
export const CONSENT = "\u0000consent";

/** One thing to put right: where, and what (`value.unfinished` besides an EntryProblem's codes: a date with a part missing). */
export interface FormTrouble {
  /** A field's name, or CONSENT. */
  at: string;
  code: EntryProblem["code"] | "value.unfinished";
  details: EntryProblem["details"];
}

export type FormCheck = (values: Record<string, unknown>, given: { consent: boolean }) => readonly EntryProblem[];
/** `note`: said under the form's own thanks, where being sent isn't the whole of it (it waits on this device for another to be online). */
export type FormAnswer = { ok: true; note?: string } | { ok: false; problems?: readonly EntryProblem[]; message?: string };

export interface FormState {
  drafts: FormDrafts;
  consent: boolean;
  /** Questions answered in part, as their control tells it: a date with no year can't be read as text. */
  unfinished: Readonly<Record<string, true>>;
  /** Questions typed in since they were last left. */
  typing: Readonly<Record<string, true>>;
  /** What's being said to be wrong, by question: the code, so it stops being said once that's right. */
  said: Readonly<Record<string, string>>;
  /** What whoever receives entries said was wrong, until that answer changes. */
  refused: readonly FormTrouble[];
  phase: "filling" | "sending" | "sent";
  /** What the host says of an entry just sent. */
  sentNote?: string;
  /** The last try to send it failed: with the host's reason, if it gave one. */
  failed: { code: "entry.closed" | "other"; message?: string } | null;
}

export const EMPTY_FORM: FormState = { drafts: {}, consent: false, unfinished: {}, typing: {}, said: {}, refused: [], phase: "filling", failed: null };

export interface FormContext {
  form: FormDefinition;
  check: FormCheck;
  locale?: string;
}

export type FormEvent =
  | { type: "answer"; at: string; draft: FormDraft | undefined; unfinished?: boolean }
  | { type: "consent"; agreed: boolean }
  /** Focus left the question: what's wrong with it can be said now. */
  | { type: "leave"; at: string; unfinished?: boolean }
  /** Send was pressed and something isn't right: everything wrong is said. */
  | { type: "tried"; /** The questions it's said of: those on one step. Absent: all of them. */ only?: readonly string[] }
  | { type: "sending" }
  | { type: "answered"; answer: FormAnswer }
  | { type: "another" };

/** Everything to put right now, said or not, in the order it's asked: one for each question, the first found. */
/** The form as it's asked of the answers so far: without the questions whose `when` they don't meet. */
export function askedForm(form: FormDefinition, drafts: FormDrafts, locale?: string): FormDefinition {
  if (!form.fields.some((f) => f.when)) return form;
  return { ...form, fields: shownFields(form, entryValues(form, drafts, locale)) };
}

/** The form's heading, as a place a link can be followed from and gone back to. */
export const TOP = "#top";

/** What a form draws between its heading and its consent, in order. */
export type FormPiece = { kind: "question"; field: FormField } | { kind: "section"; section: FormSection };

/**
 * The questions that are asked and the sections that are shown, as they're
 * drawn (SPEC section 4, "Text in a form"): a section above the question it
 * names in `before`, whether or not that one is asked just now, and after the
 * last when it names none. `asked` is `askedForm` over the same drafts.
 */
export function formPieces(form: FormDefinition, asked: FormDefinition, drafts: FormDrafts, locale?: string): FormPiece[] {
  const questions = new Set(asked.fields.map((f) => f.name));
  if (!form.sections?.length) return asked.fields.map((field) => ({ kind: "question", field }));
  const sections = shownSections(form, entryValues(asked, drafts, locale));
  const placed = (name: string | undefined) => (name !== undefined && form.fields.some((f) => f.name === name) ? name : null);
  const above = (name: string | null): FormPiece[] => sections.filter((s) => placed(s.before) === name).map((section) => ({ kind: "section", section }));
  return [...form.fields.flatMap((field) => [...above(field.name), ...(questions.has(field.name) ? [{ kind: "question" as const, field }] : [])]), ...above(null)];
}

export function formTroubles(state: FormState, context: FormContext): FormTrouble[] {
  const { check, locale } = context;
  // A question that isn't asked has nothing to say, whatever was typed into it before.
  const form = askedForm(context.form, state.drafts, locale);
  const found = new Map<string, FormTrouble>();
  const add = (t: FormTrouble) => {
    if (!found.has(t.at)) found.set(t.at, t);
  };
  for (const field of form.fields) if (isUnfinished(state, field)) add({ at: field.name, code: "value.unfinished", details: {} });
  for (const t of state.refused) add(t);
  for (const p of check(entryValues(form, state.drafts, locale), { consent: state.consent })) {
    const at = whereOf(form, p);
    // Said where the question would be, and nothing anyone here can put right (cannotSend).
    if (at === null || p.code === "entry.unsupported") continue;
    // Why, as it's read here, with the service picked and the country: the check has only what would be sent.
    const field = p.code === "value.format" ? form.fields.find((f) => f.name === at) : undefined;
    const why = field && contactRead(field, state.drafts[at], locale)?.problem;
    add({ at, code: p.code, details: why ? ({ ...why } as EntryProblem["details"]) : p.details });
  }
  return formStops(form).flatMap((at) => found.get(at) ?? []);
}

function whereOf(form: FormDefinition, p: EntryProblem): string | null {
  if (p.code === "entry.consent") return form.consent ? CONSENT : null;
  return p.field !== undefined && form.fields.some((f) => f.name === p.field) ? p.field : null;
}

function isUnfinished(state: FormState, field: FormField): boolean {
  if (formControl(field) === "month") {
    const { year, month } = monthParts(state.drafts[field.name]);
    return (year.trim() === "") !== (month === "");
  }
  return state.unfinished[field.name] === true;
}

/** The questions in the order they're gone through, each a place focus can go: the fields that can be answered, then the box to agree. */
export function formStops(form: FormDefinition): string[] {
  return [...form.fields.filter((f) => formControl(f) !== "unsupported").map((f) => f.name), ...(form.consent ? [CONSENT] : [])];
}

/** The question after this one; null after the last, where Return sends the form. */
export function nextStop(form: FormDefinition, at: string): string | null {
  const stops = formStops(form);
  return stops[stops.indexOf(at) + 1] ?? null;
}

/**
 * What's being said, of what's wrong: nothing while someone is still giving
 * an answer, then what's wrong with it once they leave it or try to send,
 * until that's put right.
 */
export function troublesSaid(state: FormState, troubles: readonly FormTrouble[]): FormTrouble[] {
  return troubles.filter((t) => state.said[t.at] === t.code);
}

const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => {
  if (!(key in record)) return record;
  const { [key]: _gone, ...rest } = record;
  return rest;
};
const marked = (record: Readonly<Record<string, true>>, key: string, on: boolean): Readonly<Record<string, true>> => (on ? { ...record, [key]: true } : without(record, key));

export function formReduce(state: FormState, event: FormEvent, context: FormContext): FormState {
  // Being sent: what's on its way is what's on screen.
  if (state.phase === "sending" && event.type !== "answered") return state;
  switch (event.type) {
    case "answer":
      return settle(
        {
          ...state,
          drafts: event.draft === undefined ? (without(state.drafts, event.at) as FormDrafts) : { ...state.drafts, [event.at]: event.draft },
          unfinished: marked(state.unfinished, event.at, event.unfinished === true),
          typing: marked(state.typing, event.at, true),
          refused: state.refused.filter((t) => t.at !== event.at),
        },
        event.at,
        context,
      );
    case "consent":
      return settle({ ...state, consent: event.agreed, refused: state.refused.filter((t) => t.at !== CONSENT) }, CONSENT, context);
    case "leave": {
      const left: FormState = {
        ...state,
        typing: without(state.typing, event.at),
        unfinished: event.unfinished === undefined ? state.unfinished : marked(state.unfinished, event.at, event.unfinished),
      };
      const trouble = formTroubles(left, context).find((t) => t.at === event.at);
      if (!trouble) return { ...left, said: without(left.said, event.at) };
      // Passed over without a word typed: it may be come back to, so it isn't a mistake yet.
      if (trouble.code === "value.required" && !state.typing[event.at] && !left.said[event.at]) return left;
      return { ...left, said: { ...left.said, [event.at]: trouble.code } };
    }
    case "tried": {
      const { only } = event;
      const said = Object.fromEntries(formTroubles(state, context).flatMap((t) => (!only || only.includes(t.at) ? [[t.at, t.code]] : [])));
      return { ...state, typing: {}, failed: null, said: only ? { ...Object.fromEntries(Object.entries(state.said).filter(([at]) => !only.includes(at))), ...said } : said };
    }
    case "sending":
      return { ...state, typing: {}, said: {}, failed: null, phase: "sending" };
    case "answered": {
      if (event.answer.ok) return { ...EMPTY_FORM, phase: "sent", ...(event.answer.note ? { sentNote: event.answer.note } : {}) };
      const problems = event.answer.problems ?? [];
      const refused = problems.flatMap((p): FormTrouble[] => {
        const at = whereOf(context.form, p);
        return at === null ? [] : [{ at, code: p.code, details: p.details }];
      });
      return {
        ...state,
        phase: "filling",
        refused,
        said: Object.fromEntries(refused.map((t) => [t.at, t.code])),
        failed: problems.some((p) => p.code === "entry.closed")
          ? { code: "entry.closed" }
          : refused.length > 0 && event.answer.message === undefined
            ? null
            : { code: "other", ...(event.answer.message !== undefined ? { message: event.answer.message } : {}) },
      };
    }
    case "another":
      return EMPTY_FORM;
  }
}

/** After an answer changes: what was said of it stops being said once it's no longer so. */
function settle(state: FormState, at: string, context: FormContext): FormState {
  const said = state.said[at];
  if (said === undefined) return state;
  return formTroubles(state, context).some((t) => t.at === at && t.code === said) ? state : { ...state, said: without(state.said, at) };
}
