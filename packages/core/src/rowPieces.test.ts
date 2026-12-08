// Rows read a piece at a time are the rows a whole read gives, or it says they have to be read whole.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readTableRows, type TableFs } from "./io.js";
import { nodeFs } from "./node-fs.js";
import { readRowsInPieces } from "./rowPieces.js";
import { makeRows, random } from "./viewCases.js";
import type { Row } from "./types.js";

function inTable(files: Record<string, string | Uint8Array>, run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "row-pieces-"));
  mkdirSync(join(dir, "rows"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "rows", name), text);
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

async function pieces(dir: string, bytes?: number, fs: TableFs = nodeFs): Promise<Row[] | null> {
  const rows: Row[] = [];
  return (await readRowsInPieces(fs, dir, (more) => rows.push(...more), bytes === undefined ? {} : { pieceBytes: bytes })) ? rows : null;
}

const lines = (rows: Row[]) => rows.map((r) => JSON.stringify(r)).join("\n");

test("every row, in file order, however the files are cut", async () => {
  for (const seed of [1, 2, 3]) {
    const rows = makeRows(seed, 120);
    const r = random(seed);
    const a = r.int(rows.length);
    // With and without a last line break, blank lines, and Windows line ends.
    await inTable({ "0001.ndjson": `${lines(rows.slice(0, a))}\n\n  \n`, "0002.ndjson": lines(rows.slice(a)).replaceAll("\n", "\r\n") }, async (dir) => {
      const whole = await readTableRows(nodeFs, dir);
      assert.equal(whole.diagnostics.length, 0);
      for (const bytes of seed === 1 ? [3, 7, 64, 1000, 1_000_000] : [17, 250]) assert.deepEqual(await pieces(dir, bytes), whole.rows, `seed ${seed}, pieces of ${bytes}`);
    });
  }
});

test("a character cut in two by a piece is whole again", async () => {
  const rows = [{ id: "a", t: "Ünï 😀 é" }, { id: "b😀", t: "ǅ" }] as Row[];
  await inTable({ "0001.ndjson": lines(rows) }, async (dir) => {
    for (const bytes of [1, 2, 3, 4, 5]) assert.deepEqual(await pieces(dir, bytes), rows);
  });
});

test("a table with no rows, and one with an empty file", async () => {
  await inTable({}, async (dir) => assert.deepEqual(await pieces(dir), []));
  await inTable({ "0001.ndjson": "", "0002.ndjson": '{"id":"a"}' }, async (dir) => assert.deepEqual(await pieces(dir), [{ id: "a" }]));
});

test("a line a whole read keeps and says is left to the whole read", async () => {
  const bad: Record<string, string> = {
    "not JSON": "{",
    "a merge's marker": "<<<<<<< ours",
    "not an object": "[1]",
    null: "null",
    "no id": '{"n":1}',
    "an empty id": '{"id":""}',
    "an id that isn't text": '{"id":1}',
    "a repeated id": '{"id":"a","n":2}',
    "the same row again": '{"id":"a"}',
    "a byte order mark": '﻿{"id":"z"}',
  };
  for (const [why, line] of Object.entries(bad)) {
    await inTable({ "0001.ndjson": '{"id":"a"}\n', "0002.ndjson": `${line}\n{"id":"b"}\n` }, async (dir) => {
      assert.ok((await readTableRows(nodeFs, dir)).diagnostics.length > 0, why);
      for (const bytes of [1, 5, 1000]) assert.equal(await pieces(dir, bytes), null, why);
    });
  }
});

test("a file that changes while it's read is read whole", async () => {
  await inTable({ "0001.ndjson": '{"id":"a"}\n{"id":"b"}\n' }, async (dir) => {
    let reads = 0;
    const changing: TableFs = {
      ...nodeFs,
      readRange: async (path, start, bytes) => {
        if (++reads === 2) appendFileSync(path, '{"id":"c"}\n');
        return nodeFs.readRange!(path, start, bytes);
      },
    };
    assert.equal(await pieces(dir, 8, changing), null);
  });
  await inTable({ "0001.ndjson": '{"id":"a"}\n' }, async (dir) => {
    const adding: TableFs = {
      ...nodeFs,
      readRange: async (path, start, bytes) => {
        writeFileSync(join(dir, "rows", "0002.ndjson"), '{"id":"b"}\n');
        return nodeFs.readRange!(path, start, bytes);
      },
    };
    assert.equal(await pieces(dir, 8, adding), null);
  });
});

test("a file system that can't read a piece reads whole", async () => {
  await inTable({ "0001.ndjson": '{"id":"a"}\n' }, async (dir) => {
    const { readRange: _r, ...noRange } = nodeFs;
    const { stamp: _s, ...noStamp } = nodeFs;
    assert.equal(await pieces(dir, undefined, noRange), null);
    assert.equal(await pieces(dir, undefined, noStamp), null);
  });
});

test("a file's stamp differs once it's changed, or replaced by one of the same size", async () => {
  await inTable({ "0001.ndjson": '{"id":"a"}\n' }, async (dir) => {
    const path = join(dir, "rows", "0001.ndjson");
    const first = await nodeFs.stamp!(path);
    assert.equal(await nodeFs.stamp!(path), first);
    writeFileSync(join(dir, "rows", "new.tmp"), '{"id":"b"}\n');
    await nodeFs.rename(join(dir, "rows", "new.tmp"), path);
    assert.notEqual(await nodeFs.stamp!(path), first);
    assert.equal(await nodeFs.stamp!(join(dir, "rows")), null);
    assert.equal(await nodeFs.stamp!(join(dir, "nothing")), null);
  });
});
