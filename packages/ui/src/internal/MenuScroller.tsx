/** What a drawn menu's choices scroll in. Vite picks `MenuScroller.web.tsx`. */
import { forwardRef, useImperativeHandle, useRef, type ComponentRef } from "react";
import { ScrollView } from "react-native";
import type { MenuScrollerHandle, MenuScrollerProps } from "./MenuScroller.types";

export const MenuScroller = forwardRef<MenuScrollerHandle, MenuScrollerProps>(function MenuScroller({ onScroll, children }, ref) {
  const view = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => ({ scrollTo: (y) => view.current?.scrollTo({ y, animated: false }) }));
  return (
    <ScrollView ref={view} {...(onScroll ? { scrollEventThrottle: 50, onScroll: (e) => onScroll(e.nativeEvent.contentOffset.y) } : {})}>
      {children}
    </ScrollView>
  );
});
