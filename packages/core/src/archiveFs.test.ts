// A single-file .table read where it is: its entries are the files of the folder it holds, read a piece at a time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { archiveFs } from "./archiveFs.js";
import { packTableFileFrom } from "./document.js";
import { joinPath, type TableFs } from "./io.js";
import { nodeFs } from "./node-fs.js";
import { readRowsInPieces } from "./rowPieces.js";
import { crc32, writeZipEntries } from "./zip.js";
import type { Row } from "./types.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

async function packed(fixture: string, run: (file: string, folder: string, dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "archive-fs-"));
  try {
    const folder = join(dir, "folder", fixture);
    cpSync(join(fixtures, fixture), folder, { recursive: true });
    const file = join(dir, fixture);
    await packTableFileFrom(nodeFs, folder, file);
    await run(file, folder, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(folder, join(e.parentPath, e.name)).split("\\").join("/"))
    .sort();
}

async function walk(fs: TableFs, at: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of (await fs.list(at)) ?? []) {
    const path = joinPath(at, e.name);
    if (e.directory) out.push(...(await walk(fs, path)));
    else out.push(path);
  }
  return out;
}

/** A file system that counts the bytes read from each file. */
function counting(): TableFs & { read: Map<string, number> } {
  const read = new Map<string, number>();
  return {
    ...nodeFs,
    read,
    async readRange(path, start, bytes) {
      const got = await nodeFs.readRange!(path, start, bytes);
      read.set(path, (read.get(path) ?? 0) + (got?.length ?? 0));
      return got;
    },
  };
}

test("every file of the folder it holds is there, read as the folder has it, whole or a piece at a time", async () => {
  await packed("crm.table", async (file, folder) => {
    const fs = (await archiveFs(nodeFs, file))!;
    assert.ok(fs);
    const listed = (await walk(fs, file)).map((p) => p.slice(file.length + 1)).sort();
    assert.deepEqual(listed, filesIn(folder));
    for (const name of listed) {
      const want = readFileSync(join(folder, name));
      const at = joinPath(file, name);
      assert.deepEqual(Buffer.from((await fs.readBytes!(at))!), want, name);
      assert.equal(await fs.size!(at), want.length, name);
      assert.equal(await fs.readText(at), want.toString("utf8"), name);
      // In pieces of 7 bytes, forward, as a rows file is read.
      const pieces: Uint8Array[] = [];
      for (let from = 0; ; from += 7) {
        const piece = (await fs.readRange!(at, from, 7))!;
        pieces.push(piece);
        if (piece.length < 7) break;
      }
      assert.deepEqual(Buffer.concat(pieces), want, name);
      assert.ok(await fs.stamp!(at), name);
    }
    assert.equal(await fs.readText(joinPath(file, "no-such-file")), null);
    assert.equal(await fs.list(joinPath(file, "no-such-folder")), null);
    assert.equal(await fs.stamp!(joinPath(file, "tables")), null, "a folder has no stamp");
  });
});

test("a table's rows read in pieces are the rows its folder gives", async () => {
  await packed("projects.table", async (file, folder) => {
    const fs = (await archiveFs(nodeFs, file))!;
    for (const table of readdirSync(join(folder, "tables"))) {
      const fromFolder: Row[] = [];
      const fromFile: Row[] = [];
      assert.ok(await readRowsInPieces(nodeFs, join(folder, "tables", table), (rows) => fromFolder.push(...rows), { pieceBytes: 97 }));
      assert.ok(await readRowsInPieces(fs, joinPath(file, "tables", table), (rows) => fromFile.push(...rows), { pieceBytes: 97 }));
      assert.deepEqual(fromFile, fromFolder, table);
    }
  });
});

test("only the directory is read to open it, and only what's asked for after", async () => {
  // 10,000 rows kept as one file.
  const file = join(fixtures, "large", "big-10000.table");
  const fs = counting();
  const whole = statSync(file).size;
  const archive = (await archiveFs(fs, file))!;
  const opened = fs.read.get(file)!;
  assert.ok(opened < whole / 4, `opening read ${opened} of ${whole} bytes`);
  const meta = await archive.readText(joinPath(file, "meta.json"));
  assert.ok(meta !== null && JSON.parse(meta));
  assert.ok(fs.read.get(file)! - opened < 4096, "one small entry is read on its own");
});

test("a file replaced while it's open is read as it now is, its changed entries' stamps changed and the others' not", async () => {
  await packed("crm.table", async (file, folder, dir) => {
    const fs = (await archiveFs(nodeFs, file))!;
    const metaAt = joinPath(file, "meta.json");
    const schemaAt = joinPath(file, "tables", "deals", "schema.json");
    const [meta, schema] = [await fs.stamp!(metaAt), await fs.stamp!(schemaAt)];
    const changed = join(folder, "tables", "deals", "schema.json");
    writeFileSync(changed, readFileSync(changed, "utf8").replace('"Stage"', '"Stage of the deal"'));
    // Saved elsewhere: a new archive renamed over it.
    await packTableFileFrom(nodeFs, folder, join(dir, "next.table"));
    cpSync(join(dir, "next.table"), file);
    assert.equal(await fs.stamp!(metaAt), meta);
    assert.notEqual(await fs.stamp!(schemaAt), schema);
    assert.match((await fs.readText(schemaAt))!, /Stage of the deal/);
  });
});

test("an entry that isn't what the directory says is read as nothing", async () => {
  await packed("crm.table", async (file) => {
    const bytes = readFileSync(file);
    const text = bytes.toString("latin1");
    // meta.json, stored or deflated: change a byte of its data, after its local header.
    const local = text.indexOf("crm.table/meta.json");
    const at = local + "crm.table/meta.json".length + 4;
    bytes[at] = bytes[at]! ^ 0xff;
    writeFileSync(file, bytes);
    const fs = (await archiveFs(nodeFs, file))!;
    assert.equal(await fs.readText(joinPath(file, "meta.json")), null);
  });
  // Stored, not compressed: only its CRC-32 tells.
  const dir = mkdtempSync(join(tmpdir(), "archive-fs-"));
  try {
    const meta = new TextEncoder().encode('{"formatVersion":1,"tables":[]}');
    const file = join(dir, "s.table");
    const bytes = writeZipEntries([{ name: "s.table/meta.json", method: 0, crc: crc32(meta), size: meta.length, raw: meta }]);
    writeFileSync(file, bytes);
    assert.match((await (await archiveFs(nodeFs, file))!.readText(joinPath(file, "meta.json")))!, /formatVersion/);
    const at = Buffer.from(bytes).indexOf("formatVersion");
    bytes[at] = "F".charCodeAt(0);
    writeFileSync(file, bytes);
    assert.equal(await (await archiveFs(nodeFs, file))!.readText(joinPath(file, "meta.json")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what isn't a single-file .table it can read is null, and it can't be written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "archive-fs-"));
  try {
    const junk = join(dir, "junk.table");
    writeFileSync(junk, "not a zip at all");
    assert.equal(await archiveFs(nodeFs, junk), null);
    assert.equal(await archiveFs(nodeFs, join(dir, "missing.table")), null);
    assert.equal(await archiveFs({ ...nodeFs, readRange: undefined }, junk), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await packed("crm.table", async (file) => {
    const fs = (await archiveFs(nodeFs, file))!;
    await assert.rejects(fs.writeText(joinPath(file, "meta.json"), "{}"));
    await assert.rejects(fs.remove(joinPath(file, "meta.json")));
  });
});
