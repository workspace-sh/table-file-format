// A touch of feedback for a step in a gesture, such as a row passing a
// line while it's resized. table-ui can't reach a device's haptics, so a
// host that has them supplies them; by default there are none.

import { createContext, useContext } from "react";

export interface Haptics {
  /** One step of a continuous gesture: a light tick. */
  step?: () => void;
  /** Something held changing place: a card picked up, passing another or landing. Firmer than a step; without it, a step. */
  place?: () => void;
  /**
   * A range of cells taken hold of, or dragged over another cell: unlike a step, so a range never
   * feels like a resize. A single cell chosen with a tap is seen, and isn't felt. Without it, nothing.
   */
  range?: () => void;
}

const Context = createContext<Haptics>({});

export const HapticsProvider = Context.Provider;

export function useHaptics(): Haptics {
  return useContext(Context);
}
