// A single-file `.table` (SPEC section 13) read where it is, as the folder it
// holds: its entries are that folder's files, each read a piece at a time
// straight from the file, and nothing is unpacked. Only what's asked for is
// read: the archive's central directory when it's opened, and an entry's
// bytes when that entry is. For reading a few rows of a large table kept as
// one file (an embed's preview) without first writing the whole file out.

import { Inflate, strFromU8 } from "fflate";

import { unpackPlan } from "./document.js";
import type { TableFs } from "./io.js";
import { crc32Update } from "./zip.js";

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/** How much of an entry's compressed bytes is read and inflated at a time. */
const READ_STEP = 1 << 18;

/** The most of an entry that's read as one string or one array: more is read a piece at a time, or not at all. */
export const ARCHIVE_WHOLE_AT_MOST = 64 << 20;

interface Entry {
  method: number;
  crc: number;
  /** Compressed. */
  stored: number;
  size: number;
  local: number;
}

interface Directory {
  /** The archive's own stamp when this was read. */
  stamp: string;
  /** By path inside the document. */
  entries: Map<string, Entry>;
  /** Each folder's entries, by path inside the document ("" for its root). */
  folders: Map<string, Map<string, boolean>>;
}

/** An entry being read from the start, a piece at a time: where it's got to. */
interface Reading {
  path: string;
  entry: Entry;
  data: number;
  /** Compressed bytes read so far. */
  taken: number;
  /** Inflated bytes not yet handed out, and where in the entry the first of them is. */
  held: Uint8Array[];
  heldAt: number;
  made: number;
  sum: number;
  inflate: Inflate | null;
  ended: boolean;
}

/**
 * The single-file `.table` at `file`, read in place as the folder it holds:
 * the folder's files are at `<file>/<path inside it>`, as if the file were
 * that folder. Read-only: every write rejects. Null when `fs` can't read a
 * file a piece at a time, or `file` isn't a single-file `.table` this can
 * read (no zip64, entries stored or deflated).
 *
 * A file replaced while it's read (a save elsewhere, which renames a new
 * archive over it) is noticed by `stamp`, which reads the directory again
 * when the file's own stamp has changed; reading an entry that no longer
 * matches what the directory says fails its size or CRC-32 check, and gives
 * null.
 */
export async function archiveFs(fs: TableFs, file: string): Promise<TableFs | null> {
  if (!fs.readRange || !fs.size || !fs.stamp) return null;
  const readRange = fs.readRange.bind(fs);
  let dir = await directoryOf(fs, file);
  if (dir === null) return null;
  let reading: Reading | null = null;

  const inside = (path: string): string | null => (path === file ? "" : path.startsWith(`${file}/`) ? path.slice(file.length + 1) : null);
  const entryAt = (path: string): Entry | null => {
    const at = inside(path);
    return at === null ? null : (dir!.entries.get(at) ?? null);
  };
  /** The directory as the file is now: read again if it's been replaced. False when it can't be read now. */
  const current = async (): Promise<boolean> => {
    if ((await fs.stamp!(file)) === dir!.stamp) return true;
    const again = await directoryOf(fs, file);
    if (again === null) return false;
    dir = again;
    reading = null;
    return true;
  };

  async function start(path: string, entry: Entry): Promise<Reading | null> {
    const head = await readRange(file, entry.local, 30);
    if (!head || head.length < 30) return null;
    const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (dv.getUint32(0, true) !== LOCAL_SIG) return null;
    const data = entry.local + 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
    const r: Reading = { path, entry, data, taken: 0, held: [], heldAt: 0, made: 0, sum: 0xffffffff, inflate: null, ended: false };
    if (entry.method === 8) r.inflate = new Inflate((chunk) => keep(r, chunk));
    return r;
  }

  function keep(r: Reading, chunk: Uint8Array): void {
    r.sum = crc32Update(r.sum, chunk);
    r.made += chunk.length;
    if (r.made > r.entry.size) throw new Error("inflates to more than it says");
    r.held.push(chunk);
  }

  /** Reads and inflates the next piece; false when the entry has ended. Throws when it isn't what the directory says. */
  async function more(r: Reading): Promise<boolean> {
    if (r.ended) return false;
    const want = Math.min(READ_STEP, r.entry.stored - r.taken);
    const piece = want > 0 ? await readRange(file, r.data + r.taken, want) : new Uint8Array(0);
    if (!piece || piece.length !== want) throw new Error("the file is shorter than its directory says");
    r.taken += want;
    const last = r.taken === r.entry.stored;
    if (r.inflate) r.inflate.push(piece, last);
    else if (piece.length > 0) keep(r, piece);
    if (last) {
      r.ended = true;
      if (r.made !== r.entry.size || ((r.sum ^ 0xffffffff) >>> 0) !== r.entry.crc) throw new Error("not the entry its directory says");
    }
    return true;
  }

  /** `bytes` bytes of the entry at `path` from `from`, read on from where the last read left off when it can be. */
  async function range(path: string, from: number, bytes: number): Promise<Uint8Array | null> {
    const entry = entryAt(path);
    if (!entry) return null;
    try {
      if (!reading || reading.path !== path || reading.entry !== entry || from < reading.heldAt) reading = await start(path, entry);
      const r = reading;
      if (!r) return null;
      const end = Math.min(from + bytes, entry.size);
      const heldEnd = () => r.heldAt + r.held.reduce((n, c) => n + c.length, 0);
      while (heldEnd() < end && (await more(r)));
      // What's before `from` is let go: reads go forward.
      let skip = from - r.heldAt;
      while (r.held.length > 0 && skip >= r.held[0]!.length) {
        skip -= r.held[0]!.length;
        r.heldAt += r.held.shift()!.length;
      }
      if (from >= end) return new Uint8Array(0);
      const out = new Uint8Array(end - from);
      let at = 0;
      let offset = from - r.heldAt;
      for (const chunk of r.held) {
        if (at === out.length) break;
        if (offset >= chunk.length) {
          offset -= chunk.length;
          continue;
        }
        const part = chunk.subarray(offset, Math.min(chunk.length, offset + out.length - at));
        out.set(part, at);
        at += part.length;
        offset = 0;
      }
      return out;
    } catch {
      reading = null;
      return null;
    }
  }

  const whole = async (path: string): Promise<Uint8Array | null> => {
    const entry = entryAt(path);
    if (!entry || entry.size > ARCHIVE_WHOLE_AT_MOST) return null;
    return range(path, 0, entry.size);
  };

  const readOnly = (): Promise<never> => Promise.reject(new Error("a single-file .table read in place can't be written"));

  return {
    async readText(path) {
      const bytes = await whole(path);
      return bytes === null ? null : strFromU8(bytes);
    },
    readBytes: whole,
    async readHead(path, bytes) {
      return range(path, 0, bytes);
    },
    readRange: range,
    async size(path) {
      return entryAt(path)?.size ?? null;
    },
    async stamp(path) {
      if (!(await current())) return null;
      const entry = entryAt(path);
      return entry ? `${entry.crc.toString(16)}-${entry.size}` : null;
    },
    async list(path) {
      const at = inside(path);
      const folder = at === null ? undefined : dir!.folders.get(at);
      return folder ? [...folder].map(([name, directory]) => ({ name, directory })) : null;
    },
    writeText: readOnly,
    writeBytes: readOnly,
    rename: readOnly,
    mkdir: readOnly,
    remove: readOnly,
  };
}

/** The archive's central directory, its entries by where they are in the document; null when it isn't one this reads. */
async function directoryOf(fs: TableFs, file: string): Promise<Directory | null> {
  try {
    const stamp = await fs.stamp!(file);
    const size = await fs.size!(file);
    if (stamp === null || size === null || size < 22) return null;
    const tailAt = Math.max(0, size - 22 - 0xffff);
    const tail = await fs.readRange!(file, tailAt, size - tailAt);
    if (!tail || tail.length !== size - tailAt) return null;
    const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tv.getUint32(i, true) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) return null;
    const count = tv.getUint16(eocd + 10, true);
    const cdSize = tv.getUint32(eocd + 12, true);
    const cdOffset = tv.getUint32(eocd + 16, true);
    if (count === 0xffff || cdOffset === 0xffffffff || cdOffset + cdSize > size) return null;
    const cd = cdOffset >= tailAt ? tail.subarray(cdOffset - tailAt, cdOffset - tailAt + cdSize) : await fs.readRange!(file, cdOffset, cdSize);
    if (!cd || cd.length !== cdSize) return null;
    const dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const byName = new Map<string, Entry>();
    let pos = 0;
    for (let n = 0; n < count; n++) {
      if (pos + 46 > cd.length || dv.getUint32(pos, true) !== CENTRAL_SIG) return null;
      const method = dv.getUint16(pos + 10, true);
      const crc = dv.getUint32(pos + 16, true);
      const stored = dv.getUint32(pos + 20, true);
      const unpacked = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const local = dv.getUint32(pos + 42, true);
      const name = strFromU8(cd.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + dv.getUint16(pos + 30, true) + dv.getUint16(pos + 32, true);
      if (stored === 0xffffffff || unpacked === 0xffffffff) return null;
      if (method !== 0 && method !== 8) return null;
      if (local + 30 > cdOffset) return null;
      byName.set(name, { method, crc, stored, size: unpacked, local });
    }
    // Which entries are the document's files, and where (the one `<name>.table/` root off, nothing that isn't the document's).
    const entries = new Map<string, Entry>();
    const folders = new Map<string, Map<string, boolean>>([["", new Map()]]);
    for (const [name, path] of unpackPlan([...byName.keys()])) {
      if (!safe(path)) return null;
      entries.set(path, byName.get(name)!);
      const parts = path.split("/");
      for (let i = 0; i < parts.length; i++) {
        const folder = parts.slice(0, i).join("/");
        let names = folders.get(folder);
        if (!names) folders.set(folder, (names = new Map()));
        names.set(parts[i]!, i < parts.length - 1);
      }
    }
    return { stamp, entries, folders };
  } catch {
    return null;
  }
}

/** A path inside the document that stays inside it. */
function safe(path: string): boolean {
  return path.length > 0 && !path.startsWith("/") && !path.includes("\\") && !/^[A-Za-z]:/.test(path) && path.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}
