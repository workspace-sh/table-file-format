import * as Adw from "@gtkx/gi/adw";
import type * as Gtk from "@gtkx/gi/gtk";

/**
 * Puts the cursor in `row` as it's first shown (its `onMap`): in the dialog it's in, whose own choice would be its first
 * button or field. Before it's shown, it isn't in its dialog yet.
 */
export function startAt(row: Adw.EntryRow): void {
  // The row itself can't hold the cursor: the text in it does.
  const text = row.getDelegate() as Gtk.Widget | null;
  if (!text) return;
  let around: Gtk.Widget | null = row;
  while (around && !(around instanceof Adw.Dialog)) around = around.getParent();
  if (around instanceof Adw.Dialog) around.setFocus(text);
  else text.grabFocus();
}
