// Previews kept as files: found by their key, never another's, and gone when removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nodeFs } from "@workspace.sh/table-core/node-fs";

import { previewFileName, previewFiles } from "./previewFiles.ts";

const KEY = JSON.stringify({ dir: "/a/b.table/tables/Books", view: "v1", rows: 5 });

function folder(): string {
  return mkdtempSync(join(tmpdir(), "previews-"));
}

test("a kept preview is found by its key, in a folder made for it", async () => {
  const at = join(folder(), "previews");
  const store = previewFiles(nodeFs, at);
  assert.equal(await store.get(KEY), null);
  await store.set(KEY, '{"rows":[]}');
  assert.equal(await store.get(KEY), '{"rows":[]}');
  await store.set(KEY, '{"rows":[1]}');
  assert.equal(await store.get(KEY), '{"rows":[1]}');
  assert.deepEqual(readdirSync(at), [previewFileName(KEY)]);
  rmSync(at, { recursive: true });
});

test("a file under the same name with another key, or unreadable, is no preview", async () => {
  const at = folder();
  const store = previewFiles(nodeFs, at);
  const file = join(at, previewFileName(KEY));
  writeFileSync(file, JSON.stringify({ key: "another", value: "theirs" }));
  assert.equal(await store.get(KEY), null);
  await store.remove(KEY);
  assert.ok(existsSync(file), "another key's file stays");
  writeFileSync(file, "{not json");
  assert.equal(await store.get(KEY), null);
  await store.remove(KEY);
  assert.ok(!existsSync(file));
  rmSync(at, { recursive: true });
});

test("removed is gone; removing what isn't there is nothing", async () => {
  const at = folder();
  const store = previewFiles(nodeFs, at);
  await store.remove(KEY);
  await store.set(KEY, "v");
  await store.remove(KEY);
  assert.equal(await store.get(KEY), null);
  rmSync(at, { recursive: true });
});

test("all of them go at once, for when something was erased, and more can be kept after", async () => {
  const at = folder();
  const store = previewFiles(nodeFs, at);
  await store.set(KEY, "v");
  await store.set("another", "w");
  await store.clear();
  assert.deepEqual([await store.get(KEY), await store.get("another"), existsSync(at)], [null, null, false]);
  await store.clear();
  await store.set(KEY, "again");
  assert.equal(await store.get(KEY), "again");
  rmSync(at, { recursive: true });
});

test("names are short, file-safe and differ for keys that differ only a little", () => {
  const a = previewFileName(KEY);
  const b = previewFileName(KEY.replace("5", "6"));
  assert.match(a, /^[0-9a-z]{1,11}\.json$/);
  assert.notEqual(a, b);
  assert.equal(previewFileName(KEY), a);
});
