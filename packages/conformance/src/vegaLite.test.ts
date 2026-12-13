// Charts in Vega-Lite's words (SPEC section 4, "Charts"; D70): every example chart, as the
// library exports it, is valid by Vega-Lite's published JSON Schema, compiles, and draws the
// numbers the apps draw.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chartPatch, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { chartData, chartVegaLite } from "@workspace.sh/table-ui/shared";

const require = createRequire(import.meta.url);
const vl = require("vega-lite");
const vega = require("vega");
const Ajv = require("ajv").default;
const addFormats = require("ajv-formats").default;
const ajv = new Ajv({ strict: false, allErrors: true, logger: false });
addFormats(ajv);
const valid = ajv.compile(require("vega-lite/build/vega-lite-schema.json"));

const here = fileURLToPath(new URL(".", import.meta.url));
const sales = join(here, "../../../workspace-fixtures/Fixtures/table/charts.table/tables/sales");
const schema: TableSchema = JSON.parse(readFileSync(join(sales, "schema.json"), "utf8"));
const examples: View[] = JSON.parse(readFileSync(join(sales, "views.json"), "utf8")).filter((v: View) => v.layout === "chart");
const fixtureRows: Row[] = readFileSync(join(sales, "rows/0001.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
// Some empty cells, so (empty) and count_empty are drawn too.
const rows = fixtureRows.map((r, i) => (i % 13 === 0 ? { ...r, value: null } : i % 17 === 0 ? { ...r, stage: null } : r));

const blank: View = { id: "x", name: "x", layout: "chart" };
const more = (name: string, settings: Parameters<typeof chartPatch>[1]): View => ({ ...blank, name, ...chartPatch(blank, settings, schema) });
const charts: View[] = [
  ...examples,
  more("Rows by week", { type: "bar", x: "closed", bucket: "week" }),
  more("Max by quarter", { type: "bar", x: "closed", bucket: "quarter", y: { field: "value", total: "max" }, series: "region" }),
  more("Empty values by stage", { type: "bar", x: "stage", y: { field: "value", total: "count_empty" } }),
  more("Deals per day", { type: "line", x: "closed", bucket: "day", y: { field: "value", total: "count" } }),
  more("Smallest by year", { type: "area", x: "closed", bucket: "year", y: { field: "value", total: "min" }, series: "stage" }),
];

async function drawn(spec: Record<string, unknown>): Promise<Map<string, number>> {
  const compiled = vl.compile(spec).spec;
  const view = new vega.View(vega.parse(compiled), { renderer: "none" });
  await view.runAsync();
  const enc = spec.encoding as Record<string, { field?: string; aggregate?: string }>;
  const m = enc.y ?? enc.theta!;
  const out = m.aggregate === undefined ? m.field! : m.aggregate === "count" ? "__count" : `${m.aggregate}_${m.field}`;
  const at = new Map<string, number>();
  for (const d of compiled.data ?? []) {
    for (const t of view.data(d.name) as Record<string, unknown>[]) {
      if (!(out in t) || typeof t[out] !== "number") continue;
      at.set(`${t.__category}|${t.__series ?? ""}`, t[out] as number);
    }
  }
  return at;
}

test("the example charts are valid Vega-Lite, as stored and as exported", async () => {
  for (const chart of examples) {
    const stored = { mark: chart.mark, encoding: chart.encoding, data: { values: rows } };
    assert.ok(valid(stored), `${chart.name} as stored: ${JSON.stringify(valid.errors?.slice(0, 2))}`);
    assert.doesNotThrow(() => vl.compile(stored), chart.name);
  }
  for (const chart of charts) {
    const spec = chartVegaLite(chart, rows, schema)!;
    assert.ok(valid(spec), `${chart.name} exported: ${JSON.stringify(valid.errors?.slice(0, 2))}`);
  }
});

test("Vega-Lite draws the numbers the apps draw", async () => {
  for (const chart of charts) {
    const ours = chartData(chart, rows, schema);
    const theirs = await drawn(chartVegaLite(chart, rows, schema)!);
    let compared = 0;
    ours.series.forEach((s, si) =>
      ours.categories.forEach((c, ci) => {
        const mine = ours.values[si]?.[ci];
        const key = `${c.key}|${ours.series.length > 1 || s.key !== "" ? s.key : ""}`;
        if (mine === undefined) {
          assert.equal(theirs.get(key), undefined, `${chart.name} ${key}: nothing to total, yet Vega-Lite drew one`);
          return;
        }
        // An empty period's bar is no bar: nothing to draw either way. A line or an area is given its 0.
        const t = theirs.get(key) ?? (mine === 0 && chart.mark === "bar" ? 0 : undefined);
        assert.ok(t !== undefined && Math.abs(t - mine) < 1e-6, `${chart.name} ${key}: ours ${mine}, Vega-Lite ${t}`);
        compared++;
      }),
    );
    assert.ok(compared > 0, `${chart.name}: nothing compared`);
  }
});
