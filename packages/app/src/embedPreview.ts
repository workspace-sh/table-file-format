// What an embed last drew, kept so that it's drawn at once the next time, and
// read without the rest of its table. A preview is only to look at: it's never
// edited, and it's thrown away when what it came from has changed. It holds
// what the embed shows and nothing else, so a column the view doesn't show
// isn't in it, nor a row past the embed's count.

import { addressedView, rowIdOfBodyFile, topRows, type Field, type Row, type TableSchema, type TopRows, type View } from "@workspace.sh/table-core";
import { joinPath, readRowsInPieces, readTable, type TableFs } from "@workspace.sh/table-core/io";

/** The format of what's stored: a preview of another is made again. */
const FORMAT = 1;

export interface EmbedPreview {
  format: typeof FORMAT;
  /** What the table's files were when it was made (previewStamp). */
  stamp: string;
  /** The view as drawn: its fields and sizes, without the filters, sorts and hidden rows its rows already answer. */
  view: View;
  /** The fields drawn, with nothing of how a computed one is worked out. */
  schema: TableSchema;
  rows: Row[];
  /** How many rows the view shows. */
  count: number;
  totals: Record<string, number | undefined>;
  /** Which of `rows` have a page. */
  pages: string[];
}

/** Where a host keeps previews: in its own cache, where nothing else reads them and nothing syncs. */
export interface PreviewStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Which preview of a table: its directory, its view, and how many rows. */
export interface PreviewOf {
  /** `<bundle>/tables/<name>` */
  dir: string;
  /** The view by id or name; the table's first when absent. */
  viewId?: string;
  rows: number;
}

const keyOf = ({ dir, viewId, rows }: PreviewOf): string => JSON.stringify([dir, viewId ?? null, rows]);

/**
 * What the files a preview is made from are now, or null when the file system
 * can't say. Any change to one of them makes it another.
 */
export async function previewStamp(fs: TableFs, dir: string): Promise<string | null> {
  if (!fs.stamp) return null;
  const parts: [string, string | null][] = [];
  for (const name of ["schema.json", "views.json", "meta.json", "rows.ndjson"]) parts.push([name, await fs.stamp(joinPath(dir, name))]);
  for (const folder of ["rows", "cells"]) {
    const names = ((await fs.list(joinPath(dir, folder))) ?? []).filter((e) => !e.directory).map((e) => e.name).sort();
    for (const name of names) parts.push([`${folder}/${name}`, await fs.stamp(joinPath(dir, folder, name))]);
  }
  return JSON.stringify(parts);
}

/** The preview kept, when what it came from hasn't changed since; null otherwise, and it's removed. */
export async function keptPreview(fs: TableFs, store: PreviewStore, of: PreviewOf): Promise<EmbedPreview | null> {
  const key = keyOf(of);
  const text = await store.get(key).catch(() => null);
  if (text === null) return null;
  const kept = parsed(text);
  if (kept && kept.stamp === (await previewStamp(fs, of.dir)) && same(kept.pages, await pagesAmong(fs, of.dir, kept.rows))) return kept;
  await store.remove(key).catch(() => {});
  return null;
}

/**
 * Makes a preview by reading the table's rows in pieces, and keeps it. Null
 * when it can't promise what the whole table would show (topRows,
 * readRowsInPieces, drawnAlone), and the embed is read as ever.
 */
export async function makePreview(fs: TableFs, store: PreviewStore, of: PreviewOf): Promise<EmbedPreview | null> {
  const stamp = await previewStamp(fs, of.dir);
  if (stamp === null) return null;
  const table = await readTable(fs, of.dir, { rows: "later" });
  if (table.diagnostics && table.diagnostics.length > 0) return null;
  const view = of.viewId === undefined ? table.views[0] : addressedView(table.views, of.viewId);
  // A cell's own formula or note is drawn with the cell, and isn't in a preview.
  if (!view || !drawnAlone(table.schema, view) || (table.cells && table.cells.length > 0)) return null;
  const reader = topRows(table, view, of.rows);
  if (!reader) return null;
  if (!(await readRowsInPieces(fs, of.dir, (rows) => reader.add(rows)))) return null;
  const top = reader.done();
  // Changed while it was made: what it holds is neither the old table nor the new one.
  if ((await previewStamp(fs, of.dir)) !== stamp) return null;
  const preview: EmbedPreview = { format: FORMAT, stamp, ...cut(table.schema, view, top), count: top.count, pages: await pagesAmong(fs, of.dir, top.rows) };
  await store.set(keyOf(of), JSON.stringify(preview)).catch(() => {});
  return preview;
}

/** Whether a view can be drawn from its own rows and fields: nothing it shows is read from a field it doesn't, or from another table. */
export function drawnAlone(schema: TableSchema, view: View): boolean {
  if (view.layout !== "table" && view.layout !== "list") return false;
  if (view.coordinates || view.merged?.length) return false;
  const shown = new Set(shownFields(schema, view));
  if (schema.fields.some((f) => shown.has(f.name) && (f.relation || f.attachment))) return false;
  return (view.colors ?? []).every((rule) => rule.filter.every((f) => shown.has(f.field)));
}

const shownFields = (schema: TableSchema, view: View): string[] => view.fields ?? schema.fields.map((f) => f.name);

/** The view, the schema and the rows, of the fields the view shows. */
function cut(schema: TableSchema, view: View, top: TopRows): Pick<EmbedPreview, "view" | "schema" | "rows" | "totals"> {
  const names = shownFields(schema, view);
  const shown = new Set(names);
  const only = <T>(of: Record<string, T> | undefined): Record<string, T> | undefined => of && Object.fromEntries(Object.entries(of).filter(([name]) => shown.has(name)));
  const ids = new Set(top.rows.map((r) => r.id));
  const columnWidths = only(view.columnWidths);
  const totals = only(view.totals);
  const heights = view.rowHeights && Object.fromEntries(Object.entries(view.rowHeights).filter(([id]) => ids.has(id)));
  return {
    // Named one by one, so a part of a view added later isn't kept until it's known not to say more than is shown.
    view: {
      id: view.id,
      name: view.name,
      layout: view.layout,
      fields: names,
      ...(view.rowHeight !== undefined ? { rowHeight: view.rowHeight } : {}),
      ...(view.frozen ? { frozen: view.frozen } : {}),
      ...(view.colors ? { colors: view.colors.filter((rule) => rule.field === undefined || shown.has(rule.field)) } : {}),
      ...(columnWidths ? { columnWidths } : {}), ...(totals ? { totals } : {}), ...(heights ? { rowHeights: heights } : {}),
    },
    schema: { fields: schema.fields.filter((f) => shown.has(f.name)).map(asDrawn) },
    // A total of a column that isn't shown says something of it.
    totals: only(top.totals)!,
    rows: top.rows.map((row) => Object.fromEntries([["id", row.id], ...names.filter((n) => row[n] !== undefined).map((n) => [n, row[n]] as const)]) as Row),
  };
}

/** A field as it's drawn: a computed one's values are in the rows, so its formula isn't needed. */
function asDrawn(field: Field): Field {
  const { computed: _computed, ...drawn } = field;
  return drawn;
}

async function pagesAmong(fs: TableFs, dir: string, rows: Row[]): Promise<string[]> {
  const ids = new Set(rows.map((r) => r.id));
  const pages: string[] = [];
  for (const entry of (await fs.list(joinPath(dir, "bodies"))) ?? []) {
    const id = entry.directory ? null : rowIdOfBodyFile(entry.name);
    if (id !== null && ids.has(id)) pages.push(id);
  }
  return pages.sort();
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

function parsed(text: string): EmbedPreview | null {
  try {
    const p = JSON.parse(text) as EmbedPreview;
    return p.format === FORMAT && typeof p.stamp === "string" && Array.isArray(p.rows) && Array.isArray(p.pages) && typeof p.count === "number" ? p : null;
  } catch {
    return null;
  }
}
