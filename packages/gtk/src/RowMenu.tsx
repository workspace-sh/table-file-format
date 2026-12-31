// A row's menu: what it lists, and its place over a row's card. The table's
// own rows build theirs from the same list (TableView's BodyRow).

import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import { GMenu, GSimpleAction, GSimpleActionGroup } from "@gtkx/jsx/gio";
import { GtkEventControllerKey, GtkGestureClick, GtkGestureLongPress, GtkMenuButton, GtkOverlay, GtkPopoverMenu } from "@gtkx/jsx/gtk";
import type { MenuItem } from "@gtkx/react/internal";
import { cardActions, type RowAction, type ViewProps } from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GtkTableViewProps } from "./TableView.js";

/** The row's own action for each of table-ui/shared's row actions. */
const ROW_ACTION: Record<RowAction["id"], string> = {
  // A held answer's ("To review").
  "add-to-table": "row.add",
  // Never listed here: GTK has no sheet to change an answer in, so it is added and then changed.
  "change-and-add": "row.change",
  "open-page": "row.open",
  "add-page": "row.open",
  "insert-above": "row.above",
  "insert-below": "row.below",
  "cell-note": "row.note",
  // Never listed here: a cell's formula is typed in the cell, so no onCellFormula is passed.
  "cell-formula": "row.formula",
  "merge-cells": "row.merge",
  // Never listed here yet: GTK's grid has no range selection.
  "merge-range": "row.merge-range",
  "unmerge-cells": "row.unmerge",
  "hide-row": "row.hide",
  "fit-row": "row.fit",
  "reset-row-height": "row.reset-height",
  delete: "row.delete",
  erase: "row.erase",
  "erase-cell": "row.erase-cell",
  kept: "row.kept",
};

/**
 * The row menu: table-ui/shared's rowActions, with the same labels as
 * on the web, the Mac and phones, in sections: the page, inserting,
 * deleting.
 */
export function rowMenu(actions: RowAction[]): MenuItem[] {
  const section = (ids: RowAction["id"][]) => actions.filter((a) => ids.includes(a.id)).map((a) => ({ label: a.label, action: ROW_ACTION[a.id] }));
  return [section(["add-to-table"]), section(["open-page", "add-page", "cell-note", "merge-cells", "unmerge-cells"]), section(["insert-above", "insert-below"]), section(["hide-row", "fit-row", "reset-row-height"]), section(["kept"]), section(["delete"]), section(["erase-cell", "erase"])]
    .filter((items) => items.length > 0)
    .map((items) => ({ section: items }));
}

/** The Menu key, or Shift+F10. */
export const isMenuKey = (keyval: number, state: number) => keyval === Gdk.KEY_Menu || (keyval === Gdk.KEY_F10 && (state & Gdk.ModifierType.SHIFT_MASK) !== 0);

/** Opens a card's menu: at a point on the card, or at its foot from the keyboard. */
type OpenMenu = (at?: { x: number; y: number }) => void;

/**
 * A card with its row's menu over it: right-clicked, held on a touch screen,
 * or the Menu key with the keyboard on it. The menu hangs from a button laid
 * over the card that is never seen or pressed itself, and is made only once
 * it's asked for.
 */
export function CardMenu({ actions, menuRef, onAsked, children }: CardMenuProps & { children: ReactNode }) {
  const button = useRef<Gtk.MenuButton | null>(null);
  const [made, setMade] = useState(false);
  const opening = useRef<{ at: { x: number; y: number } | undefined } | null>(null);
  const popup = (at: { x: number; y: number } | undefined) => {
    button.current?.getPopover()?.setPointingTo(at ? new Gdk.Rectangle({ x: Math.round(at.x), y: Math.round(at.y), width: 1, height: 1 }) : null);
    button.current?.popup();
  };
  const open: OpenMenu = (at) => {
    if (onAsked) return onAsked();
    if (made) return popup(at);
    opening.current = { at };
    setMade(true);
  };
  useEffect(() => {
    const asked = opening.current;
    if (!made || !asked) return;
    opening.current = null;
    popup(asked.at);
  }, [made]);
  const openNow = useRef(open);
  openNow.current = open;
  const has = actions.length > 0;
  useEffect(() => {
    if (!has) return;
    menuRef(() => openNow.current());
    return () => menuRef(null);
    // The card's row is its key: it is given no other.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has]);
  if (!has) return <>{children}</>;
  return (
    <GtkOverlay
      controllers={
        <>
          <GtkGestureClick
            button={3}
            onPressed={(_n, x, y, self) => {
              self.setState(Gtk.EventSequenceState.CLAIMED);
              open({ x, y });
            }}
          />
          {/* Held still: one that moves first is a drag. */}
          <GtkGestureLongPress
            touchOnly
            onPressed={(x, y, self) => {
              self.setState(Gtk.EventSequenceState.CLAIMED);
              open({ x, y });
            }}
          />
          <GtkEventControllerKey onKeyPressed={(keyval, _code, state) => isMenuKey(keyval, state) && (open(), true)} />
        </>
      }
      actionGroups={
        <GSimpleActionGroup
          prefix="row"
          actions={actions.map((a) => (
            <GSimpleAction key={a.id} name={ROW_ACTION[a.id].slice("row.".length)} onActivate={a.onSelect} />
          ))}
        />
      }
      overlays={
        <GtkMenuButton
          ref={button}
          opacity={0}
          canTarget={false}
          canFocus={false}
          tooltipText="Row Actions"
          popover={made ? <GtkPopoverMenu flags={Gtk.PopoverMenuFlags.NESTED} hasArrow={false} halign={Gtk.Align.START} menuModel={<GMenu items={rowMenu(actions)} />} /> : undefined}
        />
      }
    >
      {children}
    </GtkOverlay>
  );
}

interface CardMenuProps {
  actions: RowAction[];
  /** Given the way to open it, and null once it's gone. */
  menuRef: (open: OpenMenu | null) => void;
  /** For a card drawn from a preview, where nothing in a menu would do anything: asked for, and opened by what takes its place. */
  onAsked?: (() => void) | undefined;
}

export type CardViewProps = ViewProps & Pick<GtkTableViewProps, "onMenuAsked" | "restorePlace">;

/** Each card's menu in a view, by its row: table-ui/shared's cardActions. `open` is for a card whose keyboard is outside its CardMenu. */
export function useCardMenus({ view, bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onErase, kept, onMenuAsked, restorePlace }: CardViewProps) {
  const menus = useRef(new Map<string, OpenMenu>());
  // Asked for on the preview this view took the place of.
  useEffect(() => {
    if (restorePlace?.menu && restorePlace.place.rowId !== undefined) menus.current.get(restorePlace.place.rowId)?.();
    // Each place once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restorePlace?.n]);
  return {
    of: (rowId: string): CardMenuProps => ({
      actions: cardActions(rowId, view, { bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onErase, kept }),
      menuRef: (open) => void (open ? menus.current.set(rowId, open) : menus.current.delete(rowId)),
      ...(onMenuAsked ? { onAsked: () => onMenuAsked({ rowId }) } : {}),
    }),
    open: (rowId: string) => {
      const menu = menus.current.get(rowId);
      menu?.();
      return menu !== undefined;
    },
  };
}
