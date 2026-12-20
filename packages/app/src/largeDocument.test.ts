// Whether a single file holds a large table, judged from the archive's
// directory and a large rows file's start: never by inflating its pictures.

import { test } from "node:test";
import assert from "node:assert/strict";

import { writeZipEntries, type RawZipEntry, type ZipEntry } from "../../core/src/zip.ts";
import { holdsLargeTable } from "./largeDocument.ts";

const text = (s: string) => new TextEncoder().encode(s);
const rows = (n: number) => text(Array.from({ length: n }, (_, i) => `{"id":"r${i}","title":"Row ${i} with some words in it"}`).join("\n") + "\n");
const base = (name: string): ZipEntry[] => [
  { name: `${name}/meta.json`, data: text('{"format":"table","formatVersion":3}') },
  { name: `${name}/tables/t/schema.json`, data: text('{"fields":[{"name":"title","type":"string"}]}') },
];
/** A picture entry that can't be inflated: any reader that tries throws. */
const poisoned = (name: string): RawZipEntry => ({ name, method: 8, crc: 1, size: 5_000_000, raw: new Uint8Array(64).fill(0xff) });

test("a table of a few rows and many pictures isn't large, and no picture is inflated to tell", async () => {
  const bytes = writeZipEntries([
    ...base("Movies.table"),
    { name: "Movies.table/tables/t/rows/0001.ndjson", data: rows(92) },
    poisoned("Movies.table/tables/t/attachments/poster-1.jpg"),
    poisoned("Movies.table/tables/t/attachments/poster-2.jpg"),
  ]);
  assert.equal(await holdsLargeTable(bytes), false);
});

test("a table with as many rows as the index takes is large, judged from its rows file's start", async () => {
  const bytes = writeZipEntries([
    ...base("Big.table"),
    { name: "Big.table/tables/t/rows/0001.ndjson", data: rows(60_000) },
    poisoned("Big.table/tables/t/attachments/poster.jpg"),
  ]);
  assert.equal(await holdsLargeTable(bytes), true);
});

test("rows split across files are judged together", async () => {
  const bytes = writeZipEntries([
    ...base("Split.table"),
    { name: "Split.table/tables/t/rows/0001.ndjson", data: rows(30_000) },
    { name: "Split.table/tables/t/rows/0002.ndjson", data: rows(30_000) },
  ]);
  assert.equal(await holdsLargeTable(bytes), true);
});
