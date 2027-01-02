// Where an attachment's file can be shown from. The format stores only the
// filename (SPEC section 6) and leaves resolving it to the app, so the app
// supplies this: a filename in, a URL out, or nothing when it can't.

import { createContext, useCallback, useContext, useRef } from "react";
import type { ReactNode } from "react";

/**
 * A file's address; `undefined` when it can't be found; `null` while it's on
 * its way (an app that takes files out of a single-file `.table` as they're
 * asked for), when its place is kept empty and it's asked for again once the
 * app gives a new function.
 */
export type AttachmentUrl = (fileName: string) => string | null | undefined;

/** The same for a file of another table, by the name the relation that links to it gives it (`relatedTables`' key). */
export type LinkedAttachmentUrl = (table: string, fileName: string) => string | null | undefined;

const AttachmentsContext = createContext<AttachmentUrl>(() => undefined);
export const LinkedAttachmentsContext = createContext<LinkedAttachmentUrl | undefined>(undefined);
/** The same for a choice's picture (D77), by its path from the folder the `.table` is in. */
export type ChoicePictureUrl = (path: string) => string | null | undefined;
export const ChoicePicturesContext = createContext<ChoicePictureUrl | undefined>(undefined);

/**
 * `value` finds the files of the table drawn, and `linked` those of the
 * tables it links to, for a linked row to be picked by its picture. Without
 * `linked`, a row is shown by its colour or its name alone. `choices` finds
 * the pictures of choices, which are files beside the `.table` rather than in
 * it: the host makes sure a path doesn't lead out of the workspace. Without
 * it, a choice is shown by its icon or its colour.
 */
export function AttachmentsProvider({ value, linked, choices, children }: { value: AttachmentUrl; linked?: LinkedAttachmentUrl | undefined; choices?: ChoicePictureUrl | undefined; children: ReactNode }) {
  // One function for good, which asks the latest given: a whole table reads it, and would be drawn again at each new one.
  const latest = useRef(linked);
  latest.current = linked;
  const ask = useCallback<LinkedAttachmentUrl>((table, fileName) => latest.current?.(table, fileName), []);
  return (
    <AttachmentsContext.Provider value={value}>
      <LinkedAttachmentsContext.Provider value={linked ? ask : undefined}>
        {choices ? <ChoicePicturesProvider value={choices}>{children}</ChoicePicturesProvider> : children}
      </LinkedAttachmentsContext.Provider>
    </AttachmentsContext.Provider>
  );
}

/** AttachmentsProvider's `choices` alone, where its attachments are found by something around it. */
export function ChoicePicturesProvider({ value, children }: { value: ChoicePictureUrl; children: ReactNode }) {
  const latest = useRef(value);
  latest.current = value;
  const ask = useCallback<ChoicePictureUrl>((path) => latest.current(path), []);
  return <ChoicePicturesContext.Provider value={ask}>{children}</ChoicePicturesContext.Provider>;
}

export function useAttachmentUrl(): AttachmentUrl {
  return useContext(AttachmentsContext);
}

/**
 * Files drawn as an image on the platform `os` (React Native's Platform.OS;
 * absent, a browser): what a browser draws and, on iOS and macOS, HEIC (what
 * an iPhone's camera keeps) and TIFF too, which their own image decoders
 * read. The platform is handed in, so this file loads where React Native
 * doesn't (Node, the web).
 */
export function isImageFile(fileName: string, os?: string): boolean {
  if (/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(fileName)) return true;
  return (os === "ios" || os === "macos") && /\.(heic|heif|tiff?)$/i.test(fileName);
}
