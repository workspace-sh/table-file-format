// The Mac's own controls for table-ui's slots (PlatformControlsProvider):
// where the views offer a list of choices or a row's actions, the system's
// menu shows them, and a date the system's date picker (macos/), as the
// system's controls do on iOS. table-ui's pointer defaults draw a menu of
// their own, which suits a browser and is what this replaces. Any
// react-native-macos app drawing the .table library's views uses these:
// give `macControls` to PlatformControlsProvider, call `watchRowMenus()`
// once, and link the TableMacControls pod.

import { cloneElement, forwardRef, useEffect, useId, useImperativeHandle, useRef, type ReactElement } from "react";
import { Image, Pressable, requireNativeComponent, useColorScheme, View as ReactNativeView, type View, type ViewProps } from "react-native";
import { html, css } from "react-strict-dom";
import { dateOfStored, dotColor, storedOfDate } from "@workspace.sh/table-ui/shared";
import type { CalendarControlsProps, CellProblemProps, CellProblemSlot, ChooseManyProps, ChooseManySlot, ChooseOneProps, ChooseOneSlot, DateInputProps, DateInputSlot, MenuAction, PlatformControls, RowActionsProps, RowActionsSlot, SelectHandle, SelectOption, SelectProps, SelectSlot, ToggleProps, ToggleSlot } from "@workspace.sh/table-ui/shared";
import { MacForm } from "./form";
import { chooseMany, chooseManyClose, chooseOne, onContextMenu, pickDate, popUpMenu, showProblem, type PopoverChoice, type PopUpItem } from "./native";

export { MacForm } from "./form";
export { useMacFormulaEditing } from "./formula";
export { MacSettingsForm, cancelSettingsForm, dismissSettingsForm, macSheet, onSettingsFormEvent, settingsFormJson, settingsFormShown, setSettingsTransport, type SettingsFormEvent, type SettingsTransport } from "./settings";
export { datePickerClose, datePickerSet, datePickerShown, onContextMenu, pickDate, popUpChoose, popUpMenu, popUpTitles, type PopUpItem } from "./native";

/** A choice, or a linked row, as the popover draws it. It reads a picture once its line is on screen. */
function inPopover({ value, label, color, picture, linked }: SelectOption): PopoverChoice {
  const at = picture?.url();
  return { value, label, ...(at ? { picture: at } : color === undefined ? {} : linked ? { dot: color } : { color }) };
}

/**
 * One choice from a list, in the same popover as several (MacChooseMany):
 * each choice as its tag, the chosen one ticked, pointing at the control.
 * Given a `trigger` (a selected table cell's value), a click on that opens it.
 */
const SelectView = forwardRef<SelectHandle, SelectProps>(function MacSelect(
  { value, options, onChange, onBlur, style, label, trigger, fit },
  ref,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anchor = useRef<any>(null);
  // The popover points at this view itself, wherever it has scrolled (an
  // embed's native scroll view is out of React's measurements).
  const anchorId = `select-${useId()}`;
  const dark = useColorScheme() === "dark";
  // The same popover as several choices (TableChoicePicker): the choices as
  // their tags, the chosen one ticked; a click picks and closes.
  const choose = async (at: { x: number; y: number } | null) => {
    const shown = options.filter((o) => !o.disabled).map(inPopover);
    const picked = await chooseOne(shown, value ?? null, at ? null : anchorId, at);
    if (picked === null) onBlur?.();
    else onChange(picked);
  };
  // Opened from the keyboard (Return on a selected cell): over the cell,
  // since the pointer may be anywhere.
  // Opened from the keyboard (Return on a selected cell) or as the cell's
  // editor: pointing at the control, by its anchor.
  useImperativeHandle(ref, () => ({
    focus: () => void choose(null),
  }));
  if (trigger) {
    return (
      <Pressable nativeID={anchorId} onPress={() => void choose(null)} style={fit ? { flexDirection: "row" } : { alignSelf: "stretch", flexDirection: "row", flex: 1 }}>
        {trigger}
      </Pressable>
    );
  }
  const chosen = options.find((o) => o.value === value);
  const picture = chosen?.picture?.url();
  return (
    <ReactNativeView nativeID={anchorId} style={{ alignSelf: "stretch", flexDirection: "row", ...(picture || chosen?.color !== undefined ? { alignItems: "center", gap: 6 } : {}) }}>
    {/* The linked row's picture, or the choice's colour as a dot, before its button. Not read out: the button's name is. */}
    {picture ? <Image source={{ uri: picture }} accessible={false} style={{ width: 18, height: 18, borderRadius: 4 }} /> : chosen?.color !== undefined ? <ReactNativeView style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: dotColor(chosen.color, dark) }} /> : null}
    <html.button
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={(el: any) => {
        anchor.current = el;
      }}
      aria-label={label}
      aria-haspopup="menu"
      onClick={() => void choose(null)}
      style={[styles.button, style as never]}
    >
      {/* One string, so it takes the caller's text style as a button's own label does. */}
      {`${chosen?.label ?? ""}  ▾`}
    </html.button>
    </ReactNativeView>
  );
});

// Cast: the app and table-ui each resolve their own copy of React's types.
export const MacSelect = Object.assign(SelectView, { opensFromTrigger: true }) as unknown as SelectSlot;

/**
 * A date, a time, or both, in the system's date picker: a click on the
 * selected cell opens it in a popover pointing at the cell. Typing on the
 * cell still opens its text editor, so a typed or pasted date still parses.
 */
function DateInputView({ kind, value, onChange, label, trigger, fit }: DateInputProps): ReactElement {
  const anchor = useRef<View | null>(null);
  // The cell's view, found by this id: the popover points at it wherever it has scrolled.
  const id = `date-${useId()}`;
  const open = () =>
    anchor.current?.measure((_x, _y, width, height, x, y) => {
      void pickDate(kind, dateOfStored(kind, value)?.getTime() ?? null, { x, y, width, height }, id).then((chosen) => {
        if (chosen === null) return;
        const next = storedOfDate(kind, new Date(chosen));
        if (next !== value) onChange(next);
      });
    });
  return (
    <Pressable ref={anchor} nativeID={id} onPress={open} accessibilityRole="button" accessibilityLabel={label} style={fit ? { flexDirection: "row" } : { alignSelf: "stretch", flexDirection: "row", flex: 1 }}>
      {trigger}
    </Pressable>
  );
}

export const MacDateInput: DateInputSlot = Object.assign(DateInputView, { available: true });

// What has a menu, by the id its element carries: a right-click arrives
// from the window (onContextMenu) with the id of what was clicked.
const menus = new Map<string, { actions: MenuAction[]; onOpen?: () => void }>();

/** A row's actions, in the system's menu at the pointer on a right-click (or Control-click). */
function RowActionsView({ actions, children, onOpen }: RowActionsProps): ReactElement {
  const id = `menu-${useId()}`;
  const row = useRef<{ actions: MenuAction[]; onOpen?: () => void }>({ actions, onOpen });
  row.current.actions = actions;
  row.current.onOpen = onOpen;
  useEffect(() => {
    menus.set(id, row.current);
    return () => void menus.delete(id);
  }, [id]);
  if (actions.length === 0) return children;
  return cloneElement(children as ReactElement<{ id?: string }>, { id });
}

export const MacRowActions: RowActionsSlot = Object.assign(RowActionsView, { gesture: "Right-click a row" });

/** Show the menu of the row right-clicked; returns the way to stop. */
export function watchRowMenus(): () => void {
  return onContextMenu((target) => {
    const menu = menus.get(target);
    const actions = menu?.actions;
    if (!actions?.length) return;
    menu?.onOpen?.();
    const items: PopUpItem[] = [];
    for (const action of actions) {
      // What removes something is set apart, last.
      if (action.destructive && items.length) items.push({ separator: true });
      items.push({ id: action.id, title: action.label, symbol: action.symbol?.sf });
    }
    void popUpMenu(items).then((chosen) => actions.find((a) => a.id === chosen)?.onSelect());
  });
}

/**
 * Several choices (a multi-select's tags, a link to several rows) in a
 * popover of the system's pointing at the cell: each toggles as it's
 * picked, and the list stays open (TableChoicePicker.swift). Drawn while
 * the views have it open; nothing of its own is drawn here.
 */
function ChooseManyView({ options, selected, onToggle, anchor, rect, onClose }: ChooseManyProps): null {
  const latest = useRef({ onToggle, onClose });
  latest.current = { onToggle, onClose };
  useEffect(() => {
    let open = true;
    void chooseMany(options.map(inPopover), selected, rect ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : { x: 0, y: 0, width: 0, height: 0 }, anchor, (value) =>
      latest.current.onToggle(value),
    ).then(() => {
      if (open) latest.current.onClose();
    });
    return () => {
      open = false;
      chooseManyClose();
    };
    // Opened once, with the choices as they were: it ticks its own as they're picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor]);
  return null;
}

export const MacChooseMany: ChooseManySlot = ChooseManyView;

/**
 * One of a list (a calendar day's rows) in the same popover, pointing at the
 * element the views name; a pick or a click outside closes it.
 */
function ChooseOneView({ options, anchor, onPick, onClose }: ChooseOneProps): null {
  const latest = useRef({ onPick, onClose });
  latest.current = { onPick, onClose };
  useEffect(() => {
    let open = true;
    void chooseOne(options.map(inPopover), null, anchor).then((picked) => {
      if (!open) return;
      if (picked === null) latest.current.onClose();
      else latest.current.onPick(picked);
    });
    return () => {
      open = false;
      chooseManyClose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor]);
  return null;
}

export const MacChooseOne: ChooseOneSlot = ChooseOneView;

/**
 * Why a cell's draft wasn't saved, in a popover of the system's pointing at
 * the cell, which leaves typing in the cell (TableProblemNote.swift). Shown
 * while the views have it; nothing of its own is drawn here.
 */
function CellProblemView({ message, confirmable, suggestion, rect }: CellProblemProps): null {
  const use = useRef(suggestion?.onUse);
  use.current = suggestion?.onUse;
  const label = suggestion?.label ?? null;
  useEffect(
    () => showProblem(message, confirmable, label, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, () => use.current?.()),
    [message, confirmable, label, rect.left, rect.top, rect.width, rect.height],
  );
  return null;
}

export const MacCellProblem: CellProblemSlot = CellProblemView;

/** The Mac's controls, for PlatformControlsProvider. One object, so the views' rows aren't remounted. */
/** The system's checkbox (macos/TableCheckbox.m). */
const NativeCheckbox = requireNativeComponent<ViewProps & { checked: boolean; label?: string; onChange: (event: { nativeEvent: { checked: boolean } }) => void }>("TableCheckbox");

/**
 * A boolean cell or a setting, as the system's checkbox: in a cell alone,
 * in a setting with its text beside it, which flips it too.
 */
function ToggleView({ checked, onChange, label, children, style, readOnly }: ToggleProps): ReactElement {
  const native = <NativeCheckbox checked={checked} label={label ?? children} onChange={(e) => onChange(e.nativeEvent.checked)} style={{ width: 18, height: 18 }} />;
  // Read only: the system's checkbox as it looks when it can be clicked, under a view that takes no clicks.
  const box = readOnly ? (
    <ReactNativeView pointerEvents="none" accessibilityState={{ checked, disabled: true }}>
      {native}
    </ReactNativeView>
  ) : (
    native
  );
  if (children === undefined) return box;
  return (
    <html.div style={[styles.toggleRow, style as never]}>
      {box}
      <html.span onClick={() => onChange(!checked)} style={styles.toggleText}>
        {children}
      </html.span>
    </html.div>
  );
}

export const MacToggle: ToggleSlot = ToggleView;

/** The system's segmented control and button group (macos/TableChoicePicker.swift). */
const NativeCalendarControls = requireNativeComponent<ViewProps & { selectedRange: string; canPrevious: boolean; canNext: boolean; canToday: boolean; onCommand: (event: { nativeEvent: { command: string } }) => void }>("TableCalendarControls");

function MacCalendarControls({ range, onRange, canPrevious, canNext, canToday, onPrevious, onNext, onToday, part }: CalendarControlsProps) {
  // The Mac's control is one piece: the range and the way through it together. Where a narrow calendar asks for
  // them apart, it's drawn once, with the way through (beside the heading), and nothing is drawn for the range.
  if (part === "range") return <></>;
  return (
    <NativeCalendarControls
      style={{ width: 356, height: 30 }}
      selectedRange={range}
      canPrevious={canPrevious}
      canNext={canNext}
      canToday={canToday}
      onCommand={({ nativeEvent: { command } }) => {
        if (command === "previous") onPrevious();
        else if (command === "next") onNext();
        else if (command === "today") onToday();
        else onRange(command as CalendarControlsProps["range"]);
      }}
    />
  );
}

export const macControls: Partial<PlatformControls> = { Form: MacForm, CalendarControls: MacCalendarControls, Select: MacSelect, RowActions: MacRowActions, DateInput: MacDateInput, ChooseMany: MacChooseMany, ChooseOne: MacChooseOne, CellProblem: MacCellProblem, Toggle: MacToggle };

const styles = css.create({
  toggleRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  toggleText: {
    flexShrink: 1,
    cursor: "default",
  },
  button: {
    cursor: "pointer",
    textAlign: "start",
  },
});
