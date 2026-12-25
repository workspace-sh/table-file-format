import assert from "node:assert/strict";
import { test } from "node:test";
import { chartPatch, chartSettings, viewTotal, type ChartSettings, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { chartData, chartLegend, chartScene, chartSummary, chartSvg, niceStep, periodOf, shortNumber, sliceAt } from "./chart";

const schema: TableSchema = {
  fields: [
    { name: "title", type: "string" },
    { name: "stage", type: "string", constraints: { enum: [{ value: "lead", label: "Lead", color: "blue" }, { value: "won", label: "Won", color: "green" }] } },
    { name: "owner", type: "string" },
    { name: "value", type: "number" },
    { name: "due", type: "date" },
  ],
} as TableSchema;
const row = (id: string, stage: string, owner: string, value: number | undefined, due?: string): Row => ({ id, stage, owner, ...(value === undefined ? {} : { value }), ...(due ? { due } : {}) });
const rows = [row("1", "won", "ana", 0.1, "2026-01-31"), row("2", "lead", "ben", 0.2, "2026-03-01"), row("3", "won", "ben", 0.3, "2026-03-31"), row("4", "", "ana", 5)];
const view = (more: Partial<View>): View => ({ id: "v", name: "C", layout: "chart", ...more });
/** A chart view as stored: its settings written in Vega-Lite's words. */
const chart = (settings: Partial<ChartSettings>): View => {
  const v = view({});
  return { ...v, ...chartPatch(v, settings, schema) };
};
const labels = (d: ReturnType<typeof chartData>) => d.categories.map((c) => c.label);

test("choices in their declared order, empty last, each total the footer's", () => {
  const d = chartData(chart({ x: "stage", y: { field: "value", total: "sum" } }), rows, schema);
  assert.deepEqual(labels(d), ["Lead", "Won", "Empty"]);
  assert.deepEqual(d.totals, ["lead", "won", ""].map((s) => viewTotal(rows.filter((r) => r["stage"] === s), "value", "sum")));
  assert.deepEqual(d.categories.map((c) => c.color).slice(0, 2), ["blue", "green"]);
});

test("with nothing to measure, rows are counted", () => {
  const d = chartData(chart({ x: "stage" }), rows, schema);
  assert.deepEqual(d.totals, [1, 2, 1]);
  assert.equal(d.measure, "Rows");
});

test("dates run in time, with the months between, and no date last", () => {
  const sum = chartData(chart({ x: "due", y: { field: "value", total: "sum" } }), rows, schema, { display: { locale: "en-GB" } });
  assert.deepEqual(labels(sum), ["Jan 2026", "Feb 2026", "Mar 2026", "Empty"]);
  assert.equal(sum.totals[1], 0);
  const average = chartData(chart({ x: "due", y: { field: "value", total: "average" } }), rows, schema);
  assert.equal(average.totals[1], undefined);
});

test("periods: a week starts on Monday, whatever the year", () => {
  assert.equal(periodOf("2026-11-29", "week"), "2026-11-23");
  assert.equal(periodOf("2026-01-01", "week"), "2025-12-29");
  assert.equal(periodOf("2026-11-29", "quarter"), "2026-10-01");
  assert.equal(periodOf("0099-05-05", "year"), "0099-01-01");
});

test("series stack what adds up, and stand side by side otherwise", () => {
  const sum = chartData(chart({ x: "stage", series: "owner", y: { field: "value", total: "sum" } }), rows, schema);
  assert.equal(sum.stacked, true);
  assert.deepEqual(sum.series.map((s) => s.label), ["ana", "ben"]);
  assert.deepEqual(sum.values, [[0, 0.1, 5], [0.2, 0.3, 0]]);
  assert.equal(chartData(chart({ x: "stage", series: "owner", y: { field: "value", total: "max" } }), rows, schema).stacked, false);
  assert.equal(chartLegend(sum).length, 2);
});

test("a word it doesn't know is drawn as bars, and a missing field says so", () => {
  assert.equal(chartData(view({ mark: "point" as never, encoding: { x: { field: "stage" } } }), rows, schema).type, "bar");
  assert.ok(chartData(chart({ x: "gone" }), rows, schema).problem);
  assert.ok(chartData(chart({ x: "stage", y: { field: "gone", total: "sum" } }), rows, schema).problem);
});

test("many categories: the largest, and the rest as Other, losing nothing", () => {
  const many = Array.from({ length: 60 }, (_, i) => row(String(i), "lead", `o${i}`, i + 1));
  const d = chartData(chart({ x: "owner", y: { field: "value", total: "sum" } }), many, schema);
  assert.equal(d.categories.length, 24);
  assert.equal(d.categories.at(-1)!.label, "Other");
  assert.equal(d.totals.reduce<number>((a, v) => a + v!, 0), 1830);
  const pie = chartData(chart({ type: "pie", x: "owner", y: { field: "value", total: "sum" } }), many, schema);
  assert.equal(new Set(pie.categories.map((c) => c.color)).size, pie.categories.length);
});

test("a pie refuses amounts below zero", () => {
  assert.match(chartData(chart({ type: "pie", x: "stage", y: { field: "value", total: "sum" } }), [row("1", "won", "a", -1), row("2", "lead", "a", 2)], schema).problem!, /below zero/);
});

test("every shape is inside, whatever the numbers and the size", () => {
  const sets = [rows, [row("1", "won", "a", -5), row("2", "lead", "b", 12)], [row("1", "won", "a", 0)], [row("1", "won", "a", 1e15, "2026-01-01")]];
  for (const type of ["bar", "line", "area", "pie"] as const)
    for (const set of sets)
      for (const series of [undefined, "owner"])
        for (const [w, h] of [[300, 200], [900, 420], [60, 60], [10, 10]] as const) {
          const scene = chartScene(chartData(chart({ type: type, x: "stage", y: { field: "value", total: "sum" }, ...(series ? { series: series } : {}) }), set, schema), w, h);
          const inside = (x: number, y: number) => assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= -1 && y >= -1 && x <= w + 1 && y <= h + 1, `${type} ${w}x${h}: ${x},${y}`);
          for (const s of scene.shapes) {
            if (s.kind === "rect") inside(s.x, s.y), inside(s.x + s.w, s.y + s.h);
            if (s.kind === "line" || s.kind === "polygon") s.points.forEach(([x, y]) => inside(x, y));
            if (s.kind === "dot") inside(s.x, s.y);
          }
          assert.doesNotMatch(chartSvg(scene, () => "#000000", "#111111", "#222222"), /NaN|Infinity|undefined/);
        }
});

test("a slice is found where it is, and its sizes are its shares", () => {
  const d = chartData(chart({ type: "pie", x: "stage" }), rows.slice(0, 3), schema);
  const scene = chartScene(d, 200, 200);
  assert.equal(sliceAt(scene, 100, 100), -1);
  assert.equal(sliceAt(scene, 100 + 70 * Math.cos(-1), 100 + 70 * Math.sin(-1)), 0);
  assert.match(chartSummary(d), /Won: 2/);
});

test("an axis that counts has whole marks only", () => {
  const marks = (view: View, some: typeof rows) => chartScene(chartData(view, some, schema), 400, 420).texts.map((t) => t.text).filter((t) => /^[\d.]+$/.test(t));
  assert.deepEqual(marks(chart({ type: "bar", x: "stage" }), rows.slice(0, 1)), ["0", "1"]);
});

test("round steps and short numbers", () => {
  assert.equal(niceStep(100, 5), 20);
  assert.equal(niceStep(0.3, 3), 0.1);
  assert.deepEqual([1250, 12500, 1.2e6, -3e9, 0.1 + 0.2].map(shortNumber), ["1250", "12.5K", "1.2M", "-3B", "0.3"]);
});
