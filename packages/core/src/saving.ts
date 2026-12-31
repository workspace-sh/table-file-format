// Saves cut short (SPEC section 14, "A save cut short"). A table's rows and
// its history are separate files, so an app that's ended in the middle of a
// save can leave one with an edit the other hasn't. What is being saved is
// said first, in `saving.ndjson` beside them, as the events its history will
// have; it goes once both have them. Found as a table is opened, the save it
// was for never ended, and is ended then: what the rows, their cells and
// pages lack is put there, and what the history lacks is added to it.
//
// What was erased wins over both. It goes from this file as it goes from the
// history (eraseFiles.ts), and nothing is put back that was.

import { AFTER_ERASING, afterErasing, Erased } from "./erase.js";
import { parseEditLog, serializeEditEvents, type EditEvent, type RowCells } from "./edit-log.js";
import { addToHistory, eventsKept } from "./historyFiles.js";
import { joinPath, readTable, writeTableTo, type TableFs } from "./io.js";
import { forgetErased } from "./eraseFiles.js";
import { TableEntry } from "./layout.js";
import { normaliseBody } from "./serialize.js";
import type { CellFormula, ParsedTable, Row } from "./types.js";

/** An edit on its way to a table's files, and which of them have it. */
interface OnItsWay {
  event: EditEvent;
  rows: boolean;
  history: boolean;
  /** A page's: what its file has of a stretch of typing whose one event this is, from a save before this one. */
  saved?: string;
}

/** An event as `saving.ndjson` holds it: `saved` is no part of it, and never goes into the history. */
type SaidEvent = EditEvent & { saved?: string };

/** What is being saved to each table folder by this app, in the order it was edited. */
const onItsWay = new Map<string, Map<string, OnItsWay>>();
/** Events both have: said again (a save that was tried twice), they're not on their way. */
const landed = new WeakSet<EditEvent>();

const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(dir: string, step: () => Promise<T>): Promise<T> {
  const done = (turns.get(dir) ?? Promise.resolve()).then(step);
  const last = done.then(
    () => {},
    () => {},
  );
  turns.set(dir, last);
  void last.then(() => turns.get(dir) === last && turns.delete(dir));
  return done;
}

async function say(fs: TableFs, dir: string): Promise<void> {
  const mine = onItsWay.get(dir);
  if (mine?.size === 0) onItsWay.delete(dir);
  const path = joinPath(dir, TableEntry.saving);
  const erasedIn = joinPath(dir, TableEntry.erased);
  for (;;) {
    // Without what has been erased meanwhile, by whoever did.
    const erased = await fs.readText(erasedIn);
    const text = serializeEditEvents(await eventsKept(fs, dir, [...(mine?.values() ?? [])].map(({ event, saved }): SaidEvent => (saved === undefined ? event : { ...event, saved }))));
    if (text !== ((await fs.readText(path)) ?? "")) {
      if (text === "") await fs.remove(path);
      else {
        // Whole or not at all: half of it would say that half was being saved.
        await fs.writeText(`${path}.tmp`, text);
        try {
          await fs.rename(`${path}.tmp`, path);
        } catch (error) {
          // Taken away by an erasure, which found something of its own in it: written again without that.
          if ((await fs.readText(erasedIn)) !== erased) continue;
          throw error;
        }
      }
    }
    // Erased while this was written: its files may have been gone through before this was one of them.
    if ((await fs.readText(erasedIn)) === erased) return;
  }
}

/**
 * Say that `events` are about to be written to the table in `dir`, before any
 * of them is, to `into`: its rows (with their cells and pages), or its
 * history. They stay said until both have them. A page's text is saved as
 * it's typed and its one event comes later: until then the event is what it
 * would be now, and the next takes its place.
 */
export function savingBegins(fs: TableFs, dir: string, events: readonly EditEvent[]): Promise<void> {
  if (events.length === 0) return Promise.resolve();
  return inTurn(dir, async () => {
    // A table with nothing on disk yet has nothing to disagree with.
    if ((await fs.readText(joinPath(dir, TableEntry.schema))) === null) return;
    const mine = onItsWay.get(dir) ?? new Map<string, OnItsWay>();
    onItsWay.set(dir, mine);
    for (const event of events) {
      if (landed.has(event) || mine.has(event.id)) continue;
      let rows = false;
      let saved: string | undefined;
      if (event.op === "page") {
        for (const [id, was] of mine) {
          if (was.event.op !== "page" || was.event.row !== event.row || was.history) continue;
          rows = was.rows && was.event.to === event.to;
          saved = was.rows ? (was.event.to ?? "") : was.saved;
          mine.delete(id);
        }
      }
      mine.set(event.id, { event, rows, history: false, ...(saved === undefined ? {} : { saved }) });
    }
    await say(fs, dir);
  });
}

/** Say that these are now in the table's rows (every one there was to be put there), or its history. */
export function savingEnds(fs: TableFs, dir: string, events: readonly EditEvent[], into: "rows" | "history"): Promise<void> {
  if (!onItsWay.has(dir)) return Promise.resolve();
  return inTurn(dir, async () => {
    const mine = onItsWay.get(dir);
    if (!mine) return;
    for (const event of events) {
      const is = mine.get(event.id);
      if (!is) continue;
      is[into] = true;
      if (!is.rows || !is.history) continue;
      landed.add(event);
      mine.delete(event.id);
    }
    // A page typed in and put back as it was: its file is, and there's no edit.
    if (into === "rows") {
      const given = new Set(events);
      for (const [id, { event }] of mine) if (soFar.has(event) && !given.has(event)) mine.delete(id);
    }
    await say(fs, dir);
  });
}

/** What a page's one event would be if its typing were over now: it's never written, and another takes its place, or none does. */
const soFar = new WeakSet<EditEvent>();
export function onlySoFar(events: readonly EditEvent[]): void {
  for (const event of events) soFar.add(event);
}

/** Events a table's own files are to have as well as its history: an edit to rows an index holds is the index's to save. */
const inRowsToo = new WeakSet<EditEvent>();
export function alsoInRows(events: readonly EditEvent[]): void {
  for (const event of events) inRowsToo.add(event);
}

/** `write` events to a table's history, said first and until its rows have them too, where they're to. */
export async function savingToHistory(fs: TableFs, dir: string, events: readonly EditEvent[], write: () => Promise<void>): Promise<void> {
  const both = events.filter((e) => inRowsToo.has(e));
  if (both.length > 0) await savingBegins(fs, dir, both);
  const said = () => fs.readText(joinPath(dir, TableEntry.erased));
  const before = await said();
  try {
    await write();
  } catch (error) {
    if ((await said()) === before) throw error;
    await write();
  }
  // Erased from as it was written: what is there now was looked through too soon.
  if ((await said()) !== before) await forgetErased(fs, dir);
  if (both.length > 0) await savingEnds(fs, dir, both, "history");
}

/**
 * End a save to the table in `dir` that was cut short, by this app or
 * another: true when there was one. Nothing for a table this app is saving
 * now. Doing it again does nothing.
 */
export function finishSave(fs: TableFs, dir: string): Promise<boolean> {
  return inTurn(dir, async () => {
    if (onItsWay.has(dir)) return false;
    const path = joinPath(dir, TableEntry.saving);
    const text = await fs.readText(path);
    if (text === null) {
      // Ended as it began, or as it ended: what it left half written may hold something erased since.
      if (await leftHalfWritten(fs, dir)) await forgetErased(fs, dir);
      return false;
    }
    const table = await readTable(fs, dir);
    const { events } = parseEditLog(text, new Erased(table.erased, table.schema));
    const { table: now, found } = withEdits(table, events);
    // As they'd be written the first time: those the history has aren't added again.
    await addToHistory(fs, dir, [...events.map(({ saved: _, ...event }: SaidEvent) => event as EditEvent), ...found], undefined, true);
    if (now !== table) await writeTableTo(fs, dir, now);
    await fs.remove(path);
    await forgetErased(fs, dir);
    return true;
  });
}

async function leftHalfWritten(fs: TableFs, dir: string): Promise<boolean> {
  for (const inside of ["", TableEntry.rowsDir, "cells", TableEntry.history, TableEntry.bodies]) {
    if ((await fs.list(joinPath(dir, inside)))?.some((e) => !e.directory && e.name.endsWith(".tmp"))) return true;
  }
  return false;
}

/** A page as its file holds it: "" for none. */
const pageText = (text: string | undefined): string => (text ? normaliseBody(text) : "");
const isEmpty = (v: unknown) => v === undefined || v === null || v === "";
const same = (a: unknown, b: unknown): boolean => (isEmpty(a) && isEmpty(b)) || a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** A row with what hangs from it, as one thing to compare: null for one that isn't there. */
interface Whole {
  row: Row;
  cells: RowCells;
  page: string;
}

/** What an event is of: a value, a cell's formula or its note, a page; and the row itself. */
type Part = `${"set" | "formula" | "note"} ${string}` | "page";
function partOf(whole: Whole | null, part: Part): unknown {
  if (whole === null) return undefined;
  if (part === "page") return whole.page;
  const [kind, field] = [part.slice(0, part.indexOf(" ")), part.slice(part.indexOf(" ") + 1)];
  return kind === "set" ? whole.row[field] : whole.cells[field]?.[kind === "formula" ? "expr" : "note"];
}

function withPart(whole: Whole, part: Part, to: unknown, after: string[] | undefined): Whole {
  if (part === "page") return { ...whole, page: (to as string | undefined) ?? "" };
  const [kind, field] = [part.slice(0, part.indexOf(" ")), part.slice(part.indexOf(" ") + 1)];
  if (kind === "set") {
    const row: Row = { ...whole.row, [field]: to };
    if (isEmpty(to)) delete row[field];
    else if (after) row[AFTER_ERASING] = [...new Set([...((row[AFTER_ERASING] as string[] | undefined) ?? []), ...after])];
    return { ...whole, row };
  }
  const key = kind === "formula" ? "expr" : "note";
  const cell = { ...whole.cells[field], [key]: to as string | undefined, ...(after ? { [AFTER_ERASING]: after } : {}) };
  if (isEmpty(to)) delete cell[key];
  const cells = { ...whole.cells, [field]: cell };
  if (isEmpty(cell.expr) && isEmpty(cell.note)) delete cells[field];
  return { ...whole, cells };
}

const partsOf = (whole: Whole): [Part, unknown][] => [
  ...Object.entries(whole.row).flatMap(([f, v]): [Part, unknown][] => (f === "id" || f === AFTER_ERASING ? [] : [[`set ${f}`, v]])),
  ...Object.entries(whole.cells).flatMap(([f, c]): [Part, unknown][] => [...(isEmpty(c.expr) ? [] : [[`formula ${f}`, c.expr] as [Part, unknown]]), ...(isEmpty(c.note) ? [] : [[`note ${f}`, c.note] as [Part, unknown]])]),
];

/**
 * A table with these edits, whichever of them it has. One is made where the
 * table is as it was before it, and nowhere else: a value that is neither
 * what an edit left nor what it found was changed by someone since, and
 * stays. `found` says so to the history: that it was found so, and not who
 * did it, as nothing tells.
 */
export function withEdits(table: ParsedTable, events: readonly EditEvent[]): { table: ParsedTable; found: EditEvent[] } {
  const fields = new Set(table.schema.fields.filter((f) => !f.computed).map((f) => f.name));
  const rows = new Map(table.rows.map((r) => [r.id, r]));
  const cellsOf = new Map<string, CellFormula[]>();
  for (const c of table.cells ?? []) cellsOf.set(c.id, [...(cellsOf.get(c.id) ?? []), c]);
  const byRow = new Map<string, EditEvent[]>();
  for (const e of events) byRow.set(e.row, [...(byRow.get(e.row) ?? []), e]);

  const made = new Map<string, Whole | null>();
  const found: EditEvent[] = [];
  for (const [id, mine] of byRow) {
    const row = rows.get(id);
    const was: Whole | null = row
      ? { row, cells: Object.fromEntries((cellsOf.get(id) ?? []).map(({ id: _, field, ...rest }) => [field, rest])), page: pageText(table.bodies?.[id]) }
      : null;
    let now = was;
    // What it comes to if they're all made: whether the row is there, and each part of it they are about.
    let there: boolean | undefined;
    const last = new Map<Part, { to: unknown; by: EditEvent }>();
    for (const e of mine) {
      if (e.op === "insert") {
        const whole: Whole = { row: { ...e.values, id }, cells: e.cells ?? {}, page: now?.page ?? "" };
        there = true;
        last.clear();
        for (const [part, to] of partsOf(whole)) last.set(part, { to, by: e });
        now ??= whole;
      } else if (e.op === "delete") {
        there = false;
        last.clear();
        now = null;
      } else {
        if (e.op !== "page" && !fields.has(e.field)) continue;
        const part: Part = e.op === "page" ? "page" : `${e.op} ${e.field}`;
        const to = e.op === "page" ? pageText(e.to) : e.to;
        last.set(part, { to, by: e });
        const has = partOf(now, part);
        const { saved } = e as SaidEvent;
        if (now && (same(has, e.op === "page" ? pageText(e.from) : e.from) || (saved !== undefined && has === pageText(saved)))) now = withPart(now, part, to, e.op === "page" ? undefined : e[AFTER_ERASING]);
      }
    }
    const hasAll = (whole: Whole | null) => (there === undefined || there === (whole !== null)) && (whole === null || [...last].every(([part, { to }]) => same(partOf(whole, part), to)));
    // The table has them all already, in the place and the words it has them.
    if (hasAll(was)) continue;
    if (now !== was) made.set(id, now);
    if (now === null) continue;
    for (const [part, { to, by }] of last) {
      const has = partOf(now, part);
      if (same(has, to)) continue;
      const op = part === "page" ? "page" : (part.slice(0, part.indexOf(" ")) as "set" | "formula" | "note");
      const field = part === "page" ? undefined : part.slice(part.indexOf(" ") + 1);
      const after = field === undefined ? undefined : afterErasing(table, id, field);
      // Its id is made from the edit it follows, so that doing this again says it once.
      found.push({ id: `${by.id}-found`, at: new Date().toISOString(), found: true, op, row: id, ...(field === undefined ? {} : { field }), ...(isEmpty(to) ? {} : { from: to }), ...(isEmpty(has) ? {} : { to: has }), ...(after ? { [AFTER_ERASING]: after } : {}) } as EditEvent);
    }
  }
  if (made.size === 0) return { table, found };

  const left = (id: string) => !made.has(id);
  const kept = table.rows.flatMap((r) => (left(r.id) ? [r] : made.get(r.id) ? [made.get(r.id)!.row] : []));
  const added = [...made].flatMap(([id, whole]) => (whole && !rows.has(id) ? [whole.row] : []));
  const cells = [
    ...(table.cells ?? []).filter((c) => left(c.id)),
    ...[...made].flatMap(([id, whole]) => Object.entries(whole?.cells ?? {}).map(([field, c]): CellFormula => ({ id, field, ...c }))),
  ];
  const bodies = { ...table.bodies };
  for (const [id, whole] of made) {
    if (whole && whole.page !== "") bodies[id] = whole.page;
    else delete bodies[id];
  }
  return {
    table: { ...table, rows: [...kept, ...added], ...(table.cells || cells.length > 0 ? { cells } : {}), ...(table.bodies || Object.keys(bodies).length > 0 ? { bodies } : {}) },
    found,
  };
}
