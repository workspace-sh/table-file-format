// What an embed last drew, kept so that it's drawn at once the next time, and
// read without the rest of its table. A preview is only to look at: it's never
// edited, and it's thrown away when what it came from has changed. It holds
// what the embed shows and nothing else, so a column the view doesn't show
// isn't in it, nor a row past the embed's count.

import { addressedView, enumOptions, isTableName, rowIdOfBodyFile, topRows, topRowsOfAll, type Field, type Row, type RowGroup, type TableSchema, type TopRows, type View } from "@workspace.sh/table-core";
import { joinPath, readRowsInPieces, readTable, type TableFs } from "@workspace.sh/table-core/io";
import { relationLabelField } from "@workspace.sh/table-ui/shared";

import { INDEXED_FROM } from "./indexed.ts";

/** The format of what's stored: a preview of another is made again. */
const FORMAT = 1;

/** What a linked row is shown by, for the rows linked to: the table's one field that names them. */
export interface PreviewLinked {
  schema: TableSchema;
  rows: Row[];
}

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
  /** A grouped view's groups that its rows are in, each with its whole count. */
  groups?: RowGroup[];
  totals: Record<string, number | undefined>;
  /** Which of `rows` have a page. */
  pages: string[];
  /** The tables its linked rows are in, by name. */
  linked: Record<string, PreviewLinked>;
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
  /** How many rows, as the link says (`rows=`). */
  rows?: number;
  /**
   * For a link that doesn't say how many: the tallest the embed is, in
   * pixels. The preview holds as many rows as could show in that height
   * (rowsFilling), as the embed draws no more before it scrolls.
   */
  fills?: number;
}

const keyOf = ({ dir, viewId, rows, fills }: PreviewOf): string => JSON.stringify(fills === undefined ? [dir, viewId ?? null, rows ?? null] : [dir, viewId ?? null, null, fills]);

/** The shortest a row is drawn, a table's or a list's, whatever its view says: a floor for rowsFilling. */
const SHORTEST_ROW = 24;

/**
 * How many rows can show at once in `height` pixels of a view: as if every
 * row were as short as a row of the view can be (its own heights, and no
 * more than SHORTEST_ROW), and one more for a row cut at the foot.
 */
export function rowsFilling(view: Pick<View, "rowHeight" | "rowHeights">, height: number): number {
  const shortest = Math.max(8, Math.min(SHORTEST_ROW, view.rowHeight ?? SHORTEST_ROW, ...Object.values(view.rowHeights ?? {})));
  return Math.ceil(height / shortest) + 1;
}

/**
 * What the files a preview is made from are now, the table's own and those of
 * the tables it's linked to, or null when the file system can't say. Any
 * change to one of them makes it another.
 */
export async function previewStamp(fs: TableFs, dir: string, linked: readonly string[] = []): Promise<string | null> {
  if (!fs.stamp) return null;
  const linkedDirs = await Promise.all(linked.map((name) => linkedDir(fs, dir, name)));
  // Where each linked table was found is part of it: a table of that name added to the bundle, or beside it, is another.
  return JSON.stringify([await tableStamp(fs, dir), ...(await Promise.all(linkedDirs.map(async (d) => (d === null ? null : [d, await tableStamp(fs, d)]))))]);
}

/** Another table of the same bundle. */
const besideIt = (dir: string, name: string): string => joinPath(dir.slice(0, dir.lastIndexOf("/")), name);

/**
 * Where the table a relation names is, as the app finds it (SPEC section 2,
 * "relation"; bundles.ts' relatedTables): in the same bundle first; then in
 * the `.table` of that name beside the bundle, its table of that name or its
 * only table. That file is read as a folder, as the app reads it; null when
 * there's none, and the table is read whole, which says so.
 */
async function linkedDir(fs: TableFs, dir: string, name: string): Promise<string | null> {
  if (!isTableName(name)) return null;
  const own = besideIt(dir, name);
  if ((await fs.stamp!(joinPath(own, "schema.json"))) !== null) return own;
  const tables = dir.slice(0, dir.lastIndexOf("/"));
  const bundle = tables.slice(0, tables.lastIndexOf("/"));
  const other = joinPath(bundle.slice(0, bundle.lastIndexOf("/")), `${name}.table`);
  const named = joinPath(other, "tables", name);
  if ((await fs.stamp!(joinPath(named, "schema.json"))) !== null) return named;
  const held = ((await fs.list(joinPath(other, "tables"))) ?? []).filter((e) => e.directory);
  return held.length === 1 ? joinPath(other, "tables", held[0]!.name) : null;
}

async function tableStamp(fs: TableFs, dir: string): Promise<[string, string | null][]> {
  const folders = ["rows", "cells"].map(async (folder) =>
    ((await fs.list(joinPath(dir, folder))) ?? [])
      .filter((e) => !e.directory)
      .map((e) => `${folder}/${e.name}`)
      .sort(),
  );
  const names = ["schema.json", "views.json", "meta.json", "rows.ndjson", ...(await Promise.all(folders)).flat()];
  return Promise.all(names.map(async (name): Promise<[string, string | null]> => [name, await fs.stamp!(joinPath(dir, name))]));
}

/** The preview kept, when what it came from hasn't changed since; null otherwise, and it's removed. */
export async function keptPreview(fs: TableFs, store: PreviewStore, of: PreviewOf): Promise<EmbedPreview | null> {
  const key = keyOf(of);
  const text = await store.get(key).catch(() => null);
  if (text === null) return null;
  const kept = parsed(text);
  if (kept && kept.stamp === (await previewStamp(fs, of.dir, Object.keys(kept.linked))) && same(kept.pages, await pagesAmong(fs, of.dir, kept.rows))) return kept;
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
  const table = await readTable(fs, of.dir, { rows: "later", pages: "none" });
  if (table.diagnostics && table.diagnostics.length > 0) return null;
  const view = of.viewId === undefined ? table.views[0] : addressedView(table.views, of.viewId);
  // A cell's own formula or note is drawn with the cell, and isn't in a preview.
  if (!view || !drawnAlone(table.schema, view) || (table.cells && table.cells.length > 0)) return null;
  const n = of.rows ?? (of.fills !== undefined ? rowsFilling(view, of.fills) : undefined);
  if (n === undefined) return null;
  const reader = topRows(table, view, n);
  let top: TopRows | null;
  if (reader) {
    if (!(await readRowsInPieces(fs, of.dir, (rows) => reader.add(rows), { watched: true }))) return null;
    top = reader.done();
  } else {
    // Its formulas read other rows: worked out over the whole table, once, as reading it whole would, for a table
    // that's read whole anyway. One read through an index stays so.
    const all: Row[] = [];
    let tooMany = false;
    const keep = (rows: Row[]) => {
      if (tooMany || all.length + rows.length >= INDEXED_FROM) tooMany = true;
      else for (const row of rows) all.push(row);
    };
    if (!(await readRowsInPieces(fs, of.dir, keep, { watched: true })) || tooMany) return null;
    top = topRowsOfAll(table, view, n, all);
  }
  if (!top) return null;
  const shown = cut(table.schema, view, top);
  const needed = linkedIds(shown.schema, shown.rows);
  const names = [...needed.keys()];
  const whole = names.length === 0 ? stamp : await previewStamp(fs, of.dir, names);
  // Changed while it was made: what it holds is neither the old table nor the new one.
  if (whole === null || JSON.stringify([JSON.parse(whole)[0]]) !== stamp) return null;
  const linked: Record<string, PreviewLinked> = {};
  for (const [name, ids] of needed) {
    const at = await linkedDir(fs, of.dir, name);
    const of1 = at === null ? null : await readLinked(fs, at, ids);
    if (of1 === null) return null;
    linked[name] = of1;
  }
  const pages = await pagesAmong(fs, of.dir, top.rows);
  if ((await previewStamp(fs, of.dir, names)) !== whole) return null;
  const preview: EmbedPreview = { format: FORMAT, stamp: whole, ...shown, count: top.count, pages, linked };
  await store.set(keyOf(of), JSON.stringify(preview)).catch(() => {});
  return preview;
}

/** Whether a view can be drawn from its own rows and fields: nothing it shows is read from a field it doesn't. */
export function drawnAlone(schema: TableSchema, view: View): boolean {
  if (view.layout !== "table" && view.layout !== "list") return false;
  if (view.coordinates || view.merged?.length) return false;
  const shown = new Set(shownFields(schema, view));
  if (schema.fields.some((f) => shown.has(f.name) && f.attachment)) return false;
  return (view.colors ?? []).every((rule) => rule.filter.every((f) => shown.has(f.field)));
}

const shownFields = (schema: TableSchema, view: View): string[] => view.fields ?? schema.fields.map((f) => f.name);

/** The view, the schema and the rows, of the fields the view shows. */
function cut(schema: TableSchema, view: View, top: TopRows): Pick<EmbedPreview, "view" | "schema" | "rows" | "totals" | "groups"> {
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
      ...(view.group ? { group: { field: view.group.field } } : {}),
    },
    schema: { fields: [...schema.fields.filter((f) => shown.has(f.name)).map(asDrawn), ...headed(schema, view, shown, top.groups)] },
    ...(top.groups ? { groups: top.groups } : {}),
    // A total of a column that isn't shown says something of it.
    totals: only(top.totals)!,
    rows: top.rows.map((row) => Object.fromEntries([["id", row.id], ...names.filter((n) => row[n] !== undefined).map((n) => [n, row[n]] as const)]) as Row),
  };
}

/**
 * The field a view groups by, when it isn't a column: what its groups' headings
 * say, its title and the labels of the choices they are, and nothing else of it.
 */
function headed(schema: TableSchema, view: View, shown: Set<string>, groups: RowGroup[] | undefined): Field[] {
  const by = view.group?.field;
  const field = by === undefined || shown.has(by) ? undefined : schema.fields.find((f) => f.name === by);
  if (!field) return [];
  const keys = new Set((groups ?? []).map((g) => g.key));
  const choices = enumOptions(field).filter((o) => keys.has(o.value));
  return [{ ...(field.id !== undefined ? { id: field.id } : {}), name: field.name, type: field.type, ...(field.title !== undefined ? { title: field.title } : {}), ...(choices.length > 0 ? { categories: choices } : {}) }];
}

/** A field as it's drawn: a computed one's values are in the rows, so its formula isn't needed. */
function asDrawn(field: Field): Field {
  const { computed: _computed, ...drawn } = field;
  return drawn;
}

/** The rows linked to by the fields shown, by the table they're in. */
function linkedIds(schema: TableSchema, rows: Row[]): Map<string, Set<string>> {
  const needed = new Map<string, Set<string>>();
  for (const { name, relation } of schema.fields) {
    if (!relation) continue;
    const ids = needed.get(relation.table) ?? new Set<string>();
    needed.set(relation.table, ids);
    for (const row of rows) for (const v of [row[name]].flat()) if (v !== undefined && v !== null && v !== "") ids.add(String(v));
  }
  return needed;
}

/** What names the rows `ids` of the linked table at `dir` (linkedDir); null when it can't be read in pieces. */
async function readLinked(fs: TableFs, dir: string, ids: Set<string>): Promise<PreviewLinked | null> {
  const { schema, diagnostics } = await readTable(fs, dir, { rows: "later", pages: "none" });
  if (diagnostics && diagnostics.length > 0) return null;
  const label = relationLabelField(schema);
  const rows: Row[] = [];
  const take = (more: Row[]) => {
    for (const row of more) if (ids.has(row.id)) rows.push(label === undefined || row[label] === undefined ? { id: row.id } : { id: row.id, [label]: row[label] });
  };
  if (!(await readRowsInPieces(fs, dir, take, { watched: true }))) return null;
  return { schema: { fields: schema.fields.filter((f) => f.name === label).map(asDrawn), ...(schema.primaryKey && label !== undefined ? { primaryKey: [label] } : {}) }, rows };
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
    return p.format === FORMAT && typeof p.stamp === "string" && Array.isArray(p.rows) && Array.isArray(p.pages) && typeof p.count === "number" && typeof p.linked === "object" && p.linked !== null && Object.keys(p.linked).every(isTableName) ? p : null;
  } catch {
    return null;
  }
}
