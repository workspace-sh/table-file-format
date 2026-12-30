import type * as Gtk from "@gtkx/gi/gtk";

/**
 * Keeps a text view that grows with its text as tall as that text.
 *
 * A text view measures its lines after it has first been given a place, and
 * asks for the room they need while that layout is still going on. A dialog's
 * page being shown for the first time drops the request, and the last line
 * stays cut off until something else changes. So it is asked for again once
 * the layout is over, each time the text's height changes.
 */
export function growWithText(view: Gtk.TextView | null): void {
  view?.getVadjustment()?.on("changed", () => {
    setTimeout(() => view.queueResize(), 0);
  });
}
