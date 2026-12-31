// Changes made elsewhere to a `.table` drawn here: heard from before it's read, and in the files its relations name.

import { bundleOf, changesElsewhere, type AppAction, type ChangesElsewhere, type EmbedShown } from "@workspace.sh/table-app";
import type { BundleChange } from "@workspace.sh/table-core";
import { useEffect, useRef, useState } from "react";

/**
 * Hear the changes made to the file at `path` (a single file's own path, else its folder) by anything but the
 * views here: another device, a share's guest, another app. Each set, already in the files, is applied where the
 * table stands. Returns the way to stop. Absent: it's shown as it was read.
 */
export type OnChanges = (path: string, hear: (changes: BundleChange[]) => void) => () => void;

/** What's told of the file at `file` from now on, for what's read of it (heardFrom). Called before the effect that reads it. */
export function useFileChanges(file: string | null, onChanges: OnChanges | undefined): ChangesElsewhere {
  const [changes] = useState(() => changesElsewhere());
  const listen = useRef(onChanges);
  listen.current = onChanges;
  useEffect(() => (file === null ? undefined : listen.current?.(file, (each) => changes.tell(file, each))), [file, changes]);
  return changes;
}

/** The files its relations name, heard too: a linked row's name is theirs. (Its own file is heard from when it began to be read.) */
export function useLinkedChanges(shown: EmbedShown, onChanges: OnChanges | undefined, dispatch: (action: AppAction) => void): void {
  useEffect(() => {
    const others = Object.entries(shown.library.paths).filter(([bundle]) => bundle !== bundleOf(shown.key));
    const stops = others.map(([bundle, path]) => onChanges?.(path, (changes) => dispatch({ type: "changesApplied", bundle, changes })));
    return () => stops.forEach((stop) => stop?.());
    // One reading of it, for as long as it's drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
