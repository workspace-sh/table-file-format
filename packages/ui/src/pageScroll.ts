// The page's own vertical scroller, for a list inside it that draws only
// the rows on screen. A browser's list finds the element that scrolls it
// and listens to it; a native list can't, so the app that owns the
// screen's scroll view says where it is through this (PageScrollContext),
// and every list in the page follows the same numbers: a table's two panes
// then show the same rows side by side.

import { createContext } from "react";

import { pageFootStore, type PageFootStore } from "./pageFoot";

export interface PageScroll {
  /**
   * How far down the page is scrolled, how tall the part of it on screen is,
   * and how much of that top is under a bar (where its offset starts, negative).
   */
  now(): { offset: number; height: number; inset?: number };
  /**
   * Told when the page is scrolled ("scroll"), and when its size or the
   * size of what's in it changes ("resize": things in it may have moved).
   * Returns the way to stop.
   */
  subscribe(listener: (what: "scroll" | "resize") => void): () => void;
  /** Scroll the page by this much (positive: further down). */
  scrollBy(dy: number): void;
  /** A view's top within what the page scrolls, whatever is scrolled now; null when it can't be measured. */
  topOf(view: unknown): Promise<number | null>;
  /** The scrolled content's top in the window, now: a view's top in the window is this plus `topOf` it. */
  windowTop(): number;
  /**
   * Hold the page still (true) while something in it is dragged (a row or
   * column being resized, a card being moved), and let it go (false). A
   * scroll that started under the finger would otherwise take the drag.
   * Absent: the page can't be held, and isn't.
   */
  lock?(on: boolean): void;
  /** Where a view on the page puts its "+ New" while the end of the view is off screen, for the app to draw at the page's foot (PageFoot). */
  foot?: PageFootStore;
}

export const PageScrollContext = createContext<PageScroll | null>(null);

interface ScrollerLike {
  scrollTo(to: { y: number; animated?: boolean }): void;
  getInnerViewRef?(): unknown;
  /** Where it is in the window (a native view measures so; React Native's types don't say a ScrollView does). */
  measureInWindow?(done: (x: number, y: number) => void): void;
}

interface MeasurableLike {
  measureLayout?(relativeTo: unknown, done: (x: number, y: number) => void, failed?: () => void): void;
}

/**
 * A PageScroll over a React Native ScrollView, and what to give that
 * ScrollView so it stays true: `onScroll`, `onLayout` and
 * `onContentSizeChange`. `scroller` is a ref to it. Made once per screen.
 */
export function pageScrollOver(
  scroller: { current: ScrollerLike | null },
  /** How to hold the page still: the screen sets its ScrollView's `scrollEnabled`. */
  options: { lock?: (on: boolean) => void } = {},
) {
  const listeners = new Set<(what: "scroll" | "resize") => void>();
  const at = { offset: 0, height: 0, top: 0, inset: 0 };
  const tell = (what: "scroll" | "resize") => listeners.forEach((listener) => listener(what));
  const pageScroll: PageScroll = {
    now: () => ({ offset: at.offset, height: at.height, inset: at.inset }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    scrollBy: (dy) => scroller.current?.scrollTo({ y: Math.max(-at.inset, at.offset + dy), animated: false }),
    topOf: (view) =>
      new Promise((done) => {
        const inner = scroller.current?.getInnerViewRef?.();
        const measurable = view as MeasurableLike | null;
        if (!inner || typeof measurable?.measureLayout !== "function") return done(null);
        measurable.measureLayout(
          inner,
          (_x, y) => done(y),
          () => done(null),
        );
      }),
    windowTop: () => at.top - at.offset,
    foot: pageFootStore(),
    ...(options.lock ? { lock: options.lock } : {}),
  };
  return {
    pageScroll,
    /** The ScrollView's top in the window: where its content starts when nothing is scrolled. */
    setWindowTop: (top: number) => {
      at.top = top;
    },
    onScroll: (e: { nativeEvent: { contentOffset: { y: number }; contentInset?: { top: number } } }) => {
      at.offset = e.nativeEvent.contentOffset.y;
      at.inset = e.nativeEvent.contentInset?.top ?? 0;
      tell("scroll");
    },
    /** Also measures where the ScrollView is in the window (setWindowTop), so a screen needn't. */
    onLayout: (e: { nativeEvent: { layout: { height: number } } }) => {
      at.height = e.nativeEvent.layout.height;
      tell("resize");
      scroller.current?.measureInWindow?.((_x, y) => {
        at.top = y;
      });
    },
    onContentSizeChange: () => tell("resize"),
  };
}
