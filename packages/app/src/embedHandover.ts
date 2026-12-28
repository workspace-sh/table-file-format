// An embed drawn from its preview (embedPreview.ts) handing over to its table:
// the preview is drawn until the table is wanted and read, and the table is
// drawn under it, unseen, until it has settled; then it takes the preview's
// place, with the cell chosen in the preview chosen in it. The view's side is
// embedView.shared.tsx (TableEmbedWith); this is what it decides.

import { useEffect, useRef, useState } from "react";
import { formatAddress } from "@workspace.sh/table-core";

import { embedFileAddress, type EmbedRead } from "./embed.ts";
import type { EmbedPreviewed } from "./embedPreviewRead.ts";
import { heldFile } from "./heldFiles.ts";

export type Place = { rowId?: string; field?: string };

export interface Handover {
  /** The preview is drawn: the table isn't read, or hasn't settled under it. */
  previewing: boolean;
  /** The file at the table and view drawn, for Open; null for a file without a path. */
  openAt: string | null;
  /** The table is wanted (the host's `onWanted`); with `more`, with the rest past the link's count shown. */
  want: (how?: { more?: boolean; add?: boolean }) => void;
  /** A row was asked for in the preview: the table adds it, once it has the preview's place, and says so (`added`). */
  add: boolean;
  added: () => void;
  /** The cell chosen in the preview. */
  onPlace: (at: Place) => void;
  /** A key typed on the preview's chosen cell (ViewProps' onTypeAhead): kept for the table's edit of it, which it wants (#914). */
  typeAhead: (key: string) => void;
  /** The table opens with the rest past its count shown. */
  more: boolean;
  /** The cell chosen in the preview, for the table to choose once it has settled; edited, with what was typed on it. */
  restore: { place: Place; n: number; edit?: boolean; text?: string } | null;
  /** For the table's frame: it has drawn, and takes the preview's place. Absent without a preview. */
  onSettled: (() => void) | undefined;
}

export function usePreviewHandover(read: EmbedRead | null, preview: EmbedPreviewed | null, onWanted: (() => void) | undefined): Handover {
  const [taken, setTaken] = useState(false);
  const [place] = useState<{ current: Place | null }>(() => ({ current: null }));
  const [more, setMore] = useState(false);
  const [restore, setRestore] = useState<Handover["restore"]>(null);
  // What was typed on the chosen cell; null when nothing was.
  const [typed] = useState<{ current: string | null }>(() => ({ current: null }));
  const [adding] = useState<{ current: boolean }>(() => ({ current: false }));
  const [add, setAdd] = useState(false);
  const wanted = useRef(onWanted);
  wanted.current = onWanted;
  // Changed by another view of the file while it's drawn from its preview: wanted, as the change is.
  const heard = read === null ? preview?.path : undefined;
  useEffect(() => (heard === undefined ? undefined : heldFile(heard, () => wanted.current?.())), [heard]);
  return {
    previewing: preview !== null && (read === null || (read.kind === "shown" && !taken)),
    openAt:
      read?.kind === "shown"
        ? embedFileAddress(read)
        : read === null && preview
          ? formatAddress({ tablePath: preview.path, tableName: preview.tableName, viewId: preview.preview.view.id })
          : null,
    want: (how = {}) => {
      if (how.more) setMore(true);
      if (how.add) adding.current = true;
      wanted.current?.();
    },
    onPlace: (at) => {
      place.current = at;
    },
    typeAhead: (key) => {
      const before = typed.current ?? "";
      typed.current = key === "Backspace" ? [...before].slice(0, -1).join("") : before + key;
      wanted.current?.();
    },
    more,
    add,
    added: () => setAdd(false),
    restore,
    onSettled: preview
      ? () => {
          // Keys typed until now, the preview's, are all there are: the table has them from here.
          if (place.current?.rowId) setRestore({ place: place.current, n: 1, ...(typed.current !== null ? { edit: true, text: typed.current } : {}) });
          if (adding.current) setAdd(true);
          adding.current = false;
          setTaken(true);
        }
      : undefined,
  };
}
