// A touch of feedback for a step in a gesture, such as a row passing a
// line while it's resized. table-ui can't reach a device's haptics, so a
// host that has them supplies them; by default there are none.

import { createContext, useContext } from "react";

export interface Haptics {
  /** One step of a continuous gesture: a light tick. */
  step?: () => void;
  /** Something held changing place: a card picked up, passing another or landing. Firmer than a step; without it, a step. */
  place?: () => void;
  /** A cell chosen with a tap: soft, and unlike a step, so choosing never feels like resizing. Without it, nothing. */
  select?: () => void;
}

const Context = createContext<Haptics>({});

export const HapticsProvider = Context.Provider;

export function useHaptics(): Haptics {
  return useContext(Context);
}
