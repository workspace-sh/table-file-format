// A table's edit history as files in its `history/` folder (SPEC section 14):
// named, ordered and split as its rows files are, so erasing a row writes
// again only the files that hold it.

import { parseErasedText, Erased } from "./erase.js";
import { serializeEditEvents, type EditEvent } from "./edit-log.js";
import { TableEntry } from "./layout.js";
import { parseSchemaText } from "./parse-text.js";
import { FIRST_ROWS_FILE, nameAfter, ROWS_FILE_BYTES, rowsFileOrder, utf8Length } from "./rowFiles.js";
import { joinPath, type TableFs } from "./io.js";
import { savingToHistory } from "./saving.js";
import type { TableSchema } from "./types.js";

/** Files' texts as one, a line end between where a file had none. */
export const joinedLines = (texts: readonly string[]): string => texts.map((t) => (t === "" || t.endsWith("\n") ? t : `${t}\n`)).join("");

/** The names of a table's history files, in order. */
export async function historyFilesOf(fs: TableFs, tableDir: string): Promise<string[]> {
  return rowsFileOrder(((await fs.list(joinPath(tableDir, TableEntry.history))) ?? []).filter((e) => !e.directory).map((e) => e.name));
}

/** A table's whole history, its files one after another; null when it has none. Its events are `parseEditLog`'s to read. */
export async function readHistory(fs: TableFs, tableDir: string): Promise<string | null> {
  const names = await historyFilesOf(fs, tableDir);
  if (names.length === 0) return null;
  const texts: string[] = [];
  for (const name of names) texts.push((await fs.readText(joinPath(tableDir, TableEntry.history, name))) ?? "");
  return joinedLines(texts);
}

/** A history's text as the files it's written in: a new one is started once the one before has passed `limit` bytes. */
export function layoutHistory(text: string, limit: number = ROWS_FILE_BYTES): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  let name = FIRST_ROWS_FILE;
  let lines: string[] = [];
  let bytes = 0;
  const end = () => {
    if (lines.length > 0) out.push({ name, text: lines.join("\n") + "\n" });
    lines = [];
  };
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    if (bytes >= limit) {
      end();
      name = nameAfter(name);
      bytes = 0;
    }
    lines.push(line);
    bytes += utf8Length(line) + 1;
  }
  end();
  return out;
}

/** Where events added now go: the last history file, or the next once that one has passed the limit. */
export function historyFileFor(names: readonly string[], lastBytes: number, limit: number = ROWS_FILE_BYTES): string {
  const last = names.at(-1);
  return last === undefined ? FIRST_ROWS_FILE : lastBytes >= limit ? nameAfter(last) : last;
}

/** Events without what the table in `tableDir` has erased: one made before an erasure may be written after it. */
export async function eventsKept(fs: Pick<TableFs, "readText">, tableDir: string, events: readonly EditEvent[]): Promise<EditEvent[]> {
  const said = await fs.readText(joinPath(tableDir, TableEntry.erased));
  if (said === null) return [...events];
  const path = joinPath(tableDir, TableEntry.schema);
  const schema = parseSchemaText<TableSchema>(path, (await fs.readText(path)) ?? "");
  const erased = new Erased(parseErasedText(said, [], []), schema);
  return events.map((e) => erased.event(e)).filter((e): e is EditEvent => e !== null);
}

/**
 * The events `text` doesn't have: one written before what followed it failed
 * (packing a single file) is given again, as it was. By its whole line, so
 * one cut short is written again.
 */
export function notIn(text: string, events: readonly EditEvent[]): EditEvent[] {
  return events.filter((event) => !text.includes(serializeEditEvents([event]).trimEnd()));
}

/** Events there was an attempt to write: the history is read for them when they're given again, and only then. */
const attempted = new WeakSet<EditEvent>();

/**
 * What of the events given is still to be written: none that got there when
 * it was tried before (`written` reads what's there, only where one was), and
 * none for something erased since. Those given are marked as tried, so call it
 * as they're about to be written.
 */
export async function eventsToWrite(fs: Pick<TableFs, "readText">, tableDir: string, given: readonly EditEvent[], written: () => string | null | Promise<string | null>): Promise<EditEvent[]> {
  const there = given.some((event) => attempted.has(event)) ? await written() : null;
  // As they'd be written now: one that lost a field to an erasure is in the files without it, too.
  const events = await eventsKept(fs, tableDir, given);
  for (const event of given) attempted.add(event);
  return there === null ? events : notIn(there, events);
}

/**
 * Add events to a table's history. What's there is kept, and given a line end
 * first when it has none. Given again after a try that failed, those that got
 * there aren't added twice.
 */
export function appendHistoryTo(fs: TableFs, tableDir: string, events: readonly EditEvent[], limit: number = ROWS_FILE_BYTES): Promise<void> {
  return savingToHistory(fs, tableDir, events, () => addToHistory(fs, tableDir, events, limit));
}

/** The same, with nothing said of it first: for a save that's being ended (saving.ts). `again`: some may be there already. */
export async function addToHistory(fs: TableFs, tableDir: string, events: readonly EditEvent[], limit: number = ROWS_FILE_BYTES, again = false): Promise<void> {
  if (again) for (const event of events) attempted.add(event);
  const kept = await eventsToWrite(fs, tableDir, events, () => readHistory(fs, tableDir));
  if (kept.length === 0) return;
  const dir = joinPath(tableDir, TableEntry.history);
  await fs.mkdir(dir);
  const names = await historyFilesOf(fs, tableDir);
  const last = names.length > 0 ? ((await fs.readText(joinPath(dir, names.at(-1)!))) ?? "") : "";
  const name = historyFileFor(names, utf8Length(last), limit);
  // Whole, then put in its place: ended in the middle of it, the history there was is still there.
  const path = joinPath(dir, name);
  await fs.writeText(`${path}.tmp`, joinedLines([name === names.at(-1) ? last : "", serializeEditEvents(kept)]));
  await fs.rename(`${path}.tmp`, path);
}
