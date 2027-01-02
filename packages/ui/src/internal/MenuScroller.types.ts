import type { ReactNode } from "react";

export interface MenuScrollerProps {
  /** How far down it is, as it's scrolled. */
  onScroll?: (y: number) => void;
  children: ReactNode;
}

export interface MenuScrollerHandle {
  /** At once, without animation. */
  scrollTo: (y: number) => void;
}
