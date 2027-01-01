/**
 * iOS: a held card lifts and moves with the system's own drag
 * (UIDragInteraction, @workspace.sh/table-files' TableCardDrag.swift), which
 * UIKit pairs with the card's context menu: held still the menu opens, moved
 * after that the menu goes and the card is dragged. The system draws the card
 * under the finger, so no floating copy is drawn here.
 *
 * Null in an app built without the native view: DragHandle's gesture drags.
 */
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useContext, useRef, type ComponentType, type ReactNode } from "react";
import { PageScrollContext } from "../pageScroll";
import type { SystemDragProps } from "./systemDragProps";

interface Place {
  nativeEvent: { x: number; y: number };
}

/** Over nothing: a drag the system took back ends here, so it moves nothing. */
const NOWHERE = { pageX: -1e6, pageY: -1e6 };

const hasView = requireOptionalNativeModule<{ dragsCards?: boolean }>("TableFiles")?.dragsCards === true;

const CardDragView: ComponentType<{
  children?: ReactNode;
  draggable: boolean;
  onCardDragStart: (e: Place) => void;
  onCardDragMove: (e: Place) => void;
  onCardDragEnd: (e: { nativeEvent: Place["nativeEvent"] & { dropped: boolean } }) => void;
}> | null = hasView ? requireNativeView("TableFiles") : null;

function CardDrag({ children, onDragStart, onDragMove, onDragEnd }: SystemDragProps) {
  const page = useContext(PageScrollContext);
  const pageRef = useRef(page);
  pageRef.current = page;
  if (!CardDragView) return children;
  const at = (e: Place) => ({ pageX: e.nativeEvent.x, pageY: e.nativeEvent.y });
  return (
    <CardDragView
      draggable={!!onDragStart}
      onCardDragStart={(e) => {
        pageRef.current?.lock?.(true);
        onDragStart?.(at(e));
      }}
      onCardDragMove={(e) => onDragMove?.(at(e))}
      onCardDragEnd={(e) => {
        pageRef.current?.lock?.(false);
        onDragEnd?.(e.nativeEvent.dropped ? at(e) : NOWHERE);
      }}
    >
      {children}
    </CardDragView>
  );
}

export const SystemDrag: ComponentType<SystemDragProps> | null = CardDragView ? CardDrag : null;
