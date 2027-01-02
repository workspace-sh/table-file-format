// A drop-down's or combo row's choices, each with the dot of its colour
// before its name, or a linked row with its picture (ChoiceMark). Both draw
// their items through a list factory: without one, a label alone. A choice
// with neither keeps its room, so the names start in line.

import * as Gtk from "@gtkx/gi/gtk";
import { GtkSignalListItemFactory } from "@gtkx/jsx/gtk";
import { hasDots, hasPictures } from "@workspace.sh/table-ui/shared";
import type { ReactElement } from "react";
import { fillMark, type Mark } from "./ChoiceMark.js";

interface Shown extends Mark {
  label: string;
}

/** What draws each of `options`. `ticked`: with a tick after the one chosen, as GTK's own list has; the button shows only that one. */
function Rows({ options, dark, ticked }: { options: readonly Shown[]; dark: boolean; ticked: boolean }) {
  const pictured = hasPictures(options);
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
        // By its name: a list being searched holds only the ones that match, in other places. Of two with one name, by its place.
        const label = (item.getItem() as Gtk.StringObject).getString();
        const here = options[item.getPosition()];
        const mark = item.getChild()!.getFirstChild() as Gtk.Box;
        fillMark(mark, (here?.label === label ? here : options.find((o) => o.label === label)) ?? {}, pictured, dark);
        (mark.getNextSibling() as Gtk.Label).setLabel(label);
      }}
    />
  );
}

/** The `factory` and `listFactory` props for `options`, or none when none has a colour or a picture: GTK's own then draws them. */
export function choiceFactory(options: readonly Shown[], dark: boolean): { factory?: ReactElement; listFactory?: ReactElement } {
  if (!hasDots(options) && !hasPictures(options)) return {};
  return {
    factory: <Rows options={options} dark={dark} ticked={false} />,
    listFactory: <Rows options={options} dark={dark} ticked />,
  };
}
