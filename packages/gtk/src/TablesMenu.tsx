// The file's tables: which one is on screen, another to go to, and for someone
// who can change the file, making one, renaming this one and deleting it. One
// menu, there for a file with one table too, as on the phones.

import * as GLib from "@gtkx/gi/glib";
import { GMenu, GSimpleAction, GSimpleActionGroup } from "@gtkx/jsx/gio";
import { GtkMenuButton, GtkPopoverMenu } from "@gtkx/jsx/gtk";

export interface TablesMenuProps {
  /** Each table's title, in the file's order. */
  titles: string[];
  /** The one on screen. */
  selected: number;
  onSelect: (index: number) => void;
  /** Absent when the file is to look at only. */
  edits?: { onNew: () => void; onRename: () => void; onDelete?: () => void } | undefined;
}

/** A menu reads an underscore as the mark of the letter after it: two are one, drawn. */
const inMenu = (title: string): string => title.replaceAll("_", "__");

export function TablesMenu({ titles, selected, onSelect, edits }: TablesMenuProps) {
  return (
    <GtkMenuButton
      name="table-file-tables"
      label={titles[selected] ?? ""}
      alwaysShowArrow
      tooltipText="Tables"
      actionGroups={
        <GSimpleActionGroup
          prefix="tables"
          actions={
            <>
              {/* Each carries whether it is the one shown, which the menu draws as a tick beside it. */}
              {titles.map((_, i) => (
                <GSimpleAction key={i} name={`show-${i}`} state={GLib.Variant.newBoolean(i === selected)} onActivate={() => i !== selected && onSelect(i)} />
              ))}
              <GSimpleAction name="new" enabled={edits !== undefined} onActivate={() => edits?.onNew()} />
              <GSimpleAction name="rename" enabled={edits !== undefined} onActivate={() => edits?.onRename()} />
              <GSimpleAction name="delete" enabled={edits?.onDelete !== undefined} onActivate={() => edits?.onDelete?.()} />
            </>
          }
        />
      }
      popover={
        <GtkPopoverMenu
          hasArrow={false}
          menuModel={
            <GMenu
              items={[
                { section: titles.map((title, i) => ({ label: inMenu(title), action: `tables.show-${i}` })) },
                ...(edits
                  ? [
                      {
                        section: [
                          { label: "New Table…", action: "tables.new" },
                          { label: "Rename Table…", action: "tables.rename" },
                          // A file always has a table: its last isn't offered.
                          ...(edits.onDelete ? [{ label: "Delete Table…", action: "tables.delete" }] : []),
                        ],
                      },
                    ]
                  : []),
              ]}
            />
          }
        />
      }
    />
  );
}
