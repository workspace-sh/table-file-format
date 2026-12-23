// Every fixture in fixtures/, found by globbing, so adding one needs no
// change here. Each is a bundle (D37); its tables go into the demo's one
// map under `bundle/table` keys, and its manifest beside them.

import { parseCellsText, parseHeldText, parseRowsText, rowIdOfBodyFile, type BundleMeta, type CellFormula, type ParsedTable, type Row, type TableMeta, type TableSchema, type View } from "@workspace.sh/table-core";

type Json<T> = Record<string, T>;
const manifests = import.meta.glob<BundleMeta>("../../../fixtures/*.table/meta.json", { eager: true, import: "default" });
const schemas = import.meta.glob<TableSchema>("../../../fixtures/*.table/tables/*/schema.json", { eager: true, import: "default" });
const viewFiles = import.meta.glob<View[]>("../../../fixtures/*.table/tables/*/views.json", { eager: true, import: "default" });
// As text: an optional file may be malformed (schema-errors' is, on purpose), and a reader leaves such a one out rather than failing.
const metaTexts = import.meta.glob<string>("../../../fixtures/*.table/tables/*/meta.json", { eager: true, query: "?raw", import: "default" });
const metaFiles: Json<TableMeta> = Object.fromEntries(
  Object.entries(metaTexts).flatMap(([path, text]) => {
    try {
      return [[path, JSON.parse(text) as TableMeta]];
    } catch {
      return [];
    }
  }),
);
// A table's rows files in rows/ (D51), joined in their names' order.
const rowFiles = import.meta.glob<string>("../../../fixtures/*.table/tables/*/rows/*.ndjson", { eager: true, query: "?raw", import: "default" });
// Cells' own formulas and notes (D52, D57), in cells/ beside rows/, joined in their names' order.
const cellFiles = import.meta.glob<string>("../../../fixtures/*.table/tables/*/cells/*.ndjson", { eager: true, query: "?raw", import: "default" });
const bodyFiles = import.meta.glob<string>("../../../fixtures/*.table/tables/*/bodies/*.md", { eager: true, query: "?raw", import: "default" });
// Answers held for review (SPEC section 4, "Held entries"), shown by "To review".
const heldFiles = import.meta.glob<string>("../../../fixtures/*.table/tables/*/held.ndjson", { eager: true, query: "?raw", import: "default" });
// Attachments stay files (SPEC section 6): the demo only needs somewhere to show them from.
const attachmentFiles = import.meta.glob<string>("../../../fixtures/*.table/tables/*/attachments/*", { eager: true, query: "?url", import: "default" });

/** "../../../fixtures/crm.table/meta.json" → "crm" */
function bundleKeyOf(path: string): string {
  return /fixtures\/([^/]+)\.table\//.exec(path)![1]!;
}

/** "../../../fixtures/crm.table/tables/deals/schema.json" → "crm/deals" */
function tableKeyOf(path: string): string {
  const m = /fixtures\/([^/]+)\.table\/tables\/([^/]+)\//.exec(path)!;
  return `${m[1]}/${m[2]}`;
}

function byTableKey<T>(files: Json<T>): Record<string, T> {
  return Object.fromEntries(Object.entries(files).map(([path, value]) => [tableKeyOf(path), value]));
}

/** A fixture's rows, read as a reader reads them: a line that isn't a row (schema-errors has some, on purpose) is left out, not thrown on. */
function parseNdjson(raw: string): Row[] {
  return parseRowsText(raw, []);
}

const views = byTableKey(viewFiles);
const metas = byTableKey(metaFiles);
const rows: Record<string, string> = {};
for (const path of Object.keys(rowFiles).sort()) rows[tableKeyOf(path)] = (rows[tableKeyOf(path)] ?? "") + rowFiles[path]!;
const cellLines: Record<string, string> = {};
for (const path of Object.keys(cellFiles).sort()) cellLines[tableKeyOf(path)] = (cellLines[tableKeyOf(path)] ?? "") + cellFiles[path]!;
const cells: Record<string, CellFormula[]> = Object.fromEntries(Object.entries(cellLines).map(([key, raw]) => [key, parseCellsText(raw, [], [], "cells/0001.ndjson")]));
const held = Object.fromEntries(Object.entries(heldFiles).map(([path, raw]) => [tableKeyOf(path), parseHeldText(raw, [], [])]));
const bodies: Record<string, Record<string, string>> = {};
for (const [path, content] of Object.entries(bodyFiles)) {
  const id = rowIdOfBodyFile(path.split("/").pop()!);
  if (id === null) continue;
  (bodies[tableKeyOf(path)] ??= {})[id] = content;
}

/** Each fixture bundle's manifest, by the bundle's name. */
export const bundles: Record<string, BundleMeta> = Object.fromEntries(
  Object.entries(manifests)
    .map(([path, meta]) => [bundleKeyOf(path), meta] as const)
    .sort(([a], [b]) => a.localeCompare(b)),
);

/**
 * Every fixture table, keyed `bundle/table`. Relations name a table by
 * its name alone and resolve within its own bundle (D37); see bundles.ts.
 */
export const tables: Record<string, ParsedTable> = Object.fromEntries(
  Object.entries(byTableKey(schemas))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, schema]) => [
      key,
      {
        path: `fixtures/${key.replace("/", ".table/tables/")}`,
        schema,
        rows: parseNdjson(rows[key] ?? ""),
        views: views[key] ?? [],
        meta: metas[key] ?? {},
        ...(bodies[key] ? { bodies: bodies[key] } : {}),
        ...(cells[key]?.length ? { cells: cells[key] } : {}),
        ...(held[key]?.length ? { heldEntries: held[key] } : {}),
      },
    ]),
);

/** Each fixture table's attachments, by filename: a URL the demo can show them from. */
export const attachmentUrls: Record<string, Record<string, string>> = {};
for (const [path, url] of Object.entries(attachmentFiles)) {
  (attachmentUrls[tableKeyOf(path)] ??= {})[path.split("/").pop()!] = url;
}
