// Files on iOS and Android, for the .table apps and Workspace
// (ios/TableFilesModule.swift, android/…/TableFilesModule.kt): rename(2), a
// file moved over another in one step, which core's writer needs of a
// TableFs; documents opened where they are, and a coordinated write for a
// file the app was only given; and, on iOS, the shake that asks to undo.
// Android holds a picked document as a copy in the app's files, written
// through to the document on each write.
import { requireOptionalNativeModule } from "expo-modules-core";

/** A document held open where it is (by its security scope), and kept for next time as `bookmark`. */
export interface HeldDocument {
  /** Its `file://` URL, as expo-file-system speaks. */
  uri: string;
  path: string;
  name: string;
  /** A folder (a .table's folder form), or a file. */
  directory: boolean;
  bookmark: string;
  /** Android's: the document's own stamp, read before its bytes were (null where the provider gives none). */
  stamp?: string | null;
  /** Android's: edits it never got were kept apart (it changed elsewhere), to be saved as a copy (keepEditsAsCopy). */
  unsavedEdits?: boolean;
}

type TableFilesModule = {
  rename(from: string, to: string): void;
  /** The same, off the JavaScript thread; on Apple's, one change to whatever else has the file (iCloud, Files). */
  replace(from: string, to: string): Promise<void>;
  /** Many of those in one folder: `from` and `to` in pairs, in order, flushed together first. */
  replaceAll(from: string[], to: string[], folder: string): Promise<void>;
  shakeToUndoEnabled(): boolean;
  requestOrientation(to: string): void;
  pickDocument(types: string[]): Promise<HeldDocument | null>;
  /** Sync on Apple's, async on Android's (which copies the document); an error where it's there but can't be held. */
  resolveBookmark(bookmark: string): HeldDocument | Unheld | null | Promise<HeldDocument | Unheld | null>;
  /** Android's: the document's own size and time, for a copy held for one. */
  documentStamp?(path: string): Promise<string | null>;
  /** Apple's: a file's size, change times to the nanosecond and inode (a path, not a URL); null when there's none. */
  stamp?(path: string): string | null;
  /** Android's: a line in its log (logcat's TableFiles), in release builds too. */
  log?(message: string): void;
  /** Android's: give back every grant kept but for these bookmarks, dropping their copies. */
  releaseAllBut?(keep: string[]): Promise<void>;
  holdDocument(path: string): HeldDocument;
  writeCoordinated(path: string, bytes: Uint8Array): Promise<void>;
  /** True (Android's) when it's kept: edits its document never got wait until they're settled. */
  release(path: string): boolean | void;
  /** Android's: a document closed with edits it never got, held again to finish them; true when settled. */
  settle?(bookmark: string): Promise<boolean>;
  /** Android's: edits kept apart from a document changed elsewhere, saved as a new file; true when saved. */
  keepEditsAsCopy?(path: string): Promise<boolean>;
  addListener(event: "onShake", listener: () => void): { remove(): void };
};

// The platform's module. Loaded optionally: an app built without it (the
// web, or a build that leaves it out) starts, and what needs it says so when used.
const Native = requireOptionalNativeModule<TableFilesModule>("TableFiles");

/** Whether this build has the native module. */
export const hasTableFiles = Native !== null;

function native(): TableFilesModule {
  if (Native === null) throw new Error("This needs Files support that this build doesn’t have.");
  return Native;
}

/** Ask for a document where it is, not a copy, of one of `types` (type identifiers or extensions); null when none was chosen. */
export function pickDocument(types: string[]): Promise<HeldDocument | null> {
  return native().pickDocument(types);
}

/** A document the app was given some other way (the system opening it in the app), held open as a picked one is. */
export function holdDocument(path: string): HeldDocument {
  return native().holdDocument(path);
}

/** A line in the platform's files log, where it has one (Android's logcat, tag TableFiles; release builds too). */
export function filesLog(message: string): void {
  Native?.log?.(message);
}

/**
 * Give back every document grant the app keeps but for these bookmarks (the
 * documents open), where grants outlive the app (Android): what a pick that
 * couldn't be read, or a close cut short, left behind.
 */
export async function releaseAllBut(keep: string[]): Promise<void> {
  await Native?.releaseAllBut?.(keep);
}

/** A document kept from before that's there but can't be held again: why (its grant taken away, say). */
export interface Unheld {
  error: string;
  bookmark: string;
}

/** A document kept from before, held open again; null when it's no longer there, `Unheld` when it can't be held. */
export async function resolveBookmark(bookmark: string): Promise<HeldDocument | Unheld | null> {
  return native().resolveBookmark(bookmark);
}

/**
 * The document itself as it is now (its size and time), where a held file
 * is a copy of it (Android): what says whether it changed elsewhere. Null
 * where the held file is the document (Apple's), whose own stamp is that.
 */
export async function documentStamp(path: string): Promise<string | null> {
  return Native?.documentStamp ? Native.documentStamp(path) : null;
}

/** Replace the file at `path` (a path, not a URL) with `bytes`, as one coordinated write. */
export function writeCoordinated(path: string, bytes: Uint8Array): Promise<void> {
  return native().writeCoordinated(path, bytes);
}

/** Stop holding the document at `path` open. True when it's kept (Android): edits its document never got wait to be settled. */
export function releaseDocument(path: string): boolean {
  return native().release(path) === true;
}

/** A document closed with edits it never got, held again to finish them (Android); true when settled. */
export async function settleDocument(bookmark: string): Promise<boolean> {
  return Native?.settle ? Native.settle(bookmark) : true;
}

/** Edits kept apart from a document changed elsewhere, saved as a new file the person names (Android); true when saved. */
export async function keepEditsAsCopy(path: string): Promise<boolean> {
  return Native?.keepEditsAsCopy ? Native.keepEditsAsCopy(path) : true;
}

/** A file's stamp from the native module, where it has one (Apple's): undefined where it hasn't. */
export function nativeStamp(path: string): string | null | undefined {
  return Native?.stamp ? Native.stamp(path) : undefined;
}

/** Move the file at `from` over `to` (paths, not URLs), replacing it atomically, on the disk first. What the system keeps for the old one (when it was made, its tags) stays. */
export function renameOver(from: string, to: string): void {
  native().rename(from, to);
}

/** {@link renameOver}, off the JavaScript thread. */
export function replaceWith(from: string, to: string): Promise<void> {
  return native().replace(from, to);
}

/** Many files staged in `folder` (paths, not URLs), each over its own, in order: on the disk together first, and one change to the folder. */
export function replaceAllIn(folder: string, moves: readonly { from: string; to: string }[]): Promise<void> {
  return native().replaceAll(moves.map((m) => m.from), moves.map((m) => m.to), folder);
}

/**
 * Hear the phone being shaken, when the person has Shake to Undo on (and no
 * text field took the shake for its own undo). Returns the way to stop.
 */
export function onShakeToUndo(listener: () => void): () => void {
  if (Native === null) return () => {};
  const module = Native;
  const sub = module.addListener("onShake", () => {
    if (module.shakeToUndoEnabled()) listener();
  });
  return () => sub.remove();
}

/** Development: turn the screen to "landscape" or "portrait", as turning the phone does (the Simulator can't be turned from a script). */
export function requestOrientation(to: "landscape" | "portrait"): void {
  Native?.requestOrientation(to);
}
export { expoFs, expoIndexHost, pathOfUri, type ExpoIndexHostOptions } from "./expo";
