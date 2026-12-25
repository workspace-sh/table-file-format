// What a chart shows, with no renderer in it (SPEC section 4, "Charts"): the
// totals a view's rows come to, and the shapes and words that draw them at a
// size. Every app draws the same scene: Linux with Cairo, the others as an
// SVG under their own text.

import {
  applyGroup,
  CHART_BUCKETS,
  CHART_TYPES,
  chartSettings,
  enumOptions,
  formatValue,
  viewTotal,
  type ChartBucket,
  type ChartType,
  type DisplayOptions,
  type Field,
  type ParsedTable,
  type Row,
  type TableSchema,
  type View,
  type ViewTotal,
} from "@workspace.sh/table-core";
import { readerDay } from "./calendar";
import { EMPTY_GROUP, fieldsByName, shownTotal, TOTAL_NAMES } from "./display";
import { relationOptions } from "./cellEdit";

export { CHART_BUCKETS, CHART_TYPES };
/** Colours for what has none of its own, in this order, never repeated. */
export const CHART_COLORS = ["blue", "orange", "green", "purple", "pink", "teal", "yellow", "red"];
/** The most series, slices, and unordered categories drawn; the rest are one, "Other". */
export const MAX_SERIES = CHART_COLORS.length;
export const MAX_CATEGORIES = 24;
/** The most periods filled in between a date chart's first and last. */
const MAX_PERIODS = 600;
const EMPTY = "(empty)";
const OTHER = "\u0000other";

export interface ChartCategory {
  key: string;
  label: string;
  /** A choice colour's name: its own, or the one it's given. */
  color: string;
}

export interface ChartData {
  type: ChartType;
  categories: ChartCategory[];
  series: ChartCategory[];
  /** By series, then category. Undefined: nothing to total there. */
  values: (number | undefined)[][];
  /** Each category's total, over all its rows. */
  totals: (number | undefined)[];
  stacked: boolean;
  /** What is measured: "Sum of Value", "Rows". */
  measure: string;
  xTitle: string;
  text: (value: number | undefined) => string;
  /** What's measured is counted, so it's never a part of one: its axis has whole marks only. */
  whole?: boolean;
  /** Why there's nothing to draw. */
  problem?: string;
}

export const chartType = (view: View): ChartType => chartSettings(view).type;
const isDateField = (f: Field | undefined) => f?.type === "date" || f?.type === "datetime";
const isNumberField = (f: Field | undefined) => f?.type === "number" || f?.type === "integer" || f?.type === "year";
export const chartBucket = (view: View): ChartBucket => chartSettings(view).bucket;

const two = (n: number) => String(n).padStart(2, "0");
const four = (n: number) => String(n).padStart(4, "0");
const utc = (y: number, m: number, d: number) => {
  const at = new Date(0);
  at.setUTCFullYear(y, m, d);
  return at;
};
const dayKey = (d: Date) => `${four(d.getUTCFullYear())}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
const parts = (key: string): [number, number, number] => [Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))];

/** The first day of the period `day` is in. Weeks start on Monday, as ISO 8601 has them, wherever it's read. */
export function periodOf(day: string, bucket: ChartBucket): string {
  const [y, m, d] = parts(day);
  switch (bucket) {
    case "day":
      return day.slice(0, 10);
    case "week": {
      const at = utc(y, m, d);
      return dayKey(utc(y, m, d - ((at.getUTCDay() + 6) % 7)));
    }
    case "month":
      return dayKey(utc(y, m, 1));
    case "quarter":
      return dayKey(utc(y, m - (m % 3), 1));
    case "year":
      return dayKey(utc(y, 0, 1));
  }
}

function nextPeriod(key: string, bucket: ChartBucket): string {
  const [y, m, d] = parts(key);
  switch (bucket) {
    case "day":
      return dayKey(utc(y, m, d + 1));
    case "week":
      return dayKey(utc(y, m, d + 7));
    case "month":
      return dayKey(utc(y, m + 1, 1));
    case "quarter":
      return dayKey(utc(y, m + 3, 1));
    case "year":
      return dayKey(utc(y + 1, 0, 1));
  }
}

function periodLabel(key: string, bucket: ChartBucket, locale: string | undefined): string {
  const [y, m, d] = parts(key);
  const at = utc(y, m, d);
  const say = (options: Intl.DateTimeFormatOptions, plain: string) => {
    try {
      return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(at);
    } catch {
      return plain;
    }
  };
  switch (bucket) {
    case "day":
    case "week":
      return say({ day: "numeric", month: "short", year: "numeric" }, key);
    case "month":
      return say({ month: "short", year: "numeric" }, key.slice(0, 7));
    case "quarter":
      return `Q${Math.floor(m / 3) + 1} ${y}`;
    case "year":
      return String(y);
  }
}

/** Rows by the category they're in, in the order drawn. */
function categorise(view: View, rows: Row[], schema: TableSchema, field: Field, display: DisplayOptions): { keys: [string, Row[]][]; labelOf: (key: string) => string; dated: boolean } {
  if (isDateField(field)) {
    const bucket = chartBucket(view);
    const by = new Map<string, Row[]>();
    const undated: Row[] = [];
    for (const row of rows) {
      const day = readerDay(row[field.name]);
      if (day === null) {
        undated.push(row);
        continue;
      }
      const key = periodOf(day, bucket);
      const members = by.get(key);
      if (members) members.push(row);
      else by.set(key, [row]);
    }
    const known = [...by.keys()].sort();
    const keys: [string, Row[]][] = [];
    const last = known[known.length - 1];
    if (last !== undefined) {
      const filled: string[] = [];
      for (let at = known[0]!; at <= last && filled.length <= MAX_PERIODS; at = nextPeriod(at, bucket)) filled.push(at);
      for (const key of filled.length > MAX_PERIODS ? known : filled) keys.push([key, by.get(key) ?? []]);
    }
    if (undated.length > 0) keys.push([EMPTY, undated]);
    return { keys, labelOf: (key) => periodLabel(key, bucket, display.locale), dated: true };
  }
  let keys = [...applyGroup(rows, field.name, schema)].filter(([, members]) => members.length > 0);
  if (isNumberField(field)) {
    keys = keys.sort(([a], [b]) => (a === EMPTY ? 1 : b === EMPTY ? -1 : Number(a) - Number(b)));
  }
  return { keys, labelOf: (key) => key, dated: false };
}

function labels(field: Field, schema: TableSchema, relatedTables: Record<string, ParsedTable> | undefined): (key: string) => string {
  const choices = new Map(enumOptions(field).map((o) => [o.value, o.label ?? o.value]));
  const related = new Map(relationOptions(field, relatedTables).map((o) => [o.value, o.label]));
  return (key) => choices.get(key) ?? related.get(key) ?? (field.type === "boolean" ? (key === "true" ? "Yes" : "No") : key);
}

const colorsFor = (field: Field) => new Map(enumOptions(field).map((o) => [o.value, o.color]));

/** Colours for keys: a choice's own, then the first of CHART_COLORS not taken. */
function coloured(keys: string[], own: Map<string, string | undefined>): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const key of keys) {
    const color = own.get(key);
    if (color !== undefined) {
      out.set(key, color);
      taken.add(color);
    }
  }
  const free = CHART_COLORS.filter((c) => !taken.has(c));
  for (const key of keys) {
    if (out.has(key)) continue;
    out.set(key, key === EMPTY || key === OTHER ? "gray" : (free.shift() ?? "gray"));
  }
  return out;
}

/** The largest `most` of them kept in their own order, the rest together. */
function folded(keys: [string, Row[]][], most: number, size: (rows: Row[]) => number): [string, Row[]][] {
  if (keys.length <= most) return keys;
  const bySize = keys.filter(([k]) => k !== EMPTY).sort((a, b) => size(b[1]) - size(a[1]));
  const kept = new Set(bySize.slice(0, most - 1).map(([k]) => k));
  return [...keys.filter(([k]) => kept.has(k)), [OTHER, keys.filter(([k]) => !kept.has(k)).flatMap(([, r]) => r)]];
}

export function chartData(
  view: View,
  rows: Row[],
  schema: TableSchema,
  options: { relatedTables?: Record<string, ParsedTable>; display?: DisplayOptions } = {},
): ChartData {
  const display = options.display ?? {};
  const settings = chartSettings(view);
  const type = settings.type;
  const x = schema.fields.find((f) => f.name === settings.x);
  const y = settings.y;
  const total: ViewTotal = y?.field !== undefined && y.total in TOTAL_NAMES ? y.total : "count";
  const yField = y?.field !== undefined ? schema.fields.find((f) => f.name === y.field) : undefined;
  const counting = yField === undefined;
  // Rows are counted by their id, which every row has.
  const totalOf = (members: Row[]) => (counting ? members.length : viewTotal(members, yField.name, total));
  const additive = counting || total === "sum" || total === "count" || total === "count_empty";
  const whole = counting || total === "count" || total === "count_empty";
  const measure = counting ? "Rows" : `${TOTAL_NAMES[total]} of ${yField.title ?? yField.name}`;
  const text = (value: number | undefined): string => {
    if (value === undefined) return "";
    const { value: shown, numeric } = shownTotal(value, counting ? "count" : total);
    return numeric && yField ? formatValue(fieldsByName(schema).get(yField.name)!, shown, display) : typeof shown === "number" ? shown.toLocaleString(display.locale) : String(shown);
  };
  const none = (problem: string): ChartData => ({ type, categories: [], series: [], values: [], totals: [], stacked: false, measure, xTitle: x?.title ?? x?.name ?? "", text, problem });
  if (!x) return none("Choose a field to chart in the view's settings.");
  if (y?.field !== undefined && !yField) return none(`There is no field called ${y.field}.`);
  if (rows.length === 0) return none("No rows to chart.");

  const sizeOf = (members: Row[]) => Math.abs(totalOf(members) ?? 0);
  const found = categorise(view, rows, schema, x, display);
  const ordered = found.dated || isNumberField(x);
  const keys = type === "pie" ? folded(found.keys.filter(([, m]) => m.length > 0), MAX_SERIES, sizeOf) : ordered ? found.keys : folded(found.keys, MAX_CATEGORIES, sizeOf);
  const named = labels(x, schema, options.relatedTables);
  const labelOf = (key: string) => (key === EMPTY ? EMPTY_GROUP : key === OTHER ? "Other" : found.dated ? found.labelOf(key) : named(key));
  const own = colorsFor(x);
  // Slices are told apart by colour; bars and lines of one series are one colour, unless the choices have their own.
  const catColors = type === "pie" ? coloured(keys.map(([k]) => k), own) : null;
  const categories = keys.map(([key]) => ({ key, label: labelOf(key), color: catColors?.get(key) ?? own.get(key) ?? "blue" }));
  const totals = keys.map(([, members]) => (members.length === 0 ? (additive ? 0 : undefined) : totalOf(members)));

  const s = type === "pie" ? undefined : schema.fields.find((f) => f.name === settings.series);
  if (!s || s.name === x.name) {
    if (type === "pie" && totals.some((v) => v !== undefined && v < 0)) return none("A pie can't show amounts below zero.");
    if (type === "pie" && !totals.some((v) => v !== undefined && v > 0)) return none("Every amount is zero.");
    return { type, categories, series: [{ key: "", label: measure, color: "blue" }], values: [totals], totals, stacked: false, measure, xTitle: x.title ?? x.name, text, whole };
  }
  const groups = folded([...applyGroup(rows, s.name, schema)].filter(([, m]) => m.length > 0), MAX_SERIES, sizeOf);
  const serName = labels(s, schema, options.relatedTables);
  const serColors = coloured(groups.map(([k]) => k), colorsFor(s));
  const series = groups.map(([key]) => ({ key, label: key === EMPTY ? EMPTY_GROUP : key === OTHER ? "Other" : serName(key), color: serColors.get(key)! }));
  const inGroup = groups.map(([, members]) => new Set(members));
  const values = inGroup.map((set) =>
    keys.map(([, members]) => {
      const both = members.filter((r) => set.has(r));
      return both.length === 0 ? (additive ? 0 : undefined) : totalOf(both);
    }),
  );
  return { type, categories, series, values, totals, stacked: additive && type !== "line", measure, xTitle: x.title ?? x.name, text, whole };
}

// ─── The scene ─────────────────────────────────────────────────────────

export type ChartShape =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r: number; color: string }
  | { kind: "line"; points: [number, number][]; color: string }
  | { kind: "polygon"; points: [number, number][]; color: string; opacity: number }
  | { kind: "dot"; x: number; y: number; r: number; color: string }
  | { kind: "slice"; x: number; y: number; r: number; inner: number; from: number; to: number; color: string }
  | { kind: "rule"; x1: number; y1: number; x2: number; y2: number };

export interface ChartText {
  x: number;
  /** The middle of its line. */
  y: number;
  text: string;
  anchor: "start" | "middle" | "end";
}

/** A place to point at, and what it says. */
export interface ChartHit {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  lines: { label: string; value: string; color: string }[];
}

export interface ChartScene {
  width: number;
  height: number;
  shapes: ChartShape[];
  texts: ChartText[];
  hits: ChartHit[];
}

/** A round step for about `count` marks between 0 and `span`. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

/** A mark on the value axis, short: 1.2M, 300K, 0.5. */
export function shortNumber(n: number): string {
  const size = Math.abs(n);
  const at = (by: number, unit: string) => `${Number((n / by).toFixed(1))}${unit}`;
  if (size >= 1e12) return at(1e12, "T");
  if (size >= 1e9) return at(1e9, "B");
  if (size >= 1e6) return at(1e6, "M");
  if (size >= 1e4) return at(1e3, "K");
  return String(Number(n.toPrecision(6)));
}

/** About how wide a word is at the axis's size. Only used to leave room. */
const wide = (text: string) => text.length * 6.4;
const clip = (text: string, width: number) => {
  const most = Math.max(1, Math.floor(width / 6.4));
  return text.length <= most ? text : `${text.slice(0, Math.max(1, most - 1))}…`;
};

const GAP = 2;

export function chartScene(data: ChartData, width: number, height: number): ChartScene {
  const scene: ChartScene = { width, height, shapes: [], texts: [], hits: [] };
  if (data.problem || width < 40 || height < 40) return scene;
  if (data.type === "pie") return pieScene(data, scene);

  const n = data.categories.length;
  const columns = data.categories.map((_, c) => data.values.map((of) => of[c]));
  const sum = (vs: (number | undefined)[], sign: 1 | -1) => vs.reduce<number>((a, v) => (v !== undefined && Math.sign(v) === sign ? a + v : a), 0);
  let low = 0;
  let high = 0;
  for (const vs of columns) {
    if (data.stacked) {
      low = Math.min(low, sum(vs, -1));
      high = Math.max(high, sum(vs, 1));
    } else for (const v of vs) if (v !== undefined) (low = Math.min(low, v)), (high = Math.max(high, v));
  }
  if (low === high) high = low + 1;
  const bottom = 26;
  const top = 10;
  const plotH = Math.max(1, height - top - bottom);
  const round = niceStep(high - low, Math.max(2, Math.floor(plotH / 56)));
  const step = data.whole ? Math.max(1, round) : round;
  low = Math.floor(low / step) * step;
  high = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i <= Math.round((high - low) / step); i++) ticks.push(low + i * step);
  const left = Math.min(width / 3, Math.max(...ticks.map((t) => wide(shortNumber(t)))) + 10);
  const right = 8;
  const plotW = Math.max(1, width - left - right);
  const yOf = (v: number) => top + plotH - ((v - low) / (high - low)) * plotH;
  const slot = plotW / n;
  const mid = (c: number) => left + slot * (c + 0.5);

  for (const t of ticks) {
    scene.shapes.push({ kind: "rule", x1: left, y1: yOf(t), x2: width - right, y2: yOf(t) });
    scene.texts.push({ x: left - 8, y: yOf(t), text: shortNumber(t), anchor: "end" });
  }

  if (data.type === "bar") {
    const across = data.stacked ? 1 : data.series.length;
    const band = Math.min(slot * 0.72, 72 * across);
    const bar = Math.max(1, (band - GAP * (across - 1)) / across);
    columns.forEach((vs, c) => {
      const start = mid(c) - (bar * across + GAP * (across - 1)) / 2;
      let up = 0;
      let down = 0;
      vs.forEach((v, s) => {
        if (v === undefined || v === 0) return;
        const from = data.stacked ? (v > 0 ? up : down) : 0;
        if (v > 0) up += v;
        else down += v;
        const a = yOf(from);
        const b = yOf(from + v);
        const h = Math.abs(a - b);
        // A gap between stacked parts, never eating a part whole.
        const gap = data.stacked && from !== 0 && h > GAP * 2 ? GAP : 0;
        scene.shapes.push({
          kind: "rect",
          x: start + (data.stacked ? 0 : s * (bar + GAP)),
          y: Math.min(a, b) + (v < 0 ? gap : 0),
          w: bar,
          h: Math.max(1, h - gap),
          r: Math.min(4, bar / 3, h / 2),
          color: data.series.length === 1 ? data.categories[c]!.color : data.series[s]!.color,
        });
      });
    });
  } else {
    const base = columns.map(() => 0);
    // Every fill is under every line, so a later series' fill doesn't dim an earlier one's line.
    const over: ChartShape[] = [];
    data.values.forEach((of, s) => {
      const color = data.series[s]!.color;
      // A run breaks where there's nothing to total.
      let run: { x: number; y: number; under: number }[] = [];
      const draw = () => {
        if (run.length === 0) return;
        const line = run.map((p): [number, number] => [p.x, p.y]);
        if (data.type === "area" && run.length > 1) {
          const back = [...run].reverse().map((p): [number, number] => [p.x, p.under]);
          scene.shapes.push({ kind: "polygon", points: [...line, ...back], color, opacity: data.stacked && data.series.length > 1 ? 0.45 : 0.22 });
        }
        if (run.length > 1) over.push({ kind: "line", points: line, color });
        if (run.length === 1 || slot >= 18) for (const p of run) over.push({ kind: "dot", x: p.x, y: p.y, r: 4, color });
        run = [];
      };
      of.forEach((v, c) => {
        if (v === undefined) return draw();
        const under = data.stacked ? base[c]! : 0;
        run.push({ x: mid(c), y: yOf(under + v), under: yOf(under) });
        if (data.stacked) base[c] = under + v;
      });
      draw();
    });
    scene.shapes.push(...over);
  }

  // Category names: as many as fit, evenly, the first always.
  const longest = Math.max(...data.categories.map((c) => wide(c.label)));
  const every = Math.max(1, Math.ceil(Math.min(longest + 12, 110) / slot));
  data.categories.forEach((cat, c) => {
    if (c % every === 0) {
      const room = slot * every - 8;
      const text = clip(cat.label, room);
      const half = wide(text) / 2;
      scene.texts.push({ x: Math.max(left + half - slot / 2, Math.min(width - half, mid(c))), y: height - bottom / 2, text, anchor: "middle" });
    }
    const lines = data.series
      .map((s, i) => ({ label: data.series.length === 1 ? data.measure : s.label, value: data.values[i]![c], color: data.series.length === 1 && data.type === "bar" ? cat.color : s.color }))
      .filter((l) => l.value !== undefined && (data.series.length === 1 || l.value !== 0))
      .map((l) => ({ ...l, value: data.text(l.value) }));
    scene.hits.push({ x: left + slot * c, y: top, w: slot, h: plotH, title: cat.label, lines });
  });
  return scene;
}

function pieScene(data: ChartData, scene: ChartScene): ChartScene {
  const { width, height } = scene;
  const r = Math.max(10, Math.min(width, height) / 2 - 12);
  const x = width / 2;
  const y = height / 2;
  const whole = data.totals.reduce<number>((a, v) => a + (v ?? 0), 0);
  let at = -Math.PI / 2;
  data.categories.forEach((cat, c) => {
    const v = data.totals[c] ?? 0;
    if (v <= 0) return;
    const to = at + (v / whole) * Math.PI * 2;
    scene.shapes.push({ kind: "slice", x, y, r, inner: r * 0.56, from: at, to, color: cat.color });
    at = to;
  });
  const total = data.stacked ? "" : data.text(whole);
  // The middle of the ring says the whole, when parts of it add up to one.
  if (data.measure === "Rows" || data.measure.startsWith(`${TOTAL_NAMES.sum} `) || data.measure.startsWith(`${TOTAL_NAMES.count} `)) {
    scene.texts.push({ x, y, text: clip(total, r), anchor: "middle" });
  }
  return scene;
}

/** The slice of a pie at a point, by its place among the categories drawn; -1 for none. */
export function sliceAt(scene: ChartScene, px: number, py: number): number {
  let n = -1;
  for (const s of scene.shapes) {
    if (s.kind !== "slice") continue;
    n += 1;
    const d = Math.hypot(px - s.x, py - s.y);
    if (d > s.r || d < s.inner) continue;
    let a = Math.atan2(py - s.y, px - s.x);
    if (a < -Math.PI / 2) a += Math.PI * 2;
    if (a >= s.from && a < s.to) return n;
  }
  return -1;
}

/** What tells the colours apart, with each one's value: a pie's slices, or the series. Empty for one series. */
export function chartLegend(data: ChartData): { label: string; value?: string; color: string }[] {
  if (data.problem) return [];
  if (data.type === "pie") {
    return data.categories.map((c, i) => ({ label: c.label, value: data.text(data.totals[i]), color: c.color })).filter((_, i) => (data.totals[i] ?? 0) > 0);
  }
  return data.series.length > 1 ? data.series.map((s) => ({ label: s.label, color: s.color })) : [];
}

/** The chart in words, for a screen reader and for reading its values. */
export function chartSummary(data: ChartData): string {
  if (data.problem) return data.problem;
  const kind = { bar: "Bar chart", line: "Line chart", area: "Area chart", pie: "Pie chart" }[data.type];
  const rows = data.categories.map((c, i) => `${c.label}: ${data.text(data.totals[i]) || "nothing"}`);
  return `${kind}. ${data.measure} by ${data.xTitle}. ${rows.join(". ")}.`;
}

const f = (n: number) => String(Math.round(n * 100) / 100);

/** A slice's outline, as an SVG path. A whole ring is two halves, since one arc can't end where it starts. */
function slicePath(s: Extract<ChartShape, { kind: "slice" }>): string {
  if (s.to - s.from > Math.PI * 1.999) {
    const half = (s.from + s.to) / 2;
    return slicePath({ ...s, to: half }) + slicePath({ ...s, from: half });
  }
  const p = (r: number, a: number) => `${f(s.x + r * Math.cos(a))} ${f(s.y + r * Math.sin(a))}`;
  const large = s.to - s.from > Math.PI ? 1 : 0;
  return `M${p(s.r, s.from)}A${f(s.r)} ${f(s.r)} 0 ${large} 1 ${p(s.r, s.to)}L${p(s.inner, s.to)}A${f(s.inner)} ${f(s.inner)} 0 ${large} 0 ${p(s.inner, s.from)}Z`;
}

/** The scene's shapes as an SVG, with no text: each app draws its own. */
export function chartSvg(scene: ChartScene, colorOf: (name: string) => string, rule: string, ground: string): string {
  const pts = (points: [number, number][]) => points.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
  const body = scene.shapes.map((s) => {
    switch (s.kind) {
      case "rule":
        return `<line x1="${f(s.x1)}" y1="${f(s.y1)}" x2="${f(s.x2)}" y2="${f(s.y2)}" stroke="${rule}" stroke-width="1"/>`;
      case "rect":
        return `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" rx="${f(s.r)}" fill="${colorOf(s.color)}"/>`;
      case "line":
        return `<polyline points="${pts(s.points)}" fill="none" stroke="${colorOf(s.color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      case "polygon":
        return `<polygon points="${pts(s.points)}" fill="${colorOf(s.color)}" fill-opacity="${s.opacity}"/>`;
      case "dot":
        return `<circle cx="${f(s.x)}" cy="${f(s.y)}" r="${f(s.r)}" fill="${colorOf(s.color)}" stroke="${ground}" stroke-width="2"/>`;
      case "slice":
        return `<path d="${slicePath(s)}" fill="${colorOf(s.color)}" stroke="${ground}" stroke-width="2"/>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(scene.width)}" height="${f(scene.height)}" viewBox="0 0 ${f(scene.width)} ${f(scene.height)}">${body.join("")}</svg>`;
}
