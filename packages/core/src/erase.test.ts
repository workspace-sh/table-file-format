// Erasing (SPEC section 15): what's erased is in no file, and nothing brings it back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { answers } from "./answers.js";
import { bundleFiles, readTableArchive, writeTableArchive } from "./archive.js";
import { applyChanges, diffBundle, type BundleChange } from "./changes.js";
import { filesOfFolder, isAttachmentFile, packTableFileFrom, readTableDocument, unpackTableFileTo, writeTableFileTo } from "./document.js";
import { parseEditLog, rowChanges } from "./edit-log.js";
import { AFTER_ERASING, Erased, eraseRows, newErasures, rowWith, withoutErased } from "./erase.js";
import { eraseInDocument, eraseInFolder, forgetErased } from "./eraseFiles.js";
import { formulaEngineSet } from "./engine.js";
import { applyChangesThroughEngine } from "./engineEdits.js";
import { appendHistoryTo, historyFilesOf, readHistory } from "./historyFiles.js";
import { needsEarlier } from "./settle.js";
import { memoryFs, readBundle, readTable, readTableRows, writeBundleTo, writeTableTo } from "./io.js";
import { nodeFs } from "./node-fs.js";
import { renameField } from "./renameField.js";
import { readRowsInPieces } from "./rowPieces.js";
import { readZip } from "./zip.js";
import type { ParsedBundle, ParsedTable, Row, TableSchema } from "./types.js";

interface Cases {
  schema: TableSchema;
  erase: { name: string; files: Record<string, string>; erase: { row: string; field?: string }[]; rows: Row[]; gone: string[]; kept: string[] }[];
  read: { name: string; files: Record<string, string>; rows: Row[] }[];
  changes: { name: string; rows: Row[]; changes: BundleChange[]; needs?: Record<string, string[]>; result: Row[] }[];
}
const cases = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../conformance/erasing/cases.json"), "utf8")) as Cases;
const GIVEN = { on: "2027-01-04", reason: "asked" } as const;

/** A folder on disk, and everything in it, names and bytes, as one text to search. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "table-erase-"));
  const everything = (at = dir): string =>
    readdirSync(at)
      .map((n) => `${n}\n${statSync(join(at, n)).isDirectory() ? everything(join(at, n)) : readFileSync(join(at, n), "latin1")}`)
      .join("\n");
  return { dir, everything, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const utf8 = (s: string) => Buffer.from(s, "utf8").toString("latin1");

function writeCase(table: string, files: Record<string, string>) {
  mkdirSync(table, { recursive: true });
  writeFileSync(join(table, "schema.json"), JSON.stringify(cases.schema));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(table, path)), { recursive: true });
    writeFileSync(join(table, path), text);
  }
}

for (const c of cases.erase) {
  test(`erased from a folder: ${c.name}`, async () => {
    const s = scratch();
    try {
      const bundle = join(s.dir, "x.table");
      const table = join(bundle, "tables", "t");
      writeCase(table, c.files);
      writeFileSync(join(bundle, "index.sqlite"), "an index of Marigold");
      // A save that was cut short.
      writeFileSync(join(table, "rows", "0001.ndjson.tmp"), c.files["rows/0001.ndjson"]!);
      for (const g of c.gone) assert.ok(s.everything().includes(utf8(g)), `${g} is there to be erased`);
      const erased = await eraseInDocument(nodeFs, bundle, "t", c.erase, GIVEN);
      for (const g of c.gone) assert.ok(!s.everything().includes(utf8(g)), `${g} is gone`);
      for (const k of c.kept) assert.ok(s.everything().includes(utf8(k)), `${k} is kept`);
      assert.equal(readFileSync(join(table, "erased.ndjson"), "utf8").trim().split("\n").length, c.erase.length);
      const read = await readTable(nodeFs, table);
      assert.deepEqual(read.rows, c.rows);
      assert.deepEqual(new Set(read.erased), new Set(erased));
      assert.deepEqual(await forgetErased(nodeFs, table), { changed: false, left: [] }, "nothing left to do");
    } finally {
      s.done();
    }
  });

  test(`erased from a single file: ${c.name}`, async () => {
    const s = scratch();
    try {
      // Every byte, as the file inflates to.
      const inside = (file: string) => readZip(new Uint8Array(readFileSync(file))).map((e) => `${e.name}\n${Buffer.from((e as { data: Uint8Array }).data).toString("latin1")}`).join("\n");
      const memory = memoryFs();
      for (const [path, text] of Object.entries({ ...c.files, "schema.json": JSON.stringify(cases.schema) })) {
        await memory.mkdir(dirname(`w/tables/t/${path}`));
        await memory.writeText(`w/tables/t/${path}`, text);
      }
      await packTableFileFrom(memory, "w", "x.table");
      const file = join(s.dir, "x.table");
      writeFileSync(file, (await memory.readBytes!("x.table"))!);
      for (const g of c.gone) assert.ok(inside(file).includes(utf8(g)), `${g} is there to be erased`);
      await eraseInDocument(nodeFs, file, "t", c.erase, GIVEN);
      for (const g of c.gone) assert.ok(!inside(file).includes(utf8(g)), `${g} is gone`);
      for (const k of c.kept) assert.ok(inside(file).includes(utf8(k)), `${k} is kept`);
      assert.deepEqual((await readTableDocument(nodeFs, file)).bundle.tables.t!.rows, c.rows);
      assert.deepEqual(readdirSync(s.dir), ["x.table"]);
    } finally {
      s.done();
    }
  });

  test(`erased in memory and saved, over the files it was read from: ${c.name}`, async () => {
    const s = scratch();
    try {
      const bundle = join(s.dir, "x.table");
      writeCase(join(bundle, "tables", "t"), c.files);
      const read = await readBundle(nodeFs, bundle);
      const table = eraseRows(read.tables.t!, c.erase, GIVEN);
      assert.deepEqual(table.rows, c.rows);
      assert.ok(!c.gone.some((g) => JSON.stringify(table).includes(g)), "nor in memory");
      await writeBundleTo(nodeFs, bundle, { ...read, tables: { t: table } });
      for (const g of c.gone) assert.ok(!s.everything().includes(utf8(g)), `${g} is gone`);
      for (const k of c.kept) assert.ok(s.everything().includes(utf8(k)), `${k} is kept`);
    } finally {
      s.done();
    }
  });
}

for (const c of cases.read) {
  test(`read without what was erased: ${c.name}`, async () => {
    const fs = memoryFs();
    for (const [path, text] of Object.entries({ ...c.files, "schema.json": JSON.stringify(cases.schema) })) {
      await fs.mkdir(dirname(`x.table/tables/t/${path}`));
      await fs.writeText(`x.table/tables/t/${path}`, text);
    }
    const dir = "x.table/tables/t";
    const table = await readTable(fs, dir);
    assert.deepEqual(table.rows, c.rows);
    assert.deepEqual(table.unread, undefined);
    const seen: Row[] = [];
    const later = await readTableRows(fs, dir, { onRows: (rows) => void seen.push(...rows) });
    assert.deepEqual([later.rows, seen], [c.rows, c.rows]);
    await packTableFileFrom(fs, "x.table", "y.table");
    assert.deepEqual((await readTableArchive((await fs.readBytes!("y.table"))!)).tables.t!.rows, c.rows);
    // And written back, it's in no file.
    await writeTableTo(fs, dir, table);
    assert.deepEqual(((await fs.readText(`${dir}/rows/0001.ndjson`)) ?? "").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row), c.rows);
  });
}

/** Every order of the changes in which each comes after those it had seen. */
function orders(changes: BundleChange[], needs: Record<string, string[]> = {}): BundleChange[][] {
  const nameOf = (c: BundleChange) => ("change" in c ? c.change : c.op === "erase" ? c.erasure.id : undefined);
  const wants = (c: BundleChange) => [...(("saw" in c && c.saw) || []), ...(needs[nameOf(c) ?? ""] ?? [])];
  const out: BundleChange[][] = [];
  const go = (done: BundleChange[], left: BundleChange[]) => {
    if (left.length === 0) return void out.push(done);
    for (const c of left) if (wants(c).every((n) => done.some((d) => nameOf(d) === n))) go([...done, c], left.filter((x) => x !== c));
  };
  go([], changes);
  return out;
}

const bundleOf = (rows: Row[], more: Partial<ParsedTable> = {}): ParsedBundle => ({
  path: "/x.table",
  meta: {},
  tables: { t: { path: "/x.table/tables/t", schema: cases.schema, rows, views: [], meta: {}, ...more } },
});
const byId = (rows: Row[]) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
const WAYS: [string, typeof applyChanges][] = [["in memory", applyChanges], ...(formulaEngineSet() ? [["by the engine", applyChangesThroughEngine] as [string, typeof applyChanges]] : [])];

for (const [way, apply] of WAYS) {
  for (const c of cases.changes) {
    test(`in every order (${way}): ${c.name}`, () => {
      const changes = c.changes.map((x) => ({ ...x, table: "t" }) as BundleChange);
      const all = orders(changes, c.needs);
      assert.ok(all.length > 0);
      for (const order of all) {
        const said = order.map((x) => ("change" in x ? x.change : x.op)).join(", ");
        assert.deepEqual(byId(apply(bundleOf(c.rows), order).tables.t!.rows), byId(c.result), said);
      }
    });
  }
}

test("three devices editing and erasing apart, whatever order their changes settle in: no erased value shows, none that should stand is lost, all agree", () => {
  let seed = 7;
  const int = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  let n = 0;
  let erasuresMade = 0;
  for (let round = 0; round < 60; round++) {
    const base = bundleOf(["r0", "r1", "r2"].map((id) => ({ id, name: `start-${id}`, email: `start-${id}@` })));
    // Each device's own view; `log` is what has been shared, in one order; `known`, how much of it a device had.
    const devices = [0, 1, 2].map(() => ({ bundle: base, mine: [] as BundleChange[], from: 0 }));
    const log: { change: BundleChange; by: number; from: number }[] = [];
    // Values that have to go: written before, or without having seen, an erasure of where they are.
    const written: { value: string; row: string; field: string; saw: Set<string> }[] = base.tables.t!.rows.flatMap((r) => ["name", "email"].map((field) => ({ value: r[field] as string, row: r.id, field, saw: new Set<string>() })));
    for (let step = 0; step < 3; step++) {
      devices.forEach((d) => {
        for (let k = 1 + int(3); k > 0; k--) {
          const before = d.bundle;
          const table = before.tables.t!;
          const row = table.rows[int(table.rows.length || 1)];
          if (!row) continue;
          const field = ["name", "email"][int(2)]!;
          let after: ParsedTable;
          if (int(4) === 0) {
            erasuresMade++;
            after = eraseRows(table, [int(2) ? { row: row.id, field } : { row: row.id }], GIVEN);
          } else {
            const value = `v${n++}@`;
            written.push({ value, row: row.id, field, saw: new Set((table.erased ?? []).map((e) => e.id)) });
            after = { ...table, rows: table.rows.map((r) => (r === row ? rowWith(table, r, field, value) : r)) };
          }
          const changes = JSON.parse(JSON.stringify(diffBundle(before, { ...before, tables: { t: after } }))) as BundleChange[];
          d.mine.push(...changes);
          d.bundle = applyChanges(before, changes);
        }
      });
      // They meet: what each made goes in after what it had, in some order between them.
      const queues = devices.map((d) => [...d.mine]);
      while (queues.some((q) => q.length > 0)) {
        const q = queues[int(3)]!;
        if (q.length > 0) log.push({ change: q.shift()!, by: 0, from: 0 });
      }
      const whole = applyChanges(base, log.map((l) => l.change));
      const others = devices.map((d) => applyChanges(d.bundle, log.map((l) => l.change)));
      for (const o of others) assert.deepEqual(byId(o.tables.t!.rows).map((r) => r.id), byId(whole.tables.t!.rows).map((r) => r.id));
      devices.forEach((d) => Object.assign(d, { bundle: whole, mine: [] }));
    }
    const { rows, erased = [] } = devices[0]!.bundle.tables.t!;
    const shown = new Set(rows.flatMap((r) => [r["name"], r["email"]]));
    const covers = (w: (typeof written)[number]) => erased.filter((e) => e.row === w.row && (e.field === undefined || cases.schema.fields.find((f) => f.id === e.field)!.name === w.field) && !w.saw.has(e.id));
    for (const w of written) if (covers(w).length > 0) assert.ok(!shown.has(w.value), `round ${round}: ${w.value} was erased`);
    for (const r of rows) for (const field of ["name", "email"]) {
      const standing = written.filter((w) => w.row === r.id && w.field === field && covers(w).length === 0);
      if (standing.length > 0) assert.ok(standing.some((w) => w.value === r[field]), `round ${round}: an edit that should stand does`);
    }
  }
  assert.ok(erasuresMade > 60, `${erasuresMade} erasures`);
});

const hasGit = (() => {
  try {
    execFileSync("git", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

test("an old copy merged back with git's union: the value is in the files again, is never read, and the next look takes it out", { skip: !hasGit && "no git" }, async () => {
  const s = scratch();
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", ...args], { cwd: s.dir, encoding: "utf8" });
  try {
    const table = join(s.dir, "x.table", "tables", "t");
    git("init", "-q");
    writeFileSync(
      join(s.dir, ".gitattributes"),
      ["rows/*.ndjson", "cells/*.ndjson", "history/*.ndjson", "agreed.ndjson", "answers.ndjson", "erased.ndjson"].map((f) => `**/*.table/tables/*/${f}  merge=union\n`).join(""),
    );
    const c = cases.erase[0]!;
    writeCase(table, c.files);
    git("add", ".");
    git("commit", "-q", "-m", "a table");
    git("checkout", "-q", "-b", "old");
    // An edit there to the row that's about to be erased, and an event for it.
    const rows = join(table, "rows", "0001.ndjson");
    writeFileSync(rows, readFileSync(rows, "utf8").replace("marigold@example.org", "marigold.new@example.org"));
    await appendHistoryTo(nodeFs, table, [{ id: "h9", at: "2026-12-05T10:00:00Z", op: "set", row: c.erase[0]!.row, field: "email", to: "marigold.new@example.org" }]);
    git("commit", "-q", "-am", "an edit");
    git("checkout", "-q", "main");
    await eraseInFolder(nodeFs, table, newErasures(cases.schema, c.erase, GIVEN));
    git("add", ".");
    git("commit", "-q", "-m", "erased");
    // Its page was changed by nobody and deleted here, so only lines come back.
    git("merge", "-q", "--no-edit", "old");
    assert.match(readFileSync(rows, "utf8"), /marigold\.new@/, "the merge brought it back");

    const read = await readTable(nodeFs, table);
    assert.deepEqual(read.rows, c.rows);
    assert.ok(!JSON.stringify(read).includes("arigold"), "not even among the lines it couldn't read");
    assert.ok(!parseEditLog(await readHistory(nodeFs, table), new Erased(read.erased, read.schema)).events.some((e) => e.row === c.erase[0]!.row));
    assert.equal((await forgetErased(nodeFs, table)).changed, true);
    rmSync(join(s.dir, ".git"), { recursive: true });
    for (const g of c.gone) assert.ok(!s.everything().includes(g), `${g} is gone again`);
  } finally {
    s.done();
  }
});

test("stopped straight after saying what was erased, it's still never read, and doing it again finishes", async () => {
  const fs = memoryFs();
  const c = cases.erase[0]!;
  const dir = "x.table/tables/t";
  for (const [path, text] of Object.entries({ ...c.files, "schema.json": JSON.stringify(cases.schema) })) {
    await fs.mkdir(dirname(`${dir}/${path}`));
    await fs.writeText(`${dir}/${path}`, text);
  }
  const erased = newErasures(cases.schema, c.erase, GIVEN);
  const stopping = { ...fs, renames: 0, rename: async (from: string, to: string) => { if (stopping.renames++ > 0) throw new Error("stopped"); return fs.rename(from, to); } };
  await assert.rejects(eraseInFolder(stopping, dir, erased), /stopped/);
  assert.ok((await fs.readText(`${dir}/rows/0001.ndjson`))!.includes("Marigold"));
  assert.deepEqual((await readTable(fs, dir)).rows, c.rows);
  await eraseInFolder(fs, dir, erased);
  for (const [path, text] of fs.files) for (const g of c.gone) assert.ok(!text.includes(g) && !path.includes(g), `${g} in ${path}`);
});

test("a table read before an erasure and saved after it writes nothing erased back, in either form", async () => {
  const fs = memoryFs();
  const c = cases.erase[0]!;
  const dir = "x.table/tables/t";
  for (const [path, text] of Object.entries({ ...c.files, "schema.json": JSON.stringify(cases.schema) })) {
    await fs.mkdir(dirname(`${dir}/${path}`));
    await fs.writeText(`${dir}/${path}`, text);
  }
  const old = await readBundle(fs, "x.table");
  await writeTableFileTo(fs, "y.table", { ...old, files: await filesOfFolder(fs, "x.table") });
  const oldFile = await readTableDocument(fs, "y.table");
  await eraseInDocument(fs, "x.table", "t", c.erase, GIVEN);
  await eraseInDocument(fs, "y.table", "t", c.erase, GIVEN);
  await writeBundleTo(fs, "x.table", old);
  await writeTableFileTo(fs, "y.table", oldFile.bundle);
  assert.deepEqual((await readBundle(fs, "x.table")).tables.t!.rows, c.rows);
  for (const e of readZip((await fs.readBytes!("y.table"))!)) assert.ok(!`${e.name}${new TextDecoder().decode((e as { data: Uint8Array }).data)}`.includes("arigold"), e.name);
  fs.bytes.delete("y.table");
  for (const [path, text] of fs.files) assert.ok(!text.includes("arigold") && !path.includes("arigold"), path);
});

test("a folder kept as a single file: its histories, and attachments left in the file when it was unpacked, are packed without what was erased", async () => {
  const fs = memoryFs();
  const c = cases.erase[0]!;
  for (const [path, text] of Object.entries({ ...c.files, "schema.json": JSON.stringify(cases.schema) })) {
    await fs.mkdir(dirname(`w/tables/t/${path}`));
    await fs.writeText(`w/tables/t/${path}`, text);
  }
  await packTableFileFrom(fs, "w", "x.table");
  await fs.remove("w");
  const left = await unpackTableFileTo(fs, (await fs.readBytes!("x.table"))!, "w", isAttachmentFile);
  assert.equal(left.length, 2);
  await eraseInFolder(fs, "w/tables/t", newErasures(cases.schema, c.erase, GIVEN));
  await packTableFileFrom(fs, "w", "x.table", left);
  assert.deepEqual(readZip((await fs.readBytes!("x.table"))!).map((e) => e.name).filter((n) => n.includes("attachments")), ["x.table/tables/t/attachments/other.png"]);
  // Bytes read from a folder beside tables erased from in memory.
  const files = { "tables/t/history/0001.ndjson": new TextEncoder().encode(c.files["history/0001.ndjson"]) };
  const bytes = await writeTableArchive("x", { tables: { t: eraseRows({ schema: cases.schema, rows: [], views: [], meta: {}, path: "" }, c.erase, GIVEN) }, files });
  assert.ok(readZip(bytes).every((e) => !new TextDecoder().decode((e as { data: Uint8Array }).data).includes("Marigold")));
});

test("a new value for an erased field stands, in the row, in history, through a rename and in a change", () => {
  const start = bundleOf([{ id: "r1", name: "Ada", email: "old@example.org" }]).tables.t!;
  const erased = eraseRows(start, [{ row: "r1", field: "email" }], { ...GIVEN, id: () => "e1" });
  assert.deepEqual(erased.rows, [{ id: "r1", name: "Ada" }]);
  const next = rowWith(erased, erased.rows[0]!, "email", "new@example.org");
  assert.deepEqual(next, { id: "r1", name: "Ada", email: "new@example.org", [AFTER_ERASING]: ["e1"] });
  const table = { ...erased, rows: [next] };
  assert.equal(withoutErased(table), table);
  const events = rowChanges(erased.rows[0], next);
  assert.deepEqual(events, [{ op: "set", row: "r1", field: "email", to: "new@example.org", [AFTER_ERASING]: ["e1"] }]);
  const asked = new Erased(table.erased, table.schema);
  assert.ok(asked.event({ ...events[0]!, id: "h", at: "" }));
  assert.equal(asked.event({ op: "set", row: "r1", field: "email", to: "old@example.org", id: "h", at: "" }), null);
  // Renamed, the erasure is still of that field, and still not of what was written after it.
  const renamed = renameField({ t: table }, "t", "email", "mail").t!;
  assert.equal(withoutErased(renamed), renamed);
  assert.equal(withoutErased({ ...renamed, rows: [{ id: "r1", mail: "old@example.org" }] }).rows[0]!["mail"], undefined);
  assert.equal(withoutErased({ ...renamed, rows: [{ id: "r1", email: "old@example.org" }] }).rows[0]!["email"], undefined);
  const wrap = (t: ParsedTable): ParsedBundle => ({ path: "", meta: {}, tables: { t } });
  const changes = JSON.parse(JSON.stringify(diffBundle(wrap(start), wrap(table)))) as BundleChange[];
  assert.deepEqual(changes.map((c) => c.op), ["erase", "set"]);
  assert.deepEqual(applyChanges(wrap(start), changes).tables.t!.rows, table.rows);
});

test("an edit that may bring back a row deleted before is applied with the delete, and gives what all of them give at once", () => {
  const start = bundleOf([{ id: "r1", name: "Ada" }, { id: "r2", name: "Otto" }]);
  const [gone] = [{ op: "delete", table: "t", row: "r1", change: "d" }] as BundleChange[];
  const [unseen] = [{ op: "set", table: "t", row: "r1", field: "email", to: "ada@example.org", change: "s" }] as BundleChange[];
  const deleted = applyChanges(start, [gone!]);
  assert.equal(needsEarlier(deleted, [unseen!]), true);
  assert.equal(needsEarlier(deleted, [{ ...unseen!, row: "r2" } as BundleChange]), false);
  assert.equal(needsEarlier(start, [unseen!]), false);
  assert.deepEqual(applyChanges(start, [gone!, unseen!]).tables.t!.rows.find((r) => r.id === "r1"), { id: "r1", name: "Ada", email: "ada@example.org" });
});

test("a change never carries what a row held when it's deleted, nor says an old copy as an edit", () => {
  const before = bundleOf([{ id: "r1", name: "Marigold" }, { id: "r2", name: "Otto" }], { bodies: { r1: "Marigold\n" }, cells: [{ id: "r1", field: "name", note: "Marigold" }] });
  const gone = bundleOf([{ id: "r2", name: "Otto" }]);
  assert.ok(!JSON.stringify(diffBundle(before, gone)).includes("Marigold"));
  const erased = { ...before, tables: { t: eraseRows(before.tables.t!, [{ row: "r1" }], GIVEN) } };
  const changes = diffBundle(before, erased);
  assert.deepEqual(changes.map((c) => c.op), ["erase"]);
  // The folder's copy hasn't heard: nothing of it is news, and the erasure isn't taken back.
  assert.deepEqual(diffBundle(erased, before), []);
  assert.deepEqual(applyChanges(erased, diffBundle(erased, before)), erased);
});

test("attachments of what's erased go from a bundle that holds them, and from one a change erases in", () => {
  const files = { "tables/t/attachments/fenn.png": new Uint8Array([1]), "tables/t/attachments/other.png": new Uint8Array([2]) };
  const before = { ...bundleOf([{ id: "r1", name: "Marigold", photo: "fenn.png" }]), files };
  const [erasure] = newErasures(cases.schema, [{ row: "r1" }], GIVEN);
  for (const changes of [[{ op: "erase", table: "t", erasure: erasure! }], [{ op: "delete", table: "t", row: "r1", change: "d" }, { op: "erase", table: "t", erasure: erasure! }]] as BundleChange[][]) {
    assert.deepEqual(Object.keys(applyChanges(before, changes).files!), ["tables/t/attachments/other.png"]);
  }
});

test("history is written in files like the rows', and an event for something erased isn't added", async () => {
  const fs = memoryFs();
  const dir = "x.table/tables/t";
  await writeTableTo(fs, dir, { schema: cases.schema, rows: [{ id: "r1" }] });
  const event = (id: string, row = "r1") => ({ id, at: "2026-12-01T10:00:00Z", op: "set" as const, row, field: "name", to: "x" });
  await appendHistoryTo(fs, dir, [event("h1"), event("h2")], 100);
  await appendHistoryTo(fs, dir, [event("h3")], 100);
  assert.deepEqual(await historyFilesOf(fs, dir), ["0001.ndjson", "0002.ndjson"]);
  assert.deepEqual(parseEditLog(await readHistory(fs, dir)).events.map((e) => e.id), ["h1", "h2", "h3"]);
  await eraseInFolder(fs, dir, newErasures(cases.schema, [{ row: "r9" }], GIVEN));
  await appendHistoryTo(fs, dir, [event("h4", "r9")], 100);
  assert.ok(!(await readHistory(fs, dir))!.includes("h4"));
});

test("answers are read, written, carried and said as changes; the earlier last day stands", async () => {
  const kept = [{ id: "r1", form: "v1", received: "2026-12-01", until: "2027-12-01", information: "i1" }];
  const table = bundleOf([{ id: "r1" }], { answers: kept });
  const fs = memoryFs();
  await writeBundleTo(fs, "x.table", table);
  assert.equal(await fs.readText("x.table/tables/t/answers.ndjson"), `${JSON.stringify(kept[0])}\n`);
  assert.deepEqual((await readBundle(fs, "x.table")).tables.t!.answers, kept);
  assert.deepEqual((await readTableArchive(await writeTableArchive("x", table))).tables.t!.answers, kept);
  assert.ok(bundleFiles(table).some((f) => f.path === "tables/t/answers.ndjson"));
  const changes = diffBundle(bundleOf([{ id: "r1" }]), table);
  assert.deepEqual(changes, [{ op: "answer", table: "t", id: "r1", to: kept[0] }]);
  const sooner = { ...changes[0]!, to: { ...kept[0]!, until: "2027-06-01" } } as BundleChange;
  for (const order of [[...changes, sooner], [sooner, ...changes]]) assert.equal(answers(applyChanges(bundleOf([{ id: "r1" }]), order).tables.t!)[0]!.until, "2027-06-01");
});

test("rows read a piece at a time are without erased ones, or are read whole", async () => {
  const s = scratch();
  try {
    const table = join(s.dir, "t");
    writeCase(table, { "rows/0001.ndjson": '{"id":"r1","name":"Marigold"}\n{"id":"r2","name":"Otto"}\n', "erased.ndjson": '{"id":"e1","row":"r1","on":"2027-01-04","reason":"asked"}\n' });
    const rows: Row[] = [];
    assert.equal(await readRowsInPieces(nodeFs, table, (r) => void rows.push(...r)), true);
    assert.deepEqual(rows.map((r) => r.id), ["r2"]);
    writeFileSync(join(table, "erased.ndjson"), '{"id":"e1","row":"r1","field":"edo3uxkf5wfry","on":"2027-01-04","reason":"asked"}\n');
    assert.equal(await readRowsInPieces(nodeFs, table, () => {}), false);
  } finally {
    s.done();
  }
});

test("a change kept somewhere is written again without what was erased, and only where it held any", () => {
  const schema = cases.schema;
  const [first, second] = schema.fields.map((f) => f.name) as [string, string];
  const whole = new Erased(newErasures(schema, [{ row: "r1" }], GIVEN), schema);
  const field = new Erased(newErasures(schema, [{ row: "r1", field: second }], { ...GIVEN, id: () => "e1" }), schema);
  const change = (c: object) => ({ table: "t", ...c }) as BundleChange;
  const insert = change({ op: "insert", row: "r1", after: null, values: { id: "r1", [first]: "Ada", [second]: "secret" }, page: "p" });
  assert.equal(whole.change(insert), null);
  assert.deepEqual(field.change(insert), { ...insert, values: { id: "r1", [first]: "Ada" } });
  const once = field.change(insert)!;
  assert.equal(field.change(once), once, "a second time changes nothing");
  const other = change({ op: "insert", row: "r2", after: null, values: { id: "r2", [second]: "theirs" } });
  for (const erased of [whole, field]) assert.equal(erased.change(other), other);
  const set = change({ op: "set", row: "r1", field: second, to: "secret", change: "c1" });
  assert.equal(field.change(set), null);
  const since = change({ op: "set", row: "r1", field: second, to: "new", after: ["e1"], change: "c2" });
  assert.equal(field.change(since), since);
  assert.equal(whole.change(since), null);
  assert.equal(whole.change(change({ op: "page", row: "r1", to: "x", change: "c3" })), null);
  const kept = { id: "r1", form: "v1", received: "2026-12-01" };
  const added = change({ op: "table-add", content: { schema, rows: [{ id: "r1", [first]: "Ada" }, { id: "r2" }], views: [], meta: {}, bodies: { r1: "p" }, answers: [kept] } }) as Extract<BundleChange, { op: "table-add" }>;
  const left = whole.change(added) as typeof added;
  assert.deepEqual([left.content.rows, left.content.bodies, left.content.answers], [[{ id: "r2" }], undefined, [kept]], "what's kept of an answer stays: that it was one");
  assert.equal(whole.change(left), left);
});
