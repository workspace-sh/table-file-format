import assert from "node:assert/strict";
import { test } from "node:test";
import { chartPatch, chartSettings } from "./chartSpec.js";
import type { TableSchema, View } from "./types.js";

const schema: TableSchema = {
  fields: [
    { name: "stage", type: "string" },
    { name: "value", type: "number" },
    { name: "closed", type: "date" },
    { name: "at", type: "datetime" },
    { name: "region", type: "string" },
  ],
} as TableSchema;
const blank: View = { id: "v", name: "C", layout: "chart" };
const write = (view: View, change: Parameters<typeof chartPatch>[1]): View => ({ ...view, ...chartPatch(view, change, schema) });

test("a bar's settings are written as Vega-Lite's mark and encoding, and read back", () => {
  const v = write(blank, { type: "bar", x: "stage", y: { field: "value", total: "average" }, series: "region" });
  assert.equal(v.mark, "bar");
  assert.deepEqual(v.encoding, {
    x: { field: "stage", type: "nominal" },
    y: { field: "value", aggregate: "mean", type: "quantitative" },
    color: { field: "region", type: "nominal" },
  });
  assert.deepEqual(chartSettings(v), { type: "bar", x: "stage", bucket: "month", y: { field: "value", total: "average" }, series: "region" });
});

test("each total is Vega-Lite's aggregate, and no measure counts the rows", () => {
  const totals = { sum: "sum", average: "mean", min: "min", max: "max", count: "valid", count_empty: "missing" } as const;
  for (const [total, aggregate] of Object.entries(totals)) {
    const v = write(blank, { x: "stage", y: { field: "value", total: total as keyof typeof totals } });
    assert.equal(v.encoding?.y?.aggregate, aggregate);
    assert.equal(chartSettings(v).y?.total, total);
  }
  const rows = write(blank, { x: "stage" });
  assert.deepEqual(rows.encoding?.y, { aggregate: "count", type: "quantitative" });
  assert.equal(chartSettings(rows).y, undefined);
});

test("a date's period is a UTC time unit, a datetime's the reader's own", () => {
  const byDate = write(blank, { x: "closed", bucket: "week" });
  assert.equal(byDate.encoding?.x?.timeUnit, "utcyearweek");
  assert.equal(chartSettings(byDate).bucket, "week");
  const byMoment = write(blank, { x: "at", bucket: "quarter" });
  assert.equal(byMoment.encoding?.x?.timeUnit, "yearquarter");
  assert.equal(chartSettings(byMoment).bucket, "quarter");
  assert.equal(chartSettings(write(blank, { x: "closed" })).bucket, "month");
});

test("a pie is an arc: categories on color, the measure on theta, no series", () => {
  const v = write(blank, { type: "pie", x: "stage", y: { field: "value", total: "sum" }, series: "region" });
  assert.equal(v.mark, "arc");
  assert.deepEqual(v.encoding, { color: { field: "stage", type: "nominal" }, theta: { field: "value", aggregate: "sum", type: "quantitative" } });
  assert.deepEqual(chartSettings(v), { type: "pie", x: "stage", bucket: "month", y: { field: "value", total: "sum" } });
});

test("what the library doesn't write is kept, and a mark it doesn't know is a bar", () => {
  const v: View = { ...blank, mark: "bar", encoding: { x: { field: "stage", type: "nominal", title: "Stage" }, tooltip: { field: "value" } } };
  const next = write(v, { series: "region" });
  assert.deepEqual(next.encoding?.tooltip, { field: "value" });
  assert.equal(next.encoding?.x?.title, "Stage");
  assert.equal(write(next, { x: "region" }).encoding?.x?.title, undefined);
  assert.equal(chartSettings({ ...blank, mark: "point" as never }).type, "bar");
  assert.equal(chartSettings(write(next, { series: undefined })).series, undefined);
});

test("a view in the keys used before D70 is read, and the next write converts it", () => {
  const old: View = { ...blank, chart_type: "pie", chart_x: "stage", chart_bucket: "week", chart_y: { field: "value", total: "average" }, chart_series: "region" };
  assert.deepEqual(chartSettings(old), { type: "pie", x: "stage", bucket: "week", y: { field: "value", total: "average" } });
  const next = { ...old, ...chartPatch(old, {}, schema) };
  assert.equal(next.mark, "arc");
  for (const key of ["chart_type", "chart_x", "chart_bucket", "chart_y", "chart_series"]) assert.equal(next[key], undefined, key);
  assert.deepEqual(chartSettings(next), { type: "pie", x: "stage", bucket: "month", y: { field: "value", total: "average" } });
});
