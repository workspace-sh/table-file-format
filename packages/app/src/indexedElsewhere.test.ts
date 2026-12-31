// A large table, read through its index, left open while it's changed on another device: on iPhone and the Mac, whose
// index is of a folder of the app's own, and on Linux, whose index is beside the file. What's told is in the table
// where it stands, and what's saved here since has it too.
import "./testing/web.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, useRef } from "react";

import { AFTER_ERASING, applyChanges, buildIndex, diffBundle, eraseRows, indexKey, withoutErased, queryIndex, storedCellsText, storedRowLines, type BundleChange, type CellFormula, type ParsedBundle, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { openNodeDatabase } from "@workspace.sh/table-core/sqlite-node";

import { initialAppState, tableApp } from "./appState.ts";
import { changesElsewhere } from "./changesElsewhere.ts";
import { embedFilesWith, embedIn, heardFrom, type EmbeddedTableFiles, type EmbedShown } from "./embed.ts";
import { takeInChanges, type IndexEdit, type RowChange } from "./indexed.ts";
import { inTurnAt } from "./heldFiles.ts";
import { createIndexHost } from "./indexHost.ts";
import { readLargeTableFile } from "./largeDocument.ts";
import { loadLibrary, stampNow } from "./node.ts";
import { openIndexHost } from "./nodeIndex.ts";
import { FILES_CHANGED, NOT_TAKEN_IN } from "./remoteRows.ts";
import { useEmbeddedTable } from "./react.ts";
import { bundleToArchive } from "./tableFiles.ts";
import { renderHook, settleUntil } from "./testing/hook.ts";
import { platformIn } from "./testing/indexPlatform.ts";
import { useIndexedTables, type IndexedTablesDatabase } from "./useIndexedTables.ts";

// Each of its rows files is over 1 MB, from where an archive's are read lazily.
const LONG = "x".repeat(800);
const N = 3000;
const table = (n = N, long = LONG): ParsedTable => ({
  path: "",
  schema: { fields: [{ id: "f1", name: "title", type: "string" }, { id: "f2", name: "town", type: "string" }, { id: "f3", name: "n", type: "number" }] },
  rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: `Row ${i} ${long}`, n: i, ...(i === 7 ? { town: "Bath" } : {}) })),
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
});

/** In two rows files: a save writes again only those holding what changed. */
const halves = (n: number) => [0, 1].map((k) => ({ name: `000${k + 1}.ndjson`, ids: Array.from({ length: n / 2 }, (_, i) => `r${i + (k * n) / 2}`) }));

interface Place {
  /** How long the index takes over a change made elsewhere. */
  slowly: { ms: number; fails?: boolean; buildFails?: boolean; readAgain: number; builds: number };
  shown: EmbedShown;
  open: (bundle: string) => IndexedTablesDatabase;
  files: EmbeddedTableFiles;
  /** Changed on another device, and told, as core's sync does: in the file first. */
  elsewhere: (change: (t: ParsedTable) => Partial<ParsedTable>, at?: string) => Promise<void>;
  /** The same, in the file already, and still to be told. */
  prepare: (change: (t: ParsedTable) => Partial<ParsedTable>, at?: string) => Promise<() => void>;
  /** The table's rows as they're saved: in the file on Linux, in the app's own folder for it on a device. */
  saved: () => Promise<Row[]>;
}

/** The file, and the table in it as this app opened it. */
async function place(t: { after: (f: () => void) => void }, kind: "device" | "beside", n = N, long = LONG): Promise<Place> {
  const dir = mkdtempSync(join(tmpdir(), "indexed-elsewhere-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "big.table");
  await writeBundleTo(nodeFs, path, { path, meta: { tables: ["t"] }, tables: { t: { ...table(n, long), rowFiles: halves(n) } } } as ParsedBundle);
  const changes = changesElsewhere();
  let now = await readBundle(nodeFs, path);
  const prepare: Place["prepare"] = async (change, at) => {
    // In the table's turn, as a sync writes it: from the file as it is, with what was saved here since.
    const made = await inTurnAt(path, async () => {
      now = kind === "beside" ? await readBundle(nodeFs, path) : now;
      const made = diffBundle(now, { ...now, tables: { t: { ...now.tables.t!, ...change(now.tables.t!) } } });
      now = applyChanges(now, made as BundleChange[]);
      if (kind === "beside") await writeBundleTo(nodeFs, path, now);
      return made;
    });
    const then = kind === "beside" ? stampNow(path) : at;
    return () => changes.tell(path, made, at === "not said" ? undefined : then);
  };
  const elsewhere: Place["elsewhere"] = async (change, at) => {
    const tell = await prepare(change, at);
    await act(async () => tell());
  };
  const slowly: Place["slowly"] = { ms: 0, readAgain: 0, builds: 0 };
  const slow = (db: IndexedTablesDatabase): IndexedTablesDatabase => ({
    ...db,
    rows: async (request) => {
      if (request.ask === "elsewhere" && slowly.ms > 0) await new Promise((done) => setTimeout(done, slowly.ms));
      if (request.ask === "elsewhere" && slowly.fails) throw new Error("The index couldn't be changed");
      return db.rows(request);
    },
    build: async (...given) => {
      if (slowly.buildFails) throw new Error("The disk is full");
      slowly.builds++;
      return db.build(...given);
    },
  });
  const as = (read: ReturnType<typeof embedIn>) => heardFrom(read, changes, 0, path) as EmbedShown;
  if (kind === "beside") {
    const library = await loadLibrary([path], [], { indexedFrom: 1000 });
    const host = openIndexHost(path);
    t.after(() => void host.close());
    const dirOf = (name: string) => join(path, "tables", name);
    const db: IndexedTablesDatabase = {
      ...host,
      ofTheFile: true,
      ensure: (name, _s, p) => host.ensure(name, dirOf(name), p),
      build: (name, _s, p) => host.build(name, dirOf(name), p),
      save: (name, _s, rows, omit, whole) => host.save(name, dirOf(name), rows, omit, whole),
      heldRows: () => null,
      close: async () => {},
    };
    return { shown: as(embedIn(library, { extra: {} }, "big.table", { readsIndex: true })), slowly, open: () => slow(db), files: embedFilesWith(nodeFs), elsewhere, prepare, saved: async () => (await readBundle(nodeFs, path)).tables.t!.rows };
  }
  const host = createIndexHost(platformIn(dir));
  const read = (await readLargeTableFile(await bundleToArchive("big", now), "big.table", { bundleDir: host.bundleDir, openZip: (bytes, taken) => host.openZip(bytes, taken, 1000) }))!;
  t.after(() => void host.removeAllFolders());
  return { shown: as(read.read), slowly, open: (bundle) => slow(host.openIndexDatabase(bundle)), files: embedFilesWith(nodeFs), elsewhere, prepare, saved: async () => (await readBundle(nodeFs, read.folder)).tables.t!.rows };
}

/** The table on screen, as each app's view of it has it. */
async function drawn(at: Place) {
  const told: string[] = [];
  const h = await renderHook(() => {
    const save = { current: async (_: Record<string, ParsedTable>): Promise<unknown> => false };
    const held = useHeld(save);
    const files: EmbeddedTableFiles = {
      ...at.files,
      write: async (asked) => {
        await at.files.write(asked);
        await held.current.current(asked.tables);
      },
    };
    const table = useEmbeddedTable(at.shown, files);
    const indexed = useIndexedTables({ state: table.state, dispatch: table.dispatch, view: table.derived.shown.view, tell: (heading, body) => void told.push(`${heading}: ${body ?? ""}`), openIndexDatabase: at.open, readAgain: () => void at.slowly.readAgain++ });
    held.current.current = indexed.save;
    return { ...table, indexed };
  }, undefined);
  await settleUntil(() => h.current().indexed.source !== undefined, 10_000);
  assert.ok(h.current().indexed.source, "its rows are there");
  const rows = (from = 0, to = 10) => (h.current().indexed.source?.rows(from, to) ?? Promise.resolve([])) as Promise<Row[]>;
  /** The rows on screen, once `want` of them holds. */
  const until = async (want: (rows: Row[]) => boolean, from?: number, to?: number, every = 20): Promise<Row[]> => {
    const by = Date.now() + 5000;
    for (;;) {
      const now = await rows(from, to);
      if (want(now) || Date.now() > by) return now;
      await act(async () => void (await new Promise((r) => setTimeout(r, every))));
    }
  };
  /** Until every edit here is made and in the files, and everything told is taken in. */
  const still = async () => {
    const quiet = () => ((s) => s.indexWork.length + s.indexNews.length + s.dirty.length === 0 && h.current().saving.kind === "saved")(h.current().state);
    await settleUntil(quiet, 10_000);
    assert.ok(quiet(), "still");
  };
  return { h, told, rows, until, still };
}
const useHeld = <T,>(first: T) => useRef(first);

/** What the index holds, in file order: its rows as they're stored, their cells' own lines and its count. */
async function held(db: ReturnType<typeof openNodeDatabase>, t: ParsedTable) {
  const rows: Row[] = [];
  for await (const batch of storedRowLines(db, { name: "t", schema: t.schema })) for (const { line } of batch) rows.push(JSON.parse(line) as Row);
  return { rows, cells: await storedCellsText(db, { name: "t", schema: t.schema }), count: (await queryIndex(db, { name: "t", schema: t.schema }))!.count };
}

test("taken into an index, changes to rows come to what they come to in memory", async (t) => {
  let seed = 7;
  const random = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
  for (let go = 0; go < 600; go++) {
    const db = openNodeDatabase(":memory:");
    const n = random(12);
    let now: ParsedTable = { ...table(n), bodies: {} };
    now = { ...now, rows: now.rows.map((r) => ({ ...r, title: `Row ${r.id}` })) };
    await buildIndex(db, { name: "t", schema: now.schema, rows: now.rows, key: "made" });
    let next = n;
    let named_ = 0;
    const erased: string[] = [];
    const erasuresOf = (said: ParsedTable["erased"]) => [...(said ?? []).map((e) => e.id), ...erased];
    for (let step = 0; step < 8; step++) {
      const ids = now.rows.map((r) => r.id);
      const any = () => (ids.length > 0 && random(8) > 0 ? ids[random(ids.length)]! : random(2) ? "nobody" : null);
      const some = Array.from({ length: 1 + random(6) }, (): RowChange => {
        const row = any() ?? "nobody";
        const change = `c${++named_}`;
        // Of a field erased before, or in this set, an edit that names the erasure stands, and one that doesn't is dropped.
        const after: { after?: string[] } = random(2) ? {} : { after: erasuresOf(now.erased) };
        switch (random(7)) {
          case 6: {
            const id = `e${named_}`;
            erased.push(id);
            return { op: "erase", table: "t", erasure: { id, row, ...(random(3) ? { field: random(2) ? "f1" : "f3" } : {}), on: "2026-12-31", reason: "request" } };
          }
          case 0: {
            const id = `n${next++}`;
            ids.push(id);
            return { op: "insert", table: "t", row: id, values: { id, title: `New ${id}` }, after: any(), ...(random(3) ? {} : { page: `Page of ${id}\n` }), ...(random(4) ? {} : { cells: [{ id, field: "n", expr: "(+ 1 2)" }] }) };
          }
          case 1:
            return { op: "delete", table: "t", row, change };
          case 2:
            return { op: "move", table: "t", row, after: any() };
          case 3:
            return { op: "page", table: "t", row, change, ...(random(3) ? { to: `Page ${next++}\n` } : {}) };
          case 4:
            return { op: "cell", table: "t", row, field: "n", change, ...after, ...(random(3) ? { to: { id: row, field: "n", ...(after.after?.length ? { [AFTER_ERASING]: [...new Set(after.after)].sort() } : {}), ...(random(2) ? { expr: `(+ 1 ${random(9)})` } : { note: `Note ${next++}` }) } } : {}) };
          default:
            return { op: "set", table: "t", row, field: random(2) ? "town" : "title", change, ...after, ...(random(4) ? { to: `Town ${random(99)}` } : {}) };
        }
      });
      // A cell given a formula has no value of its own: a diff says both.
      const changes = some.flatMap((c): RowChange[] => (c.op === "cell" && c.to?.expr !== undefined ? [{ op: "set", table: "t", row: c.row, field: "n", change: c.change, ...(c.after ? { after: c.after } : {}) }, c] : [c]));
      const made = (await takeInChanges(db, "t", now, changes))!;
      const pages = { ...now.bodies };
      for (const [id, page] of Object.entries(made.pages)) if (page === null) delete pages[id]; else pages[id] = page;
      now = applyChanges({ path: "", meta: {}, tables: { t: now } }, changes).tables.t!;
      const { changed: _, ...afresh } = now;
      now = afresh;
      const what = `${go}.${step}: ${JSON.stringify(changes)}`;
      const got = await held(db, now);
      assert.deepEqual(got.rows, now.rows, what);
      assert.deepEqual([got.count, made.count], [now.rows.length, now.rows.length], what);
      const byRow = (cells: CellFormula[]) => [...cells].sort((x, y) => (x.id < y.id ? -1 : 1));
      assert.deepEqual(byRow(got.cells.split("\n").filter(Boolean).map((l) => JSON.parse(l) as CellFormula)), byRow(now.cells ?? []), what);
      const named = (bodies: Record<string, string>) => Object.fromEntries(Object.entries(bodies).filter(([id]) => now.rows.some((r) => r.id === id)));
      assert.deepEqual(named(pages), named(now.bodies ?? {}), what);
      assert.equal(await indexKey(db, "t"), "made", "whether its files have it isn't for this to say");
    }
    db.close();
  }
  t.diagnostic("600 tables, 8 sets each");
});

const change = (id: string, to: object) => ({ rows }: ParsedTable) => ({ rows: rows.map((r) => (r.id === id ? { ...r, ...to } : r)) });

for (const kind of ["device", "beside"] as const) {
  test(`${kind}: a row changed, added, moved and deleted on another device are, where the table stands`, async (t) => {
    const at = await place(t, kind);
    const { h, until, told } = await drawn(at);
    // The rows on screen, as the list read them.
    await act(async () => void (await h.current().indexed.source!.rows(1000, 1040)));
    await at.elsewhere(change("r1003", { title: "Changed", town: "Oslo" }));
    await until((rows) => rows[3]!["title"] === "Changed", 1000, 1040);
    const now = h.current().indexed.source!;
    assert.deepEqual((await now.rows(1003, 1004))[0], { id: "r1003", title: "Changed", town: "Oslo", n: 1003 });
    // Its next snapshot came with what is on screen: nothing blanks, and the list stays where it is.
    assert.equal(now.peek!(1000, 1040)?.length, 40);
    await at.elsewhere(({ rows }) => ({ rows: [...rows.slice(0, 1005), { id: "new", title: "Added" }, ...rows.slice(1005)] }));
    await until((rows) => rows[5]!["title"] === "Added", 1000, 1040);
    await at.elsewhere(({ rows }) => ({ rows: [rows[N]!, ...rows.slice(0, N)].filter((r) => r.id !== "r1004") }));
    await until((rows) => rows[5]!["title"] === "Added" && rows[4]!.id === "r1003", 1000, 1040);
    assert.deepEqual((await h.current().indexed.source!.ids(0, 2)), [`r${N - 1}`, "r0"]);
    assert.equal(h.current().indexed.source!.count, N);
    assert.deepEqual(h.current().state.dirty, [], "none of it is this device's to write");
    assert.deepEqual([h.current().state.indexNews, told], [[], []]);
    await h.unmount();
  });

  test(`${kind}: an edit made here is saved with what was changed elsewhere, before it or since, never over it`, async (t) => {
    const at = await place(t, kind);
    const { h, still } = await drawn(at);
    await at.elsewhere(change("r1", { title: "Changed" }));
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    // And one told at once with it, before the table can draw again: both taken.
    await still();
    const tell = await at.prepare(change("r1", { town: "Oslo" }));
    await act(async () => {
      tell();
      h.current().dispatch({ type: "updateRow", rowId: "r3", field: "town", value: "Bergen" });
    });
    await still();
    await act(async () => void (await h.current().flush()));
    const saved = await at.saved();
    assert.deepEqual([saved[1]!["title"], saved[1]!["town"], saved[2]!["title"], saved[3]!["town"]], ["Changed", "Oslo", "Mine", "Bergen"]);
    assert.equal(saved.length, N);
    // Taking the last one back takes back that alone.
    await act(async () => h.current().dispatch({ type: "undo" }));
    await still();
    const back = await at.saved();
    assert.deepEqual([back[1]!["title"], back[1]!["town"], back[2]!["title"], back[3]!["town"]], ["Changed", "Oslo", "Mine", undefined]);
    await h.unmount();
  });

  test(`${kind}: told while a save is under way, it's in what is written`, async (t) => {
    const at = await place(t, kind);
    const { h, still } = await drawn(at);
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    for (let i = 0; i < 6; i++) {
      await still();
      const tell = await at.prepare(change("r1", { title: `Changed ${i}` }));
      await act(async () => {
        h.current().dispatch({ type: "updateRow", rowId: "r2", field: "n", value: -i });
        const flushed = h.current().flush();
        await new Promise((r) => setTimeout(r, i));
        tell();
        await flushed;
      });
    }
    await still();
    await act(async () => void (await h.current().flush()));
    const saved = await at.saved();
    assert.deepEqual([saved[1]!["title"], saved[2]!["title"], saved[2]!["n"]], ["Changed 5", "Mine", -5]);
    await h.unmount();
  });

  test(`${kind}: saved while what was told is still on its way into the index, it waits for that`, async (t) => {
    const at = await place(t, kind);
    const { h, still } = await drawn(at);
    at.slowly.ms = 60;
    await at.elsewhere(change("r1", { title: "Changed" }));
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    await still();
    const saved = await at.saved();
    assert.deepEqual([saved[1]!["title"], saved[2]!["title"]], ["Changed", "Mine"]);
    await h.unmount();
  });

  test(`${kind}: what's erased elsewhere goes from the table on screen, and from the app's own folder at the next save, with nothing to undo it`, async (t) => {
    const at = await place(t, kind);
    const { h, until, still } = await drawn(at);
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r3", field: "title", value: "Mine" }));
    await still();
    const erase = eraseRows(table(), [{ row: "r1" }, { row: "r2", field: "title" }], { on: "2026-12-31", reason: "asked" }).erased!;
    await at.elsewhere(({ rows, schema }) => withoutErased({ ...table(2), schema, rows, erased: erase }));
    const rows = await until((now) => now[1]?.id === "r2" && now[1]["title"] === undefined);
    assert.deepEqual([rows[1]!.id, rows[1]!["title"], rows[2]!["title"]], ["r2", undefined, "Mine"]);
    assert.equal(h.current().state.tables[at.shown.key]!.erased?.length, 2, "and the table says so, for what's written of it from here");
    await still();
    await act(async () => void (await h.current().flush()));
    const saved = await at.saved();
    assert.deepEqual([saved.length, saved.some((r) => r.id === "r1"), saved[1]!["title"], saved[2]!["title"]], [N - 1, false, undefined, "Mine"]);
    await h.unmount();
  });

  test(`${kind}: an edit made as the table is left, never drawn, is saved`, async (t) => {
    const at = await place(t, kind);
    const { h, still } = await drawn(at);
    await still();
    const { dispatch } = h.current();
    await act(async () => {
      dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Typed" });
      void h.unmount();
    });
    for (let i = 0; i < 100 && (await at.saved())[2]!["title"] !== "Typed"; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await at.saved())[2]!["title"], "Typed");
  });

  test(`${kind}: a view, a page and a field changed elsewhere are too`, async (t) => {
    const at = await place(t, kind);
    const { h, until, still } = await drawn(at);
    await at.elsewhere(({ views }) => ({ views: [{ ...views[0]!, name: "Everything", sort: [{ field: "n", direction: "desc" }] }], bodies: { r1: "A page.\n" } }));
    await until((rows) => rows[0]!.id === `r${N - 1}`);
    assert.equal(h.current().derived.view.name, "Everything");
    assert.equal(h.current().state.tables[at.shown.key]!.bodies?.["r1"], "A page.\n");
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    await still();
    await at.elsewhere(({ schema, rows }) => ({ schema: { fields: [schema.fields[0]!, { id: "f4", name: "note", type: "string" }, schema.fields[2]!] }, rows: rows.map(({ town: _, ...r }) => (r.id === `r${N - 1}` ? { ...r, note: "New field" } : r) as Row) }));
    assert.equal((await until((rows) => rows[0]?.["note"] === "New field"))[0]!["note"], "New field");
    await still();
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: `r${N - 2}`, field: "note", value: "Also mine" }));
    await still();
    await act(async () => void (await h.current().flush()));
    const saved = await at.saved();
    assert.deepEqual([saved[2]!["title"], saved[N - 2]!["note"], saved[N - 1]!["note"]], ["Mine", "Also mine", "New field"]);
    assert.ok(saved.every((r) => !("town" in r)), "a field removed there is left out of every row");
    await h.unmount();
  });
}

test("told before its rows are in the index, they're taken in once they are", async (t) => {
  for (const kind of ["device", "beside"] as const) {
    const at = await place(t, kind);
    await at.elsewhere(change("r5", { title: "Changed" }));
    const { h, until, still } = await drawn(at);
    assert.equal((await until((rows) => rows[5]!["title"] === "Changed"))[5]!["title"], "Changed", kind);
    await h.unmount();
  }
});

test("a single file's folder says what the file was when the last change it holds was made", async (t) => {
  const at = await place(t, "device");
  const { h, still } = await drawn(at);
  const bundle = at.shown.key.split("/")[0]!;
  await at.elsewhere(change("r1", { title: "Changed" }), "as of the first");
  await settleUntil(() => h.current().state.indexNews.length === 0, 5000);
  assert.equal(h.current().indexed.takenAt(bundle), undefined, "its folder hasn't it yet");
  // Something else of it saved: the folder is about to be packed, so its rows go too.
  await act(async () => h.current().dispatch({ type: "updateView", patch: { name: "Renamed" } }));
  await still();
  assert.equal(h.current().indexed.takenAt(bundle), "as of the first");
  assert.equal(h.current().indexed.takenAt(bundle), undefined, "and once: a pack since is its own");
  assert.equal((await at.saved())[1]!["title"], "Changed");
  await h.unmount();
});

test("something else of a single file saved while what was told is on its way in, its folder waits for that too", async (t) => {
  const at = await place(t, "device");
  const { h, still } = await drawn(at);
  at.slowly.ms = 60;
  await at.elsewhere(change("r1", { title: "Changed" }), "as of it");
  await act(async () => h.current().dispatch({ type: "updateView", patch: { name: "Renamed" } }));
  let packed: string | undefined;
  await act(async () => void (packed = await h.current().flush().then(() => h.current().indexed.takenAt(h.current().state.active.split("/")[0]!))));
  await still();
  assert.equal(packed ?? h.current().indexed.takenAt(h.current().state.active.split("/")[0]!), "as of it");
  assert.equal((await at.saved())[1]!["title"], "Changed");
  await h.unmount();
});

test("one that can't be taken in is read again instead: beside the file, the index; on a device, the file", async (t) => {
  for (const kind of ["device", "beside"] as const) {
    const at = await place(t, kind);
    const { h, until } = await drawn(at);
    at.slowly.fails = true;
    await at.elsewhere(change("r1", { title: "Changed" }));
    if (kind === "beside") assert.equal((await until((rows) => rows[1]?.["title"] === "Changed"))[1]!["title"], "Changed");
    await settleUntil(() => h.current().state.indexNews.length === 0, 5000);
    assert.equal(at.slowly.readAgain, kind === "device" ? 1 : 0, kind);
    await h.unmount();
  }
});

const has = async (at: Place, want: Record<string, Record<string, unknown>>) => {
  const saved = await at.saved();
  assert.equal(saved.length, N);
  for (const [id, values] of Object.entries(want)) {
    const row = saved.find((r) => r.id === id)!;
    assert.deepEqual(Object.fromEntries(Object.keys(values).map((k) => [k, row[k]])), values, id);
  }
};

test("beside the file: one written just before a save, and told only after it began, is in what's saved with the edits made here", async (t) => {
  for (const [how, tells] of [["told", 1], ["never told", 0], ["told without what its files were", 2]] as const) {
    const at = await place(t, "beside");
    const { h, still, until } = await drawn(at);
    await still();
    const builds = at.slowly.builds;
    const tell = await at.prepare(change("r1", { title: "Changed" }), tells === 2 ? "not said" : undefined);
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    // Not in one act, which draws nothing until it's over: the save waits to hear.
    let saved: Promise<unknown> = Promise.resolve();
    await act(async () => void (saved = h.current().flush()));
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    if (tells) await act(async () => tell());
    await act(async () => void (await saved));
    await still();
    await until((now) => now[1]?.["title"] === "Changed" && now[2]?.["title"] === "Mine");
    await has(at, { r1: { title: "Changed" }, r2: { title: "Mine" } });
    // Taken in where the table stands when it's told; the index made again when it isn't.
    assert.equal(at.slowly.builds - builds, tells === 1 ? 0 : 1, how);
    await h.unmount();
  }
});

test("beside the file: told before the index was made again and drawn after, it doesn't take back the edit made to it", async (t) => {
  const at = await place(t, "beside");
  const { h, still, rows } = await drawn(at);
  await still();
  const tell = await at.prepare(change("r2", { title: "Changed" }));
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
  // All in one act: told, and not drawn until the index has been made again, with the edit, and saved.
  await act(async () => {
    const saved = h.current().flush();
    setTimeout(tell, 30);
    await saved;
  });
  await still();
  await has(at, { r2: { title: "Mine" } });
  assert.equal((await rows())[2]!["title"], "Mine", "the table on screen is as its file is");
  await h.unmount();
});

test("beside the file: written twice, and told of the first alone, the second isn't taken for it", async (t) => {
  const at = await place(t, "beside");
  const { h, still } = await drawn(at);
  await still();
  const first = await at.prepare(change("r1", { title: "Changed" }));
  // As a sync tells it: with how its files were then.
  const second = await at.prepare(change("r3", { town: "Oslo" }));
  await act(async () => first());
  await settleUntil(() => h.current().state.indexNews.length === 0, 5000);
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
  let saved: Promise<unknown> = Promise.resolve();
  await act(async () => void (saved = h.current().flush()));
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
  await act(async () => second());
  await act(async () => void (await saved));
  await still();
  await has(at, { r1: { title: "Changed" }, r2: { title: "Mine" }, r3: { town: "Oslo" } });
  await h.unmount();
});

test("beside the file: written while a save reads its rows, just as they're to go over it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "indexed-elsewhere-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "big.table");
  await writeBundleTo(nodeFs, path, { path, meta: { tables: ["t"] }, tables: { t: table() } } as ParsedBundle);
  const at = join(path, "tables", "t");
  const { schema } = table(2);
  let reads = 0;
  let write: (() => Promise<void>) | undefined;
  const host = openIndexHost(path, {
    saveBatch: 500,
    turn: async (run) => {
      if (write && ++reads === 4) {
        const now = write;
        write = undefined;
        await now();
      }
      return run();
    },
  });
  // Of a whole second, as some file systems keep it.
  utimesSync(join(at, "rows", "0001.ndjson"), 1_700_000_000, 1_700_000_000);
  await host.ensure("t", at);
  await host.rows({ ask: "edits", name: "t", table: { schema }, edits: [{ kind: "cell", rowId: "r2", field: "title", value: "Mine" }] });
  // Its size and its time as they were: only that it's another file says so.
  write = async () => {
    const file = join(at, "rows", "0001.ndjson");
    const now = readFileSync(file, "utf8").replace('"Row 1 x', '"Raw 1 x');
    writeFileSync(`${file}.new`, now);
    utimesSync(`${file}.new`, 1_700_000_000, 1_700_000_000);
    renameSync(`${file}.new`, file);
  };
  await assert.rejects(host.save("t", at, true), new RegExp(FILES_CHANGED));
  const saved = async () => (await readBundle(nodeFs, path)).tables.t!.rows;
  assert.match(String((await saved())[1]!["title"]), /^Raw 1/);
  await assert.rejects(host.save("t", at, false), new RegExp(FILES_CHANGED), "nor is the index said to be what they are");
  assert.deepEqual(readdirSync(join(at, "rows")).filter((n) => n.endsWith(".tmp")), []);
  await host.build("t", at);
  assert.equal(await host.save("t", at, true), true);
  const rows = await saved();
  assert.match(String(rows[1]!["title"]), /^Raw 1/);
  assert.equal(rows[2]!["title"], "Mine");
  // And its own save isn't taken for somebody else's.
  await host.rows({ ask: "edits", name: "t", table: { schema }, edits: [{ kind: "cell", rowId: "r3", field: "title", value: "Mine too" }] });
  assert.equal(await host.save("t", at, true), true);
  await host.close();
});

test("beside the file: a change that can't be taken in is read with the index made again, and the edits made here before it and after are in what's saved", async (t) => {
  const at = await place(t, "beside");
  const { h, until, still, told } = await drawn(at);
  await still();
  at.slowly.fails = true;
  const tell = await at.prepare(change("r1", { title: "Changed" }));
  // One made here just before, in the index and not in the file yet.
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
  await act(async () => tell());
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r3", field: "town", value: "Bergen" }));
  const rows = await until((now) => now[1]?.["title"] === "Changed" && now[2]?.["title"] === "Mine" && now[3]?.["town"] === "Bergen");
  assert.deepEqual([rows[1]!["title"], rows[2]!["title"], rows[3]!["town"]], ["Changed", "Mine", "Bergen"]);
  await still();
  await has(at, { r1: { title: "Changed" }, r2: { title: "Mine" }, r3: { town: "Bergen" } });
  assert.deepEqual(told, []);
  await h.unmount();
});

test("beside the file: when the index can't be made again either, nothing is saved from it, the edits made here are kept, and both are in the file once it can be", async (t) => {
  for (const before of [false, true]) {
    const at = await place(t, "beside");
    const { h, until, still, told } = await drawn(at);
    await still();
    [at.slowly.fails, at.slowly.buildFails] = [true, true];
    const tell = await at.prepare(change("r1", { title: "Changed" }));
    if (before) await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
    await act(async () => tell());
    await settleUntil(() => told.length > 0, 5000);
    assert.match(told[0]!, /made elsewhere: The disk is full/);
    await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r3", field: "town", value: "Bergen" }));
    const failed = () => h.current().saving.kind === "failed";
    await settleUntil(failed, 5000);
    const saving = h.current().saving;
    assert.match(saving.kind === "failed" ? saving.message : "", /“t” was changed somewhere else.*Your edits are kept/);
    // Tried again, and still not: the other device's change stays in the file, and the edits here.
    await act(async () => void (await h.current().flush()));
    assert.ok(failed());
    await has(at, { r1: { title: "Changed" } });
    assert.equal(h.current().state.indexWork.at(-1)?.rowId, "r3");
    // Something else told meanwhile is with it.
    await at.elsewhere(change("r4", { title: "Changed too" }));
    [at.slowly.fails, at.slowly.buildFails] = [false, false];
    await act(async () => void (await h.current().flush()));
    await until((now) => now[3]?.["town"] === "Bergen");
    await still();
    await has(at, { r1: { title: "Changed" }, r3: { town: "Bergen" }, r4: { title: "Changed too" }, ...(before ? { r2: { title: "Mine" } } : {}) });
    assert.deepEqual(h.current().state.indexNews, []);
    await h.unmount();
  }
});

test("on a device, a folder without a change its file has is never said to have it, whatever is told after: the edits made here are in the folder, and packing it is refused", async (t) => {
  const at = await place(t, "device");
  const { h, still } = await drawn(at);
  const bundle = at.shown.key.split("/")[0]!;
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r2", field: "title", value: "Mine" }));
  at.slowly.fails = true;
  await at.elsewhere(change("r1", { title: "Changed" }), "as of the first");
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r3", field: "town", value: "Bergen" }));
  await still();
  at.slowly.fails = false;
  await at.elsewhere(change("r4", { title: "Changed too" }), "as of the second");
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "r5", field: "town", value: "Oslo" }));
  await still();
  await has(at, { r2: { title: "Mine" }, r3: { town: "Bergen" }, r4: { title: "Changed too" }, r5: { town: "Oslo" } });
  assert.equal(h.current().indexed.takenAt(bundle), undefined);
  await h.unmount();
});

test("what's erased elsewhere goes from a device's own folder though its index couldn't take it in", async (t) => {
  const at = await place(t, "device");
  const { h, still, rows } = await drawn(at);
  at.slowly.fails = true;
  await at.elsewhere(({ rows, schema }) => withoutErased({ ...table(2), schema, rows, erased: eraseRows(table(), [{ row: "r1" }, { row: "r2", field: "title" }], { on: "2026-12-31", reason: "asked" }).erased! }), "as of it");
  await still();
  const saved = await at.saved();
  assert.deepEqual([saved.length, saved[1]!.id, saved[1]!["title"]], [N - 1, "r2", undefined]);
  // And from the table on screen, whose rows are the index's.
  const shown = await rows();
  assert.deepEqual([shown[1]!.id, shown[1]!["title"]], ["r2", undefined]);
  assert.equal(h.current().indexed.takenAt(at.shown.key.split("/")[0]!), undefined);
  await h.unmount();
});

test("an index of its files that fails, whichever view of it finds out, writes nothing until it's made again; then it has their rows and every edit made since they were written", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "indexed-elsewhere-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "big.table");
  await writeBundleTo(nodeFs, path, { path, meta: { tables: ["t"] }, tables: { t: table() } } as ParsedBundle);
  const host = openIndexHost(path);
  const { schema } = table(2);
  const at = join(path, "tables", "t");
  const edits = (...made: IndexEdit[]) => host.rows({ ask: "edits", name: "t", table: { schema }, edits: made });
  await host.ensure("t", at);
  await edits({ kind: "cell", rowId: "r2", field: "title", value: "Written" });
  assert.equal(await host.save("t", at, true), true);
  await edits({ kind: "cell", rowId: "r4", field: "title", value: "Gone" }, { kind: "cell", rowId: "r5", field: "title", value: "Gone" }, { kind: "cell", rowId: "r5", field: "town", value: "Kept" });
  await edits({ kind: "cell", rowId: "r3", field: "title", value: "Mine" }, { kind: "add", rowId: "mine" }, { kind: "cell", rowId: "mine", field: "title", value: "Added" });
  // (And one of the rows edited here erased, with a field of another.)
  // Changed elsewhere: r1, and r2 again, in the file; the index is asked to take it in, and can't.
  const now = await readBundle(nodeFs, path);
  const erased = eraseRows(now.tables.t!, [{ row: "r4" }, { row: "r5", field: "title" }], { on: "2026-12-31", reason: "asked" });
  await writeBundleTo(nodeFs, path, { ...now, tables: { t: { ...erased, rows: erased.rows.map((r) => (r.id === "r1" || r.id === "r2" ? { ...r, title: "Changed" } : r)) } } });
  const [{ n }] = (await host.all("select n from _tables")) as [{ n: number }];
  await host.exec(`create trigger full before delete on r${n} begin select raise(abort, 'the disk is full'); end`);
  assert.equal(await host.rows({ ask: "elsewhere", name: "t", table: { schema }, changes: [{ op: "set", table: "t", row: "r1", field: "title", to: "Changed", change: "c" }] }), null);
  await assert.rejects(host.save("t", at, true), new RegExp(NOT_TAKEN_IN));
  await assert.rejects(host.save("t", at, false), new RegExp(NOT_TAKEN_IN));
  // Nor can it be made again: a line of the file can't be read just now.
  const rows = join(at, "rows", "0001.ndjson");
  const whole = readFileSync(rows, "utf8");
  writeFileSync(rows, `${whole}<<<<<<< ours\n`);
  await assert.rejects(host.build("t", at));
  await assert.rejects(host.save("t", at, true), new RegExp(NOT_TAKEN_IN));
  assert.equal(readFileSync(rows, "utf8"), `${whole}<<<<<<< ours\n`);
  writeFileSync(rows, whole);
  // Made again by another view opening the file: with everything.
  assert.equal(await host.ensure("t", at), N);
  assert.equal(await host.save("t", at, true), true);
  const saved = (await readBundle(nodeFs, path)).tables.t!.rows;
  assert.deepEqual([saved[1]!["title"], saved[2]!["title"], saved[3]!["title"], saved.at(-1)], ["Changed", "Changed", "Mine", { id: "mine", title: "Added" }]);
  assert.deepEqual([saved.some((r) => r.id === "r4"), saved[4]!.id, saved[4]!["title"], saved[4]!["town"]], [false, "r5", undefined, "Kept"]);
  assert.doesNotMatch(readFileSync(rows, "utf8"), /"Gone"/);
  await host.close();
});

test("a save on Linux that has read some rows from before a change stops, for the next to write them all", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "indexed-elsewhere-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "big.table");
  await writeBundleTo(nodeFs, path, { path, meta: { tables: ["t"] }, tables: { t: table() } } as ParsedBundle);
  const turn = <T,>(run: () => Promise<T>) => new Promise((done) => setImmediate(done)).then(run);
  const host = openIndexHost(path, { turn, saveBatch: 50 });
  const { schema } = table(2);
  await host.ensure("t", join(path, "tables", "t"));
  const save = host.save("t", join(path, "tables", "t"), true);
  await new Promise((done) => setTimeout(done, 5));
  await host.rows({ ask: "elsewhere", name: "t", table: { schema }, changes: [{ op: "set", table: "t", row: "r1", field: "title", to: "Changed", change: "c" }] });
  assert.equal(await save, false);
  assert.equal(await host.save("t", join(path, "tables", "t"), true), true);
  assert.equal((await readBundle(nodeFs, path)).tables.t!.rows[1]!["title"], "Changed");
  await host.close();
});

test("told of a table whose index then couldn't be made, it's in the rows read into memory instead", () => {
  const { rows, ...rest } = table(4);
  let state = initialAppState({ tables: { "b/t": { ...rest, rows: [], indexed: { count: 4, version: 0 } } }, bundles: { b: {} } });
  state = tableApp(state, { type: "changesApplied", bundle: "b", changes: [{ op: "set", table: "t", row: "r1", field: "title", to: "Changed", change: "c" }] });
  assert.equal(state.indexNews.length, 1);
  state = tableApp(state, { type: "reloaded", key: "b/t", table: { ...rest, rows } });
  assert.deepEqual([state.tables["b/t"]!.rows[1]!["title"], state.indexNews], ["Changed", []]);
});

test("a few changes to a table of 100,000 rows show within a second", async (t) => {
  for (const kind of ["device", "beside"] as const) {
    const at = await place(t, kind, 100_000, "");
    const { h, until, still } = await drawn(at);
    await act(async () => void (await h.current().indexed.source!.rows(50_000, 50_040)));
    const made = await at.prepare(({ rows }) => ({ rows: [...rows.slice(0, 50_005), { id: "new", title: "Added" }, ...rows.slice(50_005)].map((r) => (r.id === "r50003" ? { ...r, title: "Changed" } : r)).filter((r) => r.id !== "r10") }));
    assert.ok(!(await h.current().indexed.source!.rows(50_000, 50_040)).some((r) => r["title"] === "Added"));
    const from = performance.now();
    await act(async () => made());
    const rows = await until((now) => now.some((r) => r["title"] === "Added") && now.some((r) => r["title"] === "Changed"), 50_000, 50_040, 1);
    const took = performance.now() - from;
    assert.ok(rows.some((r) => r["title"] === "Added"));
    t.diagnostic(`${kind}: ${Math.round(took)} ms`);
    assert.ok(took < 1000, `${kind}: ${Math.round(took)} ms`);
    await h.unmount();
  }
});
