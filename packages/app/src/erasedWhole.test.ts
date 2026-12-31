// A .table erased whole while a view of it is open: whatever that view still had to write, and whenever the table went
// in the middle of writing it, none of it is there again. A table made at the same place afterwards is its own.
import "./testing/web.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { act } from "react";

import { goneSince, inTableTurn, openedNow, readTableDocument, removeErasedTable, writeTableFileTo, type ParsedTable } from "@workspace.sh/table-core";
import { memoryFs, writeBundleTo, type TableFs } from "@workspace.sh/table-core/io";

import type { AppAction } from "./appState.ts";
import { embedFilesWith, embedIn, type EmbeddedTableFiles, type EmbedRead, type EmbedShown } from "./embed.ts";
import { isGone, openLibrary, type Library } from "./library.ts";
import { useEmbeddedTable, useUntilErased } from "./react.ts";
import { settleWorkDir, singleFilePacker, unpackTableFile } from "./singleFile.ts";
import { renderHook, settle } from "./testing/hook.ts";

type Memory = ReturnType<typeof memoryFs> & Required<Pick<TableFs, "readBytes" | "writeBytes">>;
const table = (name = "Ada"): ParsedTable => ({
  path: "",
  schema: { fields: [{ id: "f1", name: "name", type: "string" }] },
  rows: [{ id: "a", name }, { id: "b", name: "Bo" }],
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
});
/** Edits of each kind a view holds for a moment: cells, a page still being typed in, one it has left, a row gone. */
const EDITS: AppAction[] = [
  { type: "updateRow", rowId: "a", field: "name", value: "Marigold" },
  { type: "openPage", rowId: "a" },
  { type: "updateBody", rowId: "a", content: "Marigold's page." },
  { type: "openPage", rowId: "b" },
  { type: "updateBody", rowId: "b", content: "Typed, and still open." },
];

let turn = 0;
interface Place {
  fs: Memory;
  /** Where people know it: the folder, or the single file. */
  path: string;
  dir: string;
  single: boolean;
}
const stampOf = (fs: Memory) => async (file: string) => {
  const bytes = await fs.readBytes(file);
  if (bytes === null) throw new Error("no such file");
  return `${bytes.length}:${bytes.reduce((h, b) => (h * 31 + b) >>> 0, 7)}`;
};
async function put(fs: Memory, path: string, single: boolean, name?: string): Promise<Place> {
  const bundle = { path, meta: { tables: ["t"] }, tables: { t: table(name) } };
  await fs.mkdir(path.slice(0, path.lastIndexOf("/")));
  if (!single) {
    await writeBundleTo(fs, path, bundle);
    return { fs, path, dir: path, single };
  }
  await writeBundleTo(fs, "/made/x.table", bundle);
  await writeTableFileTo(fs, path, (await readTableDocument(fs, "/made/x.table")).bundle);
  await fs.remove("/made/x.table");
  const dir = `/work${path}`;
  await unpackTableFile(fs, (await fs.readBytes(path))!, dir, await stampOf(fs)(path));
  return { fs, path, dir, single };
}
const make = (single: boolean) => put(memoryFs() as Memory, `/w${++turn}/x.table`, single);

/** What core's sync does with one erased whole. */
const erase = ({ fs, path, dir }: Place) =>
  removeErasedTable(path, () => fs.remove(path)).then(async () => {
    if (dir !== path) await inTableTurn(dir, async () => void (await fs.remove(dir), await fs.remove(`${dir}.stamp`)));
  });
const left = ({ fs, path, dir }: Place) => [...fs.files.keys(), ...fs.bytes.keys()].filter((p) => p.startsWith(path) || p.startsWith(dir));

/** `fs`, with `run` begun just before its `at`th change. */
function during(fs: Memory, at: number, run: () => void): { fs: TableFs; changes: () => number } {
  let n = 0;
  const change = <T>(what: () => Promise<T>): Promise<T> => {
    if (++n === at) run();
    return what();
  };
  return { changes: () => n, fs: { ...fs, readText: (p) => fs.readText(p), readBytes: (p) => fs.readBytes(p), list: (p) => fs.list(p), mkdir: (p) => change(() => fs.mkdir(p)), writeText: (p, t) => change(() => fs.writeText(p, t)), writeBytes: (p, b) => change(() => fs.writeBytes(p, b)), rename: (a, b) => change(() => fs.rename(a, b)), remove: (p) => change(() => fs.remove(p)) } };
}

/** The table open in a view, as an app has it: written where it is, or in its working folder and packed after. */
async function opened(place: Place, fs: TableFs = place.fs) {
  const library: Library = { ...(await openLibrary(place.fs, [place.dir])), ...(place.single ? { singleFiles: { x: place.path } } : {}) };
  const read = embedIn(library, { tableName: "t", extra: {} }, "x.table") as EmbedShown;
  const pack = singleFilePacker(fs, stampOf(place.fs));
  const folder = embedFilesWith(fs);
  const packed = async () => void (place.single && (await pack(place.dir, place.path)));
  const files: EmbeddedTableFiles = {
    write: async (...given) => (await folder.write(...given), packed()),
    appendHistory: async (...given) => (await folder.appendHistory!(...given), packed()),
  };
  return { library, view: await renderHook(() => useEmbeddedTable(read, files), {}) };
}

for (const single of [false, true]) {
  const kind = single ? "a single file" : "a folder";

  test(`${kind} erased with everything still to be written: nothing that asks a view to write puts it back`, async () => {
    const asks = {
      "its own moment": async () => {},
      "the app leaving the front": async (v: Awaited<ReturnType<typeof opened>>["view"]) => void (await v.current().front(false)),
      "and coming back to it": async (v: Awaited<ReturnType<typeof opened>>["view"]) => void (await v.current().front(false), await v.current().front(true)),
      "a save asked for": async (v: Awaited<ReturnType<typeof opened>>["view"]) => void (await v.current().flush()),
      "another edit": async (v: Awaited<ReturnType<typeof opened>>["view"]) => void (v.current().dispatch(EDITS[0]!), await v.current().flush()),
    };
    for (const [what, ask] of Object.entries(asks)) {
      const place = await make(single);
      const { view, library } = await opened(place);
      await act(async () => {
        for (const e of EDITS) view.current().dispatch(e);
        void erase(place);
      });
      await act(() => ask(view));
      await settle();
      assert.deepEqual(left(place), [], what);
      assert.ok(isGone(library, "x"));
      assert.notEqual(view.current().saving.kind, "failed", `${what}: nobody is told that it couldn't be saved`);
      // Its last writes, as the screen goes.
      await view.unmount();
      await settle();
      assert.deepEqual(left(place), [], `${what}, and closed`);
      // And at the next opening there is no save to end.
      assert.equal((await openLibrary(place.fs, [place.dir])).finished, undefined);
      assert.deepEqual(left(place), [], `${what}, and opened again`);
    }
  });

  test(`${kind} erased in the middle of a save, before any of its writes: the save ends, and it goes`, async () => {
    for (let at = 1; ; at++) {
      const place = await make(single);
      let gone: Promise<void> | null = null;
      const cut = during(place.fs, at, () => (gone = erase(place)));
      const { view } = await opened(place, cut.fs);
      await act(async () => {
        for (const e of EDITS) view.current().dispatch(e);
        await view.current().flush();
      });
      await act(() => view.current().front(false));
      await gone;
      await view.unmount();
      await settle();
      if (gone === null) {
        assert.ok(at > 8, `erased before each of ${at - 1} changes`);
        assert.ok(left(place).length > 0);
        break;
      }
      assert.deepEqual(left(place), [], `before change ${at}`);
    }
  });

  test(`${kind} made where one was erased is another table: what is opened there now is saved, and the view from before still isn't`, async () => {
    const place = await make(single);
    const before = await opened(place);
    await erase(place);
    const now = await put(place.fs, place.path, single, "Grace");
    const after = await opened(now);
    await act(async () => {
      before.view.current().dispatch(EDITS[0]!);
      await before.view.current().flush();
      after.view.current().dispatch({ type: "updateRow", rowId: "b", field: "name", value: "Hopper" });
      await after.view.current().flush();
    });
    if (single) await unpackTableFile(place.fs, (await place.fs.readBytes(place.path))!, "/again/x.table", "again");
    const { tables } = await openLibrary(place.fs, [single ? "/again/x.table" : place.path]);
    assert.deepEqual(tables["x/t"]!.rows.map((r) => r["name"]), ["Grace", "Hopper"]);
    await before.view.unmount();
    await after.view.unmount();
  });
}

test("each way of writing refuses by itself, whatever asks it: the files, the history, and the pack, which would else be made a file again", async () => {
  for (const single of [false, true]) {
    const place = await make(single);
    const library: Library = { ...(await openLibrary(place.fs, [place.dir])), ...(single ? { singleFiles: { x: place.path } } : {}) };
    // A file that isn't there has a stamp too, on a phone.
    const pack = singleFilePacker(place.fs, async (file) => ((await place.fs.readBytes(file)) === null ? "null:" : stampOf(place.fs)(file)));
    await removeErasedTable(place.path, () => place.fs.remove(place.path));
    const was = left(place);
    const files = embedFilesWith(place.fs);
    await files.write({ library, tables: library.tables, metas: library.bundles, bundle: "x", saving: {} });
    await files.appendHistory!(library, "x/t", [{ id: "e1", at: "2027-01-01T00:00:00Z", op: "set", row: "a", field: "name", from: "Ada", to: "Marigold" }]);
    if (single) await pack(place.dir, place.path);
    assert.deepEqual(left(place), was);
    assert.equal(was.length > 0, single, "a single file's working folder is still there, for this");
  }
});

test("a view of a table that's erased says so in its place, and so does one drawn from its preview", async () => {
  const place = await make(true);
  const { library } = await opened(place);
  const shown: EmbedRead = embedIn(library, { tableName: "t", extra: {} }, "x.table");
  const preview = { path: place.path };
  const read = await renderHook(() => useUntilErased(shown), {});
  const previewed = await renderHook(() => useUntilErased(null, preview), {});
  assert.equal(read.current(), shown);
  assert.equal(previewed.current(), null);
  await act(() => erase(place));
  for (const h of [read, previewed]) {
    assert.deepEqual(h.current(), { kind: "problem", text: "“x” was erased." });
    await h.unmount();
  }
});

test("a place is one place however it's spelt, and an erasure is of what was opened before it", async () => {
  const since = openedNow();
  const library = (path: string, opened = since): Library => ({ tables: {}, bundles: {}, paths: { x: path }, problems: {}, opened });
  await removeErasedTable("file:///private/var/mobile/My%20Tables/x.table/", async () => {});
  assert.ok(isGone(library("/var/mobile/My Tables/x.table"), "x"));
  assert.ok(!isGone(library("/var/mobile/My Tables/x.table", openedNow()), "x"));
  assert.ok(!isGone(library("/var/mobile/My Tables/y.table"), "x"));
  // A file chosen for one of its cells meanwhile is inside it.
  assert.ok(goneSince(since, "/var/mobile/My Tables/x.table/tables/t/attachments"));
  assert.ok(!goneSince(since, "/var/mobile/My Tables"));
});

test("edits its file couldn't be given, once they're in a copy: nothing is unsaved, and nothing more is written", async () => {
  const place = await make(true);
  let tried = 0;
  const readOnly: TableFs = {
    ...place.fs,
    rename: async (from, to) => {
      if (to !== place.path) return place.fs.rename(from, to);
      tried++;
      throw new Error("EACCES: permission denied, open '/x.table'");
    },
  };
  const { view } = await opened(place, readOnly);
  await act(async () => view.current().dispatch(EDITS[0]!));
  await settle();
  assert.deepEqual(view.current().saving, { kind: "failed", message: "You don’t have permission to change this file." });
  let copy: string | null = null;
  await act(async () => void (copy = await settleWorkDir(readOnly, place.dir, place.path, () => stampOf(place.fs)(place.path), singleFilePacker(readOnly, stampOf(place.fs)))));
  await settle();
  assert.ok(copy !== null && (await place.fs.readBytes(copy)));
  assert.equal(view.current().saving.kind, "saved");
  assert.deepEqual([view.current().state.dirty, view.current().state.editLog.pending], [[], {}]);
  const before = tried;
  await act(async () => void (await view.current().front(false), await view.current().front(true), await view.current().flush()));
  assert.equal(tried, before);
  assert.equal(view.current().saving.kind, "saved");
  await view.unmount();
});
