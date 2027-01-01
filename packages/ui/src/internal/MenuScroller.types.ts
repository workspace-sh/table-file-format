import type { ReactNode } from "react";

export interface MenuScrollerProps {
  children: ReactNode;
}

export interface MenuScrollerHandle {
  /** At once, without animation. */
  scrollTo: (y: number) => void;
}
