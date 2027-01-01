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

/** What draws each of `options`. `ticked`: with a tick after the one chosen, as GTK's own list has; the button shows only that one. */
function Rows({ options, dark, ticked }: { options: readonly Shown[]; dark: boolean; ticked: boolean }) {
  return (
    <GtkSignalListItemFactory
      onSetup={(object) => {
        const item = object as Gtk.ListItem;
        const box = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 8 });
        box.append(new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, valign: Gtk.Align.CENTER }));
        box.append(new Gtk.Label({ xalign: 0 }));
        if (ticked) {
          const tick = new Gtk.Image({ iconName: "object-select-symbolic", accessibleRole: Gtk.AccessibleRole.PRESENTATION });
          const mark = () => tick.setOpacity(item.getSelected() ? 1 : 0);
          mark();
          item.on("notify::selected", mark);
          box.append(tick);
        }
        item.setChild(box);
      }}
      onBind={(object) => {
        const item = object as Gtk.ListItem;
        // By its name, never its place: a list being searched holds only the ones that match.
        const label = (item.getItem() as Gtk.StringObject).getString();
        const color = options.find((o) => o.label === label)?.color;
        const dot = item.getChild()!.getFirstChild()!;
        dot.setCssClasses([styles.choiceDot, ...(color !== undefined ? [dotClass(color, dark)] : [])]);
        (dot.getNextSibling() as Gtk.Label).setLabel(label);
      }}
    />
  );
}

/** The `factory` and `listFactory` props for `options`, or none when no choice has a colour: GTK's own then draws them. */
export function choiceFactory(options: readonly Shown[], dark: boolean): { factory?: ReactElement; listFactory?: ReactElement } {
  if (!hasDots(options)) return {};
  return {
    factory: <Rows options={options} dark={dark} ticked={false} />,
    listFactory: <Rows options={options} dark={dark} ticked />,
  };
}
