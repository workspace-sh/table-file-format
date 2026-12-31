// Erasing from a table's files (SPEC section 15). `erased.ndjson` is written
// first, so whatever stops this part-way, what was erased is already said and
// no reader gives it back; doing it again finishes it.

import { ERASED_FILE, Erased, erasedText, newErasures, parseErasedText, pointsAt, type ToErase } from "./erase.js";
import { CELLS_DIR } from "./cells.js";
import { packTableFileFrom, tableFormOf, unpackTableFileTo } from "./document.js";
import { joinPath, memoryFs, type TableFs } from "./io.js";
import { bodyFileName, BundleEntry, rowIdOfBodyFile, rowTitleIn, TableEntry } from "./layout.js";
import { parseSchemaText, UnreadableSchemaError } from "./parse-text.js";
import { ROWS_DIR, rowsFileOrder } from "./rowFiles.js";
import type { Erasure, ParsedTable, Row, TableSchema, ValidationError } from "./types.js";

/** What `erased.ndjson` in a table's folder says; nothing when it isn't there. */
export async function readErased(fs: Pick<TableFs, "readText">, tableDir: string, diagnostics: ValidationError[] = []): Promise<Pick<ParsedTable, "erased" | "unreadErased">> {
  const text = await fs.readText(joinPath(tableDir, TableEntry.erased));
  if (text === null) return {};
  const unreadErased: string[] = [];
  const erased = parseErasedText(text, diagnostics, unreadErased);
  return { erased, ...(unreadErased.length > 0 ? { unreadErased } : {}) };
}

async function schemaIn(fs: TableFs, tableDir: string): Promise<TableSchema> {
  const path = joinPath(tableDir, TableEntry.schema);
  const text = await fs.readText(path);
  if (text === null) throw new UnreadableSchemaError(path, `there's no ${TableEntry.schema}`);
  return parseSchemaText<TableSchema>(path, text);
}

/** A file replaced whole, so a reader sees the old one or the new one. */
async function replace(fs: TableFs, path: string, text: string): Promise<void> {
  await fs.writeText(`${path}.tmp`, text);
  await fs.rename(`${path}.tmp`, path);
}

/** A table folder's files that hold lines or text, by their paths in it. */
async function textFiles(fs: TableFs, dir: string): Promise<{ path: string; kind: "rows" | "lines" | "page" }[]> {
  const names = async (inside: string) => ((await fs.list(joinPath(dir, inside))) ?? []).filter((e) => !e.directory).map((e) => e.name);
  const out: { path: string; kind: "rows" | "lines" | "page" }[] = [];
  for (const n of rowsFileOrder(await names(ROWS_DIR))) out.push({ path: `${ROWS_DIR}/${n}`, kind: "rows" });
  const top = await names("");
  if (top.includes(TableEntry.rows)) out.push({ path: TableEntry.rows, kind: "rows" });
  for (const n of rowsFileOrder(await names(CELLS_DIR))) out.push({ path: `${CELLS_DIR}/${n}`, kind: "lines" });
  if (top.includes(TableEntry.held)) out.push({ path: TableEntry.held, kind: "lines" });
  if (top.includes(TableEntry.answers)) out.push({ path: TableEntry.answers, kind: "lines" });
  if (top.includes(TableEntry.saving)) out.push({ path: TableEntry.saving, kind: "lines" });
  for (const n of rowsFileOrder(await names(TableEntry.history))) out.push({ path: `${TableEntry.history}/${n}`, kind: "lines" });
  for (const n of (await names(TableEntry.bodies)).sort()) if (rowIdOfBodyFile(n) !== null) out.push({ path: `${TableEntry.bodies}/${n}`, kind: "page" });
  return out;
}

export interface EraseOptions {
  /**
   * Attachments the table has that aren't in its folder, by their names in
   * `attachments/`: a single file unpacked without them. Which of them are
   * still wanted comes back (`left`).
   */
  left?: Iterable<string>;
}

export interface Forgotten {
  /** Whether any file held something that was erased. */
  changed: boolean;
  /** Of the attachments given as `left`, those still pointed at, or that nothing erased pointed at. */
  left: string[];
}

/**
 * Take out of a table's files everything its `erased.ndjson` says was erased:
 * its rows, cells, held entries, answers, history and pages, files half
 * written, lines that can't be read and name an erased row, and attachments
 * nothing else points at. For a folder that was just erased from, and for one
 * something may have come back to (a merge, a file service's old copy).
 * A table's index is its host's to forget (`forgetInIndex`).
 */
export async function forgetErased(fs: TableFs, tableDir: string, options: EraseOptions = {}): Promise<Forgotten> {
  const left = [...(options.left ?? [])];
  const said = await readErased(fs, tableDir);
  if (!said.erased?.length) return { changed: false, left };
  const schema = await schemaIn(fs, tableDir);
  const erased = new Erased(said.erased, schema);
  const at = (path: string) => joinPath(tableDir, path);
  let changed = false;

  // Files left half written by a save that was cut short: read by nobody, and holding what it was writing.
  for (const inside of ["", ROWS_DIR, CELLS_DIR, TableEntry.history, TableEntry.bodies]) {
    for (const e of (await fs.list(joinPath(tableDir, inside))) ?? []) {
      if (e.directory || !e.name.endsWith(".tmp")) continue;
      const path = joinPath(tableDir, inside, e.name);
      if (!erased.inUnreadable(e.name) && !erased.mayBeIn((await fs.readText(path)) ?? "")) continue;
      await fs.remove(path);
      changed = true;
    }
  }

  // What went, to find the attachments only it pointed at.
  const gone: string[] = [];
  // Rows with an erased field, as they are now: what their pages are named after.
  const renamed = new Map<string, Row>();
  const files = await textFiles(fs, tableDir);
  let rowsLeft = files.filter((f) => f.kind === "rows").length;
  for (const { path, kind } of files) {
    if (kind === "page") {
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (!erased.isPage(name)) continue;
      gone.push((await fs.readText(at(path))) ?? "");
      await fs.remove(at(path));
      changed = true;
      continue;
    }
    const was = (await fs.readText(at(path))) ?? "";
    const now = erased.fileText(path, was);
    if (kind === "rows" && !erased.onlyRows && erased.mayBeIn(now)) {
      for (const line of now.split("\n")) {
        const row = rowIn(line);
        if (row && erased.has(row.id) && !renamed.has(row.id)) renamed.set(row.id, row);
      }
    }
    if (now === was) continue;
    changed = true;
    const kept = new Set(now.split("\n"));
    for (const line of was.split("\n")) if (!kept.has(line)) gone.push(line);
    // A table keeps one rows file, even with no rows in it.
    if (now.trim() === "" && (kind !== "rows" || rowsLeft > 1)) {
      if (kind === "rows") rowsLeft--;
      await fs.remove(at(path));
    } else await replace(fs, at(path), now.trim() === "" ? "" : now);
  }

  if (await namePages(fs, tableDir, erased, schema, renamed)) changed = true;
  for (const inside of [CELLS_DIR, TableEntry.history, TableEntry.bodies]) if ((await fs.list(at(inside)))?.length === 0) await fs.remove(at(inside));

  // Attachments: gone when something erased pointed at them and nothing kept does.
  const stored = ((await fs.list(at(TableEntry.attachments))) ?? []).filter((e) => !e.directory).map((e) => e.name);
  const texts = gone.flatMap(textsOfLine);
  const lost = await notPointedAt(fs, tableDir, [...stored, ...left].filter((file) => texts.some((t) => pointsAt(t, file))));
  for (const file of stored) if (lost.has(file)) await fs.remove(at(`${TableEntry.attachments}/${file}`));
  return { changed, left: left.filter((file) => !lost.has(file)) };
}

/** Of these attachments, by name, those nothing in the table points at. */
export async function notPointedAt(fs: TableFs, tableDir: string, files: readonly string[]): Promise<Set<string>> {
  let lost = new Set(files);
  if (lost.size === 0) return lost;
  for (const { path } of await textFiles(fs, tableDir)) {
    const text = (await fs.readText(joinPath(tableDir, path))) ?? "";
    lost = new Set([...lost].filter((file) => !pointsAt(text, file) && !pointsAt(text, JSON.stringify(file).slice(1, -1))));
  }
  return lost;
}

/** A page is named after its row's title: one whose title was erased takes the name its row gives it now. */
async function namePages(fs: TableFs, tableDir: string, erased: Erased, schema: TableSchema, rows: ReadonlyMap<string, Row>): Promise<boolean> {
  const dir = joinPath(tableDir, TableEntry.bodies);
  const pages = new Map<string, string[]>();
  for (const e of [...((await fs.list(dir)) ?? [])].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const id = e.directory ? null : rowIdOfBodyFile(e.name);
    if (id !== null && erased.has(id)) pages.set(id, [...(pages.get(id) ?? []), e.name]);
  }
  let changed = false;
  for (const [id, names] of pages) {
    const row = rows.get(id);
    const name = bodyFileName(id, row && rowTitleIn(schema.fields, row));
    if (names.length === 1 && names[0] === name) continue;
    // Two for one row (a merge): the one a reader takes.
    await replace(fs, joinPath(dir, name), (await fs.readText(joinPath(dir, names.at(-1)!))) ?? "");
    for (const old of names) if (old !== name) await fs.remove(joinPath(dir, old));
    changed = true;
  }
  return changed;
}

function rowIn(line: string): Row | null {
  try {
    const v = JSON.parse(line) as unknown;
    return typeof v === "object" && v !== null && typeof (v as Row).id === "string" ? (v as Row) : null;
  } catch {
    return null;
  }
}

/** The texts in a line's values, or the line itself when it isn't JSON. */
function textsOfLine(line: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return [line];
  }
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) Object.values(v).forEach(walk);
  };
  walk(value);
  return out;
}

/** Erase from a table's folder: said in its `erased.ndjson` first, then taken out of every file. */
export async function eraseInFolder(fs: TableFs, tableDir: string, erased: readonly Erasure[], options: EraseOptions = {}): Promise<Forgotten> {
  const said = await readErased(fs, tableDir);
  const text = erasedText({ ...said, erased: [...(said.erased ?? []), ...erased] });
  const path = joinPath(tableDir, ERASED_FILE);
  if (text !== null && (await fs.readText(path)) !== text) await replace(fs, path, text);
  return forgetErased(fs, tableDir, options);
}

/** What an index leaves in a bundle's folder (section 8). */
const isIndexFile = (name: string): boolean => name.startsWith(BundleEntry.index);

/**
 * Erase rows, or single fields of rows, from one table of the `.table` at
 * `path`, a folder or a single file, that nothing has open: its files are
 * read, erased from and written. A folder's `index.sqlite` goes, to be made
 * again; an app that holds one open erases through the table it holds.
 */
export async function eraseInDocument(fs: TableFs, path: string, table: string, what: readonly ToErase[], given: { on: string; reason: Erasure["reason"] }): Promise<Erasure[]> {
  const form = await tableFormOf(fs, path);
  if (form === null) throw new Error(`${path} isn't there`);
  if (form === "folder") {
    const dir = joinPath(path, BundleEntry.tables, table);
    const erased = newErasures(await schemaIn(fs, dir), what, given);
    await eraseInFolder(fs, dir, erased);
    for (const e of (await fs.list(path)) ?? []) if (!e.directory && isIndexFile(e.name)) await fs.remove(joinPath(path, e.name));
    return erased;
  }
  // Unpacked and packed again in memory: nothing of it touches the disk but the new file, put over the old one.
  const name = path.slice(path.lastIndexOf("/") + 1);
  const memory = memoryFs();
  await unpackTableFileTo(memory, (await fs.readBytes!(path))!, "work");
  const dir = joinPath("work", BundleEntry.tables, table);
  const erased = newErasures(await schemaIn(memory, dir), what, given);
  await eraseInFolder(memory, dir, erased);
  await packTableFileFrom(memory, "work", name);
  const staged = `${path}.tmp`;
  await fs.writeBytes!(staged, (await memory.readBytes!(name))!);
  await fs.rename(staged, path);
  return erased;
}
