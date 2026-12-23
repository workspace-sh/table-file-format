/**
 * Native (iOS, Android, macOS): a place in the page whose content is drawn
 * only while it's near the screen (nearPage.ts), in a page that says where it
 * is scrolled (PageScrollContext). Without one, it's always drawn, as before.
 */
import { useContext } from "react";
import { View } from "react-native";
import { PageScrollContext, type PageScroll } from "../pageScroll";
import type { NearPageProps } from "./NearPage.types";
import { useNearPage } from "./useNearPage";
export type { NearPageProps } from "./NearPage.types";

export function NearPage({ aspectRatio, children }: NearPageProps) {
  const page = useContext(PageScrollContext);
  return page ? <Near page={page} aspectRatio={aspectRatio}>{children}</Near> : <View style={{ width: "100%", aspectRatio }}>{children}</View>;
}

function Near({ page, aspectRatio, children }: NearPageProps & { page: PageScroll }) {
  const { near, place, onLayout } = useNearPage(page, false);
  return (
    <View ref={place} onLayout={onLayout} style={{ width: "100%", aspectRatio }}>
      {near ? children : null}
    </View>
  );
}
