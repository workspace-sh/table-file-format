// A table's rows read a piece of a file at a time, for a caller that doesn't keep them all.

import { Erased } from "./erase.js";
import { readErased } from "./eraseFiles.js";
import { rowsFilesOf, type TableFs } from "./io.js";
import type { Row } from "./types.js";

/** How much of a rows file is read at once. */
export const ROWS_PIECE_BYTES = 256 * 1024;

/**
 * Hands `onRows` every row of the table in `dir`, in file order, reading a
 * piece at a time. False when the rows aren't simply what's on disk, and the
 * table has to be read whole: a line that isn't a row or repeats an id (which
 * a whole read keeps and says, SPEC section 3), a file that changed while it
 * was read, a field of a row erased (SPEC section 15), or a file system that
 * can't read a piece. An erased row isn't handed over. `onRows` may have been
 * given some rows by then: what was made of them is to be thrown away.
 * `watched`: the caller sees for itself whether the files changed meanwhile.
 */
export async function readRowsInPieces(fs: TableFs, dir: string, onRows: (rows: Row[]) => void, options: { pieceBytes?: number; watched?: boolean } = {}): Promise<boolean> {
  const { pieceBytes = ROWS_PIECE_BYTES, watched = false } = options;
  if (!fs.readRange || !fs.stamp) return false;
  // Which value of an erased field stands is a whole read's to say; an erased row is only left out.
  const erased = new Erased((await readErased(fs, dir)).erased, { fields: [] });
  if (!erased.onlyRows) return false;
  const files = await rowsFilesOf(fs, dir);
  const before = watched ? "" : await stampsOf(fs, files);
  // The ids, not the rows: what's needed to see one again.
  const seen = new Set<string>();
  for (const file of files) {
    // A byte order mark is kept, as reading the whole file as text keeps it: the line it's on isn't a row.
    const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
    let rest = "";
    for (let at = 0; ; ) {
      const piece = await fs.readRange(file.path, at, pieceBytes);
      if (piece === null) return false;
      at += piece.length;
      const last = piece.length < pieceBytes;
      rest += decoder.decode(piece, { stream: !last });
      const end = last ? rest.length : rest.lastIndexOf("\n");
      if (end > 0) {
        const rows = rowsOf(rest.slice(0, end), seen);
        if (rows === null) return false;
        const kept = erased.none ? rows : rows.filter((r) => !erased.rows.has(r.id));
        if (kept.length > 0) onRows(kept);
      }
      if (last) break;
      if (end >= 0) rest = rest.slice(end + 1);
    }
  }
  if (watched) return true;
  const after = await stampsOf(fs, await rowsFilesOf(fs, dir));
  return before !== null && before === after;
}

/** What the rows files are now; null when one has gone. */
async function stampsOf(fs: TableFs, files: { path: string }[]): Promise<string | null> {
  const stamps: [string, string][] = [];
  for (const f of files) {
    const stamp = await fs.stamp!(f.path);
    if (stamp === null) return null;
    stamps.push([f.path, stamp]);
  }
  return JSON.stringify(stamps);
}

/** The rows some whole lines hold, or null when a line isn't a row, or repeats an id. */
function rowsOf(text: string, seen: Set<string>): Row[] | null {
  const rows: Row[] = [];
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    let row: Row;
    try {
      row = JSON.parse(line) as Row;
    } catch {
      return null;
    }
    if (row === null || typeof row !== "object" || Array.isArray(row)) return null;
    if (typeof row.id !== "string" || row.id.length === 0 || seen.has(row.id)) return null;
    seen.add(row.id);
    rows.push(row);
  }
  return rows;
}
