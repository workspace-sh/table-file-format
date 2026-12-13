// One row added to a `.table` folder, for an app that takes rows in and never opens the table: a form's
// entries, a log. What an app that edits a table uses is `writeTableTo` (./io).

import { strToU8 } from "fflate";

import { joinPath, type TableFs } from "./io.js";
import { TableEntry } from "./layout.js";
import { parseSchemaText, UnreadableSchemaError } from "./parse-text.js";
import { appendedRow, LEGACY_ROWS_FILE, ROWS_DIR, rowsFileOrder, utf8Length } from "./rowFiles.js";
import type { Row, TableSchema } from "./types.js";

/** The rows being added now, by file system and table, so that two added at once each wait their turn. */
const adding = new WeakMap<TableFs, Map<string, Promise<void>>>();

/**
 * Adds `row` at the end of the table in `tableDir` (`<name>.table/tables/<table>`), writing only its
 * last rows file, or the next one when that's full, staged and renamed as SPEC section 1 asks: a reader
 * sees the file before or after, and a failure leaves it as it was. The files are then what the writer
 * gives for the same rows (`appendedRow`).
 *
 * The row isn't checked (`acceptEntry` does that for a form's entry), nor is its id looked for. Rows
 * added through one `fs` wait their turn; another process writing the same table at once isn't waited
 * for, and one of the two would be lost, so a table has one writer.
 */
export async function appendRow(fs: TableFs, tableDir: string, row: Row): Promise<void> {
  const turns = adding.get(fs) ?? new Map<string, Promise<void>>();
  adding.set(fs, turns);
  const before = turns.get(tableDir) ?? Promise.resolve();
  const mine = before.catch(() => {}).then(() => append(fs, tableDir, row));
  turns.set(tableDir, mine);
  try {
    await mine;
  } finally {
    if (turns.get(tableDir) === mine) turns.delete(tableDir);
  }
}

async function append(fs: TableFs, tableDir: string, row: Row): Promise<void> {
  const schemaPath = joinPath(tableDir, TableEntry.schema);
  const schemaText = await fs.readText(schemaPath);
  if (schemaText === null) throw new UnreadableSchemaError(schemaPath, `there's no ${TableEntry.schema}`);
  const schema = parseSchemaText<TableSchema>(schemaPath, schemaText);

  const dir = joinPath(tableDir, ROWS_DIR);
  const listed = await fs.list(dir);
  if (listed === null) {
    if ((await fs.readText(joinPath(tableDir, LEGACY_ROWS_FILE))) !== null) throw new Error(`${tableDir} keeps its rows in ${LEGACY_ROWS_FILE}, as an earlier version of the format does: save it whole before adding to it`);
    await fs.mkdir(dir);
  }

  // The last file with anything in it, and the empty ones after it. Read as bytes where that can be
  // done, so a line that isn't UTF-8 is put back as it was.
  const asBytes = fs.readBytes !== undefined && fs.writeBytes !== undefined;
  const names = rowsFileOrder((listed ?? []).filter((e) => !e.directory).map((e) => e.name));
  const files: { name: string; bytes: number; ended: boolean }[] = [];
  let held: Uint8Array | string = "";
  for (const name of names.reverse()) {
    const path = joinPath(dir, name);
    held = (asBytes ? await fs.readBytes!(path) : await fs.readText(path)) ?? "";
    files.push({ name, bytes: typeof held === "string" ? utf8Length(held) : held.length, ended: held.length === 0 || (typeof held === "string" ? held.endsWith("\n") : held[held.length - 1] === 10) });
    if (held.length > 0) break;
  }

  const added = appendedRow(files, row, schema);
  const target = joinPath(dir, added.name);
  const tmp = `${target}.tmp`;
  try {
    if (added.starts || typeof held === "string") await fs.writeText(tmp, added.starts ? added.text : `${held as string}${added.text}`);
    else {
      const end = strToU8(added.text);
      const whole = new Uint8Array(held.length + end.length);
      whole.set(held);
      whole.set(end, held.length);
      await fs.writeBytes!(tmp, whole);
    }
    await fs.rename(tmp, target);
  } catch (err) {
    // The table is as it was; a stray temporary file would be ignored, and is cleared away if it can be.
    await Promise.allSettled([fs.remove(tmp)]);
    throw err;
  }
}
