// A list of many rows makes only those near the screen: made all at once,
// a thousand took seconds to open. Each row is as tall as the tallest seen
// so far, so where every row is, made or not, is known from how many there
// are; room is left for those that aren't. A short list is made whole, each
// row as tall as it is.

import * as Gtk from "@gtkx/gi/gtk";
import { rowLayout } from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState, type RefObject } from "react";

/** A list this long or shorter is made whole. */
const WHOLE = 100;
/** How far past the screen rows are made, in pixels, and how close its edge comes to the last of them before more are. */
const MADE = 900;
const MARGIN = 300;
/** A row and a group's heading before any has been measured. */
const ROW = 37;
const HEADING = 38;

export interface LongList {
  /** The places of the rows to make, in order. */
  places: number[];
  /** The room to leave above a row (the first made, or one after a gap) and below the last. */
  above(place: number): number;
  below(place: number): number;
  /** How tall to ask each row to be, its group's heading with it. None in a short list. */
  height(place: number): number | undefined;
  /** Keeps a row's widget: a box of its group's heading, if it has one, and the row. */
  rowRef(place: number): (widget: Gtk.Box | null) => void;
  /** Where the row at `place` ends, down the whole list; null in a short one, where the widgets say. */
  endOf: ((place: number) => number) | null;
  /** Scroll to a row that isn't made, and make it. False when there's nothing to do. */
  reveal(place: number): boolean;
}

export function useLongList({
  count,
  starts,
  drawnAs,
  scroller,
  focused,
}: {
  count: number;
  /** The places of the rows with a group's heading over them. */
  starts: readonly number[];
  /** What a row shows, as a text: measured again when it changes. */
  drawnAs: string;
  scroller: RefObject<Gtk.ScrolledWindow | null>;
  /** The place of the row that has the keyboard: kept when it's scrolled away, or the keyboard would be nowhere. */
  focused: () => number | null;
}): LongList {
  const long = count > WHOLE;
  // The tallest row and heading seen; 0 while none has been.
  const [seen, setSeen] = useState({ drawnAs, row: 0, heading: 0 });
  const tallest = seen.drawnAs === drawnAs ? seen : { drawnAs, row: 0, heading: 0 };
  const sizes = { row: tallest.row || ROW, heading: tallest.heading || HEADING };
  const [made, setMade] = useState({ from: 0, to: 2 * MADE });
  const held = useRef<number | null>(null);
  const rows = useRef(new Map<number, Gtk.Box>());
  const layout = rowLayout(
    count,
    sizes.row,
    starts.map((place) => ({ place, before: sizes.heading })),
  );
  const headed = new Set(starts);

  const follow = () => {
    const down = scroller.current?.getVadjustment();
    if (!long || !down) return;
    held.current = focused();
    const top = down.getValue();
    const bottom = top + down.getPageSize();
    setMade((was) =>
      (top - MARGIN >= was.from || was.from <= 0) && (bottom + MARGIN <= was.to || was.to >= layout.height) ? was : { from: top - MADE, to: bottom + MADE },
    );
  };
  const measure = () => {
    if (!long) return;
    let { row, heading } = tallest;
    // What each needs by itself, whatever room it has been given.
    const needs = (widget: Gtk.Widget | null) => (widget && widget.getHeight() > 0 ? widget.measure(Gtk.Orientation.VERTICAL, -1)[1] : 0);
    for (const [place, box] of rows.current) {
      row = Math.max(row, needs(box.getLastChild()));
      if (headed.has(place)) heading = Math.max(heading, needs(box.getFirstChild()));
    }
    if (row !== tallest.row || heading !== tallest.heading) setSeen({ drawnAs, row, heading });
  };
  const latest = useRef({ follow, measure });
  latest.current = { follow, measure };
  useEffect(() => {
    const down = scroller.current?.getVadjustment();
    if (!down) return;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const scrolled = () => latest.current.follow();
    // Said while GTK lays the rows out, when a size asked for is lost: seen to after.
    const changed = () => {
      soon ??= setTimeout(() => {
        soon = null;
        latest.current.measure();
        latest.current.follow();
      }, 0);
    };
    down.on("value-changed", scrolled);
    down.on("changed", changed);
    return () => {
      down.off("value-changed", scrolled);
      down.off("changed", changed);
      if (soon) clearTimeout(soon);
    };
  }, [scroller]);

  const rowRef = (place: number) => (widget: Gtk.Box | null) => {
    if (widget) rows.current.set(place, widget);
    else rows.current.delete(place);
  };
  if (!long) {
    return { places: Array.from({ length: count }, (_, i) => i), above: () => 0, below: () => 0, height: () => undefined, rowRef, endOf: null, reveal: () => false };
  }
  const first = Math.min(layout.at(Math.max(0, made.from)), count - 1);
  const last = Math.min(layout.at(made.to), count - 1);
  const places = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const keep = held.current;
  if (keep !== null && keep < count) {
    if (keep < first) places.unshift(keep);
    else if (keep > last) places.push(keep);
  }
  const bottomOf = (place: number) => layout.topOf(place) + layout.heightOf(place);
  return {
    places,
    above: (place) => {
      const at = places.indexOf(place);
      return layout.itemTop(place) - (at > 0 ? bottomOf(places[at - 1]!) : 0);
    },
    below: (place) => (place === places[places.length - 1] ? layout.height - bottomOf(place) : 0),
    height: (place) => sizes.row + (headed.has(place) ? sizes.heading : 0),
    rowRef,
    endOf: bottomOf,
    reveal: (place) => {
      const down = scroller.current?.getVadjustment();
      if (!down) return false;
      const page = down.getPageSize();
      const top = layout.itemTop(place);
      setMade({ from: top - page - MADE, to: top + page + MADE });
      // Seen whole, by the nearer edge.
      const value = top < down.getValue() ? top : Math.max(down.getValue(), bottomOf(place) - page);
      down.setValue(Math.min(value, down.getUpper() - page));
      return true;
    },
  };
}
