/**
 * Web variant — Vite picks this; Metro picks `.tsx`.
 *
 * Uses pointer events with `setPointerCapture` for full-lifecycle
 * tracking: once the user presses down, the captured element
 * receives every subsequent pointermove and pointerup, regardless
 * of which DOM node the cursor is over. That's exactly the
 * semantics we need for drag-and-drop, without needing a window-
 * level listener or to chase events through deep nesting.
 *
 * Event payload normalised to `{ pageX, pageY }` — same shape as
 * the native variant, so consumers don't branch on platform.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { css, html } from "react-strict-dom";
import { edgeScroller } from "./edgeScroller";

export interface DragEvent {
  pageX: number;
  pageY: number;
}

export interface DragHandleProps {
  children?: ReactNode;
  onDragStart?: (e: DragEvent) => void;
  onDragMove?: (e: DragEvent) => void;
  onDragEnd?: (e: DragEvent) => void;
  /**
   * Accepted for API parity with the native variant. On web with mouse
   * input there's no scroll-vs-drag ambiguity to resolve, so it's a
   * no-op here. Touch-web users may want this eventually — defer.
   */
  longPressMs?: number;
  /**
   * Render as a thin grab strip along one edge of the nearest
   * positioned ancestor, instead of wrapping `children` — the resize
   * handle on a column's end edge (the right, or the left in a
   * right-to-left layout) or a row's bottom edge.
   */
  edge?: "end" | "bottom";
  /** A double click on the handle, without dragging. */
  onDoubleTap?: () => void;
  /** Accepted for parity with native; a pointer press already belongs to the handle. */
  grabOnTouch?: boolean;
  /** Show the edge's line though the pointer isn't over it: the same edge is being dragged elsewhere. */
  lit?: boolean;
  /** Accepted for parity with native, where a column line's strip straddles it; the web's strip lies inside. */
  straddle?: boolean;
}

// An edge's line: faint while the pointer is over it, so it doesn't
// flash across the table as the pointer passes, and full while dragged.
const HOVER_LINE = "rgba(10, 132, 255, 0.35)";

const edgeStyles = css.create({
  // A column's edge: 8 wide to find with a pointer, and a line on its
  // end edge as the pointer comes over it and while it's dragged, so
  // there's something to see before it's grabbed.
  end: {
    position: "absolute",
    top: 0,
    bottom: 0,
    insetInlineEnd: 0,
    width: 8,
    cursor: "col-resize",
    zIndex: 4,
    borderInlineEndWidth: 2,
    borderInlineEndStyle: "solid",
    borderInlineEndColor: {
      default: "transparent",
      ":hover": HOVER_LINE,
    },
  },
  endDragging: {
    borderInlineEndColor: "#0a84ff",
  },
  // A row's edge, as a column's: inside the row's bottom edge, its line
  // on that edge.
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 6,
    cursor: "row-resize",
    zIndex: 2,
    borderBottomWidth: 2,
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "transparent",
      ":hover": HOVER_LINE,
    },
  },
  bottomDragging: {
    borderBottomColor: "#0a84ff",
  },
});

/**
 * How far the pointer must move before a press becomes a drag. Below
 * it the press is a click: nothing is captured, so the click reaches
 * whatever was pressed (a row, a badge, a link) as usual.
 */
const DRAG_THRESHOLD_PX = 4;

interface PointerEventLike {
  clientX: number;
  clientY: number;
  pointerId: number;
  button?: number;
  target?: unknown;
  currentTarget: {
    setPointerCapture?: (id: number) => void;
    releasePointerCapture?: (id: number) => void;
  };
  preventDefault?: () => void;
}

/** The web draws a dragged card's floating copy itself. */
export const dragsBySystem = (_longPressMs: number | undefined): boolean => false;

export function DragHandle({
  children,
  onDragStart,
  onDragMove,
  onDragEnd,
  edge,
  onDoubleTap,
  lit,
}: DragHandleProps) {
  const activeRef = useRef(false);
  /** The pressed element, and where the pointer last was: what edge scrolling follows. */
  const sourceRef = useRef<Element | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const moveRef = useRef(onDragMove);
  moveRef.current = onDragMove;
  /** Detaches the window listeners of a press that hasn't become a drag yet. */
  const pendingRef = useRef<(() => void) | null>(null);
  useEffect(() => () => pendingRef.current?.(), []);
  const [dragging, setDragging] = useState(false);

  // Disable text selection on the document body while dragging — keeps
  // cursor-drag across cells from highlighting their text. No equivalent
  // problem on native (no text selection during a press-drag).
  useEffect(() => {
    if (!dragging) return;
    if (typeof document === "undefined") return;
    const body = document.body.style as unknown as Record<string, string>;
    const prev = body.userSelect;
    const prevWebkit = body.webkitUserSelect;
    body.userSelect = "none";
    body.webkitUserSelect = "none";
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
    return () => {
      body.userSelect = prev;
      body.webkitUserSelect = prevWebkit;
    };
  }, [dragging]);

  // A drag held near the edge of what it's in scrolls it, as Trello does,
  // so a card can be carried past what's on screen. Not for a resize
  // handle: its edge is the thing being moved.
  useEffect(() => {
    if (!dragging || edge || !sourceRef.current) return;
    const scroller = edgeScroller(sourceRef.current);
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const { x, y } = pointerRef.current;
      // What's under the pointer has moved, though the pointer hasn't.
      if (scroller.step(x, y, now - last)) moveRef.current?.({ pageX: x, pageY: y });
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      scroller.release();
    };
  }, [dragging, edge]);

  // A press becomes a drag only once the pointer has moved
  // DRAG_THRESHOLD_PX. Until then the window is watched rather than this
  // element — a fast flick can land its first move event anywhere — and
  // nothing is captured, so a press that ends in place is an ordinary
  // click on whatever was pressed.
  const handlePointerDown = (e: PointerEventLike) => {
    pendingRef.current?.();
    // Another button's press isn't a drag, nor is one in a menu opened from in here (React passes it on, though it's drawn elsewhere).
    if (e.button || !(e.currentTarget as unknown as Node).contains(e.target as Node)) return;
    e.preventDefault?.(); // a press that may become a drag selects no text
    const el = e.currentTarget;
    sourceRef.current = el as unknown as Element;
    const id = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    if (typeof window === "undefined") return;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD_PX) return;
      stop();
      activeRef.current = true;
      setDragging(true);
      el.setPointerCapture?.(id);
      pointerRef.current = { x: ev.clientX, y: ev.clientY };
      onDragStart?.({ pageX: start.x, pageY: start.y });
      onDragMove?.({ pageX: ev.clientX, pageY: ev.clientY });
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      pendingRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    pendingRef.current = stop;
  };

  const handlePointerMove = (e: PointerEventLike) => {
    if (!activeRef.current) return;
    pointerRef.current = { x: e.clientX, y: e.clientY };
    onDragMove?.({ pageX: e.clientX, pageY: e.clientY });
  };

  const handlePointerUp = (e: PointerEventLike) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    onDragEnd?.({ pageX: e.clientX, pageY: e.clientY });
  };

  const handlePointerCancel = (e: PointerEventLike) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    setDragging(false);
    onDragEnd?.({ pageX: e.clientX, pageY: e.clientY });
  };

  return (
    <html.div
      style={
        edge
          ? [edgeStyles[edge], (dragging || lit) && (edge === "end" ? edgeStyles.endDragging : edgeStyles.bottomDragging)]
          : undefined
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onPointerDown={handlePointerDown as any}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onPointerMove={handlePointerMove as any}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onPointerUp={handlePointerUp as any}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onPointerCancel={handlePointerCancel as any}
      // React Strict DOM has no onDoubleClick; a click's `detail` counts it.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onClick={onDoubleTap ? (e: any) => e?.detail === 2 && onDoubleTap() : undefined}
    >
      {children}
    </html.div>
  );
}
