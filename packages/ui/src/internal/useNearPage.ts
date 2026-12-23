/** Native: whether a view is near what's on screen (nearPage.ts), followed as the page scrolls and changes size. */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import type { LayoutChangeEvent, View } from "react-native";
import { isNearPage, type Reach } from "../nearPage";
import type { PageScroll } from "../pageScroll";

/** A page changing size tells every place in it at once, often several times over: each asks where it is after the last. */
const SETTLE_MS = 60;

/** `from` is the answer until the view has been laid out and found in the page. */
export function useNearPage(page: PageScroll, from: boolean, reach?: Reach) {
  const place = useRef<ComponentRef<typeof View> | null>(null);
  const at = useRef<{ top: number | null; height: number }>({ top: null, height: 0 });
  const [near, setNear] = useState(from);
  const look = useCallback(() => {
    const { top, height } = at.current;
    if (top !== null) setNear((was) => isNearPage(top, height, page.now(), was, reach));
  }, [page, reach]);
  const asking = useRef<ReturnType<typeof setTimeout> | null>(null);
  const measure = useCallback(() => {
    void page.topOf(place.current).then((top) => {
      if (top === null || !Number.isFinite(top)) {
        // Where it is can't be told: drawn, rather than left empty.
        if (at.current.top === null && place.current) setNear(true);
        return;
      }
      at.current.top = top;
      look();
    });
  }, [page, look]);
  useEffect(() => {
    const stop = page.subscribe((what) => {
      if (what === "scroll") return look();
      if (asking.current) clearTimeout(asking.current);
      asking.current = setTimeout(measure, SETTLE_MS);
    });
    return () => {
      stop();
      if (asking.current) clearTimeout(asking.current);
    };
  }, [page, look, measure]);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      at.current.height = e.nativeEvent.layout.height;
      measure();
    },
    [measure],
  );
  return { near, place, onLayout };
}
