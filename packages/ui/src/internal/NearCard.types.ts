import type { ReactNode } from "react";

export interface NearCardProps {
  /** Draws the card. Not called while it's let go. */
  children: () => ReactNode;
}
