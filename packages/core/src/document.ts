// A `.table` as a document: a folder or a single file, the same document
// either way (SPEC section 13, DECISIONS D49 and D50). Which one is decided
// by what's on disk, never by its name; a document is saved in the form it
// was opened in; and a single-file save is the whole bundle, attachments
// and all, written beside the document and renamed over it.

import { readTableArchive, writeTableArchive, type ReadArchiveOptions } from "./archive.js";
import { eraseInBundle, parseErasedText } from "./erase.js";
import { eraseInFolder, notPointedAt, readErased } from "./eraseFiles.js";
import { joinPath, memoryFs, readBundle, type ReadOptions, type TableFs, type WriteBundleInput } from "./io.js";
import { BODY_EXTENSION, BUNDLE_EXTENSION, BundleEntry, TableEntry } from "./layout.js";
import { isRowsFileName } from "./rowFiles.js";
import { crc32, rawChunks, readZipRaw, writeZipEntries, type RawZipEntry, type ZipEntry } from "./zip.js";
import type { ParsedBundle } from "./types.js";

/** A `.table` on disk: the directory (`folder`), or a single file holding it (`file`). */
export type TableForm = "folder" | "file";

/** Which form the `.table` at `path` is, by what's there; null when there's nothing. */
export async function tableFormOf(fs: TableFs, path: string): Promise<TableForm | null> {
  if ((await fs.list(path)) !== null) return "folder";
  if (!fs.readBytes) throw new Error("this file system can't read a single-file .table (no readBytes)");
  return (await fs.readBytes(path)) === null ? null : "file";
}

/** A `.table` read in whichever form it is, and which. */
export interface TableDocument {
  form: TableForm;
  bundle: ParsedBundle;
}

/**
 * Read the `.table` at `path`, a folder or a single file. A single file's
 * attachments and other files come back in `bundle.files`, for its save.
 */
export async function readTableDocument(fs: TableFs, path: string, options: ReadOptions & ReadArchiveOptions = {}): Promise<TableDocument> {
  const form = await tableFormOf(fs, path);
  if (form === null) throw new Error(`${path} isn't there`);
  if (form === "folder") return { form, bundle: await readBundle(fs, path, options) };
  const bundle = await readTableArchive((await fs.readBytes!(path))!, options);
  return { form, bundle: { ...bundle, path } };
}

/** A folder's files a bundle's parsed text doesn't hold, which a single file carries as they are. */
const ownText = (inside: string): boolean => {
  if (inside === BundleEntry.meta) return true;
  const parts = inside.split("/");
  if (parts[0] !== BundleEntry.tables || parts.length < 3) return false;
  const rest = parts.slice(2).join("/");
  if (([TableEntry.schema, TableEntry.rows, TableEntry.views, TableEntry.meta] as string[]).includes(rest)) return true;
  // Its rows files (D51).
  if (parts.length === 4 && parts[2] === TableEntry.rowsDir && isRowsFileName(parts[3]!)) return true;
  return parts.length === 4 && parts[2] === TableEntry.bodies && rest.endsWith(BODY_EXTENSION);
};

/**
 * Everything in a folder-form `.table` besides what its tables' text is
 * written from: `attachments/`, each table's `history/`, and files no
 * reader knows, by path inside the folder. Never the index, nor a staged
 * `*.tmp`. Read to save the folder as a single file, which carries them.
 */
export async function filesOfFolder(fs: TableFs, dir: string): Promise<Record<string, Uint8Array>> {
  if (!fs.readBytes) throw new Error("this file system can't read files as bytes (no readBytes)");
  const found: Record<string, Uint8Array> = {};
  const walk = async (inside: string): Promise<void> => {
    for (const entry of (await fs.list(joinPath(dir, inside))) ?? []) {
      const path = inside === "" ? entry.name : `${inside}/${entry.name}`;
      if (entry.directory) await walk(path);
      else if (!ownText(path) && !/^index\.sqlite/.test(entry.name) && !entry.name.endsWith(".tmp") && entry.name !== ".DS_Store") {
        const bytes = await fs.readBytes!(joinPath(dir, path));
        if (bytes) found[path] = bytes;
      }
    }
  };
  await walk("");
  return found;
}

/**
 * Save a bundle as the single-file `.table` at `path`: the whole bundle,
 * its `files` included, written to `<path>.tmp` beside it and renamed over
 * it, so a reader sees the old file or the new one, never part of either.
 */
export async function writeTableFileTo(fs: TableFs, path: string, input: WriteBundleInput | ParsedBundle): Promise<void> {
  if (!fs.writeBytes) throw new Error("this file system can't write a single-file .table (no writeBytes)");
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (!name.endsWith(BUNDLE_EXTENSION)) throw new Error(`a .table's name ends ${BUNDLE_EXTENSION}: ${name}`);
  const bytes = await writeTableArchive(name, await withoutErasedIn(fs, path, input));
  const staged = `${path}.tmp`;
  await fs.writeBytes(staged, bytes);
  try {
    await fs.rename(staged, path);
  } catch (error) {
    await fs.remove(staged).catch(() => {});
    throw error;
  }
}

/** A bundle about to replace the single file at `path`, without what that file says was erased since the bundle was read. */
async function withoutErasedIn(fs: TableFs, path: string, input: WriteBundleInput | ParsedBundle): Promise<WriteBundleInput | ParsedBundle> {
  const before = await fs.readBytes?.(path);
  if (!before) return input;
  let entries: RawZipEntry[];
  try {
    entries = readZipRaw(before);
  } catch {
    // Not one we can read: it says nothing.
    return input;
  }
  let out = input as ParsedBundle;
  for (const e of entries) {
    const found = /^[^/]+\.table\/tables\/([^/]+)\/erased\.ndjson$/.exec(e.name);
    if (found) out = eraseInBundle(out, found[1]!, parseErasedText(new TextDecoder().decode(joined([...rawChunks(e)], e.size)), [], []));
  }
  return out;
}

/** Paths in a document's folder that aren't the document's: its index, files being written, Finder's leftovers. */
const notTheDocument = (name: string): boolean => /^index\.sqlite/.test(name) || name.endsWith(".tmp") || name === ".DS_Store";

/** A `.gitignore` the index host wrote to keep its index out of git, which isn't the document's either. */
const indexIgnore = (text: string): boolean => text.split(/\r?\n/).every((line) => line.trim() === "" || line.trim() === "index.sqlite*");

/** Whether a file in a `.table` folder is one of a table's attachments (SPEC section 6): `tables/<name>/attachments/<file>`. */
export const isAttachmentFile = (inside: string): boolean => /^tables\/[^/]+\/attachments\/[^/]+$/.test(inside);

/**
 * Unpack the single-file `.table` in `bytes` into the folder `dir`, each
 * file inflated straight to its own file: nothing is parsed, so a table of
 * a million rows costs what its bytes cost. The folder is the document as
 * its file holds it; reading it is the reader's work, as for any folder.
 * Throws for a file that isn't one `<name>.table/` root.
 *
 * `leave` keeps files in the archive, unwritten: each entry of a zip is
 * compressed on its own and found by the central directory, so one can be
 * taken out later (takeFromTableFile) without inflating any other. What was
 * left is returned, by its place in the folder.
 */
export async function unpackTableFileTo(fs: TableFs, bytes: Uint8Array, dir: string, leave?: (inside: string) => boolean): Promise<string[]> {
  if (!fs.writeBytes) throw new Error("this file system can't write a single-file .table's files (no writeBytes)");
  const entries = new Map(readZipRaw(bytes).map((e) => [e.name, e]));
  const plan = unpackPlan([...entries.keys()]);
  const left: string[] = [];
  await fs.mkdir(dir);
  for (const [name, inside] of plan) {
    if (leave?.(inside)) {
      left.push(inside);
      continue;
    }
    await writeEntry(fs, entries.get(name)!, joinPath(dir, inside));
  }
  return left;
}

/**
 * Take files out of the single-file `.table` in `bytes` into its folder
 * `dir`, by their places in it: only those entries are inflated. A place
 * the file doesn't hold is passed over.
 */
export async function takeFromTableFile(fs: TableFs, bytes: Uint8Array | readonly RawZipEntry[], dir: string, insides: Iterable<string>): Promise<void> {
  if (!fs.writeBytes) throw new Error("this file system can't write a single-file .table's files (no writeBytes)");
  const raws = bytes instanceof Uint8Array ? readZipRaw(bytes) : bytes;
  const byInside = new Map(unpackPlan(raws.map((e) => e.name)).map(([name, inside]) => [inside, name]));
  const entries = new Map(raws.map((e) => [e.name, e]));
  for (const inside of insides) {
    const name = byInside.get(inside);
    if (name !== undefined) await writeEntry(fs, entries.get(name)!, joinPath(dir, inside));
  }
}

async function writeEntry(fs: TableFs, entry: RawZipEntry, at: string): Promise<void> {
  await fs.mkdir(at.slice(0, at.lastIndexOf("/")));
  // Written beside and renamed over: a file taken out while the table is drawn is never seen half written.
  const staged = `${at}.tmp`;
  await fs.writeBytes!(staged, joined([...rawChunks(entry)], entry.size));
  await fs.rename(staged, at);
}

/**
 * What unpacking a single-file `.table` writes, from its entries' names:
 * each of the document's files, as it's named in the file and where it goes
 * in the folder. For a host that unpacks with its own zip reader (straight
 * from the file to the folder, the bytes never in JavaScript), so it
 * unpacks what unpackTableFileTo would. Throws for a file that isn't one
 * `<name>.table/` root.
 */
export function unpackPlan(names: string[]): [name: string, inside: string][] {
  const files = names.filter((name) => !name.endsWith("/") && !isJunkEntry(name));
  const roots = new Set(files.map((name) => name.split("/")[0]!));
  const root = [...roots][0];
  if (roots.size !== 1 || !root?.endsWith(BUNDLE_EXTENSION) || files.some((name) => !name.includes("/"))) {
    throw new Error(`a single-file .table holds one <name>${BUNDLE_EXTENSION} folder`);
  }
  return files
    .map((name): [string, string] => [name, name.slice(root.length + 1)])
    .filter(([, inside]) => !notTheDocument(inside.slice(inside.lastIndexOf("/") + 1)));
}

/**
 * Pack the folder `dir` into the single file at `target`, as unpacked into
 * it: every file of the document's (never its index), read one at a time.
 * A file the target already holds with the same size and CRC-32 is copied
 * from it as it is, compressed bytes and all; only files that changed are
 * compressed again (with D51 that is usually one rows file). Written beside
 * the target and renamed over it.
 */
/**
 * `left`: files the folder was unpacked without (unpackTableFileTo's
 * `leave`) and that aren't in it now, copied as they are from the archive
 * at `carryFrom` (the target, unless said).
 */
export async function packTableFileFrom(fs: TableFs, dir: string, target: string, left: Iterable<string> = [], carryFrom: string = target): Promise<void> {
  if (!fs.readBytes || !fs.writeBytes) throw new Error("this file system can't read and write files as bytes");
  const name = target.slice(target.lastIndexOf("/") + 1);
  if (!name.endsWith(BUNDLE_EXTENSION)) throw new Error(`a .table's name ends ${BUNDLE_EXTENSION}: ${name}`);
  const held = new Map<string, RawZipEntry>();
  for (const from of new Set([target, carryFrom])) {
    const before = await fs.readBytes(from);
    if (!before) continue;
    try {
      // Each archive is rooted at its own file's name; its entries are held by the name they'd have in the target's.
      const root = `${from.slice(from.lastIndexOf("/") + 1)}/`;
      for (const e of readZipRaw(before)) {
        const as = e.name.startsWith(root) ? `${name}/${e.name.slice(root.length)}` : e.name;
        if (!held.has(as)) held.set(as, as === e.name ? e : { ...e, name: as });
      }
    } catch {
      // Not an archive we can read: everything is compressed again.
    }
  }
  const paths: string[] = [];
  const walk = async (inside: string): Promise<void> => {
    for (const entry of (await fs.list(joinPath(dir, inside))) ?? []) {
      const path = inside === "" ? entry.name : `${inside}/${entry.name}`;
      if (entry.directory) await walk(path);
      else if (!notTheDocument(entry.name)) paths.push(path);
    }
  };
  await walk("");
  // Files left in the archive when it was unpacked (unpackTableFileTo's `leave`) and never taken out: copied from it as they are.
  const onDisk = new Set(paths);
  const carried = new Set<string>();
  const erased = await attachmentsErased(fs, dir, carryFrom, left);
  for (const inside of left) {
    if (erased.has(inside)) continue;
    if (!onDisk.has(inside) && held.has(`${name}/${inside}`)) {
      carried.add(inside);
      paths.push(inside);
    }
  }
  // The manifest first, then the rest in byte order: the same folder packs in the same order.
  paths.sort((a, b) => (a === BundleEntry.meta ? -1 : b === BundleEntry.meta ? 1 : a < b ? -1 : a > b ? 1 : 0));
  const entries: (ZipEntry | RawZipEntry)[] = [];
  for (const path of paths) {
    if (carried.has(path)) {
      entries.push(held.get(`${name}/${path}`)!);
      continue;
    }
    const data = await fs.readBytes(joinPath(dir, path));
    if (!data) continue;
    if (path === ".gitignore" && indexIgnore(new TextDecoder().decode(data))) continue;
    const entryName = `${name}/${path}`;
    const old = held.get(entryName);
    entries.push(old && old.size === data.length && old.crc === crc32(data) ? old : { name: entryName, data });
  }
  const staged = `${target}.tmp`;
  await fs.writeBytes(staged, writeZipEntries(entries));
  try {
    await fs.rename(staged, target);
  } catch (error) {
    await fs.remove(staged).catch(() => {});
    throw error;
  }
}

/**
 * Of a single file's attachments that the folder was unpacked without, those
 * to leave out when it's packed: only what was erased in the folder since
 * pointed at them, which the file as it was still says.
 */
async function attachmentsErased(fs: TableFs, dir: string, file: string, left: Iterable<string>): Promise<Set<string>> {
  const gone = new Set<string>();
  const byTable = new Map<string, string[]>();
  for (const inside of left) {
    if (!isAttachmentFile(inside)) continue;
    const table = inside.split("/")[1]!;
    byTable.set(table, [...(byTable.get(table) ?? []), inside.split("/")[3]!]);
  }
  let before: TableFs | null = null;
  for (const [table, names] of byTable) {
    const tableDir = joinPath(dir, BundleEntry.tables, table);
    const { erased } = await readErased(fs, tableDir);
    if (!erased?.length) continue;
    const bytes = await fs.readBytes!(file);
    if (!bytes) break;
    if (!before) await unpackTableFileTo((before = memoryFs()), bytes, "before", isAttachmentFile);
    const was = joinPath("before", BundleEntry.tables, table);
    if ((await before.readText(joinPath(was, TableEntry.schema))) === null) continue;
    const kept = new Set((await eraseInFolder(before, was, erased, { left: names })).left);
    for (const lost of await notPointedAt(fs, tableDir, names.filter((n) => !kept.has(n)))) gone.add(`${BundleEntry.tables}/${table}/${TableEntry.attachments}/${lost}`);
  }
  return gone;
}

function joined(parts: Uint8Array[], size: number): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** What zip tools add that isn't a document's: macOS's resource forks and Finder and Explorer's leftovers. */
function isJunkEntry(name: string): boolean {
  if (name.startsWith("__MACOSX/")) return true;
  const base = name.slice(name.lastIndexOf("/") + 1);
  return base === ".DS_Store" || base === "Thumbs.db";
}
