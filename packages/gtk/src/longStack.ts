// A list, a board or a gallery of many rows makes only those near the
// screen: made all at once, a thousand took seconds to open. Each place down
// it (a list's row, a board's card, a gallery's line of cards) is as tall as
// the tallest seen so far, so where every one is, made or not, is known from
// how many there are; room is left for those that aren't. A short view is
// made whole, each as tall as it is.

import * as Gtk from "@gtkx/gi/gtk";
import { rowLayout } from "@workspace.sh/table-ui/shared";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** A view of this many rows or fewer is made whole. */
const WHOLE = 100;
/** How far past the screen places are made, in pixels, and how close its edge comes to the last of them before more are. */
const MADE = 900;
const MARGIN = 300;
/** A list's group heading, before any has been measured. */
const HEADING = 38;

/** What a stack holds, top to bottom: a place to make, or room for those that aren't. */
export type Stacked = { place: number; room?: undefined } | { room: number; place?: undefined };

export interface LongStack {
  /** What to draw of a stack of so many places: the whole view's, or one of a board's columns. */
  stack(count: number): Stacked[];
  /** How tall to ask each place to be, its group's heading with it. None in a short view. */
  height(place: number): number | undefined;
  /** Keeps a place's widget, by its place and its row's id: a box of its group's heading, if it has one, and what's drawn of it. */
  boxRef(place: number, id: string): (widget: Gtk.Box | null) => void;
  /** Where `place` ends, down what is scrolled (undefined until that's known); null in a short view, where the widgets say. */
  endOf: ((place: number) => number | undefined) | null;
  /** Scroll to a place that isn't made, and make it. False when there's nothing to do. */
  reveal(place: number): boolean;
}

export function useLongStack({
  rows,
  count,
  gap = 0,
  guess,
  starts = [],
  drawnAs,
  scroller,
  focused,
}: {
  /** How many rows the view has. */
  rows: number;
  /** How many places down it is: its longest column, on a board. */
  count: number;
  /** The room between two places. */
  gap?: number;
  /** About how tall a place is, until some have been measured. */
  guess: number;
  /** The places with a group's heading over them. */
  starts?: readonly number[];
  /** What a place shows, as a text: measured again when it changes. */
  drawnAs: string;
  scroller: RefObject<Gtk.ScrolledWindow | null>;
  /** The place that has the keyboard: kept when it's scrolled away, or the keyboard would be nowhere. */
  focused: () => number | null;
}): LongStack {
  const long = rows > WHOLE && count > 0;
  // The tallest place and heading seen; 0 while none has been.
  const [seen, setSeen] = useState({ drawnAs, tall: 0, heading: 0 });
  const tallest = seen.drawnAs === drawnAs ? seen : { drawnAs, tall: 0, heading: 0 };
  const sizes = { tall: tallest.tall || guess, heading: tallest.heading || HEADING };
  const [made, setMade] = useState({ from: 0, to: 2 * MADE });
  const held = useRef<number | null>(null);
  const boxes = useRef(new Map<string, { place: number; box: Gtk.Box }>());
  /** How far down what is scrolled the first place is (a board's column has its heading over it). */
  const offset = useRef<number | null>(null);
  /** Where to scroll to, as the places are now: until it's reached, or someone scrolls. */
  const aim = useRef<((layout: typeof placed, page: number, now: number) => number) | null>(null);
  const scrolling = useRef(false);
  const layout = rowLayout(
    count,
    sizes.tall + gap,
    starts.map((place) => ({ place, before: sizes.heading })),
  );
  const headed = new Set(starts);
  const topOf = (place: number) => layout.itemTop(place);
  const bottomOf = (place: number) => layout.topOf(place) + sizes.tall;
  const placed = { topOf, bottomOf, at: layout.at };

  const follow = () => {
    const down = scroller.current?.getVadjustment();
    if (!long || !down) return;
    held.current = focused();
    const top = down.getValue() - (offset.current ?? 0);
    const bottom = top + down.getPageSize();
    setMade((was) =>
      (top - MARGIN >= was.from || was.from <= 0) && (bottom + MARGIN <= was.to || was.to >= layout.height) ? was : { from: top - MADE, to: bottom + MADE },
    );
  };
  const scrollToAim = () => {
    const down = scroller.current?.getVadjustment();
    if (!down || !aim.current) return;
    const page = down.getPageSize();
    const wanted = Math.max(0, aim.current(placed, page, down.getValue()));
    const value = Math.min(wanted, Math.max(0, down.getUpper() - page));
    // The room for it may not be there until the places are laid out: tried again then.
    if (wanted - value < 1) aim.current = null;
    if (Math.abs(value - down.getValue()) < 0.5) return;
    scrolling.current = true;
    down.setValue(value);
    scrolling.current = false;
  };
  const measure = () => {
    const down = scroller.current?.getVadjustment();
    if (!long || !down) return;
    let { tall, heading } = tallest;
    // What each needs by itself, whatever room it has been given.
    const needs = (widget: Gtk.Widget | null) => (widget && widget.getHeight() > 0 ? widget.measure(Gtk.Orientation.VERTICAL, widget.getWidth())[1] : 0);
    const content = scroller.current!.getChild()?.getFirstChild() ?? null;
    for (const { place, box } of boxes.current.values()) {
      tall = Math.max(tall, needs(box.getLastChild()));
      if (headed.has(place)) heading = Math.max(heading, needs(box.getFirstChild()));
      if (offset.current === null && place === 0 && content && box.getHeight() > 0) {
        const [known, bounds] = box.computeBounds(content);
        if (known) offset.current = Math.max(0, bounds.getY()) + content.getMarginTop();
      }
    }
    if (tall === tallest.tall && heading === tallest.heading) return;
    // What's at the top of the screen stays there, though everything above it has grown.
    const top = down.getValue() - (offset.current ?? 0);
    if (!aim.current && top > 0) {
      const place = Math.min(layout.at(top), count - 1);
      const into = top - layout.itemTop(place);
      aim.current = (now) => (offset.current ?? 0) + now.topOf(place) + into;
    }
    setSeen({ drawnAs, tall, heading });
  };
  const latest = useRef({ follow, measure, scrollToAim });
  latest.current = { follow, measure, scrollToAim };
  useEffect(() => latest.current.scrollToAim());
  // Before the first layout, which says so once: heard after it, nothing would be measured.
  useLayoutEffect(() => {
    const down = scroller.current?.getVadjustment();
    if (!down) return;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const scrolled = () => {
      if (!scrolling.current) aim.current = null;
      latest.current.follow();
    };
    // Said while GTK lays the places out, when a size asked for is lost: seen to after.
    const changed = () => {
      soon ??= setTimeout(() => {
        soon = null;
        latest.current.scrollToAim();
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

  const boxRef = (place: number, id: string) => (widget: Gtk.Box | null) => {
    if (widget) boxes.current.set(id, { place, box: widget });
    else boxes.current.delete(id);
  };
  if (!long) {
    return { stack: (n) => Array.from({ length: n }, (_, place) => ({ place })), height: () => undefined, boxRef, endOf: null, reveal: () => false };
  }
  const first = Math.min(layout.at(Math.max(0, made.from)), count - 1);
  const last = Math.min(layout.at(made.to), count - 1);
  const keep = held.current;
  return {
    stack: (n) => {
      if (n === 0) return [];
      const places: number[] = [];
      for (let place = first; place <= Math.min(last, n - 1); place++) places.push(place);
      if (keep !== null && keep < n) {
        if (keep < first) places.unshift(keep);
        else if (keep > last) places.push(keep);
      }
      // Room is a widget too, with the gap on its other side as well.
      const all = bottomOf(n - 1);
      const out: Stacked[] = [];
      let end: number | null = null;
      for (const place of places) {
        const room = end === null ? topOf(place) - gap : topOf(place) - end - 2 * gap;
        if (room > 0) out.push({ room });
        out.push({ place });
        end = bottomOf(place);
      }
      const under = end === null ? all : all - end - gap;
      if (under > 0) out.push({ room: under });
      return out;
    },
    height: (place) => sizes.tall + (headed.has(place) ? sizes.heading : 0),
    boxRef,
    endOf: (place) => (offset.current === null ? undefined : offset.current + bottomOf(place)),
    reveal: (place) => {
      const down = scroller.current?.getVadjustment();
      if (!down || place < 0) return false;
      const page = down.getPageSize();
      const top = topOf(place);
      setMade({ from: top - page - MADE, to: top + page + MADE });
      // Seen whole, by the nearer edge.
      const over = offset.current ?? 0;
      const fromAbove = over + top < down.getValue();
      aim.current = (now, tall) => (fromAbove ? over + now.topOf(place) : over + now.bottomOf(place) - tall);
      scrollToAim();
      return true;
    },
  };
}
