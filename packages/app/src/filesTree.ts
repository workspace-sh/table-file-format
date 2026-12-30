// The Files side of the sidebar, as plain data: each .table file (a
// bundle) as it is on disk, the folders and files the writer writes
// (core's bundleFiles) plus attachments, each with its kind and what
// opening it shows. The web, macOS and Linux each draw it; what's folded
// or opened is theirs to say, so it comes in as input.

import { bundleFiles, FIRST_ROWS_FILE, HISTORY_DIR, type BundleMeta, type ParsedTable } from "@workspace.sh/table-core";
import { isImageFile } from "@workspace.sh/table-ui/shared";

import { tableKeysIn, toBundle } from "./bundles.ts";

/** What a file of a `.table` is. */
export type BundleFileKind = "manifest" | "schema" | "rows" | "views" | "meta" | "history" | "body" | "attachment";

export interface FilesTreeFile {
  name: string;
  /** Its path inside `<bundle>.table/`: `tables/deals/rows/0001.ndjson`. */
  path: string;
  kind: BundleFileKind;
  /** Opening it shows its text as saving writes it, or an attachment's bytes. */
  opens: "text" | "attachment";
  /** What it holds, in a word: `6 rows`, `9 fields`, `4 views`. */
  note?: string;
}

export interface FilesTreeDir {
  name: string;
  /** Its path inside `<bundle>.table/`, without a trailing slash: `tables/deals`. */
  path: string;
  /** Whether its entries are listed. */
  open: boolean;
  /** How many files it holds, for `bodies/` and `attachments/`, which start folded. */
  count?: number;
  /** The table it's part of, as a `bundle/table` key, for anything under `tables/<name>/`. */
  tableKey?: string;
  files: FilesTreeFile[];
  dirs: FilesTreeDir[];
}

export interface FilesTreeBundle {
  bundle: string;
  /** The folder's name: `crm.table/`. */
  name: string;
  folded: boolean;
  /** Its top folder: meta.json and tables/. */
  root: FilesTreeDir;
}

export interface FilesTreeOptions {
  /** Bundles folded away. */
  folded?: Iterable<string>;
  /** The table on screen: its folder starts open, other tables' folded. */
  activeTable?: string;
  /**
   * Folders the viewer opened or closed, by `bundle/path`
   * (`crm/tables/deals/bodies`); the rest follow the defaults above.
   */
  opened?: Record<string, boolean>;
  /** A table's attachment file names, by its `bundle/table` key. */
  attachmentsOf?: (tableKey: string) => string[];
  /**
   * Whether a table has an edit history (`history/`, SPEC section
   * 14) where the app keeps it: in its folder, or in the app's store. One
   * a table holds itself (it came from an archive) is listed without this.
   */
  hasHistory?: (tableKey: string) => boolean;
}

export function filesTree(
  tables: Record<string, ParsedTable>,
  bundles: Record<string, BundleMeta>,
  options: FilesTreeOptions = {},
): FilesTreeBundle[] {
  const folded = new Set(options.folded ?? []);
  const opened = options.opened ?? {};
  return Object.keys(bundles).map((bundle) => {
    const paths = bundleFiles(toBundle(tables, bundles, bundle)).map((f) => f.path);
    for (const key of tableKeysIn(tables, bundles, bundle)) {
      const name = key.slice(bundle.length + 1);
      const history = `tables/${name}/${HISTORY_DIR}/`;
      if (options.hasHistory?.(key) && !paths.some((p) => p.startsWith(history))) paths.push(`${history}${FIRST_ROWS_FILE}`);
      for (const file of options.attachmentsOf?.(key) ?? []) paths.push(`tables/${name}/attachments/${file}`);
    }
    const root: FilesTreeDir = { name: "", path: "", open: true, files: [], dirs: [] };
    for (const path of paths) {
      const parts = path.split("/");
      let dir = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const at = parts.slice(0, i + 1).join("/");
        let next = dir.dirs.find((d) => d.path === at);
        if (!next) {
          next = { name: parts[i]!, path: at, open: false, files: [], dirs: [] };
          if (parts[0] === "tables" && i >= 1) next.tableKey = `${bundle}/${parts[1]}`;
          next.open = opened[`${bundle}/${at}`] ?? openByDefault(next, bundle, options.activeTable);
          dir.dirs.push(next);
        }
        dir = next;
      }
      const kind = fileKind(path);
      const table = dir.tableKey ? tables[dir.tableKey] : undefined;
      const note = table ? noteFor(kind, table, parts[parts.length - 1]!) : undefined;
      dir.files.push({
        name: parts[parts.length - 1]!,
        path,
        kind,
        opens: kind === "attachment" ? "attachment" : "text",
        ...(note ? { note } : {}),
      });
    }
    countFiles(root);
    return { bundle, name: `${bundle}.table/`, folded: folded.has(bundle), root };
  });
}

/** What a path inside a `.table` is, by where the writer puts it. */
export function fileKind(path: string): BundleFileKind {
  if (path === "meta.json") return "manifest";
  if (/^tables\/[^/]+\/attachments\//.test(path)) return "attachment";
  if (/^tables\/[^/]+\/bodies\//.test(path)) return "body";
  if (path.endsWith("/schema.json")) return "schema";
  if (/^tables\/[^/]+\/(rows\/\d{4,}[a-z]*\.ndjson|rows\.ndjson)$/.test(path)) return "rows";
  if (path.endsWith("/views.json")) return "views";
  if (/^tables\/[^/]+\/history\/\d{4,}[a-z]*\.ndjson$/.test(path)) return "history";
  return "meta";
}

/** An attachment's table (`bundle/table`) and file name, or null for any other file. */
export function attachmentAt(bundle: string, path: string): { tableKey: string; name: string } | null {
  const m = /^tables\/([^/]+)\/attachments\/(.+)$/.exec(path);
  return m ? { tableKey: `${bundle}/${m[1]}`, name: m[2]! } : null;
}

/** The table (`bundle/table`) whose history a file is of, or null for any other file. */
export function historyAt(bundle: string, path: string): { tableKey: string } | null {
  const m = /^tables\/([^/]+)\/history\/\d{4,}[a-z]*\.ndjson$/.exec(path);
  return m ? { tableKey: `${bundle}/${m[1]}` } : null;
}

/**
 * A file's text as saving writes it, or undefined when there's no such
 * text file. A table's history is the app's to give (`historyOf`, by
 * `bundle/table`), from where it keeps it; without that, what the table
 * holds itself.
 */
export function fileText(
  tables: Record<string, ParsedTable>,
  bundles: Record<string, BundleMeta>,
  bundle: string,
  path: string,
  historyOf?: (tableKey: string) => string | undefined,
): string | undefined {
  const history = historyAt(bundle, path);
  const kept = history ? historyOf?.(history.tableKey) : undefined;
  return kept || bundleFiles(toBundle(tables, bundles, bundle)).find((f) => f.path === path)?.content;
}

/** One line of the tree, for a UI that draws it as a flat list (GTK's ListBox). */
export type FilesTreeEntry =
  | { kind: "bundle"; bundle: FilesTreeBundle }
  | { kind: "dir"; bundle: string; dir: FilesTreeDir; depth: number }
  | { kind: "file"; bundle: string; file: FilesTreeFile; depth: number };

/** What's showing: folded bundles and closed folders list nothing under them. */
export function flattenFilesTree(tree: FilesTreeBundle[]): FilesTreeEntry[] {
  const entries = (bundle: string, dir: FilesTreeDir, depth: number): FilesTreeEntry[] => [
    ...dir.files.map((file): FilesTreeEntry => ({ kind: "file", bundle, file, depth })),
    ...dir.dirs.flatMap((d): FilesTreeEntry[] => [
      { kind: "dir", bundle, dir: d, depth },
      ...(d.open ? entries(bundle, d, depth + 1) : []),
    ]),
  ];
  return tree.flatMap((b): FilesTreeEntry[] => [{ kind: "bundle", bundle: b }, ...(b.folded ? [] : entries(b.bundle, b.root, 1))]);
}

// bodies/ and attachments/ always start folded, and a table's folder is
// open only when it's the table on screen: the tree opens on what you're
// looking at.
function openByDefault(dir: FilesTreeDir, bundle: string, activeTable: string | undefined): boolean {
  if (dir.name === "bodies" || dir.name === "attachments") return false;
  if (dir.path.startsWith("tables/") && dir.path.split("/").length === 2) return `${bundle}/${dir.name}` === activeTable;
  return true;
}

function noteFor(kind: BundleFileKind, table: ParsedTable, name: string): string | undefined {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  if (kind === "rows") {
    // One of several rows files (D51): the rows it was read with; the only one: the table's.
    const files = table.rowFiles ?? [];
    const read = files.length > 1 ? files.find((f) => f.name === name) : undefined;
    if (read) return plural(read.ids.length, "row");
    return files.length > 1 ? undefined : plural(table.indexed ? table.indexed.count : table.rows.length, "row");
  }
  if (kind === "schema") return plural(table.schema.fields.length, "field");
  if (kind === "views") return plural(table.views.length, "view");
  return undefined;
}

function countFiles(dir: FilesTreeDir): void {
  if (dir.name === "bodies" || dir.name === "attachments") dir.count = dir.files.length;
  dir.dirs.forEach(countFiles);
}

/** What an attachment's file view shows: the image, or a note saying why not. */
export type AttachmentShown = { image: string } | { note: string };

/**
 * `url`: where the app found the file; undefined when it didn't.
 * `canDraw`: which file names the app can draw as an image; table-ui's
 * isImageFile (what a browser draws) unless the platform draws more (the
 * Mac's NSImage also reads HEIC and TIFF).
 */
export function attachmentShown(
  name: string,
  url: string | undefined,
  canDraw: (name: string) => boolean = isImageFile,
): AttachmentShown {
  if (!url) return { note: "Not found." };
  return canDraw(name) ? { image: url } : { note: "Not an image, so there's nothing to preview." };
}

/**
 * The tree as plain nodes, for a file browser that knows nothing of .table
 * files (@workspace.sh/file-browser takes this shape): each bundle a
 * top-level folder, its files and folders inside. A file's id is
 * `bundle` and `path` joined by a NUL, which `fileOfNode` reads back.
 */
export interface FilesNode {
  id: string;
  name: string;
  children?: FilesNode[];
  note?: string;
  open?: boolean;
  opens?: "text" | "image" | "none";
}

export function filesNodes(tree: FilesTreeBundle[], isImage: (name: string) => boolean = isImageFile): FilesNode[] {
  const dir = (bundle: string, d: FilesTreeDir): FilesNode[] => [
    ...d.files.map(
      (f): FilesNode => ({
        id: `${bundle}\u0000${f.path}`,
        name: f.name,
        ...(f.note ? { note: f.note } : {}),
        opens: f.opens === "attachment" ? (isImage(f.name) ? "image" : "none") : "text",
      }),
    ),
    ...d.dirs.map(
      (sub): FilesNode => ({
        id: `${bundle}\u0000${sub.path}/`,
        name: sub.name,
        open: sub.open,
        ...(sub.count !== undefined ? { note: String(sub.count) } : {}),
        children: dir(bundle, sub),
      }),
    ),
  ];
  return tree.map((b) => ({ id: `${b.bundle}\u0000`, name: b.name, open: !b.folded, children: dir(b.bundle, b.root) }));
}

/** A node id from `filesNodes` back to its bundle and path. */
export function fileOfNode(id: string): { bundle: string; path: string } {
  const at = id.indexOf("\u0000");
  return { bundle: id.slice(0, at), path: id.slice(at + 1) };
}

