// What a document's link to a `.table` is drawn from before the table is
// read: its preview (embedPreview.ts), when it has one or one is worth making.

import { isTableName, parseAddress, formatAddress, type ParsedTable, type Row, type ViewRows } from "@workspace.sh/table-core";
import { joinPath, type TableFs } from "@workspace.sh/table-core/io";

import { embedSize, locateEmbed, type EmbedReading, type EmbedSize, type EmbedTarget } from "./embed.ts";
import { keptPreview, makePreview, type EmbedPreview, type PreviewStore } from "./embedPreview.ts";
import { settled } from "./heldFiles.ts";

/**
 * How many bytes of rows a table has before a preview of it is made. Below
 * it, reading the table whole is as fast (docs/BENCHMARKING.md), and that is
 * what an embed does.
 */
export const PREVIEWED_FROM = 512 * 1024;

export interface EmbedPreviewed {
  preview: EmbedPreview;
  /** The `.table`'s path, for opening it and for hearing of changes to it. */
  path: string;
  tableName: string;
  size: EmbedSize;
}

/**
 * The preview of what `target` names. Null when there is none to draw from,
 * and the embed is read (readEmbedWith): a link that doesn't ask for so many
 * rows and no more (`rows=` with `rest=more`), a small table, a single file,
 * or a table a preview can't promise to draw as it is.
 */
export async function readEmbedPreview(fs: TableFs, target: EmbedTarget, reading: Pick<EmbedReading, "real">, store: PreviewStore, from: number = PREVIEWED_FROM): Promise<EmbedPreviewed | null> {
  const asked = parseAddress(target.address);
  const size = asked ? embedSize(asked) : {};
  if (size.rest !== "more" || size.rows === undefined) return null;
  const at = await locateEmbed(fs, target, reading);
  if ("kind" in at || at.file) return null;
  const { parsed, path } = at;
  // After any write of it another view has under way.
  await settled(path);
  const tables = joinPath(path, "tables");
  const tableName = parsed.tableName ?? (await onlyTable(fs, tables));
  if (tableName === undefined || !isTableName(tableName)) return null;
  const of = { dir: joinPath(tables, tableName), ...(parsed.viewId !== undefined ? { viewId: parsed.viewId } : {}), rows: size.rows };
  const preview = (await keptPreview(fs, store, of)) ?? ((await rowsBytes(fs, of.dir)) >= from ? await makePreview(fs, store, of) : null);
  return preview && { preview, path, tableName, size };
}

async function onlyTable(fs: TableFs, tables: string): Promise<string | undefined> {
  const names = ((await fs.list(tables)) ?? []).filter((e) => e.directory && isTableName(e.name));
  return names.length === 1 ? names[0]!.name : undefined;
}

async function rowsBytes(fs: TableFs, dir: string): Promise<number> {
  if (!fs.size) return 0;
  let bytes = 0;
  for (const e of (await fs.list(joinPath(dir, "rows"))) ?? []) if (!e.directory) bytes += (await fs.size(joinPath(dir, "rows", e.name))) ?? 0;
  return bytes;
}

/** A preview's rows as a view reads them: the ones it holds, of as many as the view shows. */
export function previewRows({ rows, count, totals, stamp }: EmbedPreview): ViewRows {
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
    groups: () => [],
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
