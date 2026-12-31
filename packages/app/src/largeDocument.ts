// A single-file `.table` holding a large table (INDEXED_FROM rows or more),
// opened as a document through the index (SPEC section 8): its first rows at
// once, the rest read meanwhile into the index and into the host's folder
// for it, which is then its working folder. What the iOS demo's documents
// do, for any host to share (Workspace's TableFileView among them), so no
// host reads a large file's every row into memory to show it.

import { isArchivedRowsFile, openedNow, rawChunks, readTableArchive, readZipRaw, type RawZipEntry, type Row } from "@workspace.sh/table-core";
import type { Address } from "@workspace.sh/table-core";
import { fromBundle } from "./bundles.ts";
import { embedIn, type EmbedRead } from "./embed.ts";
import { INDEXED_FROM, linesInBytes } from "./indexed.ts";
import type { IndexHost } from "./indexHost.ts";
import type { Library } from "./library.ts";

/** How much of a large rows file is read to judge how many rows it holds. */
const JUDGED_FROM_BYTES = 256 * 1024;

/** Rows smaller than this are read whole with their table, never judged: as readTableArchive's own threshold. */
const JUDGED_ABOVE_BYTES = 1 << 20;

/**
 * Whether a single file holds a table of INDEXED_FROM rows or more: judged
 * from the archive's directory (each table's rows files and their sizes) and
 * the start of a large one's first rows file. Nothing else is inflated: a
 * file of a hundred pictures is looked at for what its rows cost, never for
 * its pictures.
 */
export async function holdsLargeTable(bytes: Uint8Array, from: number = INDEXED_FROM): Promise<boolean> {
  const rowsOf = new Map<string, RawZipEntry[]>();
  for (const entry of readZipRaw(bytes)) {
    if (!isArchivedRowsFile(entry.name)) continue;
    const table = entry.name.slice(0, entry.name.lastIndexOf("/rows"));
    const parts = rowsOf.get(table);
    if (parts) parts.push(entry);
    else rowsOf.set(table, [entry]);
  }
  for (const parts of rowsOf.values()) {
    parts.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const size = parts.reduce((n, p) => n + p.size, 0);
    if (size < JUDGED_ABOVE_BYTES) continue;
    const head = headOf(parts[0]!, JUDGED_FROM_BYTES);
    const count = head.length >= size ? linesInBytes(head) : (linesInBytes(head) / Math.max(1, head.length)) * size;
    if (count >= from) return true;
  }
  return false;
}

/** An entry's first `bytes` bytes or so, inflated a piece at a time and no further. */
function headOf(entry: RawZipEntry, bytes: number): Uint8Array {
  const pieces: Uint8Array[] = [];
  let held = 0;
  for (const piece of rawChunks(entry)) {
    pieces.push(piece);
    held += piece.length;
    if (held >= bytes) break;
  }
  const out = new Uint8Array(held);
  let at = 0;
  for (const p of pieces) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A large single file read as a document: what to show, its large tables' first rows, and its folder (its working folder from now on). */
export interface LargeDocument {
  read: EmbedRead;
  /** Each large table's first rows by `bundle/table` key: TableFileView's `index.first`. */
  first: Record<string, Row[]>;
  /** The bundle's key, and its folder in the host's home: packed back into the file after a write. */
  key: string;
  folder: string;
}

/**
 * Open a single file holding a large table through the index host: the
 * bundle comes back with its large tables `indexed` (no rows here), their
 * first rows to show, and the rest on their way into the index. `file` is
 * the file's name, for what's said; `address` what to show (its table and
 * view). Null when the file holds no large table after all: read it as any.
 */
export async function readLargeTableFile(
  bytes: Uint8Array,
  file: string,
  host: Pick<IndexHost, "openZip" | "bundleDir">,
  address: Pick<Address, "tableName" | "viewId" | "extra"> = { extra: {} },
  taken: Iterable<string> = [],
): Promise<LargeDocument | null> {
  const since = openedNow();
  const { opened, first } = await host.openZip(bytes, taken);
  if (!Object.values(opened.bundle.tables).some((t) => t.indexed)) return null;
  const folder = host.bundleDir(opened.key);
  const library: Library = { tables: fromBundle(opened.key, opened.bundle), bundles: { [opened.key]: opened.bundle.meta }, paths: { [opened.key]: folder }, problems: {}, opened: since };
  const keyed = Object.fromEntries(Object.entries(first).map(([table, rows]) => [table.includes("/") ? table : `${opened.key}/${table}`, rows]));
  return { read: embedIn(library, address, file, { readsIndex: true }), first: keyed, key: opened.key, folder };
}
