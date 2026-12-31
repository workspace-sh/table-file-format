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
  /**
   * The file at `path` (a single file's own path, else its folder) was changed so, and has it already. `at`: what a
   * single file is as of this (its stamp), for a host that keeps a large one's rows in a folder apart from the sync's.
   */
  tell: (path: string, changes: BundleChange[], at?: string) => void;
  /** Hear each set told of the file at `path`, from the `from`th on: those told already at once, the rest as they come. Returns the way to stop. */
  hear: (path: string, from: number, heard: (changes: BundleChange[], at?: string) => void) => () => void;
  /** How many changes are kept for whoever comes to hear them. */
  kept: () => number;
}

/** What was read, and where in what's told of its file the reading began. */
export interface AsOf {
  changes: ChangesElsewhere;
  n: number;
  /** Where people know the file, when what was read knows only its working folder. */
  path?: string;
}

/** What a change says, where a later one that says it again leaves nothing of this one: each says all it sets, whatever came before. Null for the rest, kept. */
function saysOf(c: BundleChange): string | null {
  switch (c.op) {
    case "set":
    case "cell":
      return JSON.stringify([c.op, c.table, c.row, c.field]);
    case "page":
      return JSON.stringify([c.op, c.table, c.row]);
    case "view":
      return JSON.stringify([c.op, c.table, c.id]);
    case "meta":
      return JSON.stringify([c.op, c.table, c.key]);
    default:
      return null;
  }
}

/**
 * For as long as its files are shown: a document and its embeds, or a table.
 * `placeOf` makes one path of the ways a file's can be written (a URL, a
 * plain path).
 *
 * What's told is kept, as a view may be drawn, or drawn anew, from what was
 * read at any time since: but only the last of what's said again and again (a
 * cell typed in, a view's sort). So it grows with what of the file has
 * changed (and with rows put in and taken out), and not with how often it's
 * said or for how long the page is open.
 */
export function changesElsewhere(placeOf: (path: string) => string = (path) => path): ChangesElsewhere {
  const at = (path: string) => placeOf(path).replace(/\/+$/, "");
  interface Told {
    n: number;
    path: string;
    changes: BundleChange[];
    at?: string;
  }
  let count = 0;
  let told: Told[] = [];
  // Of each file, where each thing was last said.
  const last = new Map<string, Map<string, { set: Told; change: BundleChange }>>();
  const hearing = new Set<(path: string, changes: BundleChange[], at?: string) => void>();
  const keep = (set: Told) => {
    const said = last.get(set.path) ?? new Map<string, { set: Told; change: BundleChange }>();
    last.set(set.path, said);
    let emptied = false;
    for (const change of set.changes) {
      const key = saysOf(change);
      if (key === null) continue;
      const was = said.get(key);
      if (was) {
        was.set.changes = was.set.changes.filter((c) => c !== was.change);
        emptied ||= was.set.changes.length === 0 && was.set !== set;
      }
      said.set(key, { set, change });
    }
    told.push(set);
    if (emptied) told = told.filter((t) => t.changes.length > 0);
  };
  return {
    now: () => count,
    tell: (path, changes, stamp) => {
      const place = at(path);
      const n = count++;
      if (changes.length > 0) keep({ n, path: place, changes: [...changes], ...(stamp === undefined ? {} : { at: stamp }) });
      for (const heard of [...hearing]) heard(place, changes, stamp);
    },
    hear: (path, from, heard) => {
      const place = at(path);
      const each = (of: string, changes: BundleChange[], stamp?: string) => {
        if (of === place) heard(changes, stamp);
      };
      for (const set of told) if (set.n >= from) each(set.path, set.changes, set.at);
      hearing.add(each);
      return () => void hearing.delete(each);
    },
    kept: () => told.reduce((n, set) => n + set.changes.length, 0),
  };
}
