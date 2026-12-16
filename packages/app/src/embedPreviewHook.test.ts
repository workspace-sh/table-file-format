// The host's side of an embed drawn from its preview (embedPreviewHook.ts), over a folder .table on disk.
import "./testing/web.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act } from "react";
import { nodeFs } from "@workspace.sh/table-core/node-fs";

import type { PreviewStore } from "./embedPreview.ts";
import { useEmbedPreview } from "./embedPreviewHook.ts";
import { renderHook, settle, settleUntil } from "./testing/hook.ts";

function memoryStore(): PreviewStore {
  const held = new Map<string, string>();
  return { get: async (k) => held.get(k) ?? null, set: async (k, v) => void held.set(k, v), remove: async (k) => void held.delete(k) };
}

/** `b.table`, a folder of 30 rows, in a folder of its own. */
function written(): string {
  const root = mkdtempSync(join(tmpdir(), "embed-preview-hook-"));
  const dir = join(root, "b.table", "tables", "t");
  mkdirSync(join(dir, "rows"), { recursive: true });
  writeFileSync(join(root, "b.table", "meta.json"), JSON.stringify({ formatVersion: 1, tables: ["t"] }));
  writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: [{ id: "f_t", name: "title", type: "string" }] }));
  writeFileSync(join(dir, "views.json"), JSON.stringify([{ id: "v1", name: "All", layout: "table", fields: ["title"] }]));
  writeFileSync(join(dir, "rows", "0001.ndjson"), Array.from({ length: 30 }, (_, i) => JSON.stringify({ id: `r${i}`, title: `Row ${i}` })).join("\n") + "\n");
  return root;
}

type Props = { store: PreviewStore | undefined; address: string; baseDir: string };
const previewing = ({ store, address, baseDir }: Props) => useEmbedPreview(store, nodeFs, { address, baseDir }, {}, 480);

test("without a store, the table is read", async () => {
  const root = written();
  try {
    const h = await renderHook(previewing, { store: undefined, address: "b.table#table=t&rows=5&embed=1", baseDir: root });
    assert.equal(h.current().previewed, null);
    assert.equal(h.current().readTable, true);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("with a store, its preview is looked for, drawn, and the table read once it's wanted", async () => {
  const root = written();
  try {
    const h = await renderHook(previewing, { store: memoryStore(), address: "b.table#table=t&rows=5&embed=1", baseDir: root });
    assert.equal(h.current().previewed, undefined, "looked for");
    assert.equal(h.current().readTable, false);
    await settleUntil(() => h.current().previewed != null);
    assert.deepEqual(h.current().previewed?.preview.rows.map((r) => r.id), ["r0", "r1", "r2", "r3", "r4"]);
    assert.equal(h.current().previewed?.preview.count, 30);
    assert.equal(h.current().readTable, false);
    await act(async () => h.current().want());
    assert.equal(h.current().readTable, true);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a link that isn't there has no preview: the table is read, and says so", async () => {
  const root = written();
  try {
    const h = await renderHook(previewing, { store: memoryStore(), address: "gone.table#rows=5&embed=1", baseDir: root });
    await settleUntil(() => h.current().readTable);
    assert.equal(h.current().previewed, null);
    assert.equal(h.current().readTable, true);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("another link in its place is looked for afresh, and isn't wanted until it's asked for", async () => {
  const root = written();
  try {
    const store = memoryStore();
    const h = await renderHook(previewing, { store, address: "b.table#table=t&rows=5&embed=1", baseDir: root });
    await settle();
    await act(async () => h.current().want());
    assert.equal(h.current().readTable, true);
    await h.update({ store, address: "b.table#table=t&rows=3&embed=1", baseDir: root });
    assert.equal(h.current().readTable, false);
    await settleUntil(() => h.current().previewed?.preview.rows.length === 3);
    assert.equal(h.current().previewed?.preview.rows.length, 3);
    assert.equal(h.current().readTable, false);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a store that fails keeps nothing, but the preview is still drawn", async () => {
  const root = written();
  try {
    const failing: PreviewStore = { get: () => Promise.reject(new Error("no cache")), set: () => Promise.reject(new Error("no cache")), remove: async () => {} };
    const h = await renderHook(previewing, { store: failing, address: "b.table#table=t&rows=5&embed=1", baseDir: root });
    await settleUntil(() => h.current().previewed != null);
    assert.equal(h.current().previewed?.preview.rows.length, 5);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("files that can't be read have no preview: the table is read, and says what's wrong", async () => {
  const root = written();
  try {
    const broken = Object.fromEntries(Object.entries(nodeFs).map(([k, v]) => [k, typeof v === "function" ? () => Promise.reject(new Error("unreadable")) : v])) as typeof nodeFs;
    const h = await renderHook(({ store, address, baseDir }: Props) => useEmbedPreview(store, broken, { address, baseDir }, {}, 480), { store: memoryStore(), address: "b.table#table=t&rows=5&embed=1", baseDir: root });
    await settleUntil(() => h.current().readTable);
    assert.equal(h.current().previewed, null);
    assert.equal(h.current().readTable, true);
    await h.unmount();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
