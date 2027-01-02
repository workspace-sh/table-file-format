// The toast with Undo (undoToast.ts) with its time kept: it goes a while
// after the last thing it said, so ticking on keeps it up.

import { useEffect, useMemo, type Dispatch } from "react";
import { undoToast, type UndoToast } from "./undoToast.ts";
import type { AppAction, AppState } from "./appState.ts";

export interface UndoToastShown extends UndoToast {
  onUndo: () => void;
  /** Gone now (dismissed): what was done stays done. */
  onDismiss: () => void;
}

/**
 * The toast to show, or null. `held` keeps it up past its time (a pointer
 * resting on it, VoiceOver reading it); it goes once let go. No app yet
 * (still loading): none.
 */
export function useUndoToast(state: AppState | null | undefined, dispatch: Dispatch<AppAction> | undefined, held = false): UndoToastShown | null {
  const { label, n, ms } = (state && undoToast(state)) ?? {};
  useEffect(() => {
    if (n === undefined || held || !dispatch) return;
    const t = setTimeout(() => dispatch({ type: "departedDone" }), ms);
    return () => clearTimeout(t);
  }, [label, n, ms, held, dispatch]);
  // The same object while it says the same thing: what draws it isn't drawn again at every edit.
  return useMemo(() => {
    const shown = state && undoToast(state);
    return shown && dispatch ? { ...shown, onUndo: () => dispatch(shown.undo), onDismiss: () => dispatch({ type: "departedDone" }) } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label, n, dispatch]);
}
