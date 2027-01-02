import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { html, css } from "react-strict-dom";
import { Icon } from "./Icon";
import { computeRows, isSheet, newId, newViewId } from "@workspace.sh/table-core";
import type { Field, ParsedTable, Row, TableSchema, View, ViewRows } from "@workspace.sh/table-core";
import { openArchiveInWorker, openWebDatabase } from "./sqlite/client";
import {
  AttachmentsProvider,
  BodyEditor,
  BoardView,
  DisplaySettingsProvider,
  Hinted,
  ViewSettings,
  CalendarView,
  ChartView,
  GalleryView,
  ListView,
  TableView,
  canInsertAt,
  isImageFile,
} from "@workspace.sh/table-ui";
import type { PlaceMeasure } from "@workspace.sh/table-ui/shared";
import { bundles as initialBundles, tables as initialTables } from "./loadFixture";
import { attachmentUrl, attachmentsOf, filesForArchive, forgetAllFiles, forgetFiles, keepAttached, keepFiles, touchAttached, useBundleFiles } from "./bundleFiles";
import { AttachmentViewer } from "./AttachmentViewer";
import { keptFile } from "./keptImage";
import {
  addressTarget,
  singleFileName,
  attachedNames,
  attachmentAt,
  attachmentName,
  attachmentShown,
  browserStore,
  bundleOf,
  relatedTables,
  bundleToArchive,
  derive,
  clearSaved,
  clearStoredHistory,
  closedIn,
  appendStoredHistory,
  keepArrivedHistories,
  storedHistory,
  withHistories,
  confirmText,
  exportFailedText,
  fileText,
  forgetStoredHistories,
  fromBundle,
  hintWithShortcut,
  shortcutText,
  initialAppState,
  loadArrangements,
  loadDisplay,
  loadSaved,
  loadSidebarPrefs,
  openArchive,
  ARCHIVE_ROWS,
  tooLargeToArchiveText,
  openFailedText,
  isSpreadsheetFile,
  openSpreadsheet,
  spreadsheetText,
  rowTitleFor,
  save,
  schemaVersions,
  tableNameOf,
  TOOLBAR_HINTS,
  toBundle,
  viewCallbacks,
  reviewCallbacks,
  isReview,
  withNewFixtures,
  savedFrom,
  type AppCommandId,
  type AttachmentShown,
  type ShownFile,
  storedTableRows,
  sheetReaders,
  formTables,
  asStored,
  readingText,
  ingestingText,
  viewSearches,
  linkedFiles,
} from "@workspace.sh/table-app";
import { TableNaming, UndoToastView } from "@workspace.sh/table-app/embed-view";
import { useIndexedTables, useSearchBehind, useTableApp, useUndoToast } from "@workspace.sh/table-app/react";
import { FormView } from "@workspace.sh/table-app/form-view";
import { Sidebar } from "./Sidebar";
import { FileView } from "./FileView";
import { addressInHash, useHashAddress } from "./useHashAddress";
import { useNarrow } from "./useNarrow";

/** The line under the window's top that "how far down" is measured at, in pixels. */
const PLACE_LINE = 60;

// How long after the last edit the demo saves, as the Mac and Linux apps do (400 ms): typing is one write, not one a key.
const SAVE_AFTER_MS = 400;
const INITIAL_SCHEMA_VERSIONS = schemaVersions(initialTables);
/** The examples as the demo ships them: what's saved is what differs from them (savedFrom). */
const EXAMPLES = { tables: initialTables, bundles: initialBundles };

const NO_ROWS: Row[] = [];

/** An archive smaller than this can't hold a table large enough to index, and is read on the page. */
const WORKER_FROM_BYTES = 256 * 1024;

const styles = css.create({
  indexedNote: {
    fontSize: 12,
    opacity: 0.7,
    paddingBlock: 8,
  },
  firstRows: {
    pointerEvents: "none",
  },
  readTrack: {
    width: 160,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    overflow: "hidden",
    backgroundColor: { default: "rgba(0,0,0,0.12)", "@media (prefers-color-scheme: dark)": "rgba(255,255,255,0.16)" },
  },
  readDone: {
    height: 4,
    backgroundColor: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },
  readWidth: (fraction: number) => ({ width: `${Math.round(fraction * 100)}%` }),
  root: {
    display: "flex",
    flexDirection: "row",
    flex: 1,
    minHeight: "100vh",
  },
  main: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    // --page-gutter (strict.css), so what bleeds over it knows how far.
    paddingInline: "var(--page-gutter)",
    paddingBlock: 20,
    // The page scrolls, not this: it clips what's wider without being a place
    // that scrolls, so a table's header can stay at the page's top (D58).
    minWidth: 0,
    overflowX: "clip",
    overflowY: "visible",
  },
  /**
   * Holds the sidebar at full width, or slides it to nothing when collapsed.
   * It stays the window's height as the page scrolls, and scrolls its own
   * contents when they're taller: a long table moves the page, not the
   * sidebar, and a long sidebar doesn't move the table.
   */
  sidebarSlot: {
    display: "flex",
    // As tall as its contents, scrolled by the slot (the drawer's rule, below):
    // stretched to the slot's height, a long sidebar spilled past its own background.
    alignItems: "flex-start",
    alignSelf: "flex-start",
    position: "sticky",
    top: 0,
    height: "100vh",
    flexShrink: 0,
    maxWidth: 320,
    overflowX: "hidden",
    overflowY: "auto",
    visibility: "visible",
    transitionProperty: "max-width, visibility",
    transitionDuration: "200ms",
    transitionTimingFunction: "ease",
  },
  sidebarSlotCollapsed: {
    maxWidth: 0,
    visibility: "hidden",
  },
  titleRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sidebarTrigger: {
    fontSize: 16,
    lineHeight: "16px",
    paddingInline: 6,
    paddingBlock: 4,
    borderRadius: 6,
    borderWidth: 0,
    cursor: "pointer",
    backgroundColor: {
      default: "transparent",
      ":hover": { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#1f1f23" },
    },
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  mainNarrow: {
    paddingTop: 8,
    // Room at the end of the page for the bar, so the last rows clear it.
    paddingBottom: 72,
  },
  topBar: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 10,
  },
  menuButton: {
    fontSize: 18,
    paddingInline: 10,
    paddingBlock: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    cursor: "pointer",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  topBarTitle: {
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: 13,
    fontWeight: "600",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" },
  },
  drawerBackdrop: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 69,
    backgroundColor: "rgba(0, 0, 0, 0.3)",
  },
  drawer: {
    position: "fixed",
    top: 0,
    // From the start side: the left, or the right in a right-to-left layout.
    insetInlineStart: 0,
    bottom: 0,
    zIndex: 70,
    display: "flex",
    // The sidebar is as tall as its contents, and the drawer scrolls it.
    // Stretched to the drawer's height instead, a long sidebar spilled
    // past its own background over the page.
    alignItems: "flex-start",
    overflowY: "auto",
    boxShadow: "0 0 32px rgba(0, 0, 0, 0.25)",
    backgroundColor: {
      default: "#fafafa",
      "@media (prefers-color-scheme: dark)": "#0a0a0c",
    },
  },
  // At phone width, the bar along the foot of the screen: the page's own
  // background and a hairline, nothing more.
  bottomBar: {
    position: "fixed",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 60,
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingInline: 6,
    paddingTop: 6,
    paddingBottom: "calc(6px + env(safe-area-inset-bottom, 0px))",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262b" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#000000" },
  },
  // Raised by what the on-screen keyboard covers, so searching stays in view.
  barLift: (y: number) => ({
    transform: `translateY(${-y}px)`,
  }),
  // Search in the bar: the room the buttons leave, 16px type so a phone doesn't zoom in.
  barSearch: {
    flex: 1,
    minWidth: 0,
    width: "auto",
    height: 38,
    fontSize: 16,
    borderRadius: 10,
    marginInline: 4,
  },
  // At phone width, the bar's buttons: no border, a 44 point target, a drawn icon.
  iconButton: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 44,
    height: 44,
    borderWidth: 0,
    borderRadius: 10,
    backgroundColor: { default: "transparent", ":active": { default: "#e8e8ed", "@media (prefers-color-scheme: dark)": "#26262b" } },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    cursor: "pointer",
    flexShrink: 0,
  },
  iconOff: {
    opacity: 0.3,
    cursor: "default",
  },
  // The browser's own picker, over the "more" button: on a phone it opens
  // the system's menu of choices.
  nativeMenu: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    opacity: 0,
    cursor: "pointer",
    fontSize: 16,
  },
  topBarTitles: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: 0,
  },
  topBarName: {
    fontSize: 17,
    fontWeight: "600",
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  header: {
    display: "flex",
    flexDirection: "column",
    marginBottom: 16,
  },
  headerTopRow: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: "600",
  },
  /** Where the view lives: its .table file, then its table. */
  breadcrumb: {
    fontSize: 12,
    marginBottom: 2,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  subtitle: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    fontSize: 12,
    marginTop: 4,
    gap: 8,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  validityOk: {
    color: {
      default: "#1f7a2c",
      "@media (prefers-color-scheme: dark)": "#7ee08a",
    },
  },
  validityBad: {
    color: {
      default: "#c00",
      "@media (prefers-color-scheme: dark)": "#ff6b6b",
    },
  },
  schemaBumpBadge: {
    paddingInline: 6,
    paddingBlock: 1,
    borderRadius: 4,
    fontSize: 10,
    fontWeight: "600",
    backgroundColor: {
      default: "#fef3c7",
      "@media (prefers-color-scheme: dark)": "#3f2e0a",
    },
    color: {
      default: "#92400e",
      "@media (prefers-color-scheme: dark)": "#fbbf24",
    },
  },
  buttonOn: {
    backgroundColor: {
      default: "#e8e8ed",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  headerActions: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  // Undo and Redo, joined: one control of two halves.
  undoPair: {
    display: "flex",
    flexDirection: "row",
  },
  undoButton: {
    paddingInline: 9,
    fontSize: 14,
    lineHeight: "14px",
  },
  undoFirst: {
    borderStartEndRadius: 0,
    borderEndEndRadius: 0,
  },
  undoLast: {
    borderStartStartRadius: 0,
    borderEndStartRadius: 0,
    marginInlineStart: -1,
  },
  buttonOff: {
    cursor: "default",
    color: {
      default: "#b0b0b6",
      "@media (prefers-color-scheme: dark)": "#55555c",
    },
  },
  downloadButton: {
    paddingInline: 10,
    paddingBlock: 6,
    fontSize: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    cursor: "pointer",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  searchInput: {
    width: 240,
    paddingInline: 10,
    paddingBlock: 6,
    fontSize: 13,
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 6,
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    outlineStyle: "none",
  },
});

export function App() {
  // Everything the app holds is table-app's state (docs/APP-STATE.md):
  // edits survive a reload (#86), from what was saved or the fixtures, and
  // the viewer's own settings come from this browser.
  const browserLocale = typeof navigator === "undefined" ? undefined : navigator.language;
  // Set once the indexed tables' hook below has run: a write can only come after.
  const saveIndexed = useRef<(tables: Record<string, ParsedTable>) => Promise<unknown>>(async () => {});
  const { state, dispatch, display: shownDisplay, flush, front } = useTableApp(
    () => {
      const saved = loadSaved(browserStore());
      // The examples, with this browser's edits to them, and its own files.
      const initial = saved ? withNewFixtures(saved, EXAMPLES) : EXAMPLES;
      const store = browserStore();
      const start = addressInHash();
      const sidebar = loadSidebarPrefs(store);
      const s = initialAppState({
        ...initial,
        stored: { sidebar, arrangements: loadArrangements(store), display: loadDisplay(store) },
        ...(start ? { start } : {}),
        // Each edit goes to its table's history (SPEC section 14), kept in this browser beside the table.
        writesHistory: true,
      });
      return {
        ...s,
        // The page's address is where a reload left it more often than a link
        // followed, so the side the viewer left the sidebar on stays.
        sidebar: sidebar.files ? { ...s.sidebar, files: true } : s.sidebar,
        // "Schema changed" is since the fixtures, as saved edits carry over a reload.
        openedAt: INITIAL_SCHEMA_VERSIONS,
      };
    },
    // Saved a moment after the last edit, in this browser. An example is saved only once
    // it's edited, so the demo follows the examples as they change until then.
    {
      store: browserStore(),
      write: async (edited, tables, bundles, closed) => {
        // A table held in the index has no rows here: only what's left of it is kept in this store.
        // An example is kept only once it's edited (savedFrom).
        save(browserStore(), savedFrom(tables, bundles, closed, EXAMPLES));
        // A file closed: its history kept here goes. (Its index stays in the browser's storage,
        // as after Reset Demo Data, and is made again if a file of the same name is opened.)
        // Its attachments go too.
        for (const bundle of closedIn(edited, bundles)) {
          forgetStoredHistories(browserStore(), bundle);
          forgetFiles(bundle);
        }
        await saveIndexed.current(tables);
      },
      // What was edited, added to the table's history in this browser; nowhere to keep it, kept to write.
      appendHistory: async (key, events) => {
        const store = browserStore();
        if (!store) return false;
        appendStoredHistory(store, key, events);
      },
      delayMs: SAVE_AFTER_MS,
    },
    browserLocale,
  );
  const { tables, bundles, active: activeTablePath, display, sidebar: sidebarPrefs } = state;
  // Drawn again as a file's attachments arrive: those an earlier visit kept come after the first draw.
  useBundleFiles();
  const tell = useCallback((heading: string, body?: string) => dispatch({ type: "tell", message: { heading, ...(body ? { body } : {}) } }), [dispatch]);
  // Tables held in the index (large ones): read, edited and saved there, in a worker.
  // The view follows the search a step behind what's typed (useSearchBehind).
  const behind = useSearchBehind(state);
  const indexed = useIndexedTables({ state: behind, dispatch, view: derive(behind, { locale: browserLocale, attachmentsOf }).shown.view, tell, openIndexDatabase: openWebDatabase, closeUnheld: true });
  saveIndexed.current = indexed.save;
  // A table's history, as this browser keeps it beside the table: the Files side lists and shows it.
  const historyText = (key: string): string | undefined => {
    const store = browserStore();
    return (store && storedHistory(store, key)) || undefined;
  };
  const derived = derive(behind, {
    locale: browserLocale,
    attachmentsOf,
    hasHistory: (key) => historyText(key) !== undefined,
    ...(indexed.source ? { indexedShown: { count: indexed.source.count, inView: indexed.source.inView } } : {}),
  });
  const { table, view, shown: shownArranged, summary } = derived;

  // Leaving the page (closing the tab, going elsewhere, hiding it on a
  // phone) writes what's left at once, rather than after the delay. The
  // browser's store is synchronous, so it's written before the page goes.
  useEffect(() => {
    const now = () => void front(false);
    // Shown again, what couldn't be written is tried again.
    const hidden = () => void front(document.visibilityState !== "hidden");
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [front]);

  // What was just deleted, or left the view, with Undo.
  const toast = useUndoToast(state, dispatch);
  // Questions and messages, the browser's way.
  useEffect(() => {
    const asking = state.asking;
    if (!asking) return;
    if (asking.kind === "name") {
      const text = window.prompt(asking.prompt.heading, asking.prompt.value ?? "");
      dispatch({ type: "answer", response: text === null ? "cancel" : "create", ...(text !== null ? { text } : {}) });
      return;
    }
    const ok = window.confirm(confirmText(asking.confirm));
    // Starting again from the examples: what this browser saved goes too.
    if (ok && asking.on.type === "reset") {
      clearSaved(browserStore());
      clearStoredHistory(browserStore());
      forgetAllFiles();
    }
    dispatch({ type: "answer", response: ok ? asking.confirm.responses.at(-1)!.id : "cancel" });
  }, [state.asking]);
  useEffect(() => {
    if (!state.telling) return;
    window.alert(state.telling.body ? `${state.telling.heading}\n\n${state.telling.body}` : state.telling.heading);
    dispatch({ type: "told" });
  }, [state.telling]);

  // Download: the whole bundle as a single-file `.table` (D37, D50), so the
  // tables it links together travel together.
  const downloadTable = useCallback(async () => {
    const bundle = bundleOf(activeTablePath);
    let bytes: Uint8Array;
    try {
      // A table held in the index has its rows read out of it for the archive, which is made in
      // memory; one too large for that is refused, since an archive without its rows is no copy.
      const whole = { ...tables };
      for (const [key, held] of Object.entries(tables)) {
        if (bundleOf(key) !== bundle || !held.indexed) continue;
        if (held.indexed.count > ARCHIVE_ROWS) {
          const { heading, body } = tooLargeToArchiveText(tableNameOf(key), held.indexed.count);
          return tell(heading, body);
        }
        const { indexed: _index, ...rest } = held;
        whole[key] = { ...rest, ...storedTableRows(held, await indexed.everyRow(key, held)) };
      }
      // Each table's history goes with it, everything written so far included (SPEC section 14).
      await flush();
      const store = browserStore();
      const going = await withHistories(whole, (key) => (store ? storedHistory(store, key) || undefined : undefined));
      // Its attachments too, and any file no reader knows that it came with (SPEC section 13).
      bytes = await bundleToArchive(bundle, { ...toBundle(going, bundles, bundle), files: await filesForArchive(bundle, (key) => (whole[key] ? attachedNames(whole[key]) : null)) });
    } catch (error) {
      dispatch({ type: "tell", message: { heading: exportFailedText(singleFileName(bundle), error) } });
      return;
    }
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.workspace-sh.table" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = singleFileName(bundle);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [tables, bundles, activeTablePath, indexed.everyRow, tell, flush]);

  // An archive's bytes, read. A small one is read here. One that could hold
  // a large table is read in a worker, where such a table's rows stay, on
  // their way into its index (sqlite/worker): it comes back without them.
  const openAnyArchive = useCallback(
    async (bytes: Uint8Array) => {
      if (bytes.byteLength < WORKER_FROM_BYTES || typeof Worker === "undefined") return openArchive(bytes, Object.keys(bundles));
      const read = await openArchiveInWorker(bytes, Object.keys(bundles));
      if (read.index) {
        indexed.hold(Object.fromEntries(Object.entries(read.first).map(([name, rows]) => [`${read.opened.key}/${name}`, rows])), { [read.opened.key]: read.index });
        // Asked after, not before the rows show: the database opens behind them.
        void read.index.storage().then((storage) => {
          if (storage === "kept") return;
          tell(
            "Kept only while this page is open",
            storage === "elsewhere"
              ? "Another tab of this app holds this browser's storage for large tables, so this one is held for now and gone when the page is closed or reloaded. Open it in that tab to keep it."
              : "This browser gave no storage for a table this large, so it's held for now and gone when the page is closed or reloaded.",
          );
        });
      }
      return read.opened;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bundles, indexed.hold, tell],
  );

  // Open: a single-file `.table` becomes one more table here, saying what the
  // reader skipped (D25). Only a file with no table in it is refused.
  const openTableFile = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    // A single-file .table, or a spreadsheet someone already has (CSV, TSV and the like), which becomes a new .table file.
    input.accept = ".table,.csv,.tsv,.tab,.txt,text/csv,text/tab-separated-values";
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const opened = isSpreadsheetFile(file.name) ? openSpreadsheet(spreadsheetText(bytes), file.name, Object.keys(bundles)) : await openAnyArchive(bytes);
        const library = { tables: keepArrivedHistories(browserStore(), fromBundle(opened.key, opened.bundle)), bundles: { [opened.key]: opened.bundle.meta }, paths: {}, problems: {} };
        keepFiles(opened.key, opened.bundle.files);
        dispatch({ type: "opened", library, skipped: opened.skipped });
      } catch (error) {
        dispatch({ type: "tell", message: { heading: openFailedText(file.name, error) } });
      }
    });
    document.body.appendChild(input);
    input.click();
  }, [bundles, openAnyArchive]);

  // Development, or a production build made with VITE_TABLE_MEASURE=1 (the
  // numbers that count come from production builds, BENCHMARKING.md): opens
  // a single-file .table from a URL as a chosen file is opened, and says how long
  // each step took (ms), for measuring large tables (#126): fetching it,
  // reading it (unzip and parse), and showing it (React's render and commit,
  // synchronously: a hidden tab has no frames to wait for).
  const measured = useRef({ canUndo: false, canRedo: false, queued: 0 });
  measured.current = { canUndo: derived.canUndo, canRedo: derived.canRedo, queued: state.indexWork.length };
  useEffect(() => {
    if (!import.meta.env.DEV && import.meta.env.VITE_TABLE_MEASURE !== "1") return;
    (window as { __tableWeb?: unknown }).__tableWeb = {
      openZipFrom: async (url: string) => {
        const t0 = performance.now();
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        const t1 = performance.now();
        const opened = await openAnyArchive(bytes);
        const t2 = performance.now();
        const library = { tables: keepArrivedHistories(browserStore(), fromBundle(opened.key, opened.bundle)), bundles: { [opened.key]: opened.bundle.meta }, paths: {}, problems: {} };
        keepFiles(opened.key, opened.bundle.files);
        flushSync(() => dispatch({ type: "opened", library, skipped: opened.skipped }));
        const t3 = performance.now();
        return { key: opened.key, fetch: Math.round(t1 - t0), read: Math.round(t2 - t1), show: Math.round(t3 - t2) };
      },
      // What the index worker's answers took, for a bundle held in it.
      workerTimings: (bundle: string) => indexed.databaseOf(bundle).then((db) => db.timings()),
      // Any action, as the app's own controls send them.
      act: (action: Parameters<typeof dispatch>[0]) => flushSync(() => dispatch(action)),
      // Whether there's a step to undo or redo, and how many edits wait on the index.
      undoing: () => ({ canUndo: measured.current.canUndo, canRedo: measured.current.canRedo, queued: measured.current.queued }),
      // Milliseconds to edit a row's title in the table on screen and render it.
      timeEdit: (rowId: string) => {
        const t0 = performance.now();
        flushSync(() => dispatch({ type: "updateRow", rowId, field: "title", value: "Edited" }));
        return Math.round(performance.now() - t0);
      },
    };
  }, [bundles]);

  // The layout reads the way the display language does (D40): the chosen
  // language, or the browser's. The whole page takes it, so popovers and
  // menus outside the app's root mirror too.
  const { locale: pageLocale, direction } = derived;
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dir = direction;
    if (pageLocale) document.documentElement.lang = pageLocale;
  }, [direction, pageLocale]);
  // At phone width the sidebar is a drawer, opened from the top bar.
  const narrow = useNarrow();
  const keyboardInset = useKeyboardInset(narrow);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = () => setDrawerOpen(false);
  // The sidebar collapses out of the way, as shadcn/ui's does: a trigger
  // in the header, or ⌘B / Ctrl+B. Narrow, the same opens the drawer.
  const sidebarCollapsed = sidebarPrefs.collapsed === true;
  const toggleSidebar = useCallback(() => {
    if (narrow) setDrawerOpen((open) => !open);
    else dispatch({ type: "setSidebarCollapsed", collapsed: !sidebarCollapsed });
  }, [narrow, sidebarCollapsed]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "b" || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      // In a text box, ⌘B belongs to the text.
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);
  // Undo and redo: ⌘Z and ⇧⌘Z, or Ctrl+Z and Ctrl+Y (Ctrl+Shift+Z too).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const redo = (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.shiftKey);
      if (!redo && (key !== "z" || e.shiftKey)) return;
      const t = e.target as HTMLElement | null;
      // In a text box, undo belongs to the text.
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      dispatch({ type: redo ? "redo" : "undo" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  // How far down the page the view is, kept for history as the row at a
  // line under the window's top and how far into it, and put back on the
  // browser's Back or Forward. The page itself scrolls, sidebar and all.
  const measure = useRef<PlaceMeasure | null>(null);
  const onPlaceMeasure = useCallback((m: PlaceMeasure | null) => {
    measure.current = m;
  }, []);
  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (rest) clearTimeout(rest);
      rest = setTimeout(() => {
        void measure.current?.rowAt(PLACE_LINE).then((top) => {
          if (top) dispatch({ type: "place", place: { top } });
        });
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rest) clearTimeout(rest);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restoringN = state.restoring?.n;
  useEffect(() => {
    const top = state.restoring?.place.top;
    if (restoringN === undefined) return;
    // After the view has drawn the rows it was left at.
    const t = setTimeout(() => {
      if (!top) {
        window.scrollTo({ top: 0 });
        return;
      }
      void measure.current?.topOf(top.rowId).then((at) => {
        if (at !== null) window.scrollBy({ top: at + top.offset - PLACE_LINE });
      });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoringN]);
  // Going wide shows the sidebar in place; coming back narrow starts closed.
  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);
  // While open: focus is in the drawer and Escape closes it. On close,
  // focus goes back to the button that opened it.
  useEffect(() => {
    if (!drawerOpen) return;
    drawerRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      menuButtonRef.current?.focus();
    };
  }, [drawerOpen]);

  // Hint wording, shared with macOS and Linux (table-app's commands).
  const commandOf = (id: AppCommandId) => derived.commands.find((c) => c.id === id)!;

  // Two-way URL-hash sync. Writes the current address on every nav
  // change; on browser back/forward (or a typed-in URL) follows the hash
  // as a relation's link is followed.
  useHashAddress({
    state: {
      tablePath: `${bundleOf(activeTablePath)}.table`,
      tableName: tableNameOf(activeTablePath),
      viewId: view.id,
      rowId: state.openPage ?? undefined,
    },
    onExternalChange: (addr) => {
      const target = addressTarget(addr, tables, bundles, bundleOf(activeTablePath));
      if (target) dispatch({ type: "follow", target });
    },
    // The browser's Back and Forward are the app's, which put back where the
    // view was left. Beyond what this visit remembers (after a reload), the
    // address the browser kept is followed instead.
    onBack: () => (derived.canGoBack ? dispatch({ type: "back" }) : followHash()),
    onForward: () => (derived.canGoForward ? dispatch({ type: "forward" }) : followHash()),
  });
  function followHash() {
    const addr = addressInHash();
    const target = addr && addressTarget(addr, tables, bundles, bundleOf(activeTablePath));
    if (target) dispatch({ type: "follow", target });
  }

  // The view on screen's callbacks, each an action (table-app's viewCallbacks).
  const editing = useMemo(() => viewCallbacks(state, dispatch, newId), [tables, bundles, activeTablePath]);
  // "To review" (a table's held answers): Add to Table and Delete for its rows, nothing else; and
  // the rows selected, for the bar's own Add to Table and Delete.
  const reviewing = isReview(view);
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const callbacks = useMemo(
    () => (reviewing ? { ...reviewCallbacks(dispatch), onOpenRelation: editing.onOpenRelation, onSelectRows: setSelectedRows } : editing),
    [reviewing, editing],
  );
  const review = reviewing
    ? {
        selected: selectedRows.length,
        add: () => selectedRows.length > 0 && dispatch({ type: "addHeld", rowIds: selectedRows }),
        remove: () => selectedRows.length > 0 && dispatch({ type: "deleteHeld", rowIds: selectedRows }),
      }
    : null;

  // A Sheet view's grid as saved, for its row numbers and for formulas
  // typed in it (D41); and every Sheet view a formula may name.
  const { view: shownView, rows: visibleRows, sheet } = shownArranged;
  // The rows of a large table still being read, shown until its own view's rows are here.
  const reading = view.layout === "table" && !indexed.source ? indexed.reading : undefined;

  // A file of a .table, opened from the Files side of the sidebar, shown
  // in place of the view while that side is.
  // A cell's file (SPEC section 6), the web's way: an empty cell asks for one in the browser's
  // file chooser, kept here (bundleFiles) under a name nothing in the table's attachments/ has;
  // one that names a file opens it (AttachmentViewer), to replace or take out.
  const [viewing, setViewing] = useState<{ tableKey: string; rowId: string; field: string; name: string } | null>(null);
  const chooseAttachment = useCallback(
    (tableKey: string, rowId: string, field: string, replacing?: string) => {
      const input = document.createElement("input");
      input.type = "file";
      input.style.display = "none";
      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) return;
        try {
          // A HEIC, HEIF or TIFF photo is kept as JPEG (#825), converted here.
          const kept = await keptFile(file);
          const name = attachmentName(kept.name, attachmentsOf(tableKey));
          keepAttached(tableKey, name, kept.bytes);
          if (kept.unread) {
            const ext = file.name.split(".").pop()?.toUpperCase() ?? "";
            tell(`“${file.name}” couldn't be read as a ${ext} picture`, "It's attached as it is, so it shows as its name here.");
          }
          if (replacing) touchAttached(tableKey, replacing);
          dispatch({ type: "updateRow", rowId, field, value: name });
        } catch (error) {
          tell("Couldn't attach the file", error instanceof Error ? error.message : String(error));
        }
      });
      document.body.appendChild(input);
      input.click();
    },
    [dispatch, tell],
  );
  const onAttachFile = useCallback(
    (rowId: string, field: string, current?: string) => {
      if (current) setViewing({ tableKey: activeTablePath, rowId, field, name: current });
      else chooseAttachment(activeTablePath, rowId, field);
    },
    [activeTablePath, chooseAttachment],
  );
  const viewingShown = viewing ? attachmentShown(viewing.name, attachmentUrl(viewing.tableKey, viewing.name), (name) => isImageFile(name, "web")) : null;

  const shownFile = sidebarPrefs.files ? state.shownFile : null;
  // Null when the file's no longer there (its table was deleted): the view shows again, as on macOS.
  const shownFileContent = (file: ShownFile): { content?: string; attachment?: AttachmentShown } | null => {
    const attachment = attachmentAt(file.bundle, file.path);
    if (attachment) return { attachment: attachmentShown(attachment.name, attachmentUrl(attachment.tableKey, attachment.name)) };
    const content = fileText(tables, bundles, file.bundle, file.path, historyText);
    return content === undefined ? null : { content };
  };
  const shownContent = shownFile ? shownFileContent(shownFile) : null;

  // Built once, shown in the drawer or beside the page. Choosing closes the
  // drawer; beside the page there is none to close, so that does nothing.
  const sidebar = (
    <Sidebar
      tables={tables}
      activeTablePath={activeTablePath}
      onSelectTable={(path) => {
        dispatch({ type: "showTable", key: path });
        closeDrawer();
      }}
      table={table}
      activeViewId={view.id}
      onSelect={(id) => {
        dispatch({ type: "showView", key: activeTablePath, viewId: id });
        closeDrawer();
      }}
      onReset={() => dispatch({ type: "reset", fresh: { tables: initialTables, bundles: initialBundles, paths: {}, problems: {} } })}
      bundles={bundles}
      foldedFiles={sidebarPrefs.foldedFiles ?? []}
      onToggleFile={(bundle) => dispatch({ type: "toggleFile", bundle })}
      foldedDisplay={sidebarPrefs.foldedDisplay === true}
      onToggleDisplay={() => dispatch({ type: "setDisplayFolded", folded: !sidebarPrefs.foldedDisplay })}
      onNewTable={(bundle) => {
        dispatch({ type: "create", making: { kind: "table", bundle } });
        closeDrawer();
      }}
      onNewFile={() => dispatch({ type: "create", making: { kind: "file" } })}
      onCloseFile={(bundle) => dispatch({ type: "close", bundle })}
      onNewView={() => dispatch({ type: "addView", id: newViewId() })}
      onOpenFile={openTableFile}
      display={display}
      onDisplayChoose={(kind, value) => dispatch({ type: "display", choice: { kind, value } })}
      filesMode={sidebarPrefs.files === true}
      onFilesMode={(files) => dispatch({ type: "setFilesSide", files })}
      attachmentsOf={attachmentsOf}
      withHistory={Object.keys(tables).filter((key) => historyText(key) !== undefined)}
      shownFile={shownFile}
      onShowFile={(file) => {
        dispatch({ type: "showFile", file });
        closeDrawer();
      }}
    />
  );

  // The view's controls, in the header beside the title when the window is wide.
  const actions = () => (
    <>
      {/* "To review": what's done to the answers selected (one, or many). */}
      {review && (
        <>
          <html.button aria-label="Add to Table" disabled={review.selected === 0} onClick={review.add} style={[styles.downloadButton, review.selected === 0 && styles.buttonOff]}>
            Add to Table
          </html.button>
          <html.button aria-label="Delete" disabled={review.selected === 0} onClick={review.remove} style={[styles.downloadButton, review.selected === 0 && styles.buttonOff]}>
            Delete
          </html.button>
        </>
      )}
      {/* Undo and Redo, for a hand with no keyboard: each says what it would act on. */}
      <html.div style={styles.undoPair}>
        {(["undo", "redo"] as const).map((id) => {
          const command = commandOf(id);
          const can = command.enabled !== false;
          return (
            <Hinted key={id} hint={`${command.label} (${shortcutText(command, "web")})`}>
              <html.button
                aria-label={command.label}
                disabled={!can}
                onClick={() => dispatch({ type: id })}
                style={[styles.downloadButton, styles.undoButton, id === "undo" ? styles.undoFirst : styles.undoLast, !can && styles.buttonOff]}
              >
                <Icon name={id === "undo" ? "undo" : "redo"} size={16} />
              </html.button>
            </Hinted>
          );
        })}
      </html.div>
      <Hinted hint={TOOLBAR_HINTS.viewSettings}>
        <html.button
          style={[styles.downloadButton, state.settingsOpen && styles.buttonOn]}
          onClick={() => dispatch({ type: "settings", open: !state.settingsOpen })}
        >
          View settings
        </html.button>
      </Hinted>
      <Hinted hint={commandOf("export-file").hint}>
        <html.button style={styles.downloadButton} onClick={() => void downloadTable()}>
          Download as a Single File
        </html.button>
      </Hinted>
      {/* A form view has no rows to search. */}
      {viewSearches(view) ? <html.input
        type="search"
        placeholder="Search…"
        value={state.search}
        onChange={(e: { target: { value: string } }) => dispatch({ type: "search", text: e.target.value })}
        style={styles.searchInput}
      /> : null}
    </>
  );

  return (
    <DisplaySettingsProvider value={shownDisplay}>
    <AttachmentsProvider value={(file) => attachmentUrl(activeTablePath, file)} linked={linkedFiles(tables, activeTablePath, attachmentUrl)}>
    <html.div style={styles.root}>
      {/* At phone width the view's controls are along the foot of the screen,
          where a thumb reaches: the tables and views, search, Undo, and More
          (the browser's own menu, which a phone shows as its system picker). */}
      {narrow && (
        <html.div role="toolbar" aria-label="View" style={[styles.bottomBar, styles.barLift(keyboardInset)]}>
          <html.button
            ref={menuButtonRef}
            style={styles.iconButton}
            aria-label="Tables and views"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <Icon name="menu" />
          </html.button>
          {!(shownFile && shownContent) && (
            <>
              {viewSearches(view) ? <html.input
                type="search"
                placeholder="Search"
                aria-label="Search this view"
                enterKeyHint="search"
                value={state.search}
                onChange={(e: { target: { value: string } }) => dispatch({ type: "search", text: e.target.value })}
                style={[styles.searchInput, styles.barSearch]}
              /> : null}
              {review && (
                <>
                  <html.button aria-label="Add to Table" disabled={review.selected === 0} onClick={review.add} style={[styles.downloadButton, review.selected === 0 && styles.buttonOff]}>
                    Add
                  </html.button>
                  <html.button aria-label="Delete" disabled={review.selected === 0} onClick={review.remove} style={[styles.downloadButton, review.selected === 0 && styles.buttonOff]}>
                    Delete
                  </html.button>
                </>
              )}
              <html.button
                aria-label={commandOf("undo").label}
                disabled={commandOf("undo").enabled === false}
                onClick={() => dispatch({ type: "undo" })}
                style={[styles.iconButton, commandOf("undo").enabled === false && styles.iconOff]}
              >
                <Icon name="undo" />
              </html.button>
              <html.div style={styles.iconButton}>
                <Icon name="more" />
                <html.select
                  aria-label="More"
                  value=""
                  onChange={(e: { target: { value: string } }) => {
                    const what = e.target.value;
                    if (what === "redo") dispatch({ type: "redo" });
                    else if (what === "settings") dispatch({ type: "settings", open: !state.settingsOpen });
                    else if (what === "download") void downloadTable();
                  }}
                  style={styles.nativeMenu}
                >
                  <html.option value="" disabled>More</html.option>
                  <html.option value="redo" disabled={commandOf("redo").enabled === false}>{commandOf("redo").label}</html.option>
                  <html.option value="settings">{state.settingsOpen ? "Hide View Settings" : "View Settings"}</html.option>
                  <html.option value="download">Download as a Single File</html.option>
                </html.select>
              </html.div>
            </>
          )}
        </html.div>
      )}
      {narrow ? (
        drawerOpen && (
          <>
            <html.div style={styles.drawerBackdrop} onClick={closeDrawer} />
            <html.div ref={drawerRef} tabIndex={-1} role="dialog" aria-modal={true} aria-label="Tables and views" style={styles.drawer}>
              {sidebar}
            </html.div>
          </>
        )
      ) : (
        // Collapsed, it slides to nothing and is hidden from the keyboard
        // and screen readers until it comes back.
        <html.div
          aria-hidden={sidebarCollapsed ? true : undefined}
          style={[styles.sidebarSlot, sidebarCollapsed && styles.sidebarSlotCollapsed]}
        >
          {sidebar}
        </html.div>
      )}
      <html.div style={[styles.main, narrow && styles.mainNarrow]}>
        {narrow && (
          <html.div style={styles.topBar}>
            {/* Where you are: the view, and its file and table under it. */}
            <html.div style={styles.topBarTitles}>
              <html.span dir="auto" style={styles.topBarName}>{shownFile ? shownFile.path : view.name}</html.span>
              <html.span dir="auto" style={styles.topBarTitle}>{derived.breadcrumb.text}</html.span>
            </html.div>
          </html.div>
        )}
        {shownFile && shownContent ? (
          <FileView
            bundle={shownFile.bundle}
            path={shownFile.path}
            {...shownContent}
            onClose={() => dispatch({ type: "showFile", file: null })}
          />
        ) : (
        <>
        <html.div style={styles.header}>
          {!narrow && (
            <html.span style={styles.breadcrumb}>
              {derived.breadcrumb.text}
            </html.span>
          )}
          {!narrow && (
          <html.div style={styles.headerTopRow}>
            <html.div style={styles.titleRow}>
              <Hinted hint={hintWithShortcut(commandOf("toggle-sidebar"), "web")}>
                <html.button
                  aria-label="Toggle the sidebar"
                  aria-expanded={!sidebarCollapsed}
                  onClick={toggleSidebar}
                  style={styles.sidebarTrigger}
                >
                  <Icon name="sidebar" size={18} />
                </html.button>
              </Hinted>
              <html.span dir="auto" style={styles.title}>{view.name}</html.span>
            </html.div>
            <html.div style={styles.headerActions}>{actions()}</html.div>
          </html.div>
          )}
          <html.div style={styles.subtitle}>
            {/* While a large table is read, how far that has got is in the count's place. */}
            {indexed.building ? (
              <>
                <html.span>
                  {readingText(indexed.building)}
                </html.span>
                <html.div style={styles.readTrack}>
                  <html.div style={[styles.readDone, styles.readWidth(indexed.building.total > 0 ? indexed.building.done / indexed.building.total : 0)]} />
                </html.div>
              </>
            ) : (
              // A search of a large table takes a moment: the count waits for its rows.
              <html.span>{indexed.stale && state.search.trim().length > 0 ? "Searching…" : summary.count}</html.span>
            )}
            {/* Nothing to say of its rows until they're read. */}
            {!indexed.building && (
              <>
                <html.span>·</html.span>
                {/* Green when its rows fit, red when they don't; not yet known, as the row count is. */}
                <Hinted hint={summary.validityHint} style={summary.standing === "valid" ? styles.validityOk : summary.standing === "invalid" ? styles.validityBad : undefined}>
                  {summary.validity}
                </Hinted>
              </>
            )}
            {summary.schemaChanged && (
              <>
                <html.span>·</html.span>
                {/* D22: schema-version is a "the schema changed" signal, not a format version. */}
                <Hinted hint={summary.schemaChangedHint} style={styles.schemaBumpBadge}>
                  {summary.schemaChangedLabel}
                </Hinted>
              </>
            )}
            {/* Its index couldn't be made: said here, on the table, not as an alert. */}
            {summary.held && (
              <>
                <html.span>·</html.span>
                <Hinted hint={summary.held.hint} style={styles.schemaBumpBadge}>
                  {summary.held.label}
                </Hinted>
              </>
            )}
          </html.div>
        </html.div>
        <TableNaming state={state} dispatch={dispatch} />
        {state.settingsOpen && (
          <ViewSettings
            key={view.id}
            view={shownView}
            schema={table.schema}
            // Turning a Sheet view into anything else asks first (D41): the reducer's question.
            onChange={(patch) => dispatch({ type: "updateView", patch })}
            onAddField={(field) => dispatch({ type: "addField", field })}
            onArrange={(patch) => dispatch({ type: "arrange", patch })}
            personal={derived.arranged}
            onSaveForEveryone={() => dispatch({ type: "saveForEveryone" })}
            onReset={() => dispatch({ type: "resetArrangement" })}
            sheetReaders={sheetReaders(state.tables, state.active, view)}
            answersIn={formTables(state, dispatch)}
            onDelete={table.views.length > 1 ? () => dispatch({ type: "deleteView" }) : undefined}
            onClose={() => dispatch({ type: "settings", open: false })}
            onCancel={() => dispatch({ type: "settings", open: false, revert: true })}
          />
        )}
        {indexed.lost ? (
          <html.div style={styles.indexedNote}>
            {indexed.lost === "elsewhere"
              ? "This table is open in another tab, which holds this browser's storage for it. Use it there, or close that tab and reload this page."
              : "This table's rows are no longer in this browser's storage. Open its .table file again to bring them back."}
          </html.div>
        ) : table.indexed && view.layout !== "table" && view.layout !== "form" ? (
          <html.div style={styles.indexedNote}>
            This layout isn't shown for a table this large yet. Change the view's layout to Table in its settings.
          </html.div>
        ) : table.indexed && !indexed.source && !indexed.reading ? null : (
          // A large table shows its rows at once, as its file has them, and as many as
          // have been read so far, while it is read into its index (LARGE-TABLES-PLAN,
          // decision 1): to scroll through and look at. The view's own order, filters and
          // groups, search and editing come with the index. One table view for both, so
          // where you had scrolled to is where you still are when the reading is done.
          <>
            {reading && <html.div style={styles.indexedNote}>{ingestingText(shownView)}</html.div>}
            {renderView(
              reading ? asStored(shownView) : shownView,
              reading ? NO_ROWS : visibleRows,
              table.schema,
              reading ? undefined : table.bodies,
              reading
                ? {
                    source: reading,
                    relatedTables: relatedTables(tables, bundleOf(activeTablePath)),
                    onOpenRelation: () => {},
                    allRows: NO_ROWS,
                    tableKey: tableNameOf(activeTablePath),
                  }
                : {
                    ...callbacks,
                    ...(reviewing ? {} : { onAttachFile }),
                    // The bundle's tables by name, so lookups and rollups reach the ones
                    // they name (D36), within this bundle (D37).
                    relatedTables: relatedTables(tables, bundleOf(activeTablePath)),
                    allRows: table.rows,
                    cells: table.cells,
                    tableKey: tableNameOf(activeTablePath),
                    sheet,
                    onInsertRow: isSheet(view) && canInsertAt(view) && !reviewing ? editing.onInsertRow : undefined,
                    onPlace: (p) => dispatch({ type: "place", place: { rowId: p.rowId, field: p.field } }),
                    restorePlace: state.restoring ? { place: state.restoring.place, n: state.restoring.n } : null,
                    onPlaceMeasure,
                    ...(table.indexed
                      ? {
                          source: indexed.source,
                          // Removing a choice takes it out of every row that holds it, which the index can't yet do in place.
                          onRemoveEnumValue: undefined,
                          onDeleteField: undefined,
                        }
                      : {}),
                  },
            )}
          </>
        )}
        </>
        )}
      </html.div>
      {viewing && viewingShown && (
        <AttachmentViewer
          name={viewing.name}
          {...("image" in viewingShown ? { image: viewingShown.image } : { note: viewingShown.note })}
          onReplace={() => {
            setViewing(null);
            chooseAttachment(viewing.tableKey, viewing.rowId, viewing.field, viewing.name);
          }}
          onRemove={() => {
            setViewing(null);
            touchAttached(viewing.tableKey, viewing.name);
            // Emptied as Delete empties a cell; the file stays while the table is open, so undo brings it back.
            dispatch({ type: "updateRow", rowId: viewing.rowId, field: viewing.field, value: undefined });
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {state.openPage && (
        <BodyEditor
          key={`${state.active}/${state.openPage}`}
          rowId={state.openPage}
          rowTitle={rowTitleFor(table, state.openPage)}
          content={table.bodies?.[state.openPage] ?? ""}
          onSave={(content) => dispatch({ type: "updateBody", rowId: state.openPage!, content, table: state.active })}
          onClose={() => dispatch({ type: "openPage", rowId: null })}
        />
      )}
      <UndoToastView toast={toast} over="window" above={narrow ? 56 : 0} />
    </html.div>
    </AttachmentsProvider>
    </DisplaySettingsProvider>
  );
}

interface ViewCallbacks {
  onDeleteRows?: (rowIds: string[]) => void;
  onAddToTable?: (rowIds: string[]) => void;
  onSelectRows?: (rowIds: string[]) => void;
  /** For a table held in the index: what its table view reads its rows from. */
  source?: ViewRows;
  onUpdateRow?: (rowId: string, fieldName: string, value: unknown) => void;
  onUpdateField?: (fieldName: string, patch: Partial<Field>) => void;
  onRenameField?: (fieldName: string, to: string) => void;
  onAddEnumValue?: (fieldName: string, value: string) => void;
  onRemoveEnumValue?: (fieldName: string, value: string) => void;
  onDeleteField?: (fieldName: string) => void;
  /** Where you are in the table, for history (the cell selected), and putting it back. */
  onPlace?: (place: { rowId?: string; field?: string }) => void;
  restorePlace?: { place: { rowId?: string; field?: string }; n: number } | null;
  onPlaceMeasure?: (measure: PlaceMeasure | null) => void;
  onMoveField?: (fieldName: string, delta: -1 | 1) => void;
  onRestoreSchema?: (schema: TableSchema) => void;
  onAddField?: (field: Field, place?: { name: string; side: "before" | "after" }) => void;
  onAddRow?: () => string | void;
  onDeleteRow?: (rowId: string) => void;
  onOpenBody?: (rowId: string) => void;
  onUpdateView?: (patch: Partial<View>) => void;
  onAttachFile?: (rowId: string, fieldName: string, current?: string) => void;
  relatedTables: Record<string, ParsedTable>;
  onOpenRelation: (address: string) => void;
  /** Every row of the table, for formulas that read another row (D34). */
  allRows: Row[];
  cells?: import("@workspace.sh/table-core").CellFormula[];
  onSetCellFormula?: (rowId: string, field: string, expr: string | null) => void;
  onSetIteration?: (iteration: { max: number; change: number } | null) => void;
  onAskMerge?: (rowId: string, field: string) => void;
  onUnmerge?: (rowId: string, field: string) => void;
  onAskCellNote?: (rowId: string, field: string, note?: string) => void;
  /** This table's key among `relatedTables`. */
  tableKey: string;
  sheet?: { order: string[]; position: Map<string, number>; sheets: import("@workspace.sh/table-core").SheetRef[] };
  onInsertRow?: (anchor: string, where: "above" | "below") => void;
}

function renderView(
  view: View,
  rows: Row[],
  schema: TableSchema,
  bodies: Record<string, string> | undefined,
  cb: ViewCallbacks,
) {
  const common = {
    relatedTables: cb.relatedTables,
    onOpenRelation: cb.onOpenRelation,
  };
  // A card's menu has what its row's has in a table.
  const cards = {
    ...common,
    onDeleteRow: cb.onDeleteRow,
    onUpdateView: cb.onUpdateView,
    onAddToTable: cb.onAddToTable,
  };
  switch (view.layout) {
    case "board":
      return (
        <BoardView
          view={view}
          rows={rows}
          schema={schema}
          bodies={bodies}
          onAddRow={cb.onAddRow}
          onUpdateRow={cb.onUpdateRow}
          onOpenBody={cb.onOpenBody}
          {...cards}
        />
      );
    case "gallery":
      return (
        <GalleryView
          view={view}
          rows={rows}
          schema={schema}
          bodies={bodies}
          onOpenBody={cb.onOpenBody}
          onAddRow={cb.onAddRow}
          onAttachFile={cb.onAttachFile}
          {...cards}
        />
      );
    case "list":
      return (
        <ListView
          view={view}
          rows={rows}
          schema={schema}
          bodies={bodies}
          onAddRow={cb.onAddRow}
          onOpenBody={cb.onOpenBody}
          {...cards}
        />
      );
    case "calendar":
      return (
        <CalendarView
          view={view}
          rows={rows}
          schema={schema}
          bodies={bodies}
          onAddRow={cb.onAddRow}
          onUpdateRow={cb.onUpdateRow}
          onOpenBody={cb.onOpenBody}
          {...cards}
        />
      );
    case "chart":
      return <ChartView view={view} rows={rows} schema={schema} bodies={bodies} {...common} />;
    case "form":
      return (
        <FormView key={view.id} view={view} rows={rows} allRows={cb.allRows} {...(cb.source ? { source: cb.source } : {})} schema={schema} onAddRow={cb.onAddRow} onUpdateRow={cb.onUpdateRow} />
      );
    case "table":
    default:
      return (
        <TableView
          view={view}
          rows={rows}
          source={cb.source}
          schema={schema}
          bodies={bodies}
          onUpdateRow={cb.onUpdateRow}
          onAttachFile={cb.onAttachFile}
          cells={cb.cells}
          onSetCellFormula={cb.onSetCellFormula}
          onSetIteration={cb.onSetIteration}
          onAskMerge={cb.onAskMerge}
          onUnmerge={cb.onUnmerge}
          onAskCellNote={cb.onAskCellNote}
          onUpdateField={cb.onUpdateField}
          onRenameField={cb.onRenameField}
          onAddEnumValue={cb.onAddEnumValue}
          onRemoveEnumValue={cb.onRemoveEnumValue}
          onDeleteField={cb.onDeleteField}
          onPlace={cb.onPlace}
          restorePlace={cb.restorePlace}
          onPlaceMeasure={cb.onPlaceMeasure}
          onMoveField={cb.onMoveField}
          onRestoreSchema={cb.onRestoreSchema}
          onAddField={cb.onAddField}
          onAddRow={cb.onAddRow}
          onDeleteRow={cb.onDeleteRow}
          onDeleteRows={cb.onDeleteRows}
          onAddToTable={cb.onAddToTable}
          onSelectRows={cb.onSelectRows}
          onOpenBody={cb.onOpenBody}
          allRows={cb.allRows}
          tableKey={cb.tableKey}
          sheet={cb.sheet}
          onInsertRow={cb.onInsertRow}
          onUpdateView={cb.onUpdateView}
          {...common}
        />
      );
  }
}

/**
 * How much of the window the on-screen keyboard covers, from the visual
 * viewport. iOS Safari leaves a bar fixed to the foot of the page under
 * the keyboard while its search field is typed in; this lifts it clear.
 * 0 without a keyboard, or where there's no visual viewport.
 */
function useKeyboardInset(on: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!on || !vv) return;
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setInset(0);
    };
  }, [on]);
  return inset;
}
