// A save cut short, for whatever writes a table's files: an app edits a table and is ended before each of its writes in
// turn, or halfway through a file, and what's left on the disk is looked at as another start of it would find it. Each
// app runs its own writer through this (saveCutShort.test.ts, and Workspace's apps).
import assert from "node:assert/strict";

import { alsoInRows, Erased, eraseInFolder, newErasures, parseEditLog, readHistory, withEdits, type EditEvent, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { memoryFs, readTable, type TableFs } from "@workspace.sh/table-core/io";

import { initialAppState, tableApp, type AppAction, type AppState } from "../appState.ts";
import { writingAfter, type EmbeddedTableFiles } from "../embed.ts";
import { type Library, writeLibraryBundle } from "../library.ts";
import { embeddedAdapter, eventsOf, writeHistoryNow, writeNow } from "../react.ts";

export type Memory = ReturnType<typeof memoryFs> & Required<Pick<TableFs, "readBytes" | "writeBytes">>;
export const memory = () => memoryFs() as Memory;
export const NAME = "Marigold Zebedee";
export const PHONE = "555 0199";
export const started: ParsedTable = {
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
export function endedAt(fs: Memory, at: number, during?: { at: number; run: () => Promise<void> }): { fs: TableFs; ended: () => boolean; changes: () => number } {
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
export function asLeft(fs: Memory, moved: [from: string, to: string][]): Memory {
  const now = memory();
  const place = (p: string) => moved.reduce((q, [from, to]) => (q === from || q.startsWith(`${from}/`) || q.startsWith(`${from}.`) ? to + q.slice(from.length) : q), p);
  for (const d of fs.dirs) now.dirs.add(place(d));
  for (const [, to] of moved) now.dirs.add(to.slice(0, to.lastIndexOf("/")));
  for (const [p, t] of fs.files) now.files.set(place(p), t);
  for (const [p, b] of fs.bytes) now.bytes.set(place(p), b);
  return now;
}
export const holds = (fs: Memory, what: string): string[] => [...[...fs.files].filter(([, t]) => t.includes(what)).map(([p]) => p), ...[...fs.bytes].filter(([, b]) => new TextDecoder().decode(b).includes(what)).map(([p]) => p)];

/** A file system to hold for good, over whichever is there now. A plain object, as an app may lay its own over one. */
export function standing(now: () => TableFs): TableFs {
  const names = ["readText", "readBytes", "writeText", "writeBytes", "list", "rename", "remove", "mkdir"] as const;
  return Object.fromEntries(names.map((name) => [name, (...args: unknown[]) => (now()[name] as (...a: unknown[]) => unknown)(...args)])) as unknown as TableFs;
}

export interface Place {
  fs: Memory;
  /** The table's bundle folder: a single file's working folder. */
  dir: string;
  file?: string;
}

/** The table as it began, in a folder. */
export async function makeFolder(fs: Memory, dir: string): Promise<void> {
  await fs.mkdir(dir);
  await writeLibraryBundle(fs, { library: { tables: {}, bundles: {}, paths: { x: dir }, problems: {} }, tables: { "x/t": started }, metas: { x: { tables: ["t"] } }, bundle: "x", saving: {} });
}

/**
 * The app, with a table open: edited and saved in goes, its rows or its history first, until it's ended before its
 * `at`th change. `open` reads the table and gives what the app writes it through, over the file system it's given.
 */
export async function used(
  place: Place,
  at: number,
  first: "rows" | "history",
  open: (fs: TableFs) => Promise<{ library: Library; files: EmbeddedTableFiles }>,
  during?: { at: number; run: () => Promise<void> },
): Promise<{ ended: boolean; changes: number }> {
  let cut: ReturnType<typeof endedAt> | null = null;
  // Read whole, and ended from then on.
  const fs = standing(() => cut?.fs ?? place.fs);
  const { library, files } = await open(fs);
  cut = endedAt(place.fs, at, during);
  const { write, appendHistory } = embeddedAdapter(library, writingAfter(files, async () => {}));
  const key = Object.keys(library.tables)[0]!;
  let state: AppState = initialAppState({ tables: library.tables, bundles: library.bundles, opened: library.paths, start: { tablePath: key }, writesHistory: true });
  // As useTableApp hands them over: an edit is one event from when it's made, waited for in both.
  const dispatch = (action: AppAction) => {
    state = tableApp(state, action);
    for (const changes of Object.values(state.editLog.unsaved)) alsoInRows(eventsOf(changes, "someone"));
  };
  const sent = new Map();
  const failed: unknown[] = [];
  const rows = () => writeNow(state, { editor: "someone", write }, dispatch, (s) => s.kind === "failed" && failed.push(s.message));
  const history = () => writeHistoryNow(state, { editor: "someone", appendHistory: appendHistory! }, dispatch, sent, (e) => failed.push(e));
  for (const actions of [FIRST, SECOND, THIRD, FOURTH]) {
    for (const action of actions) dispatch(action);
    for (const save of first === "rows" ? [rows, history] : [history, rows]) await save();
  }
  if (!cut.ended()) {
    assert.deepEqual(failed, []);
    assert.deepEqual([...place.fs.files.keys()].filter((f) => f.startsWith(place.dir) && f.includes("saving")), [], "nothing is still being saved");
  }
  return { ended: cut.ended(), changes: cut.changes() };
}

/** The table as its events alone make it, from what it was: `row` by `row`, with its cells' formulas and pages. */
const plain = (t: ParsedTable) => ({
  rows: Object.fromEntries(t.rows.map((r) => [r.id, Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "$erased" && v !== undefined && v !== null && v !== "").sort())])),
  cells: (t.cells ?? []).filter((c) => c.expr || c.note).map((c) => [c.id, c.field, c.expr, c.note]).sort(),
  pages: Object.fromEntries(Object.entries(t.bodies ?? {}).map(([id, p]) => [id, p.trim()]).sort()),
});

export async function agree(fs: Memory, dir: string, what: string): Promise<{ events: EditEvent[]; table: ParsedTable }> {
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
export const erase = (fs: Memory, dir: string) => eraseInFolder(fs, `${dir}/tables/t`, newErasures(started.schema, GONE, { on: "2027-01-04", reason: "asked" }));
export async function nothingErased(fs: Memory, dir: string, what: string): Promise<void> {
  const { events, table } = await agree(fs, dir, what);
  assert.ok(!events.some((e) => e.row === "a" || (e.row === "b" && "field" in e && e.field === "phone")), what);
  assert.ok(!table.rows.some((r) => r.id === "a" || r["phone"] !== undefined), what);
  // `Ada`, as she was called before, with them.
  for (const text of [NAME, PHONE, "Ada", "555 0100"]) assert.deepEqual(holds(fs, text), [], `${what}: ${text}`);
}

