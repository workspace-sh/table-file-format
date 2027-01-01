// A .table opened as a document of its own (a folder, or a single-file .table), for
// an app on Node that opens files: its tables and their views to choose
// between, a search, and the view itself filling what it is given. The same
// state as an app of its own (table-app's useEmbeddedTable), so edits are
// written to the folder, go to its history and can be undone. A single-file .table
// is edited as its working folder and packed back into the file after each
// write (table-app's openSingleFile).

import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import * as Pango from "@gtkx/gi/pango";
import { AdwAlertDialog } from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkDropDown, GtkEventControllerKey, GtkLabel, GtkSearchEntry, GtkSwitch } from "@gtkx/jsx/gtk";
import { keptForLonger, keptOf, bundleOf, bundleTables, derive, erasing, filteredRows, floodedForm, formTables, heardFrom, isGone, isReview, linkedRowAddress, offeredName, problemItems, reviewCallbacks, sheetReaders, startOf, tableNameOf, textFilesBeside, viewAddress, viewSearches, whyNot, writingAfter, type Confirm, type EmbedRead, type EmbedShown, type KeyValueStore } from "@workspace.sh/table-app";
import { discardSingleFileEdits, embedFiles, keepSingleFileEdits, notSavedOf, onTableArrived, onTableSaving, packSingleFile, readTableFile, type IndexHost } from "@workspace.sh/table-app/node";
import { storeFor, useEmbeddedTable, useUntilErased } from "@workspace.sh/table-app/react";
import { LAYOUT_LABELS, remember, remembered, tableViewKey, type ViewProps } from "@workspace.sh/table-ui/shared";
import { DisplaySettingsProvider } from "@workspace.sh/table-ui/shared";
import { addressedView, formQuestionList, newId, parseAddress, type Fix, type ParsedTable } from "@workspace.sh/table-core";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { AttachmentsProvider } from "@workspace.sh/table-ui/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { resolve } from "node:path";

import { useCellFiles } from "./cellFiles.js";
import { ChooseLayout } from "./ChooseLayout.js";

import { useFileChanges, useLinkedChanges, type OnChanges } from "./elsewhere.js";
import { frontOfWindow } from "./frontOfWindow.js";
import { LayoutView } from "./LayoutView.js";
import { ChangedElsewhereBar, NotSavedBar } from "./NotSaved.js";
import { useShowsSingleFiles } from "./useShowsSingleFiles.js";
import { CellFixBar, ProblemsDialog, ProblemsMark, ProblemsNotice } from "./Problems.js";
import { StringList } from "./StringList.js";
import { ConfirmDialog, TableDialogs } from "./TableDialogs.js";
import { TablesMenu } from "./TablesMenu.js";
import { styles } from "./theme.js";
import { useSelected } from "./useSelected.js";
import { ViewSettings } from "./ViewSettings.js";
import { IndexedView } from "./indexed/IndexedView.js";
import { sharedIndexHosts } from "./indexed/sharedHosts.js";
import { openWorkerIndexHost } from "./indexed/indexClient.js";
import { useIndexedTables } from "./indexed/useIndexedTables.js";

export interface TableFileProps {
  /**
   * What to draw when the file can't be read, given why (table-app's words for it are `unreadableWords`):
   * for an app that offers to mend it. The reason as it is, without.
   */
  renderProblem?: (problem: string) => ReactNode;
  /** The `.table` folder, or a single-file `.table`. */
  path: string;
  /** To look at only: nothing in it can be changed, and nothing is written. */
  readOnly?: boolean;
  /** The reader's locale, for dates, numbers and which way it reads. The system's, when not given. */
  locale?: string;
  /**
   * Where to go in the file, from the app: an address as the file's (`…/projects.table#table=tasks&view=v2&row=t3`).
   * Its table and view are shown, its row is selected, and its row's page opens when it has one. Each new `n` goes
   * there again.
   */
  at?: { address: string; n: number };
  /** A bundle's index, for a table too large to hold in memory: in a worker of its own unless given (a test's, in this thread). */
  openIndex?: (bundleDir: string) => IndexHost;
  /**
   * Where this reader's own sorts, filters and groupings of each view are kept (D4), apart from the file:
   * each file's under its own path. Absent: they last while the file is open.
   */
  store?: KeyValueStore;
  /**
   * A linked row in another `.table` was clicked: its address as that file's, for the app to open. A linked row
   * in this file is gone to here.
   */
  onOpenLink?: (address: string) => void;
  /** Ask for a file for an attachment cell: a path, or null for none. The system's file chooser when absent. */
  chooseFile?: () => Promise<string | null>;
  /**
   * Where the table's own views can go Back and Forward, for an app with one pair of arrows for its window:
   * told again as that changes, and told null as the file closes.
   */
  onNavigation?: (navigation: TableNavigation | null) => void;
  /** Changes made to a file elsewhere, by its path, to apply where the table stands: the view, scroll and selection stay (elsewhere.ts). */
  onChanges?: OnChanges;
  /**
   * Pictures on the web a gallery leads with: whether the reader has agreed to load from each one's site, and
   * how to ask (table-ui's ViewProps). Absent, they're shown as their addresses and never fetched.
   */
  remoteImages?: ViewProps["remoteImages"];
  /**
   * What the app calls its stronger check on answers through a form's link (`extra_check`). Given, a switch for it is
   * shown in To review while answers wait there because too many came at once. Absent, none is.
   */
  extraCheckName?: string;
  /**
   * Erase from one of the file's tables for good (SPEC section 15), once the person has said yes: the app's to do, as
   * it may have copies elsewhere to erase from, and it leaves a moment to change one's mind. Given only where whoever
   * is here may. `title`: what it is, for the app to say.
   */
  erase?: (what: { table: string; row: string; field?: string }[], title: string) => void;
  /**
   * Whether whoever this is may erase from the table: then they may shorten the time of answers a form has already, and,
   * given as true, keep one past its last day, where its sender was told that it might be. Absent: a table nobody shares.
   */
  keepsLonger?: boolean;
}

/** The table's own Back and Forward: whether each can go, and going. */
export interface TableNavigation {
  /** Where the reader is: the table, view and any open row page, as an address `at` can go back to. */
  address: string;
  /** The view shown, and how it's laid out (a form's is `form`): what a host's menus are settled from before anyone taps them. */
  view: { id: string; layout: string };
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
}

function Opened({
  path,
  shown,
  readOnly,
  locale,
  at,
  store,
  openIndex,
  onOpenLink,
  chooseFile,
  onNavigation,
  onChanges,
  remoteImages,
  extraCheckName,
  erase,
  keepsLonger,
  onReadAgain,
}: {
  path: string;
  shown: EmbedShown;
  /** Read the file again, as it now is: what was held of it is let go. */
  onReadAgain: () => void;
  onChanges: TableFileProps["onChanges"];
  remoteImages?: TableFileProps["remoteImages"];
  extraCheckName: string | undefined;
  erase: TableFileProps["erase"];
  keepsLonger: boolean | undefined;
  store: KeyValueStore | null;
  openIndex: (bundleDir: string) => IndexHost;
  readOnly: boolean;
  locale: string | undefined;
  at: TableFileProps["at"];
  onOpenLink: ((address: string) => void) | undefined;
  chooseFile: TableFileProps["chooseFile"];
  onNavigation: TableFileProps["onNavigation"];
}) {
  // For a form's text to be copied from.
  const textFiles = useMemo(() => textFilesBeside(nodeFs, path), [path]);
  const kept = useMemo(() => (store ? storeFor(store, shown.library.paths[bundleOf(shown.key)] ?? shown.key) : null), [store, shown]);
  // A large table's rows are in its bundle's index: written back after the rest of the bundle is.
  const saveIndexed = useRef<(bundles: string[], tables: Record<string, ParsedTable>) => Promise<void>>(async () => {});
  const files = writingAfter(embedFiles, ({ bundle, tables }) => saveIndexed.current([bundle], tables));
  const { state, dispatch, saving, flush, front, derived: drawn, display, tableName, related, callbacks } = useEmbeddedTable(shown, files, locale, kept);
  useShowsSingleFiles(shown.library);
  // Edits from before it was opened, which still can't be saved: in its folder, and shown, though nothing has been changed here.
  const single = shown.library.singleFiles?.[bundleOf(shown.key)];
  const from = shown.library.paths[bundleOf(shown.key)];
  const before = useSyncExternalStore(onTableSaving, () => (single === undefined ? null : notSavedOf(single)));
  /** A single file changed elsewhere: the edits kept as a copy beside it or let go, and either way it's read again. */
  const settleElsewhere = (file: string, how: "copy" | "discard") => {
    void (how === "copy" ? keepSingleFileEdits(file) : discardSingleFileEdits(file)).then(onReadAgain, (error: unknown) =>
      dispatch({ type: "tell", message: { heading: "Your edits couldn’t be kept as a copy", body: whyNot(error) } }),
    );
  };
  useLinkedChanges(shown, onChanges, dispatch);
  // One index per folder, shared with any other view of this file (an embed of it).
  const sharedOpen = useMemo(() => sharedIndexHosts(openIndex), [openIndex]);
  const indexed = useIndexedTables({
    state,
    dispatch,
    view: drawn.shown.view,
    pathOf: (bundle) => shown.library.paths[bundle],
    openIndex: sharedOpen,
    isGone: (bundle) => isGone(shown.library, bundle),
    tell: (heading, body) => dispatch({ type: "tell", message: { heading, ...(body ? { body } : {}) } }),
  });
  saveIndexed.current = indexed.save;
  // The count says what the index has read, for a large table.
  const derived = indexed.source ? derive(state, { locale, newTableIn: "none", indexedShown: { count: indexed.source.count, inView: indexed.source.inView } }) : drawn;
  const { table, view } = derived;

  const navigate = useRef(onNavigation);
  navigate.current = onNavigation;
  const address = viewAddress(state.active, view.id, state.openPage ?? undefined);
  useEffect(() => {
    navigate.current?.({
      address,
      view: { id: view.id, layout: view.layout },
      canGoBack: derived.canGoBack,
      canGoForward: derived.canGoForward,
      goBack: () => dispatch({ type: "back" }),
      goForward: () => dispatch({ type: "forward" }),
    });
  }, [address, view.id, view.layout, derived.canGoBack, derived.canGoForward, dispatch]);
  useEffect(() => () => navigate.current?.(null), []);
  // Read into memory with nowhere to be written (no path): to look at.
  const fromArchive = shown.library.paths[bundleOf(shown.key)] === undefined;
  const lookOnly = readOnly || fromArchive;
  // Erasing for good: asked here, and the app's to do.
  const [toErase, setToErase] = useState<{ what: { row: string; field?: string }[]; question: Confirm } | null>(null);
  const erases = erase && !lookOnly ? { onErase: (what: { row: string; field?: string }[]) => setToErase({ what, question: erasing(derived.stored, what) }) } : {};
  // How long each answer is kept, in its row's menu, and pressed for more.
  const mayKeep = keepsLonger === true && !lookOnly;
  const promisedLonger = keptForLonger(derived.stored, view);
  const older = promisedLonger === 0 ? undefined : { count: promisedLonger, ...((keepsLonger ?? true) ? { apply: () => dispatch({ type: "shortenAnswers" }) } : {}) };
  const keptFor = useMemo(
    () => keptOf(derived.stored, (rowId) => dispatch({ type: "answerKept", rowId, may: mayKeep, ...(locale ? { locale } : {}) }), locale ? { locale } : {}),
    [derived.stored, locale, dispatch, mayKeep],
  );
  // Looking only, a cell's note is still read from its row's menu, not only by hovering (D57).
  // The table and view last looked at in this file, on this device (never in the file), back
  // before the first paint; then kept as they change. table-app's tableFileView does the same.
  const memoryKey = tableViewKey(shown.library.paths[bundleOf(shown.key)] ?? shown.key);
  const restoredView = useRef(false);
  useLayoutEffect(() => {
    if (shown.viewId) return;
    try {
      const last = JSON.parse(remembered(memoryKey) ?? "null") as { table?: string; view?: string } | null;
      if (last?.table && state.tables[last.table]) {
        if (last.table !== state.active) dispatch({ type: "showTable", key: last.table });
        if (last.view) dispatch({ type: "showView", key: last.table, viewId: last.view });
      }
    } catch {
      // Nothing usable kept: it opens as it would.
    }
    // Once, as the file opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [readingNote, setReadingNote] = useState<string | null>(null);
  const readNote = { onAskCellNote: (_rowId: string, _field: string, note?: string) => note !== undefined && setReadingNote(note) };

  // The file's tables, and the views of the one on screen.
  const keys = Object.keys(bundleTables(state.tables, bundleOf(state.active))).map((name) => `${bundleOf(state.active)}/${name}`);
  const tableAt = Math.max(0, keys.indexOf(state.active));
  // Its own views, and "To review" while answers wait for someone who can edit it (table-app's viewsOffered).
  const views = derived.views.filter((v) => !lookOnly || !isReview(v));
  const reviewing = isReview(view) && !lookOnly;
  // Held answers are for people who can edit the table (SPEC section 4): to look at only, its first view shows instead.
  useEffect(() => {
    if (lookOnly && isReview(view) && derived.stored.views[0]) dispatch({ type: "showView", key: state.active, viewId: derived.stored.views[0].id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookOnly, view.id]);
  const viewAt = Math.max(0, views.findIndex((v) => v.id === view.id));
  const viewNames = views.map((v) => `${offeredName(v, derived.stored)} · ${LAYOUT_LABELS[v.layout]}`);
  // Told again as the names change too ("To review" counts down, a view is renamed): new names are a new list, which starts at its first.
  const viewsPicker = useSelected<Gtk.DropDown>(viewAt, [...views.map((v) => v.id), ...viewNames].join("\u0000"));
  useEffect(() => {
    if (!restoredView.current) {
      restoredView.current = true;
      return;
    }
    remember(memoryKey, JSON.stringify({ table: state.active, view: view.id }));
  }, [memoryKey, state.active, view.id]);

  // Going to a row: its table and view shown, the row selected, its page open when it has one.
  const [select, setSelect] = useState<{ place: { rowId: string; field?: string }; n: number } | null>(null);
  const goTo = (address: string, start = false) => {
    const parsed = parseAddress(address);
    if (!parsed) return;
    const bundle = bundleOf(shown.key);
    const key = parsed.tableName ? `${bundle}/${parsed.tableName}` : state.active;
    if (!state.tables[key]) return;
    const rowId = parsed.rowId;
    const hasPage = rowId !== undefined && state.tables[key]!.bodies?.[rowId] !== undefined;
    const viewId = parsed.viewId ? (addressedView(state.tables[key]!.views, parsed.viewId)?.id ?? parsed.viewId) : undefined;
    dispatch({ type: "follow", target: { key, ...(viewId ? { viewId } : {}), openBody: hasPage ? rowId : null }, start });
    if (rowId) setSelect((was) => ({ place: { rowId }, n: (was?.n ?? 0) + 1 }));
  };
  // The address it opened at starts its history; one asked for later is a step.
  const opened = useRef(false);
  useEffect(() => {
    if (at) goTo(at.address, !opened.current);
    opened.current = true;
    // Each request once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at?.n]);
  /** A linked row clicked: gone to here when it is in this file; else the app's to open. */
  const followLink = (address: string) => {
    const link = linkedRowAddress(address, shown.library, state, bundleOf(state.active));
    if (link && parseAddress(link)?.tablePath === shown.library.paths[bundleOf(shown.key)]) goTo(link);
    else if (link) onOpenLink?.(link);
  };

  // The table's problems in a person's words (table-app's problemWords), as every app lists them: a notice above
  // the table, the selected cell's fix, and Problems. Fixed here only by someone who can change it, and not in a
  // table held in its index.
  const problems = derived.summary.problems;
  const items = useMemo(() => problemItems(table, problems), [table, problems]);
  // Answers here because too many came at once: their form's stronger check is offered beside them.
  const flooded = reviewing && extraCheckName !== undefined ? floodedForm(derived.stored) : null;
  const canFix = !lookOnly && !table.indexed && !reviewing;
  const problemCells = useMemo(() => new Set(items.flatMap((i) => (i.cell ? [`${i.cell.row}\u0000${i.cell.field}`] : []))), [items]);
  const [focusedCell, setFocusedCell] = useState<{ rowId: string; field: string } | null>(null);
  // The held answer the keyboard is on, for the bar's Add to Table and Delete.
  const reviewRow = reviewing && focusedCell && derived.shown.rows.some((r) => r.id === focusedCell.rowId) ? focusedCell.rowId : null;
  const cellItem = canFix && focusedCell ? items.find((i) => i.cell?.row === focusedCell.rowId && i.cell.field === focusedCell.field) : undefined;
  const [problemsOpen, setProblemsOpen] = useState<{ focus: string | null } | null>(null);
  const fix = (fixes: Fix[], name: string) => {
    if (canFix) dispatch({ type: "applyFixes", fixes, name });
  };

  // Cell files: drawn, chosen, replaced and taken out; those left unnamed removed as the file closes.
  const box = useRef<Gtk.Box | null>(null);
  const cellFiles = useCellFiles({
    shown,
    state,
    lookOnly,
    setCell: callbacks.onUpdateRow,
    tell: (heading, body) => dispatch({ type: "tell", message: { heading, body } }),
    parent: () => (box.current?.getRoot() as Gtk.Window | null | undefined) ?? null,
    chooseFile,
  });

  // The view's own settings: its layout and fields for everyone who opens the file; sorts, filters and
  // grouping this reader's own until saved for everyone.
  const [settingsOpen, setSettingsOpen] = useState<false | "view" | "question">(false);
  const undoKeys = (keyval: number, mods: Gdk.ModifierType): boolean => {
    if (lookOnly || !(mods & Gdk.ModifierType.CONTROL_MASK)) return false;
    const key = Gdk.keyvalToLower(keyval);
    const shift = !!(mods & Gdk.ModifierType.SHIFT_MASK);
    if (key === Gdk.KEY_z && !shift && derived.canUndo) dispatch({ type: "undo" });
    else if (((key === Gdk.KEY_z && shift) || key === Gdk.KEY_y) && derived.canRedo) dispatch({ type: "redo" });
    else return false;
    return true;
  };

  const filtered = filteredRows(state, derived, dispatch);
  // While nothing has been done with a new table, what it is to be is offered.
  const startLayout = lookOnly || reviewing ? null : startOf(table, tableNameOf(state.active));

  return (
    <DisplaySettingsProvider value={display}>
     <AttachmentsProvider value={cellFiles.urlOf}>
      <GtkBox
        ref={box}
        name="table-file"
        orientation={Gtk.Orientation.VERTICAL}
        vexpand
        hexpand
        onStateFlagsChanged={(was, self) => frontOfWindow(was, self, front)}
        controllers={<GtkEventControllerKey onKeyPressed={(keyval, _code, mods) => undoKeys(keyval, mods)} />}
      >
        {saving.kind !== "failed" ? null : saving.changedElsewhere ? <ChangedElsewhereBar file={saving.changedElsewhere} onAnswer={settleElsewhere} /> : <NotSavedBar message={saving.message} onTryAgain={() => void flush()} />}
        {saving.kind !== "failed" && before?.kept && from !== undefined ? <NotSavedBar message={whyNot(before.error)} onTryAgain={() => void packSingleFile(from).catch(() => {})} /> : null}
        <GtkBox spacing={8} marginStart={12} marginEnd={12} marginTop={6} marginBottom={6}>
          {keys.length > 1 || !lookOnly ? (
            <TablesMenu
              titles={keys.map((key) => state.tables[key]?.meta.title ?? tableNameOf(key))}
              selected={tableAt}
              onSelect={(index) => dispatch({ type: "showTable", key: keys[index]! })}
              edits={
                lookOnly
                  ? undefined
                  : {
                      onNew: () => dispatch({ type: "create", making: { kind: "table", bundle: bundleOf(state.active) } }),
                      onRename: () => dispatch({ type: "renameTable" }),
                      ...(keys.length > 1 ? { onDelete: () => dispatch({ type: "deleteTable" }) } : {}),
                    }
              }
            />
          ) : null}
          {views.length > 1 ? (
            <GtkDropDown
              ref={viewsPicker}
              name="table-file-views"
              tooltipText="View"
              model={<StringList strings={viewNames} />}
              onNotifySelected={(index) => {
                const chosen = index === null ? undefined : views[index];
                if (chosen && chosen.id !== view.id) dispatch({ type: "showView", key: state.active, viewId: chosen.id });
              }}
            />
          ) : null}
          {startLayout ? <ChooseLayout layout={startLayout} onChoose={(layout) => dispatch({ type: "startAs", layout })} /> : null}
          {filtered ? <GtkBox hexpand /> : <GtkLabel name="table-file-count" label={derived.summary.count} hexpand xalign={0} cssClasses={["dim-label"]} />}
          {fromArchive ? <GtkLabel label="To look at only: there’s nowhere to save changes" cssClasses={["dim-label", "caption"]} /> : null}
          <ProblemsMark items={items} canFix={canFix} onReview={() => setProblemsOpen({ focus: null })} />
          {/* A form view has no rows to search. */}
          {viewSearches(view) ? <GtkSearchEntry placeholderText="Search rows" onSearchChanged={(entry) => dispatch({ type: "search", text: entry.getText() })} /> : null}
          {/* "To review": the answer the keyboard is on, added to the table or deleted; a whole group from its heading's menu. */}
          {reviewing ? (
            <>
              <GtkButton name="table-file-add-to-table" label="Add to Table" sensitive={reviewRow !== null} cssClasses={["suggested-action"]} onClicked={() => reviewRow && dispatch({ type: "addHeld", rowIds: [reviewRow] })} />
              <GtkButton name="table-file-delete-answer" label="Delete" sensitive={reviewRow !== null} cssClasses={["destructive-action"]} onClicked={() => reviewRow && dispatch({ type: "deleteHeld", rowIds: [reviewRow] })} />
            </>
          ) : null}
          {lookOnly ? null : (
            <>
              <GtkButton iconName="list-add-symbolic" tooltipText="New View" cssClasses={["flat"]} onClicked={() => dispatch({ type: "addView", id: newId() })} />
              <GtkButton iconName="emblem-system-symbolic" tooltipText="View Settings" cssClasses={["flat"]} onClicked={() => {
                // The settings are the view's own, its filter among them: shown as it is saved.
                if (filtered?.showingAll) filtered.toggle();
                setSettingsOpen("view");
              }} />
            </>
          )}
        </GtkBox>
        {/* The rows the view's filter hides, shown for this reader only, and the filter again: a line of its own, so
            what says why rows are missing is read whole. */}
        {filtered ? (
          <GtkBox spacing={4} marginStart={12} marginEnd={12} marginBottom={6}>
            <GtkLabel name="table-file-count" label={filtered.text} xalign={0} ellipsize={Pango.EllipsizeMode.END} cssClasses={["dim-label"]} />
            <GtkButton name="table-file-show-all" label={filtered.action} cssClasses={["flat"]} onClicked={filtered.toggle} />
          </GtkBox>
        ) : null}
        {flooded ? (
          <GtkBox spacing={8} marginStart={12} marginEnd={12} marginBottom={6}>
            <GtkLabel label={extraCheckName!} xalign={0} />
            <GtkSwitch
              name="table-file-extra-check"
              accessibleLabel={extraCheckName!}
              valign={Gtk.Align.CENTER}
              active={flooded.extraCheck}
              onNotifyActive={(on) => {
                if (!!on !== flooded.extraCheck) dispatch({ type: "extraCheck", form: flooded.form, on: !!on });
              }}
            />
          </GtkBox>
        ) : null}
        <ProblemsNotice items={items} canFix={canFix} onReview={() => setProblemsOpen({ focus: null })} />
        {cellItem ? <CellFixBar item={cellItem} onFix={fix} onOpen={(id) => setProblemsOpen({ focus: id })} /> : null}
        {table.indexed ? (
          // A table this large is read through its bundle's index (SPEC section 8), as the table app reads it.
          <IndexedView
            indexed={indexed}
            view={derived.shown.view}
            table={table}
            tableName={tableName}
            related={related}
            sheet={derived.shown.sheet}
            viewKey={`${state.active}\u0000${view.id}`}
            edits={lookOnly ? { kept: keptFor } : { ...callbacks, ...erases, kept: keptFor }}
            onOpenRelation={followLink}
            restorePlace={select}
          />
        ) : (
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
            {...(lookOnly ? readNote : reviewing ? reviewCallbacks(dispatch) : callbacks)}
            {...erases}
            kept={keptFor}
            {...(view.layout === "form" && !lookOnly && !reviewing ? { onAddQuestion: () => setSettingsOpen("question") } : {})}
            {...(cellFiles.onAttachFile && !reviewing ? { onAttachFile: cellFiles.onAttachFile } : {})}
            onOpenRelation={followLink}
            restorePlace={select}
            {...(remoteImages ? { remoteImages } : {})}
            problemCells={problemCells}
            // The last cell chosen keeps its fix shown: pressing the fix takes the keyboard from the cell, and the
            // fix must still be there to be pressed.
            onFocusCell={(cell) => {
              if (!cell) return;
              setFocusedCell(cell);
              // A row just added stays last until another is chosen (table-app's `fresh`).
              dispatch({ type: "atRow", rowId: cell.rowId });
            }}
          />
        )}
      </GtkBox>
      {settingsOpen && !lookOnly ? (
        <ViewSettings
          view={derived.shown.view}
          schema={table.schema}
          onChange={(patch) => dispatch({ type: "updateView", patch, mayErase: keepsLonger ?? true })}
          older={older}
          onAddField={callbacks.onAddField}
          askQuestion={settingsOpen === "question" ? 1 : 0}
          {...(views.length > 1 && !reviewing ? { onDelete: () => dispatch({ type: "deleteView" }) } : {})}
          // Sorts, filters and grouping are this reader's own until saved for everyone (D4).
          onArrange={(patch) => dispatch({ type: "arrange", patch })}
          personal={derived.arranged}
          onSaveForEveryone={() => dispatch({ type: "saveForEveryone" })}
          onReset={() => dispatch({ type: "resetArrangement" })}
          sheetReaders={sheetReaders(state.tables, state.active, derived.shown.view)}
          answersIn={formTables(state, dispatch)}
          textFiles={textFiles}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
      {problemsOpen ? (
        <ProblemsDialog
          items={items}
          focus={problemsOpen.focus}
          canFix={canFix}
          fix={fix}
          undo={() => dispatch({ type: "undo" })}
          undoName={derived.undoName}
          reveal={(rowId, field) => setSelect((was) => ({ place: { rowId, field }, n: (was?.n ?? 0) + 1 }))}
          onClose={() => setProblemsOpen(null)}
        />
      ) : null}
      <TableDialogs state={state} dispatch={dispatch} table={table} />
      {toErase ? (
        <ConfirmDialog
          confirm={toErase.question}
          onResponse={(response) => {
            setToErase(null);
            if (response === "erase") erase!(toErase.what.map((w) => ({ table: tableName, ...w })), toErase.question.heading.replace(/^Erase (.*) for good\?$/, "$1"));
          }}
        />
      ) : null}
      {cellFiles.dialog}
      {readingNote !== null ? (
        <AdwAlertDialog heading="Note" body={readingNote} closeResponse="close" responses={[{ id: "close", label: "Close" }]} onResponse={() => setReadingNote(null)} />
      ) : null}
     </AttachmentsProvider>
    </DisplaySettingsProvider>
  );
}

export function TableFile({ path, readOnly = false, locale, at, store, openIndex = openWorkerIndexHost, onOpenLink, chooseFile, onNavigation, onChanges, renderProblem, remoteImages, extraCheckName, erase, keepsLonger }: TableFileProps) {
  const changes = useFileChanges(path, onChanges);
  const [given, setRead] = useState<EmbedRead | null>(null);
  const read = useUntilErased(given);
  const [reading, setReading] = useState(0);
  useEffect(() => {
    let current = true;
    setRead(null);
    const from = changes.now();
    void readTableFile(path).then((result) => {
      if (current) setRead(heardFrom(result, changes, from, path));
    });
    return () => {
      current = false;
    };
  }, [path, reading]);
  // Looked for before it was moved here (renamed while open): read once it has come.
  const shown = read?.kind === "shown";
  useEffect(() => (shown ? undefined : onTableArrived((at) => at === resolve(path) && setReading((n) => n + 1))), [path, shown]);
  if (read?.kind === "shown") return <Opened key={`${path}:${reading}`} path={path} onReadAgain={() => setReading((n) => n + 1)} shown={read} readOnly={readOnly} locale={locale} at={at} store={store ?? null} openIndex={openIndex} onOpenLink={onOpenLink} chooseFile={chooseFile} onNavigation={onNavigation} onChanges={onChanges} remoteImages={remoteImages} extraCheckName={extraCheckName} erase={erase} keepsLonger={keepsLonger} />;
  if (read?.kind === "problem") {
    if (renderProblem !== undefined) return <>{renderProblem(read.text)}</>;
    return (
      <GtkBox name="table-file-problem" vexpand valign={Gtk.Align.START} marginStart={12} marginEnd={12} marginTop={12} cssClasses={[styles.embedProblem]}>
        <GtkLabel label={read.text} xalign={0} wrap hexpand cssClasses={["dim-label"]} />
      </GtkBox>
    );
  }
  return <GtkBox vexpand />;
}
