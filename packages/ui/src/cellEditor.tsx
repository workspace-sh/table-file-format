/**
 * An editor outside the table, which a host can provide (#352): on iOS, one
 * Liquid Glass control at the bottom of the screen shows the selected cell
 * and edits it, instead of a field opening inside a narrow cell. The table
 * reports its selection and hands each edit over as a session; the cell
 * keeps showing the draft as it is typed, so editing still reads as in
 * place. With no provider, cells edit in place as before.
 */
import { createContext, useContext } from "react";
import type { RowPicture } from "./linkedRows";

/** The selected cell, as the editor shows it before editing. */
export interface CellEditorSelection {
  rowId: string;
  name: string;
  /** The field's title. */
  label: string;
  /** The row's title, to say which row. */
  /** What the row is called; empty for the cell that names it. */
  rowLabel: string;
  /** The value as text, or the formula as typed. */
  text: string;
  /** Drawn before `text`, apart from it: the `=` of a cell's own formula (D52). */
  prefix?: string;
  /** A formula column: `text` is its formula. */
  formula: boolean;
  /** The field's description (SPEC section 2: its help), if it has one. */
  description?: string;
  /**
   * What the column is, a line each: its kind and rules, description,
   * formula and stored key; what the web shows when a header is hovered.
   */
  facts?: string;
}

/** What the editor shows about a draft as it changes. */
export interface CellEditStatus {
  /**
   * Why it can't be saved, and a fix the editor can offer: `fix`, text to
   * insert at the cursor (a missing bracket); `replace`, a whole value to
   * save instead (a two-digit year read as this century).
   */
  error?: { message: string; fix?: string; replace?: string };
  /** This row's result with the draft (a formula). */
  result?: string;
}

/** A formula's working, as the web's formula panel shows it: what it read, and what it gives. */
export interface FormulaDetails {
  /** What it read in this row, each as the cell shows it. */
  thisRow: { label: string; shown: string }[];
  /** What it read in other rows. */
  otherRows: { label: string; shown: string }[];
  /** This row's value now. */
  result: string;
  /** This row's value once the draft is saved, when the draft differs. */
  after?: string;
}

/** One edit, handed to the editor by a cell. */
export interface CellEditSession {
  /** Changes for every edit, so the editor starts a fresh field. */
  key: string;
  rowId: string;
  name: string;
  label: string;
  /** What the row is called; empty for the cell that names it. */
  rowLabel: string;
  initial: string;
  /** `line`: a value, Return saves; `formula`: grows, Return saves; `text`: grows, Return is a new line. */
  mode: "line" | "formula" | "text";
  keyboard?: "default" | "decimal-pad" | "numeric" | "numbers-and-punctuation" | "email-address" | "url" | "phone-pad";
  /** Shown before the typed value, as the web's cell shows it: a currency's symbol, or a formula's `=`. */
  prefix?: string;
  /**
   * The reader dropped the prefix (tapped it, or Backspace before the first character): a formula's
   * `=`, whose going makes the text a plain value (D52). Present means the prefix can be dropped; a
   * currency's symbol can't. Every save after it saves the text alone.
   */
  dropPrefix?(): void;
  /** Word suggestions, autocorrection and capitals: prose only, never a number, code or formula. */
  suggestions?: boolean;
  /** A choice field: picked, not typed. Each in its colours, as its pill is drawn, its picture or its icon before its name; a linked row with its picture, or the dot of its colour. */
  choices?: { id: string; label: string; colors?: { light: { bg: string; fg: string }; dark: { bg: string; fg: string } }; icon?: string; picture?: RowPicture; dot?: { light: string; dark: string } }[];
  /** Add a new choice to the field and pick it. */
  addChoice?(label: string): void;
  selected?: string;
  /** A multi-select: each choice turns on or off, saved as it's tapped. */
  multiple?: boolean;
  selectedMany?: string[];
  /** Turn one choice on or off and save; returns what's now on. */
  toggle?(id: string): string[];
  /** A date, time, or date and time: picked from the system's calendar. */
  date?: {
    value?: Date;
    components: ("date" | "hourAndMinute")[];
    /** The value as shown. */
    shown: string;
    /** Save a picked date; returns what to show for it. */
    pick(date: Date): { ok: true; shown: string } | { ok: false; error: { message: string } };
  };
  /** The draft changed (the cell shows it); returns what to say about it. */
  change(text: string): CellEditStatus;
  /** Save. Refused, the edit stays open with the reason (the draft can't be held). */
  save(text: string): { ok: true } | { ok: false; error: { message: string; fix?: string; replace?: string } };
  /**
   * Save what's typed as it stands and stay open: the app is being left, and
   * may not come back. Cancelled after, the cell has what it had before.
   */
  keep?(text: string): void;
  /**
   * Empty the cell and end the edit, as the Delete key does on the web: a
   * single choice, a single link or a date, which have nothing to type away.
   */
  clear?(): void;
  /** A formula's working with `draft`, for the editor to show on request. */
  details?(draft: string): FormulaDetails;
  /**
   * The edit left unfinished (a tap on another cell, the table left): what's typed is saved as it stands, and its
   * cell says what's wrong with it. False when there's nothing typed to save (a link, picked).
   */
  leave?(text: string): boolean;
  /** Discard the edit. */
  cancel(): void;
  /** After a save by Return: move down a row and edit there. */
  next(): void;
}

/** What the table can be asked to do by the editor. */
export interface CellEditorCommands {
  deselect(): void;
  /** Edit the selected cell, as a second tap on it does. */
  editSelected(): void;
  /** Report where the selected cell is again (`reveal`), as when the editor changes size. */
  revealSelected?(): void;
  /** Open a field's settings, as clicking its heading does. Absent where the schema can't be edited. */
  openFieldSettings?(name: string): void;
}

export interface CellEditor {
  /**
   * This editor takes formulas only: every other cell is edited in place,
   * with the platform's own controls (its menu of choices, its date
   * picker), as with no editor. A Mac, where a cell has room to be typed in.
   */
  formulasOnly?: boolean;
  /** With `formulasOnly`, a cell's own formula (D52) comes here too, not only a formula column's. */
  ownFormulas?: boolean;
  select(selection: CellEditorSelection | null): void;
  /** Take over an edit; false leaves the cell to edit in place. */
  begin(session: CellEditSession): boolean;
  /** The cell's edit ended on the table's side (it went away, or another began). */
  end(key: string): void;
  attach(commands: CellEditorCommands | null): void;
  /**
   * Keep this cell in view while it's edited: where it is on screen
   * (window coordinates) as its edit begins.
   */
  /**
   * `again` says where the cell is now: the page may still be on its way to it (a row just added), or go less far
   * than it was asked to.
   */
  reveal?(rect: { top: number; left: number; width: number; height: number }, again?: () => Promise<{ top: number; left: number; width: number; height: number } | null>): void;
  /**
   * While a formula is being edited, a tap on a cell may add a reference
   * to it (`reference`: the column's name, or its coordinate in a sheet)
   * instead of selecting it. Returns true when it did.
   */
  tapWhileEditing?(rowId: string, name: string, reference: string): boolean;
}

export const CellEditorContext = createContext<CellEditor | null>(null);

/** The host's editor, if it provides one. */
export function useCellEditor(): CellEditor | null {
  return useContext(CellEditorContext);
}
