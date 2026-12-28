/**
 * Native: the page's foot, over the scroll view it's given: a view's "+ New"
 * while the end of the view is further down (pinnedAdd.ts). Nothing is drawn
 * as the page scrolls: it's told only when the line comes, goes or says
 * something else. On iOS the line then follows the page on the native thread
 * from the point where its own place reaches the foot, so it lands on that
 * place exactly and the two are never seen apart.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Keyboard, PanResponder, Platform, Pressable, StyleSheet, Text, useColorScheme } from "react-native";

import { PageGutter } from "../pageGutter";
import type { PageScroll } from "../pageScroll";
import { footSettlesAt, isAtFoot } from "../pageFoot";
import { screenBackground } from "./screenBackground";

/** One row high, as the line is in its own place. */
export const FOOT_LINE_HEIGHT = 44;
/** iOS: while the page is scrolling, how much past its place the line is kept, lying on it, so it's there before a scroll back needs it. */
const LINGERS = Platform.OS === "ios" ? 300 : 0;
/** How long a page has been still when it's at rest: the line's own place then says it alone. */
const REST_MS = 160;
/** Whatever is on the page changes size many times over as it's laid out: asked after the last. */
const SETTLE_MS = 60;
/** How far a finger goes before it's dragging the page, not pressing the line. */
const DRAGS_AT = 6;
/** How far a flick carries for its speed, as a scroll view's own does at its normal rate (1 / (1 - 0.998)). */
const CARRIES_MS = 500;

export interface PageFootProps {
  page: PageScroll;
  /** The scroll view the page is. */
  scroller: { current: unknown };
  /** What covers the page's foot (a floating bar, the home indicator): the line is above it. */
  inset?: number;
  /** The page's colour, where it isn't the system's: the rows mustn't show through the words. */
  background?: string;
  /** The line was pressed, before it adds: a preview gives way to its table. */
  onTouched?: () => void;
}

export function PageFoot({ page, scroller, inset = 0, background, onTouched }: PageFootProps) {
  const foot = page.foot!;
  const line = useSyncExternalStore(foot.subscribe, foot.get, foot.get);
  const gutter = useContext(PageGutter);
  const dark = useColorScheme() === "dark";
  const [shown, setShown] = useState<{ label: string; end: number; height: number } | null>(null);
  const end = useRef<number | null>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const up = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setTyping(true));
    const down = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setTyping(false));
    return () => {
      up.remove();
      down.remove();
    };
  }, []);

  // iOS: how far the page is scrolled, on the native thread.
  const offset = useRef(new Animated.Value(0)).current;

  const look = useCallback((moving = false) => {
    const now = page.now();
    // At rest, put right: a page moved some other way (another view's place put back) may not have said so there.
    if (!moving) offset.setValue(now.offset);
    const at = end.current;
    const on = line && at !== null && now.height > 0 && isAtFoot(at + (line.settles && moving ? LINGERS : 0), now, inset);
    const label = on ? line.labelAt(now.offset + now.height - inset - FOOT_LINE_HEIGHT) : null;
    setShown((was) => (label === null ? null : was && was.label === label && was.end === at && was.height === now.height ? was : { label, end: at!, height: now.height }));
  }, [page, line, inset, offset]);

  useEffect(() => {
    end.current = null;
    setShown(null);
    if (!line) return;
    let current = true;
    let asking: ReturnType<typeof setTimeout> | null = null;
    let rest: ReturnType<typeof setTimeout> | null = null;
    const scrolled = () => {
      look(true);
      if (rest) clearTimeout(rest);
      rest = setTimeout(() => look(), REST_MS);
    };
    const measure = () =>
      void page.topOf(line.end.current).then((top) => {
        if (!current) return;
        if (top !== null && Number.isFinite(top)) end.current = top;
        look();
      });
    const later = () => {
      if (asking) clearTimeout(asking);
      asking = setTimeout(measure, SETTLE_MS);
    };
    measure();
    later();
    const stop = page.subscribe((what) => (what === "scroll" ? scrolled() : later()));
    return () => {
      current = false;
      if (asking) clearTimeout(asking);
      if (rest) clearTimeout(rest);
      stop();
    };
  }, [page, line, look]);

  const pinned = shown !== null;
  useEffect(() => {
    if (Platform.OS !== "ios" || !pinned) return;
    offset.setValue(page.now().offset);
    const view = scroller.current as { getNativeScrollRef?: () => unknown } | null;
    const attached = (Animated as unknown as { attachNativeEvent(view: unknown, event: string, map: unknown[]): { detach(): void } }).attachNativeEvent(
      view?.getNativeScrollRef?.() ?? view,
      "onScroll",
      [{ nativeEvent: { contentOffset: { y: offset } } }],
    );
    return () => attached.detach();
  }, [pinned, page, scroller, offset]);

  // The line lies over the page, so a drag that starts on it never reaches the scroll view: it moves the page itself. Not a Mac's: a mouse's drag scrolls nothing there, and its wheel reaches the page.
  const drag = useMemo(() => {
    let from = 0;
    const to = (y: number, animated: boolean) => (scroller.current as { scrollTo?: (at: { y: number; animated: boolean }) => void } | null)?.scrollTo?.({ y: Math.max(0, y), animated });
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => Platform.OS !== "macos" && Math.abs(g.dy) > DRAGS_AT && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: (_e, g) => (from = page.now().offset + g.dy),
      onPanResponderMove: (_e, g) => to(from - g.dy, false),
      onPanResponderRelease: (_e, g) => Math.abs(g.vy) > 0.1 && to(from - g.dy - g.vy * CARRIES_MS, true),
      onPanResponderTerminationRequest: () => false,
    });
  }, [page, scroller]);

  if (!shown || !line || line.away || typing) return null;
  const settles = footSettlesAt(shown.end, shown.height, inset);
  const move =
    Platform.OS === "ios" && line.settles
      ? { transform: [{ translateY: offset.interpolate({ inputRange: [settles, settles + 1], outputRange: [0, -1], extrapolateLeft: "clamp", extrapolateRight: "extend" }) }] }
      : null;
  const press = () => {
    onTouched?.();
    const now = page.now();
    line.add(now.offset + now.height - inset - FOOT_LINE_HEIGHT);
  };
  return (
    <Animated.View {...drag.panHandlers} style={[styles.foot, { bottom: inset, backgroundColor: background ?? screenBackground ?? (dark ? "#1c1c1e" : "#ffffff"), borderTopColor: dark ? "#26262b" : "#e5e5ea" }, move]}>
      <Pressable accessibilityRole="button" accessibilityLabel={shown.label} onPress={press} style={[styles.line, { paddingHorizontal: gutter + 16 }]}>
        <Text numberOfLines={1} style={[styles.label, { color: dark ? "#8e8e93" : "#6e6e73" }]}>{`+ ${shown.label}`}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  foot: { position: "absolute", left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth },
  line: { height: FOOT_LINE_HEIGHT, justifyContent: "center" },
  label: { fontSize: 14 },
});
