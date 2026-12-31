// `TableFs` over node:fs, for `./parser`, `./writer` and any Node app.
// Kept out of the barrel so bundlers for browsers and React Native never
// reach node:fs.

import { existsSync } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";

import type { TableFs } from "./io.js";

const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT";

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
    await file.sync().catch((err: unknown) => {
      if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "ENOTTY"].includes(String((err as NodeJS.ErrnoException).code))) throw err;
    });
  } finally {
    await file.close();
  }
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
    await prepare(from, to);
    await rename(from, to);
  },
  async renameAll(_dir, moves) {
    for (let at = 0; at < moves.length; at += TOGETHER) await Promise.all(moves.slice(at, at + TOGETHER).map((m) => prepare(m.from, m.to)));
    for (const { from, to } of moves) await rename(from, to);
  },
  mkdir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  async list(path) {
    if (!existsSync(path)) return null;
    try {
      return (await readdir(path, { withFileTypes: true })).map((e) => ({ name: e.name, directory: e.isDirectory() }));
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
