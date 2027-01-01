// `TableFs` over node:fs, for `./parser`, `./writer` and any Node app.
// Kept out of the barrel so bundlers for browsers and React Native never
// reach node:fs.

import { existsSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";

import { replaceWhole, type TableFs } from "./io.js";

const codeOf = (err: unknown) => String((err as NodeJS.ErrnoException).code);
const missing = (err: unknown) => codeOf(err) === "ENOENT";

let write: ((path: string, bytes: Uint8Array) => Promise<void>) | null = null;

/**
 * From now on, a document's file is written by `writer`, an app's own way of
 * writing a file whole wherever it is: one that keeps the old content until
 * the new is all there, say, where a file can only be written in place. It
 * keeps a file's other names, and a link a link. Said once, as the app starts; null for none.
 */
export function saveFilesWith(writer: ((path: string, bytes: Uint8Array) => Promise<void>) | null): void {
  write = writer;
}

/**
 * Whether the file at `path` is to be written, not replaced: replacing it would
 * turn a link into a file, part it from its other names, give it another
 * owner, or write what nobody may.
 */
async function stays(path: string): Promise<boolean> {
  const there = await lstat(path).catch(() => null);
  if (there === null || there.isDirectory()) return false;
  const me = process.getuid?.();
  return there.isSymbolicLink() || there.nlink > 1 || (me !== undefined && there.uid !== me) || (there.mode & 0o200) === 0;
}

/** Written where it is, by an app that gave no way of its own. */
async function writeInPlace(path: string, bytes: Uint8Array): Promise<void> {
  const file = await open(path, "r+").catch((err: unknown) => {
    if (missing(err)) return open(path, "w");
    throw err;
  });
  try {
    // The end first: with no room for it, nothing has been written over.
    const was = Math.min((await file.stat()).size, bytes.length);
    for (const [from, to] of [[was, bytes.length], [0, was]] as const) for (let at = from; at < to; ) at += (await file.write(bytes, at, to - at, at)).bytesWritten;
    await file.truncate(bytes.length);
    await flush(file);
  } finally {
    await file.close();
  }
}

/** On the disk. One that can't be asked has nothing to wait for. */
const flush = (file: { sync(): Promise<void> }): Promise<void> =>
  file.sync().catch((err: unknown) => {
    if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "ENOTTY"].includes(codeOf(err))) throw err;
  });

/** The finished file `from` in place of `to`, which `stays`. */
async function writeOver(from: string, to: string): Promise<void> {
  try {
    await (write ?? writeInPlace)(to, new Uint8Array(await readFile(from)));
  } finally {
    await rm(from, { force: true });
  }
}

/** How many files are flushed at once: together, a disk writes them in far fewer goes. */
const TOGETHER = 64;

/**
 * The finished file `from`, ready to take the place of `to`: on the disk
 * first, or a power cut could leave an empty file where the old one was; and
 * read by whoever read the one it takes the place of.
 */
async function prepare(from: string, to: string): Promise<void> {
  const now = await stat(to).catch(() => null);
  const file = await open(from, "r");
  try {
    if (!(await file.stat()).isFile()) return;
    // A stick or a server that keeps no permissions has none to pass on; one that can't flush has nothing to wait for.
    if (now?.isFile()) await file.chmod(now.mode & 0o777).catch(() => {});
    await flush(file);
  } finally {
    await file.close();
  }
}

/** How often a folder that keeps changing is listed. */
const LISTINGS = 5;
type Entries = { name: string; directory: boolean }[];

/**
 * What is in the folder `dir`. One listing can leave out a file that is there,
 * where another takes its place as the folder is being listed (seen on btrfs),
 * and a table read then has none of that file's rows. So one counts only where
 * the folder didn't change meanwhile, and of a folder that goes on changing
 * it's what any of a few listings had, and is still there.
 */
export async function entriesIn(
  dir: string,
  host: { list(dir: string): Promise<Entries>; changedAt(path: string): Promise<number> } = {
    list: async (at) => (await readdir(at, { withFileTypes: true })).map((e) => ({ name: e.name, directory: e.isDirectory() })),
    changedAt: async (at) => (await stat(at)).mtimeMs,
  },
): Promise<Entries> {
  const all = new Map<string, Entries[number]>();
  let last: Entries = [];
  for (let n = 0; n < LISTINGS; n++) {
    const before = await host.changedAt(dir).catch(() => null);
    last = await host.list(dir);
    if (before !== null && (await host.changedAt(dir).catch(() => null)) === before) return last;
    for (const entry of last) all.set(entry.name, entry);
  }
  const sure = new Set(last.map((e) => e.name));
  const found: Entries = [];
  for (const entry of all.values()) if (sure.has(entry.name) || (await host.changedAt(`${dir}/${entry.name}`).then(() => true, () => false))) found.push(entry);
  return found;
}

export const nodeFs: TableFs = {
  async readText(path) {
    try {
      return await readFile(path, "utf8");
    } catch (err) {
      if (missing(err) || (err as NodeJS.ErrnoException).code === "EISDIR") return null;
      throw err;
    }
  },
  writeText: (path, content) => writeFile(path, content),
  // rename(2): replaces an existing target atomically.
  async rename(from, to) {
    if (await stays(to)) return writeOver(from, to);
    await prepare(from, to);
    await rename(from, to);
  },
  async renameAll(_dir, moves) {
    for (let at = 0; at < moves.length; at += TOGETHER) await Promise.all(moves.slice(at, at + TOGETHER).map((m) => prepare(m.from, m.to)));
    for (const { from, to } of moves) await ((await stays(to)) ? writeOver(from, to) : rename(from, to));
  },
  async replace(path, bytes) {
    if (write) return write(path, bytes);
    try {
      await replaceWhole({ ...nodeFs, replace: undefined }, path, bytes);
    } catch (err) {
      // Its folder takes no new file, or it can't be renamed over: it may still be one that can be written.
      if (!["EACCES", "EPERM"].includes(codeOf(err))) throw err;
      await writeInPlace(path, bytes);
    }
  },
  mkdir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  async list(path) {
    if (!existsSync(path)) return null;
    try {
      return await entriesIn(path);
    } catch (err) {
      if (missing(err) || (err as NodeJS.ErrnoException).code === "ENOTDIR") return null;
      throw err;
    }
  },
  remove: (path) => rm(path, { recursive: true, force: true }),
  async readBytes(path) {
    try {
      return new Uint8Array(await readFile(path));
    } catch (err) {
      if (missing(err) || (err as NodeJS.ErrnoException).code === "EISDIR") return null;
      throw err;
    }
  },
  writeBytes: (path, bytes) => writeFile(path, bytes),
  async size(path) {
    try {
      const s = await stat(path);
      return s.isFile() ? s.size : null;
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
  },
  async readRange(path, start, bytes) {
    let file;
    try {
      file = await open(path, "r");
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
    try {
      const buffer = new Uint8Array(bytes);
      let got = 0;
      // A read may give less than it was asked for before the end.
      while (got < bytes) {
        const { bytesRead } = await file.read(buffer, got, bytes - got, start + got);
        if (bytesRead === 0) break;
        got += bytesRead;
      }
      return buffer.subarray(0, got);
    } finally {
      await file.close();
    }
  },
  async stamp(path) {
    try {
      const s = await stat(path, { bigint: true });
      // The inode too: a save that replaces the file makes a new one, whatever the clock says.
      return s.isFile() ? `${s.size}.${s.mtimeNs}.${s.ctimeNs}.${s.ino}` : null;
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
  },
  async readHead(path, bytes) {
    let file;
    try {
      file = await open(path, "r");
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
    try {
      const buffer = new Uint8Array(bytes);
      const { bytesRead } = await file.read(buffer, 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  },
};
