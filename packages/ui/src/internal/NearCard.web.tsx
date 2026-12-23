/** The web: every card stays drawn, so a browser's Find and its own scrolling reach them all. */
import type { NearCardProps } from "./NearCard.types";
export type { NearCardProps } from "./NearCard.types";

export function NearCard({ children }: NearCardProps) {
  return <>{children()}</>;
}
