import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applyChanges as inMemory, diffBundle, RowsNotLoadedError } from "./changes.js";
import { formulaEngineSet } from "./engine.js";
import { applyChangesThroughEngine } from "./engineEdits.js";
import { needsEarlier } from "./settle.js";
import type { ParsedBundle, ParsedTable, Row } from "./types.js";
import { writeBundle } from "./writer.js";

const row = (id: string, title: string, status = "todo"): Row => ({ id, title, status });
const bundle = (rows: Row[], more: Partial<ParsedTable> = {}): ParsedBundle => ({
  path: "/x.table",
  meta: { title: "X" },
  tables: {
    tasks: {
      path: "/x.table/tables/tasks",
      schema: { fields: [{ name: "title", type: "string" }, { name: "status", type: "string" }] },
      rows,
      views: [{ id: "v1", name: "All", layout: "table" }],
      meta: {},
      ...more,
    },
  },
});
const clone = (b: ParsedBundle) => JSON.parse(JSON.stringify(b)) as ParsedBundle;
const edit = (b: ParsedBundle, f: (t: ParsedTable) => void) => {
  const next = clone(b);
  f(next.tables.tasks!);
  return next;
};
const rowsOf = (b: ParsedBundle) => b.tables.tasks!.rows;
const base = () => bundle([row("a", "A"), row("b", "B"), row("c", "C")]);

// Every case that applies changes, applied in memory and by the engine (#867, step 3a).
const WAYS: [string, typeof inMemory][] = [["in memory", inMemory], ...(formulaEngineSet() ? [["by the engine", applyChangesThroughEngine] as [string, typeof inMemory]] : [])];

for (const [way, applyChanges] of WAYS) {
  test(`a diff applied to the old bundle gives the new one (${way})`, () => {
    const before = base();
    const after = edit(before, t => {
      t.rows[0]!.title = "A2";
      t.rows.splice(1, 1);
      t.rows.push(row("d", "D"));
      t.rows.reverse();
      t.schema.fields.push({ name: "owner", type: "string" });
      t.views.push({ id: "v2", name: "Board", layout: "board" });
      t.meta.title = "Tasks";
      t.bodies = { a: "page\n" };
      t.cells = [{ id: "a", field: "status", note: "check" }];
    });
    const applied = applyChanges(before, JSON.parse(JSON.stringify(diffBundle(before, after))));
    const t = applied.tables.tasks!;
    const want = after.tables.tasks!;
    assert.deepEqual(t.rows, want.rows);
    assert.deepEqual(t.schema, want.schema);
    assert.deepEqual(t.views, want.views);
    assert.deepEqual(t.bodies, want.bodies);
    assert.deepEqual(t.cells, want.cells);
    assert.equal(t.meta.title, "Tasks");
  });
}

test("no change, no changes; a new modified_at isn't one", () => {
  const before = base();
  assert.deepEqual(diffBundle(before, clone(before)), []);
  assert.deepEqual(diffBundle(before, edit(before, t => void (t.meta.modified_at = "2026-11-21T00:00:00Z"))), []);
});
for (const [way, applyChanges] of WAYS) {
  test(`the bundle given isn't changed (${way})`, () => {
    const before = base();
    const snapshot = clone(before);
    applyChanges(before, diffBundle(before, edit(before, t => void (t.rows[0]!.title = "Z"))));
    assert.deepEqual(clone(before), snapshot);
  });

  test(`what the changes don't reach stays the same object (${way})`, () => {
    const b = base();
    b.tables.other = { ...b.tables.tasks!, rows: [row("z", "Z")] };
    const applied = applyChanges(b, diffBundle(b, edit(b, t => void (t.rows[1]!.title = "B2"))));
    const t = applied.tables.tasks!;
    // The engine's rows are made again from its own: the same rows, not the same objects.
    const kept = way === "in memory" ? assert.equal : assert.deepEqual;
    kept(t.rows[0], b.tables.tasks!.rows[0]);
    assert.notEqual(t.rows[1], b.tables.tasks!.rows[1]);
    kept(t.rows[2], b.tables.tasks!.rows[2]);
    assert.equal(t.schema, b.tables.tasks!.schema);
    assert.equal(t.views, b.tables.tasks!.views);
    assert.equal(applied.tables.other, b.tables.other);
  });

  test(`two sides editing different cells of one row both survive, in either order (${way})`, () => {
    const b = base();
    const one = diffBundle(b, edit(b, t => void (t.rows[0]!.title = "mine")));
    const two = diffBundle(b, edit(b, t => void (t.rows[0]!.status = "done")));
    for (const order of [[...one, ...two], [...two, ...one]]) {
      assert.deepEqual(rowsOf(applyChanges(b, order))[0], { id: "a", title: "mine", status: "done" });
    }
  });

  test(`two edits to one cell: the later in the order stands (${way})`, () => {
    const b = base();
    const one = diffBundle(b, edit(b, t => void (t.rows[0]!.title = "first")));
    const two = diffBundle(b, edit(b, t => void (t.rows[0]!.title = "second")));
    assert.equal(rowsOf(applyChanges(b, [...one, ...two]))[0]!.title, "second");
  });

  test(`deleted on one side and edited on the other: the row stays with the edit, in either order (${way})`, () => {
    const b = base();
    const del = diffBundle(b, edit(b, t => void t.rows.splice(1, 1)));
    const set = diffBundle(b, edit(b, t => void (t.rows[1]!.title = "kept")));
    for (const order of [[...del, ...set], [...set, ...del]]) {
      assert.equal(rowsOf(applyChanges(b, order)).find(r => r.id === "b")?.title, "kept");
    }
  });

  test(`an edit whose value isn't to be had is one all the same: it keeps its row, and changes nothing (${way})`, () => {
    const b = base();
    const del = diffBundle(b, edit(b, t => void t.rows.splice(0, 1)));
    const touch = { op: "touch" as const, table: "tasks", row: "a", change: "x" };
    for (const order of [[touch, ...del], [...del, touch]]) {
      const after = applyChanges(b, order);
      assert.deepEqual(rowsOf(after).find(r => r.id === "a"), row("a", "A"));
    }
    // A delete that had seen it deletes.
    assert.equal(rowsOf(applyChanges(b, [touch, { ...del[0]!, saw: ["x"] } as never])).length, 2);
    assert.equal(needsEarlier(applyChanges(b, del), [touch]), true);
  });

  test(`a delete made after seeing the edit deletes (${way})`, () => {
    const b = base();
    const set = diffBundle(b, edit(b, t => void (t.rows[1]!.title = "seen")));
    const edited = applyChanges(b, set);
    const del = diffBundle(edited, edit(edited, t => void t.rows.splice(1, 1)));
    assert.equal(rowsOf(applyChanges(b, [...set, ...del])).some(r => r.id === "b"), false);
    // And in a later call: the bundle keeps which changes it had.
    assert.equal(rowsOf(applyChanges(clone(edited), del)).some(r => r.id === "b"), false);
  });

  test(`a page comes back with a row kept by an edit (${way})`, () => {
    const b = bundle([row("a", "A")], { bodies: { a: "page\n" } });
    const del = diffBundle(b, edit(b, t => { t.rows.splice(0, 1); delete t.bodies!.a; }));
    const set = diffBundle(b, edit(b, t => void (t.rows[0]!.title = "kept")));
    assert.equal(applyChanges(b, [...del, ...set]).tables.tasks!.bodies?.a, "page\n");
  });

  test(`rows both sides insert after one row are all there, in one order (${way})`, () => {
    const b = base();
    const one = diffBundle(b, edit(b, t => void t.rows.splice(1, 0, row("x", "X"))));
    const two = diffBundle(b, edit(b, t => void t.rows.splice(1, 0, row("y", "Y"))));
    assert.deepEqual(rowsOf(applyChanges(b, [...one, ...two])).map(r => r.id), ["a", "y", "x", "b", "c"]);
  });

  test(`an insert whose neighbour has gone goes at the end (${way})`, () => {
    const b = base();
    const del = diffBundle(b, edit(b, t => void t.rows.splice(1, 1)));
    const add = diffBundle(b, edit(b, t => void t.rows.splice(2, 0, row("x", "X"))));
    assert.deepEqual(rowsOf(applyChanges(b, [...del, ...add])).map(r => r.id), ["a", "c", "x"]);
  });

  test(`a cell with two lines is read by its first, as the format says (${way})`, () => {
    const b = bundle([row("a", "A")], { cells: [{ id: "a", field: "status", note: "first" }, { id: "a", field: "status", note: "second" }] });
    const dropSecond = edit(b, t => void t.cells!.pop());
    assert.deepEqual(diffBundle(b, dropSecond), []);
    const changed = edit(b, t => void (t.cells = [{ id: "a", field: "status", note: "new" }]));
    assert.deepEqual(applyChanges(b, diffBundle(b, changed)).tables.tasks!.cells, [{ id: "a", field: "status", note: "new" }]);
  });
}

test("computed values aren't carried", () => {
  const b = bundle([{ id: "a", title: "A", status: "todo", total: 1 }]);
  b.tables.tasks!.schema.fields.push({ name: "total", type: "number", computed: { kind: "formula", expr: "1" } } as never);
  assert.deepEqual(diffBundle(b, edit(b, t => void (t.rows[0]!.total = 2))), []);
});
test("a table without its rows in memory is refused, not treated as empty", () => {
  const b = bundle([], { indexed: { count: 10, version: 1 } });
  assert.throws(() => diffBundle(b, clone(b)), RowsNotLoadedError);
});
for (const [way, applyChanges] of WAYS) {
  test(`the same order of the same changes writes byte-identical files (${way})`, async () => {
    const b = base();
    const changes = [
      ...diffBundle(b, edit(b, t => void (t.rows[0]!.title = "one"))),
      ...diffBundle(b, edit(b, t => void t.rows.push(row("d", "D")))),
      ...diffBundle(b, edit(b, t => void t.rows.splice(1, 1))),
    ];
    const read = async (dir: string) => {
      const out: Record<string, string> = {};
      const walk = async (at: string) => {
        for (const e of await readdir(join(dir, at), { withFileTypes: true })) {
          const rel = at ? `${at}/${e.name}` : e.name;
          if (e.isDirectory()) await walk(rel);
          else if (!rel.endsWith("table.json")) out[rel] = await readFile(join(dir, rel), "utf8");
        }
      };
      await walk("");
      return out;
    };
    const dirs = await Promise.all([1, 2].map(async () => join(await mkdtemp(join(tmpdir(), "changes-")), "x.table")));
    for (const dir of dirs) await writeBundle(dir, applyChanges(clone(b), JSON.parse(JSON.stringify(changes))));
    assert.deepEqual(await read(dirs[0]!), await read(dirs[1]!));
  });
}


test("many rows put in at once land where each would alone: after the row each names, first, or last where there's none by that name", () => {
  let seed = 5;
  const int = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const start = bundle([row("a", "A"), row("b", "B"), row("c", "C")], { heldEntries: [{ id: "n7", form: "f", at: "2026-12-01T00:00:00Z", reasons: [], row: { id: "n7" } }] });
  const inserts = Array.from({ length: 300 }, (_, i) => {
    const place = int(10);
    const after = place === 0 ? null : place === 1 ? "nobody" : place < 4 ? ["a", "b", "c"][int(3)]! : `n${int(i + 1)}`;
    return { op: "insert" as const, table: "tasks", row: `n${i % 290}`, values: row(`n${i % 290}`, `N${i}`), after, ...(i % 50 === 0 ? { page: `page ${i}`, cells: [{ id: `n${i % 290}`, field: "title", note: `${i}` }] } : {}) };
  });
  const alone = inserts.reduce((b, c) => inMemory(b, [c]), start);
  assert.deepEqual(inMemory(start, inserts), alone);
  assert.equal(alone.tables.tasks!.rows.length, 293);
  // A file made by hand with one id twice: as it was.
  const twice = bundle([row("a", "A"), row("a", "A again"), row("b", "B")]);
  assert.deepEqual(inMemory(twice, inserts), inserts.reduce((b, c) => inMemory(b, [c]), twice));
});
