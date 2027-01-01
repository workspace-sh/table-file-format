// table-app's library over node:fs: opening `.table` folders from disk and
// saving them back (the logic is `./library`'s, over any TableFs), plus
// two things only a Node app does. A subpath, `@workspace.sh/table-app/node`,
// as core keeps its node:fs adapter apart.

import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { appendFile, mkdir, open, readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { readTableRows } from "@workspace.sh/table-core/io";
import type { AppAction } from "./appState.ts";
import { eventsToWrite, goneSince, HISTORY_DIR, inTableTurn, historyFileFor, joinedLines, parseAddress, rowsFileOrder, savingToHistory, serializeEditEvents, type BundleMeta, type EditEvent, type ParsedTable } from "@workspace.sh/table-core";

import { bundleOf, tableNameOf } from "./bundles.ts";
import { firstTableOfFile } from "./tableFile.ts";
import { settled, turnsAt } from "./heldFiles.ts";
import { embedProblem, readEmbedWith, withOtherFiles, type EmbeddedTableFiles, type EmbedRead, type EmbedTarget } from "./embed.ts";
import type { PreviewStore } from "./embedPreview.ts";
import { readEmbedPreview, type EmbedPreviewed } from "./embedPreviewRead.ts";
import { INDEXED_FROM } from "./indexed.ts";
import { attachmentName, isGone, openLibrary, writeLibraryBundle, type BundleWrite, type Library } from "./library.ts";
import { largeTables, removeIndexBeside, tablesStamp, writeWhatIsLeft } from "./nodeIndex.ts";
import { copiesOf as copiesMade, editsIn, finishSave, forgetEditsIn, holdsUnsaved, keepEditsAsCopy, markEdits, moveEdits, saveLeft, savesLeft, settleWorkDir, singleFilePacker, takeFileAsItIs, unpackedFrom, unpackTableFile, workDirFor } from "./singleFile.ts";
import type { KeyValueStore } from "./savedTables.ts";
import { whyNot } from "./whyNot.ts";

export { bundleKey, type Library } from "./library.ts";
export type { EmbedTarget } from "./embed.ts";
export { buildTableIndex, countRows, firstRows, largeTables, mayHoldRows, openIndexHost, saveTableRows, tableContentKey, type IndexHost } from "./nodeIndex.ts";

/** The `.table` folders in `dir`, sorted by name. */
export function bundlesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.endsWith(".table"))
    .map((e) => join(dir, e.name))
    .sort();
}

/**
 * Read each `.table` folder in `paths` from disk (relative to the working
 * directory). `held`: see openLibrary. With `indexedFrom`, a table of that
 * many rows or more comes back without them (`ParsedTable.indexed`), for
 * the app to read through the bundle's index. With `rowsLater`, no table's
 * rows are read: each comes back `loading`, about how many it has, for
 * the app to draw at once and read them after (readRows); with
 * `indexedFrom` too, one judged to have that many or more is indexed.
 */
export async function loadLibrary(paths: string[], held: Iterable<string> = [], options: { indexedFrom?: number; rowsLater?: boolean } = {}): Promise<Library> {
  const resolved = paths.map((p) => resolve(p));
  if (!options.rowsLater) return openLibrary(nodeFs, resolved, held, options.indexedFrom === undefined ? {} : { rowsElsewhere: largeTables(options.indexedFrom) });
  const library = await openLibrary(nodeFs, resolved, held, { rows: "later" });
  if (options.indexedFrom !== undefined) {
    for (const [key, table] of Object.entries(library.tables)) {
      if (!table.loading || table.loading.estimate < options.indexedFrom) continue;
      const { loading: _, ...rest } = table;
      library.tables[key] = { ...rest, indexed: { count: 0, version: 0 } };
    }
  }
  return library;
}

/** A table opened without its rows (`loading`), read: the action that gives it them. */
export async function readRows(key: string, table: ParsedTable): Promise<Extract<AppAction, { type: "rowsRead" }>> {
  if (!table.path) throw new Error(`${key} has no folder to read its rows from`);
  const read = await readTableRows(nodeFs, table.path);
  return { type: "rowsRead", key, rows: read.rows, rowFiles: read.rowFiles, unread: read.unread, diagnostics: read.diagnostics };
}

// -- Single files ------------------------------------------------------------
//
// A single-file `.table` (SPEC section 13, D49) is edited as a working folder
// in this user's cache (singleFile.ts), and packed back into the file after
// each write to it: a bundle saved, a history appended, a large table's rows
// saved out of its index. Packs of one file run one after another, and those
// asked for while one runs are made once after it. An app that syncs a
// workspace edits its single files here too (syncedSingleFiles), in the same
// working folders and packed by the same packer, so a table on screen and the
// sync never write over each other.

// One table however it's reached: through a link, or by the folder it leads to.
turnsAt((path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
});

/**
 * The files of the `.table` at `path`, folder or single file, as they are
 * now: said by whoever tells of a change made elsewhere, as it's told, for a
 * large table's index (tablesStamp).
 */
export function stampNow(path: string): string | undefined {
  const file = resolve(path);
  return tablesStamp(statSync(file, { throwIfNoEntry: false })?.isFile() ? workDirFor(singleFilesHome(), file) : file);
}

/** Where single files are unpacked to be edited: the XDG cache, as Linux keeps rebuildable things. */
export function singleFilesHome(): string {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "workspace-table", "single-files");
}

/** Each single file open here, by its working folder. */
const singleFiles = new Map<string, { target: string }>();

/** A file's size and time, for knowing a working folder was made from it as it now is. */
const stampOf = (path: string) => {
  const s = statSync(path);
  return `${s.size}:${s.mtimeMs}`;
};

/**
 * Open the single-file `.table` at `path` to edit: unpacked to its working
 * folder (kept from before when the file hasn't changed since, its index
 * with it), and read from there as any folder. Writes to it are packed back
 * into the file.
 */
export function openSingleFile(path: string, held: Iterable<string> = [], options: { indexedFrom?: number; rowsLater?: boolean; home?: string } = {}): Promise<Library> {
  const file = resolve(path);
  const workDir = workDirFor(options.home ?? singleFilesHome(), file);
  return inTurn(file, async () => {
    try {
      await finishLastSave(file, workDir);
    } catch (error) {
      // It still can't be saved: shown with the edits, from the folder that has them, and what couldn't be done said.
      if (!(await unpackedFrom(nodeFs, workDir, stampOf(file)))) throw error;
      tellSaving(file, { error, kept: true });
    }
    await unpackTableFile(nodeFs, new Uint8Array(readFileSync(file)), workDir, stampOf(file));
    singleFiles.set(workDir, { target: file });
    const library = await loadLibrary([workDir], held, options);
    const key = Object.keys(library.bundles)[0];
    if (key !== undefined) library.singleFiles = { [key]: file };
    readAs.set(library, { file, n: readings.get(file) ?? 0 });
    // Its last save was cut short, and is ended in its folder: in the file too.
    if (library.finished) await pack(workDir, file);
    return library;
  });
}

const packer = singleFilePacker(nodeFs, stampOf);

const savedListeners = new Set<(path: string) => void>();

/**
 * Hear of each `.table` a view here has saved, by its path (a single file's
 * own, never its working folder's), once it's written: for an app that syncs
 * it, whose watch on the folder can take the write for one of its own.
 * Returns what stops it.
 */
export function onTableSaved(listener: (path: string) => void): () => void {
  savedListeners.add(listener);
  return () => void savedListeners.delete(listener);
}
/** A save that failed: why, and whether the edits are in the file's working folder still, to be saved from there. */
export interface NotSaved {
  error: unknown;
  kept: boolean;
}
type SavingListener = (path: string, failed: NotSaved | null, copy?: string) => void;
const savingListeners = new Set<SavingListener>();
/**
 * Hear each save of a table's file from a view come out: why it failed, or
 * null once its edits are in it (or were let go, or kept as a copy). For a
 * host to say a failed one once the view it was made in has gone. `copy`:
 * where edits an earlier run left unsaved were kept, the file having changed
 * or gone since, which nobody was asked. Returns what stops it.
 */
export function onTableSaving(listener: SavingListener): () => void {
  savingListeners.add(listener);
  return () => void savingListeners.delete(listener);
}
const notSaved = new Map<string, NotSaved>();
/** What the last save of the table's file at `path` from a view failed on, with nothing saved since: null when it's saved. */
export const notSavedOf = (path: string): NotSaved | null => notSaved.get(resolve(path)) ?? null;
const tellSaving = (path: string, failed: NotSaved | null, copy?: string): void => {
  if (failed === null) notSaved.delete(path);
  else notSaved.set(path, failed);
  for (const listener of [...savingListeners]) listener(path, failed, copy);
};

const tellSaved = (path: string): void => {
  for (const listener of [...savedListeners]) listener(path);
};

const arrivedListeners = new Set<(path: string) => void>();
/** Hear of each `.table` the sync has moved, by where it is now: for a view that looked there before it came. Returns what stops it. */
export function onTableArrived(listener: (path: string) => void): () => void {
  arrivedListeners.add(listener);
  return () => void arrivedListeners.delete(listener);
}

/** Pack `file` from its working folder, whose stamp then says when: what's written there later isn't in the file yet. */
async function pack(workDir: string, file: string): Promise<void> {
  const began = Date.now() + 1;
  try {
    await packer(workDir, file);
  } catch (error) {
    // Still to be packed: tried again when the file is next opened.
    finished.delete(workDir);
    throw error;
  }
  // Not packed, and its folder gone with it: erased whole meanwhile.
  if (existsSync(`${workDir}.stamp`)) utimesSync(`${workDir}.stamp`, began / 1000, began / 1000);
}

/** One thing at a time to a file's working folder: never unpacked, read or packed while it's being written. */
const turns = new Map<string, Promise<void>>();
function inTurn<T>(file: string, step: () => Promise<T>): Promise<T> {
  const done = (turns.get(file) ?? Promise.resolve()).then(step);
  const last = done.then(() => {}, () => {});
  turns.set(file, last);
  void last.then(() => {
    if (turns.get(file) === last) turns.delete(file);
  });
  return done;
}

/** Working folders whose last save is known to be in their file, since this app started or since a pack failed. */
const finished = new Set<string>();

/**
 * Finish a save this app was closed in the middle of: written in the working
 * folder, and not yet packed into the file. Packed now; or, where the file
 * has changed since, kept as a copy beside it, as someone choosing would
 * keep them. Without this, the file would go on without them, and the next
 * change to it would let them go.
 */
async function finishLastSave(file: string, workDir: string): Promise<string | null> {
  if (finished.has(workDir)) return null;
  let copy: string | null = null;
  const packedAt = statSync(`${workDir}.stamp`, { throwIfNoEntry: false })?.mtimeMs;
  if ((await saveLeft(nodeFs, workDir)) !== null || (packedAt !== undefined && writtenSince(workDir, packedAt))) {
    const there = async () => (statSync(file, { throwIfNoEntry: false })?.isFile() ? stampOf(file) : null);
    copy = await finishSave(nodeFs, workDir, file, { stamp: there, pack });
    tellSaving(file, null, copy ?? undefined);
  }
  finished.add(workDir);
  return copy;
}

/**
 * As an app starts: finish every save an earlier run was ended in the
 * middle of, said by `onTableSaving` as it comes out. No table is read to
 * find them, and one that can't be finished stays to be.
 */
export async function finishLastSaves(): Promise<void> {
  for (const { workDir, target } of await savesLeft(nodeFs, singleFilesHome())) {
    await inTurn(target, () => finishLastSave(target, workDir)).catch((error: unknown) => tellSaving(target, { error, kept: true }));
  }
}

/** What is at `path`, a file or a folder, was put in the Trash by the person here, and what wasn't saved in it with it: nothing is made of that later. */
export const editsWentWith = (path: string): Promise<void> => forgetEditsIn(nodeFs, singleFilesHome(), resolve(path));

/** Whether anything of the document's in `dir` was written after `time`. Its index is written as it's read. */
function writtenSince(dir: string, time: number): boolean {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return writtenSince(path, time);
    return !/^index\.sqlite|\.tmp$|^\.gitignore$/.test(entry.name) && statSync(path).mtimeMs > time;
  });
}

/**
 * Which reading of its file each library is. Once the edits to a file are
 * let go or kept as a copy, or its working folder is made afresh with no view
 * of it open, a library read before writes nothing more.
 */
const readings = new Map<string, number>();
const readAs = new WeakMap<Library, { file: string; n: number }>();
const isLetGo = (library: Library): boolean => {
  const read = readAs.get(library);
  return read !== undefined && read.n !== (readings.get(read.file) ?? 0);
};

/** The single files on screen, by how many views show each. */
const onScreen = new Map<string, number>();

/** A view is showing the single file at `path`, until the returned function is called: the sync never makes its working folder afresh under it. */
export function showsSingleFile(path: string): () => void {
  const file = resolve(path);
  onScreen.set(file, (onScreen.get(file) ?? 0) + 1);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const left = (onScreen.get(file) ?? 1) - 1;
    if (left > 0) {
      onScreen.set(file, left);
      return;
    }
    onScreen.delete(file);
    // What the sync left alone while it was open (changed elsewhere, and nothing chosen) is its to settle now.
    tellSaved(file);
  };
}

/**
 * The single files a workspace holds, for the app's sync of it, in the
 * working folders they're edited in here. `open` gives a file's folder, made
 * from the file as it is now, and what tells that file from a later one:
 * null only where there's no such file, as a table that's gone is deleted
 * for everyone; one that can't be read just now throws. `edit` writes in the
 * folder, then packs it back.
 */
export const syncedSingleFiles = {
  open(path: string): Promise<{ dir: string; stamp: string } | null> {
    const file = resolve(path);
    return inTurn(file, async () => {
      if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return null;
      const dir = workDirFor(singleFilesHome(), file);
      // Made afresh under a view, what it saves next would undo what changed the file: once it's closed. Nor are the
      // edits it couldn't save kept as a copy before then: whoever made them is asked.
      if (onScreen.has(file) && !(await unpackedFrom(nodeFs, dir, stampOf(file)))) throw new Error(`${basename(file)} was changed outside the app while it is open here`);
      await finishLastSave(file, dir);
      const stamp = stampOf(file);
      if (await unpackedFrom(nodeFs, dir, stamp)) return { dir, stamp };
      await unpackTableFile(nodeFs, new Uint8Array(readFileSync(file)), dir, stamp);
      // A view that has just closed holds the file as it was: nothing more of it is written.
      readings.set(file, (readings.get(file) ?? 0) + 1);
      return { dir, stamp };
    });
  },
  edit(path: string, write: (dir: string) => Promise<void>): Promise<void> {
    const file = resolve(path);
    return inTurn(file, async () => {
      const dir = workDirFor(singleFilesHome(), file);
      await write(dir);
      await pack(dir, file);
    });
  },
  /**
   * The workspace the `.table` at `path` is in has left this device. What's kept here of it goes, its index and a
   * file's working folder, and never an edit: one the index holds is written to the files first, and one a file hasn't
   * got is saved into it, or kept as a copy beside it, whose path is given. Throws, with everything as it was, where
   * that can't be done.
   */
  async leave(path: string): Promise<string | null> {
    const file = resolve(path);
    const isFile = statSync(file, { throwIfNoEntry: false })?.isFile() === true;
    const dir = isFile ? workDirFor(singleFilesHome(), file) : file;
    if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return null;
    return inTurn(file, async () => {
      await writeWhatIsLeft(dir);
      const copy = isFile ? await settleWorkDir(nodeFs, dir, file, () => stampOf(file), pack) : null;
      // In the file, or in the copy: nothing of it is left to be saved.
      if (isFile) tellSaving(file, null);
      if (onScreen.has(file)) {
        // Those edits are in the copy now. A view goes on from what the file holds, which it's told (the app's sync says so).
        if (copy !== null && (!statSync(dir, { throwIfNoEntry: false }) || (await removeIndexBeside(dir)))) {
          await inTableTurn(dir, async () => {
            await takeFileAsItIs(nodeFs, dir);
            await unpackTableFile(nodeFs, new Uint8Array(readFileSync(file)), dir, stampOf(file));
          });
        }
        return copy;
      }
      if (statSync(dir, { throwIfNoEntry: false }) && !(await removeIndexBeside(dir))) throw new Error(`${basename(file)}’s index is open`);
      if (isFile) await inTableTurn(dir, () => takeFileAsItIs(nodeFs, dir));
      finished.delete(dir);
      return copy;
    });
  },
  /** Write in a file's working folder and leave it there, for the save that is still to be made of it. Nothing when there's none. */
  inFolder(path: string, write: (dir: string) => Promise<void>): Promise<void> {
    const file = resolve(path);
    return inTurn(file, async () => {
      const dir = workDirFor(singleFilesHome(), file);
      if (statSync(dir, { throwIfNoEntry: false })?.isDirectory()) await write(dir);
    });
  },
  /** The copies made of edits the file at `path` couldn't be given. */
  async copies(path: string): Promise<{ path: string; at: number }[]> {
    const file = resolve(path);
    return copiesMade(nodeFs, workDirFor(singleFilesHome(), file), file);
  },
  /**
   * Remove a file's working folder, the file being gone: something in it was erased. Edits in it that were never saved
   * are kept in a copy where `erase` takes out of them what that was; without it, all of it was.
   */
  forget(path: string, erase?: (dir: string) => Promise<void>): Promise<void> {
    const file = resolve(path);
    return inTurn(file, async () => {
      // A view of one erased whole writes nothing more, so it needn't be waited for.
      const dir = workDirFor(singleFilesHome(), file);
      if (erase && (await holdsUnsaved(nodeFs, dir))) {
        await erase(dir);
        const copy = await finishSave(nodeFs, dir, file, { stamp: async () => null, pack });
        return tellSaving(file, null, copy ?? undefined);
      }
      if (!onScreen.has(file) || goneSince(0, file)) await inTableTurn(dir, () => nodeFs.remove(dir));
    });
  },
  /** Whether the file at `path` hasn't got edits made to it here. */
  async unsaved(path: string): Promise<boolean> {
    return (await editsIn(nodeFs, singleFilesHome(), resolve(path))).length > 0;
  },
  /**
   * Move the table at `from` to `to` with `rename`, once what's being saved into it has been: a save that ended after
   * would put it back where it was. Edits it hasn't got go with it (`moved`).
   */
  async move(from: string, to: string, rename: () => Promise<void>): Promise<void> {
    await inTurn(resolve(from), async () => {
      await rename();
      await carryEdits(from, to, resolve(from));
    });
    for (const listener of [...arrivedListeners]) listener(resolve(to));
  },
  /** The file at `from` is at `to` now, by whoever moved it: edits it hasn't got go with it, and are saved there, or are still to be. */
  moved: (from: string, to: string): Promise<void> => carryEdits(from, to),
};

/**
 * Remove the indexes of the `.table` at `path`, folder or single file: something was erased from it. Throws while one of
 * them is open: it forgets when its table is next made ready, or this is asked again.
 */
export async function removeIndexesOf(path: string): Promise<void> {
  const file = resolve(path);
  for (const dir of [file, workDirFor(singleFilesHome(), file)]) {
    if (statSync(dir, { throwIfNoEntry: false })?.isDirectory() && !(await removeIndexBeside(dir))) throw new Error(`${basename(file)}’s index is open`);
  }
}

/** `syncedSingleFiles.moved`. `inTurnOf`: the file whose turn this already is. */
async function carryEdits(from: string, to: string, inTurnOf?: string): Promise<void> {
  for (const { workDir, target } of await editsIn(nodeFs, singleFilesHome(), resolve(from))) {
    const file = resolve(to) + target.slice(resolve(from).length);
    const dir = workDirFor(singleFilesHome(), file);
    const carry = async () => {
      if (!(await moveEdits(nodeFs, workDir, dir, file))) return;
      // A view of it where it was writes nothing more.
      letGo(target);
      tellSaving(target, null);
      await pack(dir, file).then(
        () => tellSaving(file, null),
        (error: unknown) => tellSaving(file, { error, kept: true }),
      );
    };
    await inTurn(file, () => (target === inTurnOf ? carry() : inTurn(target, carry)));
  }
}

/** The working folder of a single file `path` is in (a table's folder, say), if it's one. */
function workDirOf(path: string): string | undefined {
  for (const dir of singleFiles.keys()) if (path === dir || path.startsWith(`${dir}/`)) return dir;
  return undefined;
}

/**
 * Pack the single file whose working folder `path` is in back into it, once
 * what's being written has been: after a write to it. Nothing for a folder.
 */
export function packSingleFile(path: string): Promise<void> {
  const dir = workDirOf(path);
  const held = dir === undefined ? undefined : singleFiles.get(dir);
  if (!held || dir === undefined) return Promise.resolve();
  return inTurn(held.target, () => pack(dir, held.target)).then(
    () => {
      tellSaving(held.target, null);
      tellSaved(held.target);
    },
    (error: unknown) => {
      tellSaving(held.target, { error, kept: true });
      throw error;
    },
  );
}

/** Write in `path`, and where it's in a single file's working folder, in that file's turn and packed back into it. */
async function writeAt(path: string, write: () => Promise<void>): Promise<void> {
  const dir = workDirOf(path);
  const held = dir === undefined ? undefined : singleFiles.get(dir);
  if (!held || dir === undefined) return write();
  return inTurn(held.target, async () => {
    await markEdits(nodeFs, dir, held.target);
    await write();
    await pack(dir, held.target);
  });
}

/** The working folder held for the single file `file`, let go of here. */
function letGo(file: string): string | undefined {
  const target = resolve(file);
  const dir = [...singleFiles].find(([, held]) => held.target === target)?.[0];
  if (dir !== undefined) singleFiles.delete(dir);
  readings.set(target, (readings.get(target) ?? 0) + 1);
  return dir;
}

/**
 * After a save found the single file `file` changed elsewhere
 * (ChangedElsewhere): its edits packed into a new file beside it, whose
 * path is returned, and its working folder let go, so opening `file`
 * again shows it as it now is.
 */
export async function keepSingleFileEdits(file: string): Promise<string> {
  const dir = letGo(file);
  if (dir === undefined) throw new Error(`${file} isn't open here`);
  const copy = await inTurn(resolve(file), () => keepEditsAsCopy(nodeFs, dir, resolve(file)));
  tellSaving(resolve(file), null);
  return copy;
}

/** After ChangedElsewhere: the edits to `file` let go, so opening it again shows it as it now is. */
export async function discardSingleFileEdits(file: string): Promise<void> {
  const dir = letGo(file);
  if (dir !== undefined) await inTurn(resolve(file), () => takeFileAsItIs(nodeFs, dir));
  tellSaving(resolve(file), null);
}

/**
 * Write one bundle of an app's tables back to where it was read from, by
 * core's writer (atomic per file, SPEC section 1). An app calls it after
 * edits; which bundles changed, and when to write, are the app's to say.
 */
export async function saveBundle(asked: BundleWrite): Promise<void> {
  const { library, bundle: key } = asked;
  if (isLetGo(library) || isGone(library, key)) return;
  const write = () => writeLibraryBundle(nodeFs, asked);
  const path = library.paths[key];
  if (path === undefined) return write();
  const file = library.singleFiles?.[key] ?? path;
  let written = false;
  try {
    await writeAt(path, async () => {
      await write();
      written = true;
    });
  } catch (error) {
    tellSaving(file, { error, kept: written });
    throw error;
  }
  tellSaving(file, null);
  tellSaved(file);
}

/**
 * Append events to a table's edit history, the last file of `history/` in
 * its folder (`tableDir`; SPEC section 14), or a new one once that has
 * passed about 25 MB. What is there is left as it is, and given a line end
 * first when it has none. An event for something erased isn't added.
 */
export async function appendHistory(tableDir: string, events: readonly EditEvent[]): Promise<void> {
  if (events.length === 0) return;
  await writeAt(tableDir, () => savingToHistory(nodeFs, tableDir, events, () => appendEvents(tableDir, events)));
}

/** A table's history as its folder (`tableDir`) has it, its files one after another; undefined when it has none. */
export function historyTextIn(tableDir: string): string | undefined {
  const dir = join(tableDir, HISTORY_DIR);
  const names = existsSync(dir) ? rowsFileOrder(readdirSync(dir)) : [];
  return names.length > 0 ? joinedLines(names.map((name) => readFileSync(join(dir, name), "utf8"))) : undefined;
}

async function appendEvents(tableDir: string, given: readonly EditEvent[]): Promise<void> {
  const events = await eventsToWrite(nodeFs, tableDir, given, () => historyTextIn(tableDir) ?? null);
  if (events.length === 0) return;
  const dir = join(tableDir, HISTORY_DIR);
  await mkdir(dir, { recursive: true });
  const names = rowsFileOrder(readdirSync(dir));
  const path = join(dir, historyFileFor(names, names.length > 0 ? statSync(join(dir, names.at(-1)!)).size : 0));
  let unended = false;
  try {
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      if (size > 0) {
        const last = Buffer.alloc(1);
        await file.read(last, 0, 1, size - 1);
        unended = last[0] !== 0x0a;
      }
    } finally {
      await file.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await appendFile(path, (unended ? "\n" : "") + serializeEditEvents(events), "utf8");
}

/**
 * Copies of the `.table` folders in `from`, in `to`, made once: a copy
 * already there is left as it is, edits and all. For demos, which edit
 * examples without touching the originals. `except` names the ones not to
 * copy (by their name without `.table`): examples the viewer closed, which
 * stay closed.
 */
export function copiesOf(from: string, to: string, except: Iterable<string> = []): string[] {
  const left = new Set(except);
  return bundlesIn(from)
    .filter((source) => !left.has(basename(source).replace(/\.table$/, "")))
    .map((source) => {
      const copy = join(to, basename(source));
      if (!existsSync(copy)) cpSync(source, copy, { recursive: true });
      return copy;
    });
}

/**
 * A KeyValueStore kept in one JSON file (the web keeps its in the
 * browser): for a desktop app's personal settings, such as display
 * choices. Read once, written on every change; a missing or unreadable
 * file is an empty store, and a failed write only loses the setting.
 */
export function jsonFileStore(path: string): KeyValueStore {
  let data: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (parsed && typeof parsed === "object") data = parsed as Record<string, string>;
  } catch {
    // Nothing kept yet.
  }
  const write = () => {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
    } catch {
      // Not kept past this run; still applied now.
    }
  };
  return {
    getItem: (key) => (typeof data[key] === "string" ? data[key] : null),
    setItem: (key, value) => {
      data = { ...data, [key]: value };
      write();
    },
    removeItem: (key) => {
      const { [key]: _gone, ...rest } = data;
      data = rest;
      write();
    },
  };
}

/**
 * Copy `source` into the table folder `tableDir`'s attachments/, under a
 * name no other attachment there has (attachmentName), and return that
 * name, for the cell to store (SPEC section 6).
 */
export function attachFile(tableDir: string, source: string): string {
  const folder = join(tableDir, "attachments");
  mkdirSync(folder, { recursive: true });
  const name = attachmentName(basename(source), readdirSync(folder));
  copyFileSync(source, join(folder, name));
  return name;
}

/** The files in a table folder's attachments/, sorted; none when it has no such folder. */
export function attachmentsIn(tableDir: string): string[] {
  try {
    return readdirSync(join(tableDir, "attachments"), { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Where a path really is, its symbolic links followed. A path that isn't
 * there yet is where its nearest folder that is really is, with the rest
 * after: so a missing file in a folder reached through a link is still
 * inside that folder, and is reported as missing rather than outside it.
 */
export function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(realPath(parent), basename(path));
  }
}

/** A single file, edited as its working folder and packed back into it after each write (embedFiles). */
const openTheFile = (path: string): Promise<Library> => openSingleFile(path, [], { indexedFrom: INDEXED_FROM });

/** What an embed is drawn from before its table is read, from disk (embedPreviewRead.ts); null when it's read. `fills`: how tall the embed is, for a link that doesn't say how many rows. */
export function readPreview({ address, baseDir, within }: EmbedTarget, store: PreviewStore, fills?: number): Promise<EmbedPreviewed | null> {
  return readEmbedPreview(nodeFs, { address, baseDir: resolve(baseDir), ...(within === undefined ? {} : { within: resolve(within) }) }, { real: realPath, openFile: openTheFile }, store, fills);
}

/**
 * What a document's link to a `.table` names, read from disk for drawing
 * in place (embed.ts's readEmbedWith, over the disk as Node sees it, with
 * its large tables' rows left to the index and the folder check made of
 * where links really lead).
 */
export async function readEmbed({ address, baseDir, within }: EmbedTarget): Promise<EmbedRead> {
  return readEmbedWith(nodeFs, { address, baseDir: resolve(baseDir), ...(within === undefined ? {} : { within: resolve(within) }) }, {
    rowsElsewhere: largeTables(INDEXED_FROM),
    // GTK's drop-in reads a large table through its index.
    readsIndex: true,
    // A single file: edited as its working folder, and packed back into it after each write (embedFiles).
    openFile: openTheFile,
    real: realPath,
  });
}

/** An embedded table's files on disk, for `./react`'s useEmbeddedTable: edits written where the file was read from, and each to its table's history. */
export const embedFiles: EmbeddedTableFiles = {
  write: saveBundle,
  appendHistory: async (library, key, events) => isLetGo(library) || isGone(library, bundleOf(key)) ? undefined : appendHistory(join(library.paths[bundleOf(key)]!, "tables", tableNameOf(key)), events),
};

/**
 * A `.table` opened as a document of its own (a folder, or a single file):
 * the file as an app holds it, on its first table in its first view. A
 * folder is written back where it is; a single file is edited as its working
 * folder and packed back into it (`openSingleFile`). A large table comes
 * back without its rows, as an embed's does.
 */
export async function readTableFile(path: string): Promise<EmbedRead> {
  const file = basename(path);
  let isFolder: boolean;
  try {
    isFolder = statSync(path).isDirectory();
  } catch {
    return embedProblem(`“${file}” isn’t there any more.`);
  }
  let library: Library;
  if (isFolder) {
    // After any write of it another view has under way.
    await settled(path);
    // With the .table files its relations name beside it (SPEC section 2).
    library = await withOtherFiles(nodeFs, await loadLibrary([path], [], { indexedFrom: INDEXED_FROM }), { rowsElsewhere: largeTables(INDEXED_FROM) });
  } else {
    try {
      // A single file: edited as its working folder, and packed back into it after each write.
      library = await openSingleFile(path, [], { indexedFrom: INDEXED_FROM });
    } catch (error) {
      return embedProblem(`“${file}” couldn’t be read: ${whyNot(error, "open")}`);
    }
  }
  // The file's first table, in the order its manifest gives.
  const key = firstTableOfFile(library);
  if (key === undefined) {
    const why = Object.values(library.problems).flat()[0];
    return embedProblem(why ? `“${file}” couldn’t be read: ${why}` : `“${file}” isn’t a .table, or it holds no tables.`);
  }
  return { kind: "shown", library, key, viewId: library.tables[key]!.views[0]?.id ?? "", size: {} };
}
