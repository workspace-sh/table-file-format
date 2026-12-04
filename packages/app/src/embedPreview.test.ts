// A preview draws what the whole table would, holds nothing the embed doesn't show, and isn't used once it's out of date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyView, memoryViewRows, viewTotal, type Field, type Row, type RowGroup, type View } from "@workspace.sh/table-core";
import { readTable, type TableFs } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { relationLabel } from "@workspace.sh/table-ui/shared";

import { keptPreview, makePreview, previewStamp, rowsFilling, type PreviewStore } from "./embedPreview.ts";
import { previewRows } from "./embedPreviewRead.ts";
import { relatedTables } from "./bundles.ts";
import { withOtherFiles } from "./embed.ts";
import { openLibrary } from "./library.ts";
import { INDEXED_FROM } from "./indexed.ts";

const str = (name: string, more: Partial<Field> = {}): Field => ({ id: `f_${name}`, name, type: "string", ...more });
const fields: Field[] = [
  str("title"),
  { id: "f_n", name: "n", type: "number" },
  str("secret"),
  { id: "f_cost", name: "cost", type: "number" },
  { id: "f_twice", name: "twice", type: "number", computed: { dialect: "table-expr-v1", expr: "(* cost 2)" } },
];
const view: View = {
  id: "v1",
  name: "Public",
  layout: "table",
  fields: ["title", "n", "twice"],
  filter: [{ field: "secret", operator: "neq", value: "MARK_FILTER_VALUE" }],
  sort: [{ field: "cost", direction: "desc" }],
  columnWidths: { title: 200, secret: 77 },
  totals: { n: "sum", cost: "sum" },
  hidden: ["MARK_HIDDEN_ROW"],
};
const rows: Row[] = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, title: `T${i}`, n: i, secret: `MARK_SECRET_${i}`, cost: (i * 7) % 40 }));
rows.push({ id: "MARK_HIDDEN_ROW", title: "hidden", n: 1, secret: "s", cost: 99 }, { id: "rf", title: "MARK_FILTERED_ROW", n: 1, secret: "MARK_FILTER_VALUE", cost: 98 });

interface Written {
  fields?: Field[];
  views?: View[];
  rows?: string;
}

function memoryStore(): PreviewStore & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, get: async (k) => held.get(k) ?? null, set: async (k, v) => void held.set(k, v), remove: async (k) => void held.delete(k) };
}

async function inTable(w: Written, run: (dir: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "embed-preview-"));
  const dir = join(root, "b.table", "tables", "t");
  mkdirSync(join(dir, "rows"), { recursive: true });
  mkdirSync(join(dir, "bodies"));
  writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: w.fields ?? fields }));
  writeFileSync(join(dir, "views.json"), JSON.stringify(w.views ?? [view]));
  writeFileSync(join(dir, "rows", "0001.ndjson"), w.rows ?? rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  try {
    await run(dir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("it draws the rows, values, count and totals the whole table would", async () => {
  await inTable({}, async (dir) => {
    for (const n of [1, 5, 500]) {
      const p = (await makePreview(nodeFs, memoryStore(), { dir, rows: n }))!;
      const table = await readTable(nodeFs, dir);
      const want = applyView(table, table.views[0]!);
      assert.equal(p.count, want.length);
      assert.deepEqual(p.rows, want.slice(0, n).map((r) => ({ id: r.id, title: r.title, n: r.n, twice: r.twice })));
      assert.equal(p.totals.n, viewTotal(want, "n", "sum"));
      // Drawn again from itself, it's the same rows: nothing is filtered or sorted a second time.
      assert.deepEqual(applyView({ path: "", meta: {} as never, views: [], schema: p.schema, rows: p.rows }, p.view).map((r) => r.id), p.rows.map((r) => r.id));
    }
  });
});

test("nothing the embed doesn't show is in it", async () => {
  await inTable({}, async (dir) => {
    writeFileSync(join(dir, "bodies", "T--r33.md"), "MARK_PAGE");
    const store = memoryStore();
    assert.ok(await makePreview(nodeFs, store, { dir, rows: 5 }));
    const [stored] = [...store.held.values()];
    for (const mark of ["MARK_", "secret", "cost", "(*", "T--r33", "rf"]) assert.ok(!stored!.includes(mark), `${mark} is in ${stored}`);
    // The sixth row isn't either.
    const table = await readTable(nodeFs, dir);
    const sixth = applyView(table, view)[5]!;
    assert.ok(!stored!.includes(`"${sixth.title as string}"`));
  });
});

test("it's used while what it came from is as it was, and not after", async () => {
  const changes: Record<string, (dir: string) => void> = {
    "a row": (dir) => writeFileSync(join(dir, "rows", "0001.ndjson"), rows.map((r) => JSON.stringify(r.id === "r1" ? { ...r, title: "T9" } : r)).join("\n") + "\n"),
    "a rows file added": (dir) => writeFileSync(join(dir, "rows", "0002.ndjson"), '{"id":"z"}\n'),
    "a rows file gone": (dir) => unlinkSync(join(dir, "rows", "0001.ndjson")),
    "the schema": (dir) => writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: fields.slice(0, 4) })),
    "the views": (dir) => writeFileSync(join(dir, "views.json"), JSON.stringify([{ ...view, fields: ["title"] }])),
    "the table's own settings": (dir) => writeFileSync(join(dir, "meta.json"), "{}"),
    "a cell's note": (dir) => {
      mkdirSync(join(dir, "cells"));
      writeFileSync(join(dir, "cells", "0001.ndjson"), '{"id":"r1","field":"n","note":"x"}\n');
    },
    "a page of a row it shows": (dir) => writeFileSync(join(dir, "bodies", "T--r17.md"), "a page"),
  };
  for (const [what, change] of Object.entries(changes)) {
    await inTable({}, async (dir) => {
      const store = memoryStore();
      const of = { dir, rows: 10 };
      const made = await makePreview(nodeFs, store, of);
      assert.ok(made?.rows.some((r) => r.id === "r17"), JSON.stringify(made?.rows.map((r) => r.id)));
      assert.deepEqual(await keptPreview(nodeFs, store, of), made);
      change(dir);
      assert.equal(await keptPreview(nodeFs, store, of), null, what);
      assert.equal(store.held.size, 0, what);
    });
  }
});

test("a page of a row it doesn't show leaves it as it is", async () => {
  await inTable({}, async (dir) => {
    const store = memoryStore();
    const made = await makePreview(nodeFs, store, { dir, rows: 1 });
    const other = rows.find((r) => r.id !== made!.rows[0]!.id)!;
    writeFileSync(join(dir, "bodies", `T--${other.id}.md`), "a page");
    assert.deepEqual(await keptPreview(nodeFs, store, { dir, rows: 1 }), made);
  });
});

test("one table's previews are kept apart by view and by count", async () => {
  await inTable({ views: [view, { ...view, id: "v2", name: "Other", sort: [] }] }, async (dir) => {
    const store = memoryStore();
    const a = await makePreview(nodeFs, store, { dir, viewId: "v1", rows: 3 });
    const b = await makePreview(nodeFs, store, { dir, viewId: "other", rows: 3 });
    const c = await makePreview(nodeFs, store, { dir, viewId: "v1", rows: 4 });
    assert.equal(store.held.size, 3);
    assert.notDeepEqual(a!.rows, b!.rows);
    assert.deepEqual(await keptPreview(nodeFs, store, { dir, viewId: "v1", rows: 3 }), a);
    assert.deepEqual(await keptPreview(nodeFs, store, { dir, viewId: "other", rows: 3 }), b);
    assert.equal(c!.rows.length, 4);
  });
});

test("a grouped view's is the rows and groups it shows first, and of the field it groups by only what its headings say", async () => {
  const stage: Field = {
    id: "f_stage",
    name: "stage",
    type: "string",
    title: "Stage",
    categories: [{ value: "lead", label: "Lead", color: "blue" }, { value: "won", label: "MARK_UNSHOWN_CHOICE", color: "green" }, "MARK_BARE_CHOICE"],
    description: "MARK_FIELD_NOTE",
  };
  const staged = rows.map((r, i) => ({ ...r, stage: i % 3 === 0 ? "won" : "lead" }));
  const w: Written = { fields: [...fields, stage], views: [{ ...view, group: { field: "stage" } }], rows: staged.map((r) => JSON.stringify(r)).join("\n") + "\n" };
  await inTable(w, async (dir) => {
    const store = memoryStore();
    const p = (await makePreview(nodeFs, store, { dir, rows: 5 }))!;
    const table = await readTable(nodeFs, dir);
    const want = memoryViewRows(applyView(table, table.views[0]!), { group: "stage", schema: table.schema });
    assert.deepEqual(p.rows.map((r) => r.id), (want.rows(0, 5) as Row[]).map((r) => r.id));
    assert.deepEqual(p.groups, (want.groups() as RowGroup[]).filter((g) => g.start < 5));
    assert.equal(p.groups!.length, 1);
    assert.equal(p.view.group?.field, "stage");
    assert.deepEqual(p.schema.fields.find((f) => f.name === "stage"), { id: "f_stage", name: "stage", type: "string", title: "Stage", categories: [{ value: "lead", label: "Lead", color: "blue" }] });
    const [stored] = [...store.held.values()];
    for (const mark of ["MARK_UNSHOWN_CHOICE", "MARK_BARE_CHOICE", "MARK_FIELD_NOTE"]) assert.ok(!stored!.includes(mark), mark);
    // Drawn from it, a view reads the groups it holds.
    assert.deepEqual(previewRows(p).groups(), p.groups);
  });
});

test("what can't be drawn alone isn't previewed", async () => {
  const cases: Record<string, Written> = {
    "a board": { views: [{ ...view, layout: "board" }] },
    "a Sheet view": { views: [{ ...view, coordinates: true }] },
    "a colour by a field not shown": { views: [{ ...view, colors: [{ filter: [{ field: "secret", operator: "eq", value: "a" }], color: "red" }] }] },
    "a row linked in another file that isn't there": { fields: [{ ...fields[0]!, relation: { table: "other", field: "id" } } as Field, ...fields.slice(1)] },
    "a path for a linked table": { fields: [{ ...fields[0]!, relation: { table: "../../../elsewhere", field: "id" } } as Field, ...fields.slice(1)] },
    "a formula that reads the clock": { fields: [...fields.slice(0, 4), { ...fields[4]!, computed: { dialect: "table-expr-v1", expr: '(+ cost (len (today)))' } }] },
    "a line that isn't a row": { rows: '{"id":"a"}\nnot json\n' },
    "no such view": { views: [] },
  };
  for (const [what, w] of Object.entries(cases)) {
    await inTable(w, async (dir) => {
      const store = memoryStore();
      assert.equal(await makePreview(nodeFs, store, { dir, rows: 5 }), null, what);
      assert.equal(store.held.size, 0, what);
    });
  }
  await inTable({ views: [{ ...view, colors: [{ filter: [{ field: "n", operator: "gt", value: 3 }], color: "red" }] }] }, async (dir) => assert.ok(await makePreview(nodeFs, memoryStore(), { dir, rows: 5 })));
  // A cell file's column: its cells are named as the table names them, and an embed draws them so.
  await inTable({ fields: [{ ...fields[0]!, attachment: true }, ...fields.slice(1)] }, async (dir) => {
    const p = (await makePreview(nodeFs, memoryStore(), { dir, rows: 5 }))!;
    assert.ok(p);
    assert.deepEqual(p.rows.map((r) => r.title), applyView(await readTable(nodeFs, dir), view).slice(0, 5).map((r) => r.title));
    assert.equal(p.schema.fields.find((f) => f.name === "title")?.attachment, true);
  });
});

const companies: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, name: `Company ${i}`, tax: `MARK_TAX_${i}`, num: 1000 + i }));
const linkedTo: Field[] = [str("title"), str("company", { relation: { table: "companies", field: "id" } }), { id: "f_many", name: "many", type: "array", relation: { table: "companies", field: "id", cardinality: "many" } }, str("boss", { relation: { table: "t", field: "id" } })];
const linkedView: View = { id: "v", name: "V", layout: "table" };
const linkedRows: Row[] = [
  { id: "a", title: "A", company: "c1", many: ["c2", "c3"], boss: "b" },
  { id: "b", title: "B", company: "gone", many: [], boss: "" },
  { id: "c", title: "C", company: "c9" },
];

async function withCompanies(run: (dir: string, other: string) => Promise<void>, schema: object = { fields: [str("name"), str("tax")] }): Promise<void> {
  await inTable({ fields: linkedTo, views: [linkedView], rows: linkedRows.map((r) => JSON.stringify(r)).join("\n") }, async (dir) => {
    const other = join(dir, "..", "companies");
    mkdirSync(join(other, "rows"), { recursive: true });
    writeFileSync(join(other, "schema.json"), JSON.stringify(schema));
    writeFileSync(join(other, "rows", "0001.ndjson"), companies.map((r) => JSON.stringify(r)).join("\n"));
    await run(dir, other);
  });
}

test("linked rows are named as the whole table names them, and nothing else of their table is kept", async () => {
  for (const schema of [{ fields: [str("name"), str("tax")] }, { fields: [str("tax"), str("name")], primaryKey: ["name"] }, { fields: [str("name"), { id: "f_num", name: "num", type: "number" }, str("tax")], primaryKey: ["num"] }, { fields: [{ id: "f", name: "n", type: "number" }] }]) {
    await withCompanies(async (dir, other) => {
      const store = memoryStore();
      const of = { dir, rows: 2 };
      const p = (await makePreview(nodeFs, store, of))!;
      assert.ok(p);
      const whole = { companies: await readTable(nodeFs, other), t: await readTable(nodeFs, dir) };
      const kept = Object.fromEntries(Object.entries(p.linked).map(([name, l]) => [name, { path: "", meta: {} as never, views: [], ...l }]));
      for (const row of p.rows) {
        for (const f of linkedTo.slice(1)) {
          for (const id of [row[f.name]].flat().filter(Boolean)) assert.equal(relationLabel(f.relation!, id as string, kept), relationLabel(f.relation!, id as string, whole), `${row.id}.${f.name} ${id as string}`);
        }
      }
      assert.equal(relationLabel(linkedTo[1]!.relation!, "gone", kept), null);
      const stored = [...store.held.values()][0]!;
      assert.ok(!stored.includes("MARK_TAX") && !stored.includes("tax"), stored);
      assert.ok(!stored.includes("c9") && !stored.includes("Company 4"), stored);
      assert.deepEqual(await keptPreview(nodeFs, store, of), p);
      writeFileSync(join(other, "rows", "0001.ndjson"), companies.map((r) => JSON.stringify(r.id === "c1" ? { ...r, name: "Renamed 1" } : r)).join("\n"));
      assert.equal(await keptPreview(nodeFs, store, of), null);
    }, schema);
  }
});

// SPEC section 2, "relation": a name the bundle doesn't hold is the `.table` of that name beside it.
test("rows linked in the file beside it are named as the app names them, and it's made again when that file changes", async () => {
  for (const tableName of ["companies", "firms"]) {
    await inTable({ fields: linkedTo, views: [linkedView], rows: linkedRows.map((r) => JSON.stringify(r)).join("\n") }, async (dir) => {
      // Not in the bundle: only `t` is. `boss` links `t` itself.
      const bundle = join(dir, "..", "..");
      const other = join(bundle, "..", "companies.table", "tables", tableName);
      mkdirSync(join(other, "rows"), { recursive: true });
      writeFileSync(join(bundle, "..", "companies.table", "meta.json"), JSON.stringify({ formatVersion: 1, tables: [tableName] }));
      writeFileSync(join(other, "schema.json"), JSON.stringify({ fields: [str("name"), str("tax")] }));
      writeFileSync(join(other, "rows", "0001.ndjson"), companies.map((r) => JSON.stringify(r)).join("\n"));
      const store = memoryStore();
      const of = { dir, rows: 2 };
      const p = await makePreview(nodeFs, store, of);
      assert.ok(p, tableName);
      // As the app reads it: the file, and the one beside it its relations name.
      const lib = await withOtherFiles(nodeFs, await openLibrary(nodeFs, [bundle], []));
      const own = Object.entries(lib.paths).find(([, path]) => path === bundle)![0];
      const whole = relatedTables(lib.tables, own);
      assert.ok(whole.companies, tableName);
      const kept = Object.fromEntries(Object.entries(p.linked).map(([name, l]) => [name, { path: "", meta: {} as never, views: [], ...l }]));
      for (const row of p.rows) {
        for (const f of linkedTo.slice(1, 3)) {
          for (const id of [row[f.name]].flat().filter(Boolean)) assert.equal(relationLabel(f.relation!, id as string, kept), relationLabel(f.relation!, id as string, whole), `${tableName} ${row.id}.${f.name} ${id as string}`);
        }
      }
      const stored = [...store.held.values()][0]!;
      assert.ok(!stored.includes("MARK_TAX"), stored);
      assert.deepEqual(await keptPreview(nodeFs, store, of), p);
      writeFileSync(join(other, "rows", "0001.ndjson"), companies.map((r) => JSON.stringify(r.id === "c1" ? { ...r, name: "Renamed 1" } : r)).join("\n"));
      assert.equal(await keptPreview(nodeFs, store, of), null, tableName);
      const again = (await makePreview(nodeFs, store, of))!;
      assert.equal(relationLabel(linkedTo[1]!.relation!, "c1", Object.fromEntries(Object.entries(again.linked).map(([n, l]) => [n, { path: "", meta: {} as never, views: [], ...l }]))), "Renamed 1");
    });
  }
});

test("a table of that name in the bundle is the one linked, before the file beside it; and a file of more than one table, none of them that name, gives none", async () => {
  await withCompanies(async (dir) => {
    const bundle = join(dir, "..", "..");
    const beside = join(bundle, "..", "companies.table", "tables", "companies");
    mkdirSync(join(beside, "rows"), { recursive: true });
    writeFileSync(join(beside, "schema.json"), JSON.stringify({ fields: [str("name")] }));
    writeFileSync(join(beside, "rows", "0001.ndjson"), '{"id":"c1","name":"MARK_BESIDE"}\n');
    const p = (await makePreview(nodeFs, memoryStore(), { dir, rows: 2 }))!;
    assert.ok(p && !JSON.stringify(p).includes("MARK_BESIDE"));
  });
  await inTable({ fields: linkedTo.slice(0, 2), views: [linkedView], rows: linkedRows.map((r) => JSON.stringify(r)).join("\n") }, async (dir) => {
    const tables = join(dir, "..", "..", "..", "companies.table", "tables");
    for (const name of ["a", "b"]) {
      mkdirSync(join(tables, name, "rows"), { recursive: true });
      writeFileSync(join(tables, name, "schema.json"), JSON.stringify({ fields: [str("name")] }));
      writeFileSync(join(tables, name, "rows", "0001.ndjson"), '{"id":"c1","name":"x"}\n');
    }
    assert.equal(await makePreview(nodeFs, memoryStore(), { dir, rows: 2 }), null);
  });
});

test("a linked table's name is never a path, in a schema or in what's kept", async () => {
  const path = { fields: [linkedTo[0]!, str("company", { relation: { table: "../elsewhere", field: "id" } })], views: [linkedView], rows: linkedRows.map((r) => JSON.stringify(r)).join("\n") };
  await inTable(path, async (dir) => {
    const elsewhere = join(dir, "..", "..", "elsewhere");
    mkdirSync(join(elsewhere, "rows"), { recursive: true });
    writeFileSync(join(elsewhere, "schema.json"), JSON.stringify({ fields: [str("name")] }));
    writeFileSync(join(elsewhere, "rows", "0001.ndjson"), '{"id":"c1","name":"MARK_ELSEWHERE"}');
    const store = memoryStore();
    assert.equal(await makePreview(nodeFs, store, { dir, rows: 2 }), null);
    // What's kept, changed to name it with the stamp it would have.
    writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: [linkedTo[0]!] }));
    const made = (await makePreview(nodeFs, store, { dir, rows: 2 }))!;
    const linked = { "../elsewhere": { schema: { fields: [] }, rows: [] } };
    store.held.set([...store.held.keys()][0]!, JSON.stringify({ ...made, linked, stamp: await previewStamp(nodeFs, dir, Object.keys(linked)) }));
    assert.equal(await keptPreview(nodeFs, store, { dir, rows: 2 }), null);
  });
});

test("a linked table that can't be read in pieces, or changes while it is, gives no preview", async () => {
  await withCompanies(async (dir, other) => {
    writeFileSync(join(other, "rows", "0002.ndjson"), "not json\n");
    assert.equal(await makePreview(nodeFs, memoryStore(), { dir, rows: 2 }), null);
  });
  await withCompanies(async (dir, other) => {
    const changing: TableFs = {
      ...nodeFs,
      readRange: async (path, start, bytes) => {
        if (path.includes("companies")) writeFileSync(join(other, "schema.json"), JSON.stringify({ fields: [str("tax")] }));
        return nodeFs.readRange!(path, start, bytes);
      },
    };
    assert.equal(await makePreview(changing, memoryStore(), { dir, rows: 2 }), null);
  });
});

test("a formula over other rows of its table is worked out over all of them, as the whole table would", async () => {
  const over: Field[] = [...fields.slice(0, 4), { ...fields[4]!, computed: { dialect: "table-expr-v1", expr: '(- cost (max (values "cost")))' } }];
  const sorted: View = { ...view, sort: [{ field: "twice", direction: "asc" }], totals: { twice: "sum" } };
  await inTable({ fields: over, views: [sorted] }, async (dir) => {
    const store = memoryStore();
    const of = { dir, rows: 5 };
    const p = (await makePreview(nodeFs, store, of))!;
    assert.ok(p);
    const whole = applyView(await readTable(nodeFs, dir), sorted);
    assert.deepEqual(p.rows.map((r) => [r.id, r.twice]), whole.slice(0, 5).map((r) => [r.id, r.twice]));
    assert.equal(p.totals.twice, viewTotal(whole, "twice", "sum"));
    assert.equal(p.count, whole.length);
    assert.deepEqual(await keptPreview(nodeFs, store, of), p);
    // Another row changes every row's value: made again from the file as it is.
    writeFileSync(join(dir, "rows", "0002.ndjson"), JSON.stringify({ id: "big", title: "Big", n: 1, secret: "s", cost: 1000 }) + "\n");
    assert.equal(await keptPreview(nodeFs, store, of), null);
    const again = (await makePreview(nodeFs, store, of))!;
    assert.equal(again.rows[0]!.twice, applyView(await readTable(nodeFs, dir), sorted)[0]!.twice);
    assert.ok((again.rows[0]!.twice as number) <= -1000 + 40);
  });
});

test("a formula over other rows of a table too large to read whole gives no preview: it's read through its index", async () => {
  const over: Field[] = [str("title"), { id: "f_n", name: "n", type: "number" }, { id: "f_s", name: "s", type: "number", computed: { dialect: "table-expr-v1", expr: '(sum (values "n"))' } }];
  const many = Array.from({ length: INDEXED_FROM }, (_, i) => JSON.stringify({ id: `r${i}`, title: "t", n: i })).join("\n") + "\n";
  await inTable({ fields: over, views: [{ id: "v1", name: "V", layout: "table" }], rows: many }, async (dir) => {
    assert.equal(await makePreview(nodeFs, memoryStore(), { dir, rows: 5 }), null);
  });
});

test("a table with a cell's own note isn't previewed: the note is drawn with the cell", async () => {
  await inTable({}, async (dir) => {
    mkdirSync(join(dir, "cells"));
    writeFileSync(join(dir, "cells", "0001.ndjson"), '{"id":"r1","field":"n","note":"MARK_NOTE"}\n');
    assert.equal((await readTable(nodeFs, dir)).cells?.length, 1);
    assert.equal(await makePreview(nodeFs, memoryStore(), { dir, rows: 5 }), null);
  });
});

test("a table that changes while one is made gets none", async () => {
  await inTable({}, async (dir) => {
    const store = memoryStore();
    let read = false;
    const changing: TableFs = {
      ...nodeFs,
      readRange: async (path, start, bytes) => {
        if (!read) writeFileSync(join(dir, "views.json"), JSON.stringify([{ ...view, fields: ["title"] }]));
        read = true;
        return nodeFs.readRange!(path, start, bytes);
      },
    };
    assert.equal(await makePreview(changing, store, { dir, rows: 5 }), null);
    assert.equal(store.held.size, 0);
  });
});

test("a store that fails, or holds something else, is as if there were none", async () => {
  await inTable({}, async (dir) => {
    const of = { dir, rows: 5 };
    const failing: PreviewStore = { get: async () => { throw new Error("disk"); }, set: async () => { throw new Error("full"); }, remove: async () => { throw new Error("gone"); } };
    assert.ok(await makePreview(nodeFs, failing, of));
    assert.equal(await keptPreview(nodeFs, failing, of), null);
    for (const text of ["", "{", "null", "[]", '{"format":99}', '{"format":1,"stamp":"x"}', '{"format":1,"stamp":"x","rows":[],"pages":[],"count":0,"linked":{"../x":{}}}']) {
      const store = memoryStore();
      await makePreview(nodeFs, store, of);
      store.held.set([...store.held.keys()][0]!, text);
      assert.equal(await keptPreview(nodeFs, store, of), null, text);
    }
  });
});

test("a file system that can't say when a file changed keeps none", async () => {
  await inTable({}, async (dir) => {
    const { stamp: _stamp, ...without } = nodeFs;
    assert.equal(await makePreview(without, memoryStore(), { dir, rows: 5 }), null);
  });
});

test("a link that doesn't say how many rows holds as many as could show in the embed's height", async () => {
  // As short as a row can be: 24 px, or the view's own when it's shorter, and one more for a row cut at the foot.
  assert.equal(rowsFilling({}, 480), 21);
  assert.equal(rowsFilling({ rowHeight: 88 }, 480), 21);
  assert.equal(rowsFilling({ rowHeight: 12 }, 480), 41);
  assert.equal(rowsFilling({ rowHeights: { a: 10 } }, 480), 49);
  assert.equal(rowsFilling({ rowHeight: 0 }, 480), 61);
  await inTable({}, async (dir) => {
    const store = memoryStore();
    const p = (await makePreview(nodeFs, store, { dir, fills: 240 }))!;
    const want = applyView(await readTable(nodeFs, dir), view);
    assert.deepEqual(p.rows.map((r) => r.id), want.slice(0, rowsFilling(view, 240)).map((r) => r.id));
    assert.equal(p.count, want.length);
    // Kept apart from a count's, and from another height's.
    await makePreview(nodeFs, store, { dir, rows: 11 });
    await makePreview(nodeFs, store, { dir, fills: 480 });
    assert.equal(store.held.size, 3);
    assert.deepEqual(await keptPreview(nodeFs, store, { dir, fills: 240 }), p);
  });
});
