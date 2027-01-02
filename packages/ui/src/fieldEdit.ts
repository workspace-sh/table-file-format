// Editing a field and adding one, whatever draws the editor: what a type
// and an alignment are called, how a field's values can be shown (its
// `format`, SPEC section 2, "Field format"), what saving a field's formula
// stores, and the field a name and type become. The web field editor and
// table-gtk's both run these.

import { categoriesPatch, displayOf, displayPatch, formulaEngineSet, hasChoices, phoneCountries, PROFILE_SERVICES, profilesOf, rawChoices, type ProfileService } from "@workspace.sh/table-core";
import {
  compileFormula,
  currencyOf,
  enumValues,
  formatValue,
  formulaType, formulaTypeIfKnown,
  inputCurrency,
  type CompileResult,
  type DisplayOptions,
  type EnumColor,
  type EnumOption,
  type Field,
  type FieldAlignment,
  type FieldType,
  type Grid,
} from "@workspace.sh/table-core";

import { fieldKey } from "./fieldKey";
import { FORM_WORDS } from "./formWords";
import { FORMULA_DIALECT, typeFamily } from "./formulaCell";

/**
 * What each stored type is called on screen. The type names in the file
 * (string, integer and so on) stay as they are; these are only labels.
 */
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  string: "Text",
  integer: "Whole number",
  number: "Number",
  boolean: "Checkbox",
  date: "Date",
  datetime: "Date & time",
  time: "Time",
  year: "Year",
  yearmonth: "Month",
  array: "List",
  object: "Structured",
  duration: "Duration",
  geopoint: "Location",
  geojson: "Map shape",
  any: "Any value",
};

export function friendlyType(type: FieldType): string {
  return FIELD_TYPE_LABELS[type] ?? type;
}

/**
 * An alignment as people say it: the file stores `start` and `end` (D40),
 * which are Left and Right in a left-to-right layout and the other way
 * round in a right-to-left one.
 */
export function alignLabel(align: FieldAlignment, rtl: boolean): string {
  if (align === "center") return "Center";
  return (align === "start") !== rtl ? "Left" : "Right";
}

/** The alignments a field can be given; "auto" is none, the type's own. */
export const ALIGN_CHOICES = ["auto", "start", "center", "end"] as const;

/** A field's alignment set, or cleared back to its type's with "auto". */
export function alignPatch(choice: (typeof ALIGN_CHOICES)[number]): Partial<Field> {
  return { align: choice === "auto" ? undefined : choice };
}

// ─── Display formats ───────────────────────────────────────────────────

export type FormatFamily = "number" | "date" | "string" | null;

/** Which formats a type can take: numbers, dates or text. Null for none. */
export function formatFamily(type: FieldType): FormatFamily {
  if (type === "number" || type === "integer" || type === "year") return "number";
  if (type === "date" || type === "datetime") return "date";
  if (type === "string") return "string";
  return null;
}

/** The spec's closed vocabulary, per family. The empty value means "the default". */
export const FORMAT_CHOICES: Record<Exclude<FormatFamily, null>, { value: string; label: string }[]> = {
  number: [
    { value: "", label: "Plain number" },
    { value: "integer", label: "Whole number" },
    { value: "decimal", label: "Decimal places…" },
    { value: "percent", label: "Percent" },
    { value: "currency", label: "Currency…" },
    { value: "scientific", label: "Scientific…" },
    { value: "fraction", label: "Fraction" },
    { value: "duration:seconds", label: "Duration (seconds)" },
  ],
  date: [
    // Not set: the table leaves it to whoever shows it (the app's default).
    { value: "", label: "App's default" },
    { value: "iso", label: "ISO" },
    { value: "short", label: "Short" },
    { value: "long", label: "Long" },
    { value: "weekday", label: "With weekday" },
    { value: "relative", label: "Relative" },
  ],
  string: [
    { value: "", label: "Plain text" },
    { value: "markdown", label: "Markdown" },
    { value: "url", label: "Link" },
    { value: "email", label: "Email" },
    { value: "phone", label: "Phone" },
  ],
};

/**
 * ISO 4217 currency codes, from the platform's own Intl data so the list
 * never goes stale. Hermes and older engines lack supportedValuesOf, so a
 * short list of the commonest stands in there.
 */
export function currencyCodes(): string[] {
  try {
    if (typeof Intl.supportedValuesOf === "function") return Intl.supportedValuesOf("currency");
  } catch {
    // fall through
  }
  return ["AUD", "BRL", "CAD", "CHF", "CNY", "DKK", "EUR", "GBP", "HKD", "INR", "JPY", "KRW", "MXN", "NOK", "NZD", "SEK", "SGD", "USD", "ZAR"];
}

/** "British Pound" for GBP, in the reader's own language; the code alone if the platform can't say. */
export function currencyName(code: string, locale?: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The reader's own currency where the platform can tell, else US dollars. */
export function defaultCurrency(): string {
  try {
    const region = new Intl.Locale(Intl.NumberFormat().resolvedOptions().locale).maximize().region;
    const byRegion: Record<string, string> = { GB: "GBP", US: "USD", IE: "EUR", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", JP: "JPY", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", IN: "INR" };
    return (region && byRegion[region]) || "USD";
  } catch {
    return "USD";
  }
}

/** A field's format as a picker shows it: the family's choices, and what's chosen. */
export interface FormatState {
  family: Exclude<FormatFamily, null>;
  /** The choices, with their labels as shown (a formula's inherited currency, a date's example). */
  choices: { value: string; label: string }[];
  /** The chosen choice: "decimal", "currency" and "scientific" stand for any decimal:N, currency:XYZ and scientific:N. */
  kind: string;
  digits: number;
  /** The currency code, when the kind is currency. */
  code: string;
  /** Negatives shown in brackets (`:parens`, D53): only decimal and currency take it. */
  parens: boolean;
  /** Whether the chosen kind can show negatives in brackets. */
  takesParens: boolean;
  /**
   * Notes to show under the picker, about currency being a label, not a
   * conversion (D33): a `warn` when a formula is shown in a currency other
   * than its inputs', a `note` on any column with its own currency.
   */
  notes: { kind: "warn" | "note"; text: string }[];
  /** The format a choice becomes: decimal keeps its digits, currency its code or the inputs'. */
  choose(next: string): Partial<Field>;
  decimal(digits: number): Partial<Field>;
  currency(code: string): Partial<Field>;
  scientific(digits: number): Partial<Field>;
  /** Negatives in brackets, or with their sign. */
  setParens(on: boolean): Partial<Field>;
}

/**
 * How `field` can be shown, and what each choice sets. Null for a type
 * with no formats. `fields` lets a formula show its inputs' currency;
 * `display` gives dates their example, today, as this reader sees them.
 */
export function formatState(field: Field, fields: Field[], display: DisplayOptions & { dateFormat?: string }, today = new Date()): FormatState | null {
  const family = formatFamily(field.type);
  if (!family) return null;
  // Currency is a unit (D33): a formula shows its inputs' currency unless
  // told otherwise, and choosing another relabels without converting.
  const inherited = field.computed ? inputCurrency(field, { fields }) : undefined;
  const own = currencyOf(field);
  const title = field.title ?? field.name;
  const day = today.toISOString().slice(0, 10);
  const example = (token: string) => formatValue({ name: "example", type: "date", format: token || display.dateFormat || "iso" }, day, display);
  const choices = FORMAT_CHOICES[family]
    .map((o) =>
      o.value === "" && family === "number" && inherited
        ? { ...o, label: inherited === "mixed" ? "Plain number (inputs are in different currencies)" : `Same as inputs (${inherited})` }
        : o,
    )
    .map((o) => (family === "date" ? { ...o, label: `${o.label} (${example(o.value)})` } : o));
  const whole = displayOf(field) ?? "";
  // `:parens` (D53) says only how a negative looks: decimal:2:parens is decimal places, 2.
  const takes = (f: string) => f.startsWith("decimal:") || f.startsWith("currency:");
  const parens = whole.endsWith(":parens") && takes(whole);
  const current = parens ? whole.slice(0, -":parens".length) : whole;
  const kind = current.startsWith("decimal:") ? "decimal" : current.startsWith("currency:") ? "currency" : current.startsWith("scientific:") ? "scientific" : current;
  const digits = current.startsWith("decimal:") ? Number(current.slice("decimal:".length)) || 0 : current.startsWith("scientific:") ? Number(current.slice("scientific:".length)) || 0 : 2;
  const code = current.startsWith("currency:") ? current.slice("currency:".length).toUpperCase() : "";
  // A choice keeps the brackets when it can take them.
  const set = (format: string): Partial<Field> => displayPatch(field, format ? (parens && takes(format) ? `${format}:parens` : format) : "");
  const notes: FormatState["notes"] = [];
  if (own && inherited && inherited !== "mixed" && own !== inherited) {
    notes.push({ kind: "warn", text: `${title} is worked out from values in ${inherited}. Showing it in ${own} relabels the numbers; it doesn't convert them.` });
  }
  if (own && !field.computed) {
    notes.push({ kind: "note", text: "The currency labels these numbers. Changing it doesn't convert them. To convert, use a formula with a rate." });
  }
  return {
    family,
    choices,
    kind,
    digits,
    code,
    parens,
    takesParens: kind === "decimal" || kind === "currency",
    notes,
    choose(next) {
      if (next === "decimal") return set(`decimal:${digits}`);
      if (next === "scientific") return set(`scientific:${digits}`);
      // A formula's inputs decide its unit; only a column with nothing to
      // go on falls back to the reader's own currency.
      if (next === "currency") return set(`currency:${code || (inherited && inherited !== "mixed" ? inherited : defaultCurrency())}`);
      return set(next);
    },
    decimal: (d) => set(`decimal:${d}`),
    currency: (c) => set(`currency:${c}`),
    scientific: (d) => set(`scientific:${d}`),
    setParens: (on) => displayPatch(field, takes(current) ? (on ? `${current}:parens` : current) : whole),
  };
}

// ─── Constraints and choices ───────────────────────────────────────────

/** Required set or cleared; the constraints object goes when nothing's left in it. */
export function requiredPatch(field: Field, required: boolean): Partial<Field> {
  const c = { ...(field.constraints ?? {}) };
  if (required) c.required = true;
  else delete c.required;
  return { constraints: Object.keys(c).length ? c : undefined };
}

/** Whether a field takes a list of choices: a choice field, or a plain list. */
export function takesChoices(field: Field): boolean {
  return hasChoices(field) || (field.type === "array" && !field.relation);
}

/** A typed choice, trimmed, if it's new to the field; null when empty or already there. */
export function newChoice(field: Field, typed: string): string | null {
  const value = typed.trim();
  if (!value || enumValues(field).includes(value)) return null;
  return value;
}

/** The schema's choice colours (SPEC "enum colours"), for a choice's colour picker: "none" first. */
export const CHOICE_COLOURS: { value: "none" | EnumColor; label: string; color?: EnumColor }[] = [
  // Not "": an empty selection draws a native picker blank.
  { value: "none", label: "None" },
  ...(["gray", "brown", "red", "orange", "yellow", "lime", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink"] as const).map((c) => ({
    value: c,
    label: c === "gray" ? "Grey" : c[0]!.toUpperCase() + c.slice(1),
    color: c,
  })),
];

/** A field's choices written back, each with everything said of it (its label, colour, icon, picture), or the bare value when nothing is (SPEC "Choices"). */
export function choicesPatch(field: Field, next: EnumOption[]): Partial<Field> {
  return categoriesPatch(field, next.map((o) => (Object.entries(o).some(([key, said]) => key !== "value" && said !== undefined && said !== "") ? o : o.value)));
}

/** A choice's label as typed: none when it's empty or the value itself. */
export function choiceLabel(option: EnumOption, typed: string): EnumOption {
  const t = typed.trim();
  const { label: _old, ...rest } = option;
  return t && t !== option.value ? { ...rest, label: t } : rest;
}

/** A choice's colour as picked from CHOICE_COLOURS: "none" takes it away. */
export function choiceColour(option: EnumOption, picked: string): EnumOption {
  const { color: _old, ...rest } = option;
  return picked === "none" ? rest : { ...rest, color: picked as EnumColor };
}

/** The choices with the one at `from` moved to `to`; as they were when `to` is past either end. */
export function movedChoices(choices: EnumOption[], from: number, to: number): EnumOption[] {
  if (to < 0 || to >= choices.length || from === to) return choices;
  const next = choices.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

// ─── Formulas ──────────────────────────────────────────────────────────

/**
 * A field's formula, as typed in its editor: what it compiles to, and
 * what saving stores (with a new type when the formula's family changes).
 * `save` is absent when it doesn't compile or is what's stored already.
 */
export function fieldFormula(field: Field, fields: Field[], draft: string, grid?: Grid): { compiled: CompileResult; save?: Partial<Field> } {
  const compiled = compileFormula(draft, { fields: fields.map((f) => f.name), grid });
  if (!compiled.ok || compiled.stored === field.computed?.expr) return { compiled };
  // Only a type that is known changes the field's (formulaTypeIfKnown): a lookup's isn't, from here.
  const produced = formulaTypeIfKnown(compiled.expr, new Map(fields.map((f) => [f.name, f.type] as const)));
  return {
    compiled,
    save: {
      computed: { expr: compiled.stored, dialect: FORMULA_DIALECT },
      ...(produced !== null && typeFamily(produced) !== typeFamily(field.type) ? { type: produced } : {}),
    },
  };
}

// ─── New fields ────────────────────────────────────────────────────────

/**
 * What a new field can be, as people pick it: a stored type, or a kind of
 * field the format makes from one (a list of choices is an `array` with
 * `categories`, a file is a `string` with `attachment`), or a formula.
 */
export type AddableChoice = FieldType | Exclude<keyof typeof KINDS, FieldType> | "formula";

/** The kinds that aren't a bare stored type: the keys each sets on the field it makes. */
const KINDS = {
  longText: { label: "Long text", field: { type: "string", display: "markdown" } },
  choice: { label: "Choice", field: { type: "string", categories: [] } },
  list: { label: "List", field: { type: "array", categories: [] } },
  link: { label: "Link", field: { type: "string", format: "uri" } },
  email: { label: "Email", field: { type: "string", format: "email" } },
  phone: { label: "Phone", field: { type: "string", display: "phone" } },
  // Any of them, until whoever makes it says which.
  profile: { label: "Profile", field: { type: "string", format: "uri", profiles: PROFILE_SERVICES.filter((s) => s !== "other") } },
  file: { label: "Image or file", field: { type: "string", attachment: true } },
} as const satisfies Record<string, { label: string; field: Partial<Field> & { type: FieldType } }>;

type Kind = keyof typeof KINDS;

/** What a new field can be, in the picker's order. */
export const ADDABLE: readonly (FieldType | Kind)[] = [
  "string", "longText", "choice", "list",
  "integer", "number", "boolean",
  "date", "datetime", "time", "duration",
  "link", "email", "phone", "profile", "file",
  "any",
];

/** The stored types a new field can be (ADDABLE, its kinds as their types). */
export const ADDABLE_TYPES: FieldType[] = [...new Set(ADDABLE.map((c) => (c in KINDS ? KINDS[c as Kind].field.type : (c as FieldType))))];

export function addableChoices(): { value: AddableChoice; label: string }[] {
  return [
    ...ADDABLE.map((c) => ({ value: c as AddableChoice, label: c in KINDS ? KINDS[c as Kind].label : friendlyType(c as FieldType) })),
    { value: "formula", label: "Formula" },
  ];
}

/** The keys a choice sets on a new field: its type, and what makes it the kind it is. */
function keysOf(choice: Exclude<AddableChoice, "formula">): Partial<Field> & { type: FieldType } {
  if (!(choice in KINDS)) return { type: choice as FieldType };
  const { field } = KINDS[choice as Kind];
  // A fresh list of choices for each field, never one shared between them.
  if ("categories" in field) return { ...field, categories: [] };
  return "profiles" in field ? { ...field, profiles: [...field.profiles] } : { ...field };
}

/** The patch that takes a field's profiles on `service`, or no longer: added last, and the last one left stays. */
export function servicePatch(field: Pick<Field, "profiles">, service: ProfileService, on: boolean): Partial<Field> {
  const profiles = withService(field.profiles ?? [], service, on);
  return profiles.length > 0 ? { profiles } : {};
}

export function withService(services: readonly ProfileService[], service: ProfileService, on: boolean): ProfileService[] {
  const rest = services.filter((s) => s !== service);
  return on ? (services.includes(service) ? [...services] : [...rest, service]) : rest;
}

/** The services a profile may be on, as whoever makes a field picks them: one order, whatever is picked. */
export const SERVICE_CHOICES: readonly { value: ProfileService; label: string }[] = PROFILE_SERVICES.map((value) => ({ value, label: value === "other" ? "Any other link" : FORM_WORDS.services[value] }));

const countriesIn = new Map<string | undefined, { value: string; label: string }[]>();

/** Every country a phone number can be of, by its name in the reader's language; first, the person's own. */
export function phoneCountryChoices(locale?: string): { value: string; label: string }[] {
  const own = { value: "", label: "The person’s own" };
  if (!formulaEngineSet()) return [own];
  const made = countriesIn.get(locale);
  if (made) return made;
  let named: (code: string) => string = (code) => code;
  try {
    const names = new Intl.DisplayNames(locale, { type: "region" });
    named = (code) => names.of(code) ?? code;
  } catch {
    // No names here: their codes.
  }
  const all = [own, ...phoneCountries().map((value) => ({ value, label: named(value) })).sort((a, b) => a.label.localeCompare(b.label, locale))];
  countriesIn.set(locale, all);
  return all;
}

/** Whether an answer to `field` can be a phone number, whose country a question may say. */
export const takesPhone = (field: Field): boolean => displayOf(field) === "phone" || profilesOf(field).some((s) => s === "whatsapp" || s === "signal");

/** Whether a cell's value is nothing: absent, null, "" or an empty list. */
export function isBlankValue(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/**
 * Which picker choice a field is (addableChoices), or null for one the picker can't make: a
 * formula, a relation, a location and the like. What a field's settings offer to switch between.
 */
export function kindOf(field: Field): Exclude<AddableChoice, "formula"> | null {
  if (field.computed || field.relation) return null;
  if (hasChoices(field)) return field.type === "array" ? "list" : field.type === "string" ? "choice" : null;
  if (field.attachment) return "file";
  if (field.format === "uri") return profilesOf(field).length > 0 ? "profile" : "link";
  if (field.format === "email") return "email";
  if (displayOf(field) === "phone") return "phone";
  if (displayOf(field) === "markdown") return "longText";
  return ADDABLE.includes(field.type) ? field.type : null;
}

/**
 * The patch that makes `field` another picker choice: for a column with no values yet, so nothing
 * held is reread. Its type and what made it its kind go (a format, a display, its choices, rules
 * only its old type had), save being required; a choice and a list keep their choices between them.
 */
export function retypePatch(field: Field, choice: Exclude<AddableChoice, "formula">): Partial<Field> {
  if (kindOf(field) === choice) return {};
  const made = keysOf(choice);
  const kept = "categories" in made ? rawChoices(field) : undefined;
  return {
    format: undefined,
    display: undefined,
    profiles: undefined,
    attachment: undefined,
    categories: undefined,
    align: undefined,
    constraints: field.constraints?.required ? { required: true } : undefined,
    ...made,
    ...(kept ? { categories: kept } : {}),
  };
}

/** What a new field is called where nobody names it: "Field 3" in a table of two, or the next number no field there has. */
export function nextFieldName(fields: readonly Field[]): string {
  const taken = new Set(fields.flatMap((f) => [f.name.toLowerCase(), (f.title ?? f.name).toLowerCase()]));
  let n = fields.length + 1;
  while (taken.has(`field ${n}`) || taken.has(`field_${n}`)) n++;
  return `Field ${n}`;
}

/**
 * The field a name, a type and (for a formula) a formula make. What's
 * typed is the field's title; its stored key is made from it, never
 * clashing (`fieldKey`). A formula field can only be made once its formula
 * compiles: nothing that can't be stored canonically is written (D29).
 */
export function newField(options: {
  name: string;
  type: AddableChoice;
  formula?: string;
  existing: Set<string>;
  fields: Field[];
  grid?: Grid;
}): { key: string; compiled: CompileResult | null; field: Field | null } {
  const trimmed = options.name.trim();
  const key = fieldKey(trimmed, options.existing);
  const draft = options.formula ?? "";
  const compiled = options.type === "formula" && draft.trim() !== "" ? compileFormula(draft, { fields: [...options.existing], grid: options.grid }) : null;
  if (trimmed.length === 0) return { key, compiled, field: null };
  const title = key === trimmed ? {} : { title: trimmed };
  if (options.type !== "formula") return { key, compiled, field: { name: key, ...title, ...keysOf(options.type) } as Field };
  if (!compiled?.ok) return { key, compiled, field: null };
  const types = new Map(options.fields.map((f) => [f.name, f.type] as const));
  return {
    key,
    compiled,
    field: { name: key, ...title, type: formulaType(compiled.expr, types), computed: { expr: compiled.stored, dialect: FORMULA_DIALECT } },
  };
}

/** The decimal places a "Decimal places…" format offers. */
export const DECIMAL_PLACES = [0, 1, 2, 3, 4, 5, 6] as const;

/** A field deprecated, or not: off is no `deprecated` at all. */
export function deprecatedPatch(on: boolean): Partial<Field> {
  return { deprecated: on || undefined };
}
