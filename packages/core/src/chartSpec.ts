// A chart view's settings in Vega-Lite's words (SPEC section 4, "Charts"; D70).
//
// A chart view stores a Vega-Lite unit specification without its data: `mark`, and `encoding`
// with `x`, `y`, `color` and, for a pie, `theta`. The data is the view's rows. This module is the
// one place that reads and writes that form, so the rest of the library works in its own terms:
// a type, the categories' field, their period, what is measured and the series.
import type { ChartBucket, ChartEncoding, ChartFieldDef, ChartMark, ChartType, Field, TableSchema, View, ViewTotal } from "./types.js";

export const CHART_TYPES: readonly ChartType[] = ["bar", "line", "area", "pie"];
export const CHART_BUCKETS: readonly ChartBucket[] = ["day", "week", "month", "quarter", "year"];

/** A chart's settings in the library's own terms. */
export interface ChartSettings {
  type: ChartType;
  /** The field whose values are the categories. */
  x?: string;
  /** The periods dates are put in; `month` when the view doesn't say. */
  bucket: ChartBucket;
  /** What is measured; how many rows there are, when absent. */
  y?: { field: string; total: ViewTotal };
  /** The field whose values each make a series. A pie has none. */
  series?: string;
}

/** Each total, as Vega-Lite's aggregate. */
export const TOTAL_AGGREGATE: Record<ViewTotal, string> = {
  sum: "sum",
  average: "mean",
  min: "min",
  max: "max",
  count: "valid",
  count_empty: "missing",
};
const AGGREGATE_TOTAL: Record<string, ViewTotal> = Object.fromEntries(Object.entries(TOTAL_AGGREGATE).map(([t, a]) => [a, t as ViewTotal]));

/** Each period, as Vega-Lite's time unit (without the `utc` a `date` takes). */
export const BUCKET_TIME_UNIT: Record<ChartBucket, string> = {
  day: "yearmonthdate",
  week: "yearweek",
  month: "yearmonth",
  quarter: "yearquarter",
  year: "year",
};
const TIME_UNIT_BUCKET: Record<string, ChartBucket> = Object.fromEntries(Object.entries(BUCKET_TIME_UNIT).map(([b, u]) => [u, b as ChartBucket]));

const isDate = (f: Field | undefined) => f?.type === "date" || f?.type === "datetime";
const isNumber = (f: Field | undefined) => f?.type === "number" || f?.type === "integer" || f?.type === "year";

function bucketOf(def: ChartFieldDef | undefined): ChartBucket {
  const unit = typeof def?.timeUnit === "string" ? def.timeUnit.replace(/^utc/, "") : undefined;
  return (unit !== undefined && TIME_UNIT_BUCKET[unit]) || "month";
}

function measureOf(def: ChartFieldDef | undefined): ChartSettings["y"] {
  if (def === undefined || typeof def.field !== "string" || def.field === "") return undefined;
  const total = AGGREGATE_TOTAL[String(def.aggregate)];
  return { field: def.field, total: total ?? "sum" };
}

/** The keys a chart view used before D70: read for good, and dropped by the next write. */
const OLD_KEYS = ["chart_type", "chart_x", "chart_bucket", "chart_y", "chart_series"] as const;

function oldSettings(view: View): ChartSettings {
  const type = CHART_TYPES.includes(view.chart_type as ChartType) ? (view.chart_type as ChartType) : "bar";
  const bucket = CHART_BUCKETS.includes(view.chart_bucket as ChartBucket) ? (view.chart_bucket as ChartBucket) : "month";
  const y = view.chart_y as { field?: unknown; total?: unknown } | undefined;
  const total = y && typeof y.total === "string" && y.total in TOTAL_AGGREGATE ? (y.total as ViewTotal) : "sum";
  return {
    type,
    ...(typeof view.chart_x === "string" ? { x: view.chart_x } : {}),
    bucket,
    ...(y && typeof y.field === "string" ? { y: { field: y.field, total } } : {}),
    ...(type !== "pie" && typeof view.chart_series === "string" ? { series: view.chart_series } : {}),
  };
}

/** What a chart view asks for, read from its `mark` and `encoding`. A mark a reader doesn't know is a bar. */
export function chartSettings(view: View): ChartSettings {
  if (view.mark === undefined && view.encoding === undefined && OLD_KEYS.some((k) => k in view)) return oldSettings(view);
  const enc: ChartEncoding = view.encoding !== null && typeof view.encoding === "object" ? view.encoding : {};
  if (view.mark === "arc") {
    const x = typeof enc.color?.field === "string" ? enc.color.field : undefined;
    const y = measureOf(enc.theta);
    return { type: "pie", ...(x ? { x } : {}), bucket: bucketOf(enc.color), ...(y ? { y } : {}) };
  }
  const type: ChartType = view.mark === "line" || view.mark === "area" ? view.mark : "bar";
  const x = typeof enc.x?.field === "string" ? enc.x.field : undefined;
  const y = measureOf(enc.y);
  const series = typeof enc.color?.field === "string" ? enc.color.field : undefined;
  return { type, ...(x ? { x } : {}), bucket: bucketOf(enc.x), ...(y ? { y } : {}), ...(series ? { series } : {}) };
}

function categoriesDef(field: string, bucket: ChartBucket, schema: TableSchema | undefined): ChartFieldDef {
  const f = schema?.fields.find((x) => x.name === field);
  if (isDate(f)) {
    // A date falls on the day written, which Vega reads as midnight UTC; a datetime with an
    // offset falls on its reader's day.
    const unit = BUCKET_TIME_UNIT[bucket];
    return { field, type: "ordinal", timeUnit: f!.type === "date" ? `utc${unit}` : unit };
  }
  return { field, type: isNumber(f) ? "ordinal" : "nominal" };
}

function measureDef(y: ChartSettings["y"]): ChartFieldDef {
  return y === undefined ? { aggregate: "count", type: "quantitative" } : { field: y.field, aggregate: TOTAL_AGGREGATE[y.total], type: "quantitative" };
}

/**
 * The `mark` and `encoding` that say `settings`, changed from `view`'s: what to merge into the
 * view. Channels and keys the library doesn't write are kept. `schema` says whether the
 * categories are dates, and which kind.
 */
export function chartPatch(view: View, change: Partial<ChartSettings>, schema?: TableSchema): Partial<View> {
  const was = chartSettings(view);
  const next: ChartSettings = { ...was, ...change };
  for (const key of ["x", "y", "series"] as const) if (key in change && change[key] === undefined) delete next[key];
  const kept: ChartEncoding = { ...(view.encoding !== null && typeof view.encoding === "object" ? view.encoding : {}) };
  delete kept.x;
  delete kept.y;
  delete kept.color;
  delete kept.theta;
  const mark: ChartMark = next.type === "pie" ? "arc" : next.type;
  const encoding: ChartEncoding = { ...kept };
  // A channel's own keys the library doesn't write (a title, a format) stay while its field does.
  const was_ = view.encoding !== null && typeof view.encoding === "object" ? view.encoding : {};
  const keep = (def: ChartFieldDef, from: ChartFieldDef | undefined): ChartFieldDef =>
    from && from.field === def.field ? { ...from, ...def, ...(def.timeUnit === undefined && "timeUnit" in from ? { timeUnit: undefined } : {}) } : def;
  const tidy = (def: ChartFieldDef): ChartFieldDef => Object.fromEntries(Object.entries(def).filter(([, v]) => v !== undefined)) as ChartFieldDef;
  const before = (channel: "x" | "y" | "color" | "theta") => was_[channel] as ChartFieldDef | undefined;
  if (next.type === "pie") {
    if (next.x) encoding.color = tidy(keep(categoriesDef(next.x, next.bucket, schema), before(was.type === "pie" ? "color" : "x")));
    encoding.theta = tidy(keep(measureDef(next.y), before(was.type === "pie" ? "theta" : "y")));
  } else {
    if (next.x) encoding.x = tidy(keep(categoriesDef(next.x, next.bucket, schema), before(was.type === "pie" ? "color" : "x")));
    encoding.y = tidy(keep(measureDef(next.y), before(was.type === "pie" ? "theta" : "y")));
    if (next.series) encoding.color = tidy(keep({ field: next.series, type: "nominal" }, was.type === "pie" ? undefined : before("color")));
  }
  const dropped: Partial<View> = {};
  for (const key of OLD_KEYS) if (key in view) dropped[key] = undefined;
  return { ...dropped, mark, encoding };
}
