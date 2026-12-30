import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { filesOfFolder, isAttachmentFile, packTableFileFrom, readTableDocument, tableFormOf, takeFromTableFile, unpackTableFileTo, writeTableFileTo } from "./document.js";
import { memoryFs, readBundle, readTableRows, writeBundleTo } from "./io.js";
import { bundleFiles, readTableArchive } from "./archive.js";
import { estimateRows } from "./rowFiles.js";
import { nodeFs } from "./node-fs.js";
import { crc32, rawChunks, readZip, readZipRaw, writeZip, writeZipEntries, type RawZipEntry } from "./zip.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "table-document-"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a .table is read in whichever form is on disk, and saved in it: a folder saved as a single file is the same document (D49, D50)", async () => {
  const s = scratch();
  try {
    const folder = join(s.dir, "crm.table");
    cpSync(join(fixtures, "crm.table"), folder, { recursive: true });
    // What only a single file carries as it is: an attachment, a history, a file no reader knows.
    mkdirSync(join(folder, "attachments"), { recursive: true });
    writeFileSync(join(folder, "attachments", "logo.png"), new Uint8Array([137, 80, 78, 71, 0, 255]));
    mkdirSync(join(folder, "tables", "deals", "history"));
    writeFileSync(join(folder, "tables", "deals", "history", "0001.ndjson"), '{"op":"set"}\n');
    writeFileSync(join(folder, "notes.txt"), "kept\n");
    writeFileSync(join(folder, "index.sqlite"), "never carried");

    assert.equal(await tableFormOf(nodeFs, folder), "folder");
    const read = await readTableDocument(nodeFs, folder);
    assert.equal(read.form, "folder");
    const files = await filesOfFolder(nodeFs, folder);
    // Ours, and the example's own attachments (its companies' logos), but not its text or its index.
    assert.deepEqual(
      Object.keys(files).filter((p) => !p.startsWith("tables/companies/attachments/")).sort(),
      ["attachments/logo.png", "notes.txt", "tables/deals/history/0001.ndjson"],
    );
    assert.equal(Object.keys(files).filter((p) => p.startsWith("tables/companies/attachments/")).length, 6);

    // Saved as a single file beside it, under its own name.
    const single = join(s.dir, "single", "crm.table");
    mkdirSync(dirname(single));
    await writeTableFileTo(nodeFs, single, { ...read.bundle, files });
    assert.equal(await tableFormOf(nodeFs, single), "file");
    assert.equal(existsSync(`${single}.tmp`), false, "nothing staged is left");
    const names = readZip(new Uint8Array(readFileSync(single))).map((e) => e.name);
    assert.ok(names.every((n) => n.startsWith("crm.table/")));
    assert.ok(names.includes("crm.table/attachments/logo.png") && names.includes("crm.table/notes.txt") && names.includes("crm.table/tables/deals/history/0001.ndjson"));
    assert.ok(!names.some((n) => n.includes("index.sqlite")), "the index is never carried");

    // Read back: the same tables, and the same files, byte for byte.
    const back = await readTableDocument(nodeFs, single);
    assert.equal(back.form, "file");
    assert.deepEqual(Object.keys(back.bundle.tables).sort(), Object.keys(read.bundle.tables).sort());
    for (const [name, table] of Object.entries(read.bundle.tables)) {
      assert.deepEqual(back.bundle.tables[name]!.rows, table.rows, name);
      assert.deepEqual(back.bundle.tables[name]!.schema, table.schema, name);
    }
    assert.deepEqual(back.bundle.tables.deals!.history, '{"op":"set"}\n');
    assert.deepEqual([...back.bundle.files!["attachments/logo.png"]!], [137, 80, 78, 71, 0, 255]);
    assert.equal(new TextDecoder().decode(back.bundle.files!["notes.txt"]), "kept\n");

    // Edited and saved again in its own form: everything it carried, it still does.
    const edited = { ...back.bundle, tables: { ...back.bundle.tables, deals: { ...back.bundle.tables.deals!, rows: back.bundle.tables.deals!.rows.slice(1) } } };
    await writeTableFileTo(nodeFs, single, edited);
    const again = await readTableDocument(nodeFs, single);
    assert.equal(again.bundle.tables.deals!.rows.length, read.bundle.tables.deals!.rows.length - 1);
    assert.deepEqual([...again.bundle.files!["attachments/logo.png"]!], [137, 80, 78, 71, 0, 255]);
    assert.equal(again.bundle.tables.deals!.history, '{"op":"set"}\n');
    assert.deepEqual(readdirSync(dirname(single)), ["crm.table"]);
  } finally {
    s.done();
  }
});

test("the form is what's on disk, whatever the name; nothing there is null", async () => {
  const fs = memoryFs();
  await writeBundleTo(fs, "/docs/a.table", { tables: { t: { schema: { fields: [] }, rows: [] } } });
  assert.equal(await tableFormOf(fs, "/docs/a.table"), "folder");
  await fs.mkdir("/docs/b");
  await writeTableFileTo(fs, "/docs/b/a.table", (await readTableDocument(fs, "/docs/a.table")).bundle);
  assert.equal(await tableFormOf(fs, "/docs/b/a.table"), "file");
  assert.equal(await tableFormOf(fs, "/docs/missing.table"), null);
  await assert.rejects(writeTableFileTo(fs, "/docs/b/a.zip", { tables: {} }), /ends \.table/);
});

test("a single-file save is written beside the document and renamed over it", async () => {
  const fs = memoryFs();
  await fs.mkdir("/docs");
  const written: string[] = [];
  const watched = { ...fs, writeBytes: (p: string, b: Uint8Array) => (written.push(p), fs.writeBytes(p, b)) };
  const before = fs.renames;
  await writeTableFileTo(watched, "/docs/a.table", { tables: { t: { schema: { fields: [] }, rows: [] } } });
  assert.deepEqual(written, ["/docs/a.table.tmp"]);
  assert.equal(fs.renames, before + 1);
  assert.equal(fs.bytes.has("/docs/a.table.tmp"), false);
  assert.equal(await tableFormOf(fs, "/docs/a.table"), "file");
});

/** Every file under `dir`, by its path inside it, as bytes. */
function filesUnder(dir: string, inside = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, inside), { withFileTypes: true })) {
    const path = inside === "" ? name.name : `${inside}/${name.name}`;
    if (name.isDirectory()) Object.assign(out, filesUnder(dir, path));
    else out[path] = readFileSync(join(dir, path)).toString("hex");
  }
  return out;
}

test("a single file is packed from its folder and unpacked into one without parsing: every file as it is, never the index", async () => {
  const s = scratch();
  try {
    const folder = join(s.dir, "work", "crm.table");
    cpSync(join(fixtures, "crm.table"), folder, { recursive: true });
    // Nothing is parsed: a schema.json no reader can read, and a rows line that isn't JSON, go as they are.
    writeFileSync(join(folder, "tables", "deals", "schema.json"), "{ not json");
    writeFileSync(join(folder, "tables", "deals", "rows", "0001.ndjson"), "<<<<<<< HEAD\n");
    writeFileSync(join(folder, "notes.txt"), "a file no reader knows");
    // Not the document's: its index, a file being written, and the .gitignore that keeps the index out of git.
    writeFileSync(join(folder, "index.sqlite"), "index");
    writeFileSync(join(folder, "index.sqlite-wal"), "log");
    writeFileSync(join(folder, "tables", "deals", "rows", "0002.ndjson.tmp"), "half");
    writeFileSync(join(folder, ".gitignore"), "index.sqlite*\n");
    const target = join(s.dir, "crm.table");
    await packTableFileFrom(nodeFs, folder, target);
    const names = readZip(readFileSync(target)).map((e) => e.name);
    assert.equal(names[0], "crm.table/meta.json");
    assert.ok(names.every((n) => n.startsWith("crm.table/")));
    assert.ok(!names.some((n) => /index\.sqlite|\.tmp$|\.gitignore$/.test(n)), names.join(" "));

    const back = join(s.dir, "back", "crm.table");
    await unpackTableFileTo(nodeFs, new Uint8Array(readFileSync(target)), back);
    const expected = filesUnder(folder);
    for (const key of ["index.sqlite", "index.sqlite-wal", "tables/deals/rows/0002.ndjson.tmp", ".gitignore"]) delete expected[key];
    assert.deepEqual(filesUnder(back), expected);
    // An index in a file (another app's packing) isn't unpacked as the document's.
    const withIndex = join(s.dir, "withIndex", "crm.table");
    await unpackTableFileTo(nodeFs, writeZip([{ name: "crm.table/meta.json", data: new Uint8Array(2) }, { name: "crm.table/index.sqlite", data: new Uint8Array(1) }]), withIndex);
    assert.deepEqual(readdirSync(withIndex), ["meta.json"]);
    // A file that isn't one .table folder is refused.
    await assert.rejects(unpackTableFileTo(nodeFs, writeZip([{ name: "a/b.txt", data: new Uint8Array(1) }]), join(s.dir, "x")), /one <name>\.table folder/);
  } finally {
    s.done();
  }
});

test("a single file's attachments can be left in it as it's unpacked, taken out one at a time, and carried when it's packed again", async () => {
  const s = scratch();
  try {
    const folder = join(s.dir, "work", "crm.table");
    cpSync(join(fixtures, "crm.table"), folder, { recursive: true });
    const pictures = join(folder, "tables", "deals", "attachments");
    mkdirSync(pictures, { recursive: true });
    writeFileSync(join(pictures, "a.jpg"), new Uint8Array([1, 2, 3]));
    writeFileSync(join(pictures, "b.jpg"), new Uint8Array([4, 5, 6, 7]));
    const target = join(s.dir, "crm.table");
    await packTableFileFrom(nodeFs, folder, target);
    const whole = filesUnder(folder);

    // Unpacked with its attachments left in the file: everything else is there, and what was left is said.
    const work = join(s.dir, "partial", "crm.table");
    const left = await unpackTableFileTo(nodeFs, new Uint8Array(readFileSync(target)), work, isAttachmentFile);
    assert.deepEqual(left.filter((l) => l.startsWith("tables/deals/")).sort(), ["tables/deals/attachments/a.jpg", "tables/deals/attachments/b.jpg"]);
    assert.ok(left.length > 2, "the fixture's own attachments are left too");
    assert.ok(Object.keys(filesUnder(work)).every((p) => !p.includes("/attachments/")), "no attachment is inflated");
    const rest = { ...whole };
    for (const l of left) delete rest[l];
    assert.deepEqual(filesUnder(work), rest);

    // One taken out: only it.
    await takeFromTableFile(nodeFs, new Uint8Array(readFileSync(target)), work, ["tables/deals/attachments/b.jpg", "tables/deals/attachments/none.jpg"]);
    assert.deepEqual(Object.keys(filesUnder(work)).filter((p) => p.includes("/attachments/")), ["tables/deals/attachments/b.jpg"]);
    assert.deepEqual([...readFileSync(join(work, "tables", "deals", "attachments", "b.jpg"))], [4, 5, 6, 7]);

    // A row edited, then packed: the attachment never taken out is carried from the file as it was.
    const deals = join(work, "tables", "deals", "rows", "0001.ndjson");
    writeFileSync(deals, `${readFileSync(deals, "utf8")}{"id":"new","title":"Added"}\n`);
    await packTableFileFrom(nodeFs, work, target, left);
    const again = join(s.dir, "again", "crm.table");
    await unpackTableFileTo(nodeFs, new Uint8Array(readFileSync(target)), again);
    assert.deepEqual(filesUnder(again), { ...whole, "tables/deals/rows/0001.ndjson": readFileSync(deals).toString("hex") });

    // Packed without saying what was left, it would be dropped: which is why it's said.
    const copy = join(s.dir, "copy", "crm.table");
    mkdirSync(dirname(copy), { recursive: true });
    await packTableFileFrom(nodeFs, work, copy, left, target);
    const fromCopy = join(s.dir, "fromCopy", "crm.table");
    await unpackTableFileTo(nodeFs, new Uint8Array(readFileSync(copy)), fromCopy);
    assert.deepEqual([...readFileSync(join(fromCopy, "tables", "deals", "attachments", "a.jpg"))], [1, 2, 3], "carried from another file into a copy");
  } finally {
    s.done();
  }
});

test("packing again copies what didn't change from the file as it is, and compresses only what did (D51)", async () => {
  const s = scratch();
  try {
    const folder = join(s.dir, "work", "crm.table");
    cpSync(join(fixtures, "crm.table"), folder, { recursive: true });
    const target = join(s.dir, "crm.table");
    // The file as another writer left it: every entry stored, not compressed. A copied entry stays stored.
    await packTableFileFrom(nodeFs, folder, target);
    const stored = readZipRaw(readFileSync(target)).map((e) => ({ name: e.name, data: inflated(e) }));
    writeFileSync(target, writeZipEntries(stored.map((e) => ({ name: e.name, method: 0, crc: crc32(e.data), size: e.data.length, raw: e.data }))));

    // One rows file changed.
    const deals = join(folder, "tables", "deals", "rows", "0001.ndjson");
    writeFileSync(deals, `${readFileSync(deals, "utf8")}{"id":"new","title":"Added"}\n`);
    await packTableFileFrom(nodeFs, folder, target);
    const after = new Map(readZipRaw(readFileSync(target)).map((e) => [e.name, e]));
    assert.equal(after.get("crm.table/tables/deals/rows/0001.ndjson")!.method, 8, "the changed file is compressed again");
    for (const [name, e] of after) if (name !== "crm.table/tables/deals/rows/0001.ndjson") assert.equal(e.method, 0, `${name} is copied as it was`);
    assert.match(new TextDecoder().decode(inflated(after.get("crm.table/tables/deals/rows/0001.ndjson")!)), /"Added"/);
  } finally {
    s.done();
  }
});

function inflated(entry: RawZipEntry): Uint8Array {
  const parts = [...rawChunks(entry)];
  const out = new Uint8Array(entry.size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

test("a document is read without its rows first, each table saying about how many it has; the rows come after, as the reader reads them", async () => {
  const s = scratch();
  try {
    const folder = join(s.dir, "library.table");
    cpSync(join(fixtures, "library.table"), folder, { recursive: true });
    const whole = await readBundle(nodeFs, folder);
    const shape = await readBundle(nodeFs, folder, { rows: "later" });
    const books = shape.tables.books!;
    assert.deepEqual(books.rows, []);
    // Judged from its first 64 KB: near enough to size a scroll bar.
    assert.ok(Math.abs(books.loading!.estimate - 1000) < 50, `estimated ${books.loading!.estimate}`);
    assert.deepEqual(books.schema, whole.tables.books!.schema);
    assert.deepEqual(books.views, whole.tables.books!.views);
    // Its rows, after, as the reader reads them.
    const batches: number[] = [];
    const rows = await readTableRows(nodeFs, join(folder, "tables", "books"), { onRows: (batch) => batches.push(batch.length) });
    assert.deepEqual(rows.rows, whole.tables.books!.rows);
    assert.deepEqual(rows.rowFiles, whole.tables.books!.rowFiles);
    assert.deepEqual(batches, [1000]);
    // A loading table is written without touching its rows: they aren't here to write.
    const before = readFileSync(join(folder, "tables", "books", "rows", "0001.ndjson"), "utf8");
    await writeBundleTo(nodeFs, folder, { ...shape, tables: { books: { ...books, meta: { title: "Renamed" } } } });
    assert.equal(readFileSync(join(folder, "tables", "books", "rows", "0001.ndjson"), "utf8"), before);
    assert.throws(() => bundleFiles(shape), /rows haven't been read yet/);

    // From a single file: nothing of its rows inflated but the start of the first.
    const file = join(s.dir, "single", "library.table");
    mkdirSync(join(s.dir, "single"));
    await packTableFileFrom(nodeFs, folder, file);
    const fromFile = await readTableArchive(new Uint8Array(readFileSync(file)), { rows: "later" });
    assert.deepEqual(fromFile.tables.books!.rows, []);
    assert.ok(Math.abs(fromFile.tables.books!.loading!.estimate - 1000) < 50);
  } finally {
    s.done();
  }
});

test("how many rows a table has is judged from its files' sizes and the start of the first", () => {
  const line = (i: number) => `{"id":"r${i}","title":"Row ${i}"}\n`;
  const all = new TextEncoder().encode(Array.from({ length: 10_000 }, (_, i) => line(i)).join(""));
  assert.equal(estimateRows(all.length, all), 10_000);
  // Its first lines are shorter than its last (r1 against r9999): judged from them, it's over, not far.
  const judged = estimateRows(all.length, all.subarray(0, 4096));
  assert.ok(Math.abs(judged - 10_000) < 1500, `judged ${judged}`);
  assert.equal(estimateRows(0, new Uint8Array(0)), 0);
  // A last line without its end is a row.
  assert.equal(estimateRows(5, new TextEncoder().encode('{"a"}')), 1);
});
