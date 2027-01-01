// A .table opened as a document of its own, over table-ui's views (iOS,
// Android, macOS): table-gtk's TableFile is the same for GTK. The same state
// as an app of its own (useEmbeddedTable), so edits are written to the
// folder, go to its history, and can be undone. The view fills the page it
// is in: the host's scroll view, given through PageScrollContext as the
// .table app's own screens give theirs, with no frame of its own.
//
// What goes around the view is the host's to draw in its platform's way (a
// phone's header menus and glass bar, a Mac's toolbar): it is handed a
// TableFileChrome, with the file's tables and views, the search, New View,
// View Settings and undo. A single-file .table has nowhere to be written, and is to
// look at.

import type { Fix, Problem } from "@workspace.sh/table-core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert } from "react-native";
import { css, html } from "react-strict-dom";
import { addressedView, formQuestionList, newViewId, parseAddress, type ParsedTable, type Row, type View } from "@workspace.sh/table-core";
import { joinPath } from "@workspace.sh/table-core/io";
import { BodyEditor, EditRow, DisplaySettingsProvider, ViewSettings } from "@workspace.sh/table-ui";
import { viewAddress } from "./history.ts";
import { AskedOfViewContext, OptionsInBar, remember, remembered, tableViewKey } from "@workspace.sh/table-ui";
import { LAYOUT_LABELS, LAYOUT_SYMBOLS, START_LAYOUTS, type TextFiles, type ViewProps } from "@workspace.sh/table-ui/shared";

import { bundleOf, bundleTables, tableNameOf } from "./bundles.ts";
import type { Confirm } from "./confirm.ts";
import { linkedRowAddress, writingAfter, type EmbeddedTableFiles, type EmbedRead, type EmbedShown } from "./embed.ts";
import { erasing, rowNameFor, rowTitleFor, sheetReaders } from "./edits.ts";
import { formTables } from "./moveForm.ts";
import { attachedNames, droppedAttachments } from "./droppedAttachments.ts";
import { isGone, type Library } from "./library.ts";
import { LayoutView } from "./layoutView.tsx";
import { useEmbeddedTable, useUntilErased } from "./react.ts";
import type { IndexDatabase } from "./indexHost.ts";
import { inTurnAt } from "./heldFiles.ts";
import { useFront } from "./useFront";
import { useIndexedTables } from "./useIndexedTables.ts";
import { readingText } from "./reading.ts";
import { reviewCallbacks, viewSearches } from "./appState.ts";
import { nextTableName, startOf } from "./creating.ts";
import { filteredRows, type FilteredRows } from "./filteredRows.ts";
import { floodedForm, heldAsAsked, isReview, offeredName, waitingCount } from "./review.ts";
import { keptForLonger, keptOf } from "./answerKept.ts";
import { askName, asksNames } from "./askName";
import { problemItems, type ProblemItem } from "./problemWords";
import { whyNot } from "./whyNot.ts";

/** What the host draws around the view: the file's tables and views, and what can be done to them. */
export interface TableFileChrome {
  /** The file's tables, by key, with their titles. */
  tables: { key: string; title: string }[];
  /** Where the reader is: the table, view and any open row page, as an address `at` can go back to. */
  address: string;
  /** The table on screen. */
  table: string;
  showTable: (key: string) => void;
  /** A new table in the file, its name asked for (or "Table 2" where the platform has no prompt). Absent when it's to look at only. */
  addTable?: () => void;
  /** Changes the title of the table on screen, asked for. Absent when it can't be, or the platform has no prompt. */
  renameTable?: () => void;
  /** Deletes the table on screen, once asked. Absent for a file's only table. */
  deleteTable?: () => void;
  /**
   * The table's views, with their names and layouts ("Board"), each layout's symbol (LAYOUT_SYMBOLS). `menuName` is how a views menu says it:
   * "To review (3)" for its held answers' view, which is offered while some wait (review.ts).
   */
  views: { id: string; name: string; menuName: string; layout: string; symbol: { sf: string; material: string }; held?: boolean }[];
  /** The view on screen. */
  view: string;
  showView: (id: string) => void;
  /** The rows shown, as a count says it ("8 of 8 rows"). */
  count: string;
  /**
   * While the view has a filter that hides rows: what to say of it, and showing them all, or the filter again. This
   * viewer's own, until they put it back: the view is as it was for everyone. Absent while searching, and where nothing is hidden.
   */
  filtered?: FilteredRows;
  /** The same as numbers: rows shown, out of how many (the search's while searching). */
  shown: number;
  total: number;
  /** While a large table is read into its index: how far along, as said ("Reading 120,000 of 1,000,000 rows"). */
  reading?: string;
  /** While searching, what was found, for the search field ("2 rows"). */
  found?: string;
  query: string;
  search: (text: string) => void;
  /** Whether the view on screen can be searched: not a form, which has no rows to search. Hide search where it's false. */
  canSearch: boolean;
  /** To look at only: nothing can be changed (a single-file .table, or a reader who can't write). */
  lookOnly: boolean;
  /** Opened from a single-file .table: its changes can't be saved. */
  fromArchive: boolean;
  addView: () => void;
  openSettings: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** What undo would take back ("Delete Row"), and redo make again. */
  undoName: string | null;
  redoName: string | null;
  undo: () => void;
  redo: () => void;
  /** Where the table lives, as the .table app's window says it under its title ("Shop (shop.table) › Orders"). */
  breadcrumb: string;
  /** Whether its rows meet its schema, said ("schema valid"), and what that means. */
  valid: boolean;
  /** Whether that's known: "unchecked" for a large table not checked (or being checked), drawn as the row count is, not green (viewSummary's `standing`). */
  standing: "valid" | "invalid" | "unchecked";
  /** Every problem the table on screen has, with its place and fixes (table-core's problemsOf). */
  problems: Problem[];
  /** The same in a person's words, a merge conflict as one decision, in the order they're listed (problemWords). */
  problemItems: ProblemItem[];
  /** Whether fixes can be made here: not to look at only, nor in a table held in its index. */
  canFix: boolean;
  /** Makes `fixes` as one edit called `name` ("Make It 0"), undone as any other. */
  fix: (fixes: Fix[], name: string) => void;
  /** Selects a cell, bringing it into view, washed green for a moment as one just changed. */
  reveal: (rowId: string, field: string) => void;
  validity: string;
  validityHint: string;
  /** Back and Forward through the places gone to in the file (its tables, views and rows). */
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
  /**
   * While "To review" (a table's held answers) is on screen and can be changed: how many wait, how many
   * rows are selected, and what's done to them, for the host's own bar (a Mac's toolbar, a phone's
   * bottom bar). Delete asks first, as deleting rows does; both are undone as any edit.
   */
  review?: {
    waiting: number;
    selected: number;
    addToTable: () => void;
    delete: () => void;
    /** Some wait because too many came at once: that form's stronger check against spam (`extra_check`), for the host to offer by its own name. */
    extraCheck?: { on: boolean; set: (on: boolean) => void };
  };
  /** A new row; a new field, in a table layout only (from its header). Neither when it's to look at only. */
  canAddRow: boolean;
  /**
   * With `optionsInBar`, while nothing has been done with a new table: the layout it is now, what it can be, and
   * making it that. For the host to offer beside the document, never in it.
   */
  start?: { layout: string; choices: { layout: string; label: string }[]; choose: (layout: string) => void };
  /**
   * What the view on screen adds ("New Event"), and adding it: for a menu or a keyboard shortcut. The view offers
   * it too, where the new thing will go, so a bar needs no button for it. A form's is a question.
   */
  add?: { label: string; onPress: () => void };
  /** With `optionsInBar`, on a form view: how many answers it has, and opening them. */
  answers?: { count: number; open: () => void };
  canAddField: boolean;
  newRow: () => void;
  newField: () => void;
}

export interface TableFileViewProps {
  /** The file, read over the host's files (readTableFileWith, readTableArchiveFile); null while it's read. */
  read: EmbedRead | null;
  /** How the host writes the file back (embedFilesWith over its files). */
  files: EmbeddedTableFiles;
  readOnly?: boolean;
  locale?: string;
  /**
   * Where to go in the file: an address as the file's (`…/projects.table#table=tasks&view=v2&row=t3`). Its
   * table and view are shown, its row selected, its page opened when it has one. Each new `n` goes there again.
   */
  at?: { address: string; n: number };
  /** A linked row in another `.table` was chosen: its address as that file's, for the host to open. */
  onOpenLink?: (address: string) => void;
  /** Ask a question in the host's way; the platform's alert by default. */
  ask?: (confirm: Confirm, answer: (response: string) => void) => void;
  /** What goes around the view, drawn by the host. */
  chrome?: (file: TableFileChrome) => ReactNode;
  /**
   * The same, handed up for a host that draws it elsewhere (its own bar):
   * called when what it says changes, not at every render (its functions
   * are new each time), and with null when the file is closed.
   */
  onChrome?: (file: TableFileChrome | null) => void;
  /**
   * A file holding a large table, read through the index (readLargeTableFile): the host's index, and
   * the first rows reading the file gave. Its rows are read from the index, never all into memory.
   */
  index?: TableFileIndex;
  /**
   * Which syntax this file's formulas are shown in, as the host's viewer chose for it (Excel style by
   * default). The viewer's, kept by the host, never in the file (SPEC section 4).
   */
  formulaSyntax?: "excel" | "stored";
  /**
   * When a large table's edited rows go to its files: after each write ("written", the default), or
   * only when the host asks ("flushed"): leaving the file, the app going to the background. Then
   * `files.written` (a single file packed again) waits too. A change to a field is saved at once.
   */
  saveRowsWhen?: "written" | "flushed";
  /** Set by the view: saves what waits, then calls `files.written`. For the host to call. */
  flush?: { current: (() => Promise<void>) | null };
  /**
   * An attachment cell is edited (SPEC section 6), answered in the host's own way. With nothing in the
   * cell, the host asks for a file, copies it into `folder` (the table's attachments/, which may not be
   * there yet) under a name nothing there has (attachmentName), and answers with that name, which the
   * cell is set to. With `current` (the file the cell names, in `folder`), it shows that file and
   * offers to replace it or take it out: a new name as before, or "" to empty the cell. Null leaves
   * the cell as it is. Absent, or in a file to look at only, an attachment's name is typed.
   */
  attach?: (folder: string, current?: string) => Promise<string | null>;
  /**
   * As the file is closed: the files in `folder` (a table's attachments/) that its rows named when it
   * was opened, or that were attached since, and that no row names any more (a cell's file taken out,
   * or replaced). The host removes them, and packs a single file again. They're kept until then, so
   * undo brings a cell back with its file.
   */
  discardAttachments?: (folder: string, fileNames: string[]) => Promise<void>;
  /** Cells copied (as shown, tab-separated), for the host to put on the system's clipboard. Absent, nothing offers Copy. */
  onCopyText?: (text: string) => void;
  /**
   * The host's own bar offers the view's options (the chrome's `start` and a form's `answers`), so the view
   * doesn't draw them. Adding isn't one: every view offers it where the new thing will go.
   */
  optionsInBar?: boolean;
  /** The Markdown files beside this one, for a form's text to be copied from (textFilesBeside over the host's files). Absent: it's only written here. */
  textFiles?: TextFiles;
  /**
   * Erase from one of the file's tables for good (SPEC section 15), once the person has said yes: the host's to do, as
   * it may have copies elsewhere to erase from, and it leaves a moment to change one's mind. Given only where whoever
   * is here may. `title`: what it is, for the host to say.
   */
  erase?: (what: { table: string; row: string; field?: string }[], title: string) => void;
  /**
   * Whether whoever this is may erase from the table: then they may shorten the time of answers a form has already, and,
   * given as true, keep one past its last day, where its sender was told that it might be. Absent: a table nobody shares.
   */
  keepsLonger?: boolean;
  /** Pictures on the web, asked for by a gallery: the host's consent to load from a site, and its way to ask (ViewProps). */
  remoteImages?: ViewProps["remoteImages"];
}

/** How a large table in the file is read: through the platform's index host (createIndexHost). */
export interface TableFileIndex {
  /** A bundle's index on this device: the index host's openIndexDatabase. */
  openIndexDatabase: (bundle: string) => IndexDatabase;
  /** Its large tables' first rows by `bundle/table` key (readLargeTableFile's `first`), shown while the rest is read. */
  first?: Record<string, Row[]>;
  /** Read the file again: a change made elsewhere can't be taken into its index where it stands. */
  readAgain?: () => void;
}

/** What each layout's view adds, as a menu says it. */
const ADDS: Partial<Record<View["layout"], string>> = { table: "New Row", board: "New Card", calendar: "New Event", gallery: "New", list: "New", chart: "New Row", form: "Add Question" };

const noIndex = (): IndexDatabase => {
  throw new Error("this file's host reads no index");
};

function alertAsk(confirm: Confirm, answer: (response: string) => void) {
  Alert.alert(
    confirm.heading,
    confirm.body || undefined,
    confirm.responses.map((r) => ({
      text: r.label,
      style: r.id === "cancel" ? ("cancel" as const) : r.destructive ? ("destructive" as const) : ("default" as const),
      onPress: () => answer(r.id),
    })),
  );
}

function Opened({ shown, files, readOnly, locale, at, onOpenLink, ask, chrome, onChrome, index, formulaSyntax, saveRowsWhen, flush, attach, discardAttachments, onCopyText, remoteImages, textFiles, optionsInBar, erase, keepsLonger }: Omit<TableFileViewProps, "read"> & { shown: EmbedShown }) {
  // Asked for from the host's bar, for the view to answer.
  const [asked, setAsked] = useState({ add: 0, answers: 0 });
  // Raised by a form's +: its settings, with a question being added.
  const [askQuestion, setAskQuestion] = useState(0);
  // The row open to be corrected, away from the table.
  const [editing, setEditing] = useState<string | null>(null);
  // A large table's rows are saved from its index, after the rest of the file is written.
  const saveIndexed = useRef<((tables: Record<string, ParsedTable>, later?: boolean) => Promise<boolean>) | null>(null);
  const flushIndexed = useRef<(() => Promise<void>) | null>(null);
  // The host's step after a write whose rows wait for flush: taken then.
  const writtenWaits = useRef<[Library, string] | null>(null);
  const later = saveRowsWhen === "flushed";
  const takenAt = useRef((_bundle: string): string | undefined => undefined);
  // Then the host's own step once the write is whole (a single file packed again).
  const writing = useMemo(
    () =>
      writingAfter(
        files,
        async ({ library, tables, bundle }) => {
          if (!index || !(await saveIndexed.current?.(tables, later))) return;
          writtenWaits.current = [library, bundle];
          return "waits";
        },
        (bundle) => takenAt.current(bundle),
      ),
    [files, index, later],
  );
  const { state, dispatch, front, derived, display, tableName, related, callbacks } = useEmbeddedTable(shown, writing, locale);
  useFront(front);
  const indexed = useIndexedTables({
    state,
    dispatch,
    view: derived.shown.view,
    tell: (heading, body) => dispatch({ type: "tell", message: { heading, ...(body ? { body } : {}) } }),
    openIndexDatabase: index?.openIndexDatabase ?? noIndex,
    isGone: (bundle) => isGone(shown.library, bundle),
    ...(index?.readAgain ? { readAgain: index.readAgain } : {}),
  });
  saveIndexed.current = indexed.save;
  takenAt.current = indexed.takenAt;
  flushIndexed.current = indexed.flush;
  useEffect(() => {
    if (!flush) return;
    // One flush after another: asked again while one runs (iOS goes inactive, then to the
    // background), the second waits for the first, so nothing is packed before its rows are saved.
    let running: Promise<void> = Promise.resolve();
    flush.current = () => {
      running = running.then(async () => {
        await front(false);
        const waited = writtenWaits.current;
        const save = async () => {
          await flushIndexed.current?.();
          if (!waited) return;
          // Taken only once its rows are saved; a write since (still waiting) keeps its own.
          if (writtenWaits.current === waited) writtenWaits.current = null;
          await files.written?.(...waited, takenAt.current(waited[1]));
        };
        const [library, bundle] = waited ?? [];
        const path = library && (library.singleFiles?.[bundle!] ?? library.paths[bundle!]);
        await (path === undefined ? save() : inTurnAt(path, save));
      });
      return running;
    };
    return () => {
      flush.current = null;
    };
  }, [flush, files, front]);
  useEffect(() => {
    if (index?.first) indexed.hold(index.first);
    // Once: what reading the file gave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // This file's formula syntax, as the host chose it, over the viewer's display settings (the same object while neither changes).
  const shownDisplay = useMemo(() => (formulaSyntax ? { ...display, formulaSyntax } : display), [display, formulaSyntax]);
  const { table, view } = derived;
  const reviewing = isReview(view);
  const flooded = reviewing ? floodedForm(derived.stored) : null;
  // The rows selected in "To review", for the host's bar.
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const fromArchive = shown.library.paths[bundleOf(shown.key)] === undefined;
  const lookOnly = !!readOnly || fromArchive;
  // Edits and the controls that make them are off until the table can take them: while a large table's
  // index is built or its rows are still being read, as well as in a file only to look at. Settled before
  // anything can be tapped, never refused after a tap.
  const editsOff = lookOnly || !indexed.editable;
  const questions = ask ?? alertAsk;
  // Held answers are for people who can edit the table (SPEC section 4): to look at only, its first view shows instead.
  useEffect(() => {
    if (lookOnly && reviewing && derived.stored.views[0]) dispatch({ type: "showView", key: state.active, viewId: derived.stored.views[0].id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookOnly, reviewing]);

  // The files each table's rows named when it was opened, and those attached since: what's
  // no longer named as the file is closed is the host's to remove (discardAttachments).
  const namedAtOpen = useRef<Record<string, Set<string> | null> | null>(null);
  if (!namedAtOpen.current) namedAtOpen.current = Object.fromEntries(Object.entries(state.tables).map(([key, t]) => [key, attachedNames(t)]));
  const attachedSince = useRef<Record<string, string[]>>({});
  const closing = useRef({ tables: state.tables, discardAttachments, lookOnly });
  closing.current = { tables: state.tables, discardAttachments, lookOnly };
  useEffect(
    () => () => {
      const { tables: now, discardAttachments: discard, lookOnly: looking } = closing.current;
      if (!discard || looking) return;
      for (const [key, before] of Object.entries(namedAtOpen.current ?? {})) {
        const folder = shown.library.paths[bundleOf(key)];
        const table = now[key];
        if (folder === undefined || !table) continue;
        const dropped = droppedAttachments(before, attachedSince.current[key] ?? [], attachedNames(table));
        if (dropped.length > 0) void discard(joinPath(folder, "tables", tableNameOf(key), "attachments"), dropped).catch(() => {});
      }
    },
    // Once, as it goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // A file for an attachment cell: the host's to choose and copy in, the cell then set to its name.
  const attachFile = (rowId: string, fieldName: string, current?: string) => {
    const key = state.active;
    const folder = shown.library.paths[bundleOf(key)];
    if (!attach || folder === undefined) return;
    attach(joinPath(folder, "tables", tableNameOf(key), "attachments"), current).then(
      (name) => {
        if (name === null) return;
        // "": the file taken out, the cell emptied as Delete empties it.
        if (name !== "") (attachedSince.current[key] ??= []).push(name);
        callbacks.onUpdateRow?.(rowId, fieldName, name === "" ? undefined : name);
      },
      (error: unknown) =>
        dispatch({ type: "tell", message: { heading: "Couldn't attach the file", body: whyNot(error) } }),
    );
  };

  // The table and view last looked at in this file, on this device, back
  // before the first paint; then kept as they change.
  const memoryKey = tableViewKey(shown.library.paths[bundleOf(shown.key)] ?? shown.key);
  const restoredView = useRef(false);
  useLayoutEffect(() => {
    try {
      const kept = JSON.parse(remembered(memoryKey) ?? "null") as { table?: string; view?: string } | null;
      if (kept?.table && state.tables[kept.table]) {
        if (kept.table !== state.active) dispatch({ type: "showTable", key: kept.table });
        if (kept.view) dispatch({ type: "showView", key: kept.table, viewId: kept.view });
      }
    } catch {
      // Nothing usable kept: it opens as it would.
    }
    // Once, as the file opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!restoredView.current) {
      restoredView.current = true;
      return;
    }
    remember(memoryKey, JSON.stringify({ table: state.active, view: view.id }));
  }, [memoryKey, state.active, view.id]);

  // Going to a row: its table and view shown, the row selected, its page open when it has one.
  const [select, setSelect] = useState<{ place: { rowId: string; field?: string }; n: number; flash?: boolean } | null>(null);
  // New Field, asked of the table's header by count.
  const [newFieldAsk, setNewFieldAsk] = useState(0);
  const goTo = (address: string, start = false) => {
    const parsed = parseAddress(address);
    if (!parsed) return;
    const key = parsed.tableName ? `${bundleOf(shown.key)}/${parsed.tableName}` : state.active;
    if (!state.tables[key]) return;
    const rowId = parsed.rowId;
    const hasPage = rowId !== undefined && state.tables[key]!.bodies?.[rowId] !== undefined;
    const viewId = parsed.viewId ? (addressedView(state.tables[key]!.views, parsed.viewId)?.id ?? parsed.viewId) : undefined;
    dispatch({ type: "follow", target: { key, ...(viewId ? { viewId } : {}), openBody: hasPage ? rowId : null }, start });
    if (rowId) setSelect((was) => ({ place: { rowId }, n: (was?.n ?? 0) + 1 }));
  };
  // The address it opened at starts its history; one asked for later is a step.
  const opened = useRef(false);
  // Whether it's at the view it opens on. Before that the state is still on the file's first view, which a host
  // mustn't hear of: one that's a form put the page's title away and back as the table opened.
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (at) goTo(at.address, !opened.current);
    opened.current = true;
    setPlaced(true);
    // Each request once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at?.n]);
  /** A linked row chosen: gone to here when it is in this file; else the host's to open. */
  const followLink = (address: string) => {
    const link = linkedRowAddress(address, shown.library, state, bundleOf(state.active));
    if (link && parseAddress(link)?.tablePath === shown.library.paths[bundleOf(shown.key)]) goTo(link);
    else if (link) onOpenLink?.(link);
  };

  // How long each answer is kept, said wherever it's shown, and pressed for more.
  const mayKeep = keepsLonger === true && !editsOff;
  const kept = useMemo(
    () => keptOf(derived.stored, (rowId) => dispatch({ type: "answerKept", rowId, may: mayKeep, ...(locale ? { locale } : {}) }), locale ? { locale } : {}),
    [derived.stored, locale, dispatch, mayKeep],
  );
  // In a table nobody shares, whoever has it may.
  const mayErase = keepsLonger ?? true;
  const promisedLonger = keptForLonger(derived.stored, view);
  const older = promisedLonger === 0 ? undefined : { count: promisedLonger, ...(mayErase ? { apply: () => dispatch({ type: "shortenAnswers" }) } : {}) };
  const askToErase = (what: { row: string; field?: string }[]) => {
    const question = erasing(derived.stored, what);
    questions(question, (response) => {
      if (response === "erase") erase!(what.map((w) => ({ table: tableName, ...w })), question.heading.replace(/^Erase (.*) for good\?$/, "$1"));
    });
  };
  // A question (deleting a row, say) or a message, in the host's own dialog, once each.
  const asking = state.asking;
  useEffect(() => {
    if (asking?.kind === "confirm") questions(asking.confirm, (response) => dispatch({ type: "answer", response }));
    // A name to type (a cell's note, a range of cells to merge): the system's own text prompt.
    else if (asking?.kind === "name")
      askName(asking.prompt, (text) => dispatch({ type: "answer", response: "create", text }), () => dispatch({ type: "answer", response: "cancel" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);
  const telling = state.telling;
  useEffect(() => {
    if (telling) questions({ heading: telling.heading, body: telling.body ?? "", responses: [{ id: "ok", label: "OK" }] }, () => dispatch({ type: "told" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telling]);

  const bundle = bundleOf(state.active);
  const tables = Object.keys(bundleTables(state.tables, bundle)).map((name) => {
    const key = `${bundle}/${name}`;
    return { key, title: state.tables[key]?.meta.title ?? tableNameOf(key) };
  });
  const started = optionsInBar && !editsOff && !reviewing ? startOf(table, tableNameOf(state.active)) : null;
  const opensRows = !editsOff && !reviewing && !table.indexed && view.layout !== "table";
  // A held answer, to be changed and then added.
  const changesHeld = reviewing && !editsOff;
  // Gone once it's deleted, here or on another device.
  const edited = editing === null ? undefined : table.rows.find((r) => r.id === editing);
  // Closed for good then: the row put back by Undo doesn't open it again.
  useEffect(() => {
    if (editing !== null && (!edited || !(opensRows || changesHeld))) setEditing(null);
  }, [editing, edited, opensRows, changesHeld]);
  const filtered = filteredRows(state, derived, dispatch);
  // A form's rows are its answers, which Send adds: what's added to the form itself is a question, in its settings.
  const addQuestion = () => {
    setAskQuestion((n) => n + 1);
    dispatch({ type: "settings", open: true });
  };
  const file: TableFileChrome = {
    tables,
    address: viewAddress(state.active, view.id, state.openPage ?? undefined),
    table: state.active,
    showTable: (key) => key !== state.active && dispatch({ type: "showTable", key }),
    ...(editsOff
      ? {}
      : {
          addTable: () => dispatch({ type: "create", making: { kind: "table", bundle }, ...(asksNames ? {} : { name: nextTableName(state.tables, bundle) }) }),
          ...(asksNames ? { renameTable: () => dispatch({ type: "renameTable" }) } : {}),
          ...(tables.length > 1 ? { deleteTable: () => dispatch({ type: "deleteTable" }) } : {}),
        }),
    views: derived.views
      .filter((v: View) => !lookOnly || !isReview(v))
      .map((v: View) => ({ id: v.id, name: v.name, menuName: offeredName(v, derived.stored), layout: LAYOUT_LABELS[v.layout], symbol: LAYOUT_SYMBOLS[v.layout], ...(isReview(v) ? { held: true } : {}) })),
    view: view.id,
    showView: (id) => id !== view.id && dispatch({ type: "showView", key: state.active, viewId: id }),
    count: derived.summary.count,
    ...(filtered ? { filtered } : {}),
    shown: derived.summary.shown,
    total: derived.summary.total,
    ...(indexed.building ? { reading: readingText(indexed.building) } : {}),
    found: derived.summary.found,
    query: state.search,
    search: (text) => dispatch({ type: "search", text }),
    canSearch: viewSearches(view),
    lookOnly: editsOff,
    fromArchive,
    addView: () => dispatch({ type: "addView", id: newViewId() }),
    openSettings: () => {
      // The settings are the view's own, its filter among them: shown as it is saved.
      if (filtered?.showingAll) filtered.toggle();
      dispatch({ type: "settings", open: true });
    },
    canUndo: derived.canUndo,
    canRedo: derived.canRedo,
    undoName: derived.undoName,
    redoName: derived.redoName,
    undo: () => dispatch({ type: "undo" }),
    redo: () => dispatch({ type: "redo" }),
    breadcrumb: derived.breadcrumb.text,
    valid: derived.summary.valid,
    standing: derived.summary.standing,
    problems: derived.summary.problems,
    problemItems: itemsOf(table, derived.summary.problems),
    canFix: !editsOff && !table.indexed && !reviewing,
    fix: (fixes, name) => {
      if (!editsOff) dispatch({ type: "applyFixes", fixes, name });
    },
    reveal: (rowId, field) => setSelect((was) => ({ place: { rowId, field }, n: (was?.n ?? 0) + 1, flash: true })),
    validity: derived.summary.validity,
    validityHint: derived.summary.validityHint,
    canGoBack: derived.canGoBack,
    canGoForward: derived.canGoForward,
    goBack: () => dispatch({ type: "back" }),
    goForward: () => dispatch({ type: "forward" }),
    ...(reviewing && !editsOff
      ? {
          review: {
            waiting: waitingCount(derived.stored),
            selected: selectedRows.length,
            addToTable: () => selectedRows.length > 0 && dispatch({ type: "addHeld", rowIds: selectedRows }),
            delete: () => selectedRows.length > 0 && dispatch({ type: "deleteHeld", rowIds: selectedRows }),
            ...(flooded ? { extraCheck: { on: flooded.extraCheck, set: (on: boolean) => dispatch({ type: "extraCheck", form: flooded.form, on }) } } : {}),
          },
        }
      : {}),
    // Held answers aren't added to: they're added to the table, or deleted.
    canAddRow: !editsOff && !reviewing,
    canAddField: !editsOff && !reviewing && view.layout === "table",
    ...(started
      ? {
          start: {
            layout: started,
            choices: START_LAYOUTS.map((l) => ({ layout: l, label: LAYOUT_LABELS[l] })),
            choose: (l) => dispatch({ type: "startAs", layout: l as View["layout"] }),
          },
        }
      : {}),
    ...(!editsOff && !reviewing && ADDS[view.layout]
      ? { add: { label: ADDS[view.layout]!, onPress: () => (view.layout === "form" ? addQuestion() : setAsked((was) => ({ ...was, add: was.add + 1 }))) } }
      : {}),
    ...(optionsInBar && view.layout === "form" && !table.indexed
      ? { answers: { count: table.rows.length, open: () => setAsked((was) => ({ ...was, answers: was.answers + 1 })) } }
      : {}),
    newRow: () => {
      if (!editsOff && !reviewing) void callbacks.onAddRow?.();
    },
    newField: () => {
      if (!editsOff && !reviewing && view.layout === "table") setNewFieldAsk((n) => n + 1);
    },
  };

  return (
    <DisplaySettingsProvider value={shownDisplay}>
      {chrome?.(file)}
      {onChrome && placed ? <ChromeUp chrome={file} onChrome={onChrome} /> : null}
      <AskedOfViewContext.Provider value={asked}>
      <OptionsInBar.Provider value={optionsInBar === true}>
      <LayoutView
        key={`${state.active}\u0000${view.id}`}
        layout={view.layout}
        view={derived.shown.view}
        rows={derived.shown.rows}
        schema={table.schema}
        bodies={table.bodies}
        relatedTables={related}
        allRows={table.rows}
        cells={table.cells}
        formQuestions={formQuestionList(table.views)}
        tableKey={tableName}
        sheet={derived.shown.sheet}
        grid={derived.shown.grid}
        {...(state.search ? { searchQuery: state.search } : {})}
        // A large table's rows: from its index, or as many as are read so far while it's made.
        {...(indexed.source ?? indexed.reading ? { source: (indexed.source ?? indexed.reading)! } : {})}
        {...(editsOff ? {} : reviewing ? reviewCallbacks(dispatch) : callbacks)}
        {...(changesHeld ? { onSelectRows: setSelectedRows, onChangeAndAdd: setEditing } : {})}
        {...(erase && !editsOff ? { onErase: askToErase } : {})}
        kept={kept}
        {...(view.layout === "form" && !editsOff && !reviewing ? { onAddQuestion: addQuestion } : {})}
        {...(attach && !editsOff && !reviewing ? { onAttachFile: attachFile } : {})}
        // Away from the table, a row opens whole: a card, an event, a list's row, an answer.
        {...(opensRows ? { onEditRow: setEditing, ...(view.layout !== "form" ? { onOpenBody: setEditing } : {}) } : {})}
        // Copying reads, so it's offered in a file to look at only too.
        {...(onCopyText ? { onCopyText } : {})}
        {...(remoteImages ? { remoteImages } : {})}
        onOpenRelation={followLink}
        restorePlace={select}
        onPlace={({ rowId }) => dispatch({ type: "atRow", ...(rowId !== undefined ? { rowId } : {}) })}
        newFieldRequest={newFieldAsk}
      />
      </OptionsInBar.Provider>
      </AskedOfViewContext.Provider>
      {state.settingsOpen && !editsOff ? (
        <ViewSettings
          key={view.id}
          view={derived.shown.view}
          schema={table.schema}
          onChange={(patch) => dispatch({ type: "updateView", patch, mayErase })}
          older={older}
          onAddField={(field) => dispatch({ type: "addField", field })}
          askQuestion={askQuestion}
          sheetReaders={sheetReaders(state.tables, state.active, view)}
          answersIn={formTables(state, dispatch)}
          {...(textFiles ? { textFiles } : {})}
          onDelete={table.views.length > 1 && !reviewing ? () => dispatch({ type: "deleteView" }) : undefined}
          onClose={() => {
            setAskQuestion(0);
            dispatch({ type: "settings", open: false });
          }}
          onCancel={() => {
            setAskQuestion(0);
            dispatch({ type: "settings", open: false, revert: true });
          }}
        />
      ) : null}
      {edited && changesHeld ? (
        <EditRow
          key={edited.id}
          title={rowNameFor(derived.stored, edited.id) ?? "Answer"}
          row={edited}
          view={heldAsAsked(derived.stored, edited.id)}
          schema={derived.stored.schema}
          adds
          onSave={(values) => dispatch({ type: "addHeld", rowIds: [edited.id], values })}
          onDelete={() => dispatch({ type: "deleteHeld", rowIds: [edited.id] })}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {edited && opensRows ? (
        <EditRow
          key={edited.id}
          title={rowNameFor(table, edited.id) ?? (view.layout === "form" ? "Answer" : "Untitled")}
          row={edited}
          view={view}
          schema={table.schema}
          onSave={(values) => dispatch({ type: "editRow", rowId: edited.id, values })}
          page={{
            exists: table.bodies?.[edited.id] !== undefined,
            open: () => {
              setEditing(null);
              dispatch({ type: "openPage", rowId: edited.id });
            },
          }}
          onDelete={() => dispatch({ type: "deleteRow", rowId: edited.id })}
          {...(erase ? { onErase: () => askToErase([{ row: edited.id }]) } : {})}
          {...(kept.of(edited.id) ? { kept: { label: kept.of(edited.id)!.label, open: () => { setEditing(null); kept.open(edited.id); } } } : {})}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {state.openPage !== null ? (
        <BodyEditor
          key={`${state.active}/${state.openPage}`}
          rowId={state.openPage}
          rowTitle={rowTitleFor(table, state.openPage)}
          content={table.bodies?.[state.openPage] ?? ""}
          onSave={(content) => dispatch({ type: "updateBody", rowId: state.openPage!, content, table: state.active })}
          onClose={() => dispatch({ type: "openPage", rowId: null })}
        />
      ) : null}
    </DisplaySettingsProvider>
  );
}

/** The document: the file once read, or why it can't be shown, in the host's page. */
/** Hands the chrome up when what it says changes (its functions are new at every render, so they're left out). */
function ChromeUp({ chrome, onChrome }: { chrome: TableFileChrome; onChrome: (c: TableFileChrome | null) => void }) {
  const latest = useRef(chrome);
  latest.current = chrome;
  const said = JSON.stringify(chrome);
  useEffect(() => {
    onChrome(latest.current);
  }, [said, onChrome]);
  useEffect(() => () => onChrome(null), [onChrome]);
  return null;
}

export function TableFileView({ read: given, ...props }: TableFileViewProps) {
  const read = useUntilErased(given);
  if (read?.kind === "shown") {
    return <Opened key={`${read.library.paths[bundleOf(read.key)] ?? read.key}`} shown={read} {...props} />;
  }
  if (read?.kind === "problem") return <ProblemText text={read.text} />;
  return null;
}

function ProblemText({ text }: { text: string }) {
  return <html.p style={styles.problem}>{text}</html.p>;
}

const styles = css.create({
  problem: { paddingBlock: 16, fontSize: 15, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" } },
});

/** A table's problems in words, once for each table object (an edit makes a new one). */
const worded = new WeakMap<ParsedTable, { problems: Problem[]; items: ProblemItem[] }>();
function itemsOf(table: ParsedTable, problems: Problem[]): ProblemItem[] {
  const had = worded.get(table);
  if (had && had.problems === problems) return had.items;
  const items = problemItems(table, problems);
  worded.set(table, { problems, items });
  return items;
}
