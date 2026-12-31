// Erasing from the tables an app holds, its undo and its indexes (SPEC section 15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AFTER_ERASING, diffBundle, eraseRows, type BundleChange, type ParsedTable, type Row, type TableSchema } from "@workspace.sh/table-core";
import { eraseInFolder, newErasures } from "@workspace.sh/table-core";
import { bundleToArchive } from "./tableFiles.ts";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";

import { initialAppState, tableApp, type AppAction, type AppState } from "./appState.ts";
import { withCellFormula, withCellNote } from "./edits.ts";
import { createIndexHost } from "./indexHost.ts";
import { makeIndexEdits } from "./indexed.ts";
import { removeIndexesOf } from "./node.ts";
import { firstRows, openIndexHost, removeIndexBeside } from "./nodeIndex.ts";
import { platformIn } from "./testing/indexPlatform.ts";

const schema: TableSchema = { fields: [{ id: "f1", name: "name", type: "string" }, { id: "f2", name: "phone", type: "string" }, { id: "f3", name: "met", type: "boolean" }] };
const ON = { on: "2027-01-04", reason: "chosen" } as const;
const table = (more: Partial<ParsedTable> = {}): ParsedTable => ({
  path: "",
  schema,
  rows: [{ id: "a", name: "Marigold", phone: "555 0100" }, { id: "b", name: "Otto", phone: "555 0200" }],
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
  ...more,
});
const start = (more: Partial<ParsedTable> = {}): AppState => initialAppState({ tables: { "x/t": table(more), "x/u": table({ rows: [] }) }, bundles: { x: { tables: ["t", "u"] } }, writesHistory: true });
const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(tableApp, s);
const rows = (s: AppState) => s.tables["x/t"]!.rows;
const everything = (s: AppState) => JSON.stringify([s.tables, s.onDisk, s.undo, s.editLog, s.indexWork, s.departed, s.asking]);

test("an erased row is in no undo, redo or edit still to write, and undoing everything never shows it", () => {
  let s = run(
    start(),
    { type: "updateRow", rowId: "a", field: "name", value: "Marigold two" },
    { type: "updateRow", rowId: "b", field: "name", value: "Bo" },
    { type: "updateBody", rowId: "a", content: "Marigold's page" },
    { type: "openPage", rowId: "a" },
    { type: "updateBody", rowId: "a", content: "Marigold's page, more" },
    { type: "undo" },
  );
  assert.match(everything(s), /Marigold/);
  s = run(s, { type: "erase", what: [{ row: "a" }], ...ON });
  assert.doesNotMatch(everything(s), /Marigold/);
  assert.equal(s.openPage, null);
  assert.deepEqual(s.dirty, ["x"]);
  // What's left to undo is what was done to the other row, and nothing that does nothing.
  assert.equal(s.undo["x/t"]!.past.length, 1);
  for (let i = 0; i < 5; i++) {
    s = run(s, { type: "undo" });
    assert.deepEqual(rows(s).map((r) => r.id), ["b"]);
  }
  assert.equal(rows(s)[0]!["name"], "Otto");
  for (let i = 0; i < 5; i++) s = run(s, { type: "redo" });
  assert.deepEqual(rows(s), [{ id: "b", name: "Bo", phone: "555 0200" }]);
  assert.equal(s.tables["x/t"]!.erased!.length, 1);
});

test("an erased field isn't undone, nor put back by the toast; a value typed after it stands, and undo reaches only that", () => {
  let s = run(start(), { type: "updateRow", rowId: "a", field: "phone", value: "555 0101" }, { type: "updateRow", rowId: "a", field: "name", value: "Mari" });
  s = { ...s, departed: { key: "x/t", viewId: "v1", rows: [{ rowId: "a", field: "phone", was: "555 0100" }], n: 1 } };
  s = run(s, { type: "erase", what: [{ row: "a", field: "phone" }], ...ON });
  assert.doesNotMatch(everything(s), /555 010/);
  assert.equal(s.departed, null);
  const id = s.tables["x/t"]!.erased![0]!.id;
  s = run(s, { type: "updateRow", rowId: "a", field: "phone", value: "555 0300" }, { type: "updateRow", rowId: "a", field: "phone", value: "555 0301" });
  assert.deepEqual(rows(s)[0], { id: "a", name: "Mari", phone: "555 0301", [AFTER_ERASING]: [id] });
  assert.deepEqual(s.editLog.pending["x/t"]!.at(-1), { op: "set", row: "a", field: "phone", from: "555 0300", to: "555 0301", [AFTER_ERASING]: [id] });
  s = run(s, { type: "undo" });
  assert.equal(rows(s)[0]!["phone"], "555 0300");
  s = run(s, { type: "undo" }, { type: "undo" }, { type: "undo" });
  assert.equal(rows(s)[0]!["phone"], undefined);
  assert.equal(rows(s)[0]!["name"], "Marigold");
});

test("a formula or a note written after an erasure names it, and one from before is gone", () => {
  const t = table({ cells: [{ id: "a", field: "phone", note: "Marigold's" }] });
  const erased = eraseRows(t, [{ row: "a", field: "phone" }], { ...ON, id: () => "e1" });
  assert.equal(erased.cells, undefined);
  assert.deepEqual(withCellNote(erased, "a", "phone", "new").cells, [{ id: "a", field: "phone", note: "new", [AFTER_ERASING]: ["e1"] }]);
  assert.deepEqual(withCellFormula(erased, "a", "phone", "(+ 1 1)").cells, [{ id: "a", field: "phone", expr: "(+ 1 1)", [AFTER_ERASING]: ["e1"] }]);
});

test("a table put back whole by another table's undo is without what was erased from it", () => {
  // Deleting a table keeps it in the next one's undo.
  let s = run(start(), { type: "deleteTable" });
  s = run(s, { type: "answer", response: s.asking!.kind === "confirm" ? s.asking!.confirm.responses.find((r) => r.id !== "cancel")!.id : "" });
  assert.equal(s.tables["x/t"], undefined);
  const undone = run(s, { type: "undo" });
  assert.ok(undone.tables["x/t"]);
  // Back, erased, and deleted again: what redo and undo put back hasn't it.
  let after = run(undone, { type: "erase", key: "x/t", what: [{ row: "a" }], ...ON }, { type: "redo" }, { type: "undo" });
  assert.deepEqual(rows(after).map((r) => r.id), ["b"]);
  assert.doesNotMatch(everything(after), /Marigold/);
  after = run(after, { type: "undo" });
  assert.doesNotMatch(everything(after), /Marigold/);
});

test("erased on another device: gone from the table on screen, its undo, and another table's step that holds it", () => {
  const s = run(start(), { type: "updateRow", rowId: "a", field: "name", value: "Marigold two" });
  const held: AppState = { ...s, undo: { ...s.undo, "x/u": { past: [{ name: "Rename Field", table: s.tables["x/u"]!, others: { "x/t": table() } }], future: [] } } };
  const before = { path: "", meta: {}, tables: { t: s.tables["x/t"]! } };
  const changes = JSON.parse(JSON.stringify(diffBundle(before, { ...before, tables: { t: eraseRows(before.tables.t, [{ row: "a" }], ON) } }))) as BundleChange[];
  const after = run(held, { type: "changesApplied", bundle: "x", changes });
  assert.deepEqual(rows(after).map((r) => r.id), ["b"]);
  assert.doesNotMatch(everything(after), /Marigold/);
  // A large table, whose rows are in its index: the index is told, its rows are written again, and nothing here can put it back.
  const large: AppState = { ...held, tables: { ...held.tables, "x/t": { ...held.tables["x/t"]!, rows: [], indexed: { count: 2, version: 1 } } }, undo: { "x/t": { past: [{ name: "Delete Row", rows: { n: 1, forth: { kind: "remove", rowId: "a" }, back: { kind: "restore", rowId: "a", row: { id: "a", name: "Marigold" }, at: 1 } } }], future: [] } } };
  const told = run(large, { type: "changesApplied", bundle: "x", changes });
  assert.equal(told.undo["x/t"], undefined);
  assert.deepEqual([told.indexNews.map((n) => n.changes.map((c) => c.op)), told.dirty], [[["erase"]], ["x"]]);
  assert.doesNotMatch(JSON.stringify([told.undo, told.indexWork]), /Marigold/);
});

/** What a sync tells an open table: how its files changed, worked out from the files alone. */
const told = (before: ParsedTable, after: ParsedTable): AppAction => ({ type: "changesApplied", bundle: "x", changes: JSON.parse(JSON.stringify(diffBundle({ path: "", meta: {}, tables: { t: before } }, { path: "", meta: {}, tables: { t: after } }))) as BundleChange[] });

test("a table on screen follows what a sync writes, one change after another: a row edited, deleted, put back, edited and deleted again", () => {
  const [a, b] = table().rows as [Row, Row];
  let disk = table();
  let s = start();
  for (const rowsNow of [[{ ...a, name: "Mari" }, b], [b], [{ ...a, name: "Mari" }, b], [{ ...a, name: "Marigold" }, b], [b]]) {
    const next = table({ rows: rowsNow });
    s = run(s, told(disk, next));
    assert.deepEqual([...rows(s)].sort((x, y) => (x.id < y.id ? -1 : 1)), rowsNow);
    disk = next;
  }
  assert.deepEqual(s.dirty, []);
});

test("a row deleted elsewhere while it's being edited here stays on screen, to be written; one only edited before the last write goes", () => {
  const gone = table({ rows: [table().rows[1]!] });
  const edited = run(start(), { type: "updateRow", rowId: "a", field: "name", value: "Mari" });
  assert.deepEqual(rows(run(edited, told(table(), gone))).map((r) => r.id), ["a", "b"]);
  const written = run(edited, { type: "written", bundles: ["x"], tables: edited.tables });
  assert.deepEqual(rows(run(written, told(written.tables["x/t"]!, gone))).map((r) => r.id), ["b"]);
  // In a large table too, while the edit waits for its index.
  const large = start();
  const typed = run({ ...large, tables: { "x/t": { ...large.tables["x/t"]!, rows: [], indexed: { count: 2, version: 1 } } } }, { type: "updateRow", rowId: "a", field: "name", value: "Mari" });
  assert.deepEqual(run(typed, told(table(), gone)).indexNews, []);
  // Erased, it goes whatever was being typed.
  const erased = eraseRows(table(), [{ row: "a" }], ON);
  assert.deepEqual(rows(run(edited, told(table(), erased))).map((r) => r.id), ["b"]);
});

/** Every byte under a folder. */
const bytesUnder = (dir: string): string => readdirSync(dir).map((n) => `${n}\n${statSync(join(dir, n)).isDirectory() ? bytesUnder(join(dir, n)) : readFileSync(join(dir, n), "latin1")}`).join("\n");

async function onDisk(more = 400): Promise<{ dir: string; bundle: string; tasks: string }> {
  const dir = mkdtempSync(join(tmpdir(), "table-erasing-"));
  const bundle = join(dir, "x.table");
  const many = Array.from({ length: more }, (_, i): Row => ({ id: `r${i}`, name: `Row ${i}`, phone: `555 1${i}` }));
  await writeBundleTo(nodeFs, bundle, { tables: { t: table({ rows: [...table().rows, ...many], bodies: { a: "Marigold came by\n" } }) } });
  return { dir, bundle, tasks: join(bundle, "tables", "t") };
}

test("an index beside the table forgets an erased row when the table is next made ready: no byte of it is left, and edits not in the files yet are kept", async () => {
  const { dir, bundle, tasks } = await onDisk();
  try {
    let host = openIndexHost(bundle);
    await host.ensure("t", tasks);
    await host.search("t");
    await host.close();
    assert.match(bytesUnder(bundle), /Marigold[\s\S]*/);
    assert.match(readFileSync(join(bundle, "index.sqlite"), "latin1"), /Marigold/);
    host = openIndexHost(bundle);
    await host.ensure("t", tasks);
    // An edit the files haven't: the app ended before it saved.
    await makeIndexEdits(host, "t", table(), [{ kind: "cell", rowId: "r7", field: "name", value: "Edited" }]);
    await host.close();
    // Erased by whoever saves the table, its index not told.
    writeFileSync(join(tasks, "erased.ndjson"), `${JSON.stringify(newErasures(schema, [{ row: "a" }], ON)[0])}\n`);
    assert.deepEqual((await firstRows(tasks, 1)).map((r) => r.id), ["b"], "not even while it's read");
    host = openIndexHost(bundle);
    assert.equal(await host.ensure("t", tasks), 401);
    await host.search("t");
    await host.close();
    assert.doesNotMatch(bytesUnder(bundle), /Marigold/i);
    assert.match(readFileSync(join(tasks, "rows", "0001.ndjson"), "utf8"), /"Edited"/);
    // Heard: the index is taken as it is from now on.
    host = openIndexHost(bundle);
    let built = false;
    await host.ensure("t", tasks, () => (built = true));
    assert.equal(built, false);
    await host.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an index kept in the app's cache forgets it too, though a waiting edit was to that row; one with other edits waits until they're saved", async () => {
  const { dir, bundle, tasks } = await onDisk();
  try {
    const cache = join(dir, "cache");
    const platform = platformIn(dir);
    const open = () => {
      const host = createIndexHost(platform);
      assert.equal(host.inPlace("x", bundle), true);
      return host.openIndexDatabase("x");
    };
    let db = open();
    assert.equal(await db.ensure("t", schema), 402);
    await db.search("t");
    // A piece of the name, as the search's own index holds it, which nothing else here has.
    assert.match(bytesUnder(cache), /igo/);
    await db.rows({ ask: "edits", name: "t", table: { schema }, edits: [{ kind: "cell", rowId: "a", field: "phone", value: "Marigold's new phone" }, { kind: "cell", rowId: "r7", field: "name", value: "Edited" }] });
    await eraseInFolder(nodeFs, tasks, newErasures(schema, [{ row: "a" }], ON));
    // Made ready with an edit still to save: the row is gone from it, the edit isn't.
    assert.equal(await db.ensure("t", schema), 401);
    assert.equal(await db.save("t", schema, true), true);
    assert.doesNotMatch(bytesUnder(bundle), /Marigold/i);
    assert.equal(await db.ensure("t", schema), 401);
    await db.close();
    assert.doesNotMatch(bytesUnder(cache), /Marigold/i);
    assert.doesNotMatch(bytesUnder(cache), /igo/, "a row taken out of the search leaves its pieces there: the index is made again");
    assert.match(readFileSync(join(tasks, "rows", "0001.ndjson"), "utf8"), /"Edited"/);
    db = open();
    assert.equal(await db.ensure("t", schema), 401);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a value typed into an indexed table's erased field names the erasure, and an erasure is queued for the index with nothing to undo it", async () => {
  const { dir, bundle, tasks } = await onDisk(3);
  try {
    let s = start({ rows: [], indexed: { count: 5, version: 1 } });
    s = run(s, { type: "updateRow", rowId: "a", field: "phone", value: "555 0101" }, { type: "erase", what: [{ row: "a", field: "phone" }, { row: "b" }], ...ON });
    assert.deepEqual(s.undo["x/t"], { past: [], future: [] });
    assert.deepEqual(s.indexWork.map((w) => [w.kind, w.rowId]), [["formula", "a"], ["note", "a"], ["cell", "a"], ["remove", "b"]]);
    const erased = s.tables["x/t"]!;
    const host = openIndexHost(bundle);
    await host.ensure("t", tasks);
    await makeIndexEdits(host, "t", erased, s.indexWork.map(({ n: _, key: __, ...e }) => e));
    await makeIndexEdits(host, "t", erased, [{ kind: "cell", rowId: "a", field: "phone", value: "555 0300" }]);
    assert.equal(await host.save("t", tasks, true), true);
    await host.close();
    const read = await readBundle(nodeFs, bundle);
    const id = erased.erased!.find((e) => e.row === "a")!.id;
    assert.deepEqual(read.tables.t!.rows[0], { id: "a", name: "Marigold", phone: "555 0300", [AFTER_ERASING]: [id] });
    assert.equal(read.tables.t!.rows.some((r) => r.id === "b"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the app's own folder of a large table is let go of only once its last edits are written, and saved where they belong", async () => {
  const { dir, bundle } = await onDisk();
  try {
    const many = Array.from({ length: 3000 }, (_, i): Row => ({ id: `x${i}`, name: `Row ${i} ${"x".repeat(400)}` }));
    const archive = await bundleToArchive("x", { ...(await readBundle(nodeFs, bundle)), tables: { t: table({ rows: many }) } });
    const home = join(dir, "home");
    const first = createIndexHost(platformIn(dir));
    await first.openZip(archive, [], 1000);
    const name = readdirSync(home)[0]!.replace(/\.table$/, "");
    const db = first.openIndexDatabase(name);
    await db.ensure("t", schema);
    // In the index, and the app ended before it was in any file.
    await db.rows({ ask: "edits", name: "t", table: { schema }, edits: [{ kind: "cell", rowId: "x0", field: "name", value: "Typed last" }] });
    await db.close();
    const host = createIndexHost(platformIn(dir));
    const known = (...rows: string[]) => new Map([["t", rows.map((row) => ({ id: row, row, on: "", reason: "chosen" as const }))]]);
    await host.letGo(known("y1", "y2"), async () => assert.fail("another table's"));
    await assert.rejects(host.letGo(known("x1", "x2"), async () => { throw new Error("no room"); }), /no room/);
    assert.equal(readdirSync(home).length, 1, "not saved, it stays");
    let saved = "";
    await host.letGo(known("x1", "x2"), async (folder) => { saved = bytesUnder(join(folder, "tables")); });
    assert.match(saved, /Typed last/);
    assert.deepEqual(readdirSync(home), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the app's own folders of large tables forget it: one that is closed goes, one that is open is written and indexed again, and another table's stays", async () => {
  const { dir, bundle } = await onDisk();
  try {
    const of = async (name: string, first: Row[]) => {
      const many = Array.from({ length: 3000 }, (_, i): Row => ({ id: `${name}${i}`, name: `Row ${i} ${"x".repeat(400)}` }));
      return bundleToArchive(name, { ...(await readBundle(nodeFs, bundle)), tables: { t: table({ rows: [...first, ...many] }) } });
    };
    const [archive, other] = [await of("x", table().rows), await of("y", [])];
    const home = join(dir, "home");
    const host = createIndexHost(platformIn(dir));
    const erased = new Map([["t", newErasures(schema, [{ row: "a" }], ON)]]);
    await host.openZip(archive, [], 1000);
    const [name] = readdirSync(home).map((n) => n.replace(/\.table$/, ""));
    const db = host.openIndexDatabase(name!);
    assert.equal(await db.ensure("t", schema), 3002);
    assert.match(bytesUnder(home), /Marigold/);
    await host.forgetErased(erased);
    assert.doesNotMatch(bytesUnder(join(home, `${name}.table`, "tables")), /Marigold/i);
    assert.equal(await db.ensure("t", schema), 3001, "still open, and without it");
    await db.close();
    assert.doesNotMatch(bytesUnder(home), /Marigold/i);

    // Kept from before, with nothing open.
    const before = createIndexHost(platformIn(dir));
    await before.removeAllFolders();
    await before.openZip(archive, [], 1000);
    await before.openIndexDatabase(readdirSync(home)[0]!.replace(/\.table$/, "")).ensure("t", schema);
    await before.openIndexDatabase(readdirSync(home)[0]!.replace(/\.table$/, "")).close();
    const had = readdirSync(home);
    await before.openZip(other, had.map((n) => n.replace(/\.table$/, "")), 1000);
    const second = readdirSync(home).find((n) => !had.includes(n))!;
    await before.openIndexDatabase(second.replace(/\.table$/, "")).ensure("t", schema);
    await before.openIndexDatabase(second.replace(/\.table$/, "")).close();
    const after = createIndexHost(platformIn(dir));
    await after.forgetErased(erased);
    assert.deepEqual(readdirSync(home), [second]);
    await after.forgetErased(erased);
    // Erased whole: a copy that has most of the rows it's known by goes, open or not; one of another table stays.
    const open = after.openIndexDatabase(second.replace(/\.table$/, ""));
    await open.ensure("t", schema);
    const known = (rows: string[]) => new Map([["t", rows.map((row) => ({ id: row, row, on: "", reason: "chosen" as const }))]]);
    await after.forgetErased(known(["y1", "not-here", "nor-this"]), true);
    assert.deepEqual(readdirSync(home), [second]);
    await after.forgetErased(known(["y1", "y2", "deleted-since"]), true);
    assert.deepEqual(readdirSync(home), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an index beside a table's files is removed when nothing has it open, and left when something does", async () => {
  const { dir, bundle, tasks } = await onDisk();
  try {
    const host = openIndexHost(bundle);
    await host.ensure("t", tasks);
    const indexes = () => readdirSync(bundle).filter((n) => n.startsWith("index.sqlite"));
    assert.equal(await removeIndexBeside(bundle), false);
    await assert.rejects(removeIndexesOf(bundle), /index is open/);
    assert.equal(await host.ensure("t", tasks), 402, "still as it was");
    await host.close();
    await removeIndexesOf(bundle);
    assert.deepEqual(indexes(), []);
    await removeIndexesOf(bundle);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
