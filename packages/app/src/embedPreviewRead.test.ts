// A link that says how many rows, to a single-file .table: previewed from the file where it is, never unpacked for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packTableFileFrom, type Row, type View } from "@workspace.sh/table-core";
import { nodeFs } from "@workspace.sh/table-core/node-fs";

import { makePreview, type PreviewStore } from "./embedPreview.ts";
import { readEmbedPreview } from "./embedPreviewRead.ts";
import type { Library } from "./library.ts";

const view: View = { id: "v1", name: "All", layout: "table", fields: ["title", "n"], sort: [{ field: "n", direction: "desc" }] };
const rowsOf = (title: (i: number) => string): Row[] => Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, title: title(i), n: i }));

function memoryStore(): PreviewStore & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, get: async (k) => held.get(k) ?? null, set: async (k, v) => void held.set(k, v), remove: async (k) => void held.delete(k) };
}

/** `b.table` as a folder under `root/folder`, and packed into the single file `root/b.table`. */
async function written(root: string, rows: Row[]): Promise<{ folder: string; file: string }> {
  const folder = join(root, "folder", "b.table");
  const dir = join(folder, "tables", "t");
  mkdirSync(join(dir, "rows"), { recursive: true });
  writeFileSync(join(folder, "meta.json"), JSON.stringify({ formatVersion: 1, tables: ["t"] }));
  writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: [{ id: "f_t", name: "title", type: "string" }, { id: "f_n", name: "n", type: "number" }] }));
  writeFileSync(join(dir, "views.json"), JSON.stringify([view]));
  writeFileSync(join(dir, "rows", "0001.ndjson"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const file = join(root, "b.table");
  await packTableFileFrom(nodeFs, folder, file);
  return { folder, file };
}

async function inRoot(run: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "embed-preview-file-"));
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const neverOpened = (): Promise<Library> => Promise.reject(new Error("a preview never opens the file"));
const target = (root: string) => ({ address: "b.table#table=t&view=v1&rows=5&embed=1", baseDir: root });

test("a single file's preview is the folder's, read from the file where it is", async () => {
  await inRoot(async (root) => {
    const { folder } = await written(root, rowsOf((i) => `T${i}`));
    const before = readdirSync(root).sort();
    const got = await readEmbedPreview(nodeFs, target(root), { openFile: neverOpened }, memoryStore());
    const want = await makePreview(nodeFs, memoryStore(), { dir: join(folder, "tables", "t"), viewId: "v1", rows: 5 });
    assert.ok(got && want);
    assert.deepEqual(got.preview.rows, want.rows);
    assert.deepEqual(got.preview.rows.map((r) => r.id), ["r29", "r28", "r27", "r26", "r25"]);
    assert.equal(got.preview.count, 30);
    assert.equal(got.path, join(root, "b.table"));
    assert.equal(got.tableName, "t");
    // Nothing was written beside it: no working folder.
    assert.deepEqual(readdirSync(root).sort(), before);
  });
});

test("a single file's kept preview is used until the file changes, and then made again from it", async () => {
  await inRoot(async (root) => {
    await written(root, rowsOf((i) => `T${i}`));
    const store = memoryStore();
    const first = await readEmbedPreview(nodeFs, target(root), { openFile: neverOpened }, store);
    assert.equal(store.held.size, 1);
    const kept = await readEmbedPreview(nodeFs, target(root), { openFile: neverOpened }, store);
    assert.deepEqual(kept, first);
    // Saved elsewhere: the whole file replaced.
    rmSync(join(root, "folder"), { recursive: true, force: true });
    await written(root, rowsOf((i) => `Changed ${i}`));
    const after = await readEmbedPreview(nodeFs, target(root), { openFile: neverOpened }, store);
    assert.equal(after?.preview.rows[0]?.title, "Changed 29");
  });
});

test("a host that can't open single files previews none: the read says why", async () => {
  await inRoot(async (root) => {
    await written(root, rowsOf((i) => `T${i}`));
    assert.equal(await readEmbedPreview(nodeFs, target(root), {}, memoryStore()), null);
  });
});

test("a single file that isn't one it can read previews nothing", async () => {
  await inRoot(async (root) => {
    writeFileSync(join(root, "b.table"), "not an archive");
    assert.equal(await readEmbedPreview(nodeFs, target(root), { openFile: neverOpened }, memoryStore()), null);
  });
});

test("a link that doesn't say how many rows is previewed only for a host that says how tall an embed is", async () => {
  await inRoot(async (root) => {
    await written(root, rowsOf((i) => `T${i}`));
    const target = { address: "b.table#table=t&view=v1&embed=1", baseDir: root };
    assert.equal(await readEmbedPreview(nodeFs, target, { openFile: neverOpened }, memoryStore()), null);
    const got = await readEmbedPreview(nodeFs, target, { openFile: neverOpened }, memoryStore(), 240);
    assert.equal(got?.preview.rows.length, 11);
    assert.equal(got?.preview.count, 30);
  });
});
