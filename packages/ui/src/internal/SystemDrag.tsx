/**
 * A card dragged as the system drags things, where it does (SystemDrag.ios.tsx).
 * Elsewhere there's none, and DragHandle's own gesture drags it.
 */
import type { ComponentType, ReactNode } from "react";
import type { DragEvent } from "./DragHandle";

export interface SystemDragProps {
  children?: ReactNode;
  onDragStart?: (e: DragEvent) => void;
  onDragMove?: (e: DragEvent) => void;
  onDragEnd?: (e: DragEvent) => void;
}

export const SystemDrag: ComponentType<SystemDragProps> | null = null;
