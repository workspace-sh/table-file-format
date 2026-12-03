// The first rows of a view read a batch at a time are the rows applyView gives over the whole table.
import { test } from "node:test";
import assert from "node:assert/strict";

import { GROUPS_AT_MOST, topRows, topRowsOfAll } from "./topRows.js";
import { memoryViewRows } from "./row-source.js";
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
        ...(r.int(3) === 0 ? { group: { field: r.pick(["name", "n", "flag", "when", "day", "level", "tags", "double", "nope"]) } } : {}),
      };
      const n = r.pick([0, 1, 5, 50, 1000]);
      const reader = topRows(table, view, n);
      assert.ok(reader);
      for (let i = 0; i < rows.length; ) {
        const size = r.pick([1, 2, 7, 40, 300]);
        reader.add(rows.slice(i, i + size));
        i += size;
      }
      const got = reader.done()!;
      const want = applyView(table, view);
      const label = `seed ${seed}, n ${n}: ${JSON.stringify(view)}`;
      assert.equal(got.count, want.length, label);
      if (view.group) {
        // As a grouped view shows them: group after group, each heading its whole count.
        const grouped = memoryViewRows(want, { group: view.group.field, schema });
        assert.deepEqual(got.rows, grouped.rows(0, n), label);
        assert.deepEqual(got.groups, (grouped.groups() as { start: number }[]).filter((g) => g.start < n), label);
      } else {
        assert.deepEqual(got.rows, want.slice(0, n), label);
        assert.equal(got.groups, undefined, label);
      }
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
  assert.equal(topRows({ ...tableOf([]), cells: [{ id: "a", field: "n", expr: "(+ 1 1)" }] }, view, 5), null);
  assert.notEqual(topRows({ ...tableOf([]), cells: [{ id: "a", field: "n", note: "a note" }] }, view, 5), null);
});

test("a grouped view's first rows are its first groups', and one with too many groups to keep is read whole", () => {
  const view: View = { id: "v", name: "v", layout: "table", group: { field: "g" }, sort: [{ field: "n", direction: "desc" }] };
  const plain: TableSchema = { fields: [{ name: "g", type: "string" }, { name: "n", type: "number" }] };
  const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, g: ["b", "a", "", "a"][i % 4], n: i }));
  const reader = topRows(tableOf(rows, plain), view, 4)!;
  reader.add(rows);
  // "a" has the highest n, so it comes first; the empty group last.
  assert.deepEqual(reader.done(), {
    rows: [11, 9, 7, 5].map((n) => rows[n]),
    count: 12,
    totals: {},
    groups: [{ key: "a", start: 0, count: 6 }],
  });
  const many = Array.from({ length: GROUPS_AT_MOST + 1 }, (_, i) => ({ id: `r${i}`, g: `g${i}`, n: i }));
  const over = topRows(tableOf(many, plain), view, 4)!;
  over.add(many.slice(0, GROUPS_AT_MOST));
  over.add(many.slice(GROUPS_AT_MOST));
  assert.equal(over.done(), null);
});

test("a view whose formulas read other rows of its table is what memory gives, worked out over all of them", () => {
  let compared = 0;
  for (const seed of [5, 6]) {
    const rows = makeRows(seed, 200);
    const formulas: TableSchema = {
      ...schema,
      fields: [
        ...schema.fields,
        { name: "share", type: "number", computed: { dialect: "table-expr-v1", expr: '(/ n (sum (values "n")))' } },
        { name: "first", type: "number", computed: { dialect: "table-expr-v1", expr: `(+ n (field "n" "${rows[0]!.id}"))` } },
        { name: "twice", type: "number", computed: { dialect: "table-expr-v1", expr: "(* n 2)" } },
        // The row above, in the order of a Sheet view of the table (D41).
        { name: "above", type: "number", computed: { dialect: "table-expr-v1", expr: '(at "n" -1 "grid")' } },
      ],
    };
    const table: ParsedTable = { ...tableOf(rows, formulas), views: [{ id: "grid", name: "grid", layout: "table", coordinates: true, sort: [{ field: "name", direction: "asc" }] }] };
    const r = random(seed * 977);
    for (let q = 0; q < 60; q++) {
      const view: View = {
        id: "v",
        name: "v",
        layout: "table",
        filter: Array.from({ length: r.int(2) }, () => randomFilter(r)),
        sort: Array.from({ length: 1 + r.int(2) }, () => ({ field: r.pick(["share", "first", "twice", "above", "n", "name"]), direction: r.pick(["asc", "desc"] as const) })),
        totals: Object.fromEntries(Array.from({ length: r.int(3) }, () => [r.pick(["share", "first", "above", "n"]), r.pick(kinds)])),
        ...(r.int(3) === 0 ? { group: { field: r.pick(["flag", "level", "share"]) } } : {}),
      };
      const n = r.pick([1, 5, 50]);
      assert.equal(topRows(table, view, n), null);
      const got = topRowsOfAll(table, view, n, rows)!;
      const want = applyView(table, view);
      const label = `seed ${seed}, n ${n}: ${JSON.stringify(view)}`;
      assert.ok(got, label);
      assert.equal(got.count, want.length, label);
      if (view.group) {
        const grouped = memoryViewRows(want, { group: view.group.field, schema: formulas });
        assert.deepEqual(got.rows, grouped.rows(0, n), label);
        assert.deepEqual(got.groups, (grouped.groups() as { start: number }[]).filter((g) => g.start < n), label);
      } else assert.deepEqual(got.rows, want.slice(0, n), label);
      for (const [field, kind] of Object.entries(view.totals!)) assert.equal(got.totals[field], viewTotal(want, field, kind), `${kind} of ${field}, ${label}`);
      compared++;
    }
  }
  assert.equal(compared, 120);
});

test("a formula that reads what isn't in its table's files is never worked out for a preview", () => {
  const view: View = { id: "v", name: "v", layout: "table" };
  const formula = (expr: string): TableSchema => ({ fields: [{ name: "n", type: "number" }, { name: "f", type: "number", computed: { dialect: "table-expr-v1", expr } }] });
  const rows: Row[] = [{ id: "r1", n: 1 }];
  assert.ok(topRowsOfAll(tableOf(rows, formula('(sum (values "n"))')), view, 5, rows));
  for (const expr of ["(len (today))", "(len (now))", "(rand)", '(related "company" "name")', '(sum (linked "deals" "company" "value"))', '(+ n (sum (values "n")) (rand))']) {
    assert.equal(topRowsOfAll(tableOf(rows, formula(expr)), view, 5, rows), null, expr);
  }
  assert.equal(topRowsOfAll({ ...tableOf(rows, formula('(sum (values "n"))')), cells: [{ id: "r1", field: "n", expr: "(+ 1 1)" }] }, view, 5, rows), null);
  assert.equal(topRowsOfAll({ ...tableOf(rows, formula('(sum (values "n"))')), meta: { iteration: { max: 10, change: 0.001 } } as never }, view, 5, rows), null);
});
