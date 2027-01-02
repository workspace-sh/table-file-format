// The toast with Undo (table-app's undoToast), as GNOME's own: one, kept
// while it's up and retitled as its count goes on.

import * as Adw from "@gtkx/gi/adw";
import { undoToast, type AppAction, type AppState } from "@workspace.sh/table-app";
import { useEffect, useRef, type RefObject } from "react";

/** Shows it in the overlay it gives back. `ms`: how long it stays, in place of its own time (a test's). */
export function useUndoToast(state: AppState, dispatch: (action: AppAction) => void, ms?: number): RefObject<Adw.ToastOverlay | null> {
  const overlay = useRef<Adw.ToastOverlay | null>(null);
  const up = useRef<Adw.Toast | null>(null);
  const said = undoToast(state);
  const latest = useRef(said);
  latest.current = said;
  const label = said?.label;
  const stays = ms ?? said?.ms;
  useEffect(() => {
    if (label === undefined) {
      const shown = up.current;
      up.current = null;
      shown?.dismiss();
      return;
    }
    if (!overlay.current) return;
    let toast = up.current;
    if (toast) toast.setTitle(label);
    else {
      toast = Adw.Toast.new(label);
      toast.setUseMarkup(false);
      toast.setButtonLabel("_Undo");
      toast.setPriority(Adw.ToastPriority.HIGH);
      // Gone when the app says, not on GNOME's own clock: the count restarts it.
      toast.setTimeout(0);
      const made = toast;
      made.connect("button-clicked", () => {
        if (latest.current) dispatch(latest.current.undo);
      });
      made.connect("dismissed", () => {
        if (up.current !== made) return;
        up.current = null;
        dispatch({ type: "departedDone" });
      });
      up.current = made;
      overlay.current.addToast(made);
    }
    const shown = toast;
    const timer = setTimeout(() => shown.dismiss(), stays);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label, said?.n]);
  return overlay;
}
