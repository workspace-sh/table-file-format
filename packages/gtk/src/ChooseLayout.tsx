// Choose a Layout: what a new table is to be, offered beside it while nothing
// has been done with it. A choice is made at once, seen behind the menu, and
// another can be made until the table has something in it.

import * as GLib from "@gtkx/gi/glib";
import { GMenu, GSimpleAction, GSimpleActionGroup } from "@gtkx/jsx/gio";
import { GtkMenuButton, GtkPopoverMenu } from "@gtkx/jsx/gtk";
import type { ViewLayout } from "@workspace.sh/table-core";
import { LAYOUT_LABELS, START_LAYOUTS } from "@workspace.sh/table-ui/shared";

export function ChooseLayout({ layout, onChoose }: { layout: ViewLayout; onChoose: (layout: ViewLayout) => void }) {
  return (
    <GtkMenuButton
      name="table-file-choose-layout"
      label="Choose a Layout"
      alwaysShowArrow
      actionGroups={
        <GSimpleActionGroup
          prefix="start"
          actions={
            <>
              {/* Each carries whether it is the one the table has, which the menu draws as a tick beside it. */}
              {START_LAYOUTS.map((l) => (
                <GSimpleAction key={l} name={l} state={GLib.Variant.newBoolean(l === layout)} onActivate={() => l !== layout && onChoose(l)} />
              ))}
            </>
          }
        />
      }
      popover={<GtkPopoverMenu hasArrow={false} menuModel={<GMenu items={[{ section: START_LAYOUTS.map((l) => ({ label: LAYOUT_LABELS[l], action: `start.${l}` })) }]} />} />}
    />
  );
}
