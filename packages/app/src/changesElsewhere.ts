// What is changed in `.table` files by anything but the views that draw them:
// another device, a share's guest, another app. A view hears every one from
// when its file began to be read, not from when it is first drawn: a change
// that comes in between is in neither what was read nor what's told later.
// Each set reaches the view as it comes and once, in order; none stands in
// for another, as two told before the view next draws would if the last were
// a property of it.

import type { BundleChange } from "@workspace.sh/table-core";

export interface ChangesElsewhere {
  /** How many sets have been told. A read notes this as it begins, to hear from there (`AsOf`). */
  now: () => number;
  /** The file at `path` (a single file's own path, else its folder) was changed so, and has it already. */
  tell: (path: string, changes: BundleChange[]) => void;
  /** Hear each set told of the file at `path`, from the `from`th on: those told already at once, the rest as they come. Returns the way to stop. */
  hear: (path: string, from: number, heard: (changes: BundleChange[]) => void) => () => void;
}

/** What was read, and where in what's told of its file the reading began. */
export interface AsOf {
  changes: ChangesElsewhere;
  n: number;
  /** Where people know the file, when what was read knows only its working folder. */
  path?: string;
}

/**
 * For as long as its files are shown: a document and its embeds, or a table.
 * `placeOf` makes one path of the ways a file's can be written (a URL, a
 * plain path).
 */
export function changesElsewhere(placeOf: (path: string) => string = (path) => path): ChangesElsewhere {
  const at = (path: string) => placeOf(path).replace(/\/+$/, "");
  const told: { path: string; changes: BundleChange[] }[] = [];
  const hearing = new Set<(path: string, changes: BundleChange[]) => void>();
  return {
    now: () => told.length,
    tell: (path, changes) => {
      const place = at(path);
      told.push({ path: place, changes });
      for (const heard of [...hearing]) heard(place, changes);
    },
    hear: (path, from, heard) => {
      const place = at(path);
      const each = (of: string, changes: BundleChange[]) => {
        if (of === place) heard(changes);
      };
      for (const set of told.slice(from)) each(set.path, set.changes);
      hearing.add(each);
      return () => void hearing.delete(each);
    },
  };
}
