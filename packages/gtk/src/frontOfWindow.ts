import * as Gtk from "@gtkx/gi/gtk";

/**
 * A widget's state flags changed (`onStateFlagsChanged`, `was` as they were):
 * tells `front` when its window has left the front or come back to it. GTK
 * marks every widget of a window that isn't at the front as the backdrop, so
 * a view hears it without knowing the window it's in.
 */
export function frontOfWindow(was: Gtk.StateFlags, widget: Gtk.Widget, front: (active: boolean) => Promise<void>): void {
  const behind = (widget.getStateFlags() & Gtk.StateFlags.BACKDROP) !== 0;
  if (behind !== ((was & Gtk.StateFlags.BACKDROP) !== 0)) void front(!behind);
}
