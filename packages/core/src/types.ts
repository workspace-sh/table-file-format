// ---- Schema ----

export type FieldType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "date"
  | "datetime"
  | "time"
  | "year"
  /** `YYYY-MM` (D67). */
  | "yearmonth"
  | "array"
  | "object"
  | "duration"
  | "geopoint"
  | "geojson"
  /** Any JSON value, each row its own kind, as a spreadsheet's column holds (D56). */
  | "any";

/**
 * Symbolic enum-chip color: one of 14 names (DECISIONS D43). Symbolic
 * (not hex) so each consumer maps the name onto its own light/dark
 * theme. See SPEC "Field constraints → enum".
 */
export type EnumColor =
  | "gray"
  | "brown"
  | "red"
  | "orange"
  | "yellow"
  | "lime"
  | "green"
  | "mint"
  | "teal"
  | "cyan"
  | "blue"
  | "indigo"
  | "purple"
  | "pink";

/**
 * Rich enum entry. The on-disk `enum` array may hold bare strings
 * (minimal form) or these objects; readers normalise both
 * via `enumOptions()`. Only `value` participates in validation and
 * sort/group order — `color` and `label` are display-only.
 */
export interface EnumOption {
  value: string;
  color?: EnumColor;
  label?: string;
}

export interface FieldConstraints {
  required?: boolean;
  unique?: boolean;
  /**
   * Allowed values. Each entry is either a bare string or an
   * `EnumOption` carrying display metadata (color, label). Mixed
   * arrays are legal. Normalise with `enumOptions()` / `enumValues()`
   * rather than reading this directly.
   */
  enum?: (string | EnumOption)[];
  /** Inclusive bounds: a number for numbers and years, a value of the field's type for dates, times, durations and year-months (SPEC section 2). */
  minimum?: number | string;
  maximum?: number | string;
  /** As `minimum` and `maximum`, the bound itself excluded. */
  exclusiveMinimum?: number | string;
  exclusiveMaximum?: number | string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

/**
 * Where a column's values sit, relative to the reading direction (D40):
 * `start` is the left in a left-to-right layout and the right in a
 * right-to-left one, so a table mirrors as a whole.
 */
export type FieldAlignment = "start" | "center" | "end";

export interface Field {
  /**
   * Its permanent identity (D62): minted by a writer, never shown, never
   * changed, unique among the table's fields. Links and merges hold on to it
   * whatever the field is called. Absent in a file written before D62; a
   * writer gives it one (`withFieldIds`).
   */
  id?: string;
  name: string;
  type: FieldType;
  title?: string;
  /** Hover-help / accessibility text. Display-only, passthrough. */
  description?: string;
  /**
   * How the stored value is written, as Table Schema means it (D68):
   * `email`, `uri`, `uuid` or `binary` for a string, `default` otherwise.
   * A file written before D68 may hold a display token here; read a
   * field's display with `displayOf()`, never this.
   */
  format?: string;
  /**
   * How the value is shown, from a closed vocabulary (SPEC "Field
   * display", D68): number (`decimal:2`, `percent`, `currency:USD`, …),
   * date (`short`, `long`, `relative`, …), string (`markdown`, `phone`).
   * Stored values stay raw. Read with `displayOf()`, render with
   * `formatValue()`; unknown tokens fall back to plain.
   */
  display?: string;
  /**
   * The choices the field offers (D68): bare values or `EnumOption`s with
   * a label and colour. A file written before D68 keeps them in
   * `constraints.enum`; read either with `enumOptions()`.
   */
  categories?: (string | EnumOption)[];
  /**
   * Emoji or symbolic name (`"calendar"`, `"money"`) shown beside the
   * field title. Display-only; consumers MAY ignore.
   */
  icon?: string;
  /**
   * Display alignment for the field's values. Optional; when absent,
   * readers use the per-type default (numerics at the end, booleans
   * centred, everything else at the start). Setting this explicitly
   * overrides the default.
   * Purely cosmetic — does not affect data validation or storage.
   */
  align?: FieldAlignment;
  constraints?: FieldConstraints;
  attachment?: boolean;
  relation?: {
    table: string;
    field: string;
    /**
     * `"one"` (default) — the row value is a single target id.
     * `"many"` — the row value is an array of target ids. Absent is
     * equivalent to `"one"` (backwards compatible).
     */
    cardinality?: "one" | "many";
  };
  /**
   * RESERVED — computed / formula field. Not yet implemented; readers
   * MUST tolerate its presence (a computed field with no evaluator
   * simply renders empty). See SPEC "Computed fields (reserved)" and
   * DECISIONS D21. Shape is provisional until an evaluator lands.
   */
  computed?: {
    expr: string;
    dialect: string;
  };
  deprecated?: boolean;
  [key: string]: unknown;
}

/**
 * Normalise a field's `enum` constraint to `EnumOption[]`, coercing
 * bare strings to `{ value }`. Returns `[]` when the field has no enum.
 * The single reader all consumers (validator, sort/group, UI chips)
 * should go through so both on-disk forms behave identically.
 */
export function enumOptions(field: Field | undefined): EnumOption[] {
  const raw = Array.isArray(field?.categories) ? field.categories : field?.constraints?.enum;
  if (!raw) return [];
  return raw.map((e) => (typeof e === "string" ? { value: e } : e));
}

/**
 * Just the enum values, in declared order — for membership checks and
 * enum-ordered sort/group. Strips the display metadata.
 */
export function enumValues(field: Field | undefined): string[] {
  return enumOptions(field).map((o) => o.value);
}

/**
 * Default display alignment for a given field type, following the
 * convention used by spreadsheet/database apps (Airtable, Sheets, etc.).
 * Numerics sit at the end so digits line up; booleans centre; everything
 * else at the start.
 */
export function defaultAlignFor(type: FieldType): FieldAlignment {
  switch (type) {
    case "integer":
    case "number":
    case "year":
      return "end";
    case "boolean":
      return "center";
    default:
      return "start";
  }
}

/**
 * Resolve a field's effective alignment: the explicit `align` annotation
 * if present, otherwise the type-based default. Returns "start" when the
 * field is undefined.
 */
export function effectiveAlign(field: Field | undefined): FieldAlignment {
  if (!field) return "start";
  return field.align ?? defaultAlignFor(field.type);
}

export interface TableSchema {
  fields: Field[];
  primaryKey?: string[];
  /** Combinations of fields no two rows may share; a row with any of them empty isn't checked (D67). */
  uniqueKeys?: string[][];
  missingValues?: string[];
  "schema-version"?: number;
  [key: string]: unknown;
}

// ---- Rows ----

export type Row = Record<string, unknown> & { id: string };

// ---- Views ----

export type ViewLayout = "table" | "board" | "gallery" | "calendar" | "list" | "chart" | "form";

/** Who a view is offered to (SPEC section 4, "Audience"; D69). Presentation, never access control. */
export type ViewAudience = "owners" | "members" | "link";

/** How a chart is drawn (SPEC section 4, "Charts"). */
export type ChartType = "bar" | "line" | "area" | "pie";
/** The periods a chart puts dates in. */
export type ChartBucket = "day" | "week" | "month" | "quarter" | "year";
/** A chart's mark as stored: Vega-Lite's names, `arc` being a pie. */
export type ChartMark = "bar" | "line" | "area" | "arc";
/** A Vega-Lite field definition, as much of it as a chart view stores. */
export interface ChartFieldDef {
  field?: string;
  type?: "nominal" | "ordinal" | "quantitative" | "temporal";
  /** A date's period: Vega-Lite's `timeUnit` (`utcyearmonth`, `yearmonth`, …). */
  timeUnit?: string;
  /** Vega-Lite's aggregate: `count`, `sum`, `mean`, `min`, `max`, `valid`, `missing`. */
  aggregate?: string;
  [key: string]: unknown;
}
/** The channels a chart view stores; any other is kept as written. */
export interface ChartEncoding {
  x?: ChartFieldDef;
  y?: ChartFieldDef;
  color?: ChartFieldDef;
  theta?: ChartFieldDef;
  [key: string]: unknown;
}

export type FilterOperator =
  | "eq" | "neq"
  | "gt" | "gte" | "lt" | "lte"
  | "contains" | "not_contains"
  | "starts_with" | "ends_with"
  | "empty" | "not_empty"
  | "in" | "not_in";

export interface ViewFilter {
  field: string;
  operator: FilterOperator;
  value?: unknown;
}

export interface ViewSort {
  field: string;
  direction: "asc" | "desc";
}

/** What a totals footer shows for a column. */
export type ViewTotal = "sum" | "average" | "min" | "max" | "count" | "count_empty";

export interface ViewGroup {
  field: string;
}

/** A block of a Sheet view's cells shown as one (D58): its corners, by field and row id. */
export interface ViewMerge {
  from: { field: string; row: string };
  to: { field: string; row: string };
}

export interface View {
  id: string;
  name: string;
  layout: ViewLayout;
  /** Who the view is offered to; `members` when absent. Read it with `audienceOf`. It hides nothing from anyone who has the files. */
  audience?: ViewAudience;
  /** It shows the table's held entries in place of its rows (SPEC section 4, "Held entries"): read it with `heldTable`. */
  held?: boolean;
  /** What a form view asks for besides its `fields` (SPEC section 4, "Forms"). */
  form?: ViewForm;
  fields?: string[];
  filter?: ViewFilter[];
  sort?: ViewSort[];
  group?: ViewGroup;
  /**
   * Manual row ordering by system id. When present and non-empty, takes
   * precedence over `sort` for the listed rows; rows not in the array
   * appear after, in their natural arrival order. Set by manual reorder
   * gestures (drag-and-drop in list/board-within-column views).
   */
  order?: string[];
  /**
   * Per-column widths in pixels, keyed by field name. Columns not listed
   * use the default flex distribution. Purely cosmetic — does not affect
   * data or schema. Set by column-resize gestures in table views.
   */
  columnWidths?: Record<string, number>;
  /**
   * The default body row height in pixels, for rows of a table view
   * that don't have their own in `rowHeights`. Rows show as many lines
   * of text as fit; the rest is clipped. Absent means one line.
   */
  rowHeight?: number;
  /**
   * Heights of single rows in pixels, keyed by row id, set by resizing
   * a selected row. A row not listed uses `rowHeight`; ids matching no
   * row are ignored. Display-only.
   */
  rowHeights?: Record<string, number>;
  /**
   * Show the table layout as a sheet: columns lettered A, B, C… and rows
   * numbered 1, 2, 3… in the order this view shows them, so a formula can
   * be typed as `=B7` (D29, D34). Display-only; coordinates are never
   * stored.
   */
  coordinates?: boolean;
  /**
   * A footer under a table layout, one calculation per column, over the
   * rows the view shows (SPEC section 4). Display-only; nothing is stored
   * but the choice.
   */
  totals?: Record<string, ViewTotal>;
  /**
   * Rows or cells coloured by their values (SPEC section 4, "Colour rules";
   * D53): the first rule that matches wins. Display-only.
   */
  colors?: ViewColorRule[];
  /** Rows this view leaves out by hand, by id (SPEC section 4, D58). A Sheet view keeps their numbers. */
  hidden?: string[];
  /** Rows and columns that stay put while the rest scroll (D58). Absent: the app's own choice. */
  frozen?: { columns?: number; rows?: number };
  /**
   * In a Sheet view, blocks of cells shown as one, with the value of the
   * top-left cell (SPEC section 4, D58): two corners, by field and row id.
   * The cells under a merge keep their values. Display-only.
   */
  merged?: ViewMerge[];
  board_field?: string;
  gallery_field?: string;
  calendar_field?: string;
  /**
   * Optional date-range bound on `layout: "calendar"` views. When set,
   * the calendar's prev / next navigation is locked to this window —
   * the user can't browse before `start` or after `end`. Initial cursor
   * snaps inside the range.
   *
   * Use cases: a project calendar locked to the project's duration,
   * a sprint view locked to a 2-week cycle, an event calendar locked
   * to the event week. None of Notion / Airtable / Google Calendar
   * supports this natively (they use filters to achieve a similar
   * effect); we surface it as a first-class view property because
   * Workspace's project-shaped use cases want it cheap.
   *
   * Dates are YYYY-MM-DD strings. Inclusive on both ends at month
   * granularity (cursor is clamped to first-of-month within the
   * range).
   */
  calendar_range?: { start: string; end: string };
  /**
   * The `date` or `datetime` field an entry ends on, for entries that span
   * days. Without it, or with an end before the start, an entry is one day.
   */
  calendar_end_field?: string;
  /**
   * A chart's mark, in Vega-Lite's words (SPEC section 4, "Charts"): `bar`, `line`, `area`, or
   * `arc` for a pie. `bar` when absent.
   */
  mark?: ChartMark;
  /** A chart's encoding, a subset of Vega-Lite's, with the view's rows as its data. Read and written through `chartSettings` and `chartPatch`. */
  encoding?: ChartEncoding;
  [key: string]: unknown;
}

/** A form view's own settings (SPEC section 4, "Forms"; D69). Its `fields` are the view's. */
/** How a form is shown, other than on one page (SPEC section 4, `pages`). */
export type FormPages = "sections" | "questions";

export interface ViewForm {
  /** The form's heading; the view's name when absent. */
  title?: string;
  /** Markdown, above the fields. */
  description?: string;
  /** How this form asks for a field, by its name. `fields` says which are asked for, and in what order. */
  questions?: Record<string, ViewFormQuestion>;
  /** How many entries each person may add; any number when absent. */
  max_per_person?: number;
  /** Entries don't say who sent them: members send the way anyone with the link does. Never with `max_per_person`. */
  anonymous?: boolean;
  /** The most entries taken through the form's links in all (1 to 1,000,000); other rows never count. Absent: the app's default. */
  max_answers?: number;
  /** An entry through the form's links needs the app's stronger check against spam too. */
  extra_check?: boolean;
  /** Shown a section or a question at a time; on one page when absent. Only how it's shown. */
  pages?: FormPages;
  /** A datetime with an offset, after which the form takes no entries. */
  closes?: string;
  /** Markdown: what a person agrees to by sending an entry. */
  consent?: string;
  /** A text field of the table, not asked for, given the id of the wording agreed to. */
  consent_field?: string;
  /** Text the form shows among its questions, in order. */
  sections?: ViewFormSection[];
  /** Markdown, shown once an entry is sent. */
  confirmation?: string;
  /** The send button's words, at most 40 characters; the app's own (in the reader's language) when absent. */
  send_label?: string;
  /** The `datetime` field given the time an entry was made. Never asked for. */
  time_field?: string;
  /** Who's asking, and what people are told of their answers. */
  about?: ViewFormAbout;
  /** How long an answer is kept, from when it's received: an ISO 8601 duration, or `until_deleted`. */
  retain?: string;
  /** When one may be kept longer than that, as people are told before they send. Absent: never. */
  retain_longer?: string;
  /** What holds an entry back for an owner to look at. Never given to anyone filling in the form. */
  hold?: ViewFormRule[];
  [key: string]: unknown;
}

/** What a form says of whoever is asking (SPEC section 4, "Who's asking"): plain text, as they wrote it. */
export interface ViewFormAbout {
  /** The person or organisation asking. */
  who?: string;
  /** How to reach them without the form: an email address, a phone number or a web address. */
  contact?: string;
  why?: string;
  /** The reason in law they may ask. */
  law?: string;
  /** Whether an answer has to be given, and what happens if it isn't. */
  must_answer?: string;
  /** Whether answers are passed on, or leave the country. */
  passed_on?: string;
  /** Who can be complained to. */
  complain?: string;
  links?: ViewFormLink[];
  [key: string]: unknown;
}

/** A page a form names: its `title`, and its https `address`, opened only when someone asks for it. */
export interface ViewFormLink {
  title?: string;
  address?: string;
  [key: string]: unknown;
}

/** How a form asks for one field. */
export interface ViewFormQuestion {
  /** What the field is called in this form; its title, or its name, when absent. */
  label?: string;
  /** A line shown with it. */
  help?: string;
  /** Whether an entry must fill it in, beside what the schema requires. */
  required?: boolean;
  /** What it asks of the person themselves, as one of HTML's autofill field names. */
  autocomplete?: string;
  /** Asked only when the answers to earlier questions meet every one of these. */
  when?: ViewFilter[];
  [key: string]: unknown;
}

/** A piece of a form's own text (SPEC section 4, "Text in a form"). */
export interface ViewFormSection {
  /** What a link within the form names. */
  id: string;
  title?: string;
  /** Markdown. */
  text?: string;
  /** The question it's shown above; absent, after the last. */
  before?: string;
  /** Only its title shows until it's opened. */
  folded?: boolean;
  /** Where `text` was copied from: a file in the same folder as the `.table`, by its name, and the id of its words then (`wordingId`). */
  from?: { file: string; id: string; [key: string]: unknown };
  /** Shown only when the answers to the form's questions meet every one of these. */
  when?: ViewFilter[];
  [key: string]: unknown;
}

/** One of a form's `hold` rules: an entry that meets every condition is held. */
export interface ViewFormRule {
  filter: ViewFilter[];
  [key: string]: unknown;
}

/** One colour rule of a view: rows meeting every condition of `filter` are coloured, or only their `field`'s cell. */
export interface ViewColorRule {
  filter: ViewFilter[];
  /** One of the choice colours; a reader shows one it doesn't know as `gray`. */
  color: EnumColor | string;
  /** The cell to colour; absent, the whole row. */
  field?: string;
}

/**
 * Who a view is offered to: its `audience`, with what SPEC section 4 says of
 * one that's absent (`members`), unknown (`owners`, the fewest people), or
 * `link` on a layout that isn't a form (`members`).
 */
export function audienceOf(view: Pick<View, "audience" | "layout"> & { held?: unknown }): ViewAudience {
  // Held entries are for the people who can edit the table, whatever the view says.
  if (view.held === true) return "owners";
  const said: unknown = view.audience;
  if (said === undefined || said === "members") return "members";
  if (said === "link") return view.layout === "form" ? "link" : "members";
  return "owners";
}

/**
 * The views an app lists for someone who is one of the table's owners or
 * isn't. What's left out is not hidden from them: they have the files.
 */
export function viewsOffered(views: readonly View[], owner: boolean): View[] {
  return owner ? [...views] : views.filter((v) => audienceOf(v) !== "owners");
}

// ---- Meta ----

export interface TableMeta {
  format?: "table";
  formatVersion?: number;
  title?: string;
  description?: string;
  created_at?: string;
  modified_at?: string;
  generator?: string;
  /**
   * A table's own: loops between its formulas worked out by repeating the
   * calculation, at most `max` times, until no value in them changes by more
   * than `change` (D60). Absent: a loop is #REF!.
   */
  iteration?: { max: number; change: number };
  /**
   * Where this was made from, when it was made from something else (D66):
   * a record of origin, which changes nothing about how it's read. Read it
   * with `sourceOf`, which ignores one that isn't well-formed.
   */
  source?: TableSource;
  [key: string]: unknown;
}

/** Where a table or bundle came from (SPEC section 5, D66). Every member is optional. */
export interface TableSource {
  /** An absolute URI: `https:`, `file:`, or any other scheme. */
  uri?: string;
  /** A media type: `text/csv`. */
  format?: string;
  /** When it was read, ISO 8601, as `created_at`. */
  retrieved_at?: string;
}

/** SPEC section 12: 3 since cells' own formulas (D52); 2 had no `cells/`, 1 one `rows.ndjson`. */
export const TABLE_FORMAT_VERSION = 3;

/**
 * The bundle's manifest: its root `meta.json` (SPEC section 5). A
 * table's own `meta.json` is a `TableMeta` without `format`,
 * `formatVersion` or `tables`, which describe the bundle.
 */
export interface BundleMeta extends TableMeta {
  /** The order tables are shown in, like a spreadsheet's sheet tabs. */
  tables?: string[];
}

// ---- Diagnostics ----

/**
 * One reported problem. Produced by `validate` / `validateBodies`
 * (constraint violations) and by `parseTable` (parse-level
 * skip-and-collect diagnostics — see SPEC section 3, "Reader error
 * contract"). For parse diagnostics, `rowIndex` is the ZERO-BASED
 * LINE NUMBER in rows.ndjson (pointing at the line to fix), or −1
 * for file-level problems (e.g. a malformed views.json).
 */
export interface ValidationError {
  rowIndex: number;
  rowId?: string;
  field?: string;
  message: string;
  /** What kind of problem it is, as `tableProblems` names it (a `ProblemCode`). */
  code?: string;
  /** For a line a reader couldn't use: its file, from the table's folder (`rows/0001.ndjson`), and its text. */
  file?: string;
  text?: string;
}

// ---- Held entries ----

/** Why an entry is held: a code, as an entry's problems have (SPEC section 4, "Held entries"). */
export interface HeldReason {
  code: string;
  field?: string;
  details: Record<string, string | number | boolean | null>;
}

/** A consent's wording, kept once (SPEC section 4, "Text in a form"). */
export interface AgreedWording {
  /** What a row's `consent_field` holds: made from `text`. */
  id: string;
  /** Markdown, everything that was agreed to. */
  text: string;
  /** When it was first agreed to here: a datetime with an offset. */
  since: string;
}

/** A form entry held for review: one line of `held.ndjson` (SPEC section 4, "Held entries"; D71). */
export interface HeldEntry {
  id: string;
  /** The form view's id. */
  form: string;
  /** When it was received, by the receiver's clock. */
  received: string;
  /** When its sender says it was made. */
  at?: string;
  reasons: HeldReason[];
  /** The row it becomes when it's added. */
  row: Row;
  /** Values it was asked for that no field takes now. */
  earlier?: { name: string; id: string; value: unknown }[];
}

/**
 * What's kept of an answer a form took: one line of `answers.ndjson` (SPEC
 * section 4, "What is kept of an answer").
 */
export interface Answer {
  /** Its row's id, or its held entry's. */
  id: string;
  /** The form view's id. */
  form: string;
  /** The day it was received, by the receiver's clock (YYYY-MM-DD). */
  received: string;
  /** The last day it's kept, fixed when it was received; absent when the form didn't say how long. */
  until?: string;
  /** The last day someone has kept it to since, past `until`: it counts only where its sender was told it might be (`lastDayOf`). */
  longer?: string;
  /** Which version of the form's information its sender was shown. */
  information?: string;
}

/** Something erased for good: one line of `erased.ndjson` (SPEC section 15). */
export interface Erasure {
  /** The erasure's own, which a value written after it names. */
  id: string;
  /** The row's id. */
  row: string;
  /** The field's `id`, when one field was erased and not the row. */
  field?: string;
  /** The day (YYYY-MM-DD). */
  on: string;
  /** Why: `asked` by whoever sent it, its time was up (`expired`), or someone chose to (`chosen`). Another is kept as it is. */
  reason: "asked" | "expired" | "chosen" | (string & {});
}

/** The changes to a row that a later one names (changes.ts). Only their ids. */
export interface RowSeen {
  /** Its latest edits: one, unless two were made apart. */
  last?: string[];
  /** The changes that deleted it, while it's deleted. */
  deleted?: string[];
  /** The changes that took it out of the held entries, while it's neither held nor a row. */
  taken?: string[];
}

// ---- Parsed Table ----

/** A line of `rows.ndjson` that couldn't be read as a row, and the row it came after (null: before every row). */
export interface UnreadLine {
  after: string | null;
  text: string;
}

/**
 * One line of a table's `cells/` (SPEC section 3, "A cell's own formula";
 * D52): the cell's row and field, and its formula in the stored form.
 * Keys this reader doesn't know are kept, for a writer to put back.
 */
export interface CellFormula {
  id: string;
  field: string;
  /** Its formula, in the stored form: absent for a line that's only a note. */
  expr?: string;
  /** A note on the cell, outside its value (D57). */
  note?: string;
  /** Absent means `table-expr-v1`. */
  dialect?: string;
  [key: string]: unknown;
}

export interface ParsedTable {
  schema: TableSchema;
  rows: Row[];
  views: View[];
  meta: TableMeta;
  /**
   * Optional long-form markdown bodies, keyed by row.id.
   * Each entry corresponds to a `bodies/{id}.md` file.
   * Rows without a body simply have no entry here.
   */
  bodies?: Record<string, string>;
  /**
   * Lines of `rows.ndjson` that couldn't be read as rows (a typo, a
   * merge-conflict marker), kept as they were: each after the row it
   * followed (`after` its id; null, before every row). A writer puts them
   * back where they were (SPEC section 3, "Reader error contract").
   */
  unread?: UnreadLine[];
  /**
   * Which rows each of its rows files held when it was read (SPEC section
   * 3, D51), in file order: a writer writes each row back to its file, and
   * only the files that changed. Absent for a new table, laid out from
   * `0001`.
   */
  rowFiles?: { name: string; ids: string[] }[];
  /**
   * Its `cells/` lines (SPEC section 3, D52), in the order read: every
   * one, a line whose row or field isn't there and a repeat included, for a
   * writer keeps them all. Which applies is `cellFormulas()`'s to say.
   */
  cells?: CellFormula[];
  /** Lines of `cells/` that couldn't be read, kept as they were. */
  unreadCells?: string[];
  /**
   * Set when the table's rows are not in `rows` (it is empty) but in the
   * bundle's index (SPEC section 8), as an app holds a large table:
   * how many there are, and a number that changes with every edit to
   * them. A writer leaves such a table's `rows.ndjson` alone.
   */
  /**
   * Set when the table was read without its rows (a reader's `rows:
   * "later"`): `rows` is empty until they're read, and `estimate` is about
   * how many there are, judged from the rows files' sizes and the start of
   * the first. A writer leaves such a table's rows files alone.
   */
  loading?: { estimate: number };
  indexed?: {
    count: number;
    version: number;
    /**
     * Fields an undo or redo has just brought back: the index has their
     * values, hidden since they were removed (alterIndex's `restore`).
     */
    restore?: string[];
    /**
     * Its index on this device was made from this same file and is taken as
     * it is: nothing is read, so nothing says it's being read.
     */
    kept?: true;
    /** Its rows as checked once its index was made (#867), kept with the index; "checking" while that's under way. */
    checked?: import("./problems.js").IndexCheck | "checking";
  };
  /**
   * Its edit history, as its `history/` files hold it, one after another
   * (SPEC section 14): carried whole, so a table that travels as an archive
   * keeps it. Set by the archive reader; the directory reader leaves the
   * files where they are. The directory writer puts this text there only
   * when there is no history yet, and changes one that is there only to
   * erase from it.
   */
  history?: string;
  /**
   * Its held entries, as `held.ndjson` holds them (SPEC section 4, "Held
   * entries"; D71): every line read, in order, a repeat included. Which are
   * shown is `heldEntries()`'s to say. Absent: the table has no file, and a
   * writer leaves the folder as it is; empty, a writer removes the file.
   */
  heldEntries?: HeldEntry[];
  /** Lines of `held.ndjson` that couldn't be read, kept as they were. */
  unreadHeld?: string[];
  /**
   * What forms' consents have been agreed to, as `agreed.ndjson` holds it
   * (SPEC section 4, "Text in a form"): every line read, a repeat included.
   * `agreedWordings()` says which count. Absent: the table has no file.
   */
  agreed?: AgreedWording[];
  /** Lines of `agreed.ndjson` that couldn't be read, kept as they were. */
  unreadAgreed?: string[];
  /** What's kept of each answer its forms took, as `answers.ndjson` holds it: every line read. `answers()` says which count. */
  answers?: Answer[];
  /** Lines of `answers.ndjson` that couldn't be read, kept as they were. */
  unreadAnswers?: string[];
  /**
   * What was erased from it, as `erased.ndjson` holds it (SPEC section 15).
   * A reader gives none of it back, and a writer never writes any: see
   * `withoutErased()`.
   */
  erased?: Erasure[];
  /** Lines of `erased.ndjson` that couldn't be read, kept as they were. */
  unreadErased?: string[];
  /**
   * The changes made to its rows that a later change names (`diffBundle`,
   * `applyChanges`), by row. Not in any file: whoever keeps one `.table` in
   * more than one place keeps it with its own copy of the table.
   */
  changed?: Record<string, RowSeen>;
  /**
   * Parse-level diagnostics from the skip-and-collect reader —
   * malformed NDJSON lines, rows missing a system id, malformed
   * optional files. Absent when the parse was clean. A caller that
   * wants strictness can treat a non-empty array as an error; the
   * default posture is to surface and continue.
   */
  diagnostics?: ValidationError[];
  path: string;
}

/**
 * A whole `.table`: one or more tables, each under `tables/<name>/`
 * (SPEC section 1, D37). `tables` is keyed by name; the order to show
 * them in is `tableOrder(bundle)`, not the object's key order.
 */
export interface ParsedBundle {
  meta: BundleMeta;
  tables: Record<string, ParsedTable>;
  /** Bundle-level problems: an unreadable manifest, a directory that isn't a table. */
  diagnostics?: ValidationError[];
  path: string;
  /**
   * What a single-file `.table` (SPEC section 13) holds besides what's
   * parsed: `attachments/`, each table's `history/`, and files no
   * reader knows, by path inside `<name>.table/`, as their bytes. A
   * single-file save writes them back as they are. A folder's stay on
   * disk, and aren't read here (`filesOfFolder` reads them to save the
   * folder as a single file).
   */
  files?: Record<string, Uint8Array>;
}
