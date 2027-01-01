import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, renameSync, utimesSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { eraseInFolder, newErasures, readTableArchive, serializeEditEvents, stampEdits } from "@workspace.sh/table-core";
import { readBundle, readTable, writeBundleTo } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";

import { appendHistory, discardSingleFileEdits, finishLastSaves, keepSingleFileEdits, onTableSaved, onTableArrived, onTableSaving, openSingleFile, packSingleFile, readTableFile, saveBundle, showsSingleFile, syncedSingleFiles } from "./node.ts";
import { ChangedElsewhere, markEdits, saveLeft, savesLeft, singleFilePacker, unpackTableFile, unpackedFrom } from "./singleFile.ts";
import { bundleToArchive } from "./tableFiles.ts";
import { withCell } from "./edits.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

test("a single-file .table opened in Node is edited in its working folder and packed back into the file after each write (D49)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-single-"));
  const cache = process.env.XDG_CACHE_HOME;
  // Working folders made by default (readTableFile's) go in this test's own cache.
  process.env.XDG_CACHE_HOME = join(dir, "xdg-cache");
  try {
    const file = join(dir, "projects.table");
    writeFileSync(file, await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table"))));
    const home = join(dir, "cache");
    const library = await openSingleFile(file, [], { home });
    const key = Object.keys(library.bundles)[0]!;
    assert.equal(library.singleFiles?.[key], file);
    assert.ok(library.paths[key]!.startsWith(home), "edited in the app's own storage");
    assert.equal(statSync(file).isFile(), true);

    // An edit saved: in the file, which stays a single file.
    const tasks = `${key}/tasks`;
    const edited = { ...library.tables, [tasks]: withCell(library.tables[tasks]!, "ytjc8tj8w8ftnbf9h86s5k9jfk", "title", "Packed") };
    await saveBundle({ library, tables: edited, metas: library.bundles, bundle: key, saving: {} });
    assert.equal(statSync(file).isFile(), true);
    const after = await readTableArchive(new Uint8Array(readFileSync(file)));
    assert.equal(after.tables.tasks!.rows.find((r) => r.id === "ytjc8tj8w8ftnbf9h86s5k9jfk")!.title, "Packed");

    // A history appended: in the file too.
    await appendHistory(join(library.paths[key]!, "tables", "tasks"), [{ op: "set", at: "2026-10-15T00:00:00Z", table: "tasks", row: "ytjc8tj8w8ftnbf9h86s5k9jfk", field: "title", from: "x", to: "Packed" } as never]);
    const withHistory = await readTableArchive(new Uint8Array(readFileSync(file)));
    assert.match(withHistory.tables.tasks!.history ?? "", /"Packed"/);

    // Opened again, as a document: its first table, editable (it has somewhere to be written).
    const read = await readTableFile(file);
    assert.equal(read.kind, "shown");
    if (read.kind === "shown") assert.equal(read.library.singleFiles?.[Object.keys(read.library.bundles)[0]!], file);
  } finally {
    if (cache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = cache;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a history that couldn't be packed into its single file, written again, has each edit once", { skip: process.getuid?.() === 0 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-again-"));
  const home = mkdtempSync(join(tmpdir(), "table-again-home-"));
  try {
    const file = join(dir, "projects.table");
    writeFileSync(file, await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table"))));
    const library = await openSingleFile(file, [], { home });
    const tasks = join(library.paths[Object.keys(library.bundles)[0]!]!, "tables", "tasks");
    const history = async () => (await readTableArchive(new Uint8Array(readFileSync(file)))).tables.tasks!.history ?? "";
    const before = await history();
    const [first, second] = stampEdits([{ op: "set", row: "r1", field: "title", to: "One" }, { op: "set", row: "r1", field: "title", to: "Two" }]);
    chmodSync(file, 0o444);
    await assert.rejects(appendHistory(tasks, [first!]));
    chmodSync(file, 0o644);
    assert.equal(await history(), before, "not in the file yet");
    await appendHistory(tasks, [first!, second!]);
    assert.equal(await history(), before + serializeEditEvents([first!, second!]));
  } finally {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test("a single file changed elsewhere isn't saved over; its edits are kept as a copy beside it, or let go", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-elsewhere-"));
  try {
    const file = join(dir, "projects.table");
    const original = await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table")));
    writeFileSync(file, original);
    const home = join(dir, "cache");
    const row = "ytjc8tj8w8ftnbf9h86s5k9jfk";
    const edit = async (title: string) => {
      const library = await openSingleFile(file, [], { home });
      const key = Object.keys(library.bundles)[0]!;
      const tasks = `${key}/tasks`;
      return () => saveBundle({ library, tables: { ...library.tables, [tasks]: withCell(library.tables[tasks]!, row, "title", title) }, metas: library.bundles, bundle: key, saving: {} });
    };
    const titleIn = async (path: string) => (await readTableArchive(new Uint8Array(readFileSync(path)))).tables.tasks!.rows.find((r) => r.id === row)!.title;

    // Opened, then the file is changed by someone else (another size, so its stamp differs), then a save here.
    const save = await edit("Mine");
    const theirs = await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), meta: { title: "Theirs" } });
    writeFileSync(file, theirs);
    await assert.rejects(save(), (e: unknown) => e instanceof ChangedElsewhere);
    assert.deepEqual(new Uint8Array(readFileSync(file)), theirs);

    // Kept as a copy: beside it, with the edit; the file as they left it; opened again, it's theirs.
    const copy = await keepSingleFileEdits(file);
    assert.equal(copy, join(dir, "projects (edited here).table"));
    assert.equal(await titleIn(copy), "Mine");
    assert.deepEqual(new Uint8Array(readFileSync(file)), theirs);
    const again = await openSingleFile(file, [], { home });
    assert.equal(Object.values(again.bundles)[0]!.title, "Theirs");

    // Let go: the same, with no copy.
    const save2 = await edit("Mine again");
    writeFileSync(file, original);
    await assert.rejects(save2(), (e: unknown) => e instanceof ChangedElsewhere);
    await discardSingleFileEdits(file);
    assert.deepEqual(new Uint8Array(readFileSync(file)), original);
    assert.notEqual(Object.values((await openSingleFile(file, [], { home })).bundles)[0]!.title, "Theirs");
    assert.notEqual(await titleIn(file), "Mine again");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ROW = "ytjc8tj8w8ftnbf9h86s5k9jfk";

/** A single file of its own, with working folders in a cache of its own, and what a sync and a view do to it. */
async function withFile(run: (at: { dir: string; file: string; titleIn: (path: string) => Promise<unknown>; view: () => Promise<{ save: (title: string) => Promise<void> }>; sync: (title: string) => Promise<void>; original: Uint8Array }) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "table-synced-"));
  const cache = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = join(dir, "xdg-cache");
  try {
    const file = join(dir, "projects.table");
    const original = await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table")));
    writeFileSync(file, original);
    await run({
      dir,
      file,
      original,
      titleIn: async (path) => (await readTableArchive(new Uint8Array(readFileSync(path)))).tables.tasks!.rows.find((r) => r.id === ROW)!.title,
      view: async () => {
        const library = await openSingleFile(file);
        const key = Object.keys(library.bundles)[0]!;
        const tasks = `${key}/tasks`;
        return { save: (title) => saveBundle({ library, tables: { ...library.tables, [tasks]: withCell(library.tables[tasks]!, ROW, "title", title) }, metas: library.bundles, bundle: key, saving: {} }) };
      },
      sync: (title) =>
        syncedSingleFiles.edit(file, async (workDir) => {
          const bundle = await readBundle(nodeFs, workDir);
          await writeBundleTo(nodeFs, workDir, { ...bundle, tables: { ...bundle.tables, tasks: withCell(bundle.tables.tasks!, ROW, "title", title) } } as never);
        }),
    });
  } finally {
    if (cache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = cache;
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a sync and an open table edit one working folder, and neither takes the other's save for a change made elsewhere", async () => {
  await withFile(async ({ file, titleIn, view, sync }) => {
    const open = await view();
    const found = await syncedSingleFiles.open(file);
    assert.ok(found);
    const saved: string[] = [];
    const stop = onTableSaved((path) => saved.push(path));
    await sync("From another device");
    assert.equal(await titleIn(file), "From another device");
    assert.deepEqual(saved, [], "the sync's own write isn't a view's save");
    await open.save("From here");
    assert.equal(await titleIn(file), "From here");
    assert.deepEqual(saved, [file], "by the file's own path");
    stop();
    // Kept as it is while the file is what was packed.
    assert.equal((await syncedSingleFiles.open(file))!.dir, found.dir);
    // At once: one after the other, and the file whole.
    await Promise.all([open.save("a"), sync("b"), open.save("c"), sync("d")]);
    assert.equal(await titleIn(file), "d");
  });
});

test("a save that didn't reach the file is told, with why, until one does", async () => {
  await withFile(async ({ file, titleIn, view }) => {
    const open = await view();
    const told: [string, string | null, boolean?][] = [];
    const stop = onTableSaving((path, failed) => told.push(failed ? [path, String((failed.error as { code?: string }).code), failed.kept] : [path, null]));
    chmodSync(file, 0o444);
    await assert.rejects(open.save("Not in it"));
    assert.deepEqual(told, [[file, "EACCES", true]], "the edits are still in the working folder");
    assert.notEqual(await titleIn(file), "Not in it");
    // Opened again, it's shown with them.
    const again = await openSingleFile(file);
    assert.equal(again.tables[`${Object.keys(again.bundles)[0]!}/tasks`]!.rows.find((r) => r.id === ROW)!.title, "Not in it");
    assert.deepEqual(told.at(-1), [file, "EACCES", true]);
    chmodSync(file, 0o644);
    await open.save("In it");
    stop();
    assert.deepEqual(told.at(-1), [file, null]);
    assert.equal(await titleIn(file), "In it");
  });
});

test("only a file that isn't there is null to a sync: a folder, too, is no single file", async () => {
  await withFile(async ({ dir, file }) => {
    assert.equal(await syncedSingleFiles.open(join(dir, "gone.table")), null);
    assert.equal(await syncedSingleFiles.open(dir), null);
    writeFileSync(join(dir, "broken.table"), "not a zip");
    await assert.rejects(syncedSingleFiles.open(join(dir, "broken.table")));
    assert.ok(await syncedSingleFiles.open(file));
  });
});

test("a working folder is never made afresh under a view of the file", async () => {
  await withFile(async ({ file, dir, view, original }) => {
    await view();
    const stop = showsSingleFile(file);
    writeFileSync(file, await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), meta: { title: "Theirs" } }));
    await assert.rejects(syncedSingleFiles.open(file), /open here/);
    stop();
    const again = await syncedSingleFiles.open(file);
    assert.equal((await readBundle(nodeFs, again!.dir)).meta.title, "Theirs");
    assert.ok(existsSync(dir) && original.length > 0);
  });
});

/** Another process of the app, closed after writing an edit in the working folder and before packing it. */
function closedMidSave(file: string, title: string): void {
  const script = `
    import { syncedSingleFiles } from ${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), "node.ts"))};
    import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
    import { nodeFs } from "@workspace.sh/table-core/node-fs";
    const { dir } = await syncedSingleFiles.open(${JSON.stringify(file)});
    await syncedSingleFiles.edit(${JSON.stringify(file)}, async () => {
      const bundle = await readBundle(nodeFs, dir);
      const rows = bundle.tables.tasks.rows.map((r) => r.id === ${JSON.stringify(ROW)} ? { ...r, title: ${JSON.stringify(title)} } : r);
      await writeBundleTo(nodeFs, dir, { ...bundle, tables: { ...bundle.tables, tasks: { ...bundle.tables.tasks, rows } } });
      process.kill(process.pid, "SIGKILL");
      await new Promise(() => {});
    });
  `;
  const ended = spawnSync(process.execPath, [...process.execArgv.filter((a) => !a.startsWith("--test")), "--input-type=module", "-e", script], { cwd: join(dirname(fileURLToPath(import.meta.url)), ".."), encoding: "utf8" });
  assert.equal(ended.signal, "SIGKILL", ended.stderr);
}

test("an edit written when the app was closed mid-save is in the file once it's next opened", async () => {
  await withFile(async ({ file, titleIn }) => {
    closedMidSave(file, "Nearly lost");
    assert.notEqual(await titleIn(file), "Nearly lost");
    await syncedSingleFiles.open(file);
    assert.equal(await titleIn(file), "Nearly lost");
  });
});

test("and kept as a copy beside it when the file has changed since", async () => {
  await withFile(async ({ dir, file, titleIn }) => {
    closedMidSave(file, "Nearly lost");
    writeFileSync(file, await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), meta: { title: "Theirs" } }));
    const theirs = readFileSync(file);
    const library = await openSingleFile(file);
    assert.equal(Object.values(library.bundles)[0]!.title, "Theirs");
    assert.deepEqual(readFileSync(file), theirs);
    assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith(".table")).sort(), ["projects (edited here).table", "projects.table"]);
    assert.equal(await titleIn(join(dir, "projects (edited here).table")), "Nearly lost");
  });
});

test("a file only read is never packed again", async () => {
  await withFile(async ({ file, original }) => {
    const before = statSync(file).mtimeMs;
    await openSingleFile(file);
    await syncedSingleFiles.open(file);
    assert.equal(statSync(file).mtimeMs, before);
    assert.deepEqual(new Uint8Array(readFileSync(file)), original);
  });
});

test("once its edits are let go, a table read before writes nothing more", async () => {
  await withFile(async ({ file, titleIn, view }) => {
    const open = await view();
    writeFileSync(file, await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), meta: { title: "Theirs" } }));
    await assert.rejects(open.save("Mine"), (e: unknown) => e instanceof ChangedElsewhere);
    await discardSingleFileEdits(file);
    await view();
    // The view closing writes what it still held.
    await open.save("Mine");
    assert.notEqual(await titleIn(file), "Mine");
  });
});

test("closed without choosing what becomes of the edits: they're kept as a copy, and the sync has the file as it now is", async () => {
  await withFile(async ({ dir, file, titleIn, view }) => {
    const open = await view();
    const close = showsSingleFile(file);
    writeFileSync(file, await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), meta: { title: "Theirs" } }));
    await assert.rejects(open.save("Mine"), (e: unknown) => e instanceof ChangedElsewhere);
    await assert.rejects(syncedSingleFiles.open(file), /open here/);
    assert.equal(existsSync(join(dir, "projects (edited here).table")), false, "no copy while whoever made them is still being asked");
    const told: string[] = [];
    const stop = onTableSaved((path) => told.push(path));
    close();
    stop();
    assert.deepEqual(told, [file], "the sync is told to look");
    const now = await syncedSingleFiles.open(file);
    assert.equal((await readBundle(nodeFs, now!.dir)).meta.title, "Theirs");
    assert.equal(await titleIn(join(dir, "projects (edited here).table")), "Mine");
    // A last write of the closed view comes too late to undo it.
    await open.save("Mine too");
    assert.notEqual(await titleIn(file), "Mine too");
  });
});

test("an edit tried once into a single file, and erased before it's tried again, doesn't come back", { skip: process.getuid?.() === 0 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-tried-"));
  const home = mkdtempSync(join(tmpdir(), "table-tried-home-"));
  try {
    const file = join(dir, "projects.table");
    writeFileSync(file, await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table"))));
    const library = await openSingleFile(file, [], { home });
    const tasks = join(library.paths[Object.keys(library.bundles)[0]!]!, "tables", "tasks");
    const history = async () => (await readTableArchive(new Uint8Array(readFileSync(file)))).tables.tasks!.history ?? "";
    const before = await history();
    const [gone, stays] = stampEdits([{ op: "insert", row: "tried1", values: { id: "tried1", title: "Marigold" } }, { op: "set", row: "r1", field: "title", to: "Two" }]);
    chmodSync(file, 0o444);
    await assert.rejects(appendHistory(tasks, [gone!, stays!]));
    chmodSync(file, 0o644);
    const { schema } = await readTable(nodeFs, tasks);
    await eraseInFolder(nodeFs, tasks, newErasures(schema, [{ row: "tried1" }], { on: "2027-01-04", reason: "asked" }));
    for (const _ of [1, 2]) await appendHistory(tasks, [gone!, stays!]);
    assert.equal(await history(), before + serializeEditEvents([stays!]));
  } finally {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

/** A file in a workspace, its working folder in this test's own cache, and one cell of it. */
async function inWorkspace(run: (at: { dir: string; file: string; titleIn: (file: string) => Promise<unknown>; type: (title: string) => Promise<void>; folder: string }) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "table-leaving-"));
  const cache = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = join(dir, "cache");
  try {
    const file = join(dir, "projects.table");
    writeFileSync(file, await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table"))));
    const folder = (await syncedSingleFiles.open(file))!.dir;
    const rows = join(folder, "tables", "tasks", "rows", "0001.ndjson");
    const at = existsSync(rows) ? rows : join(folder, "tables", "tasks", "rows.ndjson");
    // Written in the working folder, and the app ended before it was packed.
    const type = async (title: string) => writeFileSync(at, readFileSync(at, "utf8").replace(/"title":"[^"]*"/, `"title":${JSON.stringify(title)}`));
    const titleIn = async (path: string) => (await readTableArchive(new Uint8Array(readFileSync(path)))).tables.tasks!.rows[0]!.title;
    await run({ dir, file, titleIn, type, folder });
  } finally {
    if (cache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = cache;
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a file whose workspace leaves has what was never packed into it saved first, and its working folder goes", async () => {
  await inWorkspace(async ({ dir, file, titleIn, type, folder }) => {
    const before = readFileSync(file);
    assert.equal(await syncedSingleFiles.leave(file), null);
    assert.equal(existsSync(folder), false);
    assert.deepEqual(readFileSync(file), before, "with nothing to save, the file isn't touched");
    await syncedSingleFiles.open(file);
    await type("Typed last");
    assert.equal(await syncedSingleFiles.leave(file), null);
    assert.equal(await titleIn(file), "Typed last");
    assert.equal(existsSync(folder), false);
    assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith(".table")), ["projects.table"]);
  });
});

test("one changed since elsewhere keeps both: what was here is a copy beside it", async () => {
  await inWorkspace(async ({ dir, file, titleIn, type, folder }) => {
    await type("Typed last");
    const other = await readBundle(nodeFs, join(fixtures, "projects.table"));
    other.tables.tasks!.rows[0]!.title = "From elsewhere";
    writeFileSync(file, await bundleToArchive("projects", other));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    const copy = await syncedSingleFiles.leave(file);
    assert.equal(copy, join(dir, "projects (edited here).table"));
    assert.deepEqual([await titleIn(file), await titleIn(copy!)], ["From elsewhere", "Typed last"]);
    assert.equal(existsSync(folder), false);
  });
});

test("open meanwhile, it goes on from what the file holds, and what's typed next is saved into it", async () => {
  await inWorkspace(async ({ dir, file, titleIn, type, folder }) => {
    const hide = showsSingleFile(file);
    try {
      await type("Typed last");
      const other = await readBundle(nodeFs, join(fixtures, "projects.table"));
      other.tables.tasks!.rows[0]!.title = "From elsewhere";
      writeFileSync(file, await bundleToArchive("projects", other));
      utimesSync(file, new Date(), new Date(Date.now() + 5000));
      assert.equal(await syncedSingleFiles.leave(file), join(dir, "projects (edited here).table"));
      assert.equal((await readBundle(nodeFs, folder)).tables.tasks!.rows[0]!.title, "From elsewhere");
      await syncedSingleFiles.edit(file, () => type("Typed after"));
      assert.equal(await titleIn(file), "Typed after");
    } finally {
      hide();
    }
  });
});

test("where neither can be written, nothing goes", { skip: process.getuid?.() === 0 }, async () => {
  await inWorkspace(async ({ dir, file, type, folder }) => {
    await type("Typed last");
    chmodSync(file, 0o444);
    chmodSync(dir, 0o555);
    await assert.rejects(syncedSingleFiles.leave(file));
    assert.match(readFileSync(join(folder, "tables", "tasks", existsSync(join(folder, "tables", "tasks", "rows")) ? "rows/0001.ndjson" : "rows.ndjson"), "utf8"), /Typed last/);
    chmodSync(dir, 0o755);
    chmodSync(file, 0o644);
    assert.equal(await syncedSingleFiles.leave(file), null, "tried again, it's saved");
    assert.equal(existsSync(folder), false);
  });
});

/** This module as an app started again has it: nothing in memory of what was being saved. */
let runs = 0;
const relaunched = () => import(`./singleFile.ts?run=${++runs}`) as Promise<typeof import("./singleFile.ts")>;

/** An app ended between writing an edit in the working folder and packing it. */
async function ended(dir: string, file: string) {
  const work = join(dir, "home", "ab12", "projects.table");
  const stamp = async () => (existsSync(file) ? `${statSync(file).size}:${statSync(file).mtimeMs}` : null);
  await unpackTableFile(nodeFs, new Uint8Array(readFileSync(file)), work, (await stamp())!);
  await markEdits(nodeFs, work, file);
  const bundle = await readBundle(nodeFs, work);
  await writeBundleTo(nodeFs, work, { ...bundle, tables: { ...bundle.tables, tasks: withCell(bundle.tables.tasks!, ROW, "title", "Mine") } } as never);
  const next = await relaunched();
  assert.deepEqual(await next.savesLeft(nodeFs, join(dir, "home")), [{ workDir: work, target: file }], "known when it starts, by the marks alone");
  const pack = next.singleFilePacker(nodeFs, async () => (await stamp())!);
  return { work, next, finish: () => next.finishSave(nodeFs, work, file, { stamp, pack }) };
}

test("a save the app was ended in is finished when it next starts, the file being as it was", async () => {
  await withFile(async ({ dir, file, titleIn }) => {
    const { work, next, finish } = await ended(dir, file);
    assert.equal(await finish(), null);
    assert.equal(await titleIn(file), "Mine");
    assert.equal(await next.saveLeft(nodeFs, work), null);
    assert.deepEqual(await (await relaunched()).savesLeft(nodeFs, join(dir, "home")), [], "and once");
  });
});

test("the file changed elsewhere meanwhile: the edits are never written over, and are in a copy beside it", async () => {
  await withFile(async ({ dir, file, titleIn, original }) => {
    const { work, next, finish } = await ended(dir, file);
    const theirs = await bundleToArchive("projects", { ...(await readBundle(nodeFs, join(fixtures, "projects.table"))), tables: {} } as never).catch(() => original);
    writeFileSync(file, theirs);
    utimesSync(file, 1, 1);
    await assert.rejects(next.unpackTableFile(nodeFs, new Uint8Array(theirs), work, "another"), /never saved/);
    const copy = await finish();
    assert.equal(copy, join(dir, "projects (edited here).table"));
    assert.equal(await titleIn(copy!), "Mine");
    assert.deepEqual(new Uint8Array(readFileSync(file)), new Uint8Array(theirs), "the file as they left it");
    await next.unpackTableFile(nodeFs, new Uint8Array(theirs), work, "another");
  });
});

test("the file gone: the edits are in a copy where it was; its disk gone: they wait for it", async () => {
  await withFile(async ({ dir, file, titleIn }) => {
    const { work, finish, next } = await ended(dir, file);
    rmSync(file);
    const away = await next.finishSave(nodeFs, work, "/Volumes/not here/projects.table", { stamp: async () => null, pack: async () => {} }).catch((e: unknown) => e);
    assert.ok(away instanceof next.OutOfReach);
    assert.equal(await next.saveLeft(nodeFs, work), file, "still to be saved");
    assert.equal(await titleIn((await finish())!), "Mine");
  });
  // Its folder gone with it, as one renamed.
  await withFile(async ({ dir, file, titleIn }) => {
    const { work, next } = await ended(dir, file);
    const copy = await next.finishSave(nodeFs, work, join(dir, "Trip", "Plans", "projects.table"), { stamp: async () => null, pack: async () => {} });
    assert.equal(copy, join(dir, "projects (edited here).table"));
    assert.equal(await titleIn(copy!), "Mine");
  });
});

test("a file renamed, or its folder, with edits it hasn't got: they go with it, and are saved where it is now", async () => {
  for (const itsFolder of [false, true]) {
    await withFile(async ({ dir, file, titleIn, view, original }) => {
      const [from, to] = itsFolder ? [join(dir, "Trip"), join(dir, "Holiday")] : [join(dir, "a.table"), join(dir, "b.table")];
      const [was, now] = itsFolder ? [join(from, "projects.table"), join(to, "projects.table")] : [from, to];
      if (itsFolder) mkdirSync(from);
      writeFileSync(was, original);
      void file;
      void view;
      const library = await openSingleFile(was);
      const key = Object.keys(library.bundles)[0]!;
      const save = (title: string) => saveBundle({ library, tables: { ...library.tables, [`${key}/tasks`]: withCell(library.tables[`${key}/tasks`]!, ROW, "title", title) }, metas: library.bundles, bundle: key, saving: {} });
      chmodSync(was, 0o444);
      await assert.rejects(save("Mine"));
      assert.equal(await syncedSingleFiles.unsaved(was), true);
      const told: unknown[] = [];
      const stop = onTableSaving((path, failed) => told.push([path, failed === null ? null : failed.kept]));
      renameSync(from, to);
      await syncedSingleFiles.moved(from, to);
      assert.deepEqual(told, [[was, null], [now, true]], "still not to be written, and said of the file as it is now");
      assert.equal((await openSingleFile(now)).tables[`${key.replace(/^a$/, "b")}/tasks`]!.rows.find((r) => r.id === ROW)!.title, "Mine");
      // A view that was open on it where it was makes nothing there.
      await save("Late");
      assert.equal(existsSync(was), false);
      chmodSync(now, 0o644);
      renameSync(to, from);
      await syncedSingleFiles.moved(to, from);
      stop();
      assert.equal(await titleIn(was), "Mine");
      assert.equal(await syncedSingleFiles.unsaved(was), false);
      assert.deepEqual(readdirSync(dir, { recursive: true }).filter((name) => String(name).includes("edited here")), []);
    });
  }
});

test("moved by the sync while a view of it saves: the save comes first, nothing is made where it was, and who looked there first hears it come", async () => {
  for (const writable of [true, false]) {
    await withFile(async ({ dir, file, view, titleIn }) => {
      const now = join(dir, "moved.table");
      const open = await view();
      if (!writable) chmodSync(file, 0o444);
      const came: string[] = [];
      const stop = onTableArrived((path) => came.push(path));
      const saved = open.save("Mine").catch(() => {});
      await syncedSingleFiles.move(file, now, async () => {
        if (writable) assert.equal(await titleIn(file), "Mine", "saved before it's moved");
        renameSync(file, now);
      });
      await saved;
      stop();
      assert.deepEqual(came, [now]);
      assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".table")), ["moved.table"]);
      if (!writable) {
        assert.equal(await syncedSingleFiles.unsaved(now), true);
        chmodSync(now, 0o644);
        // Opened there: shown, and saved when tried again.
        const library = await openSingleFile(now);
        await packSingleFile(Object.values(library.paths)[0]!);
      }
      assert.equal(await titleIn(now), "Mine");
      assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".table")), ["moved.table"]);
    });
  }
});

test("a file put in the Trash by whoever edited it, or its folder: nothing is made of the edits later", async () => {
  for (const itsFolder of [false, true]) {
    await withFile(async ({ dir, file }) => {
      const { next } = await ended(dir, file);
      await next.forgetEditsIn(nodeFs, join(dir, "home"), `${file}x`);
      assert.equal((await next.savesLeft(nodeFs, join(dir, "home"))).length, 1);
      await next.forgetEditsIn(nodeFs, join(dir, "home"), itsFolder ? dir : file);
      assert.deepEqual(await next.savesLeft(nodeFs, join(dir, "home")), []);
    });
  }
});

test("ended once they were packed, before that was noted: nothing is made of it", async () => {
  await withFile(async ({ dir, file }) => {
    const { work, next, finish } = await ended(dir, file);
    await next.packTableFile(nodeFs, work, file);
    utimesSync(file, 1, 1);
    assert.equal(await finish(), null);
    assert.deepEqual(readdirSync(dir).filter((name) => name.includes("edited here")), []);
    assert.equal(await next.unpackedFrom(nodeFs, work, `${statSync(file).size}:${statSync(file).mtimeMs}`), true);
  });
});

test("an edit made while the last is being packed is still to be saved", async () => {
  await withFile(async ({ dir, file }) => {
    const work = join(dir, "home", "ab12", "projects.table");
    await unpackTableFile(nodeFs, new Uint8Array(readFileSync(file)), work, "s");
    await markEdits(nodeFs, work, file);
    const pack = singleFilePacker(nodeFs, () => "s", () => ({ ...nodeFs, replace: async (path, bytes) => (await markEdits(nodeFs, work, file), await nodeFs.replace!(path, bytes)) }));
    await pack(work, file);
    assert.equal((await savesLeft(nodeFs, join(dir, "home"))).length, 0, "this run's own");
    assert.equal((await (await relaunched()).savesLeft(nodeFs, join(dir, "home"))).length, 1);
    await singleFilePacker(nodeFs, () => "s")(work, file);
    assert.equal((await (await relaunched()).savesLeft(nodeFs, join(dir, "home"))).length, 0);
    assert.equal(await saveLeft(nodeFs, work), null);
    assert.equal(await unpackedFrom(nodeFs, work, "s"), true);
  });
});

test("an app on Linux finishes them all as it starts again, says what it kept in a copy, and asks nothing in the run they were made in", async () => {
  await withFile(async ({ file, titleIn, view, original }) => {
    const open = await view();
    chmodSync(file, 0o444);
    await assert.rejects(open.save("Mine"));
    chmodSync(file, 0o644);
    writeFileSync(file, original);
    utimesSync(file, 1, 1);
    const told: unknown[] = [];
    const stop = onTableSaving((...all) => told.push(all));
    await finishLastSaves();
    stop();
    assert.deepEqual(told, [], "somebody is being asked about these");
    const start = `import { finishLastSaves, onTableSaving } from ${JSON.stringify(new URL("./node.ts", import.meta.url).href)};
      onTableSaving((path, failed, copy) => console.log(JSON.stringify([path, failed, copy])));
      await finishLastSaves();`;
    const flags = process.execArgv.filter((a) => !a.startsWith("--test"));
    const said = execFileSync(process.execPath, [...flags, "--input-type=module", "-e", start], { encoding: "utf8" });
    const copy = file.replace(".table", " (edited here).table");
    assert.deepEqual(JSON.parse(said), [file, null, copy]);
    assert.equal(await titleIn(copy), "Mine");
    assert.notEqual(await titleIn(file), "Mine");
  });
});
