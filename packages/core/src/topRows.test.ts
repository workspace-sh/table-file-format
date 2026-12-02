// The first rows of a view read a batch at a time are the rows applyView gives over the whole table.
import { test } from "node:test";
import assert from "node:assert/strict";

import { topRows } from "./topRows.js";
import { applyView, viewTotal } from "./query.js";
import { makeRows, random, randomFilter, schema } from "./viewCases.js";
import type { ParsedTable, Row, TableSchema, View, ViewTotal } from "./types.js";

const tableOf = (rows: Row[], s: TableSchema = schema): ParsedTable => ({ path: "", schema: s, rows, views: [], meta: {} as never });
const kinds: ViewTotal[] = ["sum", "average", "min", "max", "count", "count_empty"];

test("the first rows, the count and the totals are memory's, however the rows are cut into batches", () => {
  let compared = 0;
  for (const seed of [1, 2, 3, 4]) {
    const rows = makeRows(seed, 300);
    const r = random(seed * 613);
    for (const row of rows) if (typeof row.n === "number" && r.int(3) === 0) row.n = r.pick([0.1, 0.2, 0.3, 1e16, -1e16, 1 / 3]);
    const table = tableOf(rows);
    for (let q = 0; q < 400; q++) {
      const view: View = {
        id: "v",
        name: "v",
        layout: "table",
        filter: Array.from({ length: r.int(3) }, () => randomFilter(r)),
        sort: Array.from({ length: r.int(3) }, () => ({ field: r.pick(["name", "n", "flag", "when", "day", "level", "double"]), direction: r.pick(["asc", "desc"] as const) })),
        ...(r.int(5) === 0 ? { order: Array.from({ length: 1 + r.int(8) }, () => r.pick(rows).id) } : {}),
        ...(r.int(3) === 0 ? { hidden: [r.pick(rows).id, r.pick(rows).id] } : {}),
        totals: Object.fromEntries(Array.from({ length: r.int(4) }, () => [r.pick(["name", "n", "flag", "level", "tags", "double", "nope"]), r.pick(kinds)])),
      };
      const n = r.pick([0, 1, 5, 50, 1000]);
      const reader = topRows(table, view, n);
      assert.ok(reader);
      for (let i = 0; i < rows.length; ) {
        const size = r.pick([1, 2, 7, 40, 300]);
        reader.add(rows.slice(i, i + size));
        i += size;
      }
      const got = reader.done();
      const want = applyView(table, view);
      const label = `seed ${seed}, n ${n}: ${JSON.stringify(view)}`;
      assert.equal(got.count, want.length, label);
      assert.deepEqual(got.rows, want.slice(0, n), label);
      for (const [field, kind] of Object.entries(view.totals!)) assert.equal(got.totals[field], viewTotal(want, field, kind), `${kind} of ${field}, ${label}`);
      compared++;
    }
  }
  assert.equal(compared, 1600);
});

test("a table with no rows has none to show, and nothing to total", () => {
  const reader = topRows(tableOf([]), { id: "v", name: "v", layout: "table", totals: { n: "sum", name: "count" } }, 5)!;
  assert.deepEqual(reader.done(), { rows: [], count: 0, totals: { n: undefined, name: 0 } });
});

test("a view it can't promise is not answered", () => {
  const view: View = { id: "v", name: "v", layout: "table" };
  const formula = (expr: string): TableSchema => ({ fields: [{ name: "n", type: "number" }, { name: "f", type: "number", computed: { dialect: "table-expr-v1", expr } }] });
  assert.notEqual(topRows(tableOf([]), view, 5), null);
  assert.notEqual(topRows(tableOf([], formula("(* n 2)")), view, 5), null);
  assert.equal(topRows(tableOf([], formula('(sum (values "n"))')), view, 5), null);
  assert.equal(topRows(tableOf([], formula('(field "n" "r1")')), view, 5), null);
  assert.equal(topRows(tableOf([], formula("(len (today))")), view, 5), null);
  assert.equal(topRows(tableOf([]), { ...view, group: { field: "name" } }, 5), null);
  assert.equal(topRows({ ...tableOf([]), cells: [{ id: "a", field: "n", expr: "(+ 1 1)" }] }, view, 5), null);
  assert.notEqual(topRows({ ...tableOf([]), cells: [{ id: "a", field: "n", note: "a note" }] }, view, 5), null);
});
