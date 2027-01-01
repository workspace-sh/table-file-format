// The rules behind the view settings panel (#86 step 6), kept apart from
// React so they can be tested on their own: which operators a field can
// use, how a typed filter value becomes a stored one, and which field a
// layout starts from. Views are SPEC section 4.

import { chartPatch, chartSettings, hasChoices } from "@workspace.sh/table-core";
import type { TextFiles } from "./aboutEdit";
import { enumOptions, type ChartBucket, type ChartType, type EnumColor, type Field, type FieldType, type FilterOperator, type ProfileService, type TableSchema, type View, type ViewColorRule, type ViewFilter, type ViewForm, type ViewFormSection, type ViewLayout, type ViewSort, type ViewTotal } from "@workspace.sh/table-core";
import { newField, type AddableChoice } from "./fieldEdit";
import { fieldKey } from "./fieldKey";
import { totalKindsFor } from "./display";

export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  eq: "is",
  neq: "is not",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  contains: "contains",
  not_contains: "doesn't contain",
  starts_with: "starts with",
  ends_with: "ends with",
  empty: "is empty",
  not_empty: "is not empty",
  in: "is any of",
  not_in: "is none of",
};

const NUMERIC: FieldType[] = ["number", "integer", "year", "duration"];
const DATES: FieldType[] = ["date", "datetime", "time"];

/** The operators that mean something for this field. */
export function operatorsFor(field: Field | undefined): FilterOperator[] {
  const type = field?.type ?? "string";
  if (type === "boolean") return ["eq", "neq", "empty", "not_empty"];
  // Any kind of value (D56): what text and numbers are asked, more or less than comparing like with like.
  if (type === "any") return ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "not_contains", "empty", "not_empty", "in", "not_in"];
  // A list (a multi-select, say) is asked about its items (D35).
  if (type === "array") return ["contains", "not_contains", "in", "not_in", "empty", "not_empty"];
  if (NUMERIC.includes(type) || DATES.includes(type)) {
    return ["eq", "neq", "gt", "gte", "lt", "lte", "empty", "not_empty", "in", "not_in"];
  }
  if (hasChoices(field)) return ["eq", "neq", "in", "not_in", "empty", "not_empty"];
  return ["eq", "neq", "contains", "not_contains", "starts_with", "ends_with", "empty", "not_empty", "in", "not_in"];
}

/** `empty` and `not_empty` stand alone; everything else compares with a value. */
export function takesValue(operator: FilterOperator): boolean {
  return operator !== "empty" && operator !== "not_empty";
}

function one(field: Field | undefined, raw: string): unknown {
  const text = raw.trim();
  const type = field?.type ?? "string";
  if (type === "boolean") return text.toLowerCase() === "true";
  if (NUMERIC.includes(type)) {
    const n = Number(text);
    return text !== "" && Number.isFinite(n) ? n : text;
  }
  // Any kind (D56): a number typed is a number, so more or less than compares numbers.
  if (type === "any" && /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

/**
 * What a typed value is stored as: a number for a numeric field, a boolean
 * for a yes/no one, and for "is any of" / "is none of" a list, typed
 * comma-separated.
 */
export function filterValueFrom(field: Field | undefined, operator: FilterOperator, raw: string): unknown {
  if (!takesValue(operator)) return undefined;
  if (operator === "in" || operator === "not_in") {
    return raw
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map((part) => one(field, part));
  }
  return one(field, raw);
}

/** A stored value as it's typed back in the box. */
export function filterValueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ");
  return value === undefined || value === null ? "" : String(value);
}

/**
 * The field a layout is drawn from when it's chosen: a board's columns
 * (an enum, else any text field), a calendar's dates. Null when the table
 * has none, and the layout isn't offered.
 */
export function layoutFieldFor(layout: ViewLayout, schema: TableSchema): string | null {
  const live = schema.fields.filter((f) => !f.deprecated);
  if (layout === "board") {
    return (live.find((f) => hasChoices(f)) ?? live.find((f) => f.type === "string"))?.name ?? null;
  }
  if (layout === "calendar") return live.find((f) => f.type === "date" || f.type === "datetime")?.name ?? null;
  if (layout === "chart") return (live.find((f) => hasChoices(f) && f.type !== "array") ?? chartFields(live).x[0])?.name ?? null;
  return null;
}

/** The fields a chart can be made from: its categories, its series (no dates or amounts, whose values are rarely the same twice), and what it measures. */
export function chartFields(live: Field[]): { x: Field[]; series: Field[]; y: Field[] } {
  const x = live.filter((f) => f.type !== "array" && f.type !== "object" && f.type !== "geojson" && !f.attachment && !(f.computed && f.type === "any"));
  return {
    x,
    series: x.filter((f) => f.type === "string" || f.type === "boolean"),
    y: live.filter((f) => totalKindsFor(f).includes("sum")),
  };
}

export const CHART_TYPE_LABELS: Record<ChartType, string> = { bar: "Bar", line: "Line", area: "Area", pie: "Pie" };
export const CHART_BUCKET_LABELS: Record<ChartBucket, string> = { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" };
/** What a chart can make of its numbers. */
export const CHART_TOTALS: ViewTotal[] = ["sum", "average", "min", "max"];

/** What a chart measures: a field's total, or, with no field, how many rows there are. */
export function chartYPatch(view: View, field: string | undefined, total?: ViewTotal, schema?: TableSchema): Partial<View> {
  return chartPatch(view, { y: field ? { field, total: total ?? chartSettings(view).y?.total ?? "sum" } : undefined }, schema);
}

/** The layouts a picker offers. */
export const LAYOUTS: ViewLayout[] = ["table", "board", "list", "gallery", "calendar", "chart", "form"];

/** The choices a board starts with, where the table has no column of choices. */
const BOARD_CHOICES = ["To do", "In progress", "Done"];

const isDate = (f: Field) => f.type === "date" || f.type === "datetime";

/** Whether this view already names a column its layout can be drawn from. */
function hasItsColumn(layout: ViewLayout, view: View, schema: TableSchema): boolean {
  const live = schema.fields.filter((f) => !f.deprecated);
  if (layout === "calendar") return live.some((f) => f.name === view.calendar_field && isDate(f));
  return live.some((f) => f.name === view.board_field && f.type === "string" && !f.relation);
}

/**
 * The column a layout needs that the table hasn't, which choosing it adds: a
 * calendar's Date, a board's Status. Null when there's one it can be drawn
 * from, and for every other layout.
 */
export function columnToAdd(layout: ViewLayout, view: View, schema: TableSchema): Field | null {
  if ((layout !== "board" && layout !== "calendar") || hasItsColumn(layout, view, schema)) return null;
  const live = schema.fields.filter((f) => !f.deprecated);
  if (live.some((f) => (layout === "calendar" ? isDate(f) : f.type === "string" && !f.relation && hasChoices(f)))) return null;
  const existing = new Set(["id", ...schema.fields.map((f) => f.name)]);
  const { field } = newField({ name: layout === "calendar" ? "Date" : "Status", type: layout === "calendar" ? "date" : "choice", existing, fields: schema.fields });
  return field && layout === "board" ? { ...field, categories: [...BOARD_CHOICES] } : field;
}

/** Each layout's symbol, the same wherever a layout or a view of it is listed: SF Symbols on Apple's platforms, Material Symbols on Android. */
export const LAYOUT_SYMBOLS: Record<ViewLayout, { sf: string; material: string }> = {
  table: { sf: "tablecells", material: "table" },
  board: { sf: "rectangle.split.3x1", material: "view_kanban" },
  list: { sf: "list.bullet", material: "list" },
  gallery: { sf: "square.grid.2x2", material: "grid_view" },
  calendar: { sf: "calendar", material: "calendar_month" },
  chart: { sf: "chart.bar", material: "bar_chart" },
  form: { sf: "list.bullet.rectangle", material: "ballot" },
};

export const LAYOUT_LABELS: Record<ViewLayout, string> = {
  table: "Table",
  board: "Board",
  list: "List",
  gallery: "Gallery",
  calendar: "Calendar",
  chart: "Chart",
  form: "Form",
};

/** What a new table can start as: every layout, in the order it's offered. */
export const START_LAYOUTS: ViewLayout[] = ["table", "board", "list", "gallery", "calendar", "chart", "form"];

/** What a new table's one view is called. */
export const FIRST_VIEW_NAME = "All";

/** Every layout, one that would add a column saying which. All can be chosen. */
export function layoutOptions(schema: TableSchema, view: View = { id: "", name: "", layout: "table" }): { value: ViewLayout; label: string }[] {
  return LAYOUTS.map((l) => {
    const adds = columnToAdd(l, view, schema);
    return { value: l, label: adds ? `${LAYOUT_LABELS[l]} (adds ${adds.title ?? adds.name})` : LAYOUT_LABELS[l] };
  });
}

/** Changing layout: a board or calendar starts from a column it can use, one it adds when the table has none. */
export function layoutPatch(view: View, schema: TableSchema, layout: ViewLayout): Partial<View> {
  const patch: Partial<View> = { layout };
  if (layout === "form" && view.layout !== "form") patch.fields = firstQuestions(view, schema);
  if (layout !== "form" && view.layout === "form" && view.fields) patch.fields = columnsAfterForm(view, schema);
  if ((layout === "board" || layout === "calendar") && !hasItsColumn(layout, view, schema)) {
    const name = columnToAdd(layout, view, schema)?.name ?? layoutFieldFor(layout, schema) ?? undefined;
    if (layout === "board") patch.board_field = name;
    else patch.calendar_field = name;
  }
  if (layout === "chart" && !chartSettings(view).x) {
    const x = layoutFieldFor("chart", schema);
    if (x) Object.assign(patch, chartPatch(view, { x }, schema));
  }
  return patch;
}

/** The fields a view's pickers offer: none deprecated, and each picker only what it can use. */
export function viewFieldChoices(schema: TableSchema): { live: Field[]; board: Field[]; date: Field[]; group: Field[] } {
  const live = schema.fields.filter((f) => !f.deprecated);
  return {
    live,
    board: live.filter((f) => f.type === "string" && !f.relation),
    date: live.filter((f) => f.type === "date" || f.type === "datetime"),
    group: live.filter((f) => !f.computed),
  };
}

/** Filters set; none at all is no filter. */
export function filtersPatch(next: ViewFilter[]): Partial<View> {
  return { filter: next.length ? next : undefined };
}

/**
 * Sorts set. A sort replaces any order rows were dragged into: choosing
 * one says how rows should run, and a manual order would silently win
 * (SPEC section 4).
 */
export function sortsPatch(next: ViewSort[]): Partial<View> {
  return { sort: next.length ? next : undefined, order: undefined };
}

/** One sort moved from `from` to `to`, the rest keeping their order. */
export function moveSort(sorts: ViewSort[], from: number, to: number): ViewSort[] {
  if (from === to || from < 0 || from >= sorts.length || to < 0 || to >= sorts.length) return sorts;
  const next = sorts.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/** The columns a view shows: its `fields`, or, absent, all of them. */
export function shownColumns(view: View, schema: TableSchema): Set<string> {
  return new Set(view.fields ?? schema.fields.map((f) => f.name));
}

/**
 * One column shown or hidden, in the schema's order. All shown is written
 * as no `fields` at all, so columns added later show too. Null when it
 * would hide the last column: one always shows.
 */
export function columnShownPatch(view: View, schema: TableSchema, name: string, on: boolean): Partial<View> | null {
  const shown = shownColumns(view, schema);
  const next = schema.fields.map((f) => f.name).filter((n) => (n === name ? on : shown.has(n)));
  if (next.length === 0) return null;
  return { fields: next.length === schema.fields.length ? undefined : next };
}

/** Whether a condition still lacks what it compares with: a form asks its question of everyone until it has it. */
export function unfinishedCondition(filter: ViewFilter): boolean {
  if (!takesValue(filter.operator)) return false;
  const v = filter.value;
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

/** A new filter: on the first field, with its first operator. Null when there's no field. */
export function newFilter(live: Field[]): ViewFilter | null {
  const first = live[0];
  return first ? { field: first.name, operator: operatorsFor(first)[0]! } : null;
}

/** A new sort: ascending, on the first field not already sorted by. Null when every field is. */
export function newSort(live: Field[], sorts: ViewSort[]): ViewSort | null {
  const used = new Set(sorts.map((s) => s.field));
  const next = live.find((f) => !used.has(f.name));
  return next ? { field: next.name, direction: "asc" } : null;
}

/** A filter moved to another field: its operator kept if that field has it, its value dropped. */
export function filterOnField(filter: ViewFilter, field: Field | undefined): ViewFilter {
  const ops = operatorsFor(field);
  return { field: field?.name ?? filter.field, operator: ops.includes(filter.operator) ? filter.operator : ops[0]! };
}

/** A filter's operator changed: the value typed so far, `draft`, carried over when the operator takes one. */
export function filterWithOperator(filter: ViewFilter, field: Field | undefined, operator: FilterOperator, draft: string): ViewFilter {
  const value = takesValue(operator) ? filterValueFrom(field, operator, draft) : undefined;
  return { field: filter.field, operator, ...(value === undefined ? {} : { value }) };
}

/** Whether a filter's value is one of the field's choices, picked, rather than typed. */
export function picksChoice(field: Field | undefined, operator: FilterOperator): boolean {
  return enumOptions(field).length > 0 && ["eq", "neq", "contains", "not_contains"].includes(operator);
}

// ─── Colour rules (SPEC section 4, D53) ────────────────────────────────

/** The choice colours a rule can take, in the palette's order. */
export const RULE_COLORS: EnumColor[] = ["red", "orange", "yellow", "lime", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink", "brown", "gray"];

/** A colour's name as it's shown: "Red". */
export function colorLabel(color: string): string {
  return color.charAt(0).toUpperCase() + color.slice(1);
}

/** The colours a rule can take, as a menu offers them. */
export const RULE_COLOR_CHOICES: { value: EnumColor; label: string; color: EnumColor }[] = RULE_COLORS.map((c) => ({ value: c, label: colorLabel(c), color: c }));

/** The view's colour rules, as it holds them (none is an empty list). */
export function colorRulesOf(view: Pick<View, "colors">): ViewColorRule[] {
  return Array.isArray(view.colors) ? view.colors : [];
}

/** Colour rules set; none at all is no `colors`. */
export function colorRulesPatch(next: ViewColorRule[]): Partial<View> {
  return { colors: next.length ? next : undefined };
}

/** A new rule: the first field's first condition, the next colour not yet used, the whole row. Null when there's no field. */
export function newColorRule(live: Field[], rules: ViewColorRule[]): ViewColorRule | null {
  const filter = newFilter(live);
  if (!filter) return null;
  const used = new Set(rules.map((r) => r.color));
  return { filter: [filter], color: RULE_COLORS.find((c) => !used.has(c)) ?? "red" };
}

/** One rule changed, the rest kept in their order: the first that matches wins, so order matters. */
export function withColorRule(rules: ViewColorRule[], index: number, rule: ViewColorRule | null): ViewColorRule[] {
  const next = rules.slice();
  if (rule === null) next.splice(index, 1);
  else next[index] = rule;
  return next;
}

/**
 * A rule's first condition replaced: what a settings panel edits. A rule
 * with more conditions (written by another app) keeps the rest, and the
 * panel says how many.
 */
export function withFirstCondition(rule: ViewColorRule, filter: ViewFilter): ViewColorRule {
  return { ...rule, filter: [filter, ...rule.filter.slice(1)] };
}

/** What a rule colours: a field's name, or "" for the whole row. */
export function colorTargetPatch(rule: ViewColorRule, target: string): ViewColorRule {
  const { field: _was, ...rest } = rule;
  return target ? { ...rest, field: target } : rest;
}

/** A row hidden by hand in a view (D58): its id added; none left is no `hidden`. */
export function hiddenPatch(view: Pick<View, "hidden">, rowId: string, hide: boolean): Partial<View> {
  const now = new Set(view.hidden ?? []);
  if (hide) now.add(rowId);
  else now.delete(rowId);
  return { hidden: now.size > 0 ? [...now] : undefined };
}

/** What a view says of the rows it hides by hand: "2 rows hidden", or null for none. */
export function hiddenRowsText(view: Pick<View, "hidden">): string | null {
  const n = view.hidden?.length ?? 0;
  return n === 0 ? null : `${n} ${n === 1 ? "row" : "rows"} hidden`;
}

/** The most columns a view's setting offers to freeze. */
const MOST_FROZEN = 5;

/**
 * How many of a table view's first columns stay put (`frozen.columns`,
 * D58): the first alone when it doesn't say.
 */
export function frozenColumnsOf(view: Pick<View, "frozen">): number {
  return view.frozen?.columns ?? 1;
}

/**
 * The choices for a view's frozen columns, of the `shown` columns it has:
 * none, or the first one, two… up to all but one, so something is left to
 * scroll (and no more than five).
 */
export function frozenOptions(shown: number): { value: string; label: string }[] {
  const options = [{ value: "0", label: "None" }, { value: "1", label: "First column" }];
  for (let n = 2; n <= Math.min(MOST_FROZEN, shown - 1); n++) options.push({ value: String(n), label: `First ${n} columns` });
  return options;
}

/** A view frozen at its first `columns`: the first alone is said by saying nothing, and frozen rows are kept. */
export function frozenPatch(view: Pick<View, "frozen">, columns: number): Partial<View> {
  const { columns: _, ...rest } = view.frozen ?? {};
  const next = columns === 1 ? rest : { ...rest, columns };
  return { frozen: Object.keys(next).length > 0 ? next : undefined };
}

/** How many of a table view's first rows stay at the top with its header (`frozen.rows`, D58): none when it doesn't say. */
export function frozenRowsOf(view: Pick<View, "frozen">): number {
  return view.frozen?.rows ?? 0;
}

/** The choices for a view's frozen rows: the header alone, or it and the first row, two… up to five. */
export function frozenRowOptions(): { value: string; label: string }[] {
  const options = [{ value: "0", label: "Header only" }, { value: "1", label: "First row" }];
  for (let n = 2; n <= MOST_FROZEN; n++) options.push({ value: String(n), label: `First ${n} rows` });
  return options;
}

/** A view frozen at its first `rows`: none is said by saying nothing, and frozen columns are kept. */
export function frozenRowsPatch(view: Pick<View, "frozen">, rows: number): Partial<View> {
  const { rows: _, ...rest } = view.frozen ?? {};
  const next = rows === 0 ? rest : { ...rest, rows };
  return { frozen: Object.keys(next).length > 0 ? next : undefined };
}

/** What a view settings panel takes, whatever draws it: the web one and table-gtk's. */
export interface ViewSettingsProps {
  view: View;
  schema: TableSchema;
  onChange: (patch: Partial<View>) => void;
  /** Absent when this is the table's only view: a table always has one. */
  onDelete?: () => void;
  onClose: () => void;
  /**
   * Closing by Cancel, where the platform offers it (a phone's settings
   * sheet): puts back everything changed since the settings opened. Done
   * (`onClose`) keeps it. Absent: no Cancel.
   */
  onCancel?: () => void;
  /** Filters, sorts and grouping, as this reader's own. Absent: they change the view for everyone. */
  onArrange?: (patch: Partial<View>) => void;
  /** This reader's filters, sorts or grouping differ from the view as saved. */
  personal?: boolean;
  onSaveForEveryone?: () => void;
  onReset?: () => void;
  /** How many formulas read this view by place (D41): said beside the Sheet switch, as they depend on it. */
  sheetReaders?: number;
  /** A form's new question, as the column it needs: added to the table and asked by this view. Absent: none can be added. */
  onAddField?: (field: Field) => void;
  /** Raised to open with a question being added (a form's +); 0 for not. */
  askQuestion?: number;
  /**
   * Where a form saves its answers: the file's tables, the one it is, and saving them in another from now on, or in
   * a new one. Absent: not said.
   */
  answersIn?: { table: string; tables: { value: string; label: string }[]; move: (to: string) => void; moveToNew: () => void };
  /** The Markdown files beside the table, for a form's text to be copied from. Absent: it's only written here. */
  textFiles?: TextFiles;
}

/** The choice of a new table, among the tables a form can save its answers in: no table's key, which has a slash in it. */
const NEW_TABLE = "new";

/** The tables a form can save its answers in, a new one last, and choosing one. */
export function answersInChoice(to: NonNullable<ViewSettingsProps["answersIn"]>): { options: { value: string; label: string }[]; choose: (value: string) => void } {
  return {
    options: [...to.tables, { value: NEW_TABLE, label: "New Table" }],
    choose: (value) => (value === NEW_TABLE ? to.moveToNew() : value !== to.table ? to.move(value) : undefined),
  };
}

/** What "Save answers in" means, under it in a form's settings. */
export const ANSWERS_NOTE = "Each answer is a row in that table. If you change it, answers you already have stay where they are.";

/** What the Sheet switch means, and, while formulas read this view by place, that they depend on it. */
export function sheetNote(view: View, readers = 0): string {
  const what = "Letter the columns and number the rows, so formulas can use =B7.";
  if (view.coordinates !== true || readers === 0) return what;
  return readers === 1
    ? `${what} A formula reads this sheet by place: it shows #REF! if this stops being a sheet.`
    : `${what} ${readers} formulas read this sheet by place: they show #REF! if this stops being a sheet.`;
}

/** A table view made a Sheet view, or not (D41): off is no `coordinates` at all. */
export function sheetPatch(on: boolean): Partial<View> {
  return { coordinates: on || undefined };
}

/** Said under the sorts when rows are in a dragged order and no sort is set. */
export function orderNote(view: View, sorts: ViewSort[]): string | undefined {
  return view.order && view.order.length > 0 && sorts.length === 0 ? "Rows are in the order they were dragged into. Adding a sort replaces it." : undefined;
}

// ─── A form's questions: which columns it asks for, in what order (SPEC section 4, "Forms") ───

/** The types an entry can hold a value of. A list needs choices, and `binary` text has none. */
const ANSWERABLE = new Set(["string", "number", "integer", "boolean", "date", "datetime", "time", "year", "yearmonth", "duration", "array"]);

/**
 * Whether a person can give this column a value in a form: not one worked out or
 * retired, not the row's own id, nor a kind entries can't hold yet. As the
 * engine decides it.
 */
export function canBeAsked(field: Field): boolean {
  if (field.name === "id" || field.computed || field.deprecated || field.attachment || field.relation) return false;
  const type = field.type ?? "string";
  if (!ANSWERABLE.has(type)) return false;
  if (type === "array") return enumOptions(field).length > 0;
  return !(type === "string" && field.format === "binary");
}

/** The columns this form could ask for, in the table's order. The one given the time answered isn't asked. */
function askableColumns(view: View, schema: TableSchema): Field[] {
  return schema.fields.filter((f) => canBeAsked(f) && f.name !== view.form?.time_field);
}

/**
 * What a view asks for as it becomes a form: the columns it shows that a person
 * can fill in, in its order; all of them in the table's when it names none.
 */
function firstQuestions(view: View, schema: TableSchema): string[] {
  const can = askableColumns(view, schema).map((f) => f.name);
  const shown = view.fields?.filter((n) => can.includes(n)) ?? [];
  return shown.length > 0 ? shown : can;
}

/**
 * The columns a view shows as it stops being a form: what it asked, with those no
 * form can ask (formulas and the like) after them. None at all, so every column,
 * when the form asked everything it could in the table's order, or that comes to
 * the whole table as it stands.
 */
function columnsAfterForm(view: View, schema: TableSchema): string[] | undefined {
  const asked = view.fields ?? [];
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((n, i) => n === b[i]);
  const can = askableColumns(view, schema).map((f) => f.name);
  if (same(asked, can)) return undefined;
  const next = [...asked, ...schema.fields.map((f) => f.name).filter((n) => !can.includes(n) && !asked.includes(n))];
  return same(next, schema.fields.map((f) => f.name)) ? undefined : next;
}

/** One column as a form's settings list it. */
export interface QuestionColumn {
  field: Field;
  /** The form asks for it (or lists it, though it can't). */
  asked: boolean;
  /** Every row needs it, so once asked it stays asked. */
  locked: boolean;
  /** Listed by the form, though no answer can give it a value. */
  cannot: boolean;
}

/** A form's questions in its order, then the columns it could ask for and doesn't, in the table's. */
export function questionColumns(view: View, schema: TableSchema): QuestionColumn[] {
  const byName = new Map(schema.fields.map((f) => [f.name, f]));
  const can = new Set(askableColumns(view, schema).map((f) => f.name));
  const listed = [...new Set(view.fields ?? [])].flatMap((name) => byName.get(name) ?? []);
  const asked = listed.map((field) => ({ field, asked: true, locked: can.has(field.name) && field.constraints?.required === true, cannot: !can.has(field.name) }));
  const rest = askableColumns(view, schema).filter((f) => !listed.includes(f));
  return [...asked, ...rest.map((field) => ({ field, asked: false, locked: false, cannot: false }))];
}

/**
 * A column asked or not; one newly asked goes last. Null where it can't be: one
 * every row needs stays asked, and a form keeps at least one question. What the
 * form says of a question is kept while it's off.
 */
export function questionShownPatch(view: View, schema: TableSchema, name: string, on: boolean): Partial<View> | null {
  const fields = view.fields ?? [];
  if (on) return fields.includes(name) ? null : { fields: [...fields, name] };
  if (questionColumns(view, schema).some((q) => q.field.name === name && q.locked)) return null;
  const next = fields.filter((n) => n !== name);
  const can = new Set(askableColumns(view, schema).map((f) => f.name));
  if (!next.some((n) => can.has(n))) return null;
  const sections = sectionsOf(view);
  if (!sections.some((s) => s.before === name)) return { fields: next };
  // The text above it stays where it was: above the next question asked, or after the last.
  const after = fields.slice(fields.indexOf(name) + 1).find((n) => can.has(n));
  return { fields: next, form: { ...view.form, sections: sections.map((s) => (s.before === name ? placed(s, after) : s)) } };
}

/** A question moved from `from` to `to`, both places among the ones listed as asked. */
export function moveQuestion(view: View, schema: TableSchema, from: number, to: number): Partial<View> | null {
  const listed = questionColumns(view, schema).filter((q) => q.asked).map((q) => q.field.name);
  if (from === to || from < 0 || from >= listed.length || to < 0 || to >= listed.length) return null;
  const [moved] = listed.splice(from, 1);
  listed.splice(to, 0, moved!);
  // A name the table hasn't is kept, after the rest.
  return { fields: [...listed, ...(view.fields ?? []).filter((n) => !listed.includes(n))] };
}

/**
 * A column's name as a form shows it when nothing else names it: `launched_at`
 * and `launchedAt` read "Launched at". A name a person typed is left alone. As
 * the engine does it for the form's own questions.
 */
export function columnWords(name: string): string {
  const program = /^[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}_]+$/u.test(name);
  if (!program && !/^[a-z]{2,}(?:[A-Z][a-z0-9]+)+$/.test(name)) return name;
  const spaced = program ? name.split("_").filter(Boolean).join(" ") : name.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : name;
}

/** What a form calls a column: the question's own words, else the column's. */
export function questionLabel(view: View, field: Field): string {
  return view.form?.questions?.[field.name]?.label ?? field.title ?? columnWords(field.name);
}

/**
 * The form a new row is asked with, from a view that isn't a table: every column
 * a person can fill in, those the view shows first and in its order, each worded
 * by its column.
 */
export function addingView(view: View, schema: TableSchema): View {
  const can = schema.fields.filter(canBeAsked).map((f) => f.name);
  const shown = (view.fields ?? []).filter((n) => can.includes(n));
  return { id: view.id, name: view.name, layout: "form", fields: [...shown, ...can.filter((n) => !shown.includes(n))] };
}

// ─── Adding a question, which adds its column ───

/** What a new question's answer is. */
export type QuestionKind = "words" | "choice" | "number" | "date" | "yesno" | "email" | "phone" | "profile";

export const QUESTION_KINDS: { value: QuestionKind; label: string }[] = [
  { value: "words", label: "Words" },
  { value: "choice", label: "Choice" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "yesno", label: "Yes or No" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone Number" },
  { value: "profile", label: "Profile" },
];

const COLUMN_FOR: Record<QuestionKind, Exclude<AddableChoice, "formula">> = { words: "string", choice: "choice", number: "number", date: "date", yesno: "boolean", email: "email", phone: "phone", profile: "profile" };

/** A question being written. `choices`: the options of a choice, separated by commas. `services`: where a profile may be, in order. */
export interface QuestionDraft {
  kind: QuestionKind;
  words: string;
  choices: string;
  services: readonly ProfileService[];
}

export const NEW_QUESTION: QuestionDraft = { kind: "words", words: "", choices: "", services: [] };

/**
 * The column a new question makes: its title the words asked, its key made from
 * them. Null until there are words, and, for a choice, an option, or for a
 * profile, a service.
 */
export function questionField(draft: QuestionDraft, schema: TableSchema): Field | null {
  const choices = [...new Set(draft.choices.split(/[,\n]/).map((c) => c.trim()).filter(Boolean))];
  if (draft.kind === "choice" && choices.length === 0) return null;
  if (draft.kind === "profile" && draft.services.length === 0) return null;
  const existing = new Set(["id", ...schema.fields.map((f) => f.name)]);
  const { field } = newField({ name: draft.words, type: COLUMN_FOR[draft.kind], existing, fields: schema.fields });
  if (!field) return null;
  const made = field.name.length > NAME_LENGTH ? { ...field, name: fieldKey(shortened(field.name), existing), title: draft.words.trim() } : field;
  if (draft.kind === "profile") return { ...made, profiles: [...draft.services] };
  return draft.kind === "choice" ? { ...made, categories: choices } : made;
}

/** The longest key a question's words make: formulas and files read it. */
const NAME_LENGTH = 40;

/** A key cut to `NAME_LENGTH`, at the end of a word where there is one. */
function shortened(key: string): string {
  const cut = key.slice(0, NAME_LENGTH + 1);
  const at = cut.lastIndexOf("_");
  return at > 0 ? cut.slice(0, at) : cut.slice(0, NAME_LENGTH);
}

/** Said under the questions: why some can't be switched off, and where new columns are. */
export function questionsNote(view: View, schema: TableSchema, reorderHint: string): string {
  const needed = questionColumns(view, schema).filter((q) => q.asked && q.locked);
  const names = needed.map((q) => questionLabel(view, q.field)).join(", ");
  const why = needed.length === 0 ? "" : `Every row needs ${names}, so ${needed.length === 1 ? "it's" : "they're"} always asked. `;
  return `${why}Columns added later start off. ${reorderHint}`.trim();
}

// ─── A form's questions asked only sometimes (SPEC section 4, "Forms"; D72) ───

/** A question that a condition can be put on, or one can be asked about: a field the form asks for that a person fills in. */
function askable(view: View, schema: TableSchema): Field[] {
  const byName = new Map(schema.fields.map((f) => [f.name, f]));
  return (view.fields ?? []).flatMap((name) => {
    const f = byName.get(name);
    return f && !f.computed && !f.deprecated && !f.attachment && !f.relation && name !== view.form?.time_field ? [f] : [];
  });
}

/** The questions asked before `question`: what its condition may be about. */
export function earlierQuestions(view: View, schema: TableSchema, question: string): Field[] {
  const all = askable(view, schema);
  const at = all.findIndex((f) => f.name === question);
  return at < 0 ? [] : all.slice(0, at);
}

/** The questions that may be asked only sometimes: not the first, and not one every row needs. */
export function conditionalQuestions(view: View, schema: TableSchema): Field[] {
  return askable(view, schema).slice(1).filter((f) => !f.constraints?.required);
}

/** A form's conditions, one for each question that has any, in the form's order. */
export function questionConditions(view: View): { question: string; when: ViewFilter[] }[] {
  const questions = view.form?.questions ?? {};
  return (view.fields ?? []).flatMap((question) => {
    const when = questions[question]?.when;
    return Array.isArray(when) && when.length > 0 ? [{ question, when }] : [];
  });
}

/** `question`'s conditions set, or taken off with none, keeping what else the form says of it. */
export function conditionPatch(view: View, question: string, when: ViewFilter[] | null): Partial<View> {
  const questions = { ...view.form?.questions };
  const { when: _was, ...rest } = questions[question] ?? {};
  const next = when && when.length > 0 ? { ...rest, when } : rest;
  if (Object.keys(next).length > 0) questions[question] = next;
  else delete questions[question];
  const form = { ...view.form, questions };
  if (Object.keys(questions).length === 0) delete (form as { questions?: unknown }).questions;
  return { form };
}

/**
 * A new condition, on a question that can have one and hasn't. A follow-up usually hangs on a choice or a
 * yes or no, so the first question with one of those before it, about the nearest; else the first, about
 * the one asked just before it.
 */
export function newCondition(view: View, schema: TableSchema): { question: string; when: ViewFilter[] } | null {
  const taken = new Set(questionConditions(view).map((c) => c.question));
  const free = conditionalQuestions(view, schema).filter((f) => !taken.has(f.name));
  const picked = (question: Field) => earlierQuestions(view, schema, question.name).filter((f) => f.type === "boolean" || enumOptions(f).length > 0).at(-1);
  const question = free.find(picked) ?? free[0];
  if (!question) return null;
  const when = conditionFor(view, schema, question.name);
  return when ? { question: question.name, when } : null;
}

/** The condition `question` starts with: on the nearest choice or yes or no before it, else the one asked just before. Null where it can have none. */
export function conditionFor(view: View, schema: TableSchema, question: string): ViewFilter[] | null {
  if (!conditionalQuestions(view, schema).some((f) => f.name === question)) return null;
  const earlier = earlierQuestions(view, schema, question);
  const before = earlier.filter((f) => f.type === "boolean" || enumOptions(f).length > 0).at(-1) ?? earlier.at(-1);
  const filter = before ? newFilter([before]) : null;
  // Several choices are held together, so they are asked for one of them.
  if (filter && before!.type === "array") filter.operator = "contains";
  return filter ? [filter] : null;
}

// ─── A form's own words, and each question's ───

/** The words a form says for itself, as its settings ask for them. `grows`: more than a line. */
export const FORM_TEXTS = [
  { key: "title", label: "Title" },
  { key: "description", label: "Introduction", grows: true },
  { key: "consent", label: "Line to agree to", grows: true },
  { key: "send_label", label: "Send button" },
  { key: "confirmation", label: "After sending", grows: true },
] as const;
export type FormTextKey = (typeof FORM_TEXTS)[number]["key"];

/** How a form is shown (SPEC section 4, `pages`), as its settings offer it. */
export const FORM_PAGES = [
  { value: "one", label: "All on One Page" },
  { value: "sections", label: "A Section at a Time" },
  { value: "questions", label: "One Question at a Time" },
] as const;

/** How this one is shown now. */
export const formPagesOf = (view: View): (typeof FORM_PAGES)[number]["value"] => (view.form?.pages === "sections" || view.form?.pages === "questions" ? view.form.pages : "one");

export function formPagesPatch(view: View, pages: string): Partial<View> {
  return { form: withSaid(view.form, "pages", pages === "one" ? undefined : pages) };
}

/** What's said of the choice: that a section at a time has nothing to go by, or that it changes nothing else. */
export function formPagesNote(view: View): string {
  if (formPagesOf(view) === "sections" && !view.form?.sections?.some((s) => s.title && s.folded !== true && s.before)) return "Add text with a title above a question to start a section. Until then, it’s all on one page.";
  return "Only changes how the form looks. Answers are the same.";
}

/** What a form's text shows while it's empty: what's said in its place. */
export function formTextPlaceholder(view: View, key: FormTextKey): string {
  return { title: view.name, description: "Said above the questions", consent: "Nothing to agree to", send_label: "Send", confirmation: "The usual thanks" }[key];
}

/** `map` with `key` set, or taken out when there's nothing to say; undefined once empty. */
export function withSaid<T extends object>(map: T | undefined, key: string, value: unknown): T | undefined {
  const next: Record<string, unknown> = { ...(map as Record<string, unknown> | undefined) };
  if (value === "" || value === false || value === undefined) delete next[key];
  else next[key] = value;
  return Object.keys(next).length > 0 ? (next as T) : undefined;
}

/** One of the form's own texts, kept exactly as typed. */
export function formTextPatch(view: View, key: FormTextKey, value: string): Partial<View> {
  return { form: withSaid(view.form, key, value) };
}

/** Said with the country of a question's phone number. */
export const COUNTRY_NOTE = "For a number typed without its country’s code.";

/** How the form asks `question`: its wording, help, that it must be answered, or the country of a phone number. */
export function questionWordsPatch(view: View, question: string, words: { label?: string; help?: string; required?: boolean; country?: string }): Partial<View> {
  let asked = view.form?.questions?.[question];
  for (const [key, value] of Object.entries(words)) asked = withSaid(asked, key, value);
  return { form: withSaid(view.form, "questions", withSaid(view.form?.questions, question, asked)) };
}

/** A condition moved to another question; one about a question not asked before that one starts afresh. */
export function moveCondition(view: View, schema: TableSchema, from: string, to: string): Partial<View> {
  const was = questionConditions(view).find((c) => c.question === from)?.when ?? [];
  const earlier = earlierQuestions(view, schema, to);
  const kept = was.filter((c) => earlier.some((f) => f.name === c.field));
  const fresh = earlier.length ? newFilter([earlier.at(-1)!]) : null;
  const off = conditionPatch(view, from, null);
  return conditionPatch({ ...view, ...off }, to, kept.length ? kept : fresh ? [fresh] : null);
}

// ─── Text among the questions (SPEC section 4, "Text in a form") ───

const sectionsOf = (view: View): ViewFormSection[] => view.form?.sections ?? [];

/** `section` above the question `before`, or after the last without one. */
function placed(section: ViewFormSection, before: string | undefined): ViewFormSection {
  const { before: _was, ...rest } = section;
  return before === undefined ? rest : { ...rest, before };
}

/** What a piece of text is called where there's a list of them: its title, else how its words begin. */
export function sectionName(section: ViewFormSection): string {
  if (section.title?.trim()) return section.title.trim();
  const words = (section.text ?? "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`]/g, "").trim().replace(/\s+/g, " ");
  return words.length > 32 ? `${words.slice(0, 31).trimEnd()}…` : words || "Text";
}

/** One line of a form's settings: a question it asks, or a piece of its text, in the order they're drawn. */
export type ListedQuestion = { kind: "question"; column: QuestionColumn } | { kind: "text"; section: ViewFormSection };

export function listedQuestions(view: View, schema: TableSchema): ListedQuestion[] {
  const asked = questionColumns(view, schema).filter((q) => q.asked);
  const names = new Set(asked.map((q) => q.field.name));
  const text = (before: string | undefined): ListedQuestion[] =>
    sectionsOf(view)
      .filter((s) => (s.before !== undefined && names.has(s.before) ? s.before : undefined) === before)
      .map((section) => ({ kind: "text", section }));
  return [...asked.flatMap((column): ListedQuestion[] => [...text(column.field.name), { kind: "question", column }]), ...text(undefined)];
}

/** What a line of the list is known by: a question's column, or `#` and a piece of text's id. */
export const lineKey = (line: ListedQuestion): string => (line.kind === "text" ? `#${line.section.id}` : line.column.field.name);

/**
 * Every line of a form's settings, asked or not. `order` is the lines as they were last listed (`lineKey`): one not
 * asked keeps its place among them, so switching a question off never moves it, or the next one, from under a
 * finger. Without `order`, those not asked come last. The order is the settings', while they're open; no file holds it.
 */
export function questionLines(view: View, schema: TableSchema, order: readonly string[] = []): ListedQuestion[] {
  const lines = listedQuestions(view, schema);
  const off = questionColumns(view, schema).filter((q) => !q.asked);
  const at = (q: QuestionColumn) => order.indexOf(q.field.name);
  // In the order they were listed, so one after another that's off finds it already placed.
  for (const column of off.filter((q) => at(q) >= 0).sort((a, b) => at(a) - at(b))) {
    const before = new Set(order.slice(0, at(column)));
    const above = lines.reduce((last, l, i) => (before.has(lineKey(l)) ? i : last), -1);
    lines.splice(above + 1, 0, { kind: "question", column });
  }
  return [...lines, ...off.filter((q) => at(q) < 0).map((column): ListedQuestion => ({ kind: "question", column }))];
}

/** The view that asks what `lines` says is asked, in its order, with each piece of text above the next question asked. */
function patchOf(view: View, lines: readonly ListedQuestion[]): Partial<View> {
  const asks = (l: ListedQuestion) => l.kind === "question" && l.column.asked;
  const listed = lines.filter(asks).map(lineKey);
  const every = new Set(lines.map(lineKey));
  // A name the table hasn't is kept, after the rest.
  const fields = [...listed, ...(view.fields ?? []).filter((n) => !every.has(n))];
  if (!sectionsOf(view).length) return { fields };
  const sections = lines.flatMap((l, i) => {
    if (l.kind !== "text") return [];
    const next = lines.slice(i + 1).find(asks);
    return [placed(l.section, next && lineKey(next))];
  });
  return { fields, form: { ...view.form, sections } };
}

/** What a change to the lines comes to: the view's, and the lines' order after it. */
export interface LinesChange {
  patch: Partial<View>;
  order: string[];
}

/** A question asked or not, where it's listed. Null where it can't be, as `questionShownPatch` has it. */
export function askLine(view: View, schema: TableSchema, order: readonly string[], name: string, on: boolean): LinesChange | null {
  if (!questionShownPatch(view, schema, name, on)) return null;
  const lines = questionLines(view, schema, order);
  const next = lines.map((l): ListedQuestion => (l.kind === "question" && l.column.field.name === name ? { kind: "question", column: { ...l.column, asked: on } } : l));
  return { patch: patchOf(view, next), order: lines.map(lineKey) };
}

/** A line moved from `from` to `to`, among all of them. */
export function moveLine(view: View, schema: TableSchema, order: readonly string[], from: number, to: number): LinesChange | null {
  const lines = questionLines(view, schema, order);
  if (from === to || from < 0 || from >= lines.length || to < 0 || to >= lines.length) return null;
  const [moved] = lines.splice(from, 1);
  lines.splice(to, 0, moved!);
  return { patch: patchOf(view, lines), order: lines.map(lineKey) };
}

/** Said under a question that was switched off and can't be: it's the only one. */
export const ONE_QUESTION = "A form needs at least one question";

/** An id a link can name, from a title, that no other section of the form has. */
function newSectionId(view: View, title: string): string {
  const slug =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40)
      .replace(/^-+|-+$/g, "") || "text";
  const taken = new Set(sectionsOf(view).map((s) => s.id));
  if (!taken.has(slug)) return slug;
  let n = 2;
  while (taken.has(`${slug}-${n}`)) n++;
  return `${slug}-${n}`;
}

/** A piece of text being written, before it's added. */
export interface TextDraft {
  title: string;
  text: string;
}

export const NEW_TEXT: TextDraft = { title: "", text: "" };

/** The form with `draft` added after its last question. Null until there's something to show. */
export function addTextPatch(view: View, draft: TextDraft): Partial<View> | null {
  const title = draft.title.trim();
  const text = draft.text.trim();
  if (!title && !text) return null;
  const section: ViewFormSection = { id: newSectionId(view, title), ...(title ? { title } : {}), ...(text ? { text } : {}) };
  return { form: { ...view.form, sections: [...sectionsOf(view), section] } };
}

/** One piece of text changed: what's empty is left unsaid. Its id stays, since links name it. */
export function sectionPatch(view: View, id: string, change: { title?: string; text?: string; folded?: boolean; when?: ViewFilter[] | null }): Partial<View> {
  const sections = sectionsOf(view).map((s) => {
    if (s.id !== id) return s;
    let next: ViewFormSection = s;
    for (const [key, value] of Object.entries(change)) next = (withSaid(next, key, value === null ? undefined : value) ?? { id }) as ViewFormSection;
    return next;
  });
  return { form: { ...view.form, sections } };
}

/** `markdown` with its links to the section `id` left as their words. */
const unlinked = (markdown: string, id: string) => markdown.replace(new RegExp(`\\[([^\\]]*)\\]\\(#${id}\\)`, "g"), "$1");

/** A piece of text deleted, and the links to it with it. */
export function deleteSectionPatch(view: View, id: string): Partial<View> {
  const sections = sectionsOf(view)
    .filter((s) => s.id !== id)
    .map((s) => (s.text === undefined ? s : { ...s, text: unlinked(s.text, id) }));
  let form: ViewForm = { ...view.form };
  for (const key of ["description", "consent", "confirmation"] as const) if (typeof form[key] === "string") form = { ...form, [key]: unlinked(form[key], id) };
  return { form: withSaid(form, "sections", sections.length ? sections : undefined) };
}

// Settings never show a link's markdown: a field holds the plain words, and its links are rows beneath it
// (`formLinks`). What's typed is put back around the links where they were (`editedWords`).

/** A link within the form, as `[words](#id)` is written (not a picture's). */
const IN_FORM = /(?<!!)\[([^\]\n]*)\]\(#([a-z0-9-]+)\)/g;

interface Span {
  start: number;
  end: number;
  to: string;
}

/** `markdown` as its field shows it, and where in that its links are. */
function unmarked(markdown: string): { words: string; spans: Span[] } {
  const spans: Span[] = [];
  let words = "";
  let read = 0;
  for (const found of markdown.matchAll(IN_FORM)) {
    words += markdown.slice(read, found.index);
    spans.push({ start: words.length, end: words.length + found[1]!.length, to: found[2]! });
    words += found[1];
    read = found.index + found[0].length;
  }
  return { words: words + markdown.slice(read), spans };
}

/** The words with their links written back in. A link left with no words goes, as does a bracket that would break one. */
function marked(words: string, spans: Span[]): string {
  let out = "";
  let read = 0;
  for (const { start, end, to } of [...spans].sort((a, b) => a.start - b.start)) {
    // A link can't run on to another line: it stops at the first.
    const line = words.slice(start, end).split("\n")[0]!;
    const linked = line.replace(/[[\]]/g, "");
    if (start < read || !linked.trim()) continue;
    out += `${words.slice(read, start)}[${linked}](#${to})`;
    read = start + line.length;
  }
  return out + words.slice(read);
}

/** What a field with links in it shows. */
export const plainWords = (markdown: string): string => unmarked(markdown).words;

/** The links a field's words have, in order. */
export function formLinks(markdown: string): { words: string; to: string }[] {
  const { words, spans } = unmarked(markdown);
  return spans.map((s) => ({ words: words.slice(s.start, s.end), to: s.to }));
}

/**
 * `markdown` after its field's words were changed to `next`. A link stays on its words: on what's left of them
 * when some are deleted or typed over, with what's typed inside them taken in, and gone with the last of them.
 */
export function editedWords(markdown: string, next: string): string {
  const { words, spans } = unmarked(markdown);
  if (!spans.length) return next;
  // One change at a time, as typing, pasting and correcting are: what's the same at each end, and what lies between.
  let head = 0;
  while (head < words.length && head < next.length && words[head] === next[head]) head++;
  let tail = 0;
  while (tail < words.length - head && tail < next.length - head && words[words.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const cut = words.length - tail;
  const put = next.length - tail;
  const moved = spans.map((s) => {
    // Wholly before the change, or wholly after it.
    if (s.end <= head) return s;
    if (s.start >= cut) return { ...s, start: s.start + put - cut, end: s.end + put - cut };
    // Changed within it: it takes what was typed. Over one of its ends: it keeps what's left.
    const start = s.start <= head ? s.start : put;
    const end = s.end >= cut ? s.end + put - cut : head;
    return { ...s, start, end };
  });
  return marked(next, moved);
}

/** `markdown` with the first `phrase` of its words not yet linked made a link to `to`. Null where it hasn't them. */
export function linkWords(markdown: string, phrase: string, to: string): string | null {
  const wanted = phrase.trim();
  if (!wanted || wanted.includes("\n")) return null;
  const { words, spans } = unmarked(markdown);
  for (let at = words.indexOf(wanted); at >= 0; at = words.indexOf(wanted, at + 1)) {
    if (!spans.some((s) => at < s.end && at + wanted.length > s.start)) return marked(words, [...spans, { start: at, end: at + wanted.length, to }]);
  }
  return null;
}

/** `markdown` with its `index`th link taken off, its words left. */
export function unlinkAt(markdown: string, index: number): string {
  const { words, spans } = unmarked(markdown);
  return marked(words, spans.filter((_, i) => i !== index));
}

/** A link being made: which field's words, which of them, and the text they go to. */
export interface LinkDraft {
  field: string;
  words: string;
  to: string;
}

/** A link begun for `field`: all its words, where they're one line and none is linked, and the one text there is. */
export function newLink(field: string, markdown: string, sections: readonly ViewFormSection[]): LinkDraft {
  const { words, spans } = unmarked(markdown);
  const all = spans.length === 0 && !words.trim().includes("\n") ? words.trim() : "";
  return { field, words: all, to: sections.length === 1 ? sections[0]!.id : "" };
}

/** The questions a piece of text's condition may be about: any the form asks. */
export function textConditionFields(view: View, schema: TableSchema): Field[] {
  return askable(view, schema);
}
