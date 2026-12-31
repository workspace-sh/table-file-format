// An app ended in the middle of a save (SPEC section 14, "A save cut short"): stopped before each of its writes, in a
// folder and in a single file, its rows and its history agree once the table is next opened, and nothing erased
// meanwhile is in either.
import { test } from "node:test";
import assert from "node:assert/strict";

import { Erased, eraseInFolder, newErasures, parseEditLog, readHistory, readTableDocument, withEdits, writeTableFileTo, type EditEvent, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { memoryFs, readTable, type TableFs } from "@workspace.sh/table-core/io";

import { initialAppState, tableApp, type AppAction, type AppState } from "./appState.ts";
import { embedFilesWith } from "./embed.ts";
import { openLibrary, writeLibraryBundle, type Library } from "./library.ts";
import { writeHistoryNow, writeNow } from "./react.ts";
import { restampTableFile, singleFilePacker, unpackTableFile } from "./singleFile.ts";

type Memory = ReturnType<typeof memoryFs> & Required<Pick<TableFs, "readBytes" | "writeBytes">>;
const memory = () => memoryFs() as Memory;
const NAME = "Marigold Zebedee";
const PHONE = "555 0199";
const started: ParsedTable = {
  path: "",
  schema: { fields: [{ id: "f1", name: "name", type: "string" }, { id: "f2", name: "phone", type: "string" }, { id: "f3", name: "score", type: "number" }] },
  rows: [{ id: "a", name: "Ada" }, { id: "b", name: "Bo", phone: "555 0100" }, { id: "c", name: "Cy" }, { id: "gone", name: "Dot" }],
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
  bodies: { c: "Cy's page.\n" },
};

/** What someone does, in goes with a save after each. The names looked for are only ever in what's written here. */
const FIRST: AppAction[] = [
  { type: "updateRow", rowId: "a", field: "name", value: NAME },
  { type: "updateRow", rowId: "b", field: "phone", value: PHONE },
  { type: "setCellFormula", rowId: "b", field: "score", expr: "(+ 1 2)" } as never,
  { type: "openPage", rowId: "a" },
  { type: "updateBody", rowId: "a", content: `${NAME}'s page.` },
];
const SECOND: AppAction[] = [
  { type: "updateBody", rowId: "a", content: `${NAME}'s page, and more.` },
  { type: "openPage", rowId: null },
  { type: "updateRow", rowId: "a", field: "phone", value: PHONE },
  { type: "updateRow", rowId: "c", field: "name", value: "Cyan" },
  { type: "undo" },
  { type: "deleteRow", rowId: "gone" },
  { type: "answer", response: "delete" },
];

/** Typed in a page, and then put back as it was: no edit, once it's over. */
const THIRD: AppAction[] = [
  { type: "openPage", rowId: "c" },
  { type: "updateBody", rowId: "c", content: "Cy's pages" },
];
const FOURTH: AppAction[] = [{ type: "updateBody", rowId: "c", content: "Cy's page." }];

class Ended extends Error {}
/** `fs` until its `at`th change, before which the app is ended, or halfway through a file: nothing it asks for after that is done. `during`: something else, just before one of them. */
function endedAt(fs: Memory, at: number, during?: { at: number; run: () => Promise<void> }): { fs: TableFs; ended: () => boolean; changes: () => number } {
  let n = 0;
  let ended = false;
  const change = async <T>(run: () => Promise<T>, half?: () => Promise<void>): Promise<T> => {
    if (ended) throw new Ended();
    n++;
    if (during?.at === n) await during.run();
    if (n >= at) {
      ended = true;
      await half?.();
      throw new Ended();
    }
    return run();
  };
  const look = async <T>(run: () => Promise<T>): Promise<T> => {
    if (ended) throw new Ended();
    return run();
  };
  return {
    ended: () => ended,
    changes: () => n,
    fs: {
      readText: (p) => look(() => fs.readText(p)),
      readBytes: (p) => look(() => fs.readBytes(p)),
      list: (p) => look(() => fs.list(p)),
      writeText: (p, t) => change(() => fs.writeText(p, t), () => fs.writeText(p, t.slice(0, t.length / 2))),
      writeBytes: (p, b) => change(() => fs.writeBytes(p, b), () => fs.writeBytes(p, b.slice(0, b.length / 2))),
      rename: (a, b) => change(() => fs.rename(a, b)),
      remove: (p) => change(() => fs.remove(p)),
      mkdir: (p) => look(() => fs.mkdir(p)),
    },
  };
}

/** What the disk has, as another start of an app finds it: `from`, now `to`. */
function asLeft(fs: Memory, moved: [from: string, to: string][]): Memory {
  const now = memory();
  const place = (p: string) => moved.reduce((q, [from, to]) => (q === from || q.startsWith(`${from}/`) || q.startsWith(`${from}.`) ? to + q.slice(from.length) : q), p);
  for (const d of fs.dirs) now.dirs.add(place(d));
  for (const [, to] of moved) now.dirs.add(to.slice(0, to.lastIndexOf("/")));
  for (const [p, t] of fs.files) now.files.set(place(p), t);
  for (const [p, b] of fs.bytes) now.bytes.set(place(p), b);
  return now;
}
const holds = (fs: Memory, what: string): string[] => [...[...fs.files].filter(([, t]) => t.includes(what)).map(([p]) => p), ...[...fs.bytes].filter(([, b]) => new TextDecoder().decode(b).includes(what)).map(([p]) => p)];

let turn = 0;
interface Place {
  fs: Memory;
  /** The table's bundle folder: a single file's working folder. */
  dir: string;
  file?: string;
}
async function folder(): Promise<Place> {
  const fs = memory();
  const dir = `/t${++turn}/x.table`;
  await fs.mkdir(dir);
  await writeLibraryBundle(fs, { tables: {}, bundles: {}, paths: { x: dir }, problems: {} }, { "x/t": started }, { x: { tables: ["t"] } }, "x");
  return { fs, dir };
}
const stampOf = (fs: Memory) => async (file: string) => {
  const bytes = (await fs.readBytes(file))!;
  return `${bytes.length}:${bytes.reduce((h, b) => (h * 31 + b) >>> 0, 7)}`;
};
async function singleFile(): Promise<Place> {
  const { fs, dir: made } = await folder();
  const file = `/docs${turn}/x.table`;
  await fs.mkdir(`/docs${turn}`);
  await writeTableFileTo(fs, file, (await readTableDocument(fs, made)).bundle);
  await fs.remove(made);
  const dir = `/work${turn}/x.table`;
  await unpackTableFile(fs, (await fs.readBytes(file))!, dir, await stampOf(fs)(file));
  return { fs, dir, file };
}

/** The app: opened, edited and saved twice, its rows or its history first, until it's ended. */
async function used(place: Place, at: number, first: "rows" | "history", during?: { at: number; run: () => Promise<void> }): Promise<{ ended: boolean; changes: number }> {
  const library: Library = await openLibrary(place.fs, [place.dir]);
  const cut = endedAt(place.fs, at, during);
  const files = embedFilesWith(cut.fs);
  const pack = singleFilePacker(cut.fs, stampOf(place.fs));
  const packed = async () => void (place.file && (await pack(place.dir, place.file)));
  let state: AppState = initialAppState({ tables: library.tables, bundles: library.bundles, opened: library.paths, writesHistory: true });
  // As useTableApp hands them over: an edit is one event from when it's made, waited for in both.
  const { alsoInRows } = await import("@workspace.sh/table-core");
  const { eventsOf } = await import("./react.ts");
  const dispatch = (action: AppAction) => {
    state = tableApp(state, action);
    for (const changes of Object.values(state.editLog.unsaved)) alsoInRows(eventsOf(changes, "someone"));
  };
  const sent = new Map();
  const failed: unknown[] = [];
  const rows = () => writeNow(state, { editor: "someone", write: async (bundles, tables, metas, _c, saving) => { for (const b of bundles) await files.write(library, tables, metas, b, saving); await packed(); } }, dispatch, (s) => s.kind === "failed" && failed.push(s.message));
  const history = () => writeHistoryNow(state, { editor: "someone", appendHistory: async (key, events) => { await files.appendHistory!(library, key, events); await packed(); } }, dispatch, sent, (e) => failed.push(e));
  for (const actions of [FIRST, SECOND, THIRD, FOURTH]) {
    for (const action of actions) dispatch(action);
    for (const save of first === "rows" ? [rows, history] : [history, rows]) await save();
  }
  if (!cut.ended()) {
    assert.deepEqual(failed, []);
    assert.deepEqual([...place.fs.files.keys()].filter((f) => f.includes("saving")), [], "nothing is still being saved");
  }
  return { ended: cut.ended(), changes: cut.changes() };
}

/** The table as its events alone make it, from what it was: `row` by `row`, with its cells' formulas and pages. */
const plain = (t: ParsedTable) => ({
  rows: Object.fromEntries(t.rows.map((r) => [r.id, Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "$erased" && v !== undefined && v !== null && v !== "").sort())])),
  cells: (t.cells ?? []).filter((c) => c.expr || c.note).map((c) => [c.id, c.field, c.expr, c.note]).sort(),
  pages: Object.fromEntries(Object.entries(t.bodies ?? {}).map(([id, p]) => [id, p.trim()]).sort()),
});

async function agree(fs: Memory, dir: string, what: string): Promise<{ events: EditEvent[]; table: ParsedTable }> {
  const at = `${dir}/tables/t`;
  const table = await readTable(fs, at);
  const text = (await readHistory(fs, at)) ?? "";
  const { events, skipped } = parseEditLog(text);
  assert.equal(skipped, 0, what);
  assert.equal(text.split("\n").filter((l) => l !== "").length, events.length, `${what}: each event once`);
  const { schema, erased } = table;
  const before = new Erased(erased, schema);
  const from: ParsedTable = { ...started, rows: started.rows.map((r) => before.row(r)).filter((r): r is Row => r !== null), bodies: Object.fromEntries(Object.entries(started.bodies!).filter(([id]) => !before.rows.has(id))) };
  assert.deepEqual(plain(table), plain(withEdits(from, events).table), what);
  assert.equal(await fs.readText(`${at}/saving.ndjson`), null, `${what}: nothing is still being saved`);
  assert.deepEqual(events.filter((e) => e.by !== "someone"), [], `${what}: who did it is known`);
  return { events, table };
}

const GONE = [{ row: "a" }, { row: "b", field: "phone" }];
const erase = (fs: Memory, dir: string) => eraseInFolder(fs, `${dir}/tables/t`, newErasures(started.schema, GONE, { on: "2027-01-04", reason: "asked" }));
async function nothingErased(fs: Memory, dir: string, what: string): Promise<void> {
  const { events, table } = await agree(fs, dir, what);
  assert.ok(!events.some((e) => e.row === "a" || (e.row === "b" && "field" in e && e.field === "phone")), what);
  assert.ok(!table.rows.some((r) => r.id === "a" || r["phone"] !== undefined), what);
  // `Ada`, as she was called before, with them.
  for (const text of [NAME, PHONE, "Ada", "555 0100"]) assert.deepEqual(holds(fs, text), [], `${what}: ${text}`);
}

for (const first of ["rows", "history"] as const) {
  test(`a folder, its ${first} first: ended before any of its writes, both have an edit or neither has`, async () => {
    const seen = new Set<string>();
    for (let at = 1; ; at++) {
      const place = await folder();
      const { ended } = await used(place, at, first);
      for (const erased of [false, true]) {
        const what = `ended before change ${at}${erased ? ", and erased from since" : ""}`;
        const left = asLeft(place.fs, [[place.dir, `/again${++turn}/x.table`]]);
        const dir = `/again${turn}/x.table`;
        if (erased) {
          await erase(left, dir);
          // Gone as it's erased, whatever was half saved: no app has to open it first.
          for (const text of [NAME, PHONE]) assert.deepEqual(holds(left, text), [], what);
        }
        await openLibrary(left, [dir]);
        if (erased) await nothingErased(left, dir, what);
        else seen.add(String((await agree(left, dir, what)).events.length));
        // Opened again, there's nothing left to do.
        const files = JSON.stringify([...left.files]);
        assert.equal((await openLibrary(left, [dir])).finished, undefined, what);
        assert.equal(JSON.stringify([...left.files]), files, what);
      }
      if (!ended) {
        assert.ok(at > 12, `it was ended before each of ${at - 1} changes`);
        break;
      }
    }
    // None, the first go's (its page among them), or all.
    assert.ok(seen.has("0") && seen.size >= 3, [...seen].join());
  });

  test(`a single file, its ${first} first: the same, opened where it was edited, and by someone who only has the file`, async () => {
    for (let at = 1; ; at++) {
      const place = await singleFile();
      const { ended } = await used(place, at, first);
      for (const erased of [false, true]) {
        const what = `ended before change ${at}${erased ? ", and erased from since" : ""}`;
        const n = ++turn;
        // Here: the working folder is kept where it's the file's own, as an app opens one.
        const here = asLeft(place.fs, [[place.dir, `/again${n}/x.table`]]);
        const dir = `/again${n}/x.table`;
        const stamp = await stampOf(here)(place.file!);
        await unpackTableFile(here, (await here.readBytes(place.file!))!, dir, stamp);
        if (erased) await erase(here, dir);
        const { finished } = await openLibrary(here, [dir]);
        if (finished || erased) {
          await singleFilePacker(here, stampOf(here))(dir, place.file!);
          await restampTableFile(here, dir, await stampOf(here)(place.file!));
        }
        await (erased ? nothingErased(here, dir, what) : agree(here, dir, what));
        // Elsewhere: from the file alone.
        const there = memory();
        const other = `/other${n}/x.table`;
        await unpackTableFile(there, (await (erased ? here : place.fs).readBytes(place.file!))!, other, "as it came");
        await openLibrary(there, [other]);
        await (erased ? nothingErased(there, other, `${what}, elsewhere`) : agree(there, other, `${what}, elsewhere`));
      }
      if (!ended) {
        assert.ok(at > 12);
        break;
      }
    }
  });

  test(`erased from while it's saving, its ${first} first, ended after or not: nothing of it is anywhere`, async () => {
    const { changes } = await used(await folder(), Infinity, first);
    for (let at = 1; at <= changes; at++) {
      for (const end of [at, at + 1, at + 3, Infinity]) {
        const place = await folder();
        await used(place, end, first, { at, run: async () => void (await erase(place.fs, place.dir)) });
        const what = `erased before change ${at}, ended before ${end}`;
        const left = asLeft(place.fs, [[place.dir, `/again${++turn}/x.table`]]);
        await openLibrary(left, [`/again${turn}/x.table`]);
        await nothingErased(left, `/again${turn}/x.table`, what);
      }
    }
  });
}

test("a value changed by something else since stays, and the history says it was found so, by nobody it names", async () => {
  const place = await folder();
  const { changes } = await used(place, Infinity, "rows");
  assert.ok(changes > 0);
  const told: EditEvent[] = [
    { id: "e1", at: "2027-01-01T10:00:00Z", by: "someone", op: "set", row: "b", field: "name", from: "Bo", to: "Bodil" },
    { id: "e2", at: "2027-01-01T10:00:01Z", by: "someone", op: "set", row: "c", field: "name", from: "Cy", to: "Cyrus" },
  ];
  const at = `${place.dir}/tables/t`;
  await place.fs.writeText(`${at}/saving.ndjson`, told.map((e) => `${JSON.stringify(e)}\n`).join(""));
  // Neither what the edit found nor what it left: another app wrote it.
  await place.fs.writeText(`${at}/rows/0001.ndjson`, (await place.fs.readText(`${at}/rows/0001.ndjson`))!.replace('"Bo"', '"Bob"'));
  for (const _ of [1, 2]) await openLibrary(place.fs, [place.dir]);
  const table = await readTable(place.fs, at);
  assert.deepEqual(["b", "c"].map((id) => table.rows.find((r) => r.id === id)!["name"]), ["Bob", "Cyrus"]);
  const { events } = parseEditLog((await readHistory(place.fs, at))!);
  const last = events.slice(-3);
  assert.deepEqual(last.slice(0, 2), told);
  const { at: when, ...found } = last[2]!;
  assert.deepEqual(found, { id: "e1-found", found: true, op: "set", row: "b", field: "name", from: "Bodil", to: "Bob" });
  assert.ok(Date.now() - Date.parse(when) < 60_000);
});
