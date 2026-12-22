import type { ReactNode } from "react";

export interface NearPageProps {
  /** Width over height: the place is kept, whether or not what goes in it is drawn. */
  aspectRatio: number;
  children: ReactNode;
}
