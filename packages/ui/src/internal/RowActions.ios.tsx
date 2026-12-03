/**
 * iOS default: touch and hold a row for the system's context menu,
 * UIKit's UIContextMenuInteraction on the row's own React Native view
 * (react-native-ios-context-menu): the row lifts with the system's
 * haptic, and the menu opens with each action's SF Symbol, Delete in
 * red. Nothing is hosted in SwiftUI (hosted rows lost their text, #292).
 *
 * The lift is the row as it is on screen. A table's row runs wider than
 * the screen, and lifted whole it would be shrunk to fit, off-screen
 * columns and all, so only the part in view lifts (the clip is native: the
 * package's preview parameters, patched in patches/).
 */
import { useEffect, useRef, type ReactElement } from "react";
import { View } from "react-native";
import { ContextMenuView } from "../contextMenu";
import type { RowActionsProps } from "../controlSlots";

/** Longest the menu takes to close: past it, a chosen action runs even if the menu never said it closed. */
const MENU_CLOSES_WITHIN_MS = 1000;

export function RowActions({ actions, children, fill, onOpen, preview }: RowActionsProps): ReactElement {
  // A chosen action waits for the menu to close. Run as it's chosen, an action that asks first
  // (Delete Row's alert) was presented while the menu was still being dismissed, and the app
  // crashed; one that removes the row took the menu's own view away mid-animation. Apple's
  // advice is the same: present once the menu's dismissal has finished.
  const chosen = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const actionsNow = useRef(actions);
  actionsNow.current = actions;
  const runChosen = () => {
    const was = chosen.current;
    if (!was) return;
    clearTimeout(was.timer);
    chosen.current = null;
    actionsNow.current.find((action) => action.id === was.id)?.onSelect();
  };
  useEffect(() => () => runChosen(), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (actions.length === 0) return children;
  const run = (id: string) => actions.find((action) => action.id === id)?.onSelect();
  const choose = (id: string) => {
    if (chosen.current) clearTimeout(chosen.current.timer);
    chosen.current = { id, timer: setTimeout(runChosen, MENU_CLOSES_WITHIN_MS) };
  };
  return (
    <ContextMenuView
      menuConfig={{
        menuTitle: "",
        menuItems: actions.map((action) => ({
          actionKey: action.id,
          actionTitle: action.label,
          ...(action.destructive ? { menuAttributes: ["destructive" as const] } : {}),
          ...(action.symbol?.sf ? { icon: { type: "IMAGE_SYSTEM" as const, imageValue: { systemName: action.symbol.sf } } } : {}),
        })),
      }}
      // The row lifts as it is on screen, as the system lifts what's
      // touched: only the part in view, not the columns scrolled off.
      // Rows have no fill of their own (the page shows through): the lift
      // is on the page's, systemBackground (the patch, as the clip).
      // A selection wider than the view held lifts whole, drawn for the purpose (`preview`).
      previewConfig={preview ? { previewType: "CUSTOM", previewSize: "INHERIT", borderRadius: 12 } : { previewType: "DEFAULT", borderRadius: 12 }}
      {...(preview ? { renderPreview: preview } : {})}
      onPressMenuItem={({ nativeEvent }) => choose(nativeEvent.actionKey)}
      // What the menu was about is selected as it goes, before a chosen action runs (which may
      // select something else: Select Row). Not as it opens: a cell drawn again under the lifted
      // preview left the preview blank.
      onMenuDidHide={() => {
        onOpen?.();
        runChosen();
      }}
      style={fill ? fills : undefined}
    >
      {/* The same actions for VoiceOver, which doesn't touch and hold: the row's custom actions. */}
      <View
        style={fill ? fills : undefined}
        accessibilityActions={actions.map((action) => ({ name: action.id, label: action.label }))}
        onAccessibilityAction={(e) => run(e.nativeEvent.actionName)}
      >
        {children}
      </View>
    </ContextMenuView>
  );
}

/** A cell's menu fills the cell's slot in its row, as the cell does. */
const fills = { flexGrow: 1, alignSelf: "stretch" } as const;

RowActions.gesture = "Touch and hold a row";
