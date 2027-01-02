/** What a drawn menu's choices scroll in, in a browser. */
import { forwardRef, useImperativeHandle, useRef } from "react";
import { html, css } from "react-strict-dom";
import type { MenuScrollerHandle, MenuScrollerProps } from "./MenuScroller.types";

export const MenuScroller = forwardRef<MenuScrollerHandle, MenuScrollerProps>(function MenuScroller({ onScroll, children }, ref) {
  const view = useRef<HTMLDivElement | null>(null);
  useImperativeHandle(ref, () => ({
    scrollTo: (y) => {
      if (view.current) view.current.scrollTop = y;
    },
  }));
  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <html.div ref={view as any} onScroll={onScroll && (() => onScroll(view.current?.scrollTop ?? 0))} style={styles.scroller}>
      {children}
    </html.div>
  );
});

const styles = css.create({
  // At its end, the page behind stays where it is.
  scroller: { height: "100%", overflowY: "auto", overscrollBehavior: "contain" },
});
