// Editing a single-file `.table` (SPEC section 13, D49, D50) the way
// Numbers edits its single-file documents: unpacked into a working folder
// in the app's own storage, edited there as any `.table` folder (its index,
// its history and its attachments all as a folder has them, the index
// outside the document as section 13 asks), and packed back into the file
// after each write. Over any platform's files (a TableFs with readBytes and
// writeBytes); the platform gives the folder its storage, and the file's
// own access. Neither way parses the document: unpacking inflates each
// file to its own, and packing copies the files that didn't change as they
// are, so a table of a million rows opens and saves for what its bytes cost.

import { tellCopied } from "./heldFiles.ts";
import { eraseInFolder, goneSince, inTableTurn, isAttachmentFile, openedNow, packTableFileFrom, takeFromTableFile, unpackTableFileTo, readErased } from "@workspace.sh/table-core";
import { joinPath, replaceWhole, type TableFs } from "@workspace.sh/table-core/io";
import type { Confirm } from "./confirm.ts";

/** A short, stable name for a path, for its working folder: FNV-1a, 32 bits, as hex. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * The working folder of the single-file `.table` at `path`, in the app's
 * own storage `home`: `<home>/<hash of path>/<name>.table`, so files of one
 * name in different places don't share one, and the folder keeps the
 * document's name.
 */
export function workDirFor(home: string, path: string): string {
  return joinPath(home, hashOf(path), path.slice(path.lastIndexOf("/") + 1));
}

const stampOf = (workDir: string) => `${workDir}.stamp`;

/** When each working folder was last known to be made from its file, by the tables erased since (table-core's goneTables): one from before its file was is never packed. */
const madeAt = new Map<string, number>();
const isFrom = (workDir: string) => void madeAt.set(workDir, openedNow());

/**
 * The working folder for a single file's `bytes`, made fresh from them
 * unless it was made from the same file before (`stamp`, which the platform
 * gives: its size and time, or a hash), in which case it's kept as it is,
 * its index with it.
 */
export async function unpackTableFile(
  fs: TableFs,
  bytes: Uint8Array,
  workDir: string,
  stamp: string,
  /** Leave attachments in the file, for an app that takes each out as it's drawn (takeAttachment). */
  opts: { attachmentsLater?: boolean } = {},
): Promise<void> {
  if (await unpackedFrom(fs, workDir, stamp)) return;
  // Never over edits the file doesn't have: what becomes of those is settled first (finishLastSave).
  if ((await fs.readText(marksOf(workDir))) !== null) throw new Error("Edits to it that were never saved are still here.");
  isFrom(workDir);
  await fs.remove(workDir);
  await fs.remove(leftOf(workDir));
  // A table's attachments stay in the file until they're drawn (takeAttachment): a zip's entries are
  // each compressed on their own, so opening a table of pictures inflates its rows, not its pictures.
  const left = await unpackTableFileTo(fs, bytes, workDir, opts.attachmentsLater ? isAttachmentFile : undefined);
  if (left.length > 0) await fs.writeText(leftOf(workDir), JSON.stringify(left));
  await fs.writeText(stampOf(workDir), stamp);
}

/** Beside a working folder: that it holds edits its file doesn't, and which file that is. */
const marksOf = (workDir: string) => `${workDir}.unsaved`;

/** Each working folder marked since this app started, and how many times: a pack takes the mark away only if there have been none since it began. */
const marks = new Map<string, number>();
const marksNow = (workDir: string): number | null => marks.get(workDir) ?? null;

async function unmark(fs: TableFs, workDir: string): Promise<void> {
  marks.delete(workDir);
  await fs.remove(marksOf(workDir));
}

/** The person has let go of what is at `path`, a file or a folder of them, and of any edits it hadn't got: nothing is made of those when the app next starts. `target`: a marked file as `path` would say it. */
export async function forgetEditsIn(fs: TableFs, home: string, path: string, asPath: (target: string) => string = (target) => target): Promise<void> {
  for (const { workDir } of await editsIn(fs, home, path, asPath)) await unmark(fs, workDir);
}

/**
 * Edits are about to be written in the working folder of the single file
 * `target`: said beside it first, so that an app ended before they're packed
 * into the file knows of them when it next starts (`savesLeft`). Taken away
 * by the pack that has them all (`singleFilePacker`). `target`: as it will be
 * found again then.
 */
export async function markEdits(fs: TableFs, workDir: string, target: string): Promise<void> {
  const before = marks.get(workDir);
  marks.set(workDir, (before ?? 0) + 1);
  if (before !== undefined) return;
  try {
    await fs.mkdir(workDir.slice(0, workDir.lastIndexOf("/")));
    await fs.writeText(marksOf(workDir), JSON.stringify({ target }));
  } catch (error) {
    marks.delete(workDir);
    throw error;
  }
}

/** The file whose edits an earlier run of the app left in this working folder; null for none. One small read, or none. */
export async function saveLeft(fs: TableFs, workDir: string): Promise<string | null> {
  return marks.has(workDir) ? null : markedFor(fs, workDir);
}

async function markedFor(fs: TableFs, workDir: string): Promise<string | null> {
  try {
    const { target } = JSON.parse((await fs.readText(marksOf(workDir))) ?? "{}") as { target?: unknown };
    return typeof target === "string" ? target : null;
  } catch {
    return null;
  }
}

/** The working folders in `home` with edits not in their files yet, this run's or an earlier one's, of what is at `path`: a file, or a folder of them. `asPath`: a marked file as `path` would say it. */
export async function editsIn(fs: TableFs, home: string, path: string, asPath: (target: string) => string = (target) => target): Promise<{ workDir: string; target: string }[]> {
  const inside = `${path.replace(/\/+$/, "")}/`;
  return (await marked(fs, home)).filter(({ target }) => `${asPath(target)}/` === inside || asPath(target).startsWith(inside));
}

/**
 * A file with edits it hasn't got yet was renamed or moved: its working folder goes with it to `toDir`, still to be
 * saved, in `target` now. False, with all as it was, where that has edits of another's.
 */
export async function moveEdits(fs: TableFs, workDir: string, toDir: string, target: string): Promise<boolean> {
  const mark = JSON.stringify({ target });
  if (toDir === workDir) {
    await fs.writeText(marksOf(workDir), mark);
    return true;
  }
  if ((await markedFor(fs, toDir)) !== null) return false;
  await takeFileAsItIs(fs, toDir);
  await fs.mkdir(toDir.slice(0, toDir.lastIndexOf("/")));
  // Marked there first, and here until the last: ended anywhere between, one of the two still has them.
  await fs.writeText(marksOf(toDir), mark);
  await fs.rename(workDir, toDir);
  for (const beside of [stampOf, leftOf]) {
    const text = await fs.readText(beside(workDir));
    if (text !== null) await fs.writeText(beside(toDir), text);
  }
  if (marks.has(workDir)) marks.set(toDir, marks.get(workDir)!);
  await takeFileAsItIs(fs, workDir);
  return true;
}

/** Every working folder in `home` with edits an earlier run of the app left unsaved, and the file each is of. No table is read. */
export async function savesLeft(fs: TableFs, home: string): Promise<{ workDir: string; target: string }[]> {
  return (await marked(fs, home)).filter(({ workDir }) => !marks.has(workDir));
}

async function marked(fs: TableFs, home: string): Promise<{ workDir: string; target: string }[]> {
  const out: { workDir: string; target: string }[] = [];
  const look = async (dir: string, deeper: boolean): Promise<void> => {
    for (const { name, directory } of (await fs.list(dir)) ?? []) {
      const at = joinPath(dir, name);
      if (directory && deeper && !name.endsWith(".table")) await look(at, false);
      if (directory || !name.endsWith(".unsaved")) continue;
      const workDir = at.slice(0, -".unsaved".length);
      const target = await markedFor(fs, workDir);
      if (target !== null) out.push({ workDir, target });
    }
  };
  await look(home, true);
  return out;
}

/** Beside a working folder: the files its single file still holds and it doesn't, by their places in it. */
const leftOf = (workDir: string) => `${workDir}.left`;

/** The files a working folder was unpacked without, still in its single file: none for a folder unpacked whole. */
export async function leftInFile(fs: TableFs, workDir: string): Promise<Set<string>> {
  try {
    const text = await fs.readText(leftOf(workDir));
    return new Set(text ? (JSON.parse(text) as string[]) : []);
  } catch {
    return new Set();
  }
}

/**
 * Of those, the ones still to be taken out: `leftInFile` goes on naming a
 * file once it's in the folder (packing takes the folder's own first), so an
 * opening that took all it names would inflate every picture again.
 */
export async function stillInFile(fs: TableFs, workDir: string): Promise<Set<string>> {
  const left = await leftInFile(fs, workDir);
  // Taken out, each is written beside its place and renamed into it: there at all, it's there whole.
  for (const dir of new Set([...left].map((place) => place.slice(0, place.lastIndexOf("/"))))) {
    for (const entry of (await fs.list(joinPath(workDir, dir))) ?? []) left.delete(`${dir}/${entry.name}`);
  }
  return left;
}

/** An attachment's place in a `.table` folder: `tables/<table>/attachments/<file>`. */
export const attachmentPlace = (table: string, fileName: string): string => `tables/${table}/attachments/${fileName}`;

/**
 * Take one attachment the working folder was unpacked without out of its
 * single file (`bytes`, the file as the folder was made from it): only that
 * entry is inflated. Then it's drawn from the folder as any.
 */
export async function takeAttachment(fs: TableFs, bytes: Uint8Array, workDir: string, place: string): Promise<void> {
  await takeFromTableFile(fs, bytes, workDir, [place]);
}

/** Files removed from a working folder that its single file still holds: they're not carried into it again. */
export async function dropLeft(fs: TableFs, workDir: string, places: Iterable<string>): Promise<void> {
  const left = await leftInFile(fs, workDir);
  if (left.size === 0) return;
  for (const place of places) left.delete(place);
  if (left.size === 0) await fs.remove(leftOf(workDir));
  else await fs.writeText(leftOf(workDir), JSON.stringify([...left]));
}

/**
 * Whether the working folder was made from the file as it is now (`stamp`):
 * then it's read as it is, and the file itself needn't be read at all.
 */
export async function unpackedFrom(fs: TableFs, workDir: string, stamp: string): Promise<boolean> {
  const since = openedNow();
  const is = (await fs.readText(stampOf(workDir))) === stamp && (await fs.list(workDir)) !== null;
  if (is) madeAt.set(workDir, since);
  return is;
}

/**
 * The file changed since its working folder was made from it (or last
 * packed into it): another app, another copy of this one, a sync. Packing
 * would write over that, so it isn't packed; the edits stay in the working
 * folder.
 */
export class ChangedElsewhere extends Error {
  constructor(readonly target: string) {
    super(`${target.slice(target.lastIndexOf("/") + 1)} was changed somewhere else since it was opened here, so it wasn't saved over. Open it again to see it as it is now.`);
    this.name = "ChangedElsewhere";
  }
}

/**
 * Pack a working folder back into the single file at `target`: every file
 * of the document's (its tables, histories, attachments and files no reader
 * knows, never the index), those unchanged since the file was written
 * copied from it as they are; written beside the file and renamed over it.
 * `now` is the file's stamp as it is now: when it isn't the one the working
 * folder was made from, the file changed elsewhere, and it's left as it is
 * (ChangedElsewhere).
 */
export async function packTableFile(fs: TableFs, workDir: string, target: string, now?: string): Promise<void> {
  if (now !== undefined) {
    const made = await fs.readText(stampOf(workDir));
    if (made !== null && made !== now) throw new ChangedElsewhere(target);
  }
  await packTableFileFrom(fs, workDir, target, await leftInFile(fs, workDir));
}

/** The stamp of the file as it now is, after a pack or an unpacking of the app's own: so the next open keeps the working folder. */
export async function restampTableFile(fs: TableFs, workDir: string, stamp: string): Promise<void> {
  isFrom(workDir);
  await fs.writeText(stampOf(workDir), stamp);
}

/**
 * Packs single files back from their working folders, one pack of a file
 * at a time: asked again while one runs, it runs once more after it, and
 * everyone asking meanwhile waits for that last one. Each app saving single
 * files packs through one of these (the phones', the Macs', Linux's).
 * `stamp` says what a file is now (its size and time), `fsFor` the TableFs
 * a pack of it is written through (`replacingFs`, for a file the system gave
 * the app). A file erased whole since its folder was made from it is not
 * packed: that would bring it back.
 */
export function singleFilePacker(
  fs: TableFs,
  stamp: (file: string) => string | Promise<string>,
  fsFor: (file: string) => TableFs = () => fs,
  /** Whether a working folder has edits its files don't yet (a large table's, in its index). */
  holdsMore: (workDir: string) => Promise<boolean> = async () => false,
): (workDir: string, file: string) => Promise<void> {
  const running = new Map<string, { done: Promise<void>; again: boolean }>();
  return (workDir, file) => {
    const already = running.get(file);
    if (already) {
      already.again = true;
      return already.done;
    }
    const entry = { done: Promise.resolve(), again: false };
    entry.done = (async () => {
      do {
        entry.again = false;
        const upTo = marksNow(workDir);
        await inTableTurn(file, async () => {
          if (goneSince(madeAt.get(workDir) ?? 0, file)) return;
          await packTableFile(fsFor(file), workDir, file, await stamp(file));
          await restampTableFile(fs, workDir, await stamp(file));
        });
        // All of them are in it, unless there have been more since.
        if (upTo !== null && marksNow(workDir) === upTo && !(await holdsMore(workDir))) await unmark(fs, workDir);
      } while (entry.again);
    })().finally(() => {
      running.delete(file);
    });
    running.set(file, entry);
    return entry.done;
  };
}

/**
 * `fs`, telling `seen` the bytes a pack of `target` writes: the packed
 * file's, for its `archiveStamp` (IndexHost.packedAs), without reading the file back.
 */
export function watchingPackFs(fs: TableFs, target: string, seen: (bytes: Uint8Array) => void): TableFs {
  return {
    ...fs,
    async replace(path, bytes) {
      if (path === target) seen(bytes);
      await replaceWhole(fs, path, bytes);
    },
  };
}

/**
 * `fs`, except that a pack writes `target` with one `replace` of it: a file the system gave the app (iOS's document picker) is the
 * app's to replace, the folder it's in isn't.
 */
export function replacingFs(fs: TableFs, target: string, replace: (bytes: Uint8Array) => Promise<void>): TableFs {
  return { ...fs, replace: (path, bytes) => (path === target ? replace(bytes) : replaceWhole(fs, path, bytes)) };
}

/**
 * Where the edits of a file that changed elsewhere are kept: beside it, as
 * `<name> (edited here).table`, numbered when that's taken.
 */
export async function copyPathFor(fs: TableFs, target: string): Promise<string> {
  const base = target.replace(/\.table$/, "");
  for (let n = 1; ; n++) {
    const path = `${base} (edited here${n === 1 ? "" : ` ${n}`}).table`;
    if ((await fs.readBytes!(path)) === null && (await fs.list(path)) === null) return path;
  }
}

/**
 * After ChangedElsewhere, keep the edits: the working folder packed into a
 * new single file beside the file (copyPathFor), which is returned, and the
 * file itself left as it now is. The working folder is let go, so opening
 * the file again shows it as it is.
 */
export async function keepEditsAsCopy(
  fs: TableFs,
  workDir: string,
  target: string,
  /** `beside`: where, the file and its folder having gone; `noted`: the file's own working folder, where that isn't this one. */
  { beside = target, noted = workDir }: { beside?: string; noted?: string } = {},
): Promise<string> {
  await withoutErased(fs, workDir, target);
  const copy = await copyPathFor(fs, beside);
  // Before there is one: it holds what the table did, so whatever is erased from that is looked for in it.
  await noteCopy(fs, noted, target, copy);
  // Attachments never taken out are carried from the file as it now is: the one they came from has been written over.
  await packTableFileFrom(fs, workDir, copy, await leftInFile(fs, workDir), target);
  await takeFileAsItIs(fs, workDir);
  tellCopied(workDir);
  return copy;
}

/** What the file at `target` says was erased from it, taken out of the working folder too, and said there: a copy made of that isn't a way back for it. */
async function withoutErased(fs: TableFs, workDir: string, target: string): Promise<void> {
  const bytes = await fs.readBytes!(target);
  if (bytes === null) return;
  const said = `${workDir}.erased`;
  await fs.remove(said);
  try {
    await unpackTableFileTo(fs, bytes, said, (inside) => !inside.endsWith("/erased.ndjson"));
    for (const { name, directory } of (await fs.list(joinPath(said, "tables"))) ?? []) {
      if (!directory || (await fs.readText(joinPath(workDir, "tables", name, "schema.json"))) === null) continue;
      const { erased } = await readErased(fs, joinPath(said, "tables", name));
      if (!erased?.length) continue;
      const attached = `tables/${name}/attachments/`;
      const left = [...(await leftInFile(fs, workDir))].flatMap((inside) => (inside.startsWith(attached) ? [inside.slice(attached.length)] : []));
      const stays = new Set((await eraseInFolder(fs, joinPath(workDir, "tables", name), erased, { left })).left);
      await dropLeft(fs, workDir, left.flatMap((file) => (stays.has(file) ? [] : [attached + file])));
    }
  } finally {
    await fs.remove(said);
  }
}

/** Beside a working folder: the copies made of its file's edits, by where they are from the file, and when. */
const copiesNote = (workDir: string) => `${workDir}.copies`;

async function noteCopy(fs: TableFs, workDir: string, target: string, copy: string): Promise<void> {
  const inside = target.slice(copy.lastIndexOf("/") + 1);
  const made = [...(await notedCopies(fs, workDir)), { up: inside.split("/").length - 1, name: copy.slice(copy.lastIndexOf("/") + 1), at: Date.now() }];
  await fs.mkdir(workDir.slice(0, workDir.lastIndexOf("/")));
  await fs.writeText(copiesNote(workDir), JSON.stringify(made));
}

async function notedCopies(fs: TableFs, workDir: string): Promise<{ up: number; name: string; at: number }[]> {
  try {
    return JSON.parse((await fs.readText(copiesNote(workDir))) ?? "[]") as { up: number; name: string; at: number }[];
  } catch {
    return [];
  }
}

/** The copies made of edits to `target` that it couldn't be given, where they were made, and when: they hold what it held. One renamed since isn't known. */
export async function copiesOf(fs: TableFs, workDir: string, target: string): Promise<{ path: string; at: number }[]> {
  const folders = target.split("/").slice(0, -1);
  return (await notedCopies(fs, workDir)).map(({ up, name, at }) => ({ path: joinPath(folders.slice(0, folders.length - up).join("/"), name), at }));
}

/** Whether a working folder has edits its file doesn't, from this run of the app or an earlier one. */
export const holdsUnsaved = async (fs: TableFs, workDir: string): Promise<boolean> => (await markedFor(fs, workDir)) !== null && (await fs.list(workDir)) !== null;

/** Never the document's own: a table's index, and a file still being written. */
const notItsOwn = (name: string): boolean => /^index\.sqlite|\.tmp$|^\.tmp-|^\.gitignore$/.test(name);

/** Every file of the document in `dir`, by its place there. */
async function filesOf(fs: TableFs, dir: string, at = ""): Promise<string[]> {
  const out: string[] = [];
  for (const entry of (await fs.list(at === "" ? dir : joinPath(dir, at))) ?? []) {
    const place = at === "" ? entry.name : `${at}/${entry.name}`;
    if (entry.directory) out.push(...(await filesOf(fs, dir, place)));
    else if (!notItsOwn(entry.name)) out.push(place);
  }
  return out;
}

const sameBytes = (a: Uint8Array | null, b: Uint8Array | null): boolean => a !== null && b !== null && a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i]);

/** Whether everything in the working folder is in the file it's for, whose bytes these are. Read, not told by dates: an app that ended before a pack said nothing. */
async function isInFile(fs: TableFs, workDir: string, bytes: Uint8Array): Promise<boolean> {
  const beside = `${workDir}.check`;
  await fs.remove(beside);
  try {
    await unpackTableFileTo(fs, bytes, beside);
    const [here, there, left] = [await filesOf(fs, workDir), await filesOf(fs, beside), await leftInFile(fs, workDir)];
    const has = new Set(here);
    if (!there.every((place) => has.has(place) || left.has(place))) return false;
    if (here.length > there.length) return false;
    for (const place of here) if (!sameBytes(await fs.readBytes!(joinPath(workDir, place)), await fs.readBytes!(joinPath(beside, place)))) return false;
    return true;
  } finally {
    await fs.remove(beside);
  }
}

/**
 * Before a working folder is let go of for good: any edit in it that its
 * file hasn't got is saved into the file (`pack`), or, where the file has
 * changed since or can't be written, kept as a copy beside it
 * (keepEditsAsCopy). The copy's path, or null where none was needed. Throws,
 * with the folder as it was, where neither can be done.
 */
export async function settleWorkDir(fs: TableFs, workDir: string, target: string, stamp: () => string | Promise<string>, pack: (workDir: string, target: string) => Promise<void>, noted?: string): Promise<string | null> {
  if ((await fs.list(workDir)) === null) return null;
  const bytes = await fs.readBytes!(target);
  // The file itself is gone: somebody deleted it, and its folder isn't it.
  if (bytes === null || (await isInFile(fs, workDir, bytes))) return null;
  if (await unpackedFrom(fs, workDir, await stamp())) {
    try {
      await pack(workDir, target);
      return null;
    } catch {
      // Kept beside it, then.
    }
  }
  return keepEditsAsCopy(fs, workDir, target, noted === undefined ? {} : { noted });
}

/**
 * After ChangedElsewhere, let the edits go: the working folder removed, so
 * opening the file again unpacks it as it now is.
 */
export async function takeFileAsItIs(fs: TableFs, workDir: string): Promise<void> {
  await fs.remove(workDir);
  await fs.remove(stampOf(workDir));
  await fs.remove(leftOf(workDir));
  await unmark(fs, workDir);
}

/** The folder a file with unsaved edits is in can't be looked in now: another disk's, or one the app must be let into again. */
export class OutOfReach extends Error {
  constructor() {
    super("The folder it’s in can’t be reached just now.");
    this.name = "OutOfReach";
  }
}

/** Where disks and places the app is let into are: found, it says nothing of what was in one. */
const ROOTS = /^(file:\/\/)?(\/private)?(\/Volumes|\/media(\/[^/]+)?|\/mnt|\/run(\/media(\/[^/]+)?)?)?$/;

/** The place of a file that has gone; where its folder has too, the file's name in the nearest folder above that is still there. */
async function whereItWas(fs: TableFs, target: string): Promise<string> {
  const name = target.slice(target.lastIndexOf("/") + 1);
  for (let dir = target.slice(0, target.lastIndexOf("/")); !ROOTS.test(dir); dir = dir.slice(0, dir.lastIndexOf("/"))) {
    if ((await fs.list(dir)) !== null) return joinPath(dir, name);
  }
  throw new OutOfReach();
}

/**
 * Finish a save the app was ended in the middle of (`saveLeft`): the edits
 * packed into their file; or, where that has changed since or has gone, kept
 * as a copy beside it, whose path is returned. Never let go. Throws, with
 * the working folder as it was, where neither can be done now. `stamp`: the
 * file's as it is, null when it isn't there.
 */
export async function finishSave(
  fs: TableFs,
  workDir: string,
  target: string,
  { stamp, pack, noted }: { stamp: () => Promise<string | null>; pack: (workDir: string, target: string) => Promise<void>; /** keepEditsAsCopy's. */ noted?: string },
): Promise<string | null> {
  if ((await fs.list(workDir)) === null) {
    await unmark(fs, workDir);
    return null;
  }
  const now = await stamp();
  const beside = now === null ? await whereItWas(fs, target) : target;
  // Of this run from here on: the pack that has them takes the mark away.
  marks.set(workDir, 1);
  try {
    if (now !== null && (await unpackedFrom(fs, workDir, now))) {
      await pack(workDir, target);
      return null;
    }
    if (now !== null) {
      await withoutErased(fs, workDir, target);
      const bytes = await fs.readBytes!(target);
      // Ended after they were packed, and before that was noted.
      if (bytes !== null && (await isInFile(fs, workDir, bytes))) {
        await restampTableFile(fs, workDir, now);
        await unmark(fs, workDir);
        return null;
      }
    }
    return await keepEditsAsCopy(fs, workDir, target, { beside, ...(noted === undefined ? {} : { noted }) });
  } catch (error) {
    // Still to be done, at the next asking.
    marks.delete(workDir);
    throw error;
  }
}

/**
 * What's said after ChangedElsewhere, in place (a banner over the table),
 * never as a blocking alert: a file's state isn't something the viewer did
 * (workspace#711). Its choices: keep the edits as a copy beside the file
 * (`copy`, keepEditsAsCopy), or let them go and show the file as it is now
 * (`discard`, takeFileAsItIs). Until one is chosen, the edits stay in the
 * working folder.
 */
export function changedElsewherePrompt(target: string): Confirm {
  const name = target.slice(target.lastIndexOf("/") + 1);
  return {
    heading: `“${name}” was changed somewhere else`,
    body: "Your edits weren't saved into it, so nothing was lost. Keep your edits as a copy beside it, or let them go and see it as it is now.",
    responses: [{ id: "discard", label: "Discard my edits", destructive: true }, { id: "copy", label: "Keep my edits as a copy" }],
  };
}

/**
 * The opened single files to pack again after a save that wrote large
 * tables' rows to their index: those of the bundles the save edited, never
 * the rest. Packing writes the whole file, so a document nobody touched
 * isn't rewritten (nor its time changed) because another one was saved.
 */
export function largeBundlesToPack(
  tables: Record<string, { indexed?: unknown }>,
  opened: ReadonlySet<string>,
  edited: Iterable<string>,
  bundleOf: (key: string) => string,
): string[] {
  const editedNow = new Set(edited);
  const out = new Set<string>();
  for (const [key, table] of Object.entries(tables)) {
    const bundle = bundleOf(key);
    if (table.indexed && opened.has(bundle) && editedNow.has(bundle)) out.add(bundle);
  }
  return [...out];
}
