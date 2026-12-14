// One row added at a time gives the files the whole table written gives, byte for byte: what keeps a
// folder, an object store and a database that each add rows their own way holding the same table.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appendRow } from "./appendRow.js";
import { memoryFs, writeTableTo, type TableFs } from "./io.js";
import { nodeFs } from "./node-fs.js";
import { appendedRow, layoutRows, ROWS_FILE_BYTES, utf8Length } from "./rowFiles.js";
import { rowLine } from "./serialize.js";
import type { ParsedTable, Row, TableSchema } from "./types.js";

const schema: TableSchema = {
  fields: [
    { name: "10", type: "number" },
    { name: "name", type: "string" },
    { name: "tags", type: "array" },
    { name: "twice", type: "number", computed: { expr: "(* 10 2)", dialect: "table-expr-v1" } },
    { name: "2", type: "any" },
  ],
} as unknown as TableSchema;

/** A row in canonical order, with text that's awkward to write. */
const row = (n: number): Row => ({
  id: `r${n}`,
  "10": [0, -1.5, 1e21, 5e-324, 0.1 + 0.2][n % 5]!,
  name: ["plain", 'say "hi"\\', "é 日本 👩‍👩‍👧", " \n\t\u0001", ""][n % 5]!.repeat((n % 7) + 1),
  ...(n % 2 ? { tags: ["a", n, null, { b: [], a: 1 }] } : {}),
  ...(n % 3 ? { "2": { z: 1, "1": true } } : {}),
  ...(n % 4 ? {} : { "x-kept": n }),
});

const table = (rows: Row[]) => ({ path: "t", schema, rows, views: [], meta: {}, bodies: {} }) as unknown as ParsedTable;

/** A table's rows files, by name. */
const rowsOf = (fs: ReturnType<typeof memoryFs>, dir: string) =>
  Object.fromEntries([...fs.files, ...[...fs.bytes].map(([p, b]) => [p, Buffer.from(b).toString()] as const)].filter(([p]) => p.startsWith(`${dir}/rows/`)).sort(([a], [b]) => (a < b ? -1 : 1)));

test("rows placed one at a time, by the files' sizes alone, are laid out as the whole table is", () => {
  const rows = Array.from({ length: 400 }, (_, n) => row(n));
  for (const limit of [1, 64, 700, 5000]) {
    const files: { name: string; text: string }[] = [];
    for (const r of rows) {
      // In any order: they're sorted as rows files are.
      const { name, text, starts } = appendedRow(files.map((f) => ({ name: f.name, bytes: utf8Length(f.text) })).reverse(), r, schema, { limit });
      assert.equal(starts, !files.some((f) => f.name === name));
      if (starts) files.push({ name, text });
      else files.find((f) => f.name === name)!.text += text;
    }
    assert.deepEqual(files, layoutRows(rows, rowLine(schema), { limit }));
  }
});

test("a row's line is canonical whatever order its keys are in, and never has what's computed", () => {
  const { text } = appendedRow([], { tags: [1], zz: 1, twice: 9, "2": 2, name: "a", "10": 1, id: "r" } as Row, schema);
  // Keys that are whole numbers come first in any object JavaScript has, and so in every writer's lines.
  assert.equal(text, '{"2":2,"10":1,"id":"r","name":"a","tags":[1],"zz":1}\n');
  assert.throws(() => appendedRow([], {} as Row, schema), /"id"/);
  assert.throws(() => appendedRow([{ name: "notes.txt", bytes: 1 }], { id: "r" }, schema), /rows file/);
});

test("appendRow: each row added gives the bytes the writer gives, past the size a file is split at", async () => {
  // Two of these fill a file.
  const big = (n: number): Row => ({ id: `big${n}`, name: `${n} é`.repeat(3_200_000) });
  const rows = [row(0), row(1), big(0), big(1), big(2), row(2), big(3), big(4), row(3), big(5), row(4)];
  const whole = memoryFs();
  await writeTableTo(whole, "t", table(rows));
  const added = memoryFs();
  await writeTableTo(added, "t", table([]));
  // Two at once wait their turn.
  await Promise.all(rows.map((r) => appendRow(added, "t", r)));
  const files = rowsOf(added, "t");
  assert.deepEqual(Object.keys(files).map((p) => p.slice("t/rows/".length)), ["0001.ndjson", "0002.ndjson", "0003.ndjson", "0004.ndjson"]);
  assert.ok(Buffer.byteLength(files["t/rows/0001.ndjson"]!) >= ROWS_FILE_BYTES);
  assert.ok(Object.entries(rowsOf(whole, "t")).every(([p, text]) => files[p] === text) && Object.keys(rowsOf(whole, "t")).length === 4);
});

test("appendRow on a disk: a folder with no rows/ yet, and no temporary file left", async () => {
  const dir = await mkdtemp(join(tmpdir(), "append-"));
  try {
    const at = join(dir, "t");
    await nodeFs.mkdir(at);
    await nodeFs.writeText(join(at, "schema.json"), JSON.stringify(schema));
    await appendRow(nodeFs, at, row(1));
    await appendRow(nodeFs, at, row(2));
    assert.deepEqual(await readdir(join(at, "rows")), ["0001.ndjson"]);
    assert.equal(await readFile(join(at, "rows", "0001.ndjson"), "utf8"), `${JSON.stringify(row(1))}\n${JSON.stringify(row(2))}\n`);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("appendRow keeps every byte that was there: a last line with no end, and one that isn't UTF-8", async () => {
  const fs = memoryFs();
  await writeTableTo(fs, "t", table([]));
  await fs.writeBytes("t/rows/0001.ndjson", new Uint8Array([0xff, 0x0a, 0x7b]));
  await appendRow(fs, "t", { id: "r" });
  assert.deepEqual([...(await fs.readBytes("t/rows/0001.ndjson"))!], [0xff, 0x0a, 0x7b, 0x0a, ...Buffer.from('{"id":"r"}\n')]);
  // Without bytes to read by, as text.
  const { readBytes, writeBytes, ...texts } = memoryFs();
  await writeTableTo(texts as TableFs, "t", table([row(0)]));
  await appendRow(texts as TableFs, "t", row(1));
  assert.equal(await texts.readText("t/rows/0001.ndjson"), `${JSON.stringify(row(0))}\n${JSON.stringify(row(1))}\n`);
});

test("appendRow that fails leaves the table as it was, and the next one isn't held up", async () => {
  const fs = memoryFs();
  await writeTableTo(fs, "t", table([row(0)]));
  const before = rowsOf(fs, "t");
  const rename = fs.rename;
  fs.rename = async () => Promise.reject(new Error("the disk is full"));
  await assert.rejects(appendRow(fs, "t", row(1)), /disk is full/);
  assert.deepEqual(rowsOf(fs, "t"), before);
  fs.rename = rename;
  await appendRow(fs, "t", row(1));
  assert.equal(Object.values(rowsOf(fs, "t"))[0]!.split("\n").length, 3);
  await assert.rejects(appendRow(fs, "elsewhere", row(1)), /schema\.json/);

  const old = memoryFs();
  await old.mkdir("t");
  await old.writeText("t/schema.json", JSON.stringify(schema));
  await old.writeText("t/rows.ndjson", "");
  await assert.rejects(appendRow(old, "t", row(1)), /rows\.ndjson/);
});
