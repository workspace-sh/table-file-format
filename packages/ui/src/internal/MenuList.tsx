/**
 * The list a drawn menu opens, over everything in the app's `Portal`: kept
 * inside the window and scrolled within itself, opened with one of its lines
 * in view and the keyboard on it. Up and down move between lines; a click
 * outside dismisses it. What a line is, and what picking it does, is the
 * caller's: one choice (DrawnSelect), or several ticked (views.tsx' ListCell).
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { html, css } from "react-strict-dom";
import { measureAnchor, type AnchorRect } from "./measureAnchor";
import { MenuScroller } from "./MenuScroller";
import type { MenuScrollerHandle } from "./MenuScroller.types";
import { Portal } from "./Portal";
import { nearMenu, openedAt, placeMenu, revealedAt } from "./selectMenu";

export interface MenuKeyEvent {
  key: string;
  shiftKey?: boolean;
  target?: unknown;
  preventDefault?: () => void;
}

/** What a line's button is given: `ref` to be reached by the keyboard, and `near` once it's on screen or nearly. */
export interface MenuLine {
  ref: (el: unknown) => void;
  near: boolean;
}

export interface MenuListProps {
  /** What it opens from, as measured. */
  anchor: AnchorRect;
  labels: readonly string[];
  /** Every line's height, which the caller's own are. */
  itemHeight: number;
  /** The width of what's before each name. */
  mark?: number;
  /** Above or below what it opens from, never over it: for a list that stays open while that changes. */
  beside?: boolean;
  /** The line it opens at. */
  startAt: number;
  multiple?: boolean;
  onDismiss: () => void;
  /** Keys but up, down and, with `letters`, the letters that start a name. */
  onKey: (e: MenuKeyEvent) => void;
  letters?: boolean;
  children: (at: number, line: MenuLine) => ReactElement;
}

export function MenuList({ anchor, labels, itemHeight, mark = 0, beside = false, startAt, multiple = false, onDismiss, onKey, letters = false, children }: MenuListProps) {
  // The space overlays have, measured from the backdrop that fills it.
  // (useWindowDimensions is the screen, not the window, on macOS.) The list
  // waits for it, so it's placed once, in the right place.
  const [bounds, setBounds] = useState<AnchorRect | null>(null);
  const lines = useRef<({ focus?: () => void } | null)[]>([]);
  const scroller = useRef<MenuScrollerHandle>(null);
  const { top, left, width, height } = placeMenu(
    bounds ? { ...anchor, top: anchor.top - bounds.top, left: anchor.left - bounds.left } : anchor,
    labels,
    bounds ?? { width: 0, height: 0 },
    { itemHeight, mark, beside },
  );
  // How far down the list is; and by halves of its height, for what's near.
  const down = useRef(0);
  const [scrolled, setScrolled] = useState<number | null>(null);
  const near = scrolled ?? openedAt(startAt, itemHeight, height);
  const scrollTo = (y: number) => {
    down.current = y;
    scroller.current?.scrollTo(y);
  };
  const go = (at: number) => {
    const y = revealedAt(at, itemHeight, down.current, height);
    if (y !== down.current) scrollTo(y);
    lines.current[at]?.focus?.();
  };

  useEffect(() => {
    if (!bounds) return;
    // After the list's first layout, or the scroll is ignored.
    const frame = requestAnimationFrame(() => {
      scrollTo(openedAt(startAt, itemHeight, height));
      lines.current[startAt]?.focus?.();
    });
    return () => cancelAnimationFrame(frame);
    // Only as the list appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds]);

  const onKeyDown = (e: MenuKeyEvent) => {
    const at = lines.current.findIndex((el) => el === e.target);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault?.();
      go(Math.max(0, Math.min(labels.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (letters && e.key.length === 1 && e.key !== " ") {
      // A letter goes to the next name that starts with it, as a browser's own list does.
      const after = [...labels.keys()].map((i) => (at + 1 + i) % labels.length);
      const next = after.find((i) => labels[i]!.toLowerCase().startsWith(e.key.toLowerCase()));
      if (next !== undefined) go(next);
    } else onKey(e);
  };

  return (
    <Portal>
      <html.div
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          if (el && !bounds) void measureAnchor(el).then(setBounds);
        }}
        style={styles.backdrop}
        onClick={onDismiss}
      />
      {bounds && (
        <html.div role="listbox" {...(multiple ? { "aria-multiselectable": true } : {})} onKeyDown={onKeyDown} style={[styles.menu, styles.menuAt(top, left, width, height)]}>
          <MenuScroller
            ref={scroller}
            onScroll={(y) => {
              down.current = y;
              setScrolled(Math.round(y / (height / 2)) * (height / 2));
            }}
          >
            {labels.map((_, i) =>
              children(i, {
                ref: (el) => {
                  lines.current[i] = el as { focus?: () => void } | null;
                },
                near: nearMenu(i, itemHeight, near, height),
              }),
            )}
          </MenuScroller>
        </html.div>
      )}
    </Portal>
  );
}

const styles = css.create({
  // Above every other overlay (popovers 50, body editor 100, cell notes 1000):
  // a select's menu is opened from inside them. `fixed`, as what it opens from is measured in the window: a
  // page scrolled down had it a page too high. (On native, the app's PortalHost, which doesn't scroll.)
  backdrop: {
    position: "fixed",
    zIndex: 1999,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "transparent",
  },
  menu: {
    position: "fixed",
    zIndex: 2000,
    // With the border, selectMenu's MENU_PADDING: StyleX styles take literals, not imported constants.
    boxSizing: "border-box",
    paddingBlock: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    display: "flex",
    flexDirection: "column",
    boxShadow: "0 6px 24px rgba(0, 0, 0, 0.18)",
    borderColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#2c2c31",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#1c1c1f",
    },
  },
  menuAt: (top: number, left: number, width: number, height: number) => ({
    top,
    left,
    width,
    height,
  }),
});
