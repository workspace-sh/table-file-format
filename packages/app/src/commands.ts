// What the app does from its menus and keys, whatever draws them: the
// macOS menu bar (⌘ + key), GTK's primary menu and accelerators
// (<Control> + key). Labels are title case with "…" where a dialog
// follows, which suits both HIGs; a key is platform-neutral, a letter or
// digit each platform puts its own modifier on.

export type AppCommandId =
  | "new-file"
  | "open"
  | "export-file"
  | "undo"
  | "redo"
  | "toggle-sidebar"
  | "tables-mode"
  | "files-mode"
  | "go-back"
  | "go-forward"
  | "copy-link";

export interface AppCommand {
  id: AppCommandId;
  /** Which menu it belongs in, where a platform has more than one. */
  menu: "File" | "Edit" | "View" | "Go";
  label: string;
  key: string;
  /** With Shift as well. */
  shift?: boolean;
  /** With Option (macOS) or Alt (GTK) as well. */
  option?: boolean;
  /**
   * GTK's accelerator where its convention differs from the key's: GNOME
   * goes back with Alt+Left, where the Mac has ⌘[.
   */
  gtkAccel?: string;
  /** False when there's nothing for it to do now (no view to go back to). */
  enabled?: boolean;
  /** Shown ticked: one of a choice, and the one in force. */
  checked?: boolean;
  /** What it does, for a tooltip on its button; add shortcutText where the button's platform has the key. */
  hint?: string;
}

export interface AppCommandState {
  sidebarCollapsed: boolean;
  filesMode: boolean;
  /** From history's canGoBack and canGoForward; both false when absent. */
  canGoBack?: boolean;
  canGoForward?: boolean;
  /** Whether the table on screen has an edit to undo, or to redo; both false when absent. */
  canUndo?: boolean;
  canRedo?: boolean;
  /** What each would act on, as a menu says it ("Delete Row"): the labels read "Undo Delete Row". Plain "Undo" and "Redo" when absent. */
  undoName?: string | null;
  redoName?: string | null;
  /** The file on screen is a single-file `.table` already: there's nothing to export as one. */
  singleFile?: boolean;
}

/** The commands in menu order, labelled and ticked for the state they're shown in. */
export function appCommands(state: AppCommandState): AppCommand[] {
  return [
    { id: "new-file", menu: "File", label: "New .table File…", key: "n" },
    { id: "open", menu: "File", label: "Open…", key: "o", hint: "Open a .table, a folder or a single file, or a spreadsheet as a new table" },
    {
      id: "export-file",
      menu: "File",
      label: "Export as a Single File…",
      key: "e",
      shift: true,
      enabled: !state.singleFile,
      hint: "Save a copy of this file as a single .table: every table in it, its pages and attachments, in one file that any .table reader opens.",
    },
    { id: "undo", menu: "Edit", label: state.undoName ? `Undo ${state.undoName}` : "Undo", key: "z", enabled: state.canUndo ?? false, hint: "Put the table back as it was before its last edit" },
    { id: "redo", menu: "Edit", label: state.redoName ? `Redo ${state.redoName}` : "Redo", key: "z", shift: true, enabled: state.canRedo ?? false, hint: "Make the edit just undone again" },
    { id: "copy-link", menu: "Edit", label: "Copy Link to View", key: "c", option: true },
    { id: "tables-mode", menu: "View", label: "Tables", key: "1", checked: !state.filesMode },
    { id: "files-mode", menu: "View", label: "Files", key: "2", checked: state.filesMode },
    {
      id: "toggle-sidebar",
      menu: "View",
      label: state.sidebarCollapsed ? "Show Sidebar" : "Hide Sidebar",
      key: "b",
      hint: state.sidebarCollapsed ? "Show the sidebar" : "Hide the sidebar",
    },
    { id: "go-back", menu: "Go", label: "Back", key: "[", gtkAccel: "<Alt>Left", enabled: state.canGoBack ?? false },
    { id: "go-forward", menu: "Go", label: "Forward", key: "]", gtkAccel: "<Alt>Right", enabled: state.canGoForward ?? false },
  ];
}

/**
 * A command's accelerator in GTK's syntax (Gtk.acceleratorParse): its
 * `gtkAccel` where GNOME's convention differs, else Control with the key,
 * and Shift and Alt as the command says.
 */
export function gtkAccelOf(command: AppCommand): string {
  if (command.gtkAccel) return command.gtkAccel;
  return `<Control>${command.shift ? "<Shift>" : ""}${command.option ? "<Alt>" : ""}${command.key}`;
}


/** Tooltips for controls that aren't commands. */
export const TOOLBAR_HINTS = {
  viewSettings:
    "Name, layout, filters, sorting and grouping for this view. Saved with the table, so everyone who opens it sees the same view.",
} as const;

/**
 * A command's shortcut as a person reads it: "⌘B" on the Mac, "Ctrl+B"
 * on GTK (its accelerator, so "Alt+Left" where GNOME's differs), and both
 * on the web, which may run on either: "⌘B / Ctrl+B".
 */
export function shortcutText(command: AppCommand, platform: "mac" | "gtk" | "web"): string {
  const key = command.key.length === 1 ? command.key.toUpperCase() : command.key;
  const mac = `${command.option ? "⌥" : ""}${command.shift ? "⇧" : ""}⌘${key}`;
  const ctrl = `Ctrl+${command.shift ? "Shift+" : ""}${command.option ? "Alt+" : ""}${key}`;
  if (platform === "mac") return mac;
  if (platform === "web") return `${mac} / ${ctrl}`;
  if (!command.gtkAccel) return ctrl;
  // GTK's own syntax, read out: "<Alt>Left" is "Alt+Left".
  const mods = [...command.gtkAccel.matchAll(/<(\w+)>/g)].map((m) => (m[1] === "Control" || m[1] === "Primary" ? "Ctrl" : m[1]!));
  return [...mods, command.gtkAccel.replace(/<\w+>/g, "")].join("+");
}

/** A command's hint with its shortcut, where the platform has one: "Hide the sidebar (⌘B)". */
export function hintWithShortcut(command: AppCommand, platform: "mac" | "gtk" | "web"): string {
  return `${command.hint ?? command.label} (${shortcutText(command, platform)})`;
}

/**
 * One item of a menu an app draws its own way (a toolbar's menu, the glass
 * bar's More): what it says, its symbol (SF Symbols on Apple's platforms,
 * Material Symbols on Android), whether it's ticked or can't be chosen now,
 * and what it does.
 */
export interface MenuItem {
  key: string;
  label: string;
  sf?: string;
  material?: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

/** A table's views, the one shown ticked, then New View where the file can be changed: the Views menu every app has. */
export function viewsMenu(input: {
  /** `menuName`, where given, is how the menu says it ("To review (3)"). */
  views: readonly { id: string; name: string; menuName?: string; symbol?: { sf: string; material: string } }[];
  view: string;
  showView: (id: string) => void;
  /** Absent where the file is only to look at. */
  addView?: () => void;
}): MenuItem[] {
  const items: MenuItem[] = input.views.map((v) => ({
    key: v.id,
    label: v.menuName ?? v.name,
    // Its layout's, so a board and a form are told apart before they're read.
    sf: v.symbol?.sf ?? "rectangle.grid.1x2",
    ...(v.symbol ? { material: v.symbol.material } : {}),
    on: v.id === input.view,
    onPress: () => input.showView(v.id),
  }));
  if (input.addView) items.push({ key: "new-view", label: "New View", sf: "plus", material: "add", onPress: input.addView });
  return items;
}

/** Undo and Redo for the table on screen, named as the Edit menu names them ("Undo Delete Row"). */
export function undoRedoMenu(input: {
  canUndo: boolean;
  canRedo: boolean;
  undoName: string | null;
  redoName: string | null;
  undo: () => void;
  redo: () => void;
}): MenuItem[] {
  const commands = appCommands({ sidebarCollapsed: false, filesMode: false, canUndo: input.canUndo, canRedo: input.canRedo, undoName: input.undoName, redoName: input.redoName });
  const label = (id: string) => commands.find((c) => c.id === id)!.label;
  return [
    { key: "undo", label: label("undo"), sf: "arrow.uturn.backward", material: "undo", disabled: !input.canUndo, onPress: input.undo },
    { key: "redo", label: label("redo"), sf: "arrow.uturn.forward", material: "redo", disabled: !input.canRedo, onPress: input.redo },
  ];
}
