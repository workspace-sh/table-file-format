// The embed's frame and dialog on React Native (iOS, Android, macOS): a
// scroll view of its own, which is the page its rows are drawn and
// recycled in (PageScrollContext), as tall as what it holds up to the
// limit; and the platform's alert for a question. See embedView.shared.tsx.
// The frame runs over the host page's side margins to the screen's edges
// (PageGutter, as table-ui's Bleed does), so a view that scrolls sideways
// inside it isn't cut off at the margin; what it holds starts and ends in
// line with the page. A host that gives no PageGutter gets no bleed.
// It holds still while something in it is dragged, and has the host's page
// hold still too (PageScroll.lock), and fades in once it has its size.

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode, type ComponentRef } from "react";
import { Alert, Animated, Platform, ScrollView, View, type GestureResponderEvent } from "react-native";
import { LayoutChannel, PageFoot, PageGutter, PageScrollContext, layoutChannel, pageScrollOver } from "@workspace.sh/table-ui";

import type { Confirm } from "./confirm.ts";
import { EMBED_MAX_HEIGHT, TableEmbedWith, type EmbedFrameProps as FrameProps, type EmbedIndex, type TableEmbedProps } from "./embedView.shared.tsx";

export { EMBED_MAX_HEIGHT, type EmbedIndex, type TableEmbedProps };

/** How long what the frame holds keeps the same size before it's shown: its columns are measured after it first lays out. */
const SETTLE_MS = 120;

// React Native for macOS doesn't run an opacity animation on the native
// driver: the view stays at 0, and the table is never seen. Nor is it faded
// in JS there: a JS-driven animation sets its view's props outside a render
// (setNativeProps), which Fabric doesn't guard against the window's own
// layout, and a window being resized while a table faded in crashed the app.
// On the Mac what the frame holds is shown, in a render, without a fade.
const FADES = Platform.OS !== "macos";

/** How far a finger may move and still have tapped, in points. */
const TAP_SLOP = 10;

function Frame({ limit, children, onTouched, onSettled }: FrameProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // The host's page, if it has one: held still too while something in the
  // table is dragged, or the document would scroll under the finger.
  const outer = useContext(PageScrollContext);
  const outerRef = useRef(outer);
  outerRef.current = outer;
  const [locked, setLocked] = useState(false);
  const page = useMemo(
    () =>
      pageScrollOver(scroller, {
        lock: (on) => {
          setLocked(on);
          outerRef.current?.lock?.(on);
        },
      }),
    [],
  );
  // What it holds, measured: the frame is that tall, up to the limit.
  const [held, setHeld] = useState(0);
  const toldSettled = useRef(onSettled);
  toldSettled.current = onSettled;
  // Where a finger came down, until it lifts: a tap is one that lifts where it landed. A finger that
  // lands on the frame to scroll the page isn't one, so scrolling past a preview doesn't wake its table.
  const landed = useRef<{ x: number; y: number } | null>(null);
  const touching = !onTouched
    ? {}
    : Platform.OS === "macos"
      ? // A click.
        { onTouchStart: onTouched }
      : {
          onTouchStart: (e: GestureResponderEvent) => {
            landed.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          },
          onTouchEnd: (e: GestureResponderEvent) => {
            const at = landed.current;
            landed.current = null;
            if (at && Math.abs(e.nativeEvent.pageX - at.x) < TAP_SLOP && Math.abs(e.nativeEvent.pageY - at.y) < TAP_SLOP) onTouched();
          },
          // The page, or a view inside, took the finger: not a tap.
          onTouchCancel: () => {
            landed.current = null;
          },
          // The frame itself scrolled by the finger.
          onScrollBeginDrag: onTouched,
        };
  // Shown once what it holds has stopped changing size (its columns are
  // measured after the first layout, which changes its height again): until
  // then the frame keeps one height and draws nothing, so the document
  // around it moves once, not at every step, and the table fades in.
  const [settled, setSettled] = useState(false);
  const shown = useRef(new Animated.Value(0)).current;
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (settling.current && clearTimeout(settling.current)), []);
  const width = useRef(0);
  // What's in this frame hears of its width changing, and nothing else does.
  const [channel] = useState(layoutChannel);
  const gutter = useContext(PageGutter);
  const height = settled ? Math.min(held || limit, limit) : limit;
  return (
    <View style={{ height, marginHorizontal: -gutter }}>
    <ScrollView
      ref={scroller}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: gutter }}
      nestedScrollEnabled
      // It scrolls only when it holds more than it shows; held still while
      // something in it is dragged. A frame that bounced when everything
      // fitted took the swipes meant for the document.
      scrollEnabled={!locked}
      alwaysBounceVertical={false}
      bounces={held > limit}
      scrollEventThrottle={16}
      // Tapped or scrolled by a finger; clicked or scrolled by the Mac's wheel: for a preview to give way.
      {...touching}
      onScroll={(e) => {
        page.onScroll(e);
        // The wheel; not the frame put at its top as it lays out.
        if (Platform.OS === "macos" && e.nativeEvent.contentOffset.y !== 0) onTouched?.();
      }}
      onLayout={(e) => {
        page.onLayout(e);
        // A new width (the phone turned, the window resized): the table's
        // columns are measured again for it.
        const w = e.nativeEvent.layout.width;
        if (w !== width.current) {
          width.current = w;
          channel.notify();
        }
      }}
      onContentSizeChange={(_w, h) => {
        page.onContentSizeChange();
        setHeld(h);
        if (settled) return;
        if (settling.current) clearTimeout(settling.current);
        settling.current = setTimeout(() => {
          setSettled(true);
          toldSettled.current?.();
          if (FADES) Animated.timing(shown, { toValue: 1, duration: 180, useNativeDriver: true }).start();
        }, SETTLE_MS);
      }}
    >
      <PageScrollContext.Provider value={page.pageScroll}>
        <LayoutChannel.Provider value={channel.listen}>
          <Animated.View style={{ opacity: FADES ? shown : settled ? 1 : 0 }}>{children}</Animated.View>
        </LayoutChannel.Provider>
      </PageScrollContext.Provider>
    </ScrollView>
    {/* A table taller than its frame is added to from the frame's own foot, never the screen's. */}
    {settled ? <PageFoot page={page.pageScroll} scroller={scroller} {...(onTouched ? { onTouched } : {})} /> : null}
    </View>
  );
}

function ask(confirm: Confirm, answer: (response: string) => void) {
  Alert.alert(
    confirm.heading,
    confirm.body || undefined,
    confirm.responses.map((r) => ({
      text: r.label,
      style: r.id === "cancel" ? ("cancel" as const) : r.destructive ? ("destructive" as const) : ("default" as const),
      onPress: () => answer(r.id),
    })),
  );
}

export function TableEmbed(props: TableEmbedProps) {
  return TableEmbedWith(props, Frame, ask);
}
