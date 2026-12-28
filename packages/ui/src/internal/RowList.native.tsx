/**
 * Native (iOS, Android, macOS): a table's rows, drawn only where they're on
 * screen (LARGE-TABLES-PLAN, I1), in a page that says where it is scrolled
 * (PageScrollContext). Without one, every row is drawn, as before.
 *
 * The list scrolls with the page, as the web's does: the screen's own
 * scroll view stays the scroller, so what's above the table scrolls with
 * it and the screen keeps its insets and its large title. The list is a
 * body as tall as all its rows, with the rows on screen placed in it by
 * their known heights; nothing is measured, and nothing needs a list
 * library to recycle it. A table's two panes (the frozen first column,
 * and the rest) are two such lists hearing the same page, with the same
 * items and heights, so they show the same rows side by side.
 *
 * This is the web's list (RowList.web.tsx), which follows the page's
 * scroller the same way, and its reasoning is kept here.
 */
import { Fragment, memo, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type ComponentRef } from "react";
import { Platform, View, useColorScheme } from "react-native";
import { PageScrollContext, type PageScroll } from "../pageScroll";
import { settledPlace } from "../listSettle";
import { NATIVE_MAX_LIST_HEIGHT } from "./listLimits";
import type { RowListProps } from "./RowList.types";

export type { RowListHandle, RowListProps } from "./RowList.types";

/** How far past the screen rows are kept drawn, in points. */
const DRAW_DISTANCE = 600;
/**
 * Android: a fast scroll there outran the drawing, and the screen showed no
 * rows at all until it stopped. So the list there draws its window once a
 * frame, not once a scroll event; reaches further ahead the faster it's
 * scrolled, as far as the drawing takes (LEAD_MS) at that speed, up to
 * MAX_LEAD; and shows empty rows of its own look (`placeholder`) wherever
 * its rows aren't drawn, so a scroll that still outruns it shows rows
 * coming rather than nothing. iOS and macOS draw as before.
 */
const TUNED = Platform.OS === "android";
const LEAD_MS = 400;
const MAX_LEAD = 4000;
/**
 * Where the list starts in the page is asked again when the page can't say
 * (it isn't laid out yet), or doesn't answer at all: after each of these
 * waits, in milliseconds. The rows don't wait for it.
 */
const MEASURE_AGAIN_MS = [50, 300, 1000, 3000];
/** How far past the list's end the page may go to show its last rows: what's under them, and a bar over the screen's foot. */
const PAST_END = 220;
/** How long the page is given to answer before it's asked again. */
const MEASURE_WAIT_MS = 250;

export function RowList<T>(props: RowListProps<T>) {
  const page = useContext(PageScrollContext);
  return page ? <WindowedRows {...props} page={page} /> : <EveryRow {...props} />;
}

/** Every row drawn: a page that doesn't say where it is scrolled. */
function EveryRow<T>({ items, keyOf, render, handle, onShown }: RowListProps<T>) {
  useImperativeHandle(handle, () => ({ scrollIndexIntoView: () => {}, top: () => null }), []);
  useEffect(() => {
    if (items.length > 0) onShown?.(0, items.length - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);
  return (
    <>
      {items.map((item, i) => (
        <Fragment key={keyOf(item)}>{render(item, i)}</Fragment>
      ))}
    </>
  );
}

/** Where each item is: what the list needs of a RowLayout. */
interface Tops {
  count: number;
  height: number;
  /** An item's top, with any room above it (a group's heading) in the item. */
  itemTop(index: number): number;
  /** The item at `y`: the first whose bottom is past it. `count` when `y` is past them all. */
  at(y: number): number;
}

/** The items' tops from their heights, added up once: for a list that isn't given its layout. */
function topsOf<T>(items: readonly T[], sizeOf: (item: T, index: number) => number): Tops {
  const count = items.length;
  const tops = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) tops[i + 1] = tops[i]! + sizeOf(items[i]!, i);
  return {
    count,
    height: tops[count]!,
    itemTop: (index) => tops[Math.max(0, Math.min(count, index))]!,
    at: (y) => {
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tops[mid + 1]! <= y) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    },
  };
}

/**
 * One item as `render` draws it, drawn again only when it's another item,
 * at another place, or `drawKey` or its `stamp` changes. Scrolling moves
 * the drawn window without the table drawing again, so the rows already
 * drawn are left as they are and only those coming on screen are drawn.
 * Without a stamp, `drawKey` is `render` itself: any drawing of the table
 * draws every row again.
 */
interface DrawnItemProps {
  item: unknown;
  index: number;
  renderer: { current: (item: never, index: number) => ReactNode };
  drawKey: unknown;
  stamp: readonly unknown[] | undefined;
}
const sameStamp = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
const DrawnItem = memo(
  function DrawnItem({ item, index, renderer }: DrawnItemProps) {
    return <>{renderer.current(item as never, index)}</>;
  },
  (a, b) => a.item === b.item && a.index === b.index && a.drawKey === b.drawKey && sameStamp(a.stamp, b.stamp),
);

/** The last move a list made of a page to settle it, for the lists beside it. */
const settles = new WeakMap<object, { to: number; shift: number; when: number }>();

/**
 * The rows on screen, placed in a body as tall as the list, or as tall as
 * NATIVE_MAX_LIST_HEIGHT when the list is taller still; the page's
 * scrolling is then mapped onto the whole list. (A million rows at the
 * standard height, 45 million points, is laid out as it is.)
 *
 * `shift` is how far the rows are from where the page is: the row at the
 * page's place plus `shift` is the one at the top of the screen. Scrolling
 * moves the rows a point a point, with the shift as it is. A jump (far in
 * one move) sets it by how far down the page is, so the page's whole
 * travel is the whole list. Two lists side by side hear the same scrolling
 * and so keep the same shift.
 */
function WindowedRows<T>({
  items,
  keyOf,
  sizeOf,
  render,
  version,
  raised,
  handle,
  onShown,
  layout: layoutOf,
  stampOf,
  drawKey,
  placeholder,
  page,
}: RowListProps<T> & { page: PageScroll }) {
  const renderer = useRef(render);
  renderer.current = render;
  const body = useRef<ComponentRef<typeof View> | null>(null);
  // Given its layout, the list asks it; otherwise the heights are added up
  // once for these items (`version` changes when a height could have).
  const given = layoutOf !== undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const added = useMemo(() => (given ? null : topsOf(items, sizeOf)), [given, items, version]);
  const layout: Tops = layoutOf ? layoutOf() : added!;
  const laidOut = Math.min(layout.height, NATIVE_MAX_LIST_HEIGHT);
  const extra = layout.height - laidOut;
  // What is drawn: a stretch of the list, in its own points, and the shift it is drawn at.
  const [drawn, setDrawn] = useState({ from: 0, to: 3 * DRAW_DISTANCE, shift: 0 });
  // The body's top within what the page scrolls; null until it's measured,
  // and taken as the page's own top meanwhile: the rows are drawn from the
  // first, which is right for a list that starts on the first screen, and
  // put right as soon as the page says where the list is.
  const top = useRef<number | null>(null);
  // Where the page was when last looked at; `jump` and `settled` are moves this list made itself.
  const last = useRef<{ at: number | null; jump: boolean; settled: number | null }>({ at: null, jump: false, settled: null });
  const now = useRef({ laidOut, extra, layout });
  now.current = { laidOut, extra, layout };
  const drawnShift = useRef(0);
  drawnShift.current = drawn.shift;

  /** How far the page is scrolled past the list's top, and how much of the list it shows. */
  const where = useCallback(() => {
    const { offset, height } = page.now();
    return { at: offset - (top.current ?? 0), page: height };
  }, [page]);

  // How fast the page was last moving, in points a millisecond (down is positive): Android's lead.
  const motion = useRef({ at: 0, when: 0, speed: 0 });
  const follow = useCallback(() => {
    const { at, page: screen } = where();
    if (screen <= 0) return;
    let ahead = DRAW_DISTANCE;
    let behind = DRAW_DISTANCE;
    if (TUNED) {
      const m = motion.current;
      const when = Date.now();
      const dt = when - m.when;
      // The list's own moves (a settle, a jump to a row) and long jumps aren't the reader's speed.
      const ownMove = last.current.jump || last.current.settled !== null || Math.abs(at - m.at) > 3 * screen;
      m.speed = !ownMove && dt > 0 && dt < 200 ? (at - m.at) / dt : 0;
      m.at = at;
      m.when = when;
      ahead = DRAW_DISTANCE + Math.min(MAX_LEAD, Math.abs(m.speed) * LEAD_MS);
      // Ahead of the scroll, as far as it will get while this draws; behind it, the usual distance.
      // (`ahead` is below the screen, `behind` above: swapped when scrolling up.)
      if (m.speed < 0) [ahead, behind] = [behind, ahead];
    }
    const { laidOut: height, extra: more } = now.current;
    const range = Math.max(1, height - screen);
    // The first look is where the page already was, not a jump to it: a list
    // that has just become this tall (rows still arriving) keeps its place.
    const jumped = last.current.jump || (last.current.at !== null && Math.abs(at - last.current.at) > 3 * screen);
    const atAnEnd = at <= 0 || at >= range - 0.5;
    const settled = last.current.settled;
    last.current = { at, jump: false, settled: null };
    setDrawn((was) => {
      const shift =
        more <= 0 ? 0 : settled !== null ? settled : jumped || atAnEnd ? more * Math.min(1, Math.max(0, at / range)) : Math.min(was.shift, more);
      const start = at + shift;
      return shift === was.shift && start - behind / 2 >= was.from && start + screen + ahead / 2 <= was.to
        ? was
        : { from: start - behind, to: start + screen + ahead, shift };
    });
  }, [where]);

  // Once scrolling rests, the page is put where the rows on screen are in the
  // whole list, with the rows left where they are: how far down the page is
  // then says how far down the table you are, and scrolling on never runs
  // out of body short of the table's end.
  const settle = useCallback(() => {
    if (top.current === null) return;
    const { at, page: screen } = where();
    const { laidOut: height, extra: more } = now.current;
    if (more <= 0) return;
    // Two lists side by side follow one page: the first to rest moves it, and
    // the other takes the same shift, not a second move.
    const moved = settles.get(page);
    if (moved && Date.now() - moved.when < 100 && Math.abs(at - moved.to) < 1) {
      last.current.settled = moved.shift;
      follow();
      return;
    }
    const settled = settledPlace(at, screen, height, more, drawnShift.current);
    if (!settled) return;
    last.current.settled = settled.shift;
    settles.set(page, { to: settled.to, shift: settled.shift, when: Date.now() });
    page.scrollBy(settled.to - at);
  }, [page, where, follow]);

  // Where the list starts in the page: measured as it's laid out, and again
  // when the page or what's in it changes size (something above the list
  // may have changed height).
  // Each asking replaces the one before; an answer to an old one is dropped.
  const asking = useRef<{ n: number; again: ReturnType<typeof setTimeout> | null }>({ n: 0, again: null });
  const measure = useCallback(() => {
    const ask = asking.current;
    const n = ++ask.n;
    if (ask.again) clearTimeout(ask.again);
    const tryAt = (attempt: number) => {
      let answered = false;
      const later = () => {
        if (ask.n !== n || attempt >= MEASURE_AGAIN_MS.length) return;
        if (ask.again) clearTimeout(ask.again);
        ask.again = setTimeout(() => tryAt(attempt + 1), MEASURE_AGAIN_MS[attempt]);
      };
      // A page that never answers is asked again as one that couldn't say.
      const waited = setTimeout(() => {
        if (!answered) later();
      }, MEASURE_WAIT_MS);
      void page.topOf(body.current).then((measured) => {
        answered = true;
        clearTimeout(waited);
        if (ask.n !== n) return;
        if (measured === null || !Number.isFinite(measured)) return later();
        if (ask.again) clearTimeout(ask.again);
        ask.again = null;
        top.current = measured;
        follow();
      });
    };
    tryAt(0);
  }, [page, follow]);
  useEffect(
    () => () => {
      asking.current.n++;
      if (asking.current.again) clearTimeout(asking.current.again);
    },
    [],
  );

  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | null = null;
    // Android: the window moves at most once a frame, however many scroll events the frame had.
    let frame: number | null = null;
    const stop = page.subscribe((what) => {
      if (what === "resize") return measure();
      if (rest) clearTimeout(rest);
      rest = setTimeout(settle, 160);
      if (!TUNED) return follow();
      if (frame === null)
        frame = requestAnimationFrame(() => {
          frame = null;
          follow();
        });
    });
    return () => {
      if (rest) clearTimeout(rest);
      if (frame !== null) cancelAnimationFrame(frame);
      stop();
    };
  }, [page, follow, settle, measure]);
  // A list that has changed (rows added, a height changed) is looked at again.
  useEffect(() => follow(), [follow, layout.count, layout.height]);

  const count = items.length;
  const first = count ? Math.min(layout.at(drawn.from), count - 1) : 0;
  const lastDrawn = count ? Math.min(layout.at(drawn.to), count - 1) : -1;

  const latestOnShown = useRef(onShown);
  latestOnShown.current = onShown;
  useEffect(() => {
    if (lastDrawn >= first) latestOnShown.current?.(first, lastDrawn);
  }, [first, lastDrawn]);

  useImperativeHandle(
    handle,
    () => ({
      scrollIndexIntoView: (index: number) => {
        if (top.current === null) return;
        const { at, page: screen } = where();
        const { laidOut: height, extra: more, layout: l } = now.current;
        const range = Math.max(1, height - screen);
        const itemTop = l.itemTop(index);
        const size = (index + 1 < l.count ? l.itemTop(index + 1) : l.height) - itemTop;
        // Already wholly on screen: left where it is.
        const shown = itemTop - drawnShift.current;
        if (more <= 0 && shown >= at && shown + size <= at + screen) return;
        // Where the page would be with the item in the middle of the screen, were the list its full height.
        const wanted = Math.max(0, itemTop - (screen - size) / 2);
        // Near the end, no further than the end is: a row centred there would leave the page scrolled past its rows.
        const to = more <= 0 ? Math.min(wanted, Math.max(0, height - screen) + PAST_END) : Math.min(range, wanted / (1 + more / range));
        last.current.jump = true;
        const by = to - at;
        page.scrollBy(by);
        // Nothing to scroll (already there): the shift is still set for it.
        if (Math.abs(by) < 0.5) follow();
      },
      // An item's own top is this plus where the layout puts it.
      top: () => (top.current === null ? null : page.windowTop() + top.current - drawnShift.current),
    }),
    [page, where, follow],
  );

  // The rows drawn sit in one box at the first of them, with each row in it
  // at its offset from there. The layout engine keeps positions, and snaps
  // them to pixels, as 32-bit floats: laid out 45 million points down, rows
  // were rounded to the nearest 4 and overlapped or left gaps. So the box is
  // laid out at a multiple of 4 (exact as a 32-bit float up to 67 million),
  // and a transform, which isn't laid out, moves it the rest of the way; the
  // offsets in the box are small, so every row is where it should be. The
  // box has its rows' height: AppKit draws a view's text only when its
  // frame is on screen, and a box of no height at the top left the Mac's
  // rows farther down with their colours but no words.
  //
  // A size is rounded too, as the difference of its two edges where they
  // are: laid out 45 million points down, a row's height and a cell's
  // line came out a multiple of 4 (#518). The Mac's layout engine is
  // patched to take the difference first (apps/desktop's react-native-macos
  // patch); iOS and Android link React Native prebuilt, where it can't be.
  // They draw a view whatever its frame, so there the box stays at the
  // top, moved all the way by the transform, and nothing is laid out far down.
  const base = count && lastDrawn >= first ? Math.max(0, layout.itemTop(first) - drawn.shift) : 0;
  const laidAt = Platform.OS === "macos" ? Math.floor(base / 4) * 4 : 0;
  const span = count && lastDrawn >= first ? (lastDrawn + 1 < count ? layout.itemTop(lastDrawn + 1) : layout.height) - drawn.shift - base : 0;
  // Rows are recycled: each is keyed by a slot, its place modulo how many
  // slots there are, so a row scrolled off one end and the row coming on at
  // the other share a key, and React gives the first one's views the second
  // one's values instead of making them again. Slots only grow (a change of
  // count changes keys, which remakes rows), so the rows drawn, a run of
  // places, never share one. The raised row (the selected one) keeps a key
  // of its own: what's being typed in it stays with its row.
  const slots = useRef(0);
  const drawnCount = lastDrawn - first + 1;
  if (drawnCount > slots.current) slots.current = Math.ceil(drawnCount / 16) * 16;
  const rows: ReactNode[] = [];
  for (let i = first; i <= lastDrawn; i++) {
    const item = items[i]!;
    const itemTop = layout.itemTop(i);
    const height = (i + 1 < count ? layout.itemTop(i + 1) : layout.height) - itemTop;
    rows.push(
      <View
        key={raised?.(item) ? `raised:${keyOf(item)}` : `slot:${i % slots.current}`}
        style={{ position: "absolute", top: itemTop - drawn.shift - base, left: 0, right: 0, height, zIndex: raised?.(item) ? 1 : 0 }}
      >
        <DrawnItem item={item} index={i} renderer={renderer} drawKey={stampOf ? drawKey : render} stamp={stampOf?.(item)} />
      </View>,
    );
  }
  return (
    <View ref={body} onLayout={measure} style={{ height: laidOut }}>
      {TUNED && placeholder && count > 0 && (
        <>
          {/* Above the rows drawn, lined up with the first of them; below, with the last. */}
          <Placeholder spec={placeholder} top={0} height={base} from="bottom" />
          <Placeholder spec={placeholder} top={base + span} height={laidOut - base - span} from="top" />
        </>
      )}
      {/* Named for the Mac app's scrolling run (TableScrollBench), which measures how much of the list's place on screen this box covers. */}
      <View nativeID="table-rows" style={{ position: "absolute", top: laidAt, left: 0, right: 0, height: span, transform: [{ translateY: base - laidAt }] }}>
        {rows}
      </View>
    </View>
  );
}

/** How far past the rows drawn the empty rows reach, in points: past what a fling covers while the rows are drawn. */
const PLACEHOLDER_REACH = DRAW_DISTANCE + MAX_LEAD;

/**
 * Empty rows: a row's rule every row's height and the lines between the
 * columns, reaching PLACEHOLDER_REACH from the rows drawn (`from` says which
 * edge they meet). Plain views, made once for a look and moved as one box
 * as the rows drawn move: what's shown where the list's own rows aren't
 * drawn yet (Android), costing next to nothing to scroll past.
 */
function Placeholder({ spec, top, height, from }: { spec: NonNullable<RowListProps<unknown>["placeholder"]>; top: number; height: number; from: "top" | "bottom" }) {
  const dark = useColorScheme() === "dark";
  const rule = dark ? spec.rule.dark : spec.rule.light;
  const count = Math.ceil(PLACEHOLDER_REACH / spec.rowHeight);
  const reach = count * spec.rowHeight;
  const lines = useMemo(
    () => (
      <>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={{ position: "absolute", left: 0, right: 0, top: (i + 1) * spec.rowHeight - spec.ruleWidth, height: spec.ruleWidth, backgroundColor: rule }} />
        ))}
        {spec.columns?.map((x) => (
          <View key={`c${x}`} style={{ position: "absolute", top: 0, bottom: 0, left: x - spec.ruleWidth, width: spec.ruleWidth, backgroundColor: rule }} />
        ))}
      </>
    ),
    // The columns by value: the table makes its placeholder afresh each time it draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, spec.rowHeight, spec.ruleWidth, spec.columns?.join(","), rule],
  );
  if (height <= 0) return null;
  // Lined up with the rows drawn at the edge they meet, and no further than the list goes.
  const shown = Math.min(height, reach);
  const boxTop = from === "top" ? top : top + height - reach;
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: from === "top" ? top : top + height - shown, left: 0, right: 0, height: shown, overflow: "hidden" }}>
      <View style={{ position: "absolute", top: boxTop - (from === "top" ? top : top + height - shown), left: 0, right: 0, height: reach }}>{lines}</View>
    </View>
  );
}
