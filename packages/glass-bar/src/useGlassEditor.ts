// The table's outside editor (table-ui's CellEditor) driving the glass bar
// (#352). The table reports its selection and hands over each edit as a
// session; this keeps them, and turns them, with search, into what the bar
// shows. The bar's callbacks go back to the session or the table. One hook
// for every platform that draws a bar: iOS takes every edit; the Mac takes
// formulas and leaves the rest to edit in their cells (`formulasOnly`).

import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Dimensions, Keyboard, Platform } from "react-native";
import type { CellEditor, CellEditorCommands, CellEditorSelection, CellEditSession, CellEditStatus, FormulaDetails } from "@workspace.sh/table-ui";
import type { GlassBarAction, GlassBarHandle, GlassBarProps, GlassBarState, GlassBarWorking } from "./types";
import { expectsReference } from "@workspace.sh/table-ui/shared";
import { formulaSpans } from "@workspace.sh/table-core";
import { androidBarInset } from "./keyboardInset";

/** Said in place of the field's name while a formula waits for a column: a pointer clicks, a finger taps. */
const ADD_A_COLUMN = Platform.OS === "macos" ? "Click a column to add it" : "Tap a column to add it";

/** Operators for a formula, as one toolbar group of SF Symbols. */
const OPERATORS = [
  { id: "+", label: "Plus", symbol: "plus", insert: " + " },
  { id: "-", label: "Minus", symbol: "minus", insert: " - " },
  { id: "*", label: "Times", symbol: "multiply", insert: " * " },
  { id: "/", label: "Divided by", symbol: "divide", insert: " / " },
  { id: "()", label: "Brackets", symbol: "parentheses", insert: "()", cursorBack: 1 },
];


function sameSelection(a: CellEditorSelection | null, b: CellEditorSelection | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.rowId === b.rowId &&
    a.name === b.name &&
    a.text === b.text &&
    a.prefix === b.prefix &&
    a.label === b.label &&
    a.rowLabel === b.rowLabel &&
    a.description === b.description &&
    a.facts === b.facts
  );
}

/** A formula's working, as the glass bar lists it. */
function workingOf(d: FormulaDetails): GlassBarWorking {
  const rows = (items: { label: string; shown: string }[]) => items.map((i) => ({ label: i.label, value: i.shown }));
  return {
    sections: [
      ...(d.thisRow.length ? [{ title: "In this row", rows: rows(d.thisRow) }] : []),
      ...(d.otherRows.length ? [{ title: "From other rows", rows: rows(d.otherRows) }] : []),
      {
        rows: [
          { label: "Result", value: d.result, strong: true },
          ...(d.after !== undefined ? [{ label: "After saving", value: d.after, strong: true }] : []),
        ],
      },
    ],
  };
}

export interface GlassEditorOptions {
  /**
   * The host's fix for a selected cell that breaks its table's rules: what's
   * wrong, and a button to put it right. Absent, or undefined for a cell, none.
   */
  cellFix?: (cell: { rowId: string; field: string }) => { problem: string; label: string; onPress: () => void } | undefined;
  query: string;
  onQuery: (query: string) => void;
  onFilter: () => void;
  moreActions?: GlassBarAction[];
  /** Scroll the table by this much (positive: content moves up), to keep a cell in view. */
  onScrollBy?: (dy: number) => void;
  /**
   * How much further down the screen a cell is than it measures: a table embedded in a document that scrolls
   * itself (a native text view) is measured where it would be with the document unscrolled.
   */
  cellsLowerBy?: () => number;
  /**
   * The bar takes formulas only; every other cell is edited in place, as
   * table-ui does with no bar (CellEditor's `formulasOnly`). Absent: it
   * takes every edit (a phone has no better place).
   */
  formulasOnly?: boolean;
  /** With `formulasOnly`, a cell's own formula comes to the bar too (CellEditor's `ownFormulas`). */
  ownFormulas?: boolean;
  /** No search at rest: the host has nothing to search yet (a document). */
  noSearch?: boolean;
  /**
   * Where an edit the app was sent away from is kept, by cell, when it
   * couldn't be saved as it stood: it's there again when that cell is next
   * edited, after a relaunch too.
   */
  drafts?: { get(cell: string): string | null; set(cell: string, draft: string | null): void };
}

/** A cell, as drafts are kept by. */
const cellOf = (s: CellEditSession) => `${s.rowId}\u0000${s.name}`;

/** Roughly how tall the editor stands above the keyboard, by what it shows. */
function editorHeight(s: CellEditSession): number {
  if (s.date) return s.date.components.includes("hourAndMinute") ? 500 : 450;
  if (s.choices) return 124;
  if (s.mode === "formula") return 132;
  if (s.mode === "text") return 120;
  return 76;
}
/** How many times where the cell is is looked at as its editor opens, and how long after each. */
const LOOKS = 3;
const LOOK_AGAIN_MS = 180;
/** Room between the edited cell and the editor below it. */
const CLEARANCE = 28;
/** Taller than this, the editor is expanded. */
const EXPANDED = 300;
/** Under the navigation bar: a cell above this is hidden behind it. */
const TOP = 112;

export function useGlassEditor({ query, onQuery, onFilter, moreActions, onScrollBy, cellsLowerBy, formulasOnly, ownFormulas, noSearch, drafts, cellFix }: GlassEditorOptions) {
  const [selection, setSelection] = useState<CellEditorSelection | null>(null);
  const [session, setSession] = useState<CellEditSession | null>(null);
  // The edit's removable prefix (a cell's own formula's "="), until the reader takes it away.
  const [prefixKept, setPrefixKept] = useState(true);
  const [status, setStatus] = useState<CellEditStatus>({});
  const [searching, setSearching] = useState(false);
  // A multi-select's choices that are on, and a date's text, as they change.
  const [many, setMany] = useState<string[]>([]);
  const [shownDate, setShownDate] = useState("");
  // The bar's height as it last laid out; the estimate stands in until it has.
  const barHeight = useRef(0);
  const [laidOut, setLaidOut] = useState(0);
  // The keyboard's height while it's up: the table needs that much more room
  // below its last row for a low cell to scroll clear of the editor.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const subs = [
      // Android reports the keyboard only once it's shown (and, edge to edge, without the navigation bar under it).
      Keyboard.addListener(Platform.OS === "android" ? "keyboardDidShow" : "keyboardWillShow", (e) => setKeyboard(e.endCoordinates.height + androidBarInset())),
      Keyboard.addListener(Platform.OS === "android" ? "keyboardDidHide" : "keyboardWillHide", () => setKeyboard(0)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  const scrollBy = useRef(onScrollBy);
  scrollBy.current = onScrollBy;
  const lowerBy = useRef(cellsLowerBy);
  lowerBy.current = cellsLowerBy;
  const bar = useRef<GlassBarHandle>(null);
  const commands = useRef<CellEditorCommands | null>(null);
  // What's typed, and the open session, for the table's taps, which come
  // from outside React's render.
  const typed = useRef("");
  const open = useRef<CellEditSession | null>(null);
  const kept = useRef(drafts);
  kept.current = drafts;

  const editor = useMemo<CellEditor>(
    () => ({
      formulasOnly,
      ownFormulas,
      // Reported on every render of the table: only a change is news.
      select: (next) => setSelection((prev) => (sameSelection(prev, next) ? prev : next)),
      begin: (next) => {
        // A cell's own formula is a session with its `=` as a prefix that can be dropped.
        if (formulasOnly && next.mode !== "formula" && !(ownFormulas && next.dropPrefix)) return false;
        // A draft kept when the app last went away from this cell: the edit starts from it.
        const draft = next.choices || next.date ? null : (kept.current?.get(cellOf(next)) ?? null);
        const started = draft !== null && draft !== next.initial ? { ...next, initial: draft } : next;
        open.current = started;
        typed.current = started.initial;
        setSession(started);
        setPrefixKept(true);
        setSearching(false);
        setMany(next.selectedMany ?? []);
        setShownDate(next.date?.shown ?? "");
        setStatus(next.mode === "formula" || started !== next ? next.change(started.initial) : {});
        return true;
      },
      end: (key) => {
        if (open.current?.key !== key) return;
        open.current = null;
        setSession(null);
        setStatus({});
      },
      attach: (c) => {
        commands.current = c;
      },
      // Once the keyboard (if any) is up, scroll so the cell sits between
      // the navigation bar and the editor.
      reveal: (first, again) => {
        const s = open.current;
        if (!s) return;
        let rect = first;
        const place = (keyboard: number, looks = LOOKS) => {
          if (open.current?.key !== s.key) return;
          const tall = barHeight.current > 60 ? barHeight.current : editorHeight(s);
          // Clear of the editor by more than the row grip that hangs below the cell;
          // expanded, the cell has only the row's worth of room above the editor.
          const clear = tall > EXPANDED ? 14 : CLEARANCE;
          const foot = Dimensions.get("window").height - (keyboard > 0 ? keyboard + 8 : 30) - tall - clear;
          const top = rect.top + (lowerBy.current?.() ?? 0);
          const bottom = top + rect.height;
          if (bottom > foot) scrollBy.current?.(bottom - foot);
          else if (top < TOP) scrollBy.current?.(top - TOP);
          // Looked at again once that has been done: the cell being edited is always in view.
          if (!again || looks <= 1) return;
          setTimeout(
            () =>
              void again().then((now) => {
                if (!now) return;
                rect = now;
                place(keyboard, looks - 1);
              }),
            LOOK_AGAIN_MS,
          );
        };
        if (s.choices || s.date) {
          setTimeout(() => place(0), 220);
          return;
        }
        const up = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
        if (up) {
          setTimeout(() => place(up.height), 380);
          return;
        }
        // The keyboard's height is known only once it has shown, and the
        // first time it shows can take a while: wait for it rather than
        // placing the cell as if there were no keyboard.
        let done = false;
        const settle = (height: number) => {
          if (done) return;
          done = true;
          sub.remove();
          place(height);
        };
        const sub = Keyboard.addListener("keyboardDidShow", (e) => settle(e.endCoordinates.height));
        setTimeout(() => settle(Keyboard.metrics()?.height ?? 0), 1500);
      },
      tapWhileEditing: (_rowId, _name, reference) => {
        if (open.current?.mode !== "formula" || !expectsReference(typed.current)) return false;
        bar.current?.insert(reference);
        return true;
      },
    }),
    [formulasOnly, ownFormulas],
  );

  // Saved, discarded or handed on: its draft, if it had one, goes.
  const close = () => {
    if (open.current) kept.current?.set(cellOf(open.current), null);
    open.current = null;
    setSession(null);
    setStatus({});
  };

  let state: GlassBarState;
  if (searching) state = { kind: "searching", query };
  else if (session?.date) {
    state = { kind: "dating", label: session.label, detail: session.rowLabel, value: session.date.value, components: session.date.components, shown: shownDate, canClear: !!session.clear };
  } else if (session?.choices) {
    state = {
      kind: "choosing",
      label: session.label,
      detail: session.rowLabel,
      choices: session.choices,
      selected: session.multiple ? many : session.selected,
      multiple: session.multiple,
      canAdd: !!session.addChoice,
      canClear: !!session.clear,
    };
  } else if (session) {
    const formula = session.mode === "formula";
    state = {
      kind: "editing",
      editKey: session.key,
      label: formula && expectsReference(typed.current) ? ADD_A_COLUMN : session.label,
      detail: status.result !== undefined ? `${session.rowLabel}  ${status.result}` : session.rowLabel,
      initialValue: session.initial,
      mode: session.mode,
      keyboard: session.keyboard,
      prefix: session.dropPrefix && !prefixKept ? undefined : session.prefix,
      // Kept or dropped, the edit stays in the same field: only the "=" goes.
      prefixRemovable: session.dropPrefix ? prefixKept : undefined,
      suggestions: session.suggestions,
      chips: formula ? OPERATORS : undefined,
      highlight: formula ? formulaSpans : undefined,
      // Shown while expanded, as the formula is typed.
      working: session.details ? workingOf(session.details(typed.current)) : undefined,
      // Any text can run long; a number, an email or a link can't.
      expandable: session.mode === "line" && (!session.keyboard || session.keyboard === "default"),
      error: status.error
        ? {
            message: status.error.message,
            fixLabel: status.error.replace ? `Use ${status.error.replace.slice(0, 4)}` : status.error.fix ? `Add ${status.error.fix}` : undefined,
          }
        : undefined,
    };
  } else if (selection) {
    state = {
      kind: "selected",
      label: selection.formula ? `ƒ ${selection.label} · every row · ${selection.rowLabel}` : `${selection.label} · ${selection.rowLabel}`,
      value: selection.text,
      prefix: selection.prefix,
      monospaced: selection.formula,
      about: selection.description,
      info: !!selection.facts,
      facts: selection.facts,
      factsTitle: selection.label,
      ...(() => {
        const fix = selection.formula ? undefined : cellFix?.({ rowId: selection.rowId, field: selection.name });
        return fix ? { fix } : {};
      })(),
    };
  } else state = { kind: "rest", query };

  const save = (text: string, then?: () => void) => {
    const s = open.current;
    if (!s) return;
    const r = s.save(text);
    if (!r.ok) {
      setStatus({ error: r.error });
      return;
    }
    close();
    if (then) then();
    else Keyboard.dismiss();
  };

  const props: GlassBarProps = {
    state,
    moreActions,
    onFilter,
    onHeight: (h) => {
      barHeight.current = h;
      setLaidOut(Math.round(h));
    },
    // Grown or shrunk: once it has, put the edited cell just above it again.
    onExpandChange: () => setTimeout(() => commands.current?.revealSelected?.(), 120),
    onSearch: noSearch ? undefined : () => setSearching(true),
    onQueryChange: onQuery,
    onSearchEnd: () => {
      setSearching(false);
      Keyboard.dismiss();
    },
    onClearQuery: () => onQuery(""),
    onDeselect: () => commands.current?.deselect(),
    // From a formula's working: the edit ends, and the field's settings open.
    onFieldSettings: () => {
      const s = open.current;
      const settings = commands.current?.openFieldSettings;
      if (!s || !settings) return;
      s.cancel();
      close();
      Keyboard.dismiss();
      settings(s.name);
    },
    // What the field is, as the web says on hover, and a way into its settings.
    onInfo: () => {
      const sel = selection;
      if (!sel?.facts) return;
      const toSettings = commands.current?.openFieldSettings;
      Alert.alert(sel.label, sel.facts, [
        ...(toSettings ? [{ text: "Field Settings…", onPress: () => toSettings(sel.name) }] : []),
        { text: "OK", style: "cancel" as const },
      ]);
    },
    onInfoSettings: commands.current?.openFieldSettings && selection
      ? () => {
          const toSettings = commands.current?.openFieldSettings;
          if (toSettings && selection) toSettings(selection.name);
        }
      : undefined,
    onEdit: () => commands.current?.editSelected(),
    onCancel: () => {
      open.current?.cancel();
      close();
      Keyboard.dismiss();
    },
    onChange: (text) => {
      typed.current = text;
      const s = open.current;
      if (s) setStatus(s.change(text));
    },
    onSave: (text) => save(text),
    // Sent away mid-edit: saved only if it saves as it stands; otherwise nothing is said, the edit
    // stays open, and what's typed is kept as a draft, for a relaunch too.
    onBackground: (text) => {
      const s = open.current;
      if (!s || s.choices || s.date) return;
      if (text !== s.initial && s.saveIfClean?.(text)) close();
      else if (text !== s.initial) kept.current?.set(cellOf(s), text);
    },
    // Empty a single choice, link or date, and close: there's nothing left to edit.
    onClear: () => {
      open.current?.clear?.();
      close();
    },
    // Return: a value saves and moves down a row, still editing; a formula saves.
    onSubmit: (text) => {
      const s = open.current;
      save(text, s && s.mode === "line" ? () => s.next() : undefined);
    },
    // A missing piece goes in at the cursor; a corrected value is saved as it stands.
    // The "=" taken away: what's typed is a plain value from now on.
    onPrefixRemove: () => {
      const s = open.current;
      if (!s?.dropPrefix) return;
      s.dropPrefix();
      setPrefixKept(false);
      setStatus(s.change(typed.current));
    },
    onFix: () => {
      const s = open.current;
      if (status.error?.replace) save(status.error.replace, s && s.mode === "line" ? () => s.next() : undefined);
      else if (status.error?.fix) bar.current?.insert(status.error.fix);
    },
    // One choice saves and closes; a multi-select toggles and stays open.
    onChoose: (id) => {
      const s = open.current;
      if (s?.multiple && s.toggle) setMany(s.toggle(id));
      else save(id);
    },
    // A new choice: the system's prompt for its name, then it's added and picked.
    onAddChoice: () => {
      const s = open.current;
      if (!s?.addChoice) return;
      Alert.prompt(`New ${s.label.replace(/^ƒ /, "")} choice`, undefined, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Add",
          isPreferred: true,
          onPress: (label?: string) => {
            const name = (label ?? "").trim();
            if (!name) return;
            s.addChoice!(name);
            if (s.multiple) setMany((m) => (m.includes(name) ? m : [...m, name]));
            else close();
          },
        },
      ]);
    },
    // A date saves as it's picked, and stays open to pick again.
    onPickDate: (date) => {
      const r = open.current?.date?.pick(date);
      if (!r) return;
      if (r.ok) setShownDate(r.shown);
      else setStatus({ error: r.error });
    },
  };

  return {
    editor,
    bar,
    props,
    /** The selected cell as the table reported it, for a host that says it in a form of its own (the Mac's inspector). */
    selection,
    /** Open the selected cell's field settings, as the bar's info does; false where the schema can't be edited. */
    fieldSettings: (probe = false): boolean => {
      const settings = commands.current?.openFieldSettings;
      if (!selection || !settings) return false;
      if (!probe) settings(selection.name);
      return true;
    },
    /** Room to leave under the table while an editor stands above the keyboard, so any cell can scroll clear of it. */
    // Kept while a cell is selected, not only while it's edited: Return closes
    // one edit before opening the next, and dropping the room between them
    // would let the table spring back before the next cell is revealed.
    reserve: session || selection ? Math.max(session ? editorHeight(session) : 76, laidOut) + (session?.choices || session?.date ? 0 : keyboard) : 0,
    /** A tap on empty space: save what was typed, close the editor, and deselect. */
    dismiss: () => {
      const s = open.current;
      if (s) {
        if (!s.choices && !s.date) save(typed.current);
        else close();
      }
      setSearching(false);
      Keyboard.dismiss();
      commands.current?.deselect();
    },
    /** The table is being scrolled: an open edit is saved, as the keyboard goes. */
    onScrollBegin: () => {
      if (open.current && !open.current.choices && !open.current.date) save(typed.current);
    },
  };
}
