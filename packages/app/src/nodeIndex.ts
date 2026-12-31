// A bundle's index on disk, for a Node app (Linux): `index.sqlite` at the
// bundle's root (SPEC section 8), built from a table's files without ever
// holding its rows, kept fresh as rows are edited, and saved back to
// its rows files. Nothing here draws: an app runs it off the thread that
// does (apps/linux's index worker), or in place for a test.

import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { alterIndex, builtPlace, rowIdOfBodyFile, buildIndex, buildSearchIndex, CELLS_DIR, fillIndex, FIRST_ROWS_FILE, parseCellsText, storedCellsText, type CellFormula, type ParsedTable, LEGACY_ROWS_FILE, rowsBeingBuilt, rowsPlaced, rowsFileOrder, ROWS_DIR, ROWS_FILE_BYTES, isIndexStale, checkOf, indexCheck, indexKey, type IndexCheck, queryIndex, setIndexKey, storedRowLines, storedRows, type Row, type SqlDriver, type TableSchema, type View } from "@workspace.sh/table-core";
import { type Erasure, Erased, forgetErased, forgetInIndex, parseErasedText, TableEntry } from "@workspace.sh/table-core";
import { readTable } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { openNodeDatabase } from "@workspace.sh/table-core/sqlite-node";

import { canBeIndexed, INDEXED_FROM, pagesOf } from "./indexed.ts";
import { indexEditWithout } from "./erasing.ts";
import { rowFilePlacer, rowFileStarts, setRowFileStarts } from "./rowFilesIndexed.ts";
import { FILES_CHANGED, NOT_TAKEN_IN, rowsServer, type RowsRequest } from "./remoteRows.ts";

/** What an app asks of a bundle's index: the indexer's SqlDriver, and the work on files that goes with it. */
export interface IndexHost extends SqlDriver {
  /**
   * Make table `name`'s index fresh for the files in `tableDir`, building
   * it when it is missing or stale, and say how many rows it has.
   * `onProgress` hears how many rows are in, of how many, while it builds.
   */
  ensure(name: string, tableDir: string, onProgress?: (done: number, total: number) => void): Promise<number>;
  /** Rows of a table still being read, in file order, from those in so far (core's rowsBeingBuilt). */
  peek(name: string, start: number, end: number): Promise<Row[]>;
  /** A view's rows, or edits to rows, asked in one message each (remoteViewRows, remoteEdits): the indexer runs where the index is. */
  rows(request: RowsRequest): Promise<unknown>;
  /**
   * Make what's left of table `name`'s search index, which a build leaves
   * for after: the table is read and answering before a search has its
   * own index, and until then a search reads every row's text. Resolves
   * when it's whole; safe to ask of one that already is.
   */
  search(name: string): Promise<void>;
  /** Table `name`'s rows as checked once its index was made (#867, step 2c), stale or not; null when there's none to go by. */
  checked(name: string): Promise<IndexCheck | null>;
  /**
   * Check table `name`'s rows from its index, a step at a time, unless they've been checked as they
   * are; resolves with the check kept (null when none could be made). `pages`: the ids of its rows
   * with a page, as the table read has them.
   */
  check(name: string, schema: TableSchema, pages?: readonly string[]): Promise<IndexCheck | null>;
  /** Make table `name`'s index again from the files in `tableDir`, whatever it holds: after a change to its fields it can't `alter`. */
  build(name: string, tableDir: string, onProgress?: (done: number, total: number) => void): Promise<number>;
  /**
   * After edits: write the table's rows out of the index to its
   * rows files (when `rows` is true), without the keys in `omit`
   * (fields the table no longer has), and say the index is fresh for the
   * files as they now are.
   *
   * With turns to take (IndexHostOptions.turn), reads and edits are
   * answered while it writes. An edit to the table made meanwhile stops
   * it, the file left as it was: false then, and it's asked again after
   * the edit. `whole` is the save a build is about to read, which nothing
   * stops; the caller holds edits for it.
   */
  save(name: string, tableDir: string, rows: boolean, omit?: string[], whole?: boolean): Promise<boolean>;
  /**
   * After a change to table `name`'s fields from `from` to `to`: change its
   * index where it is (core's alterIndex), answering for `to` at once.
   * False when it can't, and it's to be built again. `restore`: fields an
   * undo brings back, with the values the index kept hidden.
   */
  alter(name: string, from: TableSchema, to: TableSchema, options?: { restore?: string[] }): Promise<boolean>;
  /**
   * Work out what a change of fields left to work out (core's fillIndex),
   * a step at a time behind whatever else is asked: until it's done, a
   * view sorted, filtered or grouped by those fields is worked out in
   * memory. Resolves when it's done; safe to ask when there's nothing to do.
   */
  fill(name: string, schema: TableSchema): Promise<void>;
  close(): Promise<void>;
}

/** Rows a build commits at a time (buildIndex's `commitEvery`). */
const BUILD_STEP = 20_000;

/** A table's rows files on disk, in file order (SPEC section 3, D51): its `rows/` files, or formatVersion 1's `rows.ndjson`. */
export function rowsFilesIn(tableDir: string): { name: string; path: string }[] {
  const dir = join(tableDir, ROWS_DIR);
  if (existsSync(dir) && statSync(dir).isDirectory()) return rowsFileOrder(readdirSync(dir)).map((name) => ({ name, path: join(dir, name) }));
  const legacy = join(tableDir, LEGACY_ROWS_FILE);
  return existsSync(legacy) ? [{ name: FIRST_ROWS_FILE, path: legacy }] : [];
}

/** How many rows a table's rows files hold: their lines that aren't blank. */
export async function countRows(tableDir: string): Promise<number> {
  let count = 0;
  for (const file of rowsFilesIn(tableDir)) {
    let blank = true;
    for await (const chunk of createReadStream(file.path)) {
      for (const byte of chunk as Buffer) {
        if (byte === 10) {
          if (!blank) count++;
          blank = true;
        } else if (byte !== 13 && byte !== 32 && byte !== 9) blank = false;
      }
    }
    if (!blank) count++;
  }
  return count;
}

/** Whether a table's rows are large enough to be worth counting: under this many bytes they can't hold `rows` rows. */
export function mayHoldRows(tableDir: string, rows: number): boolean {
  try {
    // A row is at least `{"id":"x"}` and a newline.
    return rowsFilesIn(tableDir).reduce((n, f) => n + statSync(f.path).size, 0) >= rows * 11;
  } catch {
    return false;
  }
}

/** A file as it is, without reading it: its size, its time to the finest the system gives, and which it is, as one put in its place is another whatever the clock says. */
const stampOf = (path: string, name: string): string => {
  const s = statSync(path, { bigint: true });
  return `${name}=${s.size}.${s.mtimeNs}.${s.ino}`;
};
const oneOf = (stamps: string[]): string => [...stamps].sort().join("\n");
/** What a save of a table's rows would write over (its rows files, its cells' own formulas, formatVersion 1's one file), as it is now: the same again means nothing has written it since. */
const filesStamp = (tableDir: string): string => {
  const inside = (dir: string) => (existsSync(join(tableDir, dir)) ? rowsFileOrder(readdirSync(join(tableDir, dir))).map((name) => `${dir}/${name}`) : []);
  const legacy = existsSync(join(tableDir, LEGACY_ROWS_FILE)) ? [LEGACY_ROWS_FILE] : [];
  return oneOf([...inside(ROWS_DIR), ...inside(CELLS_DIR), ...legacy].map((name) => stampOf(join(tableDir, name), name)));
};

/**
 * The files of each table in the `.table` folder at `dir`, as they are now:
 * said with a change made elsewhere to it (ChangesElsewhere.tell's `at`), for
 * its index to know one it hasn't been told of. Undefined where it can't be said.
 */
export function tablesStamp(dir: string): string | undefined {
  try {
    const tables = readdirSync(join(dir, "tables"), { withFileTypes: true }).filter((e) => e.isDirectory());
    return JSON.stringify(Object.fromEntries(tables.map((e) => [e.name, filesStamp(join(dir, "tables", e.name))])));
  } catch {
    return undefined;
  }
}

/** Of `tablesStamp`'s, one table's. */
const stampIn = (at: string | undefined, name: string): string | undefined => {
  try {
    return at === undefined ? undefined : (JSON.parse(at) as Record<string, string>)[name];
  } catch {
    return undefined;
  }
};

const bodyFiles = (tableDir: string): string[] => {
  try {
    return readdirSync(join(tableDir, "bodies"))
      .filter((name) => rowIdOfBodyFile(name) !== null)
      .sort();
  } catch {
    return [];
  }
};

/** A table's files as hashes. */
interface FileKeys {
  /** All of its content: its schema, its rows and its pages (SPEC section 8, "Staleness contract"). */
  content: string;
  /** What a save of its rows writes: its rows files and its cells' own formulas. */
  rows: string;
}

async function fileKeys(tableDir: string): Promise<FileKeys> {
  const content = createHash("sha256");
  const rows = createHash("sha256");
  const both = (data: string | Buffer) => {
    content.update(data);
    rows.update(data);
  };
  content.update(readFileSync(join(tableDir, "schema.json")));
  for (const file of rowsFilesIn(tableDir)) {
    both(`\0${file.name}\0`);
    for await (const chunk of createReadStream(file.path)) both(chunk as Buffer);
  }
  for (const name of bodyFiles(tableDir)) {
    content.update(`\0${name}\0`);
    content.update(readFileSync(join(tableDir, "bodies", name)));
  }
  // Cells' own formulas are part of what the index holds (D52).
  const cellsDir = join(tableDir, CELLS_DIR);
  if (existsSync(cellsDir)) {
    for (const name of rowsFileOrder(readdirSync(cellsDir))) {
      both(`\0cells/${name}\0`);
      both(readFileSync(join(cellsDir, name)));
    }
  }
  return { content: content.digest("hex"), rows: rows.digest("hex") };
}

/** A table's content as one hash: its schema, its rows and its pages (SPEC section 8, "Staleness contract"). */
export async function tableContentKey(tableDir: string): Promise<string> {
  return (await fileKeys(tableDir)).content;
}

/**
 * A table's rows for its index. A line that isn't a row stops the build: the
 * index writes the rows back out, and would leave that line out of the file
 * (#567), so such a table is held in memory instead, where it's kept.
 */
async function* rowsOf(tableDir: string, onRow: () => void, onFile: (name: string) => void = () => {}): AsyncIterable<Row> {
  for (const file of rowsFilesIn(tableDir)) {
    onFile(file.name);
    yield* rowsFrom(createReadStream(file.path), onRow, file.path.endsWith(LEGACY_ROWS_FILE) ? "its rows" : `${ROWS_DIR}/${file.name}`);
  }
}

async function* rowsFrom(input: NodeJS.ReadableStream, onRow: () => void = () => {}, strict: string | false = false): AsyncIterable<Row> {
  let at = 0;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    at++;
    if (line.trim().length === 0) continue;
    let row: unknown;
    try {
      row = JSON.parse(line);
    } catch {
      row = null;
    }
    if (row === null || typeof row !== "object" || Array.isArray(row) || typeof (row as Row).id !== "string" || (row as Row).id === "") {
      if (strict) throw new Error(`line ${at} of ${strict} couldn't be read`);
      // Shown meanwhile, it's skipped, as the reader skips it (SPEC section 3).
      continue;
    }
    onRow();
    yield row as Row;
  }
}

/**
 * A table's first `count` rows as its file has them, without reading the
 * rest: what an app shows while a large table's index is being made.
 */
export async function firstRows(tableDir: string, count: number): Promise<Row[]> {
  const rows: Row[] = [];
  const said = erasedIn(tableDir);
  const erased = new Erased(said === null ? [] : parseErasedText(said, [], []), said === null ? { fields: [] } : (JSON.parse(readFileSync(join(tableDir, "schema.json"), "utf8")) as TableSchema));
  for (const file of rowsFilesIn(tableDir)) {
    const input = createReadStream(file.path);
    try {
      for await (const read of rowsFrom(input)) {
        const row = erased.row(read);
        if (!row) continue;
        rows.push(row);
        if (rows.length >= count) return rows;
      }
    } finally {
      input.destroy();
    }
  }
  return rows;
}

/** Build table `name`'s index from the files in `tableDir`, streaming its rows. Resolves with how many went in. */
export async function buildTableIndex(db: SqlDriver, name: string, tableDir: string, onProgress?: (done: number, total: number) => void): Promise<number> {
  const schema = JSON.parse(readFileSync(join(tableDir, "schema.json"), "utf8")) as TableSchema;
  const keys = await fileKeys(tableDir);
  const key = keys.content;
  const total = onProgress ? await countRows(tableDir) : 0;
  const bodies: Record<string, string> = {};
  for (const file of bodyFiles(tableDir)) bodies[rowIdOfBodyFile(file)!] = readFileSync(join(tableDir, "bodies", file), "utf8");
  let done = 0;
  // Where each rows file starts, by the place its first row takes in the index (builtPlace).
  const files: { name: string; first: number }[] = [];
  onProgress?.(0, total);
  await buildIndex(db, {
    name,
    schema,
    rows: rowsOf(
      tableDir,
      () => {
        done++;
        if (done % 5000 === 0) onProgress?.(done, total);
      },
      (file) => files.push({ name: file, first: builtPlace(done + 1) }),
    ),
    bodies,
    key,
    cells: cellsIn(tableDir),
    // The search's own index is most of a build's time, and nothing waits on it (IndexHost.search).
    search: "later",
    // In steps: as one transaction the log beside the index grows as large as the index itself.
    commitEvery: BUILD_STEP,
  });
  await setRowFileStarts(db, name, files);
  await filesAre(db, name, keys);
  onProgress?.(done, total);
  return done;
}

// -- An app that ends before its edits are in the files --------------------
//
// An edit is made in the index, and the files are written from it a moment
// later. An app that's quit or killed between the two leaves the index ahead
// of its files. So the index says what the files were when they last agreed
// (`_files`), and which files a save was putting in place (`_saving`): opened
// again, a table whose files are still those has its edits written to them,
// and one whose save was cut short has it finished. Files changed by anything
// else since are the truth, as they always are.

const FILES = "create table if not exists _files(tbl text primary key, rows text not null, content text not null)";
const SAVING = "create table if not exists _saving(tbl text primary key, files text not null, at integer not null)";

/** Say table `name`'s files are `keys`, and hold what the index held when it was given the key `keys.content`. */
async function filesAre(db: SqlDriver, name: string, keys: FileKeys): Promise<void> {
  await db.exec(FILES);
  await db.run("insert or replace into _files(tbl, rows, content) values(?, ?, ?)", [name, keys.rows, keys.content]);
  await db.exec(SAVING);
  await db.run("delete from _saving where tbl = ?", [name]);
}

/** A file being written out of the index, beside the one it's for: named apart from core's writer's, as a sync may be writing the same file. */
const staged = (name: string): string => `${name}.index.tmp`;

/** Put the files of a save in place of the ones there: each `.tmp` over its file, and what's in none of them removed. */
function putInPlace(dir: string, names: readonly string[]): void {
  for (const name of names) if (existsSync(join(dir, staged(name)))) renameSync(join(dir, staged(name)), join(dir, name));
  const kept = new Set(names);
  for (const old of rowsFileOrder(readdirSync(dir))) if (!kept.has(old)) rmSync(join(dir, old), { force: true });
}

/**
 * Before table `name` is read again: the edits its index holds and its files
 * don't, written to them. Nothing when there are none, when the files were
 * changed by something else, or when the index isn't of the table's fields.
 */
async function writeWhatWasLeft(db: SqlDriver, name: string, tableDir: string, schema: TableSchema): Promise<void> {
  await db.exec(SAVING);
  const cut = (await db.all("select files, at from _saving where tbl = ?", [name]))[0];
  const dir = join(tableDir, ROWS_DIR);
  if (!existsSync(dir)) return;
  let interrupted = false;
  if (cut) {
    const names = JSON.parse(cut.files as string) as string[];
    // A file still waiting to be replaced, and written by something else since: that one is the truth.
    const since = names.some((n) => existsSync(join(dir, staged(n))) && existsSync(join(dir, n)) && statSync(join(dir, n)).mtimeMs > Number(cut.at));
    if (since) for (const n of names) rmSync(join(dir, staged(n)), { force: true });
    else {
      putInPlace(dir, names);
      interrupted = true;
    }
    await db.run("delete from _saving where tbl = ?", [name]);
  }
  // Half-written ones, from an app ended while it wrote them.
  for (const file of readdirSync(dir)) if (file.endsWith(".tmp")) rmSync(join(dir, file), { force: true });
  await db.exec(FILES);
  const agreed = (await db.all("select rows, content from _files where tbl = ?", [name]))[0];
  if (!agreed) return;
  if (!interrupted && (await indexKey(db, name)) === agreed.content) return;
  const now = await fileKeys(tableDir);
  if (!interrupted && now.rows !== agreed.rows) return;
  // The index as it is, whole: one half built, or of other fields, has no rows to give.
  if ((await indexKey(db, name)) === null || (await queryIndex(db, { name, schema })) === null) return;
  await saveTableRows(db, name, tableDir);
  const written = await fileKeys(tableDir);
  await filesAre(db, name, written);
  // Nothing but its rows had changed: the index is the files'. Else it's made again from them, which now have the edits.
  if (now.content === agreed.content) await setIndexKey(db, name, written.content);
}

/** The edits the index beside the bundle in `dir` holds and its files don't, written to them: for a bundle about to lose its index. */
export async function writeWhatIsLeft(dir: string): Promise<void> {
  const path = join(dir, "index.sqlite");
  if (!existsSync(path) || !existsSync(join(dir, "tables"))) return;
  const db = openNodeDatabase(path);
  try {
    for (const entry of readdirSync(join(dir, "tables"), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const tableDir = join(dir, "tables", entry.name);
      await writeWhatWasLeft(db, entry.name, tableDir, (await readTable(nodeFs, tableDir, { rows: "later" })).schema);
    }
  } finally {
    db.close();
  }
}

/** What a table's `erased.ndjson` says; null when there's none. */
const erasedIn = (tableDir: string): string | null => {
  const path = join(tableDir, TableEntry.erased);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

/**
 * Before table `name` is read: what was erased from it (SPEC section 15) is in none of its files,
 * whatever a merge put back, nor in its index, which is made again when it's news to it.
 */
async function forgetWhatWasErased(db: SqlDriver, name: string, tableDir: string): Promise<void> {
  if (erasedIn(tableDir) !== null) await forgetErased(nodeFs, tableDir);
  await forgetInIndex(db, name, erasedIn(tableDir));
}

/**
 * Write table `name`'s rows out of the index to `tableDir`'s rows files
 * (SPEC section 3, D51): each row back in the file it came from, new rows
 * in the last, a file past about 25 MB split (by number at the end, by
 * letters in the middle), and a file left without rows removed. Each file
 * is written beside itself and renamed over it, and only once every file
 * is written. `stop` is asked before each piece: true leaves the files as
 * they were, and gives false. `from`: what they're to be still as they're
 * replaced (filesStamp), or it throws FILES_CHANGED and leaves them; `now`
 * hears what they are after.
 */
export async function saveTableRows(
  db: SqlDriver,
  name: string,
  tableDir: string,
  omit: string[] = [],
  options: { stop?: () => boolean; batchSize?: number; limit?: number; from?: string; now?: (stamp: string) => void } = {},
): Promise<boolean> {
  const limit = options.limit ?? ROWS_FILE_BYTES;
  const schema = JSON.parse(readFileSync(join(tableDir, "schema.json"), "utf8")) as TableSchema;
  const dir = join(tableDir, ROWS_DIR);
  mkdirSync(dir, { recursive: true });
  const starts = await rowFileStarts(db, name);
  const placer = rowFilePlacer(starts, limit);
  const written = placer.files;
  let out: FileHandle | null = null;
  // What's been placed in the file being written and not yet written: a piece at a time, not a row at a time.
  let pending: string[] = [];
  const flush = async () => {
    if (pending.length === 0) return;
    const text = pending.join("");
    pending = [];
    await out!.writeFile(text);
  };
  const close = async () => {
    const file = out;
    if (!file) return;
    await flush();
    // On the disk before it takes a file's place, so a power cut can't leave an empty one there.
    await file.sync();
    out = null;
    await file.close();
  };
  const start = async (file: string) => {
    out = await open(join(dir, staged(file)), "w");
  };
  let stopped = false;
  try {
    for await (const batch of storedRowLines(db, { name, schema, omit, ...(options.batchSize ? { batchSize: options.batchSize } : {}) })) {
      if (options.stop?.()) {
        stopped = true;
        break;
      }
      for (const { pos, line } of batch) {
        const text = `${line}\n`;
        const starting = placer.place(pos, Buffer.byteLength(text));
        if (starting !== null) {
          await close();
          await start(starting);
        }
        pending.push(text);
      }
      await flush();
    }
    // No rows at all: one empty file, so the folder is kept.
    if (written.length === 0 && !stopped) {
      written.push({ name: starts[0]?.name ?? FIRST_ROWS_FILE, first: 1 });
      await start(written[0]!.name);
    }
    if (stopped) pending = [];
    await close();
  } catch (error) {
    // The folder gone, the disk full: the files are as they were, and the edits are still in the index.
    await (out as FileHandle | null)?.close().catch(() => {});
    for (const w of written) rmSync(join(dir, staged(w.name)), { force: true });
    throw error;
  }
  if (stopped) {
    for (const w of written) rmSync(join(dir, staged(w.name)), { force: true });
    return false;
  }
  // Said first, so that an app ended between two of them has it finished when the table is next opened (writeWhatWasLeft).
  const names = written.map((w) => w.name);
  await db.exec(SAVING);
  await db.run("insert or replace into _saving(tbl, files, at) values(?, ?, ?)", [name, JSON.stringify(names), Date.now()]);
  // Cells' own formulas (D52), out of the index into cells/: one file, or none when there are none.
  const cellsText = await storedCellsText(db, { name, schema });
  // From here to the last file in its place nothing else here runs: what's looked at is what's written over.
  if (options.from !== undefined && filesStamp(tableDir) !== options.from) {
    for (const n of names) rmSync(join(dir, staged(n)), { force: true });
    await db.run("delete from _saving where tbl = ?", [name]);
    throw new Error(FILES_CHANGED);
  }
  // Taken before they're put there: one written over since is then seen to be another.
  const put = names.map((n) => stampOf(join(dir, staged(n)), `${ROWS_DIR}/${n}`));
  // Files left without rows go, and formatVersion 1's rows.ndjson, now in rows/.
  putInPlace(dir, names);
  rmSync(join(tableDir, LEGACY_ROWS_FILE), { force: true });
  const cellsDir = join(tableDir, CELLS_DIR);
  if (cellsText) {
    mkdirSync(cellsDir, { recursive: true });
    writeFileSync(join(cellsDir, `${FIRST_ROWS_FILE}.tmp`), cellsText);
    put.push(stampOf(join(cellsDir, `${FIRST_ROWS_FILE}.tmp`), `${CELLS_DIR}/${FIRST_ROWS_FILE}`));
    renameSync(join(cellsDir, `${FIRST_ROWS_FILE}.tmp`), join(cellsDir, FIRST_ROWS_FILE));
  }
  if (existsSync(cellsDir)) {
    for (const old of readdirSync(cellsDir)) if (!cellsText || old !== FIRST_ROWS_FILE) rmSync(join(cellsDir, old), { force: true });
    if (!cellsText) rmSync(cellsDir, { recursive: true, force: true });
  }
  options.now?.(oneOf(put));
  await setRowFileStarts(db, name, written);
  return true;
}

/** A table's cells' own formulas, read from its `cells/` (D52); what can't be read is left to the reader to say. */
function cellsIn(tableDir: string): CellFormula[] {
  const dir = join(tableDir, CELLS_DIR);
  if (!existsSync(dir)) return [];
  const cells: CellFormula[] = [];
  for (const name of rowsFileOrder(readdirSync(dir))) for (const c of parseCellsText(readFileSync(join(dir, name), "utf8"), [], [], name)) cells.push(c);
  return cells;
}

/**
 * For readBundle's `rowsElsewhere`: true for a table with `from` rows or
 * more that the index can hold (canBeIndexed). Small files are told by
 * their size, without reading them.
 */
export function largeTables(from: number = INDEXED_FROM): (tableDir: string) => Promise<boolean> {
  return async (tableDir) => {
    if (!mayHoldRows(tableDir, from)) return false;
    try {
      const schema = JSON.parse(readFileSync(join(tableDir, "schema.json"), "utf8")) as TableSchema;
      const viewsPath = join(tableDir, "views.json");
      const views = existsSync(viewsPath) ? (JSON.parse(readFileSync(viewsPath, "utf8")) as View[]) : [];
      // Cells' own formulas (D52) go into the index when each reads only its own row.
      const metaPath = join(tableDir, "meta.json");
      const meta = existsSync(metaPath) ? (JSON.parse(readFileSync(metaPath, "utf8")) as ParsedTable["meta"]) : {};
      if (!canBeIndexed({ schema, views, cells: cellsIn(tableDir), meta })) return false;
    } catch {
      // The reader says what's wrong with it.
      return false;
    }
    return (await countRows(tableDir)) >= from;
  };
}

/** The index stays out of git (SPEC section 8): the bundle's .gitignore names it. */
function ignoreIndex(bundleDir: string): void {
  const path = join(bundleDir, ".gitignore");
  const have = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (have.split(/\r?\n/).some((line) => line.trim() === "index.sqlite*")) return;
  if (have.length === 0) writeFileSync(path, "index.sqlite*\n");
  else appendFileSync(path, `${have.endsWith("\n") ? "" : "\n"}index.sqlite*\n`);
}

/**
 * Remove the index beside a `.table` folder's files, to be made again: something was erased from the table. False, and
 * nothing done, while something has it open: it forgets when it next makes the table ready.
 */
export async function removeIndexBeside(bundleDir: string): Promise<boolean> {
  const path = join(bundleDir, "index.sqlite");
  if (existsSync(path)) {
    const db = openNodeDatabase(path);
    try {
      // Only the one connection there is may leave the write-ahead log.
      const [mode] = await db.all("pragma journal_mode = delete");
      if (mode?.journal_mode !== "delete") return false;
    } catch {
      return false;
    } finally {
      db.close();
    }
  }
  for (const name of readdirSync(bundleDir)) if (name.startsWith("index.sqlite")) rmSync(join(bundleDir, name), { force: true });
  return true;
}

/** The bundle at `bundleDir`'s index, opened (or made) in this thread. */
export interface IndexHostOptions {
  /**
   * Given, a build asks the database a statement at a time through this,
   * so whoever runs the host (a worker) can answer other things between a
   * build's statements: reads then see the rows it has put in so far. The
   * caller holds writes to the database until the build is done.
   */
  turn?: <T>(run: () => Promise<T>) => Promise<T>;
  /** Rows a save reads at a time (storedRows' batch), where the default isn't wanted. */
  saveBatch?: number;
}

export function openIndexHost(bundleDir: string, options: IndexHostOptions = {}): IndexHost {
  const whole = openNodeDatabase(join(bundleDir, "index.sqlite"));
  ignoreIndex(bundleDir);
  const serve = rowsServer(whole);
  const { turn, saveBatch } = options;
  // How many edits each table has had, for a save to know one was made while it wrote.
  const edits = new Map<string, number>();
  // What a build asks through: each statement in its turn, when there are turns to take.
  const db: SqlDriver & { close(): void } = turn
    ? {
        exec: (sql) => turn(() => whole.exec(sql)),
        run: (sql, params) => turn(() => whole.run(sql, params)),
        all: (sql, params) => turn(() => whole.all(sql, params)),
        batch: (sql, params) => turn(() => whole.batch!(sql, params)),
        close: () => whole.close(),
      }
    : whole;
  // The edits each table's index has that its files haven't: made again after it's built from them.
  const unwritten = new Map<string, Extract<RowsRequest, { ask: "edits" }>[]>();
  /** What was erased since an edit was asked for goes from it: it's made again nowhere, and not kept here. */
  const forgetIn = (name: string, erased: readonly Erasure[]) => {
    for (const asked of unwritten.get(name) ?? []) {
      const seen = new Set(asked.table.erased?.map((e) => e.id));
      const since = new Erased(erased.filter((e) => !seen.has(e.id)), asked.table.schema);
      asked.edits = asked.edits.flatMap((e) => indexEditWithout(since, e) ?? []);
    }
  };
  // Tables whose files have something changed elsewhere that their index hasn't: written nowhere until it's built again.
  const behind = new Set<string>();
  // What each table's files were when its index last had what's in them: as it was made, took in a change, or wrote them.
  const stamps = new Map<string, string>();
  const dirs = new Map<string, string>();
  const built = async (name: string, tableDir: string, onProgress?: (done: number, total: number) => void): Promise<number> => {
    behind.add(name);
    const erased = erasedIn(tableDir);
    if (erased !== null) forgetIn(name, parseErasedText(erased, [], []));
    // Before they're read: written meanwhile, they differ from this.
    const from = filesStamp(tableDir);
    dirs.set(name, tableDir);
    let count = await buildTableIndex(db, name, tableDir, onProgress);
    // Every one there is by then, one made meanwhile included.
    for (let i = 0; i < (unwritten.get(name)?.length ?? 0); i++) {
      const asked = unwritten.get(name)![i]!;
      // A row put in here that the files have by now stays as they have it, with the edits to it made after.
      const adds = asked.edits.flatMap((e) => (e.kind === "add" || e.kind === "restore" ? [e.rowId] : []));
      const there = new Set(adds.length === 0 ? [] : (await rowsPlaced(db, name, { ids: adds })).rows.map((r) => r.row.id));
      const mine = asked.edits.filter((e) => !((e.kind === "add" || e.kind === "restore") && there.has(e.rowId)));
      count = ((await serve({ ...asked, edits: mine })) as { count: number }).count;
    }
    behind.delete(name);
    stamps.set(name, from);
    return count;
  };
  // Saves under way: closing waits for them, so none is cut off by its own app.
  const saving = new Set<Promise<void>>();
  async function saveNow(name: string, tableDir: string, rows: boolean, omit?: string[], wholeFile?: boolean): Promise<boolean> {
    if (behind.has(name)) throw new Error(NOT_TAKEN_IN);
    const from = stamps.get(name);
    const asSeen = () => {
      if (stamps.has(name) && filesStamp(tableDir) !== stamps.get(name)) throw new Error(FILES_CHANGED);
    };
    asSeen();
    const had = edits.get(name) ?? 0;
    const written = unwritten.get(name)?.length ?? 0;
    const editedSince = () => !wholeFile && (edits.get(name) ?? 0) !== had;
    // Read through `db`: a piece of rows in each turn, the rest of what's asked between them.
    if (rows && !(await saveTableRows(db, name, tableDir, omit, { stop: editedSince, ...(saveBatch ? { batchSize: saveBatch } : {}), ...(from === undefined ? {} : { from }), now: (stamp) => void stamps.set(name, stamp) }))) return false;
    if (rows) unwritten.get(name)?.splice(0, written);
    const keys = await fileKeys(tableDir);
    const key = keys.content;
    // Written since by something else: what was just read isn't what this wrote.
    asSeen();
    // The rows are in the files whatever happens next; an edit since has given the index another key.
    if (rows) await filesAre(db, name, keys);
    // Stamped in one turn with the last look, so no edit comes between them:
    // an index stamped fresh while it held an edit the file hadn't would keep it from the file.
    const stamp = async () => {
      if (editedSince()) return false;
      await setIndexKey(whole, name, key);
      if (!rows) await filesAre(whole, name, keys);
      return true;
    };
    return turn ? turn(stamp) : stamp();
  }
  return {
    rows: (request) => {
      // A save under way has read some rows from before it: stopped, and made again after.
      if (request.ask !== "edits" && request.ask !== "elsewhere") return serve(request);
      const { name } = request;
      edits.set(name, (edits.get(name) ?? 0) + 1);
      if (request.ask === "elsewhere") {
        // Its files have it already: until the index has too, it's behind them.
        const was = behind.has(name);
        behind.add(name);
        forgetIn(name, request.changes.flatMap((c) => (c.op === "erase" ? [c.erasure] : [])));
        return serve(request).then((made) => {
          if (made && !was) behind.delete(name);
          // It has all they hold only if they're still as they were with this in them: written since, there's more to come.
          const at = stampIn(request.at, name);
          const dir = dirs.get(name);
          if (made && at !== undefined && dir !== undefined && filesStamp(dir) === at) stamps.set(name, at);
          return made;
        });
      }
      const mine = unwritten.get(name) ?? [];
      unwritten.set(name, mine);
      mine.push(request);
      return serve(request).catch((error: unknown) => {
        // Not made: whoever asked is told, and it isn't made later.
        if (mine.includes(request)) mine.splice(mine.indexOf(request), 1);
        throw error;
      });
    },
    peek: (name, start, end) => rowsBeingBuilt(whole, name, start, end),
    exec: whole.exec,
    run: whole.run,
    all: whole.all,
    batch: whole.batch!,
    inProcess: true,
    async ensure(name, tableDir, onProgress) {
      const schema = JSON.parse(readFileSync(join(tableDir, "schema.json"), "utf8")) as TableSchema;
      if (!behind.has(name)) await writeWhatWasLeft(db, name, tableDir, schema);
      await forgetWhatWasErased(db, name, tableDir);
      const from = filesStamp(tableDir);
      const fresh = !behind.has(name) && !(await isIndexStale(db, name, await tableContentKey(tableDir)));
      const held = fresh ? await queryIndex(db, { name, schema }) : null;
      if (held) {
        stamps.set(name, from);
        dirs.set(name, tableDir);
        return held.count;
      }
      const count = await built(name, tableDir, onProgress);
      // The build is in the file itself, not left in its journal beside it.
      await db.exec("pragma wal_checkpoint(truncate)");
      return count;
    },
    async search(name) {
      while (await buildSearchIndex(whole, name)) {
        // A step at a time.
      }
      await whole.exec("pragma wal_checkpoint(truncate)");
    },
    checked: (name) => checkOf(whole, name),
    async check(name, schema, pages) {
      const run = indexCheck(whole, { name, schema, ...(pages ? { bodies: pagesOf(pages) } : {}) });
      while (await run.step()) {
        // A step at a time.
      }
      return checkOf(whole, name);
    },
    async build(name, tableDir, onProgress) {
      await forgetWhatWasErased(db, name, tableDir);
      const count = await built(name, tableDir, onProgress);
      await db.exec("pragma wal_checkpoint(truncate)");
      return count;
    },
    save(name, tableDir, rows, omit, wholeFile) {
      const done = saveNow(name, tableDir, rows, omit, wholeFile);
      const settled = done.then(
        () => {},
        () => {},
      );
      saving.add(settled);
      void settled.then(() => saving.delete(settled));
      return done;
    },
    // One transaction each, in one turn: nothing else asked comes between its statements.
    alter: (name, from, to, options = {}) => (turn ? turn(() => alterIndex(whole, name, from, to, options)) : alterIndex(whole, name, from, to, options)),
    async fill(name, schema) {
      const step = () => fillIndex(whole, name, schema);
      while (await (turn ? turn(step) : step())) {
        // A step at a time.
      }
      await whole.exec("pragma wal_checkpoint(truncate)");
    },
    async close() {
      while (saving.size > 0) await Promise.all(saving);
      await whole.exec("pragma wal_checkpoint(truncate)").catch(() => {});
      whole.close();
    },
  };
}
