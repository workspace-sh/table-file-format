/** What a card dragged by the system takes, in a file of its own: SystemDrag's is a different one on each platform. */
import type { ReactNode } from "react";
import type { DragEvent } from "./DragHandle";

export interface SystemDragProps {
  children?: ReactNode;
  onDragStart?: (e: DragEvent) => void;
  onDragMove?: (e: DragEvent) => void;
  onDragEnd?: (e: DragEvent) => void;
}
