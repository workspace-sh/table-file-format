import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bundleFiles, readTableArchive, writeTableArchive } from "./archive.js";
import { writeZip } from "./zip.js";
import { parseBundle } from "./parser.js";
import { tableOrder } from "./bundle.js";
import { fixturesDir } from "./test-fixtures.js";

const enc = (s: string) => new TextEncoder().encode(s);
const projects = () => parseBundle(resolve(fixturesDir, "projects.table"));

test("round-trip: writeTableArchive → readTableArchive matches parseBundle", async () => {
  const disk = await projects();
  const back = await readTableArchive(await writeTableArchive("projects", disk));
  assert.deepEqual(tableOrder(back), ["projects", "tasks"]);
  for (const name of ["projects", "tasks"]) {
    assert.deepEqual(back.tables[name]!.schema, disk.tables[name]!.schema, name);
    assert.deepEqual(back.tables[name]!.rows, disk.tables[name]!.rows, name);
    assert.deepEqual(back.tables[name]!.views, disk.tables[name]!.views, name);
    assert.deepEqual(back.tables[name]!.bodies, disk.tables[name]!.bodies, name);
    assert.equal(back.tables[name]!.diagnostics, undefined, name);
  }
  assert.equal(back.meta.format, "table");
  assert.equal(back.meta.title, "Projects");
  assert.equal(back.diagnostics, undefined);
  assert.equal(back.path, "projects.table"); // buffer source → root name
});

test("bundleFiles lists every text file on disk, holding the same data", async () => {
  // Same data, not the same bytes: fixtures are written by hand, the
  // writer's serialisation is canonical.
  const data = (path: string, text: string): unknown =>
    path.endsWith(".json") ? JSON.parse(text)
    : path.endsWith(".ndjson") ? text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
    : text.trim();
  for (const name of ["crm", "projects", "shop"]) {
    const dir = resolve(fixturesDir, `${name}.table`);
    const files = bundleFiles(await parseBundle(dir));
    const onDisk = execFileSync("find", [".", "-type", "f", "-not", "-path", "*/attachments/*"], { cwd: dir, encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map((p) => p.slice(2))
      .sort();
    assert.deepEqual(files.map((f) => f.path).sort(), onDisk, name);
    for (const f of files) {
      const disk = data(f.path, await readFile(join(dir, f.path), "utf8")) as Record<string, unknown>;
      // The manifest gains format and formatVersion on every write (SPEC section 5).
      const want = f.path === "meta.json" ? { format: "table", formatVersion: 3, ...disk } : disk;
      assert.deepEqual(data(f.path, f.content), want, `${name}/${f.path}`);
    }
  }
});

test("archive output is byte-deterministic", async () => {
  const disk = await projects();
  const a = await writeTableArchive("projects", disk);
  const b = await writeTableArchive("projects", disk);
  assert.deepEqual(Buffer.from(a), Buffer.from(b));
});

test("skip-and-collect applies inside archives, per table", async () => {
  const zipped = writeZip([
    { name: "t.table/tables/t/schema.json", data: enc('{"fields":[{"name":"x","type":"string"}]}') },
    { name: "t.table/tables/t/rows.ndjson", data: enc('{"id":"r1","x":"ok"}\n{broken\n') },
  ]);
  const b = await readTableArchive(zipped);
  assert.equal(b.tables.t!.rows.length, 1);
  assert.equal(b.tables.t!.diagnostics?.length, 1);
  assert.match(b.tables.t!.diagnostics![0]!.message, /line 2 isn't JSON/);
  // Kept, and written back where it was.
  assert.deepEqual(b.tables.t!.unread, [{ after: "r1", text: "{broken" }]);
});

test("a table without schema.json is reported, not read; a malformed one is fatal", async () => {
  const missing = writeZip([
    { name: "t.table/tables/good/schema.json", data: enc('{"fields":[]}') },
    { name: "t.table/tables/good/rows.ndjson", data: enc("") },
    { name: "t.table/tables/bad/rows.ndjson", data: enc('{"id":"r1"}\n') },
  ]);
  const b = await readTableArchive(missing);
  assert.deepEqual(Object.keys(b.tables), ["good"]);
  assert.match(b.diagnostics![0]!.message, /tables\/bad isn't a table/);

  const malformed = writeZip([
    { name: "t.table/tables/t/schema.json", data: enc("{not json") },
    { name: "t.table/tables/t/rows.ndjson", data: enc("") },
  ]);
  await assert.rejects(readTableArchive(malformed));
});

test("archiver junk is ignored; layout violations rejected", async () => {
  const good = writeZip([
    { name: "t.table/tables/t/schema.json", data: enc('{"fields":[]}') },
    { name: "t.table/tables/t/rows.ndjson", data: enc("") },
    { name: "__MACOSX/t.table/._meta.json", data: enc("junk") },
    { name: "t.table/.DS_Store", data: enc("junk") },
  ]);
  const b = await readTableArchive(good);
  assert.deepEqual(b.tables.t!.schema.fields, []);

  const twoRoots = writeZip([
    { name: "a.table/meta.json", data: enc("{}") },
    { name: "b.table/meta.json", data: enc("{}") },
  ]);
  await assert.rejects(readTableArchive(twoRoots), /exactly one root/);

  const notTable = writeZip([{ name: "stuff/meta.json", data: enc("{}") }]);
  await assert.rejects(readTableArchive(notTable), /<name>\.table directory/);
});

test("hostile entry names are rejected (zip-slip class)", async () => {
  assert.throws(() => writeZip([{ name: "../evil", data: enc("x") }]), /unsafe/);
  assert.throws(() => writeZip([{ name: "/abs", data: enc("x") }]), /unsafe/);
  assert.throws(
    () => writeZip([{ name: "t.table/../../evil", data: enc("x") }]),
    /unsafe/,
  );
  const t = { schema: { fields: [] }, rows: [] };
  await assert.rejects(writeTableArchive("b", { tables: { "../evil": t } }), /invalid table name/);
});

test("reads archives produced by the system zip CLI", async (t) => {
  if (!existsSync("/usr/bin/zip")) return t.skip("no system zip");
  const dir = await mkdtemp(join(tmpdir(), "table-zip-"));
  try {
    const out = join(dir, "projects.table.zip");
    execFileSync("/usr/bin/zip", ["-qr", out, "projects.table", "-x", "*.sqlite"], {
      cwd: fixturesDir,
    });
    const fromCli = await readTableArchive(await readFile(out));
    const disk = await projects();
    for (const name of ["projects", "tasks"]) {
      assert.deepEqual(fromCli.tables[name]!.rows, disk.tables[name]!.rows, name);
      assert.deepEqual(fromCli.tables[name]!.schema, disk.tables[name]!.schema, name);
      assert.deepEqual(fromCli.tables[name]!.bodies, disk.tables[name]!.bodies, name);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bytes-only API: path is the root name; .table name suffix accepted", async () => {
  const disk = await projects();
  const back = await readTableArchive(await writeTableArchive("projects.table", disk)); // suffix accepted
  assert.equal(back.path, "projects.table");
  assert.equal(back.tables.tasks!.rows.length, disk.tables.tasks!.rows.length);
});

test("a table's edit history travels in the archive, line for line; a table without one has no file", async () => {
  const disk = await projects();
  // As another writer left it: a line this reader's edit-log wouldn't know, and no line end.
  const history = '{"id":"e1","at":"2026-10-01T15:00:00Z","by":"leslie","op":"set","row":"t1","field":"title","from":"A","to":"B"}\n{"op":"something-new"}\nnot json';
  const withHistory = { ...disk, tables: { ...disk.tables, tasks: { ...disk.tables.tasks!, history } } };
  const paths = bundleFiles(withHistory).map((f) => f.path);
  assert.ok(paths.includes("tables/tasks/history/0001.ndjson"));
  assert.equal(paths.some((p) => p.startsWith("tables/projects/history/")), false);
  assert.equal(bundleFiles(withHistory).find((f) => f.path === "tables/tasks/history/0001.ndjson")!.content, `${history}\n`);
  const back = await readTableArchive(await writeTableArchive("projects", withHistory));
  assert.equal(back.tables.tasks!.history, `${history}\n`);
  assert.equal("history" in back.tables.projects!, false);
  assert.equal(back.diagnostics, undefined);
  // And out again the same.
  assert.deepEqual(await writeTableArchive("projects", back), await writeTableArchive("projects", withHistory));
  // An empty history is no history.
  const empty = { ...disk, tables: { ...disk.tables, tasks: { ...disk.tables.tasks!, history: "" } } };
  assert.equal(bundleFiles(empty).some((f) => f.path.includes("/history/")), false);
});
