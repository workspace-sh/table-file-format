// A device's indexes (SPEC section 8), for the apps that keep large tables
// as folders of their own: iOS (apps/mobile) and the Mac (apps/desktop). A
// bundle with a large table is a real .table folder in the app's own
// space, with `index.sqlite` at its root and the table's rows files under
// `tables/<name>/rows/`, which stay the truth. Files and SQLite are the
// platform's, passed in (IndexHostPlatform); everything else is here, once.
// (The web's worker, apps/web/src/sqlite, and Linux's do the same over
// their own storage.)
//
// A large table never reaches the screen as rows. Its archive is read
// here: the table's rows are left compressed, inflated a piece at a
// time into the index and into the file beside it. The screen gets the
// first rows to show meanwhile, and how far the reading is.
//
// The folder is the app's own: nothing else can change its files, so an
// index is fresh as long as the app says so (its key is "saved"), and what
// is recorded instead is that each rows file is whole, and its size
// (`_keptfiles`): one cut short, by the app being ended while it was
// written, isn't taken for the table. A table's rows files are the ones it
// came with (D51), each row saved back to its own, as on Linux
// (rowFilesIndexed.ts). Were these folders shown to other apps (the Files app),
// freshness would need the files' own content, or their size and date.

import {
  archiveStamp,
  rowPlaces,
  BUNDLE_EXTENSION,
  BundleEntry,
  CELLS_DIR,
  FIRST_ROWS_FILE,
  LEGACY_ROWS_FILE,
  ROWS_DIR,
  ROWS_FILE_BYTES,
  alterIndex,
  buildSearchIndex,
  checkOf,
  indexCheck,
  type IndexCheck,
  type IndexCheckRun,
  fillIndex,
  queryIndex,
  indexKey,
  lastRowPlace,
  parseRowsText,
  replaceRowRanges,
  rowIdOfBodyFile,
  pageReadsAs,
  rowsBeingBuilt,
  setIndexKey,
  isRowsFileName,
  TableEntry,
  rowsFileOrder,
  storedCellsText,
  storedRowLines,
  utf8Length,
  type CellFormula,
  type Erasure,
  type LazyZipEntry,
  type Row,
  type RowRange,
  type UnreadLine,
  type ValidationError,
  type SqlDriver,
  type TableSchema,
} from "@workspace.sh/table-core";
import { Erased, eraseInFolder, forgetErased, forgetInIndex, readErased } from "@workspace.sh/table-core";
import { joinPath, readTable, writeBundleTo, type TableFs } from "@workspace.sh/table-core/io";
import { INDEXED_FROM, buildIndexFromBytes, canBeIndexed, changedRow, firstRowsInBytes, linesInBytes, pagesOf, readHeldRows, rowsHoldErased, type HeldRows, type IndexEdit } from "./indexed.ts";
import { rowsServer, type RowsRequest } from "./remoteRows.ts";
import { rowFilePlacer, rowFileStarts, setRowFileStarts, type RowFileStart } from "./rowFilesIndexed.ts";
import { openArchive, type OpenedBundle } from "./tableFiles.ts";

/** A database the host can close. */
export interface ClosableDriver extends SqlDriver {
  close(): Promise<void>;
}

/** A file being written, from empty, a piece at a time. */
export interface FileWriter {
  write(bytes: Uint8Array): unknown;
  close(): unknown;
}

/** What a platform gives the host: its files and its SQLite. Paths are as `fs` speaks them. */
export interface IndexHostPlatform {
  /** Core's TableFs: the bundles' folders are written and removed through it, and a staged file moved over its target. */
  fs: TableFs;
  /** The folder the app keeps its bundles' folders in. */
  home(): string;
  /**
   * The folder indexes of bundles kept elsewhere go in (`inPlace`): the
   * app's cache, out of backups and never beside a bundle. Absent: no
   * bundle is indexed where it is.
   */
  cacheHome?(): string;
  /** A file's size in bytes, or null when there's no such file. */
  size(path: string): Promise<number | null>;
  /** A file emptied (made if missing) and opened for writing to its end. Its folder exists. */
  writer(path: string): Promise<FileWriter>;
  /** A file's first `size` bytes, `step` at a time. */
  pieces(path: string, size: number, step: number): Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
  /**
   * The bundle's index database in its folder `dir`, opened (made if
   * missing) on a new connection: `main` is the one the screen is answered
   * on, `reader` one a save reads on, in a read transaction of its own.
   */
  openDatabase(dir: string, role: "main" | "reader"): Promise<ClosableDriver>;
  /** Rows per statement in a build, where a platform wants smaller ones (core's default otherwise). */
  batchSize?: number;
}

/** A bundle's index: what the screen asks of it. (The web's WebDatabase, without the statements themselves.) */
export interface IndexDatabase {
  /** Make table `name`'s index ready (built from an archive just read, kept from before, or made again from its rows kept here), and say how many rows it has. */
  ensure(name: string, schema: TableSchema, onProgress?: (done: number, total: number) => void): Promise<number>;
  /** Make it again from the rows kept here: after a change to its fields it can't `alter`. */
  build(name: string, schema: TableSchema, onProgress?: (done: number, total: number) => void): Promise<number>;
  /**
   * Write a table's rows out to its file and say the index is as the file
   * is. False when an edit landed meanwhile: nothing is said, and the next
   * save writes it. `whole`: the save a build is about to read, which runs
   * to its end whatever happens (the screen holds edits for it).
   */
  save(name: string, schema: TableSchema, rows: boolean, omit?: string[], whole?: boolean): Promise<boolean>;
  /** Rows of a table still being read, in file order, from those in so far. */
  peek(name: string, start: number, end: number): Promise<Row[]>;
  /** A view's rows, or edits to rows (table-app's remoteViewRows, remoteEdits). */
  rows(request: RowsRequest): Promise<unknown>;
  /** Make what's left of its search index, a step at a time behind whatever else is asked. */
  search(name: string): Promise<void>;
  /** Its rows as checked once its index was made (#867, step 2c), stale or not; null when there's none to go by. */
  checked(name: string): Promise<IndexCheck | null>;
  /**
   * Check its rows from the index, a step at a time behind whatever else is asked, unless they've
   * been checked as they are; resolves with the check kept (null when none could be made).
   * `pages`: the ids of its rows with a page, as the table read has them.
   */
  check(name: string, schema: TableSchema, pages?: readonly string[]): Promise<IndexCheck | null>;
  /**
   * After a change to a table's fields from `from` to `to`: change its index
   * where it is (core's alterIndex), answering for `to` at once. False when
   * it can't, and it's to be built again.
   */
  alter(name: string, from: TableSchema, to: TableSchema, options?: { restore?: string[] }): Promise<boolean>;
  /**
   * Work out what a change of fields left to work out (core's fillIndex), a
   * step at a time behind whatever else is asked. Resolves when it's done;
   * safe to ask when there's nothing to do.
   */
  fill(name: string, schema: TableSchema): Promise<void>;
  /** Whether its index holds edits its files don't: made before the app was last ended, and never saved. */
  unsaved?(name: string): Promise<boolean>;
  /**
   * Every row of a table just read from an archive and not yet in the
   * index, inflated into memory: for holding the table there when no index
   * can be made of it. Null when its archive is no longer held (after a
   * relaunch); throws when the archive is damaged.
   */
  heldRows(name: string): HeldRows | null;
  /**
   * Whether a table indexed where it is changed elsewhere while it had edits
   * here that couldn't be merged with the change: its index is as it was,
   * edits and all, and saves write nothing until it's opened again. Only a
   * host that indexes where it is has it.
   */
  changedElsewhere?(name: string): boolean;
  close(): Promise<void>;
}

/** What reading an archive here gives the screen. */
export interface OpenedLarge {
  opened: OpenedBundle;
  /** Each large table's first rows, to show while the rest are read. */
  first: Record<string, Row[]>;
}

/** The host: reading archives into indexes, and each bundle's index. */
export interface IndexHost {
  /** Where a bundle's folder is: in the app's own space, or where it was said to be (`inPlace`). */
  bundleDir(bundle: string): string;
  /**
   * Index the bundle `bundle` where it is, at `folder` (a `.table` folder
   * the app doesn't own, such as one in a workspace): its rows files are
   * read and written there, and its index kept in the host's cache. It's
   * fresh only while its files' stamps (TableFs.stamp) are those it was
   * made from. False when the platform has no cache or no stamps.
   */
  inPlace(bundle: string, folder: string): boolean;
  /**
   * Read a single-file `.table`. Its large tables stay here, still compressed, on
   * their way into the index: they come back with no rows and `indexed` set,
   * with their first rows beside them. A bundle with such a table is written
   * as a folder in the app's own space, whole but for those tables' rows,
   * which `ensure` writes as it reads them.
   */
  openZip(bytes: Uint8Array, taken: Iterable<string>, from?: number): Promise<OpenedLarge>;
  /** A bundle's index here, opened (or made) in its folder. */
  openIndexDatabase(bundle: string): IndexDatabase;
  /** Forget one bundle kept as a folder here, as closing it does: its index is closed and its folder removed. Nothing when there's none. */
  removeFolder(bundle: string): Promise<void>;
  /** Forget every bundle kept as a folder here: their indexes are closed and their folders removed. */
  removeAllFolders(): Promise<void>;
  /**
   * Erase from the copies kept here in the app's own space: those of a table by one of these names that hold any of
   * these rows. One nothing has open goes whole, to be made again from its file; one that is open is written without
   * them, with any edits it was waiting to save, and its index made again. `whole`: the table was erased whole, and these
   * are a few of its rows to know it by. A copy that has most of them goes, open or not.
   */
  forgetErased(erased: ReadonlyMap<string, readonly Erasure[]>, whole?: boolean): Promise<void>;
  /**
   * Let go of the copies kept here in the app's own space of a table that holds most of these rows, which stays where it
   * is. Edits its index holds are written to the copy's files first, and then `settle` is given its folder, to save what
   * its own file hasn't got; where that throws, the copy stays.
   */
  letGo(known: ReadonlyMap<string, readonly Erasure[]>, settle: (folder: string) => Promise<void>): Promise<void>;
  /** How many times a bundle's rows have been written to its files here: taken before a pack, for `packedAs`. */
  rowWritesOf(bundle: string): number;
  /**
   * The bundle's folder was packed into a single file, now `stamp`
   * (`archiveStamp`), with its rows written `rowWritesBefore` times: each
   * table whose index holds just what was packed is said to be made from
   * that file, so opening the file again keeps the index rather than reading
   * it all again. Nothing when rows were written since, or a table has edits
   * not yet in its files.
   */
  packedAs(bundle: string, stamp: string | null, rowWritesBefore: number): Promise<void>;
  /** Whether a table of the bundle is still being read into its index: its folder doesn't have all its rows until it has been. */
  stillReading(bundle: string): boolean;
  /** Whether a table of the bundle has edits in its index that its files here don't have yet. */
  holdsEdits(bundle: string): Promise<boolean>;
  /**
   * Those edits written to its files, as after the app was ended before it
   * did: the folder is then whole, to be packed. Throws when it can't be made
   * so, rather than leave a folder that would be packed without its rows.
   */
  writeEditsLeft(bundle: string): Promise<void>;
}

/** Rows a step of the search index takes: small enough that what the screen asks between steps isn't kept waiting. */
const SEARCH_STEP = 5000;
/** How long the screen must have asked for nothing before a step of the search index is taken. */
const QUIET_MS = 250;
/** Rows shown from the head of a table while it is read. */
const FIRST_ROWS = 200;
/** How much of a large table's start is inflated for its first rows, and to judge how many rows it has. */
const HEAD_BYTES = 256 * 1024;
/** How much of a rows file is read at a time when an index is made again from it. */
const READ_STEP = 1 << 20;
/**
 * Rows per transaction in a build. One transaction for the whole build
 * leaves all of it in the write-ahead log until the end: at a million rows
 * the log was 445 MB beside a 444 MB index, and stayed that size. Committed
 * in steps, the log is folded into the index as the build goes. The step's
 * size doesn't change how long a build takes or how long the screen waits
 * during one (measured on an iPhone 16 Pro, Release, 100,000 rows: 11.3 s
 * at 20,000 against 11.4 s for one transaction; see docs/LARGE-TABLES.md).
 */
const COMMIT_EVERY = 20_000;
/**
 * The most of a table's rows, as a share of them, a change elsewhere may take
 * out and put back in its index: past it, the index is made again, which
 * takes about as long (100,000 rows: 1.8 s to build, 2.1 s to replace all).
 */
const TAKE_IN_AT_MOST = 0.75;
/** The most of a run of changed rows files, in bytes, compared in memory when taken in: past it, the index is made again. */
const RUN_AT_MOST = ROWS_FILE_BYTES * 1.25;
/** A table's pages' folder. */
const PAGES_DIR = TableEntry.bodies;
/** The most of its write-ahead log an index keeps on disk once the log has been folded in, in bytes. */
const WAL_KEPT = 16 * 1024 * 1024;

/** One bundle's database, open. */
interface Held {
  driver: ClosableDriver;
  serve: (request: RowsRequest) => Promise<unknown>;
}

/**
 * A folder's index's name in the cache: 53 bits of cyrb53 of its path, in
 * base 36, so a long path is a short, file-safe name.
 */
export function placeName(folder: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < folder.length; i++) {
    const c = folder.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function createIndexHost(platform: IndexHostPlatform): IndexHost {
  const { fs } = platform;
  const BATCH = platform.batchSize !== undefined ? { batchSize: platform.batchSize } : {};
  // Bundles indexed where they are (inPlace), by key: their folders.
  const places = new Map<string, string>();
  const bundleDir = (bundle: string): string => places.get(bundle) ?? joinPath(platform.home(), `${bundle}${BUNDLE_EXTENSION}`);
  /** Where a bundle's index is: beside its files when they're the app's, else in the cache. */
  const indexDir = (bundle: string): string => {
    const folder = places.get(bundle);
    return folder === undefined ? bundleDir(bundle) : joinPath(platform.cacheHome!(), placeName(folder));
  };
  function inPlace(bundle: string, folder: string): boolean {
    if (!platform.cacheHome || !fs.stamp) return false;
    places.set(bundle, folder.replace(/\/+$/, ""));
    return true;
  }
  const tableDir = (bundle: string, table: string): string => joinPath(bundleDir(bundle), BundleEntry.tables, table);
  const rowsDir = (bundle: string, table: string): string => joinPath(tableDir(bundle, table), ROWS_DIR);
  // A table's first rows file: where one kept before D51, as rows.ndjson, is moved to.
  const rowsPath = (bundle: string, table: string): string => joinPath(rowsDir(bundle, table), FIRST_ROWS_FILE);

  const held = new Map<string, Promise<Held>>();
  // When the screen last asked for something: the search index's steps wait for a quiet moment.
  let lastAsked = 0;
  // Large tables read from an archive and not yet in the index, by `bundle/table`: their rows, still compressed.
  const waiting = new Map<string, { rows: LazyZipEntry; bodies: Record<string, string>; cells?: CellFormula[]; stamp: string | null }>();

  function open(bundle: string): Promise<Held> {
    let on = held.get(bundle);
    if (!on) {
      on = (async (): Promise<Held> => {
        const dir = indexDir(bundle);
        await fs.mkdir(dir);
        const driver = await platform.openDatabase(dir, "main");
        // The page size is set before the first table; the rows file is the truth, so the index needn't outlive a crash whole.
        await driver.exec(`pragma page_size = 32768; pragma journal_mode = wal; pragma synchronous = normal; pragma journal_size_limit = ${WAL_KEPT};`);
        return { driver, serve: rowsServer(driver) };
      })();
      held.set(bundle, on);
    }
    return on;
  }

  // Requests run one at a time, in the order they came: the indexer's begin/commit pairs depend on it.
  let queue: Promise<unknown> = Promise.resolve();
  /** Take a turn in the queue. */
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const turn = queue.then(run);
    queue = turn.catch(() => {});
    return turn;
  };

  // Bundles with a build under way, and when each is done. A build doesn't hold
  // the queue: each of its statements takes a turn, so the screen's reads are
  // answered between them, and see the rows it has put in so far (they are on
  // its connection). Anything that would write to that bundle waits for it:
  // a build is one transaction, and would take the write with it if it failed.
  const building = new Map<string, Promise<unknown>>();
  const afterBuild = <T>(bundle: string, run: () => Promise<T>): Promise<T> => (building.get(bundle) ?? Promise.resolve()).then(run);

  // -- The rows files, beside the index ---------------------------------------

  const KEPT = "create table if not exists _keptfiles(tbl text not null, name text not null, bytes integer not null, primary key(tbl, name))";
  const rowsFile = (bundle: string, table: string, file: string): string => joinPath(rowsDir(bundle, table), file);

  // The places of rows edited since the rows files were last written, each with the edit's number:
  // a save writes again only the files holding them, and clears the marks it took in.
  const DIRTY = "create table if not exists _dirtyrows(seq integer primary key autoincrement, tbl text not null, pos integer not null)";

  // In a bundle indexed where it is, what each edit not yet in its files changed, by row and field
  // ("+" the row added or restored, "-" taken out), with its mark's number: what a change from
  // elsewhere is merged with, each side keeping what it changed (#899).
  // ("" its page). And the marks whose edits were noted, as ranges of their numbers: a mark in none
  // (an edit of another kind, or made before edits were noted) can't be merged.
  const PENDING = "create table if not exists _pending(tbl text not null, id text not null, field text not null, seq integer not null, primary key(tbl, id, field))";
  const NOTED = "create table if not exists _noted(tbl text not null, lo integer not null, hi integer not null)";
  /** The number of a table's last edit mark; 0 when it has none. */
  const lastMark = async (db: SqlDriver, name: string): Promise<number> => {
    await db.exec(DIRTY);
    return Number((await db.all("select max(seq) as seq from _dirtyrows where tbl = ?", [name]))[0]?.seq ?? 0);
  };
  /** Say the marks numbered after `after` are noted. */
  async function notedAfter(db: SqlDriver, name: string, after: number): Promise<void> {
    const last = await lastMark(db, name);
    if (last <= after) return;
    await db.exec(NOTED);
    await db.run("insert into _noted(tbl, lo, hi) values(?, ?, ?)", [name, after + 1, last]);
  }

  /** A table made again from its files: no edit is waiting to be written to them. */
  async function forgetEdits(db: SqlDriver, table: string): Promise<void> {
    await db.exec(DIRTY);
    await db.run("delete from _dirtyrows where tbl = ?", [table]);
    await db.exec(PENDING);
    await db.run("delete from _pending where tbl = ?", [table]);
    await db.exec(NOTED);
    await db.run("delete from _noted where tbl = ?", [table]);
  }

  // Tables (`bundle/table`) whose files changed elsewhere while they had edits here that couldn't be
  // merged with the change: their index is kept as it is, edits and all, and a save writes nothing
  // until the change is taken in (opened again after the person has chosen what to keep).
  const elsewhere = new Set<string>();

  /** Say a table's rows files are whole, each at its size: one cut short isn't taken for the table. */
  async function kept(db: SqlDriver, table: string, files: { name: string; bytes: number }[]): Promise<void> {
    await db.exec(KEPT);
    await db.run("delete from _keptfiles where tbl = ?", [table]);
    for (const f of files) await db.run("insert into _keptfiles(tbl, name, bytes) values(?, ?, ?)", [table, f.name, f.bytes]);
  }

  // -- A bundle indexed where it is: its files' stamps --------------------------

  // Each file a table's index was made from, with its stamp then: its rows files, and those that change how its rows read.
  const STAMPS = "create table if not exists _keptstamps(tbl text not null, file text not null, stamp text not null, primary key(tbl, file))";

  /**
   * A table's files as they are now, each with its stamp, by its path in the
   * table's folder: `schema.json`, `views.json`, `meta.json`, and each file in
   * `rows/` and `cells/` and each page in `bodies/` (a `rows.ndjson` kept
   * before D51, when there's no `rows/`). Its history isn't one: it changes
   * with every edit, and not how a row reads.
   */
  async function stampsNow(bundle: string, table: string): Promise<Map<string, string>> {
    const dir = tableDir(bundle, table);
    const out = new Map<string, string>();
    const stamp = async (file: string) => {
      const s = await fs.stamp!(joinPath(dir, file));
      if (s !== null) out.set(file, s);
    };
    for (const file of [TableEntry.schema, TableEntry.views, TableEntry.meta]) await stamp(file);
    for (const sub of [ROWS_DIR, CELLS_DIR, PAGES_DIR]) {
      for (const entry of (await fs.list(joinPath(dir, sub))) ?? []) {
        if (entry.directory || entry.name.endsWith(".tmp")) continue;
        if (sub === ROWS_DIR && !isRowsFileName(entry.name)) continue;
        if (sub === PAGES_DIR && rowIdOfBodyFile(entry.name) === null) continue;
        await stamp(`${sub}/${entry.name}`);
      }
    }
    if (![...out.keys()].some((f) => f.startsWith(`${ROWS_DIR}/`))) await stamp(LEGACY_ROWS_FILE);
    return out;
  }

  async function stampsKept(db: SqlDriver, table: string): Promise<Map<string, string>> {
    await db.exec(STAMPS);
    return new Map((await db.all("select file, stamp from _keptstamps where tbl = ?", [table])).map((r) => [r.file as string, r.stamp as string]));
  }

  async function keepStamps(db: SqlDriver, table: string, stamps: Map<string, string>): Promise<void> {
    await db.exec(STAMPS);
    await db.run("delete from _keptstamps where tbl = ?", [table]);
    for (const [file, stamp] of stamps) await db.run("insert into _keptstamps(tbl, file, stamp) values(?, ?, ?)", [table, file, stamp]);
  }

  const sameStamps = (a: Map<string, string>, b: Map<string, string>): boolean => a.size === b.size && [...a].every(([file, stamp]) => b.get(file) === stamp);

  /** A rows file's lines, the blank ones left out, and its size; null when it's gone. */
  async function linesIn(path: string): Promise<{ lines: string[]; bytes: number } | null> {
    const size = await platform.size(path);
    if (size === null) return null;
    const parts: Uint8Array[] = [];
    let total = 0;
    for await (const piece of platform.pieces(path, size, READ_STEP)) {
      // Copied: a platform may hand the same buffer back for the next piece.
      parts.push(piece.slice());
      total += piece.length;
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return { lines: new TextDecoder().decode(all).split("\n").filter((line) => line.trim().length > 0), bytes: size };
  }

  /** A row's line as the index holds it now (its edits here in it), by id; undefined when it has none. */
  async function lineOf(db: SqlDriver, name: string, schema: TableSchema, id: string): Promise<string | undefined> {
    const at = (await rowPlaces(db, name, [id]))[0];
    if (at === undefined) return undefined;
    for await (const batch of storedRowLines(db, { name, schema, from: at, before: at + 1 })) return batch[0]?.line;
    return undefined;
  }

  /**
   * A run's lines as the files have them, merged with the edits here not yet
   * in them, by row and field (#899): a row taken out here stays out; a row
   * added or restored here is as it is here; a field edited here has its
   * value here, every other field the files'. A row the files no longer have
   * that was added or edited here is kept, after the row it came after.
   * `changed`: the lines aren't the files' any more, so they're to be
   * written again. Null when a line can't be read.
   */
  async function mergedWith(
    db: SqlDriver,
    name: string,
    schema: TableSchema,
    pending: Map<string, Set<string>>,
    lines: string[],
    held: { pos: number; line: string }[],
  ): Promise<{ lines: string[]; changed: boolean } | null> {
    const heldLine = new Map<string, string>();
    for (const h of held) {
      const id = idOfLine(h.line);
      if (id !== null && pending.has(id)) heldLine.set(id, h.line);
    }
    const out: string[] = [];
    const ids: (string | null)[] = [];
    let changed = false;
    for (const line of lines) {
      const id = idOfLine(line);
      if (id === null) return null;
      const fields = pending.get(id);
      if (!fields) {
        out.push(line);
        ids.push(id);
        continue;
      }
      if (fields.has("-")) {
        changed = true;
        continue;
      }
      const here = heldLine.get(id) ?? (await lineOf(db, name, schema, id));
      let line2 = line;
      if (here !== undefined && fields.has("+")) line2 = here;
      else if (here !== undefined) {
        const theirs = JSON.parse(line) as Record<string, unknown>;
        const mine = JSON.parse(here) as Record<string, unknown>;
        for (const field of fields) {
          // Its page is its own file, not a field of its line.
          if (field === PAGE) continue;
          if (field in mine) theirs[field] = mine[field];
          else delete theirs[field];
        }
        line2 = JSON.stringify(theirs);
      }
      if (line2 !== line) changed = true;
      out.push(line2);
      ids.push(id);
    }
    // Rows the files don't have any more, added or edited here: kept, after the row they came after.
    const inFiles = new Set(ids);
    for (let k = 0; k < held.length; k++) {
      const id = idOfLine(held[k]!.line);
      if (id === null || inFiles.has(id)) continue;
      const fields = pending.get(id);
      if (!fields || fields.has("-")) continue;
      let at = 0;
      for (let b = k - 1; b >= 0; b--) {
        const found = ids.indexOf(idOfLine(held[b]!.line));
        if (found !== -1) {
          at = found + 1;
          break;
        }
      }
      out.splice(at, 0, held[k]!.line);
      ids.splice(at, 0, id);
      inFiles.add(id);
      changed = true;
    }
    return { lines: out, changed };
  }

  const idOfLine = (line: string): string | null => {
    try {
      const id = (JSON.parse(line) as { id?: unknown }).id;
      return typeof id === "string" ? id : null;
    } catch {
      return null;
    }
  };

  /**
   * A table indexed where it is, whose rows files or pages changed elsewhere
   * (a sync): only what changed is taken into its index (core's
   * replaceRowRanges). Each run of files changed, made or removed is read
   * against the rows it held, and only the stretches of lines that differ
   * are taken out and put in. Its files' starts go with their rows, in the
   * same transaction.
   * Edits here not yet in its files are merged with the change, by row and
   * field (mergedWith), and stay to be saved. Lines are matched as text: a
   * file written in another style (its keys in another order, other spacing:
   * another program's, or edited by hand) matches nothing, and is all taken
   * out and put back, or built again. Null when it's to be made again
   * instead: anything else changed (its fields, views, cells' formulas), a
   * line that can't be read, a run of files past about a rows file's size,
   * or more than three quarters of its rows to take out and put back, which
   * a build does as quickly.
   */
  async function takeIn(bundle: string, db: SqlDriver, name: string, schema: TableSchema, now: Map<string, string>, was: Map<string, string>): Promise<number | null> {
    const differs = (file: string) => now.get(file) !== was.get(file);
    const touched = [...new Set([...now.keys(), ...was.keys()])].filter(differs);
    const inRows = `${ROWS_DIR}/`;
    const inPages = `${PAGES_DIR}/`;
    if (touched.some((file) => !file.startsWith(inRows) && !file.startsWith(inPages))) return null;
    // The index's key stays as it is: edits not yet in the files are still to be written.
    const key = await indexKey(db, name);
    if (key === null) return null;
    await db.exec(DIRTY);
    await db.exec(PENDING);
    const pending = new Map<string, Set<string>>();
    for (const r of await db.all("select id, field from _pending where tbl = ?", [name])) {
      const fields = pending.get(r.id as string) ?? new Set<string>();
      fields.add(r.field as string);
      pending.set(r.id as string, fields);
    }
    // A mark no noted edit made (an edit of another kind, or one from before they were noted) can't be merged.
    await db.exec(NOTED);
    const unnoted = await db.all("select 1 from _dirtyrows d where d.tbl = ? and not exists (select 1 from _noted n where n.tbl = d.tbl and d.seq between n.lo and n.hi) limit 1", [name]);
    if (unnoted.length > 0) return null;
    // Pages changed, made or removed: a page renamed is one removed and one made, for the same row.
    const pages = new Map<string, string>();
    for (const file of touched) {
      if (!file.startsWith(inPages)) continue;
      const id = rowIdOfBodyFile(file.slice(inPages.length))!;
      if (!now.has(file)) {
        if (!pages.has(id)) pages.set(id, "");
        continue;
      }
      const text = await fs.readText(joinPath(tableDir(bundle, name), file));
      if (text === null) return null;
      pages.set(id, text);
    }
    // A page edited here: its file as the app's own saving left it reads as the index's page, and is
    // taken as seen (its edit is in its file). Changed elsewhere too, which to keep is the person's to say.
    for (const [id, text] of pages) {
      if (!pending.get(id)?.has(PAGE)) continue;
      if ((await pageReadsAs(db, name, id, text)) !== true) return null;
      await db.run("delete from _pending where tbl = ? and id = ? and field = ?", [name, id, PAGE]);
      pending.get(id)!.delete(PAGE);
      if (pending.get(id)!.size === 0) pending.delete(id);
      pages.delete(id);
    }
    const before = await queryIndex(db, { name, schema });
    const starts = await rowFileStarts(db, name);
    if (!before || starts.length === 0 || starts.some((f) => !was.has(inRows + f.name))) return null;
    const startOf = new Map(starts.map((f) => [f.name, f.first]));
    const isNow = (file: string) => now.has(inRows + file);
    const order = rowsFileOrder([...new Set([...starts.map((f) => f.name), ...[...now.keys()].filter((f) => f.startsWith(inRows)).map((f) => f.slice(inRows.length))])]);
    const same = (file: string) => startOf.has(file) && isNow(file) && !differs(inRows + file);

    // Each run of files not as they were, as the lines it has now against the rows it held.
    const ranges: RowRange[] = [];
    // Files whose rows the merge left other than the files have them: written again by the next save.
    const remark = new Set<string>();
    // Each file's first rows' ids, in its order: where it starts is the earliest of them still in the index.
    const firstIds = new Map<string, string[]>();
    const sizes = new Map<string, number>();
    let churn = 0;
    for (let i = 0; i < order.length; ) {
      if (same(order[i]!)) {
        i++;
        continue;
      }
      let j = i;
      while (j < order.length && !same(order[j]!)) j++;
      const files = order.slice(i, j);
      const next = order[j];
      i = j;
      const upTo = next === undefined ? null : startOf.get(next)!;
      const firstOld = files.find((f) => startOf.has(f));
      // Files only made: their rows go between the files around them.
      const from = firstOld !== undefined ? startOf.get(firstOld)! : (upTo ?? ((await lastRowPlace(db, name)) ?? 0) + 1);
      // Held whole while it's compared: a run past about a rows file's size is built again instead.
      let bytes = 0;
      for (const file of files) if (isNow(file)) bytes += (await platform.size(rowsFile(bundle, name, file))) ?? 0;
      if (bytes > RUN_AT_MOST) return null;
      const lines: string[] = [];
      for (const file of files) {
        if (!isNow(file)) continue;
        const read = await linesIn(rowsFile(bundle, name, file));
        if (read === null) return null;
        sizes.set(file, read.bytes);
        const ids = read.lines.slice(0, 64).map(idOfLine);
        if (ids.some((id) => id === null)) return null;
        firstIds.set(file, ids as string[]);
        lines.push(...read.lines);
      }
      const held: { pos: number; line: string }[] = [];
      for await (const batch of storedRowLines(db, { name, schema, from, ...(upTo !== null ? { before: upTo } : {}) })) held.push(...batch);
      if (pending.size > 0) {
        const merged = await mergedWith(db, name, schema, pending, lines, held);
        if (merged === null) return null;
        if (merged.changed) for (const file of files) if (isNow(file)) remark.add(file);
        lines.splice(0, lines.length, ...merged.lines);
        // The run's first row may be one the files don't have any more, kept here: its first file starts there.
        const firstFile = files.find(isNow);
        const firstId = lines[0] === undefined ? null : idOfLine(lines[0]);
        if (merged.changed && firstFile !== undefined && firstId !== null) firstIds.set(firstFile, [firstId, ...(firstIds.get(firstFile) ?? [])]);
      }
      // Lines as they were stay where they are: only each stretch that differs is taken out and put in.
      // (A row's line is unique, its id being in it: so where a line is now finds where the two meet again.)
      const lineAt = new Map<string, number>();
      for (let q = 0; q < lines.length; q++) lineAt.set(lines[q]!, q);
      let o = 0;
      let n = 0;
      while (o < held.length || n < lines.length) {
        if (o < held.length && n < lines.length && held[o]!.line === lines[n]) {
          o++;
          n++;
          continue;
        }
        let p = o;
        let q = lines.length;
        for (; p < held.length; p++) {
          const k = lineAt.get(held[p]!.line);
          if (k !== undefined && k >= n) {
            q = k;
            break;
          }
        }
        churn += p - o + (q - n);
        const put = lines.slice(n, q);
        const diagnostics: ValidationError[] = [];
        const unread: UnreadLine[] = [];
        const rows = parseRowsText(put.join("\n"), diagnostics, unread);
        if (unread.length > 0 || diagnostics.length > 0 || rows.length !== put.length) return null;
        ranges.push({
          // Rows only put in go after the row before them: at the run's start, the last of the files before it.
          from: o < p ? held[o]!.pos : o > 0 ? held[o - 1]!.pos + 1 : ((await lastRowPlace(db, name, from)) ?? 0) + 1,
          before: p < held.length ? held[p]!.pos : upTo,
          rows,
        });
        o = p;
        n = q;
      }
    }
    if (churn > before.count * TAKE_IN_AT_MOST) return null;

    await db.exec(KEPT);
    const sizesKept = new Map((await db.all("select name, bytes from _keptfiles where tbl = ?", [name])).map((r) => [r.name as string, Number(r.bytes)]));
    // Where each file starts now, said in the same transaction as its rows are placed.
    const placed = async (placeOf: (old: number) => number): Promise<void> => {
      const firsts: (number | null)[] = [];
      const files = order.filter(isNow);
      for (const file of files) {
        if (same(file)) firsts.push(placeOf(startOf.get(file)!));
        else {
          const found = await rowPlaces(db, name, firstIds.get(file) ?? []);
          firsts.push(found.length > 0 ? Math.min(...found) : null);
        }
      }
      // A file with no rows starts where the next one does.
      let after = ((await lastRowPlace(db, name)) ?? 0) + 1;
      for (let k = firsts.length - 1; k >= 0; k--) after = firsts[k] = firsts[k] ?? after;
      await setRowFileStarts(db, name, files.map((file, k) => ({ name: file, first: firsts[k]! })));
      await kept(db, name, files.map((file) => ({ name: file, bytes: sizes.get(file) ?? sizesKept.get(file) ?? 0 })));
      // Edits' marks go with their rows; a file the merge left other than it is, marked at its start.
      for (const r of await db.all("select seq, pos from _dirtyrows where tbl = ?", [name])) {
        const pos = placeOf(Number(r.pos));
        if (pos !== Number(r.pos)) await db.run("update _dirtyrows set pos = ? where seq = ?", [pos, r.seq]);
      }
      const markedBefore = await lastMark(db, name);
      for (const [k, file] of files.entries()) if (remark.has(file)) await db.run("insert into _dirtyrows(tbl, pos) values(?, ?)", [name, firsts[k]!]);
      // Marks of what the merge already holds: noted.
      await notedAfter(db, name, markedBefore);
    };
    if (ranges.length > 0) await replaceRowRanges(db, { name, schema, ranges, key, within: placed, ...BATCH });
    else {
      await db.exec("begin");
      try {
        await placed((place) => place);
        await db.exec("commit");
      } catch (error) {
        await db.exec("rollback").catch(() => {});
        throw error;
      }
    }

    // Each page to its row, as a range of that one row (taken in again, if this stops before its stamps are kept, as nothing is changed by doing so twice).
    const paged: RowRange[] = [];
    for (const [id, text] of pages) {
      const at = (await rowPlaces(db, name, [id]))[0];
      // A page with no row: none is shown.
      if (at === undefined) continue;
      let line: string | undefined;
      for await (const batch of storedRowLines(db, { name, schema, from: at, before: at + 1 })) line ??= batch[0]?.line;
      if (line === undefined) continue;
      paged.push({ from: at, before: at + 1, rows: parseRowsText(line, [], []), bodies: { [id]: text } });
    }
    if (paged.length > 0) await replaceRowRanges(db, { name, schema, ranges: paged.sort((a, b) => a.from - b.from), key, ...BATCH });
    await keepStamps(db, name, now);
    return (await queryIndex(db, { name, schema }))?.count ?? null;
  }

  /** takeIn, a failure said and taken as "made again". */
  async function takenIn(bundle: string, db: SqlDriver, name: string, schema: TableSchema, now: Map<string, string>, was: Map<string, string>): Promise<number | null> {
    try {
      return await takeIn(bundle, db, name, schema, now, was);
    } catch (error) {
      console.warn(`${bundle}/${name}: its change from elsewhere couldn't be taken in, so it's read again:`, error);
      return null;
    }
  }

  /** A page edited here, as a field noted in PENDING. */
  const PAGE = "";

  /** What edits changed, by row and field, with the number of the last mark (PENDING). */
  async function notePending(db: SqlDriver, name: string, edits: readonly IndexEdit[], markedBefore: number): Promise<void> {
    await db.exec(PENDING);
    const seq = await lastMark(db, name);
    const note = (id: string, field: string) => db.run("insert or replace into _pending(tbl, id, field, seq) values(?, ?, ?, ?)", [name, id, field, seq]);
    for (const edit of edits) {
      if (edit.kind === "cell") await note(edit.rowId, edit.field);
      else if (edit.kind === "add" || edit.kind === "restore") {
        await db.run("delete from _pending where tbl = ? and id = ? and field = '-'", [name, edit.rowId]);
        await note(edit.rowId, "+");
      } else if (edit.kind === "remove") {
        await db.run("delete from _pending where tbl = ? and id = ? and field = '+'", [name, edit.rowId]);
        await note(edit.rowId, "-");
      } else if (edit.kind === "body") await note(edit.rowId, PAGE);
    }
    // The marks these edits made are said by what's noted (cells' formulas and notes make none).
    await notedAfter(db, name, markedBefore);
  }

  /**
   * Before a table is read again: what was erased from it (SPEC section 15)
   * is in none of its files, whatever a sync put back, nor among the edits
   * here waiting to be written, nor in its index, which is made again. One
   * with other edits here keeps its index until they're in its files.
   */
  async function forgotten(bundle: string, db: SqlDriver, name: string): Promise<void> {
    const dir = tableDir(bundle, name);
    const { erased } = await readErased(fs, dir);
    // Its files are the app's own and written whole, but where it's indexed in place.
    if (erased?.length && places.has(bundle)) {
      await forgetErased(fs, dir);
      await db.exec(PENDING);
      for (const e of erased) if (e.field === undefined) await db.run("delete from _pending where tbl = ? and id = ? and field <> '-'", [name, e.row]);
    }
    if ((await indexKey(db, name)) !== null && (await unsaved(db, name))) return;
    await forgetInIndex(db, name, await fs.readText(joinPath(dir, TableEntry.erased)));
  }

  /** Whether a table has edits here not yet in its files. */
  async function unsaved(db: SqlDriver, name: string): Promise<boolean> {
    if ((await indexKey(db, name)) !== "saved") return true;
    await db.exec(DIRTY);
    return (await db.all("select 1 from _dirtyrows where tbl = ? limit 1", [name])).length > 0;
  }

  /**
   * A table of a bundle indexed where it is (inPlace): its index kept while
   * its files are as it was made from, else made again from its rows files
   * where they are. The stamps are taken before the files are read, so a
   * file changed during the reading is found changed next time.
   */
  async function ensureInPlace(
    bundle: string,
    db: SqlDriver,
    name: string,
    schema: TableSchema,
    again: boolean,
    onProgress?: (done: number, total: number) => void,
  ): Promise<number> {
    await forgotten(bundle, db, name);
    const now = await stampsNow(bundle, name);
    const was = await stampsKept(db, name);
    if (!again && sameStamps(now, was)) {
      const before = await queryIndex(db, { name, schema });
      if (before) return before.count;
    }
    // Changed elsewhere: what changed taken in, when it can be.
    if (!again && was.size > 0) {
      const took = await takenIn(bundle, db, name, schema, now, was);
      if (took !== null) return took;
      // Edits here not yet in its files, and a change that can't be merged with them: the index
      // is kept as it is, edits and all, and nothing is saved over the change (elsewhere).
      if (await unsaved(db, name)) {
        const before = await queryIndex(db, { name, schema });
        if (before) {
          elsewhere.add(`${bundle}/${name}`);
          return before.count;
        }
      }
    }
    elsewhere.delete(`${bundle}/${name}`);
    // Its pages and cells' formulas, read with its fields, as an archive's are.
    const table = await readTable(fs, tableDir(bundle, name), { rows: "later" });
    const inRows = [...now.keys()].filter((f) => f.startsWith(`${ROWS_DIR}/`)).map((f) => f.slice(ROWS_DIR.length + 1));
    // Kept before D51: its one rows.ndjson, read where it is (the writer moves it into rows/ when it next saves).
    const paths = inRows.length > 0 ? rowsFileOrder(inRows).map((file) => ({ file, path: rowsFile(bundle, name, file) })) : now.has(LEGACY_ROWS_FILE) ? [{ file: FIRST_ROWS_FILE, path: joinPath(tableDir(bundle, name), LEGACY_ROWS_FILE) }] : [];
    const files: { name: string; chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array> }[] = [];
    const sizes: { name: string; bytes: number }[] = [];
    let size = 0;
    for (const { file, path } of paths) {
      const have = await platform.size(path);
      if (have === null) throw new Error("its rows changed as they were read");
      files.push({ name: file, chunks: platform.pieces(path, have, READ_STEP) });
      sizes.push({ name: file, bytes: have });
      size += have;
    }
    const starts: RowFileStart[] = [];
    const count = await buildIndexFromBytes(db, {
      name,
      schema,
      rows: { files, size, onFile: (file, first) => void starts.push({ name: file, first }) },
      ...(table.bodies ? { bodies: table.bodies } : {}),
      ...(table.cells ? { cells: table.cells } : {}),
      key: "saved",
      commitEvery: COMMIT_EVERY,
      ...BATCH,
      ...(onProgress ? { onProgress } : {}),
    });
    await setRowFileStarts(db, name, starts);
    await kept(db, name, sizes);
    await keepStamps(db, name, now);
    await forgetEdits(db, name);
    return count;
  }

  // Which archive a table's index was made from, while nothing has been saved over it since.
  const FROM = "create table if not exists _fromarchive(tbl text primary key, stamp text not null)";
  async function madeFrom(db: SqlDriver, table: string): Promise<string | null> {
    await db.exec(FROM);
    return ((await db.all("select stamp from _fromarchive where tbl = ?", [table]))[0]?.stamp as string | undefined) ?? null;
  }
/**
   * Whether a table's index is the archive `stamp`'s rows, or those and edits made here that no save
   * has written: an app ended before it saved leaves them there, and reading the archive again would
   * lose them. A half-built index has no key, and one saved over isn't said to be made from it.
   */
  async function holdsArchive(db: SqlDriver, table: string, stamp: string): Promise<boolean> {
    if ((await madeFrom(db, table)) !== stamp) return false;
    const key = await indexKey(db, table);
    return key === "saved" || (key !== null && (await unsaved(db, table)));
  }

  async function setMadeFrom(db: SqlDriver, table: string, stamp: string | null): Promise<void> {
    await db.exec(FROM);
    await db.run("delete from _fromarchive where tbl = ?", [table]);
    if (stamp !== null) await db.run("insert into _fromarchive(tbl, stamp) values(?, ?)", [table, stamp]);
  }

  /** A table's rows files in pieces, in file order, when each is whole; null when one is missing or was cut short. */
  async function keptRows(
    db: SqlDriver,
    bundle: string,
    table: string,
  ): Promise<{ files: { name: string; chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array> }[]; size: number } | null> {
    // Kept before D51 as the table's rows.ndjson: moved into rows/.
    const legacy = joinPath(tableDir(bundle, table), LEGACY_ROWS_FILE);
    if ((await platform.size(rowsPath(bundle, table))) === null && (await platform.size(legacy)) !== null) {
      await fs.mkdir(rowsDir(bundle, table));
      await fs.rename(legacy, rowsPath(bundle, table));
    }
    await db.exec(KEPT);
    let files = (await db.all("select name, bytes from _keptfiles where tbl = ?", [table])).map((r) => ({ name: r.name as string, bytes: Number(r.bytes) }));
    if (files.length === 0) {
      // Kept before D51: one file, its size in _kept.
      await db.exec("create table if not exists _kept(name text primary key, bytes integer not null)");
      const whole = (await db.all("select bytes from _kept where name = ?", [table]))[0]?.bytes;
      if (whole === undefined) return null;
      files = [{ name: FIRST_ROWS_FILE, bytes: Number(whole) }];
    }
    const order = rowsFileOrder(files.map((f) => f.name));
    const out: { name: string; chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array> }[] = [];
    let size = 0;
    for (const name of order) {
      const path = rowsFile(bundle, table, name);
      const have = await platform.size(path);
      if (have === null || have !== files.find((f) => f.name === name)!.bytes) return null;
      out.push({ name, chunks: platform.pieces(path, have, READ_STEP) });
      size += have;
    }
    return { files: out, size };
  }

  // -- What the screen asks ---------------------------------------------------

  async function openZip(bytes: Uint8Array, taken: Iterable<string>, from: number = INDEXED_FROM): Promise<OpenedLarge> {
    const first: Record<string, Row[]> = {};
    const counts: Record<string, number> = {};
    const large = new Map<string, { rows: LazyZipEntry; bodies: Record<string, string>; cells?: CellFormula[]; stamp: string | null }>();
    // The archive, as a stamp: an index made from this same file is taken as it is (ensure).
    const stamp = archiveStamp(bytes);
    const opened = await openArchive(bytes, taken, {
      // A large table's rows are left compressed: only their start is read here, so the
      // screen has rows to show at once, however large the table. The rest is read by `ensure`.
      rowsLazily: (name, table, rows) => {
        if (!canBeIndexed(table) || rowsHoldErased(rows.chunks(), table)) return false;
        const head = rows.head(HEAD_BYTES);
        // How many rows it holds isn't known until it's all read: judged from how many its start holds.
        // (To two figures, when judged: it is shown until the reading is done.)
        const judged = Math.round((linesInBytes(head) / head.length) * rows.size);
        const figures = 10 ** Math.max(0, String(judged).length - 2);
        const count = head.length >= rows.size ? linesInBytes(head) : Math.round(judged / figures) * figures;
        if (count < from) return false;
        large.set(name, { rows, bodies: table.bodies, ...(table.cells ? { cells: table.cells } : {}), stamp });
        first[name] = firstRowsInBytes(head, FIRST_ROWS);
        counts[name] = count;
        return true;
      },
    });
    for (const [name, count] of Object.entries(counts)) opened.bundle.tables[name]!.indexed = { count, version: 0 };
    const anyLarge = large.size > 0;
    // The same file opened again: a table whose index was made from it is taken as it is, said
    // before anything is shown, so the screen never says it's being read.
    if (anyLarge && stamp !== null) {
      const { driver } = await open(opened.key);
      for (const name of [...large.keys()]) {
        const schema = opened.bundle.tables[name]!.schema;
        const count = await inTurn(async () => {
          if (!(await holdsArchive(driver, name, stamp))) return null;
          const before = await queryIndex(driver, { name, schema });
          return before && (await keptRows(driver, opened.key, name)) !== null ? before.count : null;
        });
        if (count === null) continue;
        opened.bundle.tables[name]!.indexed = { count, version: 0, kept: true };
        large.delete(name);
      }
    }
    if (anyLarge) {
      // The folder, whole but for the large tables' rows (the writer leaves an indexed table's rows file alone).
      await writeBundleTo(fs, bundleDir(opened.key), opened.bundle);
      for (const [name, table] of large) waiting.set(`${opened.key}/${name}`, table);
      // Not waited for: whatever is asked of this bundle next is answered after it.
      void open(opened.key);
    }
    return { opened, first };
  }

  // Each bundle's rows written to its files here, counted: a pack that began before one isn't the index's.
  const rowWrites = new Map<string, number>();
  const rowWritesOf = (bundle: string): number => rowWrites.get(bundle) ?? 0;

  async function packedAs(bundle: string, stamp: string | null, rowWritesBefore: number): Promise<void> {
    if (stamp === null) return;
    // After any save under way, which would write what the pack didn't take in.
    await (saving.get(bundle) ?? Promise.resolve());
    if (rowWritesOf(bundle) !== rowWritesBefore) return;
    await inTurn(async () => {
      if (rowWritesOf(bundle) !== rowWritesBefore) return;
      const { driver } = await open(bundle);
      await driver.exec(KEPT);
      await driver.exec(DIRTY);
      for (const r of await driver.all("select distinct tbl from _keptfiles", [])) {
        const name = r.tbl as string;
        if ((await indexKey(driver, name)) !== "saved") continue;
        if ((await driver.all("select 1 from _dirtyrows where tbl = ? limit 1", [name])).length > 0) continue;
        await setMadeFrom(driver, name, stamp);
      }
    });
  }

  /** The bundle's tables kept in an index here, each with whether it holds edits its files don't, and whether those files are whole. */
  async function indexedHere(bundle: string): Promise<{ name: string; edits: boolean; whole: boolean }[]> {
    if (!held.has(bundle) && (await fs.list(bundleDir(bundle))) === null) return [];
    return inTurn(async () => {
      const { driver } = await open(bundle);
      await driver.exec(KEPT);
      const out: { name: string; edits: boolean; whole: boolean }[] = [];
      for (const r of await driver.all("select distinct tbl from _keptfiles", [])) {
        const name = r.tbl as string;
        const edits = (await indexKey(driver, name)) !== null && (await unsaved(driver, name));
        out.push({ name, edits, whole: (await keptRows(driver, bundle, name)) !== null });
      }
      return out;
    });
  }

  async function writeEditsLeft(bundle: string): Promise<void> {
    for (const { name, edits, whole } of await indexedHere(bundle)) {
      if (!whole) throw new Error(`The rows of ${name} kept here aren’t whole.`);
      if (!edits) continue;
      const schema = JSON.parse((await fs.readText(joinPath(tableDir(bundle, name), TableEntry.schema))) ?? "null") as TableSchema;
      if (!(await openIndexDatabase(bundle).save(name, schema, true))) throw new Error(`${name} was edited as it was being saved.`);
    }
  }

  /** Make a table's index: from an archive just read, kept from before, or again from its rows kept here. */
  async function ensure(
    bundle: string,
    db: SqlDriver,
    name: string,
    schema: TableSchema,
    again: boolean,
    onProgress?: (done: number, total: number) => void,
  ): Promise<number> {
    if (places.has(bundle)) return ensureInPlace(bundle, db, name, schema, again, onProgress);
    const fresh = again ? undefined : waiting.get(`${bundle}/${name}`);
    // The same file opened again: its index, made from it and not saved over since, is taken as it is,
    // with any edits it holds that the app was ended before saving (`unsaved` says so).
    if (fresh && fresh.stamp !== null && (await holdsArchive(db, name, fresh.stamp))) {
      const before = await queryIndex(db, { name, schema });
      if (before && (await keptRows(db, bundle, name)) !== null) {
        waiting.delete(`${bundle}/${name}`);
        return before.count;
      }
    }
    await forgotten(bundle, db, name);
    if (fresh) {
      // Read a piece at a time: into the index, and each rows file into its own file kept beside it.
      await fs.mkdir(rowsDir(bundle, name));
      const parts = fresh.rows.parts ?? [{ name: FIRST_ROWS_FILE, entry: fresh.rows }];
      const starts: RowFileStart[] = [];
      const sizes = new Map<string, number>();
      let out: FileWriter | null = null;
      try {
        const count = await buildIndexFromBytes(db, {
          name,
          schema,
          rows: {
            files: parts.map((p) => ({ name: p.name, chunks: p.entry.chunks() })),
            size: fresh.rows.size,
            onFile: async (file, first) => {
              await out?.close();
              out = await platform.writer(rowsFile(bundle, name, file));
              starts.push({ name: file, first });
              sizes.set(file, 0);
            },
            keep: (chunk, file) => {
              sizes.set(file, sizes.get(file)! + chunk.length);
              return out!.write(chunk);
            },
          },
          bodies: fresh.bodies,
          ...(fresh.cells ? { cells: fresh.cells } : {}),
          key: "saved",
          commitEvery: COMMIT_EVERY,
          ...BATCH,
          ...(onProgress ? { onProgress } : {}),
        });
        await (out as FileWriter | null)?.close();
        await setRowFileStarts(db, name, starts);
        await kept(db, name, [...sizes].map(([file, bytes]) => ({ name: file, bytes })));
        await setMadeFrom(db, name, fresh.stamp);
        await forgetEdits(db, name);
        waiting.delete(`${bundle}/${name}`);
        return count;
      } catch (error) {
        // A damaged archive is found out at its end: nothing of it is kept.
        try {
          await (out as FileWriter | null)?.close();
        } catch {
          // Closed already.
        }
        for (const file of sizes.keys()) await fs.remove(rowsFile(bundle, name, file));
        throw error;
      }
    }
    if (!again) {
      // Opened before: the index kept here.
      const before = await queryIndex(db, { name, schema });
      if (before) return before.count;
    }
    const rows = await keptRows(db, bundle, name);
    if (!rows) throw new Error("its rows are no longer on this device");
    const starts: RowFileStart[] = [];
    const count = await buildIndexFromBytes(db, {
      name,
      schema,
      rows: { ...rows, onFile: (file, first) => void starts.push({ name: file, first }) },
      key: "saved",
      commitEvery: COMMIT_EVERY,
      ...BATCH,
      ...(onProgress ? { onProgress } : {}),
    });
    await setRowFileStarts(db, name, starts);
    // Its rows placed afresh: marks of where edits were would point at other rows now, and the files are the index.
    await forgetEdits(db, name);
    return count;
  }

  function build(bundle: string, name: string, schema: TableSchema, again: boolean, onProgress?: (done: number, total: number) => void): Promise<number> {
    const done = afterBuild(bundle, () => open(bundle)).then(({ driver }) => {
      // The database, asked a statement at a time, each in its turn.
      const stepped: SqlDriver = {
        exec: (sql) => inTurn(() => driver.exec(sql)),
        run: (sql, params) => inTurn(() => driver.run(sql, params)),
        all: (sql, params) => inTurn(() => driver.all(sql, params)),
        ...(driver.batch ? { batch: (sql: string, params: Parameters<NonNullable<SqlDriver["batch"]>>[1]) => inTurn(() => driver.batch!(sql, params)) } : {}),
      };
      return ensure(bundle, stepped, name, schema, again, onProgress).then(async (count) => {
        // What a build left in the log goes into the index, and the log is emptied.
        await stepped.exec("pragma wal_checkpoint(truncate)").catch(() => {});
        return count;
      });
    });
    building.set(
      bundle,
      done.then(
        () => {},
        () => {},
      ),
    );
    return done;
  }

  /**
   * Write a table's rows out of the index to its rows files beside it (D51):
   * each row to the file it came from, a file past about 25 MB split, and a
   * file left without rows removed. Each is staged, and moved over its file
   * only once all are written.
   */
  async function writeRows(
    bundle: string,
    name: string,
    schema: TableSchema,
    omit: string[] | undefined,
    stop: () => boolean,
    whole: boolean,
  ): Promise<{ files: (RowFileStart & { bytes: number })[]; key: string | null; marked: number; stamps: Map<string, string | null> } | null> {
    const dir = rowsDir(bundle, name);
    await fs.mkdir(dir);
    const staged = (file: string): string => joinPath(dir, `${file}.tmp`);
    const encoder = new TextEncoder();
    // Read on a connection of its own, in one read transaction: the rows as
    // they stood when the save began, however long the writing takes, while
    // the bundle's own connection goes on answering the screen and taking
    // edits. (On that one connection a save held every read behind it.)
    const reader = await platform.openDatabase(indexDir(bundle), "reader");
    // The files written, in file order, each with its size.
    const written: (RowFileStart & { bytes: number })[] = [];
    const inPlace = places.has(bundle);
    const seen = new Map<string, string>();
    // The files this save wrote or removed (by path in the table's folder), each with its stamp after (null: removed).
    const stamps = new Map<string, string | null>();
    let out: FileWriter | null = null;
    let stopped = false;
    // The index's key as these rows have it: the files are this index and no later one.
    let key: string | null = null;
    // Its cells' own formulas (D52), read in the same transaction as the rows.
    let cellsText = "";
    // The last edit mark these files take in (cleared once they're saved).
    let marked = 0;
    // The files kept as they are: only those holding an edited row are written again.
    let keptAsIs: (RowFileStart & { bytes: number })[] = [];
    try {
      // The reader's first look is what fixes what it sees, so it takes a turn of
      // the bundle's own queue: every edit asked before this save has had its
      // turn by then and is in the files, and none comes between.
      await inTurn(async () => {
        await reader.exec("begin");
        key = await indexKey(reader, name);
      });
      const starts = await rowFileStarts(reader, name);
      await reader.exec(DIRTY);
      const marks = await reader.all("select pos, seq from _dirtyrows where tbl = ?", [name]);
      // Where it is: each file's stamp as the index last saw it, so none changed elsewhere is written over.
      if (inPlace) for (const r of await reader.all("select file, stamp from _keptstamps where tbl = ?", [name]).catch(() => [])) seen.set(r.file as string, r.stamp as string);
      marked = marks.reduce((m, r) => Math.max(m, Number(r.seq)), 0);
      await reader.exec(KEPT);
      const sizesKept = new Map((await reader.all("select name, bytes from _keptfiles where tbl = ?", [name])).map((r) => [r.name as string, Number(r.bytes)]));
      // Which files hold an edited row: each mark is in the last file starting at or before it.
      const fileOf = (pos: number): number => {
        let k = 0;
        while (k + 1 < starts.length && starts[k + 1]!.first <= pos) k++;
        return k;
      };
      const touched = new Set(marks.map((r) => fileOf(Number(r.pos))));
      // Only the files with edits, when it can be: all of them when a field is left out of every
      // row, when a build is about to read them, or when nothing says which rows changed.
      // (None marked, and the index as the files were last written: none of them.)
      const none = marks.length === 0 && key === "saved";
      const some =
        !whole && !(omit && omit.length > 0) && starts.length > 0 && (marks.length > 0 || none) && starts.every((f, k) => touched.has(k) || sizesKept.has(f.name));
      const ranges = some
        ? [...touched].sort((a, b) => a - b).map((k) => ({ k, bounds: starts.slice(k, k + 2), from: k === 0 ? undefined : starts[k]!.first, before: starts[k + 1]?.first }))
        : [{ k: -1, bounds: starts, from: undefined, before: undefined }];
      if (some) keptAsIs = starts.filter((_, k) => !touched.has(k)).map((f) => ({ ...f, bytes: sizesKept.get(f.name)! }));
      for (const range of ranges) {
        const placer = rowFilePlacer(range.bounds);
        const sizes = new Map<string, number>();
        // What's been placed in the file being written and not yet written: a piece at a time, not a row at a time.
        let pending = "";
        const flush = async () => {
          if (pending === "" || !out) return;
          await out.write(encoder.encode(pending));
          pending = "";
        };
        const rows = storedRowLines(reader, {
          name,
          schema,
          ...(omit ? { omit } : {}),
          ...(range.from !== undefined ? { from: range.from } : {}),
          ...(range.before !== undefined ? { before: range.before } : {}),
        });
        for await (const batch of rows) {
          // An edit has landed: these files would be out of date as they were finished, and the next save writes them.
          if (stop()) {
            stopped = true;
            break;
          }
          for (const { pos, line } of batch) {
            const bytes = utf8Length(line) + 1;
            const starting = placer.place(pos, bytes);
            if (starting !== null) {
              await flush();
              await out?.close();
              out = await platform.writer(staged(starting));
              sizes.set(starting, 0);
            }
            const file = placer.files[placer.files.length - 1]!.name;
            sizes.set(file, sizes.get(file)! + bytes);
            pending += `${line}\n`;
          }
          await flush();
        }
        await (out as FileWriter | null)?.close();
        out = null;
        if (stopped) break;
        for (const f of placer.files) written.push({ ...f, bytes: sizes.get(f.name) ?? 0 });
      }
      // No rows at all: one empty file, so the folder is kept.
      if (!stopped && written.length === 0 && keptAsIs.length === 0) {
        const file = starts[0]?.name ?? FIRST_ROWS_FILE;
        written.push({ name: file, first: 1, bytes: 0 });
        out = await platform.writer(staged(file));
      }
      if (!stopped) cellsText = await storedCellsText(reader, { name, schema });
      await reader.exec("commit");
    } finally {
      await (out as FileWriter | null)?.close();
      await reader.close().catch(() => {});
    }
    if (stopped) {
      // The files from the save before stay as they are, whole.
      for (const f of written) await fs.remove(staged(f.name));
      for (const entry of (await fs.list(dir)) ?? []) if (!entry.directory && entry.name.endsWith(".tmp")) await fs.remove(joinPath(dir, entry.name));
      return null;
    }
    const files = [...keptAsIs, ...written].sort((a, b) => a.first - b.first);
    // Files left without rows, and a rows.ndjson from before D51.
    const now = new Set(files.map((f) => f.name));
    const gone = ((await fs.list(dir)) ?? []).filter((entry) => !entry.directory && isRowsFileName(entry.name) && !now.has(entry.name)).map((entry) => entry.name);
    const cellsDir = joinPath(tableDir(bundle, name), CELLS_DIR);
    if (inPlace) {
      // Nothing written over a change from elsewhere: each file this replaces or removes is as the index last saw it.
      const cellsGone = ((await fs.list(cellsDir)) ?? []).filter((e) => !e.directory && (!cellsText || e.name !== FIRST_ROWS_FILE)).map((e) => `${CELLS_DIR}/${e.name}`);
      const replaced = [...written.map((f) => f.name), ...gone].map((file) => `${ROWS_DIR}/${file}`);
      if (cellsText) replaced.push(`${CELLS_DIR}/${FIRST_ROWS_FILE}`);
      for (const file of [...replaced, ...cellsGone, LEGACY_ROWS_FILE]) {
        if ((await fs.stamp!(joinPath(tableDir(bundle, name), file))) !== (seen.get(file) ?? null)) {
          for (const f of written) await fs.remove(staged(f.name));
          return null;
        }
      }
    }
    const stampOf = async (file: string) => {
      if (inPlace) stamps.set(file, await fs.stamp!(joinPath(tableDir(bundle, name), file)));
    };
    for (const f of written) {
      await fs.rename(staged(f.name), joinPath(dir, f.name));
      await stampOf(`${ROWS_DIR}/${f.name}`);
    }
    for (const file of gone) {
      await fs.remove(joinPath(dir, file));
      stamps.set(`${ROWS_DIR}/${file}`, null);
    }
    await fs.remove(joinPath(tableDir(bundle, name), LEGACY_ROWS_FILE));
    if (inPlace) stamps.set(LEGACY_ROWS_FILE, null);
    // Cells' own formulas into cells/, beside the rows; none, no cells/ (D52).
    if (cellsText) {
      await fs.mkdir(cellsDir);
      await fs.writeText(joinPath(cellsDir, `${FIRST_ROWS_FILE}.tmp`), cellsText);
      await fs.rename(joinPath(cellsDir, `${FIRST_ROWS_FILE}.tmp`), joinPath(cellsDir, FIRST_ROWS_FILE));
      await stampOf(`${CELLS_DIR}/${FIRST_ROWS_FILE}`);
    }
    for (const entry of (await fs.list(cellsDir)) ?? []) {
      if (entry.directory || (cellsText && entry.name === FIRST_ROWS_FILE)) continue;
      await fs.remove(joinPath(cellsDir, entry.name));
      stamps.set(`${CELLS_DIR}/${entry.name}`, null);
    }
    if (!cellsText && (await fs.list(cellsDir)) !== null) await fs.remove(cellsDir);
    return { files, key, marked, stamps };
  }

  // A bundle's saves, one after another, and how many are under way.
  const saving = new Map<string, Promise<unknown>>();
  let savesUnderWay = 0;
  // Edits asked of each table (`bundle/table`), counted: a save looks before and after.
  const edited = new Map<string, number>();

  /**
   * Work made a step at a time (a search index, a fill), each behind
   * whatever the screen asked meanwhile. `take` resolves true while there's more.
   */
  function inSteps(bundle: string, take: (driver: SqlDriver) => Promise<boolean>): Promise<void> {
    return new Promise((resolve, reject) => {
      const step = (): void => {
        // The screen comes first: a step waits until it has asked for nothing for a moment.
        // So does a save: its rows are the person's edits on their way to the file.
        if (savesUnderWay > 0 || Date.now() - lastAsked < QUIET_MS) return void setTimeout(step, QUIET_MS / 2);
        afterBuild(bundle, () => inTurn(async () => take((await open(bundle)).driver))).then(
          (more) => (more ? void setTimeout(step, 0) : resolve()),
          reject,
        );
      };
      step();
    });
  }

  function openIndexDatabase(bundle: string): IndexDatabase {
    const asked = <T>(run: (h: Held) => Promise<T>): Promise<T> => {
      lastAsked = Date.now();
      return inTurn(async () => run(await open(bundle)));
    };
    return {
      ensure: (name, schema, onProgress) => build(bundle, name, schema, false, onProgress),
      build: (name, schema, onProgress) => build(bundle, name, schema, true, onProgress),
      save: (name, schema, rows, omit, whole) => {
        const run = async (): Promise<boolean> => {
          // After a build of its bundle; then the rows are written beside what the screen asks, not ahead of it.
          await afterBuild(bundle, () => Promise.resolve());
          const table = `${bundle}/${name}`;
          const had = edited.get(table) ?? 0;
          const editedSince = () => !whole && (edited.get(table) ?? 0) !== had;
          // Where it is: a change from elsewhere since the index last saw its files is taken in first, merged
          // with the edits here, so nothing is written over it; one that can't be, and nothing is written.
          if (places.has(bundle)) {
            const ready = await asked(async ({ driver }) => {
              if (elsewhere.has(table)) return false;
              const now = await stampsNow(bundle, name);
              const was = await stampsKept(driver, name);
              if (sameStamps(now, was)) return true;
              if ((await takenIn(bundle, driver, name, schema, now, was)) !== null) return true;
              elsewhere.add(table);
              return false;
            });
            if (!ready) return false;
          }
          // Rows the file doesn't have yet are written whether or not the screen knows of them: the
          // index says (edits made before the app was ended, whose save was stopped or never began).
          const write = rows || (await asked(({ driver }) => indexKey(driver, name))) !== "saved";
          const written = write ? await writeRows(bundle, name, schema, omit, editedSince, !!whole) : null;
          if (write && written === null) return false;
          // Said in one turn with the last look, so no edit comes between them.
          return asked(async ({ driver }) => {
            if (editedSince()) return false;
            // The file is the index as the reader saw it, and every edit gives the index a
            // new key: one that has moved on says the index holds something the file doesn't.
            // Not asked of the save a build is about to read: the screen holds edits for that
            // one, and it always ends saved.
            if (!whole && written !== null && (await indexKey(driver, name)) !== written.key) return false;
            if (written !== null) {
              await setRowFileStarts(driver, name, written.files);
              await kept(driver, name, written.files);
              // Where it is: the stamps of the files this save wrote or removed, as it left them; every
              // other file's as the index last saw it, so a change made to one meanwhile is still taken in.
              if (places.has(bundle)) {
                const stamps = await stampsKept(driver, name);
                for (const [file, stamp] of written.stamps) {
                  if (stamp === null) stamps.delete(file);
                  else stamps.set(file, stamp);
                }
                await keepStamps(driver, name, stamps);
              }
              // Its rows are this device's now, not the archive's (until they're packed into it: packedAs).
              await setMadeFrom(driver, name, null);
              rowWrites.set(bundle, rowWritesOf(bundle) + 1);
              // The edits these files took in are in them.
              await driver.exec(DIRTY);
              await driver.run("delete from _dirtyrows where tbl = ? and seq <= ?", [name, written.marked]);
              await driver.exec(PENDING);
              await driver.run("delete from _pending where tbl = ? and seq <= ?", [name, written.marked]);
              await driver.exec(NOTED);
              await driver.run("delete from _noted where tbl = ? and hi <= ?", [name, written.marked]);
            }
            await setIndexKey(driver, name, "saved");
            return true;
          });
        };
        savesUnderWay++;
        const done = (saving.get(bundle) ?? Promise.resolve()).then(run, run).finally(() => {
          savesUnderWay--;
        });
        saving.set(
          bundle,
          done.catch(() => {}),
        );
        return done;
      },
      peek: (name, start, end) => asked(({ driver }) => rowsBeingBuilt(driver, name, start, end)),
      // An edit waits for a build of its bundle; a read is answered between the build's statements.
      rows: (request) => {
        if (request.ask !== "edits" && request.ask !== "elsewhere") return asked(({ serve }) => serve(request));
        const inPlaceBundle = places.has(bundle);
        // Counted as it's asked, before its turn: a save under way sees it at once.
        const table = `${bundle}/${request.name}`;
        edited.set(table, (edited.get(table) ?? 0) + 1);
        // The rows it changes, where they were and where they are: the files holding them are written again.
        const ids = [...new Set(request.ask === "elsewhere" ? request.changes.map(changedRow) : request.edits.flatMap((e) => (e.kind === "cell" || e.kind === "add" || e.kind === "remove" || e.kind === "restore" ? [e.rowId] : [])))];
        return afterBuild(bundle, () =>
          asked(async ({ driver, serve }) => {
            const before = await rowPlaces(driver, request.name, ids);
            const markedBefore = inPlaceBundle ? await lastMark(driver, request.name) : 0;
            const made = await serve(request);
            const places = new Set([...before, ...(await rowPlaces(driver, request.name, ids))]);
            if (places.size > 0 && !(inPlaceBundle && request.ask === "elsewhere")) {
              await driver.exec(DIRTY);
              for (const pos of places) await driver.run("insert into _dirtyrows(tbl, pos) values(?, ?)", [request.name, pos]);
            }
            // Changed elsewhere, where it is: its files have it already, and are taken as they are when it's next saved.
            if (inPlaceBundle && request.ask === "edits") await notePending(driver, request.name, request.edits, markedBefore);
            return made;
          }),
        );
      },
      search: (name) => inSteps(bundle, (driver) => buildSearchIndex(driver, name, SEARCH_STEP)),
      checked: (name) => asked(({ driver }) => checkOf(driver, name)),
      check: async (name, schema, pages) => {
        let run: IndexCheckRun | null = null;
        await inSteps(bundle, (driver) => (run ??= indexCheck(driver, { name, schema, ...(pages ? { bodies: pagesOf(pages) } : {}), batchSize: SEARCH_STEP })).step());
        return asked(({ driver }) => checkOf(driver, name));
      },
      // One transaction, in one turn, after a build of its bundle.
      alter: (name, from, to, options = {}) => afterBuild(bundle, () => asked(({ driver }) => alterIndex(driver, name, from, to, options))),
      fill: (name, schema) => inSteps(bundle, (driver) => fillIndex(driver, name, schema, SEARCH_STEP)),
      unsaved: (name) => asked(({ driver }) => unsaved(driver, name)),
      changedElsewhere: (name) => elsewhere.has(`${bundle}/${name}`),
      heldRows: (name) => {
        const entry = waiting.get(`${bundle}/${name}`);
        if (!entry) return null;
        const rows = { ...readHeldRows(entry.rows, FIRST_ROWS_FILE), ...(entry.cells ? { cells: entry.cells } : {}) };
        waiting.delete(`${bundle}/${name}`);
        return rows;
      },
      close: () =>
        afterBuild(bundle, async () => {
          await saving.get(bundle);
          return inTurn(async () => {
            const on = held.get(bundle);
            held.delete(bundle);
            if (on) await (await on).driver.close();
          });
        }),
    };
  }

  async function removeFolder(bundle: string): Promise<void> {
    if (held.has(bundle)) await openIndexDatabase(bundle).close();
    for (const key of [...waiting.keys()]) if (key.startsWith(`${bundle}/`)) waiting.delete(key);
    // A bundle indexed where it is belongs to the person: only its index, in the cache, goes.
    if (places.has(bundle)) {
      await fs.remove(indexDir(bundle));
      places.delete(bundle);
      return;
    }
    await fs.remove(bundleDir(bundle));
  }

  async function removeAllFolders(): Promise<void> {
    for (const bundle of [...held.keys()]) await openIndexDatabase(bundle).close();
    waiting.clear();
    // The app's own folders; bundles indexed where they are stay where they are, and only their indexes go.
    await fs.remove(platform.home());
    for (const bundle of [...places.keys()]) await fs.remove(indexDir(bundle));
    places.clear();
  }

  /** Whether any file of a table's folder names one of these rows. */
  async function namesAny(dir: string, erased: readonly Erasure[]): Promise<boolean> {
    const gone = new Erased(erased, { fields: [] });
    for (const inside of ["", ROWS_DIR, CELLS_DIR, TableEntry.bodies, TableEntry.history]) {
      for (const e of (await fs.list(joinPath(dir, inside))) ?? []) {
        if (e.directory) continue;
        if (gone.inUnreadable(e.name)) return true;
        if (e.name === TableEntry.erased || !/\.(ndjson|md|tmp)$/.test(e.name)) continue;
        const text = (await fs.readText(joinPath(dir, inside, e.name))) ?? "";
        if (gone.inUnreadable(text)) return true;
      }
    }
    return false;
  }

  async function namesMost(dir: string, rows: readonly Erasure[]): Promise<boolean> {
    let has = 0;
    for (const row of rows) if (await namesAny(dir, [row])) has++;
    return has * 2 > rows.length;
  }

  /** The bundles kept here, open or not, but for those indexed where they are. */
  async function copiesHere(): Promise<string[]> {
    const kept = ((await fs.list(platform.home())) ?? []).filter((e) => e.directory && e.name.endsWith(BUNDLE_EXTENSION)).map((e) => e.name.slice(0, -BUNDLE_EXTENSION.length));
    return [...new Set([...kept, ...held.keys()])].filter((bundle) => !places.has(bundle));
  }

  async function letGo(known: ReadonlyMap<string, readonly Erasure[]>, settle: (folder: string) => Promise<void>): Promise<void> {
    for (const bundle of await copiesHere()) {
      let mine = false;
      for (const [name, rows] of known) mine ||= rows.length > 0 && (await namesMost(tableDir(bundle, name), rows));
      if (!mine) continue;
      for (const { name, directory } of (await fs.list(joinPath(bundleDir(bundle), "tables"))) ?? []) {
        if (!directory) continue;
        // Only a table with an index can have edits its files haven't.
        const waits = await inTurn(async () => {
          const { driver } = await open(bundle);
          return (await indexKey(driver, name)) !== null && (await unsaved(driver, name));
        });
        if (!waits) continue;
        const { schema } = await readTable(fs, tableDir(bundle, name), { rows: "later" });
        if (!(await openIndexDatabase(bundle).save(name, schema, true))) throw new Error(`${name}'s last edits couldn't be written`);
      }
      await settle(bundleDir(bundle));
      await removeFolder(bundle);
    }
  }

  async function forgetErasedCopies(erased: ReadonlyMap<string, readonly Erasure[]>, whole = false): Promise<void> {
    for (const bundle of await copiesHere()) {
      for (const [name, list] of erased) {
        const dir = tableDir(bundle, name);
        if (whole) {
          if (!(await namesMost(dir, list))) continue;
          await removeFolder(bundle);
          break;
        }
        if (!waiting.has(`${bundle}/${name}`) && !(await namesAny(dir, list))) continue;
        if (!held.has(bundle)) {
          await removeFolder(bundle);
          break;
        }
        const db = openIndexDatabase(bundle);
        const { schema } = await readTable(fs, dir, { rows: "later" });
        const named = new Map(schema.fields.map((f) => [f.id, f.name]));
        const edits = list.flatMap((e): IndexEdit[] => {
          if (e.field === undefined) return [{ kind: "remove", rowId: e.row }];
          const field = named.get(e.field);
          return field === undefined ? [] : [{ kind: "cell", rowId: e.row, field, value: undefined }];
        });
        // Out of its rows, as an edit is, and those written: then out of the rest of its files, and the index made again from them.
        await db.ensure(name, schema);
        await db.rows({ ask: "edits", name, table: { schema }, edits });
        if (!(await db.save(name, schema, true))) throw new Error(`${name} couldn't be written without what was erased from it`);
        await eraseInFolder(fs, dir, list);
        await db.ensure(name, schema);
      }
    }
  }

  return { bundleDir, inPlace, openZip, openIndexDatabase, removeFolder, removeAllFolders, forgetErased: forgetErasedCopies, letGo, rowWritesOf, packedAs, stillReading: (bundle) => [...waiting.keys()].some((key) => key.startsWith(`${bundle}/`)), holdsEdits: async (bundle) => (await indexedHere(bundle)).some((t) => t.edits), writeEditsLeft };
}
