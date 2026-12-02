// A folder .table indexed where it is (a workspace's, not the app's own): its
// index in the host's cache, kept while its files are as they were, made again
// when one changes, and its rows saved where they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, closeSync, cpSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRowsText } from "@workspace.sh/table-core";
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
