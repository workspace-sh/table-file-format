// What a document's link to a `.table` is drawn from before the table is
// read: its preview (embedPreview.ts), when it has one or one is worth making.

import { archiveFs, isTableName, parseAddress, formatAddress, type ParsedTable, type Row, type ViewRows } from "@workspace.sh/table-core";
import { joinPath, type TableFs } from "@workspace.sh/table-core/io";

import { embedSize, locateEmbed, type EmbedReading, type EmbedSize, type EmbedTarget } from "./embed.ts";
import { keptPreview, makePreview, type EmbedPreview, type PreviewStore } from "./embedPreview.ts";
import { settled } from "./heldFiles.ts";

export interface EmbedPreviewed {
  preview: EmbedPreview;
  /** The `.table`'s path, for opening it and for hearing of changes to it. */
  path: string;
  tableName: string;
  size: EmbedSize;
}

/**
 * The preview of what `target` names. Null when there is none to draw from,
 * and the embed is read (readEmbedWith): a table a preview can't promise to
 * draw as it is, or a link that doesn't say how many rows (`rows=`) from a
 * host that doesn't say how tall an embed is (`fills`: then the preview
 * holds as many rows as could show in that height).
 * A single-file `.table` is read where it is (archiveFs), never unpacked for this.
 */
export async function readEmbedPreview(fs: TableFs, target: EmbedTarget, reading: Pick<EmbedReading, "real" | "openFile">, store: PreviewStore, fills?: number): Promise<EmbedPreviewed | null> {
  const asked = parseAddress(target.address);
  const size = asked ? embedSize(asked) : {};
  if (size.rows === undefined && fills === undefined) return null;
  const at = await locateEmbed(fs, target, reading);
  if ("kind" in at) return null;
  const { parsed, path } = at;
  // After any write of it another view has under way.
  await settled(path);
  // A single file is read where it is, as the folder it holds: its directory, and then only the entries the preview reads.
  const files = at.file ? await archiveFs(fs, path) : fs;
  if (files === null) return null;
  const tables = joinPath(path, "tables");
  const tableName = parsed.tableName ?? (await onlyTable(files, tables));
  if (tableName === undefined || !isTableName(tableName)) return null;
  const of = { dir: joinPath(tables, tableName), ...(parsed.viewId !== undefined ? { viewId: parsed.viewId } : {}), ...(size.rows !== undefined ? { rows: size.rows } : { fills: fills! }) };
  const preview = (await keptPreview(files, store, of)) ?? (await makePreview(files, store, of));
  return preview && { preview, path, tableName, size };
}

async function onlyTable(fs: TableFs, tables: string): Promise<string | undefined> {
  const names = ((await fs.list(tables)) ?? []).filter((e) => e.directory && isTableName(e.name));
  return names.length === 1 ? names[0]!.name : undefined;
}

/** A preview's rows as a view reads them: the ones it holds, of as many as the view shows. */
export function previewRows({ rows, count, totals, stamp, groups }: EmbedPreview): ViewRows {
  const held = (start: number, end: number): Row[] => rows.slice(Math.max(0, start), Math.max(0, end));
  return {
    count,
    inView: count,
    version: stamp,
    rows: held,
    peek: held,
    ids: (start, end) => held(start, end).map((r) => r.id),
    placeOf: (id) => rows.findIndex((r) => r.id === id),
    row: (id) => rows.find((r) => r.id === id),
    totals: () => totals,
    groups: () => groups ?? [],
  };
}

/** The tables a preview's linked rows are in, as a view is given them. */
export function previewLinked({ linked }: EmbedPreview): Record<string, ParsedTable> {
  return Object.fromEntries(Object.entries(linked).map(([name, { schema, rows }]) => [name, { path: "", meta: {}, views: [], schema, rows }]));
}

/** A linked row chosen in a preview, as its file's address (linkedRowAddress). */
export function previewLinkAddress(path: string, address: string): string | null {
  const to = parseAddress(address);
  return to?.rowId === undefined ? null : formatAddress({ tablePath: path, tableName: to.tablePath, rowId: to.rowId });
}
