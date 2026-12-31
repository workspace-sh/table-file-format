// The same .table held by more than one view at once: two embeds of a file in
// one document, or an embed and the file opened beside it. Each holds its own
// state (where it is, what it shows); what they hold of the file is kept in
// step. An edit made in one is told to the others, which take the table as it
// now is (`reloaded`, so it isn't theirs to write); and a file being written
// is waited for before it is read again, so a view opened just after an edit
// reads the edit.

import type { ParsedTable } from "@workspace.sh/table-core";

/** Told that a table of a file changed: its name in the file, the table as it is, and which view changed it. */
export type HeldFileListener = (name: string, table: ParsedTable, from: object) => void;

const listeners = new Map<string, Set<HeldFileListener>>();
const writing = new Map<string, Promise<void>>();
let writes = 0;

/** Hear of changes to the file at `path` made by other views. Returns the way to stop. */
export function heldFile(path: string, listener: HeldFileListener): () => void {
  let held = listeners.get(path);
  if (!held) listeners.set(path, (held = new Set()));
  held.add(listener);
  return () => {
    held!.delete(listener);
    if (held!.size === 0) listeners.delete(path);
  };
}

/** Tell the other views holding the file at `path` that one of its tables changed. */
export function tellHeld(path: string, name: string, table: ParsedTable, from: object): void {
  for (const listener of listeners.get(path) ?? []) listener(name, table, from);
}

const copied = new Map<string, Set<() => void>>();

/** Hear when edits made in the folder at `path` that its file couldn't be given are kept in a copy (keepEditsAsCopy). Returns the way to stop. */
export function editsCopied(path: string, listener: () => void): () => void {
  let held = copied.get(path);
  if (!held) copied.set(path, (held = new Set()));
  held.add(listener);
  return () => {
    held!.delete(listener);
    if (held!.size === 0) copied.delete(path);
  };
}

/** Tell the views of it: they have nothing left to save. */
export function tellCopied(path: string): void {
  for (const listener of [...(copied.get(path) ?? [])]) listener();
}

/** A write of the file at `path` under way: a read of it waits for this. */
export function noteWriting(path: string, write: Promise<unknown>): void {
  writes += 1;
  const after = (writing.get(path) ?? Promise.resolve()).then(
    () => write.then(() => undefined, () => undefined),
    () => undefined,
  );
  writing.set(path, after);
  void after.then(() => {
    if (writing.get(path) === after) writing.delete(path);
  });
}

const turns = new Map<string, Promise<void>>();
let placeOf = (path: string): string => {
  if (!path.startsWith("file://")) return path;
  try {
    return decodeURIComponent(path.slice("file://".length));
  } catch {
    return path.slice("file://".length);
  }
};

/** What makes one path of the ways a file's can be written, where the platform knows more (a folder reached through a link). */
export function turnsAt(place: (path: string) => string): void {
  placeOf = place;
}

/**
 * Write the table at `path` (a single file's own path, else its folder) in
 * its turn: one write at a time, whether a view's save or a sync's, so
 * neither is made over the other. A sync tells its views what it wrote in the
 * same turn, and the save after it has that. Reads wait for it (`settled`).
 * Never from inside another turn at the same table, which would wait for itself.
 */
export function inTurnAt<T>(path: string, write: () => Promise<T>): Promise<T> {
  const place = placeOf(path).replace(/\/+$/, "");
  const done = (turns.get(place) ?? Promise.resolve()).then(write);
  const after = done.then(
    () => undefined,
    () => undefined,
  );
  turns.set(place, after);
  void after.then(() => {
    if (turns.get(place) === after) turns.delete(place);
  });
  noteWriting(path, done);
  return done;
}

/** When every write of the file at `path` that was under way has ended. */
export function settled(path: string): Promise<void> {
  return writing.get(path) ?? Promise.resolve();
}

/**
 * The files being written now, a view's last edits as it goes among them: an
 * app about to end waits for each (`settled`), as nothing else says a view
 * that has gone is still writing.
 */
export function writesUnderWay(): string[] {
  return [...writing.keys()];
}

/** How many writes have been noted, of any file: a read kept from before a write is read again (embedReaderWith). */
export function writesNoted(): number {
  return writes;
}
