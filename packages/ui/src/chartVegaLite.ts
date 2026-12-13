// A chart view as a whole Vega-Lite specification, for a Vega-Lite tool to draw what the apps
// draw (SPEC section 4, "Charts"; D70). The view stores only its settings, in Vega-Lite's words;
// this adds what those settings don't say and Vega-Lite needs: the rows as data, the categories'
// own order with `(empty)` last, the choices' colours, weeks that start on Monday, and the empty
// periods between the first and the last. The categories and series are those `chartData` finds,
// so the two can't disagree.

import { chartSettings, TOTAL_AGGREGATE, type DisplayOptions, type Field, type ParsedTable, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { chartData } from "./chart";
import { PILL_PALETTE } from "./display";

const X = "__category";
const SERIES = "__series";
const TOTAL = "__total";
const EMPTY = "(empty)";

const isDate = (f: Field | undefined) => f?.type === "date" || f?.type === "datetime";

/** A Vega expression for the key of the period `field`'s date falls in, as `periodOf` names it. */
function periodExpr(field: Field, bucket: string): string {
  const d = `toDate(datum[${JSON.stringify(field.name)}])`;
  // A date falls on the day written (Vega reads it as midnight UTC); a datetime on its reader's day.
  const u = field.type === "date" ? "utc" : "";
  const fmt = field.type === "date" ? "utcFormat" : "timeFormat";
  const make = field.type === "date" ? "utc" : "datetime";
  const day = (y: string, m: string, dd: string) => `${fmt}(${make}(${y}, ${m}, ${dd}), '%Y-%m-%d')`;
  const [y, m, dd, wd] = [`${u}year(${d})`, `${u}month(${d})`, `${u}date(${d})`, `${u}day(${d})`];
  const key = {
    day: day(y, m, dd),
    week: day(y, m, `${dd} - (${wd} + 6) % 7`),
    month: day(y, m, "1"),
    quarter: day(y, `floor(${m} / 3) * 3`, "1"),
    year: day(y, "0", "1"),
  }[bucket]!;
  return `isValid(datum[${JSON.stringify(field.name)}]) && datum[${JSON.stringify(field.name)}] !== '' ? ${key} : '${EMPTY}'`;
}

/** A Vega expression for a value's group key, `(empty)` for none, as `applyGroup` names it. */
function keyExpr(name: string): string {
  const v = `datum[${JSON.stringify(name)}]`;
  return `isValid(${v}) && ${v} !== '' ? '' + ${v} : '${EMPTY}'`;
}

const hex = (color: string, scheme: "light" | "dark") => (PILL_PALETTE[color] ?? PILL_PALETTE.gray!)[scheme].fg;

/**
 * `view` as a whole Vega-Lite unit specification over `rows`: valid by Vega-Lite's JSON Schema,
 * and drawn by Vega-Lite with the numbers `chartData` gives. Undefined when there's nothing to
 * chart (no categories field, or no rows).
 */
export function chartVegaLite(
  view: View,
  rows: Row[],
  schema: TableSchema,
  options: { relatedTables?: Record<string, ParsedTable>; display?: DisplayOptions; scheme?: "light" | "dark" } = {},
): Record<string, unknown> | undefined {
  const data = chartData(view, rows, schema, options);
  if (data.problem !== undefined && data.categories.length === 0) return undefined;
  const settings = chartSettings(view);
  const x = schema.fields.find((f) => f.name === settings.x)!;
  const scheme = options.scheme ?? "light";
  const transform: Record<string, unknown>[] = [{ calculate: isDate(x) ? periodExpr(x, settings.bucket) : keyExpr(x.name), as: X }];
  const series = data.series.length > 1 || (data.series[0]?.key ?? "") !== "" ? settings.series : undefined;
  if (series) transform.push({ calculate: keyExpr(series), as: SERIES });
  // Each category's total (and each series'), worked out as `chartData` does, then drawn as is.
  const op = settings.y === undefined ? "count" : TOTAL_AGGREGATE[settings.y.total];
  transform.push({
    aggregate: [{ op, ...(settings.y ? { field: settings.y.field } : {}), as: TOTAL }],
    groupby: series ? [X, SERIES] : [X],
  });
  const measure: Record<string, unknown> = { field: TOTAL, type: "quantitative", title: data.measure };
  const categories = data.categories.map((c) => c.key);
  const sorted = { field: X, type: "ordinal", title: data.xTitle, sort: categories, scale: { domain: categories } };
  const values = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k === x.name || k === series || k === settings.y?.field)));

  if (settings.type === "pie") {
    return {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      data: { values },
      transform,
      mark: "arc",
      encoding: {
        theta: measure,
        color: { ...sorted, type: "nominal", scale: { domain: categories, range: data.categories.map((c) => hex(c.color, scheme)) } },
      },
    };
  }

  const encoding: Record<string, unknown> = { x: sorted, y: measure };
  if (series) {
    const keys = data.series.map((s) => s.key);
    encoding.color = { field: SERIES, type: "nominal", title: schema.fields.find((f) => f.name === series)?.title ?? series, sort: keys, scale: { domain: keys, range: data.series.map((s) => hex(s.color, scheme)) } };
    if (!data.stacked) {
      if (settings.type === "bar") encoding.xOffset = { field: SERIES, sort: keys };
      else (encoding.y as Record<string, unknown>).stack = null;
    }
  }
  // Periods with no rows: nothing for a sum or a count, as on a footer; a break otherwise.
  // (Vega-Lite's `impute` on an aggregated channel fills the field it was given, not the total,
  // so the totals are filled here, after the aggregate.)
  const additive = settings.y === undefined || ["sum", "count", "count_empty"].includes(settings.y.total);
  if (isDate(x) && settings.type !== "bar" && additive) {
    transform.push({ impute: TOTAL, key: X, keyvals: categories.filter((k) => k !== EMPTY), value: 0, ...(series ? { groupby: [SERIES] } : {}) });
  }
  return { $schema: "https://vega.github.io/schema/vega-lite/v5.json", data: { values }, transform, mark: settings.type, encoding };
}
