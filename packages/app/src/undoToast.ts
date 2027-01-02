// The light toast with Undo, as every platform draws it its own way: rows an
// edit took out of the view (departed.ts, #598), or what was just deleted
// (deleted.ts). What it says, how long it stays, and what its Undo does.

import type { AppAction, AppState } from "./appState.ts";
import { viewIdOf } from "./appState.ts";
import { departedText } from "./departed.ts";

/** How long the toast stays after the last row that left, and after a delete, which there's more to read and think about. */
export const DEPARTED_TOAST_MS = 3500;
export const DELETED_TOAST_MS = 8000;

export interface UndoToast {
  /** The part that changes as rows are counted, or what was deleted: "Deleted “Ada”". */
  lead: string;
  /** The rest: " left To read", ". 1 formula now shows #REF!", or nothing. */
  rest: string;
  /** All of it, to be read out (role="status"). */
  label: string;
  /** Another each time there's more to say: the toast starts its time again, and a count moves. */
  n: number;
  ms: number;
  undo: AppAction;
}

/** The toast to show now, or null. */
export function undoToast(state: AppState): UndoToast | null {
  const { deleted, departed } = state;
  if (deleted) {
    const step = state.undo[deleted.key]?.past.at(-1);
    // A row in the index: undone once the index has said what it took out.
    if (!step || ("rows" in step && step.rows.back === null)) return null;
    const { lead, rest } = deleted;
    return { lead, rest, label: `${lead}${rest}`, n: -deleted.n, ms: DELETED_TOAST_MS, undo: { type: "undo" } };
  }
  if (!departed) return null;
  const table = state.tables[departed.key];
  const view = table?.views.find((v) => v.id === departed.viewId);
  if (!table || !view || viewIdOf(state, departed.key) !== departed.viewId) return null;
  return { ...departedText(departed, table, view.name), n: departed.n, ms: DEPARTED_TOAST_MS, undo: { type: "putBackDeparted" } };
}
