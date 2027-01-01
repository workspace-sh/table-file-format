// A drop-down's or combo row's choices, each with the dot of its colour
// before its name. Both draw their items through a list factory: without
// one, a label alone. A choice without a colour keeps a dot's room, so the
// names start in line.

import * as Gtk from "@gtkx/gi/gtk";
import { GtkSignalListItemFactory } from "@gtkx/jsx/gtk";
import { hasDots } from "@workspace.sh/table-ui/shared";
import type { ReactElement } from "react";
import { dotClass, styles } from "./theme.js";

interface Shown {
  label: string;
  color?: string | undefined;
}

/** The `factory` prop for `options`, or none when no choice has a colour: GTK's own then draws them. */
export function choiceFactory(options: readonly Shown[], dark: boolean): { factory?: ReactElement } {
  if (!hasDots(options)) return {};
  return {
    factory: (
      <GtkSignalListItemFactory
        onSetup={(object) => {
          const box = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 8 });
          const dot = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, valign: Gtk.Align.CENTER });
          const label = new Gtk.Label({ xalign: 0 });
          box.append(dot);
          box.append(label);
          (object as Gtk.ListItem).setChild(box);
        }}
        onBind={(object) => {
          const item = object as Gtk.ListItem;
          const shown = options[item.getPosition()];
          const dot = item.getChild()!.getFirstChild()!;
          dot.setCssClasses([styles.choiceDot, ...(shown?.color !== undefined ? [dotClass(shown.color, dark)] : [])]);
          (dot.getNextSibling() as Gtk.Label).setLabel(shown?.label ?? "");
        }}
      />
    ),
  };
}
