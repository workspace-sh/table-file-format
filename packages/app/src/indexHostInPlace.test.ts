// A folder .table indexed where it is (a workspace's, not the app's own): its
// index in the host's cache, kept while its files are as they were, made again
// when one changes, and its rows saved where they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRowsText, queryIndex, rowPlaces, type Row, type TableSchema } from "@workspace.sh/table-core";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
import { openNodeDatabase } from "@workspace.sh/table-core/sqlite-node";
import { createIndexHost, placeName, type IndexHostPlatform } from "./indexHost.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

/** Node's files and SQLite, counting each rows file read whole: a build reads every one. */
function nodePlatform(home: string, cache: string, reads: { n: number }): IndexHostPlatform {
  return {
    fs: nodeFs,
    home: () => home,
    cacheHome: () => cache,
    size: async (path) => (existsSync(path) ? statSync(path).size : null),
    writer: async (path) => {
      const fd = openSync(path, "w");
      return { write: (bytes: Uint8Array) => writeSync(fd, bytes), close: () => closeSync(fd) };
    },
    *pieces(path, size, step) {
      reads.n++;
      const all = readFileSync(path).subarray(0, size);
      for (let at = 0; at < all.length; at += step) yield all.subarray(at, at + step);
    },
    openDatabase: async (dir) => {
      const db = openNodeDatabase(join(dir, "index.sqlite"));
      return { exec: db.exec, run: db.run, all: db.all, ...(db.batch ? { batch: db.batch } : {}), close: async () => db.close() };
    },
  };
}

async function workspaceTable(dir: string, rows: number) {
  const folder = join(dir, "workspace", "projects.table");
  cpSync(join(fixtures, "projects.table"), folder, { recursive: true });
  const bundle = await readBundle(nodeFs, folder);
  bundle.tables.tasks!.rows = Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: `Row ${i}`, priority: i % 7 }));
  await writeBundleTo(nodeFs, folder, bundle);
  return { folder, schema: bundle.tables.tasks!.schema, rowsFile: join(folder, "tables", "tasks", "rows", "0001.ndjson") };
}

test("indexed where it is: the index is in the cache, never in the folder, and kept while nothing changed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 500);
    const cache = join(dir, "cache");
    const reads = { n: 0 };
    let host = createIndexHost(nodePlatform(join(dir, "home"), cache, reads));
    assert.equal(host.inPlace("projects", folder), true);
    assert.equal(host.bundleDir("projects"), folder);
    let db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 500);
    assert.equal(reads.n, 1);
    assert.equal(existsSync(join(folder, "index.sqlite")), false);
    assert.ok(existsSync(join(cache, placeName(folder), "index.sqlite")));
    await db.close();

    // Opened again, its files as they were: the index as it is, nothing read.
    host = createIndexHost(nodePlatform(join(dir, "home"), cache, reads));
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 500);
    assert.equal(reads.n, 1);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a rows file changed elsewhere (a sync) is found, and the index made again with it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 300);
    const reads = { n: 0 };
    const platform = nodePlatform(join(dir, "home"), join(dir, "cache"), reads);
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 300);
    await db.close();

    appendFileSync(rowsFile, `${JSON.stringify({ id: "synced", title: "From another device", priority: 1 })}\n`);
    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 301);
    assert.equal(reads.n, 2);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an edit is saved to the rows file where it is, and the index made from it isn't taken for stale", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 200);
    const reads = { n: 0 };
    const platform = nodePlatform(join(dir, "home"), join(dir, "cache"), reads);
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r3", field: "title", value: "Edited here" }] });
    assert.equal(await db.save("tasks", schema, true), true);
    assert.equal(parseRowsText(readFileSync(rowsFile, "utf8"), [])[3]!.title, "Edited here");
    await db.close();

    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 200);
    assert.equal(reads.n, 1, "its own save isn't a change to take in");
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a schema changed elsewhere makes the index again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 100);
    const reads = { n: 0 };
    const platform = nodePlatform(join(dir, "home"), join(dir, "cache"), reads);
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.close();
    const schemaFile = join(folder, "tables", "tasks", "schema.json");
    writeFileSync(schemaFile, `${readFileSync(schemaFile, "utf8").trimEnd()}\n\n`);
    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    assert.equal(reads.n, 2);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("forgetting a bundle indexed where it is removes its index, never its folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 50);
    const cache = join(dir, "cache");
    const host = createIndexHost(nodePlatform(join(dir, "home"), cache, { n: 0 }));
    host.inPlace("projects", folder);
    const db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await host.removeFolder("projects");
    assert.ok(existsSync(join(folder, "tables", "tasks", "rows", "0001.ndjson")));
    assert.deepEqual(readdirSync(cache), []);
    await host.removeAllFolders();
    assert.ok(existsSync(folder));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("without a cache or stamps, nothing is indexed where it is", () => {
  const { cacheHome: _, ...noCache } = nodePlatform("/nowhere", "/nowhere", { n: 0 });
  assert.equal(createIndexHost(noCache).inPlace("projects", "/somewhere.table"), false);
});

const rowOf = (id: string, title: string, priority: number): Row => ({ id, title, priority }) as Row;
const linesOf = (rows: Row[]) => rows.map((r) => `${JSON.stringify(r)}\n`).join("");

/** A table's rows files as another device leaves them after a sync: each its rows' lines, only those that differ written, those not named gone. */
function writeRowsFiles(folder: string, files: Record<string, Row[]>) {
  const dir = join(folder, "tables", "tasks", "rows");
  for (const name of readdirSync(dir)) if (!(name in files)) rmSync(join(dir, name));
  for (const [name, rows] of Object.entries(files)) {
    const path = join(dir, name);
    if (!existsSync(path) || readFileSync(path, "utf8") !== linesOf(rows)) writeFileSync(path, linesOf(rows));
  }
}

/** Every row of the index the host keeps for `folder` in `cache`, in file order. */
async function indexedRows(cache: string, folder: string, schema: TableSchema): Promise<Row[]> {
  const db = openNodeDatabase(join(cache, placeName(folder), "index.sqlite"));
  try {
    const rows = (await queryIndex(db, { name: "tasks", schema }))!;
    return await rows.rows(0, rows.count);
  } finally {
    db.close();
  }
}

/** The index made afresh from the files as they are, in a cache of its own. */
async function builtAfresh(dir: string, folder: string, schema: TableSchema): Promise<Row[]> {
  const cache = mkdtempSync(join(dir, "afresh-"));
  const host = createIndexHost(nodePlatform(join(dir, "home"), cache, { n: 0 }));
  host.inPlace("projects", folder);
  const db = host.openIndexDatabase("projects");
  await db.ensure("tasks", schema);
  await db.close();
  return indexedRows(cache, folder, schema);
}

test("rows files changed, made and removed elsewhere are taken in where they changed, and the index is as one made afresh", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 1);
    const block = (k: number) => Array.from({ length: 100 }, (_, i) => rowOf(`r${k * 100 + i}`, `Row ${k * 100 + i}`, i % 7));
    const six = Object.fromEntries(Array.from({ length: 6 }, (_, k) => [`000${k + 1}.ndjson`, block(k)]));
    writeRowsFiles(folder, six);
    const cache = join(dir, "cache");
    const reads = { n: 0 };
    const platform = nodePlatform(join(dir, "home"), cache, reads);
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 600);
    await db.close();
    assert.equal(reads.n, 6);

    // Elsewhere: 0002 with rows put in at its start, one changed and its last taken out; a file
    // made between 0002 and 0003; 0005 gone; and a file made after the last.
    const second = block(1);
    second[50] = rowOf("r150", "Changed elsewhere", 3);
    writeRowsFiles(folder, {
      "0001.ndjson": block(0),
      "0002.ndjson": [rowOf("n1", "New 1", 1), rowOf("n2", "New 2", 2), ...second.slice(0, 99)],
      "0002m.ndjson": [rowOf("m1", "Between", 4)],
      "0003.ndjson": block(2),
      "0004.ndjson": block(3),
      "0006.ndjson": block(5),
      "0007.ndjson": [rowOf("n3", "New 3", 5), rowOf("n4", "New 4", 6)],
    });
    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 504);
    await db.close();
    // Only the files not as they were are read: 0002, 0002m and 0007.
    assert.equal(reads.n, 6 + 3);
    assert.deepEqual(await indexedRows(cache, folder, schema), await builtAfresh(dir, folder, schema));

    // Each file starts where its rows are: an edit is saved to its own file, and the others are left as they are.
    const untouched = readFileSync(join(folder, "tables", "tasks", "rows", "0002.ndjson"), "utf8");
    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 504);
    assert.equal(reads.n, 9, "taken in, the stamps are kept: nothing is read again");
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [
      { kind: "cell", rowId: "m1", field: "title", value: "Between, edited" },
      { kind: "cell", rowId: "n4", field: "title", value: "New 4, edited" },
    ] });
    assert.equal(await db.save("tasks", schema, true), true);
    await db.close();
    const rowsDir = join(folder, "tables", "tasks", "rows");
    assert.equal(readFileSync(join(rowsDir, "0002.ndjson"), "utf8"), untouched);
    assert.deepEqual(parseRowsText(readFileSync(join(rowsDir, "0002m.ndjson"), "utf8"), []).map((r) => r.title), ["Between, edited"]);
    assert.deepEqual(parseRowsText(readFileSync(join(rowsDir, "0007.ndjson"), "utf8"), []).map((r) => r.title), ["New 3", "New 4, edited"]);
    assert.deepEqual(readdirSync(rowsDir).sort(), ["0001.ndjson", "0002.ndjson", "0002m.ndjson", "0003.ndjson", "0004.ndjson", "0006.ndjson", "0007.ndjson"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("most of a table's rows changed elsewhere makes its index again, as it would be made afresh", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 200);
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.close();
    writeFileSync(rowsFile, linesOf(Array.from({ length: 180 }, (_, i) => rowOf(`x${i}`, `Other ${i}`, i % 5))));
    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 180);
    await db.close();
    assert.deepEqual(await indexedRows(cache, folder, schema), await builtAfresh(dir, folder, schema));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a page made, changed or removed elsewhere is found, and an index made where it is has its pages", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 50);
    const pages = join(folder, "tables", "tasks", "bodies");
    mkdirSync(pages, { recursive: true });
    writeFileSync(join(pages, "Row 7--r7.md"), "A note on aardvarks.");
    const cache = join(dir, "cache");
    const reads = { n: 0 };
    const platform = nodePlatform(join(dir, "home"), cache, reads);
    const found = async (word: string): Promise<string[]> => {
      const db = openNodeDatabase(join(cache, placeName(folder), "index.sqlite"));
      try {
        const rows = (await queryIndex(db, { name: "tasks", schema, query: { search: word } }))!;
        return await rows.ids(0, rows.count);
      } finally {
        db.close();
      }
    };
    const opened = async () => {
      const host = createIndexHost(platform);
      host.inPlace("projects", folder);
      const db = host.openIndexDatabase("projects");
      await db.ensure("tasks", schema);
      await db.close();
    };
    await opened();
    assert.deepEqual(await found("aardvark"), ["r7"]);

    writeFileSync(join(pages, "Row 12--r12.md"), "Zebras, here.");
    writeFileSync(join(pages, "Row 7--r7.md"), "A note on badgers.");
    await opened();
    assert.equal(reads.n, 1, "pages are taken in without reading the rows again");
    assert.deepEqual(await found("zebra"), ["r12"]);
    assert.deepEqual(await found("aardvark"), []);
    assert.deepEqual(await found("badger"), ["r7"]);

    // Renamed with its row's title: the same row's page.
    rmSync(join(pages, "Row 7--r7.md"));
    writeFileSync(join(pages, "Retitled--r7.md"), "A note on badgers, still.");
    rmSync(join(pages, "Row 12--r12.md"));
    await opened();
    assert.deepEqual(await found("badger"), ["r7"]);
    assert.deepEqual(await found("zebra"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rows changed far apart in one file, and a file written again as it was, take in only what differs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 1);
    const all = Array.from({ length: 1000 }, (_, i) => rowOf(`r${i}`, `Row ${i}`, i % 7));
    writeRowsFiles(folder, { "0001.ndjson": all.slice(0, 500), "0002.ndjson": all.slice(500) });
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    const opened = async () => {
      const host = createIndexHost(platform);
      host.inPlace("projects", folder);
      const db = host.openIndexDatabase("projects");
      const count = await db.ensure("tasks", schema);
      await db.close();
      return count;
    };
    await opened();
    // Where rows are in the index: a row no change reached stays where it was (a build would place every row again).
    const placesOf = async (ids: string[]) => {
      const db = openNodeDatabase(join(cache, placeName(folder), "index.sqlite"));
      try {
        return await Promise.all(ids.map(async (id) => (await rowPlaces(db, "tasks", [id]))[0]));
      } finally {
        db.close();
      }
    };
    const kept = ["r0", "r100", "r400", "r700", "r999"];
    const at = await placesOf(kept);
    // A row put in at the very start, one changed near each end, one taken out, two swapped, one put in at the very end;
    // and 0002 written again as it was.
    const first = [rowOf("a0", "At the start", 1), ...all.slice(0, 500)];
    first[4] = rowOf("r3", "Changed near the start", 2);
    first.splice(250, 1);
    [first[300], first[301]] = [first[301]!, first[300]!];
    first[490] = rowOf("r490", "Changed near the end", 3);
    writeRowsFiles(folder, { "0001.ndjson": first, "0002.ndjson": [...all.slice(500), rowOf("z9", "At the end", 4)] });
    assert.equal(await opened(), 1001);
    assert.deepEqual(await indexedRows(cache, folder, schema), await builtAfresh(dir, folder, schema));
    assert.deepEqual(await placesOf(kept), at, "taken in, not made again");
    const changed = await placesOf(["a0", "r3", "r299", "r300", "r490", "z9"]);

    // Written again as it was, by a sync that rewrites what it has: nothing to take out or put in.
    writeFileSync(join(folder, "tables", "tasks", "rows", "0001.ndjson"), linesOf(first));
    assert.equal(await opened(), 1001);
    assert.deepEqual(await indexedRows(cache, folder, schema), await builtAfresh(dir, folder, schema));
    assert.deepEqual(await placesOf([...kept, "a0", "r3", "r299", "r300", "r490", "z9"]), [...at, ...changed]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** The index's rows for `folder`, by id. */
async function byId(cache: string, folder: string, schema: TableSchema): Promise<Map<string, Row>> {
  return new Map((await indexedRows(cache, folder, schema)).map((r) => [r.id, r]));
}

test("edits here not yet saved are merged with a change from elsewhere, by row and field, and neither is lost", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 1);
    const all = Array.from({ length: 300 }, (_, i) => rowOf(`r${i}`, `Row ${i}`, i % 7));
    writeRowsFiles(folder, { "0001.ndjson": all.slice(0, 150), "0002.ndjson": all.slice(150) });
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    // Here, not saved: a title, a priority, a row taken out, one added, one restored-as-added, and an edit to a row about to go elsewhere.
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [
      { kind: "cell", rowId: "r10", field: "title", value: "Title here" },
      { kind: "cell", rowId: "r20", field: "priority", value: 99 },
      { kind: "remove", rowId: "r30" },
      { kind: "add", rowId: "h1" },
      { kind: "cell", rowId: "h1", field: "title", value: "Added here" },
      { kind: "cell", rowId: "r40", field: "title", value: "Edited here, gone there" },
    ] });
    await db.close();

    // Elsewhere: r10's priority and r20's title changed (other fields than here), r30's title, r40 taken out, a row added.
    const there = all.slice(0, 150).map((r) => ({ ...r }));
    there[10]!.priority = 50;
    there[20]!.title = "Title there";
    there[30]!.title = "Changed there, gone here";
    there.splice(40, 1);
    there.splice(100, 0, rowOf("t1", "Added there", 1));
    writeRowsFiles(folder, { "0001.ndjson": there, "0002.ndjson": all.slice(150) });

    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 301);
    assert.equal(db.changedElsewhere!("tasks"), false);
    const rows = await byId(cache, folder, schema);
    assert.deepEqual([rows.get("r10")!.title, rows.get("r10")!.priority], ["Title here", 50]);
    assert.deepEqual([rows.get("r20")!.title, rows.get("r20")!.priority], ["Title there", 99]);
    assert.equal(rows.has("r30"), false);
    assert.equal(rows.get("r40")!.title, "Edited here, gone there");
    assert.equal(rows.get("t1")!.title, "Added there");
    assert.equal(rows.get("h1")!.title, "Added here");

    // Saved: the files are the merge. (A row added here goes at the table's end, in its last file.)
    const second = readFileSync(join(folder, "tables", "tasks", "rows", "0002.ndjson"), "utf8");
    assert.equal(await db.save("tasks", schema, true), true);
    await db.close();
    const first = parseRowsText(readFileSync(join(folder, "tables", "tasks", "rows", "0001.ndjson"), "utf8"), []);
    const ids = first.map((r) => r.id);
    assert.deepEqual([ids.includes("r30"), ids.includes("r40"), ids.includes("t1")], [false, true, true]);
    assert.ok(ids.indexOf("r40") === ids.indexOf("r39") + 1, "kept after the row it came after");
    assert.equal(first.find((r) => r.id === "r10")!.priority, 50);
    const last = parseRowsText(readFileSync(join(folder, "tables", "tasks", "rows", "0002.ndjson"), "utf8"), []);
    assert.equal(last.at(-1)!.title, "Added here");
    assert.equal(linesOf(last.slice(0, -1)), second);

    // Opened again: the files are what the index is.
    const reads = { n: 0 };
    host = createIndexHost(nodePlatform(join(dir, "home"), cache, reads));
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 301);
    await db.close();
    assert.equal(reads.n, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a change elsewhere that can't be merged with edits here keeps the index, edits and all, and nothing is saved over it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 100);
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    let host = createIndexHost(platform);
    host.inPlace("projects", folder);
    let db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r5", field: "title", value: "Mine" }] });
    await db.close();
    // Elsewhere: its views, which a take-in can't, and its rows.
    const views = join(folder, "tables", "tasks", "views.json");
    writeFileSync(views, `${existsSync(views) ? readFileSync(views, "utf8").trimEnd() : "[]"}\n\n`);
    appendFileSync(rowsFile, `${JSON.stringify({ id: "theirs", title: "Theirs", priority: 1 })}\n`);
    const file = readFileSync(rowsFile, "utf8");

    host = createIndexHost(platform);
    host.inPlace("projects", folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 100);
    assert.equal(db.changedElsewhere!("tasks"), true);
    assert.equal((await byId(cache, folder, schema)).get("r5")!.title, "Mine");
    assert.equal(await db.save("tasks", schema, true), false);
    await db.close();
    assert.equal(readFileSync(rowsFile, "utf8"), file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a save takes in a change made elsewhere since the index last saw its files, and writes over none made as it writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 1);
    const all = Array.from({ length: 200 }, (_, i) => rowOf(`r${i}`, `Row ${i}`, i % 7));
    writeRowsFiles(folder, { "0001.ndjson": all.slice(0, 100), "0002.ndjson": all.slice(100) });
    const rowsDir = join(folder, "tables", "tasks", "rows");
    const cache = join(dir, "cache");
    // As a save stages 0001, another writer changes it (once).
    let meddle: (() => void) | null = null;
    const base = nodePlatform(join(dir, "home"), cache, { n: 0 });
    const platform: IndexHostPlatform = {
      ...base,
      writer: async (path) => {
        if (path.endsWith("0001.ndjson.tmp") && meddle) {
          meddle();
          meddle = null;
        }
        return base.writer(path);
      },
    };
    const host = createIndexHost(platform);
    host.inPlace("projects", folder);
    const db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);

    // Changed elsewhere while open, then an edit here, and a save: the change is taken in first.
    writeRowsFiles(folder, { "0001.ndjson": all.slice(0, 100), "0002.ndjson": [...all.slice(100), rowOf("t1", "Theirs", 1)] });
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r3", field: "title", value: "Mine" }] });
    assert.equal(await db.save("tasks", schema, true), true);
    assert.deepEqual(parseRowsText(readFileSync(join(rowsDir, "0002.ndjson"), "utf8"), []).at(-1)!.id, "t1");
    assert.equal(parseRowsText(readFileSync(join(rowsDir, "0001.ndjson"), "utf8"), [])[3]!.title, "Mine");

    // Another writer changes 0001 as this save writes it: nothing is written over it, and the next save merges.
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r4", field: "title", value: "Mine too" }] });
    const theirs = parseRowsText(readFileSync(join(rowsDir, "0001.ndjson"), "utf8"), []);
    theirs[50] = { ...theirs[50]!, title: "Theirs, meanwhile" };
    meddle = () => writeFileSync(join(rowsDir, "0001.ndjson"), linesOf(theirs));
    assert.equal(await db.save("tasks", schema, true), false);
    assert.equal(parseRowsText(readFileSync(join(rowsDir, "0001.ndjson"), "utf8"), [])[50]!.title, "Theirs, meanwhile");
    assert.equal(await db.save("tasks", schema, true), true);
    const after = parseRowsText(readFileSync(join(rowsDir, "0001.ndjson"), "utf8"), []);
    assert.deepEqual([after[3]!.title, after[4]!.title, after[50]!.title], ["Mine", "Mine too", "Theirs, meanwhile"]);

    // Another writer changes 0002, which this save doesn't write, as it writes 0001: the save keeps
    // only the stamps of what it wrote, so the change is still taken in when the table is next opened.
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r6", field: "title", value: "Mine, third" }] });
    meddle = () => writeFileSync(join(rowsDir, "0002.ndjson"), linesOf([...all.slice(100), rowOf("t1", "Theirs", 1), rowOf("t2", "Theirs, as it saved", 2)]));
    assert.equal(await db.save("tasks", schema, true), true);
    await db.close();
    const again = createIndexHost(base);
    again.inPlace("projects", folder);
    const db2 = again.openIndexDatabase("projects");
    assert.equal(await db2.ensure("tasks", schema), 202);
    await db2.close();
    assert.equal((await byId(cache, folder, schema)).get("t2")!.title, "Theirs, as it saved");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a page edited here and changed elsewhere, or an edit whose changes weren't noted, keeps the index as it is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema } = await workspaceTable(dir, 100);
    const pages = join(folder, "tables", "tasks", "bodies");
    mkdirSync(pages, { recursive: true });
    writeFileSync(join(pages, "Row 7--r7.md"), "Aardvarks.");
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    const open = async () => {
      const host = createIndexHost(platform);
      host.inPlace("projects", folder);
      const db = host.openIndexDatabase("projects");
      await db.ensure("tasks", schema);
      return db;
    };
    const found = async (word: string): Promise<string[]> => {
      const db = openNodeDatabase(join(cache, placeName(folder), "index.sqlite"));
      try {
        const rows = (await queryIndex(db, { name: "tasks", schema, query: { search: word } }))!;
        return await rows.ids(0, rows.count);
      } finally {
        db.close();
      }
    };
    let db = await open();
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "body", rowId: "r7", content: "Badgers, here." }] });
    await db.close();
    writeFileSync(join(pages, "Row 7--r7.md"), "Cormorants, there.");
    db = await open();
    assert.equal(db.changedElsewhere!("tasks"), true);
    assert.deepEqual(await found("badger"), ["r7"]);
    await db.close();

    // An edit marked with nothing noted of what it changed (made before edits were noted).
    const dir2 = join(dir, "second");
    mkdirSync(dir2);
    const second = await workspaceTable(dir2, 100);
    const cache2 = join(dir2, "cache");
    const platform2 = nodePlatform(join(dir2, "home"), cache2, { n: 0 });
    let host = createIndexHost(platform2);
    host.inPlace("projects", second.folder);
    db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r1", field: "title", value: "Noted" }] });
    await db.close();
    const raw = openNodeDatabase(join(cache2, placeName(second.folder), "index.sqlite"));
    await raw.run("insert into _dirtyrows(tbl, pos) values('tasks', ?)", [(await rowPlaces(raw, "tasks", ["r2"]))[0]]);
    raw.close();
    appendFileSync(second.rowsFile, `${JSON.stringify({ id: "theirs", title: "Theirs", priority: 1 })}\n`);
    host = createIndexHost(platform2);
    host.inPlace("projects", second.folder);
    db = host.openIndexDatabase("projects");
    assert.equal(await db.ensure("tasks", schema), 100);
    assert.equal(db.changedElsewhere!("tasks"), true);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a second change from elsewhere after a merge, before a save, is merged too", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 100);
    const cache = join(dir, "cache");
    const platform = nodePlatform(join(dir, "home"), cache, { n: 0 });
    const open = async () => {
      const host = createIndexHost(platform);
      host.inPlace("projects", folder);
      const db = host.openIndexDatabase("projects");
      await db.ensure("tasks", schema);
      return db;
    };
    let db = await open();
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r5", field: "title", value: "Mine" }] });
    await db.close();
    appendFileSync(rowsFile, `${JSON.stringify({ id: "t1", title: "Theirs", priority: 1 })}\n`);
    db = await open();
    assert.equal(db.changedElsewhere!("tasks"), false);
    await db.close();
    appendFileSync(rowsFile, `${JSON.stringify({ id: "t2", title: "Theirs again", priority: 2 })}\n`);
    db = await open();
    assert.equal(db.changedElsewhere!("tasks"), false);
    assert.equal(await db.save("tasks", schema, true), true);
    await db.close();
    const saved = parseRowsText(readFileSync(rowsFile, "utf8"), []);
    assert.deepEqual([saved[5]!.title, saved.at(-2)!.id, saved.at(-1)!.id], ["Mine", "t1", "t2"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a page edited here and written to its file by the app's own saving isn't a change from elsewhere: the next save saves", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-in-place-"));
  try {
    const { folder, schema, rowsFile } = await workspaceTable(dir, 100);
    const pages = join(folder, "tables", "tasks", "bodies");
    mkdirSync(pages, { recursive: true });
    writeFileSync(join(pages, "Row 7--r7.md"), "Aardvarks.");
    const host = createIndexHost(nodePlatform(join(dir, "home"), join(dir, "cache"), { n: 0 }));
    host.inPlace("projects", folder);
    const db = host.openIndexDatabase("projects");
    await db.ensure("tasks", schema);
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "body", rowId: "r7", content: "Badgers, here." }] });
    // The app's own saving of pages: its file written, renamed with the row's title as it does.
    rmSync(join(pages, "Row 7--r7.md"));
    writeFileSync(join(pages, "Row 7, retitled--r7.md"), "Badgers, here.");
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r3", field: "title", value: "Mine" }] });
    assert.equal(await db.save("tasks", schema, true), true);
    assert.equal(db.changedElsewhere!("tasks"), false);
    assert.equal(parseRowsText(readFileSync(rowsFile, "utf8"), [])[3]!.title, "Mine");
    // And after it, a change to that page elsewhere is taken in, the edit here being in its file.
    writeFileSync(join(pages, "Row 7, retitled--r7.md"), "Cormorants, there.");
    await db.rows({ ask: "edits", name: "tasks", table: { schema }, edits: [{ kind: "cell", rowId: "r4", field: "title", value: "Mine too" }] });
    assert.equal(await db.save("tasks", schema, true), true);
    assert.equal(db.changedElsewhere!("tasks"), false);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
