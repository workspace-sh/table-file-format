// A drop-down's or combo row's selection, set after its model is. GTKX
// applies `selected` while the widget is built, before the model arrives,
// and the model then resets it to the first item: a picker showed its
// first choice, not the view's. This sets it once the model is there, and
// whenever the choice or the list changes.
//
// Its list opens with the chosen one in view and the keyboard on it, which
// GTK doesn't do by itself: a long one opened at its top.

import type * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { useEffect, useRef } from "react";

export function useSelected<T extends Gtk.DropDown | Adw.ComboRow>(index: number, listKey: string) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const w = ref.current;
    if (w && w.getSelected() !== index) w.setSelected(index);
  }, [index, listKey]);
  useEffect(() => {
    const w = ref.current;
    const popover = w && inside(w, Gtk.Popover);
    const scroller = popover && inside(popover, Gtk.ScrolledWindow);
    const list = scroller && inside(scroller, Gtk.ListView);
    if (!w || !popover || !scroller || !list) return;
    const down = scroller.getVadjustment();
    let first = true;
    const toChosen = () => {
      const chosen = w.getSelected();
      if (popover.getMapped() && chosen < (w.getModel()?.getNItems() ?? 0)) list.scrollTo(chosen, Gtk.ListScrollFlags.FOCUS, null);
    };
    // The first time it's shown the list isn't laid out, and goes nowhere: it's moved once it is.
    const laidOut = () => {
      if (!first || down.getUpper() === 0) return;
      first = false;
      setTimeout(toChosen, 0);
    };
    popover.on("show", toChosen);
    down.on("changed", laidOut);
    return () => {
      popover.off("show", toChosen);
      down.off("changed", laidOut);
    };
  }, []);
  return ref;
}

/** The first widget of a kind in another's own parts. */
function inside<W extends Gtk.Widget>(widget: Gtk.Widget, kind: abstract new (...args: never[]) => W): W | null {
  for (let child = widget.getFirstChild(); child; child = child.getNextSibling()) {
    const found = child instanceof kind ? child : inside(child, kind);
    if (found) return found;
  }
  return null;
}
