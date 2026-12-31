// The React binding for table-app's reducer (docs/APP-STATE.md, step 4):
// useTableApp holds an app's state in tableApp and runs the effects every
// app wrote around it. It keeps the viewer's settings in the app's store,
// writes edited bundles a moment after the last edit, and gives the display
// settings with the direction the viewer's language reads (derive's own rule). React is a peer
// of this subpath only: the rest of table-app stays renderer-free.

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch } from "react";
import { alsoInRows, goneSince, newId, onlySoFar, onTableGone, openedNow, stampEdits, textDirection, type BundleMeta, type EditChange, type EditEvent, type ParsedTable, type TextDirection } from "@workspace.sh/table-core";
import { keepTyped, type DisplaySettings } from "@workspace.sh/table-ui/shared";

import { changesElsewhere, type ChangesElsewhere } from "./changesElsewhere.ts";
import { forViews, loadArrangements, saveArrangements } from "./arrangements.ts";
import { derive, initialAppState, tableApp, viewCallbacks, type AppAction, type AppState, type Derived, type ViewCallbacks } from "./appState.ts";
import { bundleOf, relatedTables, tableNameOf } from "./bundles.ts";
import { embedProblem, type EmbeddedTableFiles, type EmbedRead, type EmbedShown } from "./embed.ts";
import { editsCopied, heldFile, inTurnAt, noteWriting, settled, tellHeld, writesUnderWay } from "./heldFiles.ts";
import { savingChanges, type EditLogState } from "./editLog.ts";
import { isGone, type Library, type SavingEvents } from "./library.ts";
import { displayFor, saveDisplay, viewerLocale, withViewerLocale } from "./displaySettings.ts";
import type { KeyValueStore } from "./savedTables.ts";
import { saveSidebarPrefs } from "./sidebarPrefs.ts";
import { whyNot } from "./whyNot.ts";

/** Where an app keeps what the reducer holds. */
export interface TableAppAdapter {
  /** Where the viewer's sidebar, arrangements and display settings are kept; null keeps them only while the app runs. */
  store: KeyValueStore | null;
  /**
   * Write the bundles edited (AppWrite), as `tables` and `metas` hold them. Resolves
   * once they're written; `false` when the app held the write back (a
   * reset under way), so they stay to write. A rejection is shown as
   * `saving`'s failure, and they stay to write. A bundle given that
   * `metas` doesn't hold was closed: what the app kept of it goes.
   * `closed`: every bundle closed here, for the app to keep with its
   * saved tables (`Saved.closed`).
   */
  write: (asked: AppWrite) => Promise<void | false>;
  /** How long after the last edit to write. 0 (the default) writes as soon as the edit shows. */
  delayMs?: number;
  /**
   * Append these events to a table's `history/` (SPEC section 14),
   * by its `bundle/table` key. Given by an app that writes history, which
   * also starts its state with `writesHistory`. `false` when it couldn't
   * (the table has nowhere on disk yet), so they stay to write; so does a
   * rejection, which is shown as `saving`'s failure. An event that couldn't
   * be written comes again as it was, with the id and time it had, and may
   * have got there the first time: one already in the file isn't added.
   */
  appendHistory?: (key: string, events: EditEvent[]) => Promise<void | false>;
  /** Who is editing, for each event's `by`. Left out when the app has no name for them. */
  editor?: string;
  /** How long a page being typed in is still before its changes are said as one event. 60 s, as the spec suggests. */
  pageStillMs?: number;
}

/** An app's write, whole, as each bundle's is (BundleWrite): an app gives `writeLibraryBundle` its `saving`, or the types refuse it. */
export interface AppWrite {
  /** The bundles edited. */
  readonly bundles: string[];
  readonly tables: Record<string, ParsedTable>;
  readonly metas: Record<string, BundleMeta>;
  readonly closed: string[];
  readonly saving: SavingEvents;
}

/** A page's stretch of typing is over once it has been still this long (SPEC section 14, coalescing). */
export const PAGE_STILL_MS = 60_000;

/** Each change's event, made once: tried again, it's the same event. */
const events = new WeakMap<EditChange, EditEvent>();

/** The events of these changes: each given its id and time the first time it's asked for, which is as it's edited (useTableApp). */
export function eventsOf(changes: readonly EditChange[], editor?: string): EditEvent[] {
  return changes.map((change) => {
    const made = events.get(change) ?? stampEdits([change], editor ? { by: editor } : {})[0]!;
    events.set(change, made);
    return made;
  });
}

/** What a write of these tables' files is to say of the edits it gives them. */
export function savingEvents(state: Partial<Pick<AppState, "editLog">> & Pick<AppState, "tables">, bundles: readonly string[], editor?: string): SavingEvents {
  const out: SavingEvents = {};
  const { editLog } = state;
  if (!editLog?.on) return out;
  for (const key of new Set([...Object.keys(editLog.unsaved), ...Object.keys(editLog.pages)])) {
    if (!bundles.includes(bundleOf(key))) continue;
    const { edits, typed } = savingChanges(editLog, key, state.tables[key]);
    const soFar = eventsOf(typed, editor);
    onlySoFar(soFar);
    const events = [...eventsOf(edits, editor), ...soFar];
    if (events.length > 0) out[key] = events;
  }
  return out;
}

/**
 * Append what was edited to each table's history, and say it's written.
 * `sent` is this app's own note of the last change handed over for each
 * table: a second call before the state has heard of the first doesn't
 * write the same changes twice. True when nothing is left to write.
 * `onFailed` hears why, when something couldn't be.
 */
export async function writeHistoryNow(
  state: Pick<AppState, "editLog">,
  adapter: Pick<TableAppAdapter, "appendHistory" | "editor">,
  dispatch: (action: AppAction) => void,
  sent: Map<string, EditChange>,
  onFailed: (error: unknown) => void = () => {},
): Promise<boolean> {
  if (!adapter.appendHistory) return true;
  let all = true;
  for (const [key, pending] of Object.entries(state.editLog.pending)) {
    const last = sent.get(key);
    const changes = pending.slice(last ? pending.indexOf(last) + 1 : 0);
    if (changes.length === 0) continue;
    try {
      const done = await adapter.appendHistory(key, eventsOf(changes, adapter.editor));
      if (done === false) {
        all = false;
        continue;
      }
      sent.set(key, changes.at(-1)!);
      // These only: the ones before them were said when they were written, and go first.
      dispatch({ type: "editsWritten", key, count: changes.length });
    } catch (error) {
      all = false;
      onFailed(error);
    }
  }
  return all;
}

/** Where the files stand: written, being written, or not written and why. */
export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  /** `changedElsewhere`: the single file that changed since it was opened, so wasn't saved over (ChangedElsewhere). */
  | { kind: "failed"; message: string; changedElsewhere?: string };

/** What a write reads of the state. */
type Writable = Pick<AppState, "dirty" | "tables" | "bundles"> & Partial<Pick<AppState, "closed" | "editLog">>;

/**
 * Write what's dirty now, and say it's written: true when it's all
 * written (or nothing was dirty), false when the app held it back or it
 * failed, and it stays to write. Plain, as scheduleWrite is.
 */
export async function writeNow(
  state: Writable,
  adapter: Pick<TableAppAdapter, "write" | "editor">,
  dispatch: (action: AppAction) => void,
  onSaving: (saving: SaveState) => void,
): Promise<boolean> {
  // Nothing to write: whatever failed before has been dealt with.
  if (state.dirty.length === 0) {
    onSaving({ kind: "saved" });
    return true;
  }
  const { dirty: which, tables, bundles } = state;
  onSaving({ kind: "saving" });
  try {
    const done = await adapter.write({ bundles: which, tables, metas: bundles, closed: state.closed ?? [], saving: savingEvents(state, which, adapter.editor) });
    // `tables` as written: a bundle edited again meanwhile stays to write.
    if (done !== false) dispatch({ type: "written", bundles: which, tables, ...(state.editLog ? { unsaved: state.editLog.unsaved } : {}) });
    onSaving({ kind: "saved" });
    return done !== false;
  } catch (error) {
    const elsewhere = error instanceof Error && error.name === "ChangedElsewhere" ? (error as Error & { target: string }).target : undefined;
    onSaving({ kind: "failed", message: whyNot(error), ...(elsewhere ? { changedElsewhere: elsewhere } : {}) });
    return false;
  }
}

/**
 * `write`, one at a time and in the order asked: an edit made while a save is
 * under way is saved after it. Two at once write the same files, so one can
 * fail, or the older can finish last and leave the newer edit off the disk.
 * One that fails doesn't stop the next.
 */
export function oneAtATime(write: TableAppAdapter["write"]): TableAppAdapter["write"] {
  let last: Promise<unknown> = Promise.resolve();
  return (asked) => {
    const done = last.then(() => write(asked));
    last = done.catch(() => {});
    return done;
  };
}

/**
 * Write what's dirty `delayMs` after now, then say it's written. Returns
 * what cancels it, for an edit that comes first. Plain, so it's tested
 * without a renderer; useTableApp runs it after every edit.
 */
export function scheduleWrite(
  state: Writable,
  adapter: Pick<TableAppAdapter, "write" | "delayMs" | "editor">,
  dispatch: (action: AppAction) => void,
  onSaving: (saving: SaveState) => void,
): () => void {
  if (state.dirty.length === 0) return () => {};
  const timer = setTimeout(() => void writeNow(state, adapter, dispatch, onSaving), adapter.delayMs ?? 0);
  return () => clearTimeout(timer);
}

/**
 * Everything still to write, written now: the bundles edited, and what
 * was edited for each table's history, with a page still being typed in
 * said first (the app may be about to close). True once it's all written.
 */
export async function flushNow(
  state: AppState,
  adapter: Pick<TableAppAdapter, "write" | "appendHistory" | "editor">,
  dispatch: (action: AppAction) => void,
  onSaving: (saving: SaveState) => void,
  sent: Map<string, EditChange>,
  onHistoryFailed?: (error: unknown) => void,
): Promise<boolean> {
  const settled = tableApp(state, { type: "pagesSettled" });
  if (settled !== state) dispatch({ type: "pagesSettled" });
  // A bundle with an edit still to be made in a large table's index is one to write: writing it makes that first.
  const dirty = [...new Set([...state.dirty, ...state.indexWork.map((w) => bundleOf(w.key))])];
  const written = await writeNow(dirty.length === state.dirty.length ? state : { ...state, dirty }, adapter, dispatch, onSaving);
  const logged = await writeHistoryNow(settled, adapter, dispatch, sent, onHistoryFailed);
  return written && logged;
}

export interface TableApp {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  /** The display settings, with the direction the viewer's language reads (D40): what DisplaySettingsProvider takes. */
  display: DisplaySettings & { direction: TextDirection };
  saving: SaveState;
  /**
   * Write what's dirty now, without waiting for the delay: before the app
   * closes, or to try a failed write again. Resolves true once it's all
   * written.
   */
  flush: () => Promise<boolean>;
  /**
   * The app, or its window, has left the front (`false`) or come back to it.
   * Leaving may be the last it hears before it's ended, so what's left is
   * written at once: an edit still waiting out the delay, and what a page
   * being typed in has to say to history. Come back, what couldn't be
   * written is tried again. Trying again is quiet: `saving` changes only
   * once it's written, or fails for another reason. Resolves when done.
   */
  front: (active: boolean) => Promise<void>;
  /** A bundle's edits that weren't saved are in a copy now: there is nothing of it left to write, or to say. */
  inCopy: (bundle: string) => void;
}

const latestStates = new WeakMap<object, () => AppState>();

/** The state behind useTableApp's `dispatch`, with everything dispatched so far, drawn or not: what's typed is saved as its editor goes, and nothing is drawn after that. Undefined for another dispatch. */
export const stateNow = (dispatch: object): AppState | undefined => latestStates.get(dispatch)?.();

/**
 * An app's state in table-app's reducer, from `init` (initialAppState and
 * whatever the app lays over it), with the effects every app runs.
 * `locale` is the platform's own (the browser's, the system's), for the
 * direction when the viewer hasn't chosen a language. What to draw is
 * derive's, which each app calls with its own options.
 */
export function useTableApp(init: () => AppState, adapter: TableAppAdapter, locale?: string): TableApp {
  const [state, setState] = useState(init);
  const { store } = adapter;
  // The latest adapter, so a write that fires later uses it.
  const latest = useRef(adapter);
  latest.current = adapter;
  const [write] = useState(() => oneAtATime((asked) => latest.current.write(asked)));
  const latestState = useRef(state);
  // Each action is applied to the latest state at once, and React is handed what it came to, so
  // what is still to write is known even when the view goes in the same moment as an edit (an
  // editor that commits as its document closes): React drops a gone view's last update, the flush
  // doesn't. Applied once, so an edit is one change, whose event has one id and time.
  const dispatch = useCallback((action: AppAction) => {
    const { pending: before, unsaved: unsavedBefore } = latestState.current.editLog;
    latestState.current = tableApp(latestState.current, action);
    const { pending } = latestState.current.editLog;
    if (pending !== before) for (const changes of Object.values(pending)) eventsOf(changes, latest.current.editor);
    // Those its own files are to have as well are waited for there, once its history has them (saving.ts in table-core).
    const { unsaved } = latestState.current.editLog;
    if (unsaved !== unsavedBefore) for (const changes of Object.values(unsaved)) alsoInRows(eventsOf(changes, latest.current.editor));
    setState(latestState.current);
  }, []);

  latestStates.set(dispatch, () => latestState.current);

  // This viewer's own settings, kept as they change. Arrangements only of views that still exist.
  useEffect(() => saveSidebarPrefs(store, state.sidebar), [store, state.sidebar]);
  useEffect(() => saveArrangements(store, forViews(state.arrangements, state.tables)), [store, state.arrangements, state.tables]);
  useEffect(() => saveDisplay(store, state.display), [store, state.display]);

  // Edited bundles, written a moment after the last edit.
  const [bundlesSaving, setSaving] = useState<SaveState>({ kind: "saved" });
  useEffect(
    () => scheduleWrite(state, { write, delayMs: adapter.delayMs, ...(adapter.editor ? { editor: adapter.editor } : {}) }, dispatch, setSaving),
    // The state's parts a write reads; a new edit reschedules it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.dirty, state.tables, state.bundles, adapter.delayMs],
  );

  // What was edited, appended to each table's history a moment after: one write at a time, in order.
  const sent = useRef(new Map<string, EditChange>());
  const historyWrites = useRef<Promise<boolean>>(Promise.resolve(true));
  // Why the last write of it failed: said as a table that couldn't be saved is.
  const [historyFailed, setHistoryFailed] = useState<string | null>(null);
  const said = useCallback((write: (failed: (error: unknown) => void) => Promise<boolean>) => {
    historyWrites.current = historyWrites.current.then(async () => {
      let message: string | null = null;
      const written = await write((error) => (message = whyNot(error)));
      setHistoryFailed(message);
      return written;
    });
    return historyWrites.current;
  }, []);
  const writeHistory = useCallback((from: Pick<AppState, "editLog">) => said((failed) => writeHistoryNow(from, latest.current, dispatch, sent.current, failed)), []);
  useEffect(() => {
    if (!latest.current.appendHistory || Object.keys(state.editLog.pending).length === 0) return;
    const timer = setTimeout(() => void writeHistory(latestState.current), adapter.delayMs ?? 0);
    return () => clearTimeout(timer);
  }, [state.editLog.pending, adapter.delayMs, writeHistory]);
  // A page typed in and then left still: its changes are said as one event.
  useEffect(() => {
    if (Object.keys(state.editLog.pages).length === 0) return;
    const timer = setTimeout(() => dispatch({ type: "pagesSettled" }), adapter.pageStillMs ?? PAGE_STILL_MS);
    return () => clearTimeout(timer);
    // Each save of the page (a new `tables`) starts the wait again.
  }, [state.editLog.pages, state.tables, adapter.pageStillMs]);

  const direction = textDirection(viewerLocale(state.display, locale));
  // Formulas in the syntax chosen for the table on screen.
  const display = useMemo(() => ({ ...displayFor(state.display, state.active), direction }), [state.display, state.active, direction]);
  const flush = useCallback(() => {
    // After any history write under way, so nothing is written twice or out of order.
    return said((failed) => flushNow(latestState.current, { ...latest.current, write }, dispatch, setSaving, sent.current, failed));
  }, []);
  // One object while it goes on failing for the same reason: an app that says a failure as it changes says it once.
  const historySaving = useMemo<SaveState | null>(() => (historyFailed === null ? null : { kind: "failed", message: historyFailed }), [historyFailed]);
  const saving = bundlesSaving.kind === "failed" ? bundlesSaving : (historySaving ?? bundlesSaving);
  const failing = useRef(false);
  failing.current = saving.kind === "failed" && !saving.changedElsewhere;
  const front = useCallback(async (active: boolean) => {
    // What's typed in a cell and not entered, too: this may be the last there is time for.
    if (!active) keepTyped();
    const { dirty, editLog, indexWork } = latestState.current;
    const left = dirty.length > 0 || indexWork.length > 0 || Object.keys(editLog.pending).length > 0 || Object.keys(editLog.pages).length > 0;
    if (!failing.current) {
      if (!active && left) await flush();
      return;
    }
    if (!active && !left) return;
    const quietly = (next: SaveState) => {
      if (next.kind !== "saving") setSaving((was) => (was.kind === "failed" && next.kind === "failed" && was.message === next.message ? was : next));
    };
    await said((failed) => flushNow(latestState.current, { ...latest.current, write }, dispatch, quietly, sent.current, failed));
  }, [flush]);
  useEffect(() => {
    fronts.add(front);
    return () => void fronts.delete(front);
  }, [front]);
  const inCopy = useCallback((bundle: string) => {
    dispatch({ type: "editsInCopy", bundle });
    if (latestState.current.dirty.length > 0) return;
    setSaving({ kind: "saved" });
    setHistoryFailed(null);
  }, []);
  return { state, dispatch, display, saving, flush, front, inCopy };
}

const fronts = new Set<(active: boolean) => Promise<void>>();

/**
 * The app is about to end, or its window to close: what's typed anywhere is
 * kept, and every table on screen written. Resolves once it's all in its
 * files, or couldn't be. Views that have gone are waited for by `settled`.
 */
export async function writeEverything(): Promise<void> {
  keepTyped();
  await Promise.all([...fronts].map((front) => front(false).catch(() => {})));
  await Promise.all(writesUnderWay().map(settled));
}

/** A table held for drawing inside something else: what a drop-in's views are given. */
export interface EmbeddedTable {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  /** Whether its edits are written: saving, saved, or failed (and kept, to write again). */
  saving: SaveState;
  /** Write what's dirty now: to try a failed write again. */
  flush: () => Promise<boolean>;
  /** The app or its window has left the front, or come back to it (TableApp's). */
  front: (active: boolean) => Promise<void>;
  derived: Derived;
  display: DisplaySettings & { direction: TextDirection };
  /** The table's name in its bundle: the views' `tableKey`. */
  tableName: string;
  /** Every table of its bundle by name: the views' `relatedTables`. */
  related: Record<string, ParsedTable>;
  /**
   * The views' callbacks, each an action on the state. Without following
   * a linked row: that would put another table here with no way back, and
   * where a link goes is for the document's app to say.
   */
  callbacks: Omit<ViewCallbacks, "onOpenRelation">;
}

/**
 * What is changed elsewhere in the files a document or a table draws, told by
 * the host through `listen`, for as long as it's on screen: given to its reader
 * (`EmbedReading.changes`), or to what was read (`heardFrom`).
 */
export function useChangesElsewhere(listen: (tell: ChangesElsewhere["tell"]) => () => void, placeOf?: (path: string) => string): ChangesElsewhere {
  const [changes] = useState(() => changesElsewhere(placeOf));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the host's one source of them
  useEffect(() => listen(changes.tell), []);
  return changes;
}

/**
 * A `.table` drawn inside something else (`./embed`), held as an app of
 * its own holds it: the same state and the same actions, so a cell edited
 * in a document is written to the file, goes to its history and can be
 * undone. What is still to write is written when the drop-in goes.
 * Mount it anew (a `key`) for another table or view. `store` keeps this
 * reader's own arrangement of each view (D4) from one opening to the next;
 * absent, it lasts while the table is open.
 */
/**
 * A store kept for one file: every key it is asked for is kept under the
 * file's path, so a reader's arrangements of one `projects.table` aren't
 * another's of the same name elsewhere.
 */
export function storeFor(store: KeyValueStore, path: string): KeyValueStore {
  const at = (key: string) => `${path}\u0000${key}`;
  return { getItem: (key) => store.getItem(at(key)), setItem: (key, value) => store.setItem(at(key), value), removeItem: (key) => store.removeItem(at(key)) };
}

/**
 * What was read of a `.table`, until the table is erased whole, here or on
 * another device: then that it was, in its place. A view of it goes, and what
 * it still had to write isn't written. `previewed`: what is drawn while
 * nothing has been read.
 */
export function useUntilErased(read: EmbedRead | null, previewed?: { path: string } | null): EmbedRead | null {
  // A preview is of the table as it was when it was given.
  const since = useMemo(openedNow, [previewed]);
  const path = read?.kind === "shown" ? (read.library.singleFiles?.[bundleOf(read.key)] ?? read.library.paths[bundleOf(read.key)] ?? bundleOf(read.key)) : read === null ? previewed?.path : undefined;
  const gone = useSyncExternalStore(onTableGone, () => (read?.kind === "shown" ? isGone(read.library, bundleOf(read.key)) : goneSince(since, path)));
  if (!gone || path === undefined) return read;
  return embedProblem(`“${path.replace(/\/+$/, "").split("/").pop()!.replace(/\.table$/i, "")}” was erased.`);
}

/** How an app of its own (TableAppAdapter) writes a file read for drawing in place: what useEmbeddedTable writes by. `elsewhere`: what was told of the file since a state to write was drawn. */
export function embeddedAdapter(library: Library, files: EmbeddedTableFiles, elsewhere = new ToldSince()): Pick<TableAppAdapter, "write" | "appendHistory"> {
  const { appendHistory } = files;
  return {
    write: async ({ bundles, tables, metas, saving }) => {
      await Promise.all(
        bundles.map((bundle) => {
          // Erased whole since it was read: nothing of it is written, whatever the host does after a write.
          if (isGone(library, bundle)) return;
          // After a sync's write under way, with what that told: these tables may have been drawn before it. Or not at all, erased by it.
          const paths = heldPaths(library, bundle);
          const written = async () => {
            if (isGone(library, bundle)) return;
            const [now, metasNow] = elsewhere.with(bundle, tables, metas);
            await files.write({ library, tables: now, metas: metasNow, bundle, saving });
          };
          const write = paths.length === 0 ? written() : inTurnAt(paths.at(-1)!, written);
          // Another view reading this file now waits for it.
          for (const path of paths) noteWriting(path, write);
          return write;
        }),
      );
    },
    ...(appendHistory ? { appendHistory: (key, events) => (isGone(library, bundleOf(key)) ? Promise.resolve() : appendHistory(library, key, events)) } : {}),
  };
}

export function useEmbeddedTable(shown: EmbedShown, files: EmbeddedTableFiles, locale?: string, store: KeyValueStore | null = null): EmbeddedTable {
  const { library } = shown;
  const elsewhere = useRef(new ToldSince());
  const { state, dispatch, display: own, flush, front, saving, inCopy } = useTableApp(
    () =>
      initialAppState({
        tables: library.tables,
        bundles: library.bundles,
        opened: library.paths,
        start: { tablePath: shown.key, ...(shown.viewId ? { viewId: shown.viewId } : {}) },
        writesHistory: !!files.appendHistory,
        // This reader's own sorts, filters and groupings of each view (D4), as kept from before.
        ...(store ? { stored: { arrangements: loadArrangements(store) } } : {}),
      }),
    {
      store,
      ...embeddedAdapter(library, files, elsewhere.current),
    },
    locale,
  );
  elsewhere.current.drawn(state);
  const flushing = useRef(flush);
  flushing.current = flush;
  useEffect(
    () => () => {
      const written = flushing.current();
      for (const bundle of Object.keys(library.paths)) for (const path of heldPaths(library, bundle)) noteWriting(path, written);
    },
    // Once, as it goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The same file held by other views (heldFiles): kept in step with them. A table this view
  // changed is told to them; one they changed is taken as it is, and not told back.
  const self = useRef({});
  const taken = useRef(new WeakSet<ParsedTable>());
  const latestTables = useRef(state.tables);
  latestTables.current = state.tables;
  useEffect(() => {
    const stops = Object.entries(library.paths).map(([bundle, path]) =>
      heldFile(path, (name, table, from) => {
        const key = `${bundle}/${name}`;
        if (from === self.current || !latestTables.current[key] || latestTables.current[key] === table) return;
        taken.current.add(table);
        dispatch({ type: "reloaded", key, table });
      }),
    );
    return () => stops.forEach((stop) => stop());
    // The file's paths don't change while it is held.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const before = useRef(state.tables);
  useEffect(() => {
    const was = before.current;
    before.current = state.tables;
    for (const [key, table] of Object.entries(state.tables)) {
      if (was[key] === table || taken.current.has(table) || table.indexed) continue;
      for (const path of heldPaths(library, bundleOf(key))) tellHeld(path, tableNameOf(key), table, self.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tables]);

  // Edits its file couldn't be given, kept in a copy beside it, whoever asked for that.
  useEffect(() => {
    const stops = Object.entries(library.paths).map(([bundle, path]) => editsCopied(path, () => inCopy(bundle)));
    return () => stops.forEach((stop) => stop());
    // The file's paths don't change while it is held.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What is changed elsewhere in the file, and in those its relations name, from when it began to be read: applied where the table stands.
  useEffect(() => {
    const { asOf } = shown;
    if (!asOf) return;
    const stops = Object.keys(library.paths).map((bundle) => {
      const path = (bundle === bundleOf(shown.key) ? asOf.path : undefined) ?? library.singleFiles?.[bundle] ?? library.paths[bundle]!;
      return asOf.changes.hear(path, asOf.n, (changes, at) => dispatch(elsewhere.current.hear({ type: "changesApplied", bundle, changes, ...(at === undefined ? {} : { at }) })));
    });
    return () => stops.forEach((stop) => stop());
    // One reading of it, for as long as it's held.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const derived = derive(useSearchBehind(state), { locale, newTableIn: "none" });
  // The reader's language, as the document's app gives it, formats the cells' dates and numbers too (#830).
  const display = useMemo(() => withViewerLocale(own, locale), [own, locale]);
  const related = useMemo(() => relatedTables(state.tables, bundleOf(state.active)), [state.tables, state.active]);
  const { onOpenRelation: _follow, ...callbacks } = viewCallbacks(state, dispatch, newId);
  return { state, dispatch, saving, flush, front, derived, display, tableName: tableNameOf(state.active), related, callbacks };
}

/**
 * The state with its search a step behind what's typed, for drawing the
 * view. What's typed shows at once in the search field, and the view's
 * rows, filtered again for each keystroke, follow when there's time: on a
 * table of thousands of rows the filtering held the keyboard, and the
 * field lost keys. The search field itself reads `state.search`.
 */
export function useSearchBehind(state: AppState): AppState {
  const search = useDeferredValue(state.search);
  return useMemo(() => (search === state.search ? state : { ...state, search }), [state, search]);
}

export { useIndexedTables, type IndexedTables, type IndexedTablesDatabase } from "./useIndexedTables.ts";
export { useFolderHistories, type FolderHistories } from "./useFolderHistories.ts";
export { DEPARTED_TOAST_MS, useDepartedToast, type DepartedToast } from "./useDepartedToast.ts";

/** What was told of a file's changes since the state being written was drawn: a write of that has them too, or it would take them back. */
class ToldSince {
  private heard: Extract<AppAction, { type: "changesApplied" }>[] = [];
  private n = 0;
  private state: AppState | undefined;
  /** The last set each state's tables have. */
  private readonly has = new WeakMap<AppState["tables"], number>();

  drawn(state: AppState): void {
    this.state = state;
    this.has.set(state.tables, state.told ?? 0);
  }

  hear(action: Extract<AppAction, { type: "changesApplied" }>): AppAction {
    // What's drawn has the older ones, and a write asked before that was drawn isn't still waiting.
    if (this.heard.length > KEPT) this.heard = this.heard.filter((h) => h.told! > (this.state?.told ?? 0));
    const told = { ...action, told: ++this.n, when: performance.now() };
    this.heard.push(told);
    return told;
  }

  with(bundle: string, tables: AppState["tables"], bundles: AppState["bundles"]): [AppState["tables"], AppState["bundles"]] {
    const has = this.has.get(tables);
    const since = has === undefined || !this.state ? [] : this.heard.filter((h) => h.told! > has && h.bundle === bundle);
    if (since.length === 0) return [tables, bundles];
    const now = since.reduce<AppState>((s, h) => tableApp(s, h), { ...this.state!, tables, bundles });
    return [now.tables, now.bundles];
  }
}
/** Sets kept for a write asked before they were drawn. */
const KEPT = 200;

/**
 * Where other views know a bundle by: its folder, and a single file's own
 * path too, which is what an embed drawn from its preview holds (it reads the
 * file where it is, not its working folder).
 */
function heldPaths(library: Library, bundle: string): string[] {
  const folder = library.paths[bundle];
  const file = library.singleFiles?.[bundle];
  return [...(folder === undefined ? [] : [folder]), ...(file === undefined || file === folder ? [] : [file])];
}
