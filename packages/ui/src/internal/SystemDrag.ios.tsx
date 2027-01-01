/**
 * iOS: a held card lifts and moves with the system's own drag
 * (UIDragInteraction, @workspace.sh/table-files' TableCardDrag.swift), which
 * UIKit pairs with the card's context menu: held still the menu opens, moved
 * after that the menu goes and the card is dragged. The system draws the card
 * under the finger, so no floating copy is drawn here.
 *
 * Null in an app without table-files, which isn't a dependency of this package: DragHandle's gesture drags.
 */
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useContext, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { PageScrollContext } from "../pageScroll";
import type { DragEvent } from "./DragHandle";
import type { SystemDragProps } from "./systemDragProps";

interface Place {
  nativeEvent: { x: number; y: number };
}

/** Over nothing: a drag the system took back ends here, so it moves nothing. */
const NOWHERE = { pageX: -1e6, pageY: -1e6 };

const CardDragView: ComponentType<{
  children?: ReactNode;
  draggable: boolean;
  onCardDragStart: (e: Place) => void;
  onCardDragMove: (e: Place) => void;
  /** Where it was let go; not `dropped` when the system took the drag back, which has no place. */
  onCardDragEnd: (e: { nativeEvent: { dropped: false } | ({ dropped: true } & Place["nativeEvent"]) }) => void;
}> | null = requireOptionalNativeModule("TableFiles") ? requireNativeView("TableFiles") : null;

function CardDrag({ children, onDragStart, onDragMove, onDragEnd }: SystemDragProps) {
  const page = useContext(PageScrollContext);
  const pageRef = useRef(page);
  pageRef.current = page;
  const dragging = useRef(false);
  const end = (at: DragEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    pageRef.current?.lock?.(false);
    onDragEnd?.(at);
  };
  const endNow = useRef(end);
  endNow.current = end;
  // A card taken away while it's dragged (its row was deleted on another device) hears no more of the drag.
  useEffect(() => () => endNow.current(NOWHERE), []);
  if (!CardDragView) return children;
  const at = ({ x, y }: Place["nativeEvent"]): DragEvent => ({ pageX: x, pageY: y });
  return (
    <CardDragView
      draggable={!!onDragStart}
      onCardDragStart={(e) => {
        dragging.current = true;
        pageRef.current?.lock?.(true);
        onDragStart?.(at(e.nativeEvent));
      }}
      onCardDragMove={(e) => onDragMove?.(at(e.nativeEvent))}
      onCardDragEnd={({ nativeEvent }) => end(nativeEvent.dropped ? at(nativeEvent) : NOWHERE)}
    >
      {children}
    </CardDragView>
  );
}

export const SystemDrag: ComponentType<SystemDragProps> | null = CardDragView ? CardDrag : null;
