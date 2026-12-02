// The indexer's tests, over any SqlDriver. indexer.test.ts runs them under
// node:test over node:sqlite or SQLite WASM; an app can run them over the
// SQLite it ships, on a device (apps/mobile's SQLite probe), as the index
// there must answer what it answers here.

import { applyView, searchRows } from "./query.js";
import { arraySource, memoryViewRows } from "./row-source.js";
import { alterIndex, buildIndex, buildSearchIndex, fillIndex, indexFilling, storedRows, rowsBeingBuilt, dropIndex, indexKey, isIndexStale, putRows, queryIndex, removeRows, replaceRowRanges, builtPlace, type RowRange, type SqlDriver } from "./indexer.js";
import type { ParsedTable, Row, TableSchema, View, ViewFilter } from "./types.js";
import type { SqlValue } from "./indexer.js";
import { bodiesFor, dates, makeRows, random, randomFilter, schema } from "./viewCases.js";
import { viewCases } from "./viewCases.js";

/** The parts of node:assert/strict the cases use. */
export interface CaseAssert {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
  rejects(promise: Promise<unknown>, error: RegExp): Promise<void>;
}

/** Registers one case: node:test's `test`, or a host's own runner. */
export type CaseTest = (name: string, run: () => void | Promise<void>) => void;

/** Each case, registered with `test`; `driver` opens a fresh, empty database each time it's called. */
export function indexerCases(test: CaseTest, assert: CaseAssert, driver: () => SqlDriver): void {
  // The view cases every implementation runs, over the same seeded rows (viewCases.ts), here against the index.
  viewCases(test, assert, "the index", async (rows, bodies, schema) => {
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, ...(bodies ? { bodies } : {}), key: "k1", batchSize: 64 });
    return (query) => queryIndex(db, { name: "t", schema, query });
  });

  const plain = (rows: Row[]) => JSON.parse(JSON.stringify(rows)) as Row[];

  async function check(db: SqlDriver, table: ParsedTable, view: View, search: string | undefined, label: string): Promise<boolean> {
    const query = { filter: view.filter, sort: view.sort, order: view.order, search };
    const got = await queryIndex(db, { name: "t", schema: table.schema, query });
    if (!got) return false;
    let want = applyView(table, view);
    if (search) want = searchRows(want, search, { schema: table.schema, bodies: table.bodies });
    assert.equal(got.count, want.length, `${label}: count of ${JSON.stringify(query)}`);
    const rows = await got.rows(0, want.length);
    assert.deepEqual(
      rows.map((x) => x.id),
      want.map((x) => x.id),
      `${label}: order of ${JSON.stringify(query)}`,
    );
    assert.deepEqual(rows, plain(want), `${label}: rows of ${JSON.stringify(query)}`);
    return true;
  }

  function tableOf(rows: Row[], bodies?: Record<string, string>): ParsedTable {
    return { path: "", schema, rows, views: [], meta: {} as never, bodies };
  }

  test("a field holding values its type doesn't is not answered by the index", async () => {
    const rows: Row[] = [
      { id: "a", n: 1 },
      { id: "b", n: "two" as never },
      { id: "c", n: 3 },
    ];
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    assert.equal(await queryIndex(db, { name: "t", schema, query: { filter: [{ field: "n", operator: "gt", value: 0 }] } }), null);
    assert.equal(await queryIndex(db, { name: "t", schema, query: { sort: [{ field: "n", direction: "asc" }] } }), null);
    // Other fields are fine.
    const ok = await queryIndex(db, { name: "t", schema, query: { filter: [{ field: "name", operator: "empty" }] } });
    assert.equal(ok?.count, 3);
    // Fixed by an edit, the field is answerable again.
    await putRows(db, { name: "t", schema, rows: [{ id: "b", n: 2 }], key: "k2" });
    assert.equal((await queryIndex(db, { name: "t", schema, query: { filter: [{ field: "n", operator: "gt", value: 0 }] } }))?.count, 3);
  });

  test("empty cells are neither greater nor less than anything", () => {
    const t = tableOf([{ id: "a", n: 0 }, { id: "b" }, { id: "c", n: null as never }, { id: "d", n: "" as never }, { id: "e", n: 5 }]);
    const ids = (operator: "gt" | "gte" | "lt" | "lte", value: number) =>
      applyView(t, { id: "v", name: "v", layout: "table", filter: [{ field: "n", operator, value }] }).map((r) => r.id);
    assert.deepEqual(ids("gte", 0), ["a", "e"]);
    assert.deepEqual(ids("lt", 5), ["a"]);
    assert.deepEqual(ids("lte", 100), ["a", "e"]);
    assert.deepEqual(ids("gt", -1), ["a", "e"]);
  });

  test("a stale, missing or dropped index says so", async () => {
    const db = driver();
    assert.equal(await isIndexStale(db, "t", "k"), true);
    assert.equal(await queryIndex(db, { name: "t", schema }), null);
    await buildIndex(db, { name: "t", schema, rows: [{ id: "a" }], key: "k" });
    assert.equal(await isIndexStale(db, "t", "k"), false);
    assert.equal(await isIndexStale(db, "t", "other"), true);
    assert.equal(await indexKey(db, "t"), "k");
    // A changed schema is another table's index.
    const changed: TableSchema = { fields: [...schema.fields, { name: "extra", type: "string" }] };
    assert.equal(await queryIndex(db, { name: "t", schema: changed }), null);
    await dropIndex(db, "t");
    assert.equal(await isIndexStale(db, "t", "k"), true);
    assert.equal(await queryIndex(db, { name: "t", schema }), null);
  });

  test("several tables share one database", async () => {
    const db = driver();
    await buildIndex(db, { name: "a", schema, rows: [{ id: "1", name: "one" }, { id: "2", name: "two" }], key: "ka" });
    await buildIndex(db, { name: "b", schema, rows: [{ id: "9", name: "nine" }], key: "kb" });
    assert.equal((await queryIndex(db, { name: "a", schema }))?.count, 2);
    assert.equal((await queryIndex(db, { name: "b", schema }))?.count, 1);
    await buildIndex(db, { name: "a", schema, rows: [{ id: "3", name: "three" }], key: "ka2" });
    assert.deepEqual((await (await queryIndex(db, { name: "a", schema }))!.rows(0, 10)).map((r) => r.id), ["3"]);
    await dropIndex(db, "a");
    assert.equal((await queryIndex(db, { name: "b", schema }))?.count, 1);
  });

  test("edits in place leave the index answering what a rebuild would", async () => {
    const r = random(42);
    let rows = makeRows(21, 150);
    let bodies = bodiesFor(rows, 21);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, bodies, key: "k0" });
    for (let step = 1; step <= 40; step++) {
      const kind = r.int(4);
      if (kind === 0 && rows.length > 0) {
        const gone = r.pick(rows).id;
        rows = rows.filter((x) => x.id !== gone);
        const { [gone]: _, ...rest } = bodies;
        bodies = rest;
        await removeRows(db, { name: "t", schema, ids: [gone], key: `k${step}` });
      } else if (kind === 1) {
        const fresh = makeRows(1000 + step, 1)[0]!;
        fresh.id = `new${step}`;
        rows = [...rows, fresh];
        await putRows(db, { name: "t", schema, rows: [fresh], key: `k${step}` });
      } else if (kind === 2) {
        const at = r.int(rows.length);
        const edited = { ...rows[at]!, ...makeRows(2000 + step, 1)[0]!, id: rows[at]!.id };
        rows = rows.map((x, i) => (i === at ? edited : x));
        await putRows(db, { name: "t", schema, rows: [edited], key: `k${step}` });
      } else {
        const id = r.pick(rows).id;
        const body = r.pick(["", "fresh needle page", "ÜNÏ again"]);
        bodies = { ...bodies };
        if (body === "") delete bodies[id];
        else bodies[id] = body;
        await putRows(db, { name: "t", schema, rows: [rows.find((x) => x.id === id)!], bodies: { [id]: body }, key: `k${step}` });
      }
      const table = tableOf(rows, bodies);
      for (let q = 0; q < 12; q++) {
        const view: View = {
          id: "v",
          name: "v",
          layout: "table",
          filter: [randomFilter(r)],
          sort: [{ field: r.pick(["name", "n", "when", "level"]), direction: r.pick(["asc", "desc"] as const) }],
        };
        await check(db, table, view, r.pick([undefined, "needle", "ünï", "fresh"]), `step ${step}`);
      }
    }
    // The full-text index agrees with the rows it was edited along with.
    await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
    // Rows added in place come last, as appended rows do; a rebuild of the same rows agrees.
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema, rows, bodies, key: "z" });
    const a = await (await queryIndex(db, { name: "t", schema }))!.rows(0, 1e6);
    const b = await (await queryIndex(fresh, { name: "t", schema }))!.rows(0, 1e6);
    assert.deepEqual(
      a.map((x) => x.id).sort(),
      b.map((x) => x.id).sort(),
    );
  });

  test("rows can be streamed in", async () => {
    const rows = makeRows(8, 500);
    async function* stream() {
      for (const row of rows) yield row;
    }
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows: stream(), key: "k", batchSize: 100 });
    const table = tableOf(rows);
    assert.ok(await check(db, table, { id: "v", name: "v", layout: "table", sort: [{ field: "name", direction: "asc" }] }, undefined, "stream"));
  });

  test("a page of rows is a window onto the same order", async () => {
    const rows = makeRows(4, 120);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    const all = await queryIndex(db, { name: "t", schema, query: { sort: [{ field: "n", direction: "desc" }] } });
    const whole = await all!.rows(0, 120);
    const part = await all!.rows(30, 45);
    assert.deepEqual(part, whole.slice(30, 45));
    assert.deepEqual(await all!.rows(10, 10), []);
  });

  test("formulas that read other rows are not indexed", async () => {
    const lookup: TableSchema = {
      fields: [
        { name: "n", type: "number" },
        { name: "total", type: "number", computed: { dialect: "table-expr-v1", expr: "(sum (values n))" } },
      ],
    };
    const rows: Row[] = [{ id: "a", n: 1 }, { id: "b", n: 2 }];
    const db = driver();
    await buildIndex(db, { name: "t", schema: lookup, rows, key: "k" });
    assert.equal(await queryIndex(db, { name: "t", schema: lookup, query: { sort: [{ field: "total", direction: "asc" }] } }), null);
    assert.equal((await queryIndex(db, { name: "t", schema: lookup, query: { sort: [{ field: "n", direction: "desc" }] } }))?.count, 2);
    await assert.rejects(putRows(db, { name: "t", schema: lookup, rows: [{ id: "c", n: 3 }], key: "k2" }), /rebuild/);
  });

  test("a sort is indexed the first time it is asked for, and again after a rebuild", async () => {
    const db = driver();
    const sorted = { sort: [{ field: "n", direction: "desc" as const }] };
    const indexes = async () => (await db.all("select name from sqlite_master where type = 'index' and name like 'r1_o%'")).map((r) => r.name);
    await buildIndex(db, { name: "t", schema, rows: makeRows(3, 50), key: "k" });
    assert.deepEqual(await indexes(), []);
    await queryIndex(db, { name: "t", schema, query: sorted });
    assert.deepEqual(await indexes(), ["r1_o1d"]);
    await buildIndex(db, { name: "t", schema, rows: makeRows(4, 50), key: "k2" });
    assert.deepEqual(await indexes(), []);
    await queryIndex(db, { name: "t", schema, query: sorted });
    assert.deepEqual(await indexes(), ["r1_o1d"]);
  });

  test("a RowSource over memory and one over the index give the same windows", async () => {
    const rows = makeRows(6, 40);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    const indexed = (await queryIndex(db, { name: "t", schema }))!;
    const memory = arraySource(plain(applyView(tableOf(rows), { id: "v", name: "v", layout: "table" })));
    assert.equal(memory.count, indexed.count);
    for (const [a, b] of [[0, 10], [35, 60], [5, 5], [-3, 2]] as const) {
      assert.deepEqual(await indexed.rows(Math.max(a, 0), b), memory.rows(a, b));
    }
  });

  test("a search index left for later answers the same before, while and after it's made, through edits", async () => {
    const rows = makeRows(21, 400);
    const bodies = bodiesFor(rows, 21);
    let table = tableOf(rows, bodies);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, bodies, key: "k", search: "later" });
    const r = random(5);
    const searches = ["needle", " NEEDLE ", "ünï", "ap", "a b", "x", "r1", "100%", "edited", "zzz"];
    const compare = async (label: string) => {
      for (const search of searches) {
        const view: View = { id: "v", name: "v", layout: "table", sort: [{ field: "name", direction: r.pick(["asc", "desc"] as const) }] };
        assert.equal(await check(db, table, view, search, `${label}, "${search}"`), true);
      }
    };
    await compare("before");
    let steps = 0;
    for (;;) {
      // Edits land on rows the search index has reached, and on rows it hasn't. (Only so many: each adds a row to reach.)
      if (steps >= 5) {
        steps++;
        if (!(await buildSearchIndex(db, "t", 64))) break;
        continue;
      }
      const edited = r.pick(table.rows);
      const next = { ...edited, name: `edited ${steps}` };
      const added = { id: `new-${steps}`, name: "needle added" };
      const gone = r.pick(table.rows.filter((x) => x.id !== edited.id)).id;
      await putRows(db, { name: "t", schema, rows: [next, added], key: `k${steps}` });
      await removeRows(db, { name: "t", schema, ids: [gone], key: `k${steps}b` });
      table = tableOf([...table.rows.map((x) => (x.id === edited.id ? next : x)).filter((x) => x.id !== gone), added], bodies);
      await compare(`after ${steps} steps`);
      steps++;
      if (!(await buildSearchIndex(db, "t", 64))) break;
    }
    assert.ok(steps > 4, `made in ${steps} steps`);
    assert.equal(await buildSearchIndex(db, "t", 64), false);
    await compare("whole");
    // Whole, it is what a build that made it at once holds: the same rows found by the same text.
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema, rows: table.rows, bodies, key: "k" });
    for (const search of ["needle", "edited", "ünï"]) {
      const a = await queryIndex(db, { name: "t", schema, query: { search } });
      const b = await queryIndex(fresh, { name: "t", schema, query: { search } });
      assert.deepEqual((await a!.ids(0, a!.count)).sort(), (await b!.ids(0, b!.count)).sort(), search);
    }
  });

  test("a window deep in file order is the same rows as skipping to it, through edits", async () => {
    const rows = Array.from({ length: 6000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, n: i }));
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    // Gaps in the positions, and rows at the end: a place is not a position.
    await removeRows(db, { name: "t", schema, ids: ["r10", "r2500", "r2501", "r4999"], key: "k2" });
    await putRows(db, { name: "t", schema, rows: [{ id: "new-a", name: "A" }, { id: "new-b", name: "B" }], key: "k3" });
    const want = [...rows.filter((r) => !["r10", "r2500", "r2501", "r4999"].includes(r.id)).map((r) => r.id), "new-a", "new-b"];
    const all = (await queryIndex(db, { name: "t", schema }))!;
    assert.equal(all.count, want.length);
    for (const [a, b] of [[0, 50], [1999, 2003], [2000, 2200], [2490, 2510], [5990, 6100], [3000, 3000]] as const) {
      assert.deepEqual(await all.ids(a, b), want.slice(a, b), `ids ${a} to ${b}`);
      assert.deepEqual((await all.rows(a, b)).map((r) => r.id), want.slice(a, b), `rows ${a} to ${b}`);
    }
  });

  test("rows removed go back where they were, with their pages, and at the end if another row has the place", async () => {
    const rows = Array.from({ length: 3000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, n: i }));
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, bodies: { r2500: "a needle here" }, key: "k" });
    const removed = await removeRows(db, { name: "t", schema, ids: ["r10", "nope", "r2500", "r2999"], key: "k2" });
    assert.deepEqual(removed.map((r) => r.row.id), ["r10", "r2500", "r2999"]);
    assert.deepEqual(removed[1]!.row, { ...rows[2500], double: 5000 });
    // The last row's place is taken by a row added since.
    await putRows(db, { name: "t", schema, rows: [{ id: "new", name: "New" }], key: "k3" });
    await putRows(db, {
      name: "t",
      schema,
      rows: removed.map((r) => r.row),
      bodies: { r2500: "a needle here" },
      at: Object.fromEntries(removed.map((r) => [r.row.id, r.at])),
      key: "k4",
    });
    const all = (await queryIndex(db, { name: "t", schema }))!;
    assert.deepEqual(await all.ids(0, all.count), [...rows.slice(0, 2999).map((r) => r.id), "new", "r2999"]);
    assert.deepEqual(await all.ids(2490, 2510), rows.slice(2490, 2510).map((r) => r.id));
    const found = (await queryIndex(db, { name: "t", schema, query: { search: "needle" } }))!;
    assert.deepEqual(await found.ids(0, found.count), ["r2500"]);
    const sorted = (await queryIndex(db, { name: "t", schema, query: { sort: [{ field: "n", direction: "desc" }] } }))!;
    assert.deepEqual(await sorted.ids(0, 3), ["r2999", "r2998", "r2997"]);
  });

  test("rows are read in file order while their index is still being built", async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, n: i }));
    const db = driver();
    assert.deepEqual(await rowsBeingBuilt(db, "t", 0, 10), []);
    const seen: number[] = [];
    async function* streamed() {
      for (const [i, row] of rows.entries()) {
        // After each batch of 100 has gone in: those rows are there to read, the build not yet done.
        if (i > 0 && i % 250 === 0) {
          const got = await rowsBeingBuilt(db, "t", i - 150, i - 100);
          seen.push(got.length);
          assert.deepEqual(got.map((r) => r.id), rows.slice(i - 150, i - 100).map((r) => r.id), `at ${i}`);
          assert.equal(await queryIndex(db, { name: "t", schema }), null, "not a whole index yet");
          // Past what's in: only what there is.
          assert.ok((await rowsBeingBuilt(db, "t", i - 100, i + 500)).length <= 100 + 100);
        }
        yield row;
      }
    }
    await buildIndex(db, { name: "t", schema, rows: streamed(), key: "k", batchSize: 100 });
    assert.deepEqual(seen, [50, 50, 50]);
    assert.equal((await queryIndex(db, { name: "t", schema }))!.count, 1000);
    assert.deepEqual((await rowsBeingBuilt(db, "t", 990, 1010)).map((r) => r.id), rows.slice(990).map((r) => r.id));
  });
  test("a build committed in steps is no index until its last step, and none if it fails", async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, n: i }));
    const db = driver();
    // An index from before, which the new build replaces.
    await buildIndex(db, { name: "t", schema, rows: rows.slice(0, 10), key: "old" });
    assert.equal((await queryIndex(db, { name: "t", schema }))!.count, 10);
    let midway = 0;
    async function* streamed(fail: boolean) {
      for (const [i, row] of rows.entries()) {
        if (i === 600) {
          // Steps have been committed by now: the rows are there to read as they arrive, and it is nobody's index yet.
          midway = (await rowsBeingBuilt(db, "t", 0, 1000)).length;
          assert.equal(await queryIndex(db, { name: "t", schema }), null, "no index part-way");
          assert.equal(await isIndexStale(db, "t", "old"), true, "the old key is gone");
          if (fail) throw new Error("the file ended early");
        }
        yield row;
      }
    }
    await assert.rejects(buildIndex(db, { name: "t", schema, rows: streamed(true), key: "new", batchSize: 50, commitEvery: 200 }), /ended early/);
    assert.ok(midway >= 400 && midway <= 600, `${midway} rows in at row 600`);
    // Failed: nothing of it is left, and there is no index, old or new.
    assert.equal(await queryIndex(db, { name: "t", schema }), null);
    assert.deepEqual(await rowsBeingBuilt(db, "t", 0, 10), []);
    // Whole: the same index a single transaction makes.
    await buildIndex(db, { name: "t", schema, rows: streamed(false), key: "new", batchSize: 50, commitEvery: 200, search: "later" });
    const stepped = (await queryIndex(db, { name: "t", schema }))!;
    const once = driver();
    await buildIndex(once, { name: "t", schema, rows, key: "new" });
    const whole = (await queryIndex(once, { name: "t", schema }))!;
    assert.equal(stepped.count, 1000);
    assert.deepEqual(await stepped.rows(0, 1000), await whole.rows(0, 1000));
    assert.equal(await isIndexStale(db, "t", "new"), false);
  });

  // -- A change of fields, in place (#551) --------------------------------

  const formula = (expr: string) => ({ dialect: "table-expr-v1", expr }) as const;
  const field = (name: string) => schema.fields.find((f) => f.name === name)!;
  const without = (...gone: string[]) => schema.fields.filter((f) => !gone.includes(f.name));

  /** Random views over the fields of `to`, and searches. */
  function views(r: ReturnType<typeof random>, to: TableSchema, count: number): { view: View; search: string | undefined }[] {
    const names = to.fields.map((f) => f.name);
    return Array.from({ length: count }, () => {
      const filter = Array.from({ length: r.int(2) }, () => ({ ...randomFilter(r), field: r.pick(names) }) as ViewFilter);
      const sort = Array.from({ length: r.int(3) }, () => ({ field: r.pick(names), direction: r.pick(["asc", "desc"] as const) }));
      const search = r.int(3) === 0 ? r.pick(["needle", "ünï", "ap", "x", "r1", "2026", "low", "zzz"]) : undefined;
      return { view: { id: "v", name: "v", layout: "table", filter, sort } as View, search };
    });
  }

  /**
   * The index changed from `schema` to `to` in place, filled a few rows at
   * a time with edits between, answers what a build of the same rows with
   * `to` answers: never anything else while it fills, and once it's done,
   * the same queries, with the same ones left to memory.
   */
  async function changedInPlace(label: string, to: TableSchema, options: { seed: number; from?: TableSchema; stray?: (row: Row, i: number) => void; edits?: boolean; search?: "later"; then?: TableSchema }) {
    const from = options.from ?? schema;
    const r = random(options.seed);
    let rows = makeRows(options.seed, 300);
    rows.forEach((row, i) => options.stray?.(row, i));
    const bodies = bodiesFor(rows, options.seed);
    const db = driver();
    await buildIndex(db, { name: "t", schema: from, rows, bodies, key: "k", ...(options.search ? { search: options.search } : {}) });
    // What the file holds after the change: no values for a field that went, nor a formula's.
    const kept = (row: Row, now: TableSchema) => {
      const out = { ...row };
      for (const f of from.fields) if (!now.fields.some((g) => g.name === f.name && !g.computed)) delete out[f.name];
      return out;
    };
    let now = to;
    assert.equal(await alterIndex(db, "t", from, to), true, `${label}: changed in place`);
    rows = rows.map((row) => kept(row, to));
    const table = () => ({ path: "", schema: now, rows, views: [], meta: {} as never, bodies }) as ParsedTable;
    let steps = 0;
    let answered = 0;
    for (;;) {
      // Whatever is asked meanwhile is answered rightly, or left to memory.
      for (const { view, search } of views(r, now, 15)) if (await check(db, table(), view, search, `${label}, filling ${steps}`)) answered++;
      // Unsorted and unsearched, it's answered from the first.
      assert.ok(await check(db, table(), { id: "v", name: "v", layout: "table" }, undefined, `${label}: in file order`), `${label}: answered in file order while it fills`);
      if (options.edits && steps < 4) {
        const edited = { ...rows[r.int(rows.length)]! };
        Object.assign(edited, kept(makeRows(5000 + steps, 1)[0]!, now), { id: edited.id });
        const added = { ...kept(makeRows(6000 + steps, 1)[0]!, now), id: `new-${steps}` };
        const gone = r.pick(rows.filter((x) => x.id !== edited.id)).id;
        await putRows(db, { name: "t", schema: now, rows: [edited, added], key: `k${steps}` });
        await removeRows(db, { name: "t", schema: now, ids: [gone], key: `k${steps}b` });
        rows = [...rows.map((x) => (x.id === edited.id ? edited : x)).filter((x) => x.id !== gone), added];
      }
      if (options.then && steps === 2) {
        // Changed again before it's done.
        assert.equal(await alterIndex(db, "t", now, options.then), true, `${label}: changed again`);
        now = options.then;
        rows = rows.map((row) => kept(row, now));
      }
      steps++;
      // A host may ask for the search's own index meanwhile: it waits for the search text.
      await buildSearchIndex(db, "t", 64);
      if (!(await fillIndex(db, "t", now, 64))) break;
    }
    assert.equal(await indexFilling(db, "t"), false);
    while (await buildSearchIndex(db, "t", 64)) {
      // A step at a time.
    }
    // The full-text index agrees with the rows it was made from.
    await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema: now, rows, bodies, key: "z" });
    // Each field sorted by alone, then random views.
    const sorts = now.fields.map((f) => ({ view: { id: "v", name: "v", layout: "table", sort: [{ field: f.name, direction: "asc" }] } as View, search: undefined }));
    const promised: string[] = [];
    for (const { view, search } of [...sorts, ...views(r, now, 120)]) {
      const query = { filter: view.filter, sort: view.sort, search };
      const mine = await queryIndex(db, { name: "t", schema: now, query });
      const theirs = await queryIndex(fresh, { name: "t", schema: now, query });
      assert.equal(mine === null, theirs === null, `${label}: the same promises for ${JSON.stringify(query)}`);
      if (mine) assert.ok(await check(db, table(), view, search, `${label}, filled`));
      if (mine && !view.filter?.length && !search && view.sort?.length === 1) promised.push(view.sort[0]!.field);
    }
    return { steps, answered, promised };
  }

  test("a formula field added is worked out a step at a time, and shown at once", async () => {
    const triple = { name: "triple", type: "number" as const, computed: formula("(* n 3)") };
    const { steps } = await changedInPlace("formula added", { fields: [...schema.fields, triple] }, { seed: 31, edits: true });
    assert.ok(steps > 3, `filled in ${steps} steps`);
  });

  test("a field added between others takes what the rows hold under its name", async () => {
    const fields = [...schema.fields];
    fields.splice(2, 0, { name: "note", type: "string" });
    await changedInPlace("field added", { fields }, { seed: 32, edits: true, stray: (row, i) => i % 3 === 0 && (row.note = i % 9 === 0 ? 4 : `note ${i}`) });
  });

  test("fields removed leave the rows, the columns and the search without them", async () => {
    await changedInPlace("fields removed", { fields: without("flag", "when", "name") }, { seed: 33, edits: true });
  });

  test("fields moved and retyped answer as a build of the new fields does", async () => {
    // `stamp` holds instants as text: as a datetime, it's sorted by instant.
    const from: TableSchema = { fields: [...schema.fields, { name: "stamp", type: "string" }] };
    const fields = [field("level"), { name: "stamp", type: "datetime" as const }, field("n"), { ...field("when"), type: "string" as const }, field("name"), field("flag"), field("tags"), field("double"), field("day")];
    const { promised } = await changedInPlace("moved and retyped", { fields }, { seed: 34, from, edits: true, stray: (row, i) => i % 4 !== 0 && (row.stamp = dates[i % dates.length]!) });
    assert.ok(promised.includes("stamp") && promised.includes("when"), `sorted by the index once filled: ${promised.join(", ")}`);
  });

  test("a searched field's values worked out again are searched as they now are", async () => {
    // `name` becomes a formula: the search finds what it gives, not what the rows held.
    const to: TableSchema = { fields: schema.fields.map((f) => (f.name === "name" ? { ...f, computed: formula('(concatenate "row " level)') } : f)) };
    await changedInPlace("searched formula", to, { seed: 39, edits: true });
  });

  test("a field's wrong values are counted the same whether edited before or after the fill reaches them", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: `r${i}`, n: i, ...(i === 10 || i === 250 ? { note: 4 } : i % 2 ? { note: `note ${i}` } : {}) })) as Row[];
    const to: TableSchema = { fields: [...schema.fields, { name: "note", type: "string" }] };
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    assert.equal(await alterIndex(db, "t", schema, to), true);
    assert.equal(await fillIndex(db, "t", to, 64), true);
    // Row 250, ahead of the fill, is put right; row 10, behind it, still holds a number.
    const fixed = rows.map((r) => (r.id === "r250" ? { ...r, note: "fine" } : r));
    await putRows(db, { name: "t", schema: to, rows: [fixed[250]!], key: "k2" });
    while (await fillIndex(db, "t", to, 64)) {
      // To the end.
    }
    const byNote = { sort: [{ field: "note", direction: "asc" as const }] };
    assert.equal(await queryIndex(db, { name: "t", schema: to, query: byNote }), null, "row 10 still holds a number");
    // Put right too, the field is sorted by the index.
    await putRows(db, { name: "t", schema: to, rows: [{ ...rows[10]!, note: "ten" }], key: "k3" });
    assert.ok(await queryIndex(db, { name: "t", schema: to, query: byNote }));
  });

  test("a formula changed, or taken away, is worked out again", async () => {
    await changedInPlace("formula changed", { fields: schema.fields.map((f) => (f.name === "double" ? { ...f, computed: formula("(+ n 1)") } : f)) }, { seed: 35, edits: true });
    await changedInPlace("formula gone", { fields: schema.fields.map((f) => (f.name === "double" ? { name: "double", type: "number" as const } : f)) }, { seed: 36, edits: true });
  });

  test("a change made while the last is still being filled carries on from it", async () => {
    const triple = { name: "triple", type: "number" as const, computed: formula("(* n 3)") };
    const first: TableSchema = { fields: [field("name"), { ...field("level"), type: "date" as const }, ...without("name", "level", "flag"), triple] };
    const then: TableSchema = { fields: [...first.fields.filter((f) => f.name !== "when"), { name: "flag2", type: "string" }] };
    await changedInPlace("changed twice", first, { seed: 37, edits: true, then, search: "later" });
  });

  test("a field removed is gone from rows read and saved, its values kept hidden in the rows", async () => {
    const db = driver();
    const rows = makeRows(41, 300);
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    const gone: TableSchema = { fields: without("name") };
    assert.equal(await alterIndex(db, "t", schema, gone), true);
    while (await fillIndex(db, "t", gone, 64)) {
      // To the end.
    }
    const held = async () => (await db.all("select count(*) as n from r1 where json_type(j, '$.name') is not null"))[0]!.n as number;
    assert.equal(await held(), rows.filter((r) => "name" in r).length, "kept in the rows' JSON");
    // Read without it.
    const read = await (await queryIndex(db, { name: "t", schema: gone }))!.rows(0, 300);
    assert.equal(read.filter((r) => "name" in r).length, 0);
    // Saved without it.
    let text = "";
    for await (const piece of storedRows(db, { name: "t", schema: gone })) text += piece;
    assert.equal(text.split("\n").filter((l) => l.includes('"name":')).length, 0);
    assert.equal(text.split("\n").filter(Boolean).length, 300);
    // A row removed is given back whole, so put back (undo) it's as it was, its hidden value with it.
    const named = rows.filter((r) => typeof r.name === "string").at(-1)!;
    const [back] = await removeRows(db, { name: "t", schema: gone, ids: [named.id], key: "k2" });
    assert.equal(back!.row.name, named.name);
    // A row edited meanwhile keeps its hidden value (the app's row hasn't got it).
    const edited = rows.filter((r) => typeof r.name === "string")[0]!;
    const { name: _, ...shown } = edited;
    await putRows(db, { name: "t", schema: gone, rows: [{ ...shown, n: 12345 }], key: "k3" });
    assert.equal((await held()) , rows.filter((r) => "name" in r).length - 1, "only the removed row's has gone");
  });

  test("a field removed and then restored (undo) comes back with its values; a new field of its name starts empty", async () => {
    const rows = makeRows(43, 300);
    const named = rows.filter((r) => typeof r.name === "string");
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    // Removed, and a formula added while it's hidden: the fill writes every row's JSON again.
    const triple = { name: "triple", type: "number" as const, computed: formula("(* n 3)") };
    const gone: TableSchema = { fields: [...without("name"), triple] };
    const whole: TableSchema = { fields: [...schema.fields, triple] };
    assert.equal(await alterIndex(db, "t", schema, gone), true);
    while (await fillIndex(db, "t", gone, 64)) {
      // To the end.
    }
    // An edit to another field meanwhile, on a row with a name.
    const { name: _, ...shown } = named[0]!;
    await putRows(db, { name: "t", schema: gone, rows: [{ ...shown, n: 777 }], key: "k2" });
    // Undo: the field comes back where it was, with its values.
    assert.equal(await alterIndex(db, "t", gone, whole, { restore: ["name"] }), true);
    while (await fillIndex(db, "t", whole, 64)) {
      // To the end.
    }
    const now = rows.map((r) => (r.id === named[0]!.id ? { ...r, n: 777 } : r));
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema: whole, rows: now, key: "z" });
    for (const query of [{}, { sort: [{ field: "name", direction: "asc" as const }] }, { filter: [{ field: "name", operator: "contains" as const, value: "a" }] }, { search: "apple" }]) {
      const mine = await queryIndex(db, { name: "t", schema: whole, query });
      const theirs = await queryIndex(fresh, { name: "t", schema: whole, query });
      assert.equal(mine === null, theirs === null, JSON.stringify(query));
      if (mine) assert.deepEqual(await mine.rows(0, 300), await theirs!.rows(0, 300), JSON.stringify(query));
    }
    // Removed again, and a new field takes the name: it starts empty.
    assert.equal(await alterIndex(db, "t", whole, gone), true);
    const renamed: TableSchema = { fields: [...gone.fields, { name: "name", type: "string" }] };
    assert.equal(await alterIndex(db, "t", gone, renamed), true);
    while (await fillIndex(db, "t", renamed, 64)) {
      // To the end.
    }
    const read = await (await queryIndex(db, { name: "t", schema: renamed }))!.rows(0, 300);
    assert.equal(read.filter((r) => "name" in r).length, 0, "a new field holds nothing");
    assert.equal((await db.all("select count(*) as n from r1 where json_type(j, '$.name') is not null"))[0]!.n, 0);
  });

  test("a fill writes a batch of rows in one statement, not one a row", async () => {
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows: makeRows(42, 300), key: "k" });
    const to: TableSchema = { fields: [...schema.fields, { name: "triple", type: "number", computed: formula("(* n 3)") }] };
    assert.equal(await alterIndex(db, "t", schema, to), true);
    // Every statement the fill sends, whichever way it's sent.
    let updates = 0;
    const counted: SqlDriver = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) => ((updates += /^\s*update r/i.test(sql) ? 1 : 0), db.run(sql, params)),
      all: (sql, params) => db.all(sql, params),
      ...(db.batch ? { batch: (sql: string, lists: SqlValue[][]) => ((updates += /^\s*update r/i.test(sql) ? lists.length : 0), db.batch!(sql, lists)) } : {}),
    };
    let steps = 0;
    while (await fillIndex(counted, "t", to, 64)) steps++;
    assert.equal(steps, 5);
    assert.equal(updates, 5, "one update a batch of 64 rows");
    // And it is filled: sorted by the index, as a build gives.
    assert.ok(await queryIndex(db, { name: "t", schema: to, query: { sort: [{ field: "triple", direction: "asc" }] } }));
  });

  test("a build drops a fill left under way: its fields are counted as the build found them", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ id: `r${i}`, n: i, ...(i === 5 ? { note: 4 } : {}) })) as Row[];
    const to: TableSchema = { fields: [...schema.fields, { name: "note", type: "string" }] };
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    assert.equal(await alterIndex(db, "t", schema, to), true);
    // Built again before the fill was done (as an app that couldn't change it in place does).
    await buildIndex(db, { name: "t", schema: to, rows, key: "k2" });
    assert.equal(await indexFilling(db, "t"), false);
    while (await fillIndex(db, "t", to, 64)) {
      // Nothing left to fill.
    }
    // Row 5's note is a number: the index doesn't promise the field.
    assert.equal(await queryIndex(db, { name: "t", schema: to, query: { sort: [{ field: "note", direction: "asc" }] } }), null);
  });

  test("a change it can't make in place says so, and the index is left as it was", async () => {
    const db = driver();
    const rows = makeRows(38, 50);
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    const added: TableSchema = { fields: [...schema.fields, { name: "x", type: "string" }] };
    // Not the schema it was built for.
    assert.equal(await alterIndex(db, "t", added, schema), false);
    // A formula over other rows.
    const across: TableSchema = { fields: [...schema.fields, { name: "rank", type: "number", computed: formula("(sum (values n))") }] };
    assert.equal(await alterIndex(db, "t", schema, across), false);
    assert.equal(await alterIndex(driver(), "t", schema, added), false, "no index");
    assert.equal((await queryIndex(db, { name: "t", schema }))?.count, 50);
  });
  // -- Ranges of rows replaced as a changed rows file has them (replaceRowRanges) --

  /** Rows split into files, as a bundle's rows/ folder holds them, and where each file starts in the index's order. */
  interface Files {
    rows: Row[][];
    starts: number[];
  }

  const flat = (files: Files) => files.rows.flat();

  /** The index's rows, positions and all, outside [from, before): what a range's change must leave alone. */
  async function outside(db: SqlDriver, from: number, before: number | null) {
    return db.all(`select * from r1 where pos < ?${before === null ? "" : " or pos >= ?"} order by pos`, before === null ? [from] : [from, before]);
  }

  /** The index holds what a fresh build of the same rows holds: rows in order, search hits, totals, wrong-value counts. */
  async function sameAsBuilt(db: SqlDriver, rows: Row[], bodies: Record<string, string>, r: ReturnType<typeof random>, label: string) {
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema, rows, bodies, key: "z" });
    const all = await queryIndex(db, { name: "t", schema });
    const want = await queryIndex(fresh, { name: "t", schema });
    assert.ok(all && want, `${label}: indexed`);
    assert.deepEqual(await all!.rows(0, 1e6), await want!.rows(0, 1e6), `${label}: rows in file order`);
    assert.deepEqual(await all!.totals(), await want!.totals(), `${label}: totals`);
    const bad = async (d: SqlDriver) => d.all("select fld, bad from _bad where n = 1 and bad > 0 order by fld");
    assert.deepEqual(await bad(db), await bad(fresh), `${label}: wrong values counted`);
    for (const search of ["needle", "ünï", "edited", "r1"]) {
      const a = await queryIndex(db, { name: "t", schema, query: { search } });
      const b = await queryIndex(fresh, { name: "t", schema, query: { search } });
      if (a === null || b === null) {
        assert.equal(a, b, `${label}: "${search}" answered alike`);
        continue;
      }
      assert.deepEqual(await a.ids(0, a.count), await b.ids(0, b.count), `${label}: "${search}" found`);
    }
    const table = tableOf(rows, bodies);
    for (let q = 0; q < 6; q++) {
      const view: View = {
        id: "v",
        name: "v",
        layout: "table",
        filter: [randomFilter(r)],
        sort: [{ field: r.pick(["name", "when", "level"]), direction: r.pick(["asc", "desc"] as const) }],
      };
      await check(db, table, view, r.pick([undefined, "needle", "ünï"]), label);
    }
    // Whole, the search's own index agrees with the rows (part-made, it holds only those it has reached).
    const making = (await db.all("select 1 from _fts where n = 1")).length > 0;
    try {
      if (!making) await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
    } catch (e) {
      throw new Error(`${label}: search index ${String(e)}`);
    }
  }

  /** A file's rows changed as a sync might: some gone, some edited, some new, now and then one holding a wrong value, pages with them. */
  function changed(r: ReturnType<typeof random>, rows: Row[], step: number, bodies: Record<string, string>): { rows: Row[]; pages: Record<string, string> } {
    const out: Row[] = [];
    const pages: Record<string, string> = {};
    for (const row of rows) {
      const k = r.int(8);
      if (k === 0) continue;
      if (k === 1) {
        const edited: Row = { ...row, ...makeRows(3000 + step * 31 + out.length, 1)[0]!, id: row.id, name: `edited ${step}` };
        if (r.int(6) === 0) edited.n = "not a number" as never;
        out.push(edited);
      } else out.push(row);
      // A page changed or taken away along with the file.
      if (r.int(12) === 0) pages[row.id] = r.pick(["", "needle synced page", "ÜNÏ synced"]);
      if (r.int(10) === 0) {
        const id = `s${step}-${out.length}`;
        out.push({ ...makeRows(4000 + step * 37 + out.length, 1)[0]!, id, name: r.pick(["needle new", "ünï new", "plain"]) });
        if (r.int(2) === 0) pages[id] = r.pick(["needle came with it", "ünï page too"]);
      }
    }
    for (const row of rows) if (!out.some((x) => x.id === row.id)) delete bodies[row.id];
    for (const [id, page] of Object.entries(pages)) {
      if (!out.some((x) => x.id === id)) delete pages[id];
      else if (page === "") delete bodies[id];
      else bodies[id] = page;
    }
    return { rows: out, pages };
  }

  test("ranges replaced leave the index as a fresh build of the same rows: grown, shrunk, emptied, added at the end, two at once", async () => {
    for (const search of ["now", "later"] as const) {
      const r = random(search === "now" ? 7 : 8);
      const all = makeRows(61, 600);
      const bodies = bodiesFor(all, 61);
      const files: Files = { rows: [], starts: [] };
      for (let i = 0; i < all.length; i += 100) {
        files.starts.push(builtPlace(i + 1));
        files.rows.push(all.slice(i, i + 100));
      }
      const db = driver();
      await buildIndex(db, { name: "t", schema, rows: all, bodies, key: "k0", search });
      const range = (k: number, rows: Row[], pages?: Record<string, string>): RowRange => ({
        from: files.starts[k]!,
        before: files.starts[k + 1] ?? null,
        rows,
        ...(pages ? { bodies: pages } : {}),
      });
      const apply = async (picked: { k: number; rows: Row[]; pages?: Record<string, string> }[], step: number) => {
        let placeOf = (p: number) => p;
        await replaceRowRanges(db, {
          name: "t",
          schema,
          ranges: picked.map(({ k, rows, pages }) => range(k, rows, pages)),
          key: `k${step}`,
          within: async (f) => void (placeOf = f),
        });
        for (const { k, rows } of picked) files.rows[k] = rows;
        // Where each file starts now: as the index placed them.
        files.starts = files.starts.map(placeOf);
        // Each file's rows are between its start and the next's.
        const at = (await db.all("select pos from r1 order by pos")).map((x) => Number(x.pos));
        let i = 0;
        files.rows.forEach((rows, f) => {
          for (const _ of rows) {
            assert.ok(at[i]! >= files.starts[f]! && (files.starts[f + 1] === undefined || at[i]! < files.starts[f + 1]!), `step ${step}: row ${i} in file ${f}`);
            i++;
          }
        });
      };
      const kinds = ["grows", "shrinks", "emptied", "at the end", "two at once", "a page alone", "a burst into one gap", "random"] as const;
      for (let step = 1; step <= 36; step++) {
        const kind = kinds[step <= kinds.length * 2 ? (step - 1) % kinds.length : kinds.length - 1]!;
        const label = `${search}, step ${step} (${kind})`;
        const k = r.int(files.rows.length);
        if (kind === "grows") {
          const extra = Array.from({ length: 1 + r.int(40) }, (_, i) => ({ ...makeRows(5000 + step * 41 + i, 1)[0]!, id: `g${step}-${i}`, name: "needle grown" }));
          const rows = [...files.rows[k]!];
          rows.splice(r.int(rows.length + 1), 0, ...extra);
          const pages = Object.fromEntries(extra.filter(() => r.int(3) === 0).map((x) => [x.id, "needle page grown"]));
          Object.assign(bodies, pages);
          await apply([{ k, rows, pages }], step);
        } else if (kind === "shrinks") {
          await apply([{ k, rows: files.rows[k]!.filter(() => r.int(3) !== 0) }], step);
        } else if (kind === "emptied") {
          for (const row of files.rows[k]!) delete bodies[row.id];
          await apply([{ k, rows: [] }], step);
        } else if (kind === "at the end") {
          const last = files.rows.length - 1;
          const end = Number((await db.all("select coalesce(max(pos), 0) as m from r1"))[0]!.m);
          const from = Math.max(end, files.starts[last]!) + 1;
          const rows = Array.from({ length: 1 + r.int(30) }, (_, i) => ({ ...makeRows(6000 + step * 43 + i, 1)[0]!, id: `e${step}-${i}` }));
          // A new file after the last: the last one's range now ends where it begins.
          files.starts.push(from);
          files.rows.push([]);
          await apply([{ k: files.rows.length - 1, rows }], step);
        } else if (kind === "two at once" && files.rows.length > 1) {
          const [a, b] = [k, (k + 1 + r.int(files.rows.length - 1)) % files.rows.length].sort((x, y) => x - y) as [number, number];
          const ca = changed(r, files.rows[a]!, step, bodies);
          const cb = changed(r, files.rows[b]!, step + 100, bodies);
          // A row moved from one file to the other in the same change.
          if (ca.rows.length > 0) cb.rows.splice(r.int(cb.rows.length + 1), 0, ca.rows.splice(r.int(ca.rows.length), 1)[0]!);
          await apply([{ k: a, rows: ca.rows, pages: ca.pages }, { k: b, rows: cb.rows, pages: cb.pages }], step);
        } else if (kind === "a burst into one gap" && files.rows[k]!.length > 1) {
          // Rows put in one at a time between the same two rows, as a sync might trim each change to: the gap runs out.
          const at = 1 + r.int(files.rows[k]!.length - 1);
          for (let b = 0; b < 14; b++) {
            const prev = files.rows[k]![at - 1]!;
            const next = files.rows[k]![at]!;
            const [p, q] = await Promise.all([prev, next].map(async (x) => Number((await db.all("select pos from r1 where id = ?", [x.id]))[0]!.pos)));
            const added = { ...makeRows(7000 + step * 47 + b, 1)[0]!, id: `b${step}-${b}`, name: "needle burst" };
            let placeOf = (x: number) => x;
            await replaceRowRanges(db, { name: "t", schema, ranges: [{ from: p! + 1, before: q!, rows: [added] }], key: `b${step}-${b}`, within: async (f) => void (placeOf = f) });
            files.rows[k] = [...files.rows[k]!.slice(0, at), added, ...files.rows[k]!.slice(at)];
            files.starts = files.starts.map(placeOf);
          }
        } else if (kind === "a page alone" && files.rows[k]!.length > 0) {
          // A page edited elsewhere: no rows file changed, the one row and its page as a range.
          const at = r.int(files.rows[k]!.length);
          const row = files.rows[k]![at]!;
          const pos = Number((await db.all("select pos from r1 where id = ?", [row.id]))[0]!.pos);
          const page = r.pick(["needle edited elsewhere", "", "ünï elsewhere"]);
          if (page === "") delete bodies[row.id];
          else bodies[row.id] = page;
          await replaceRowRanges(db, { name: "t", schema, ranges: [{ from: pos, before: pos + 1, rows: [row], bodies: { [row.id]: page } }], key: `p${step}` });
        } else {
          const c = changed(r, files.rows[k]!, step, bodies);
          await apply([{ k, rows: c.rows, pages: c.pages }], step);
        }
        if (search === "later" && step % 4 === 0) await buildSearchIndex(db, "t", 64);
        await sameAsBuilt(db, flat(files), bodies, r, label);
      }
      while (await buildSearchIndex(db, "t", 64)) {
        // To the end.
      }
      await sameAsBuilt(db, flat(files), bodies, r, `${search}, whole`);
    }
  });

  test("ranges replaced while a field is filled in, or the search index made, end as a fresh build does", async () => {
    const note = { name: "note", type: "string" as const };
    const to: TableSchema = { fields: [...schema.fields, note] };
    const rows = makeRows(64, 400).map((x, i) => (i % 50 === 7 ? { ...x, note: 4 as never } : i % 2 ? { ...x, note: `needle ${i}` } : x));
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k", search: "later" });
    assert.equal(await alterIndex(db, "t", schema, to), true);
    // Both part-way: the fill and the search index have reached some rows, not others.
    await fillIndex(db, "t", to, 64);
    await fillIndex(db, "t", to, 64);
    await buildSearchIndex(db, "t", 64);
    await buildSearchIndex(db, "t", 64);
    const grown = [...rows.slice(0, 50), ...Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, name: "needle grown", note: i === 3 ? (9 as never) : "fine" }))];
    const later = rows.slice(300, 400).map((x) => ({ ...x, note: "ünï edited" }));
    await replaceRowRanges(db, {
      name: "t",
      schema: to,
      ranges: [
        { from: builtPlace(1), before: builtPlace(51), rows: grown },
        { from: builtPlace(301), before: null, rows: later },
      ],
      key: "k2",
    });
    while ((await fillIndex(db, "t", to, 64)) || (await buildSearchIndex(db, "t", 64))) {
      // To the end of both.
    }
    const now = [...grown, ...rows.slice(50, 300), ...later];
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema: to, rows: now, key: "z" });
    assert.deepEqual(await (await queryIndex(db, { name: "t", schema: to }))!.rows(0, 1e6), await (await queryIndex(fresh, { name: "t", schema: to }))!.rows(0, 1e6));
    const bad = async (d: SqlDriver) => d.all("select fld, bad from _bad where n = 1 and bad > 0 order by fld");
    assert.deepEqual(await bad(db), await bad(fresh));
    for (const search of ["needle", "ünï", "grown"]) {
      const a = await queryIndex(db, { name: "t", schema: to, query: { search } });
      const b = await queryIndex(fresh, { name: "t", schema: to, query: { search } });
      assert.deepEqual(await a!.ids(0, a!.count), await b!.ids(0, b!.count), search);
    }
    await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
  });

  /** The same index with its rows at places 1, 2, 3…: as an index built before gaps were left. */
  async function gapless(db: SqlDriver) {
    const at = (await db.all("select pos from r1 order by pos")).map((x) => Number(x.pos));
    for (let i = 0; i < at.length; i++) await db.run("update r1 set pos = ? where pos = ?", [-(i + 1), at[i]!]);
    await db.run("update r1 set pos = -pos where pos < 0");
    await db.run("insert into x1(x1) values('rebuild')");
  }

  test("places with gaps between them are found as places without", async () => {
    const r = random(66);
    const rows = makeRows(66, 3000);
    const bodies = bodiesFor(rows, 66);
    const gapped = driver();
    const dense = driver();
    await buildIndex(gapped, { name: "t", schema, rows, bodies, key: "k" });
    await buildIndex(dense, { name: "t", schema, rows, bodies, key: "k" });
    await gapless(dense);
    assert.ok(JSON.stringify(await gapped.all("select pos from r1 order by pos limit 3")) !== JSON.stringify(await dense.all("select pos from r1 order by pos limit 3")));
    for (let q = 0; q < 40; q++) {
      const query = {
        ...(q % 3 === 0 ? {} : { filter: [randomFilter(r)] }),
        ...(q % 2 === 0 ? {} : { sort: [{ field: r.pick(["name", "n", "level"]), direction: r.pick(["asc", "desc"] as const) }] }),
        ...(q % 5 === 0 ? { search: r.pick(["needle", "ünï"]) } : {}),
      };
      const a = await queryIndex(gapped, { name: "t", schema, query });
      const b = await queryIndex(dense, { name: "t", schema, query });
      if (a === null || b === null) {
        assert.equal(a, b);
        continue;
      }
      assert.equal(a.count, b.count);
      // Windows near the start and deep in (past where a window is found by place), and rows' places.
      for (const start of [0, 7, 1999, 2400, Math.max(0, a.count - 5)]) assert.deepEqual(await a.ids(start, start + 20), await b.ids(start, start + 20), `${JSON.stringify(query)} at ${start}`);
      for (const id of [rows[0]!.id, rows[1500]!.id, rows[2999]!.id, r.pick(rows).id]) assert.equal(await a.placeOf(id), await b.placeOf(id), `${JSON.stringify(query)} ${id}`);
    }
    for (const [start, end] of [[0, 10], [5, 9], [2500, 2600], [2990, 3010]] as const) {
      assert.deepEqual(await rowsBeingBuilt(gapped, "t", start, end), await rowsBeingBuilt(dense, "t", start, end));
    }
  });

  test("a burst into one gap places a few rows again, and where files start and the search has got to go with them", async () => {
    for (const layout of ["gapped", "gapless"] as const) {
      const rows = makeRows(67, 400);
      const db = driver();
      await buildIndex(db, { name: "t", schema, rows, key: "k", search: layout === "gapped" ? "later" : "now" });
      if (layout === "gapless") await gapless(db);
      else await buildSearchIndex(db, "t", 120);
      const ids = async () => (await db.all("select pos, id from r1 order by pos")).map((x) => ({ pos: Number(x.pos), id: String(x.id) }));
      // Four files of 100 rows: where each starts.
      let starts = (await ids()).filter((_, i) => i % 100 === 0).map((x) => x.pos);
      let now = [...rows];
      // Into the gap before file 1's first row, then before row 60 (behind where the search index has got to).
      for (const before of [100, 60]) {
        for (let b = 0; b < 24; b++) {
          const list = await ids();
          const p = list[before - 1]!.pos;
          const q = list[before]!.pos;
          const added = { ...makeRows(8000 + before * 31 + b, 1)[0]!, id: `burst-${before}-${b}`, name: "needle burst" };
          let placeOf = (x: number) => x;
          await replaceRowRanges(db, { name: "t", schema, ranges: [{ from: p + 1, before: q, rows: [added] }], key: `k${before}-${b}`, within: async (f) => void (placeOf = f) });
          starts = starts.map(placeOf);
          now = [...now.slice(0, before), added, ...now.slice(before)];
          // Each file still begins with the row it began with.
          const after = await ids();
          for (const [f, s] of starts.entries()) {
            const first = after.find((x) => x.pos >= s)!;
            assert.equal(first.id, f === 0 ? now[0]!.id : rows[f * 100]!.id, `${layout}: file ${f} after ${b + 1} into ${before}`);
          }
        }
      }
      const fresh = driver();
      await buildIndex(fresh, { name: "t", schema, rows: now, key: "z" });
      assert.deepEqual(await (await queryIndex(db, { name: "t", schema }))!.ids(0, 1e6), now.map((x) => x.id));
      for (const search of ["needle", "ünï"]) {
        const a = await queryIndex(db, { name: "t", schema, query: { search } });
        const b = await queryIndex(fresh, { name: "t", schema, query: { search } });
        assert.deepEqual(await a!.ids(0, a!.count), await b!.ids(0, b!.count), `${layout}: ${search}`);
      }
      while (await buildSearchIndex(db, "t", 120)) {
        // To the end.
      }
      await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
    }
  });

  test("rows placed again where a fill has got to are filled once, and counted once", async () => {
    const note = { name: "note", type: "string" as const };
    const to: TableSchema = { fields: [...schema.fields, note] };
    const rows = makeRows(68, 400).map((x, i) => (i % 9 === 4 ? { ...x, note: 4 as never } : { ...x, note: `needle ${i}` }));
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k", search: "later" });
    assert.equal(await alterIndex(db, "t", schema, to), true);
    await fillIndex(db, "t", to, 64);
    await fillIndex(db, "t", to, 64);
    await buildSearchIndex(db, "t", 64);
    await buildSearchIndex(db, "t", 64);
    let now = [...rows];
    // Into the gap just before where both have got to, again and again: rows on both sides of it are placed again.
    for (let b = 0; b < 30; b++) {
      const list = (await db.all("select pos from r1 order by pos")).map((x) => Number(x.pos));
      // Just before the last row both have reached: a window from here takes in rows on both sides of it.
      const at = 127;
      const added = { ...makeRows(9000 + b, 1)[0]!, id: `fillburst-${b}`, note: b % 4 === 0 ? (7 as never) : "ünï burst" };
      await replaceRowRanges(db, { name: "t", schema: to, ranges: [{ from: list[at - 1]! + 1, before: list[at]!, rows: [added] }], key: `f${b}` });
      now = [...now.slice(0, at), added, ...now.slice(at)];
    }
    while ((await fillIndex(db, "t", to, 64)) || (await buildSearchIndex(db, "t", 64))) {
      // To the end of both.
    }
    const fresh = driver();
    await buildIndex(fresh, { name: "t", schema: to, rows: now, key: "z" });
    assert.deepEqual(await (await queryIndex(db, { name: "t", schema: to }))!.rows(0, 1e6), await (await queryIndex(fresh, { name: "t", schema: to }))!.rows(0, 1e6));
    const bad = async (d: SqlDriver) => d.all("select fld, bad from _bad where n = 1 and bad > 0 order by fld");
    assert.deepEqual(await bad(db), await bad(fresh));
    for (const search of ["needle", "ünï"]) {
      const a = await queryIndex(db, { name: "t", schema: to, query: { search } });
      const c = await queryIndex(fresh, { name: "t", schema: to, query: { search } });
      assert.deepEqual(await a!.ids(0, a!.count), await c!.ids(0, c!.count), search);
    }
    await db.run("insert into x1(x1, rank) values('integrity-check', 1)");
  });

  test("a range that keeps its size, or shrinks, changes nothing outside it, and moves nothing", async () => {
    const rows = makeRows(62, 300);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, bodies: bodiesFor(rows, 62), key: "k" });
    const [from, to] = [builtPlace(101), builtPlace(201)];
    const before = await outside(db, from, to);
    const same = rows.slice(100, 200).map((x, i) => (i % 3 === 0 ? { ...x, name: `edited ${i}` } : x));
    let placeOf = (p: number) => -p;
    await replaceRowRanges(db, { name: "t", schema, ranges: [{ from, before: to, rows: same }], key: "k2", within: async (f) => void (placeOf = f) });
    for (const p of [0, from, to, to + 1, builtPlace(300), builtPlace(301)]) assert.equal(placeOf(p), p);
    assert.deepEqual(await outside(db, from, to), before);
    await replaceRowRanges(db, { name: "t", schema, ranges: [{ from, before: to, rows: same.slice(0, 40) }], key: "k3" });
    assert.deepEqual(await outside(db, from, to), before);
    // Grown, as long as it fits among its places: still nothing outside it.
    const more = [...same.slice(0, 40), ...makeRows(65, 300).map((x) => ({ ...x, id: `more-${x.id}` }))];
    await replaceRowRanges(db, { name: "t", schema, ranges: [{ from, before: to, rows: more }], key: "k4" });
    assert.deepEqual(await outside(db, from, to), before);
    assert.equal((await queryIndex(db, { name: "t", schema }))!.count, 540);
  });

  test("a range keeps a row's page and hidden fields' values while its id stays", async () => {
    const rows: Row[] = [{ id: "a", name: "A", n: 1 }, { id: "b", name: "B", n: 2 }, { id: "c", name: "C", n: 3 }];
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, bodies: { b: "needle page" }, key: "k" });
    await replaceRowRanges(db, { name: "t", schema, ranges: [{ from: builtPlace(2), before: null, rows: [{ id: "b", name: "B2" }, { id: "d", name: "D" }] }], key: "k2" });
    const found = await queryIndex(db, { name: "t", schema, query: { search: "needle" } });
    assert.deepEqual(await found!.ids(0, found!.count), ["b"]);
    assert.deepEqual((await (await queryIndex(db, { name: "t", schema }))!.ids(0, 10)), ["a", "b", "d"]);
  });

  test("a range it can't take in changes nothing: an id twice, ranges out of order, formulas over other rows", async () => {
    const rows = makeRows(63, 50);
    const db = driver();
    await buildIndex(db, { name: "t", schema, rows, key: "k" });
    const was = await outside(db, 0, 0);
    await assert.rejects(replaceRowRanges(db, { name: "t", schema, ranges: [{ from: builtPlace(1), before: builtPlace(11), rows: [rows[0]!, rows[0]!] }], key: "k2" }), /same id/);
    // A row from outside every range is a row on two lines too.
    await assert.rejects(replaceRowRanges(db, { name: "t", schema, ranges: [{ from: builtPlace(1), before: builtPlace(11), rows: [rows[20]!] }], key: "k2" }), /same id/);
    await assert.rejects(
      replaceRowRanges(db, { name: "t", schema, ranges: [{ from: 11, before: 21, rows: [] }, { from: 1, before: 11, rows: [] }], key: "k2" }),
      /order/,
    );
    await assert.rejects(replaceRowRanges(db, { name: "t", schema, ranges: [{ from: 11, before: 5, rows: [] }], key: "k2" }), /order/);
    const across: TableSchema = { fields: [...schema.fields, { name: "rank", type: "number", computed: formula("(sum (values n))") }] };
    const other = driver();
    await buildIndex(other, { name: "t", schema: across, rows, key: "k" });
    await assert.rejects(replaceRowRanges(other, { name: "t", schema: across, ranges: [{ from: 1, before: 2, rows: [] }], key: "k2" }), /rebuild/);
    assert.deepEqual(await outside(db, 0, 0), was);
    assert.equal(await indexKey(db, "t"), "k");
  });
}
