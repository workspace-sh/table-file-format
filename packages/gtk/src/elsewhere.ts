// Changes made elsewhere to a `.table` drawn here: heard from before it's read, and in the files its relations name.

import { bundleOf, changesElsewhere, type AppAction, type ChangesElsewhere, type EmbedShown } from "@workspace.sh/table-app";
import { stampNow } from "@workspace.sh/table-app/node";
import type { BundleChange } from "@workspace.sh/table-core";
import { useEffect, useRef, useState } from "react";

/**
 * Hear the changes made to the file at `path` (a single file's own path, else its folder) by anything but the
 * views here: another device, a share's guest, another app. Each set, already in the files, is applied where the
 * table stands. Told as they're written, before anything else writes the file, so that how its files are then is how
 * they are with these in them; `more` where they already hold something still to be told. Returns the way to stop.
 * Absent: it's shown as it was read.
 */
export type OnChanges = (path: string, hear: (changes: BundleChange[], more?: boolean) => void) => () => void;

/** What's told of the file at `file` from now on, for what's read of it (heardFrom). Called before the effect that reads it. */
export function useFileChanges(file: string | null, onChanges: OnChanges | undefined): ChangesElsewhere {
  const [changes] = useState(() => changesElsewhere());
  const listen = useRef(onChanges);
  listen.current = onChanges;
  useEffect(() => (file === null ? undefined : listen.current?.(file, (each, more) => changes.tell(file, each, more ? undefined : stampNow(file)))), [file, changes]);
  return changes;
}

/** The files its relations name, heard too: a linked row's name is theirs. (Its own file is heard from when it began to be read.) */
export function useLinkedChanges(shown: EmbedShown, onChanges: OnChanges | undefined, dispatch: (action: AppAction) => void): void {
  useEffect(() => {
    const others = Object.entries(shown.library.paths).filter(([bundle]) => bundle !== bundleOf(shown.key));
    const stops = others.map(([bundle, path]) => onChanges?.(path, (changes, more) => {
      const at = more ? undefined : stampNow(path);
      dispatch({ type: "changesApplied", bundle, changes, ...(at === undefined ? {} : { at }) });
    }));
    return () => stops.forEach((stop) => stop?.());
    // One reading of it, for as long as it's drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
