/**
 * Native (iOS, Android, macOS): a card kept only while it's near the screen,
 * in a page that says where it is scrolled (PageScrollContext). Without one,
 * it's always drawn.
 *
 * A card's height is known only once it has been drawn, so each is drawn
 * once. Let go, it leaves an empty place as tall as it was, and the page's
 * length and what's on screen don't move. Drawn, a card is some fifteen
 * native views, and React keeps several times that for them: a hundred cards
 * held about 80 MB on a phone that shows three.
 */
import { useContext, useReducer, useRef, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import type { Reach } from "../nearPage";
import { PageScrollContext, type PageScroll } from "../pageScroll";
import type { NearCardProps } from "./NearCard.types";
import { useNearPage } from "./useNearPage";
export type { NearCardProps } from "./NearCard.types";

/** Farther than a picture's: a card takes longer to draw than its picture's place does. */
const REACH: Reach = { ahead: 2, letGo: 2.75 };

export function NearCard({ children }: NearCardProps) {
  const page = useContext(PageScrollContext);
  return page ? <Near page={page}>{children}</Near> : <>{children()}</>;
}

function Near({ page, children }: { page: PageScroll; children: () => ReactNode }) {
  const { near, place, onLayout } = useNearPage(page, true, REACH);
  // As it was last drawn. At another width (a turned phone, more cards to a row) that height says nothing.
  const size = useRef<{ width: number; height: number } | null>(null);
  const [, again] = useReducer((n: number) => n + 1, 0);
  const drawn = near || size.current === null;
  return (
    <View
      ref={place}
      onLayout={(e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        if (drawn) {
          size.current = { width, height };
          if (!near) again();
        } else if (Math.abs(width - size.current!.width) > 0.5) {
          size.current = null;
          again();
        }
        onLayout(e);
      }}
      // As tall as the row's tallest card, as the card in it is.
      style={drawn ? { flexGrow: 1 } : { flexGrow: 1, height: size.current!.height }}
    >
      {drawn ? children() : null}
    </View>
  );
}
