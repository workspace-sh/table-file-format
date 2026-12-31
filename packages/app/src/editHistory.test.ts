import { test } from "node:test";
import assert from "node:assert/strict";

import { eraseInFolder, eraseRows, newErasures, parseEditLog, readHistory, readTableArchive, serializeEditEvents, stampEdits, type EditEvent, type ParsedTable, type TableSchema } from "@workspace.sh/table-core";
import { memoryFs } from "@workspace.sh/table-core/io";
import { appendFolderHistory, appendStoredHistory, clearStoredHistory, eraseStoredHistory, forgetStoredHistories, HISTORY_KEY, keepArrivedHistories, storedHistory, withHistories } from "./editHistory.ts";
import type { KeyValueStore } from "./savedTables.ts";

const memory = (): KeyValueStore & { items: Map<string, string> } => {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
};

const event = (id: string, row: string, value: string): EditEvent =>
  stampEdits([{ op: "set", row, field: "title", to: value }], { id: () => id, at: new Date("2026-10-13T10:00:00Z") })[0]!;

test("a stored table's history is added to, and read back as the events written", () => {
  const store = memory();
  appendStoredHistory(store, "projects/projects", [event("e1", "r1", "a")]);
  appendStoredHistory(store, "projects/projects", [event("e2", "r2", "b"), event("e3", "r1", "c")]);
  appendStoredHistory(store, "shop/orders", [event("e4", "o1", "d")]);
  const text = storedHistory(store, "projects/projects");
  assert.ok(text.endsWith("\n"));
  assert.equal(text.trim().split("\n").length, 3);
  assert.deepEqual(
    parseEditLog(text).events.map((e) => e.id),
    ["e1", "e2", "e3"],
  );
  assert.equal(storedHistory(store, "shop/orders").trim().split("\n").length, 1);
  assert.equal(storedHistory(store, "crm/deals"), "");
});

test("nothing to append writes nothing", () => {
  const store = memory();
  appendStoredHistory(store, "projects/projects", []);
  assert.equal(store.items.has(HISTORY_KEY), false);
});

test("Reset Demo Data forgets every stored history", () => {
  const store = memory();
  appendStoredHistory(store, "projects/projects", [event("e1", "r1", "a")]);
  clearStoredHistory(store);
  assert.equal(storedHistory(store, "projects/projects"), "");
  clearStoredHistory(null);
});

test("something unreadable in the store starts a new history", () => {
  const store = memory();
  store.setItem(HISTORY_KEY, "not json");
  appendStoredHistory(store, "projects/projects", [event("e1", "r1", "a")]);
  assert.equal(parseEditLog(storedHistory(store, "projects/projects")).events.length, 1);
});

test("a folder's history is added to, and given a line end first when it has none", async () => {
  const fs = memoryFs();
  await fs.mkdir("b.table/tables/t/history");
  await fs.writeText("b.table/tables/t/history/0001.ndjson", '{"v":1}');
  await appendFolderHistory(fs, "b.table/tables/t", [event("e1", "r1", "a")]);
  assert.ok((await fs.readText("b.table/tables/t/history/0001.ndjson"))!.startsWith('{"v":1}\n{'));
  await appendFolderHistory(fs, "b.table/tables/new", [event("e2", "r2", "b")]);
  assert.equal((await fs.readText("b.table/tables/new/history/0001.ndjson"))!.trim().split("\n").length, 1);
});

/** What's erased between a try that failed and the next: a row, and a field of another, both in what is tried. */
const TRIED: EditEvent[] = [
  { id: "h1", at: "2027-01-01T10:00:00Z", op: "insert", row: "r1", values: { id: "r1", title: "Marigold" } },
  { id: "h2", at: "2027-01-01T10:00:01Z", op: "insert", row: "r2", values: { id: "r2", title: "secret", other: "kept" } },
  { id: "h3", at: "2027-01-01T10:00:02Z", op: "set", row: "r3", field: "title", to: "Otto" },
];
const TWO: TableSchema = { fields: [{ id: "f1", name: "title", type: "string" }, { id: "f2", name: "other", type: "string" }] };
const GONE = newErasures(TWO, [{ row: "r1" }, { row: "r2", field: "title" }], { on: "2027-01-04", reason: "asked" });

test("an event tried once, and erased before it's tried again, doesn't come back: in a folder's history", async () => {
  // Whether the first try got as far as the file, or failed before it.
  for (const wrote of [true, false]) {
    const fs = memoryFs();
    await fs.mkdir("b.table/tables/t");
    await fs.writeText("b.table/tables/t/schema.json", JSON.stringify(TWO));
    const tried = TRIED.map((e) => ({ ...e })) as EditEvent[];
    const failing = { ...fs, writeText: async (path: string, text: string) => {
      if (wrote) await fs.writeText(path, text);
      throw new Error("not now");
    } };
    await assert.rejects(appendFolderHistory(failing, "b.table/tables/t", tried));
    await eraseInFolder(fs, "b.table/tables/t", GONE);
    for (const _ of [1, 2]) await appendFolderHistory(fs, "b.table/tables/t", tried);
    const text = (await readHistory(fs, "b.table/tables/t"))!;
    assert.deepEqual(parseEditLog(text).events.map((e) => e.id), ["h2", "h3"], `wrote: ${wrote}`);
    assert.doesNotMatch(text, /Marigold|secret/);
  }
});

test("nor in a stored one", () => {
  for (const wrote of [true, false]) {
    const store = memory();
    if (wrote) appendStoredHistory(store, "b/t", TRIED);
    eraseStoredHistory(store, "b/t", { schema: TWO, erased: GONE });
    for (const _ of [1, 2]) appendStoredHistory(store, "b/t", TRIED);
    assert.deepEqual(parseEditLog(storedHistory(store, "b/t")).events.map((e) => e.id), ["h2", "h3"]);
    assert.doesNotMatch(storedHistory(store, "b/t"), /Marigold|secret/);
    forgetStoredHistories(store, "b");
    appendStoredHistory(store, "b/t", TRIED);
    assert.equal(parseEditLog(storedHistory(store, "b/t")).events.length, 3, "another table by that name isn't that one");
  }
});

test("a stored history forgets what its table erased", () => {
  const store = memory();
  appendStoredHistory(store, "b/t", [event("e1", "r1", "a"), event("e2", "r2", "b")]);
  const table = eraseRows(held(), [{ row: "r1" }], { on: "2027-01-04", reason: "asked" });
  eraseStoredHistory(store, "b/t", table);
  assert.deepEqual(parseEditLog(storedHistory(store, "b/t")).events.map((e) => e.id), ["e2"]);
});

// A history and an archive

const held = (history?: string): ParsedTable => ({ path: "", schema: { fields: [{ name: "title", type: "string" }] }, rows: [{ id: "r1", title: "A" }], views: [], meta: {}, ...(history !== undefined ? { history } : {}) });

test("for an archive, each table goes out with the history the app keeps for it, and none goes out without", async () => {
  const store = memory();
  appendStoredHistory(store, "x/tasks", [event("e1", "r1", "a")]);
  const stale = serializeEditEvents([event("old", "r1", "z")]);
  const out = await withHistories({ "x/tasks": held(stale), "x/people": held(), "x/files": held(stale) }, (key) => storedHistory(store, key));
  // The app's own copy, not what the table arrived with.
  assert.equal(out["x/tasks"]!.history, storedHistory(store, "x/tasks"));
  assert.equal("history" in out["x/people"]!, false);
  // Arrived with one, and the app keeps none for it now (it was reset): none goes out.
  assert.equal("history" in out["x/files"]!, false);
  // Rows and the rest are as they were.
  assert.deepEqual(out["x/tasks"]!.rows, [{ id: "r1", title: "A" }]);
  // A history read from a file comes later than asked: it is waited for.
  const late = await withHistories({ "x/tasks": held() }, async () => "late\n");
  assert.equal(late["x/tasks"]!.history, "late\n");
});

test("an archive made that way reads back with the history, byte for byte", async () => {
  const { bundleToArchive } = await import("./tableFiles.ts");
  const { toBundle } = await import("./bundles.ts");
  const store = memory();
  appendStoredHistory(store, "x/tasks", [event("e1", "r1", "a"), event("e2", "r1", "b")]);
  const tables = await withHistories({ "x/tasks": held(), "x/people": held() }, (key) => storedHistory(store, key));
  const back = await readTableArchive(await bundleToArchive("x", toBundle(tables, { x: { title: "X" } }, "x")));
  assert.equal(back.tables.tasks!.history, storedHistory(store, "x/tasks"));
  assert.equal("history" in back.tables.people!, false);
});

test("opened from an archive into an app that keeps histories in its store: they are kept there, and the tables held without them", () => {
  const store = memory();
  const arrived = serializeEditEvents([event("e1", "r1", "a")]);
  const tables = keepArrivedHistories(store, { "y/tasks": held(arrived), "y/people": held() });
  assert.equal(storedHistory(store, "y/tasks"), arrived);
  assert.equal(storedHistory(store, "y/people"), "");
  assert.equal("history" in tables["y/tasks"]!, false);
  assert.deepEqual(tables["y/tasks"]!.rows, [{ id: "r1", title: "A" }]);
  // Edits made after are added to what arrived.
  appendStoredHistory(store, "y/tasks", [event("e2", "r1", "b")]);
  assert.deepEqual(
    parseEditLog(storedHistory(store, "y/tasks")).events.map((e) => e.id),
    ["e1", "e2"],
  );
});

test("a history the store already has is the app's own: an archive opened under the same key doesn't replace it", () => {
  const store = memory();
  appendStoredHistory(store, "y/tasks", [event("mine", "r1", "a")]);
  const before = storedHistory(store, "y/tasks");
  const tables = keepArrivedHistories(store, { "y/tasks": held(serializeEditEvents([event("theirs", "r1", "z")])) });
  assert.equal(storedHistory(store, "y/tasks"), before);
  assert.equal("history" in tables["y/tasks"]!, false);
});

test("with nothing arrived the tables are handed back as they are, and the store isn't written; with no store the histories are let go", () => {
  const store = memory();
  const tables = { "y/people": held() };
  assert.equal(keepArrivedHistories(store, tables), tables);
  assert.equal(store.items.has(HISTORY_KEY), false);
  const dropped = keepArrivedHistories(null, { "y/tasks": held("x\n") });
  assert.equal("history" in dropped["y/tasks"]!, false);
});

