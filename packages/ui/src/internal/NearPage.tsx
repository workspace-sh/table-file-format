/**
 * Native (iOS, Android, macOS): a place in the page whose content is drawn
 * only while it's near the screen (nearPage.ts), in a page that says where it
 * is scrolled (PageScrollContext). Without one, it's always drawn, as before.
 */
import { useCallback, useContext, useEffect, useRef, useState, type ComponentRef } from "react";
import { View } from "react-native";
import { isNearPage } from "../nearPage";
import { PageScrollContext, type PageScroll } from "../pageScroll";
import type { NearPageProps } from "./NearPage.types";
export type { NearPageProps } from "./NearPage.types";

/** A page changing size tells every place in it at once, often several times over: each asks where it is after the last. */
const SETTLE_MS = 60;

export function NearPage({ aspectRatio, children }: NearPageProps) {
  const page = useContext(PageScrollContext);
  return page ? <Near page={page} aspectRatio={aspectRatio}>{children}</Near> : <View style={{ width: "100%", aspectRatio }}>{children}</View>;
}

function Near({ page, aspectRatio, children }: NearPageProps & { page: PageScroll }) {
  const place = useRef<ComponentRef<typeof View> | null>(null);
  const at = useRef<{ top: number | null; height: number }>({ top: null, height: 0 });
  const [near, setNear] = useState(false);
  const look = useCallback(() => {
    const { top, height } = at.current;
    if (top !== null) setNear((was) => isNearPage(top, height, page.now(), was));
  }, [page]);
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
  return (
    <View
      ref={place}
      onLayout={(e) => {
        at.current.height = e.nativeEvent.layout.height;
        measure();
      }}
      style={{ width: "100%", aspectRatio }}
    >
      {near ? children : null}
    </View>
  );
}
