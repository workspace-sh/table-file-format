import assert from "node:assert/strict";
import { chmod, link, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { appendRow } from "./appendRow.js";
import { writeTableFileTo } from "./document.js";
import { memoryFs, readTable, writeTableTo } from "./io.js";
import { entriesIn, nodeFs, saveFilesWith } from "./node-fs.js";

test("files moved together: each over its own, in order, read by whoever read the one before", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "node-fs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const names = Array.from({ length: 150 }, (_, i) => `${i}.md`);
  for (const name of names) await writeFile(join(dir, name), "before");
  await chmod(join(dir, "7.md"), 0o640);
  for (const name of names) await writeFile(join(dir, `${name}.tmp`), `after ${name}`);
  await nodeFs.renameAll!(dir, names.map((name) => ({ from: join(dir, `${name}.tmp`), to: join(dir, name) })));
  assert.deepEqual((await readdir(dir)).sort(), [...names].sort());
  for (const name of names) assert.equal(await readFile(join(dir, name), "utf8"), `after ${name}`);
  assert.equal((await stat(join(dir, "7.md"))).mode & 0o777, 0o640);
  // One that isn't there is said before any is moved.
  await writeFile(join(dir, "0.md.tmp"), "again");
  await assert.rejects(nodeFs.renameAll!(dir, [{ from: join(dir, "0.md.tmp"), to: join(dir, "0.md") }, { from: join(dir, "none"), to: join(dir, "1.md") }]), { code: "ENOENT" });
  assert.equal(await readFile(join(dir, "0.md"), "utf8"), "after 0.md");
});

test("a table's staged files are moved together where that's offered, and one by one where it isn't", async () => {
  const input = { schema: { fields: [{ id: "f", name: "name", type: "string" }] }, rows: [{ id: "a", name: "Ada" }], views: [], meta: {} } as never;
  const alone = memoryFs();
  await writeTableTo(alone, "/t", input);
  const fs = memoryFs();
  const asked: string[] = [];
  await writeTableTo({ ...fs, renameAll: async (dir, moves) => { asked.push(dir); for (const m of moves) await fs.rename(m.from, m.to); } }, "/t", input);
  assert.deepEqual(asked, ["/t"]);
  assert.deepEqual([...fs.files], [...alone.files]);
});

const table = (name: string) => ({ schema: { fields: [{ id: "f", name: "name", type: "string" }] }, rows: [{ id: "a", name }], views: [], meta: {} }) as never;

test("a document's files keep their other names, a link stays one, and what nobody may write isn't written", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "node-fs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  // As one file, and as a folder: how the first is saved, then the second.
  const file = join(root, "a.table");
  const saveFile = (name: string) => writeTableFileTo(nodeFs, file, { tables: { t: table(name) } });
  const dir = join(root, "t");
  const rows = join(dir, "rows", "0001.ndjson");
  const saveFolder = (name: string) => writeTableTo(nodeFs, dir, table(name));
  for (const [at, save] of [[file, saveFile], [rows, saveFolder]] as const) {
    await save("first");
    await chmod(at, 0o640);
    const other = `${at}.other`;
    await link(at, other);
    const before = await readFile(at);
    await save("second");
    assert.notDeepEqual(await readFile(at), before);
    assert.deepEqual(await readFile(other), await readFile(at));
    assert.deepEqual([(await stat(at)).nlink, (await stat(at)).mode & 0o777], [2, 0o640]);

    await rm(at);
    await symlink(other, at);
    await save("third");
    assert.ok((await lstat(at)).isSymbolicLink());
    assert.notDeepEqual(await readFile(other), before);
    assert.equal((await lstat(other)).mode & 0o777, 0o640);

    const third = await readFile(other);
    await chmod(other, 0o440);
    await assert.rejects(save("fourth"), { code: "EACCES" });
    assert.deepEqual(await readFile(other), third);
    assert.deepEqual((await readdir(root)).concat(await readdir(join(root, "t", "rows")).catch(() => [])).filter((n) => n.endsWith(".tmp")), []);
  }
});

test("a document in a folder that takes no new files is saved, and one with no file yet is refused", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "node-fs-"));
  const shut = join(root, "shut");
  const dir = join(shut, "t");
  t.after(async () => {
    for (const d of [shut, dir, join(dir, "rows")]) await chmod(d, 0o755).catch(() => {});
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(shut);
  const file = join(shut, "a.table");
  await writeTableFileTo(nodeFs, file, { tables: { t: table("a name longer than the next") } });
  await writeTableTo(nodeFs, dir, table("first"));
  for (const d of [join(dir, "rows"), dir, shut]) await chmod(d, 0o555);
  const before = await readFile(file);
  await writeTableFileTo(nodeFs, file, { tables: { t: table("b") } });
  assert.notDeepEqual(await readFile(file), before);
  await writeTableTo(nodeFs, dir, table("second"));
  assert.equal((await readTable(nodeFs, dir)).rows[0]!.name, "second");
  await appendRow(nodeFs, dir, { id: "b", name: "added" } as never);
  assert.deepEqual((await readTable(nodeFs, dir)).rows.map((r) => r.name), ["second", "added"]);
  await assert.rejects(writeTableFileTo(nodeFs, join(shut, "new.table"), { tables: {} }), { code: "EACCES" });
  assert.deepEqual((await readdir(shut)).sort(), ["a.table", "t"]);
  assert.deepEqual(await readdir(join(dir, "rows")), ["0001.ndjson"]);
});

test("an app's own way of writing a file is what a document is saved by", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "node-fs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const asked: string[] = [];
  saveFilesWith(async (path, bytes) => {
    asked.push(path);
    await writeFile(path, bytes);
  });
  t.after(() => saveFilesWith(null));
  const file = join(root, "a.table");
  await writeTableFileTo(nodeFs, file, { tables: {} });
  // One written with others and renamed is only asked for where it can't be replaced.
  await writeFile(join(root, "one"), "old");
  await link(join(root, "one"), join(root, "two"));
  await writeFile(join(root, "one.tmp"), "new");
  await nodeFs.rename(join(root, "one.tmp"), join(root, "one"));
  assert.equal(await readFile(join(root, "two"), "utf8"), "new");
  assert.deepEqual(asked, [file, join(root, "one")]);
});

test("a listing that left out a file as another took its place isn't believed", async () => {
  const entries = (names: string[]) => names.map((name) => ({ name, directory: false }));
  const host = (lists: string[][], changed: number[], gone: string[] = []) => ({
    list: async () => entries(lists.shift()!),
    changedAt: async (path: string) => {
      if (path === "/rows") return changed.shift()!;
      if (gone.some((name) => path === `/rows/${name}`)) throw new Error("ENOENT");
      return 0;
    },
  });
  assert.deepEqual(await entriesIn("/rows", host([["1"], ["1", "2"]], [1, 2, 2, 2])), entries(["1", "2"]));
  // One that was there and isn't any more isn't in it.
  assert.deepEqual(await entriesIn("/rows", host([["1", "2"], ["1"]], [1, 2, 2, 2])), entries(["1"]));
  // A folder that goes on changing: what any of them had, but what has gone since.
  const lists = [["1"], ["1", "3"], ["2"], ["1"], ["1"]];
  assert.deepEqual((await entriesIn("/rows", host(lists, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], ["3"]))).map((e) => e.name).sort(), ["1", "2"]);
});
