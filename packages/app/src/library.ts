// Opening `.table` folders into what an app holds, over any file system
// (core's `TableFs`): every table by its `bundle/table` key, each bundle's
// manifest, where it came from and what was wrong reading it; and writing
// a bundle back. No Node here: a React Native app passes its own TableFs.
// `./node` runs the same over node:fs.

import { joinPath, readBundle, writeBundleTo, type ReadOptions, type TableFs } from "@workspace.sh/table-core/io";
import { finishSave, goneSince, inTableTurn, openedNow, savingBegins, savingEnds, type BundleMeta, type EditEvent, type ParsedBundle, type ParsedTable } from "@workspace.sh/table-core";

import { bundleOf, fromBundle, tableNameOf, toBundle } from "./bundles.ts";

export interface Library {
  /** Every table, keyed `bundle/table` as table-app keys them. */
  tables: Record<string, ParsedTable>;
  /** Each bundle's manifest, by bundle key. */
  bundles: Record<string, BundleMeta>;
  /** Where each bundle was read from. */
  paths: Record<string, string>;
  /** Problems reading a bundle, by bundle key. Shown, never thrown. */
  problems: Record<string, string[]>;
  /**
   * The bundles that are single-file `.table`s (SPEC section 13, D49):
   * where each file is. Its `paths` entry is then the working folder it's
   * edited in, packed back into the file after each write (`singleFile.ts`).
   * A bundle not named here is a folder, edited where it is.
   */
  singleFiles?: Record<string, string>;
  /** When it was read, by the tables erased since (`openedNow`): absent, it is from before any was. */
  opened?: number;
  /** The bundles whose last save was cut short, and was ended as they were opened: a single file is to be packed again. */
  finished?: string[];
}

/** Whether a bundle of this library was erased whole since it was read: nothing more of it is written (table-core's goneTables). */
export const isGone = (library: Library, bundle: string): boolean => goneSince(library.opened ?? 0, library.paths[bundle], library.singleFiles?.[bundle]);

/** A bundle's key: its folder's name without `.table` (D37), unique among `taken`. */
export function bundleKey(path: string, taken: Set<string>): string {
  const name = path.replace(/\/+$/, "").split("/").pop() ?? "";
  const base = name.replace(/\.table$/i, "") || "table";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  return key;
}

/** End what a save of any of a bundle's tables was cut short in the middle of; whether there was one. One that can't be ended here (a folder only to read) is read as it is. */
async function finishSavesIn(fs: TableFs, path: string): Promise<boolean> {
  let any = false;
  for (const entry of (await fs.list(joinPath(path, "tables"))) ?? []) {
    if (!entry.directory) continue;
    try {
      if (await finishSave(fs, joinPath(path, "tables", entry.name))) any = true;
    } catch (error) {
      console.warn(`[table] the last save of ${entry.name} couldn't be ended:`, error);
    }
  }
  return any;
}

/**
 * Read each `.table` folder in `paths`. A folder that can't be read is a
 * problem, not a throw. `held` is the bundle keys an app already has: a
 * folder named like one gets a new key (`projects-2`) instead of replacing
 * it when the two libraries are merged.
 */
export async function openLibrary(fs: TableFs, paths: string[], held: Iterable<string> = [], options: ReadOptions = {}): Promise<Library> {
  const library: Library = { tables: {}, bundles: {}, paths: {}, problems: {}, opened: openedNow() };
  const taken = new Set<string>(held);
  for (const path of paths) {
    const key = bundleKey(path, taken);
    taken.add(key);
    let bundle: ParsedBundle;
    try {
      if (await inTableTurn(path, () => finishSavesIn(fs, path))) (library.finished ??= []).push(key);
      bundle = await readBundle(fs, path, options);
    } catch (error) {
      library.problems[key] = [error instanceof Error ? error.message : String(error)];
      continue;
    }
    Object.assign(library.tables, fromBundle(key, bundle));
    library.bundles[key] = bundle.meta;
    library.paths[key] = path;
    // And each table's: a line of its rows that couldn't be read is said, and kept (SPEC section 3).
    const messages = [
      ...(bundle.diagnostics ?? []).map((d) => d.message),
      ...Object.entries(bundle.tables).flatMap(([name, table]) => (table.diagnostics ?? []).map((d) => `${name}: ${d.message}`)),
    ];
    if (messages.length > 0) library.problems[key] = messages;
  }
  return library;
}

/** The edits a write gives tables' files, by their keys, as their history has them or will: said beside the files first (writeLibraryBundle). */
export type SavingEvents = Record<string, EditEvent[]>;

/**
 * One bundle's write, whole. It goes from the state to the disk as this one
 * object, through whatever wraps the writer on the way: what is made anew of
 * it without one of these isn't a write, and the types say so. `saving` above
 * all: left out, a save cut short couldn't be ended, and nobody would know.
 */
export interface BundleWrite {
  /** Where it was read from. */
  readonly library: Library;
  readonly tables: Record<string, ParsedTable>;
  readonly metas: Record<string, BundleMeta>;
  /** Which of them it is, by its key. */
  readonly bundle: string;
  /** The edits this gives each table. None is said as `{}`. */
  readonly saving: SavingEvents;
}

/**
 * Write one bundle of an app's tables back to where it was read from, by
 * core's writer (atomic per file, SPEC section 1). An app calls it after
 * edits; which bundles changed, and when to write, are the app's to say.
 * `saving` is the edits it gives each table, by its key, as its history has
 * them or will: said beside its files until both have them, so a save cut
 * short is ended when the table is next opened. One erased whole since it was
 * read isn't written.
 */
export async function writeLibraryBundle(fs: TableFs, { library, tables, metas, bundle: key, saving }: BundleWrite): Promise<void> {
  const path = library.paths[key];
  if (!path) throw new Error(`no path for bundle ${JSON.stringify(key)}`);
  const mine = Object.keys(tables).flatMap((k) => (bundleOf(k) === key ? [[k, saving[k] ?? []] as const] : []));
  const dirOf = (k: string) => joinPath(path, "tables", tableNameOf(k));
  await inTableTurn(path, async () => {
    if (isGone(library, key)) return;
    for (const [k, events] of mine) await savingBegins(fs, dirOf(k), events);
    await writeBundleTo(fs, path, toBundle(tables, metas, key));
    for (const [k, events] of mine) await savingEnds(fs, dirOf(k), events, "rows");
  });
}

/**
 * Where an attachment's file is: `attachments/<file>` in its table's
 * folder (SPEC section 6). Only a plain filename resolves: one with a path
 * separator, or `.` and `..`, could reach outside the folder, and gets
 * nothing, as does a table with no folder.
 */
export function attachmentPath(table: ParsedTable | undefined, fileName: string): string | undefined {
  if (!table?.path || !fileName || fileName === "." || fileName === ".." || /[/\\\u0000]/.test(fileName)) return undefined;
  return `${table.path.replace(/\/+$/, "")}/attachments/${fileName}`;
}

/**
 * The filename an attached file is kept under: its own name, with anything
 * that isn't a plain filename taken out, and a number before its
 * extension when `taken` already has it (photo.png, photo-2.png).
 */
export function attachmentName(wanted: string, taken: Iterable<string>): string {
  const base = wanted.split(/[/\\]/).pop()!.replace(/\u0000/g, "").replace(/^\.+/, "") || "file";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  for (let n = 2; ; n++) {
    const next = `${stem}-${n}${ext}`;
    if (!used.has(next)) return next;
  }
}

/**
 * How an image is kept once attached (#825): a photo in a format only
 * some platforms draw (HEIC, HEIF, TIFF) as JPEG, under its own name with
 * the new extension. Null for anything else, attached as it is: PNG, JPEG,
 * WebP, GIF and SVG are drawn everywhere, and a file that isn't an image
 * isn't drawn at all.
 */
export function keptImageAs(name: string): { name: string; type: "image/jpeg" } | null {
  const m = /^(.*)\.(heic|heif|tiff?)$/i.exec(name);
  return m ? { name: `${m[1]}.jpg`, type: "image/jpeg" } : null;
}
