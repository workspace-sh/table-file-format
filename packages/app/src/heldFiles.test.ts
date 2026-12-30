// An app about to end asks what's still being written, and waits for it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { noteWriting, settled, writesUnderWay } from "./heldFiles.ts";

test("a file is being written until every write of it has ended, one that failed included", async () => {
  assert.deepEqual(writesUnderWay(), []);
  let first!: () => void;
  let second!: (error: Error) => void;
  noteWriting("/a.table", new Promise<void>((done) => (first = done)));
  noteWriting("/a.table", new Promise<void>((_, fail) => (second = fail)));
  noteWriting("/b.table", Promise.resolve());
  assert.deepEqual(writesUnderWay(), ["/a.table", "/b.table"]);
  await settled("/b.table");
  first();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(writesUnderWay(), ["/a.table"]);
  second(new Error("full"));
  await settled("/a.table");
  assert.deepEqual(writesUnderWay(), []);
});
