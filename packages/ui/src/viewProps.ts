// What a view takes, whatever draws it: these views on web and React
// Native, and table-gtk's on Linux. An app wires one set of callbacks and
// hands them to either.

import type { AgreedWording, CellFormula, Field, ParsedTable, Row, SheetRef, TableSchema, View, ViewRows } from "@workspace.sh/table-core";

/** How long an answer is kept, as a menu or a line says it. */
export interface AnswerKept {
  /** "Kept Until 4 January 2027", or "Past Its Last Day, 4 January 2027". */
  label: string;
  past: boolean;
}

export interface ViewProps {
  /**
   * Fields a form of this table fills (core's formQuestionFields): they hold values only, so `=` typed
   * there is text, never a formula.
   */
  formQuestions?: readonly string[];
  view: View;
  rows: Row[];
  /**
   * Draw only the first of what the view shows: so many rows of a table
   * or a list, cards down each column of a board, cards of a gallery. For
   * a view drawn in place with `rest=more` (SPEC section 10). `rows` is
   * still every row, so what is counted stays the whole view's: a table's
   * totals, a group's count, a board column's count, and a column that
   * has more says how many. (table-gtk's views are told the same through
   * their EmbeddedContext.)
   */
  cut?: number;
  /**
   * A table's columns share the whole width it's given, rather than
   * stopping at their natural widths: a view drawn in place with
   * `width=full` (SPEC section 10). Other layouts are as wide as they're
   * given already.
   */
  fillWidth?: boolean;
  /**
   * The widest a table grows (its columns at their natural widths, with its
   * lines) or a board is (its columns side by side), or null when it takes
   * whatever width it's given: for what sits
   * with it, such as an embed's caption line, to be as wide as it is. Told
   * again only when that changes, not as its space does.
   */
  onWidest?: (width: number | null) => void;
  /**
   * For a table whose rows are in the index (`ParsedTable.indexed`): what
   * the view reads them from, a window at a time. `rows` is then empty.
   * A view that can't read a source draws from `rows`.
   */
  source?: ViewRows;
  /** What the reader is searching for, when they are: `rows` are already what it found. */
  searchQuery?: string;
  schema: TableSchema;
  bodies?: Record<string, string>;
  /**
   * Sibling `.table/` directories indexed by their path (the value
   * stored in a field's `relation.table` declaration). Provided by
   * the consuming app so relation cells can resolve the target row's
   * display value. Cells with no resolvable target render the raw id
   * with a "broken" visual state.
   */
  relatedTables?: Record<string, ParsedTable>;
  onUpdateRow?: (rowId: string, fieldName: string, value: unknown) => void;
  /**
   * A card dropped on a board: put in a column (`to`, the field the board is grouped by and its new value;
   * absent when it stays in its own) and in its place there (`order`, the view's), as one edit, so one undo
   * takes it back. Absent: made with onUpdateRow and onUpdateView, as two.
   */
  onMoveCard?: (rowId: string, to: { field: string; value: unknown } | null, order: string[]) => void;
  /** The table's cells' own formulas (D52): what a cell with one shows when it's edited. */
  cells?: CellFormula[];
  /** Give a cell its own formula, in the stored form, or take it away (null). Absent: `=` is typed as text. */
  onSetCellFormula?: (rowId: string, fieldName: string, expr: string | null) => void;
  /** Work the table's loops out by repeating (D60), or not (null). Absent: the formula panel doesn't offer it. */
  onSetIteration?: (iteration: { max: number; change: number } | null) => void;
  /** Ask which block of a Sheet view's cells to merge, from a cell (D58). Absent: cells can't be merged. */
  onAskMerge?: (rowId: string, fieldName: string) => void;
  /** Merge the block of cells between two corners, as selected (D58). Absent: a selection of cells offers no Merge. */
  onMergeCells?: (from: { rowId: string; field: string }, to: { rowId: string; field: string }) => void;
  /** Show the merged block over a cell as its cells again (D58). */
  onUnmerge?: (rowId: string, fieldName: string) => void;
  /** Ask for a cell's note, starting from `note`, the one it has (D57). Absent: notes can't be edited. */
  onAskCellNote?: (rowId: string, fieldName: string, note?: string) => void;
  onUpdateField?: (fieldName: string, patch: Partial<Field>) => void;
  /** Rename a field: its name becomes `to` everywhere it's used (renameField). Absent: the name isn't edited. */
  onRenameField?: (fieldName: string, to: string) => void;
  onAddEnumValue?: (fieldName: string, value: string) => void;
  /** Remove a choice from a field; rows holding it lose it (the host asks first). */
  onRemoveEnumValue?: (fieldName: string, value: string) => void;
  /** Delete a field from the table: its values and every view's use of it (the host asks first). */
  onDeleteField?: (fieldName: string) => void;
  /** Delete several fields at once, from whole columns selected (the host asks once, first). */
  onDeleteFields?: (fieldNames: string[]) => void;
  onMoveField?: (fieldName: string, delta: -1 | 1) => void;
  /**
   * Put the table's schema back as it was: a field's settings, cancelled.
   * Absent: the field editor puts its field back through onUpdateField and
   * onMoveField, which leaves `schema-version` raised.
   */
  onRestoreSchema?: (schema: TableSchema) => void;
  /** Add a field: at the end, or beside another (`place`, a column's "Insert Field Left/Right"). */
  onAddField?: (field: Field, place?: { name: string; side: "before" | "after" }) => void;
  /**
   * Opens the new-field editor each time it changes (a toolbar's or menu's
   * New Field), at the "+" on the end of the header. Table layout only.
   */
  newFieldRequest?: number;
  /**
   * Add an empty row. The app mints its id (D23) and may return it: the
   * table then opens that row's first cell for typing.
   */
  onAddRow?: (values?: Record<string, unknown>, agreed?: AgreedWording) => string | void;
  /** On a form view: add a question to it, asked for from under its questions. Absent, the form offers none. */
  onAddQuestion?: () => void;
  /** Delete a row, and its body. The app confirms first if it wants to. */
  onDeleteRow?: (rowId: string) => void;
  /**
   * Pictures on the web (a gallery led by a picture's address): whether the reader has agreed to
   * load from its site, and how to ask them. Fetching tells that site who looked, and when, so
   * nothing is fetched without it. Absent, such a picture's place stays empty.
   */
  remoteImages?: {
    mayLoad: (url: string) => boolean;
    /** Asked from a tap on the picture's place: `at` is where it is in the window, `all` every picture on the web in the view. `null` is "not now". */
    ask?: (url: string, at?: { top: number; left: number; width: number; height: number }, all?: string[]) => Promise<boolean | null>;
  };
  /**
   * Put text on the system's clipboard: cells copied, as shown, tab-separated (#917). Absent,
   * nothing offers Copy.
   */
  onCopyText?: (text: string) => void;
  /** Delete several rows at once, from whole rows selected (the host asks once, first). */
  onDeleteRows?: (rowIds: string[]) => void;
  /**
   * Erase rows, or single fields of rows, for good (SPEC section 15), from a row's or a cell's menu. The app asks
   * first. Absent for whoever may not: nothing then offers Erase.
   */
  onErase?: (what: { row: string; field?: string }[]) => void;
  /** How long a row that is an answer is kept, and what says more of it when that's pressed. Absent, or undefined for a row: nothing to say. */
  kept?: { of: (rowId: string) => AnswerKept | undefined; open: (rowId: string) => void };
  /**
   * A view of held answers ("To review", SPEC section 4's `held: true`): add rows to the table they're
   * held for, from a row's menu or whole rows selected. Absent: nothing offers Add to Table.
   */
  onAddToTable?: (rowIds: string[]) => void;
  /** Change a held answer, and then add it. Absent: it's added as it is, and changed there. */
  onChangeAndAdd?: (rowId: string) => void;
  /**
   * The whole rows selected, as they change: their ids in the order shown, or none. For a host that
   * offers what can be done to them in its own bar (a Mac's toolbar, a phone's bottom bar).
   */
  onSelectRows?: (rowIds: string[]) => void;
  onOpenBody?: (rowId: string) => void;
  /** Opens a whole row to correct it, away from the table: a card, an event, an answer. Absent: opening one opens its page. */
  onEditRow?: (rowId: string) => void;
  /**
   * An attachment cell is edited (SPEC section 6): the app's to answer in
   * its platform's way. With nothing in the cell it asks for a file, copies
   * it into the table's attachments/ folder and sets the cell to its
   * filename; with `current` (the file the cell names) it shows that file,
   * and offers to replace it or take it out. Absent: an attachment's name
   * is typed.
   */
  onAttachFile?: (rowId: string, fieldName: string, current?: string) => void;
  onUpdateView?: (patch: Partial<View>) => void;
  /**
   * Called when a relation cell is clicked. Address takes the form
   * `<table-path>#row=<id>` (see docs/SPEC.md, "Addressing"). Apps
   * implement to navigate to the target row.
   */
  onOpenRelation?: (address: string) => void;
  /**
   * Every row of the table as stored, not only those this view shows, so
   * a formula reading another row (D34) can be previewed and explained.
   */
  allRows?: Row[];
  /** This table's key in `relatedTables`, so lookups and linked rows preview (D36). */
  tableKey?: string;
  /**
   * A Sheet view's grid as saved (D41): every row in grid order, each
   * row's number, and the Sheet views a formula may name. Row numbers
   * and formulas follow it, whatever this reader's own sort or search.
   */
  sheet?: { order: string[]; position: Map<string, number>; sheets: SheetRef[] };
  /**
   * A view with merged cells (D58): its rows' ids in its own order, which a
   * merge's rows are between, whatever this reader's own sort or search.
   */
  grid?: readonly string[];
  /** Add a row above or below another. Absent where a sort decides where rows go. */
  onInsertRow?: (anchor: string, where: "above" | "below") => void;
  /** Where you are in the view, reported as it changes: the cell selected. For history, which keeps it. */
  onPlace?: (place: { rowId?: string; field?: string }) => void;
  /**
   * A place to put back, going back to the view: the cell selected again. `n` counts each, so the same one twice is news.
   * `flash`: it was just changed from outside the cell (a fix chosen elsewhere), and is washed green for a moment so it's seen.
   */
  restorePlace?: { place: { rowId?: string; field?: string }; n: number; flash?: boolean; edit?: boolean; text?: string } | null;
  /**
   * A key typed on a cell this view can't edit, as a preview of a table is
   * drawn: a character, or "Backspace". Given, a press on such a cell
   * chooses it, and what's typed is kept for the table that takes the
   * preview's place, which starts its edit with it (`restorePlace.text`).
   */
  onTypeAhead?: (key: string) => void;
  /**
   * For the app that scrolls the view: which row is at a point on screen,
   * and where a row is now, in window coordinates. How far down is kept
   * as a row and an offset into it, which survives rows drawn a window
   * at a time, where a pixel offset alone would not.
   */
  onPlaceMeasure?: (measure: PlaceMeasure | null) => void;
}

export interface PlaceMeasure {
  /** The row at window `y` (or the nearest), and how far into it `y` is. */
  rowAt(y: number): Promise<{ rowId: string; offset: number } | null>;
  /** A row's top, in the window, now; null when it isn't shown. */
  topOf(rowId: string): Promise<number | null>;
}
