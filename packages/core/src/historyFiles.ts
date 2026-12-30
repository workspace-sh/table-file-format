// A table's edit history as files in its `history/` folder (SPEC section 14):
// named, ordered and split as its rows files are, so erasing a row writes
// again only the files that hold it.

import { parseErasedText, Erased } from "./erase.js";
import { serializeEditEvents, type EditEvent } from "./edit-log.js";
import { TableEntry } from "./layout.js";
import { parseSchemaText } from "./parse-text.js";
import { FIRST_ROWS_FILE, nameAfter, ROWS_FILE_BYTES, rowsFileOrder, utf8Length } from "./rowFiles.js";
import { joinPath, type TableFs } from "./io.js";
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
 * Add events to a table's history. What's there is kept, and given a line end
 * first when it has none.
 */
export async function appendHistoryTo(fs: TableFs, tableDir: string, events: readonly EditEvent[], limit: number = ROWS_FILE_BYTES): Promise<void> {
  const kept = await eventsKept(fs, tableDir, events);
  if (kept.length === 0) return;
  const dir = joinPath(tableDir, TableEntry.history);
  await fs.mkdir(dir);
  const names = await historyFilesOf(fs, tableDir);
  const last = names.length > 0 ? ((await fs.readText(joinPath(dir, names.at(-1)!))) ?? "") : "";
  const name = historyFileFor(names, utf8Length(last), limit);
  await fs.writeText(joinPath(dir, name), joinedLines([name === names.at(-1) ? last : "", serializeEditEvents(kept)]));
}
