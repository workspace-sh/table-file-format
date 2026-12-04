// The host's side of drawing an embed from its preview (embedPreview.ts):
// look for one first, and read the table only when there's none, or once the
// preview asks for it (TableEmbed's `onWanted`).

import { useCallback, useEffect, useState } from "react";
import type { TableFs } from "@workspace.sh/table-core/io";

import type { EmbedReading, EmbedTarget } from "./embed.ts";
import type { PreviewStore } from "./embedPreview.ts";
import { readEmbedPreview, type EmbedPreviewed } from "./embedPreviewRead.ts";

export interface EmbedPreviewing {
  /** The preview to draw; null when there's none and the table is to be read; undefined while it's looked for. */
  previewed: EmbedPreviewed | null | undefined;
  /** The table is to be read: there's no preview, or it was asked for. */
  readTable: boolean;
  /** Asks for the table behind the preview (TableEmbed's `onWanted`). */
  want: () => void;
}

/**
 * Looks for `target`'s preview in `store` (none without a store), as tall as
 * `fills` allows for a link without `rows=`. A preview is only a quicker way
 * to draw it: anything that goes wrong finding one leaves the table to be read,
 * which says what's wrong.
 */
export function useEmbedPreview(store: PreviewStore | undefined, fs: TableFs, target: EmbedTarget, reading: Pick<EmbedReading, "real" | "openFile">, fills?: number): EmbedPreviewing {
  const { address, baseDir, within } = target;
  const [previewed, setPreviewed] = useState<EmbedPreviewed | null | undefined>(store ? undefined : null);
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!store) return;
    let current = true;
    setPreviewed(undefined);
    setWanted(false);
    readEmbedPreview(fs, { address, baseDir, ...(within === undefined ? {} : { within }) }, reading, store, fills)
      .catch(() => null)
      .then((found) => current && setPreviewed(found));
    return () => {
      current = false;
    };
    // The file system and reading are the host's, the same for its life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, address, baseDir, within, fills]);
  const want = useCallback(() => setWanted(true), []);
  return { previewed, readTable: previewed === null || wanted, want };
}
