/**
 * What the bar shows. The host app owns this and changes it in response to
 * the callbacks; the bar animates between whatever it is given.
 */
export type GlassBarState =
  /** Filter, Search and More. A non-empty query shows as results, with its clear button. */
  | { kind: "rest"; query?: string }
  /** Search raised above the keyboard. */
  | { kind: "searching"; query: string }
  /**
   * A selected cell: its label ("Owner · iOS Pro launch") and value or
   * formula; a line about the field when it has one; `info`, an ⓘ for more.
   */
  | {
      kind: "selected";
      label: string;
      value: string;
      /** Drawn before the value, apart from it: the `=` of a cell's own formula. */
      prefix?: string;
      monospaced?: boolean;
      about?: string;
      info?: boolean;
      /**
       * What the field is, a line or two ("Choice · 4 choices · required"),
       * with `factsTitle` (its name) over it: the ⓘ shows them in a popover
       * (#704). Absent, the ⓘ calls `onInfo`.
       */
      facts?: string;
      factsTitle?: string;
      /**
       * The cell breaks its table's rules: what's wrong, said under its value,
       * and a button to put it right ("Make It 0", or "Fix…" to choose).
       */
      fix?: { problem: string; label: string; onPress: () => void };
    }
  /** The editor. */
  | GlassBarEditing
  /** Picking a field's choices: no keyboard. `multiple`: each tap turns one on or off. */
  | { kind: "choosing"; label: string; detail?: string; choices: GlassBarChoice[]; selected?: string | string[]; multiple?: boolean; canAdd?: boolean; canClear?: boolean }
  /** Picking a date or time with the system's calendar: no keyboard. */
  | { kind: "dating"; label: string; detail?: string; value?: Date; components: ("date" | "hourAndMinute")[]; shown?: string; canClear?: boolean };

export type GlassBarEditing = {
  kind: "editing";
  /** Identifies one edit; a new key starts a new field (moving to the next row). */
  editKey: string;
  /** What is being edited ("Owner", "ƒ Left · every row"). */
  label: string;
  /** The right-hand side of the header: the row, or this row's result. */
  detail?: string;
  /** The value the field starts with. */
  initialValue: string;
  /**
   * `line`: a short value; Return saves and moves on.
   * `formula`: monospaced, grows up to five lines; Return saves.
   * `text`: long text, grows; Return is a new line, so only Save saves.
   */
  mode: "line" | "formula" | "text";
  /**
   * A one-line value that may still run long (any text): it wraps as it
   * grows and can expand, though Return still saves and moves on. Formulas
   * and `text` always can; numbers, dates and the like never.
   */
  expandable?: boolean;
  keyboard?: "default" | "decimal-pad" | "numeric" | "numbers-and-punctuation" | "email-address" | "url" | "phone-pad";
  /** Shown before the field, in the field's own type: a currency's symbol, or a formula's `=`. */
  prefix?: string;
  /**
   * The prefix can be taken away (a cell's own formula's `=`): tapping it, or
   * Backspace at the very start, calls `onPrefixRemove`. `false` once it has
   * gone. Either way, set means the field is the bar's own native one, which
   * reports that Backspace, so the edit keeps its field when the prefix goes.
   */
  prefixRemovable?: boolean;
  /** Word suggestions, autocorrection and capitals. Off for anything but prose. Default on. */
  suggestions?: boolean;
  /** Buttons above the capsule: operators, or suggestions. */
  chips?: GlassBarChip[];
  /**
   * How the value is worked out (a formula: what it read, its result and
   * what saving gives), shown under the field while the bar is expanded.
   */
  working?: GlassBarWorking;
  /**
   * A formula: where its colours go, worked out from its text as it is
   * typed. iOS draws them in the bar's own field (Expo UI's TextField takes
   * plain text only).
   */
  highlight?: (text: string) => GlassBarSpan[];
  /** Why it can't be saved, with an optional fix. */
  error?: { message: string; fixLabel?: string };
};

/**
 * A button above the capsule. `insert`: text the bar puts at the cursor
 * when tapped (an operator), stepping back `cursorBack` characters after it
 * (1 puts the cursor between a pair of brackets); otherwise only `onChip`
 * runs. `symbol`: an SF Symbol name. When every chip has one, the chips
 * share one glass background, as a toolbar's buttons do; `label` is then
 * what VoiceOver reads.
 */
export type GlassBarChip = { id: string; label: string; detail?: string; insert?: string; cursorBack?: number; symbol?: string };

/** Imperative access for the host app: tapping a column while writing a formula inserts its name. */
export type GlassBarHandle = { insert: (text: string, cursorBack?: number) => void };
/** A choice, optionally in its own colours (a light wash of `bg`, the label in `fg`). */
export type GlassBarChoice = { id: string; label: string; colors?: { light: { bg: string; fg: string }; dark: { bg: string; fg: string } } };

/** A formula's working, a section at a time: rows of a label and the value it stands for. */
export type GlassBarWorking = {
  sections: { title?: string; rows: { label: string; value: string; strong?: boolean }[] }[];
};

/** A stretch of a formula to colour, by UTF-16 offsets. */
export type GlassBarSpan = { start: number; end: number; kind: "ref" | "fn" | "str" | "num" | "op" };

/**
 * A file's details, shown in a popover from More (More › Details, #704):
 * what it is and where, and its last few changes. `more` goes on to deeper
 * work, such as the whole history, which is a sheet.
 */
export type GlassBarDetails = {
  title: string;
  subtitle?: string;
  /**
   * `full`: the whole of a value shortened in its row (a file's path): a tap shows it there, wrapped,
   * and a touch and hold offers Copy (`onCopy`).
   */
  rows: { label: string; value: string; full?: string; onCopy?: () => void }[];
  /** A second list under a line: the last few changes, say. */
  recent?: { label: string; value: string }[];
  more?: { label: string; onPress: () => void };
  /**
   * Actions on the file, side by side under its facts (Rename…, Move…). Each
   * runs once the popover has gone.
   */
  actions?: { label: string; symbol?: string; onPress: () => void }[];
};

/** One action in the More menu. */
export type GlassBarAction = {
  label: string;
  symbol?: string;
  /** Shown, but not to be pressed now: Undo with nothing to undo. */
  disabled?: boolean;
  /** A line above it in the menu: where a new group of actions starts. */
  startsGroup?: boolean;
  /**
   * Side by side with the actions next to it that are also `row`, as one
   * row of icons with short labels (Mail's and Notes' menus): for a few
   * actions on the same thing, such as a file's Rename, Move and Details.
   * iOS; elsewhere they're listed as usual.
   */
  row?: boolean;
  onPress: () => void;
};

/**
 * A light message above the bar, saying what an edit did that can't be
 * seen (rows that left the view, #598), with Undo. `lead` is the part that
 * changes as it counts, drawn to roll from one number to the next; `n`
 * moves each time it changes.
 */
export type GlassBarToast = {
  lead: string;
  rest: string;
  /** All of it, to be read out. */
  label: string;
  n: number;
  onUndo: () => void;
};

export type GlassBarProps = {
  state: GlassBarState;
  /** A message above the bar, at rest or with a cell selected (never over an editor's choices). */
  toast?: GlassBarToast | null;
  /** More's menu. Without it, More calls `onMore`. */
  moreActions?: GlassBarAction[];
  /** Shown: the file's details, in a popover from More. */
  details?: GlassBarDetails | null;
  /** The details' popover was closed (a tap outside it). */
  onDetailsClose?: () => void;
  ref?: import("react").Ref<GlassBarHandle>;
  onFilter?: () => void;
  /**
   * At rest, what the lead button is: its SF Symbol and what VoiceOver reads.
   * It still calls `onFilter`. Absent: Filter. (A document's bar, say, makes
   * it Edit.)
   */
  restLead?: { symbol: string; label: string };
  /**
   * At rest, a notice that shares the lead's glass: one capsule, the lead's
   * button at its start and the notice after a line, across the room up to
   * Search and More ("Read-only" over where a document is from, beside its
   * Edit a Copy). Tapped, the notice calls `onPress`; the lead still calls `onFilter`.
   */
  restNotice?: { title: string; detail?: string; onPress?: () => void };
  /**
   * At rest, a choice between the lead and Search: a capsule saying what's
   * chosen, opening the system's menu (a calendar's Month, Week or Agenda).
   */
  restChoice?: { label: string; options: { id: string; label: string; symbol: string; on: boolean }[]; onChoose: (id: string) => void };
  /**
   * At rest, the lead and Search are shown but can't be used: drawn dimmed and
   * disabled, More still working (a file that couldn't be read, which has no
   * view to set and nothing to search). iOS.
   */
  restDisabled?: boolean;
  /**
   * At rest, a second circle beside the lead, in the same glass: something the
   * screen has put away and can bring back (a document's waiting actions, as a
   * bolt beside Edit). It appears and goes with the glass's own morph. iOS.
   */
  restBeside?: { symbol: string; label: string; onPress: () => void } | null;
  onMore?: () => void;
  /** Rest: Search tapped. Absent: there is no search, and the bar at rest is its two buttons. */
  onSearch?: () => void;
  /**
   * How Search sits at rest. `field` (the default): a capsule across the bar.
   * `button`: a circle beside More, minimised as iOS minimises a toolbar's
   * search, which leaves the bar's middle to the content. Pressing it opens
   * the field with the keyboard up. Either way, while there's a query the
   * field stays open, so what was found stays in reach.
   */
  searchStyle?: "field" | "button";
  /** What Search is called, as the placeholder and for VoiceOver ("Search rows"). Default: Search. */
  searchLabel?: string;
  onQueryChange?: (query: string) => void;
  /** Searching: Close, or Return. The query stays. */
  onSearchEnd?: () => void;
  onClearQuery?: () => void;
  /**
   * What the search found, shown at the end of the field ("2 of 7"): a
   * document's find, where the matches are in the text rather than a list
   * of rows. With `onSearchStep`, chevrons go to the next and previous one.
   */
  searchResult?: string;
  onSearchStep?: (step: 1 | -1) => void;
  /** Selected: the capsule tapped, to edit. */
  onEdit?: () => void;
  /** Selected: ✕. */
  onDeselect?: () => void;
  /** Selected: the ⓘ, for what the field is. */
  onInfo?: () => void;
  /** Selected, in the ⓘ's popover: open the field's settings. Absent: the popover has no button. */
  onInfoSettings?: () => void;
  /** Expanded, under a formula's working: open the field's settings. */
  onFieldSettings?: () => void;
  /** Editing or choosing: ✕. Discards the edit. */
  onCancel?: () => void;
  onChange?: (value: string) => void;
  /** Save tapped. */
  onSave?: (value: string) => void;
  /** Editing, and the app went to the background: saved if it can be as it stands, else kept as a draft. */
  onBackground?: (value: string) => void;
  /**
   * Return in a `line` or `formula` field: save and move on. The bar never
   * saves on its own when the keyboard goes; a host whose content dismisses
   * the keyboard by scrolling should save when that scroll begins.
   */
  onSubmit?: (value: string) => void;
  onChip?: (id: string) => void;
  /** Editing: the removable prefix tapped, or Backspace at the very start. */
  onPrefixRemove?: () => void;
  onFix?: () => void;
  onChoose?: (id: string) => void;
  /** The "+" after the choices: add a new one. */
  onAddChoice?: () => void;
  /** Choosing one, or a date: "None" or Clear empties the cell. */
  onClear?: () => void;
  onPickDate?: (date: Date) => void;
  /** The editor expanded or collapsed: a host can scroll what's edited into view above it. */
  onExpandChange?: (expanded: boolean) => void;
  /** The bar's height as laid out (above the home indicator or keyboard), for keeping content clear of it. */
  onHeight?: (height: number) => void;
};
