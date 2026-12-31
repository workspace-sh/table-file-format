// Tables held in their bundle's index (SPEC section 8): the screen's side of
// it, for every app. The screen never holds such a table's rows: the view on
// screen reads a window of them from the index, queued edits are made in it,
// and a save writes them back to the rows file beside it.
//
// What differs between the apps is only where a bundle's database comes from
// (`openIndexDatabase`): on iOS and the Mac the device's index host
// (indexHost.ts, given each platform's files and SQLite); on the web a worker
// over OPFS (apps/web/src/sqlite/client.ts); on Linux and in a document a
// worker over node:sqlite, beside the bundle's own folder
// (packages/gtk/src/indexed/useIndexedTables.ts adapts it).

import { isEditable, type AppAction, type AppState, type IndexNews, type IndexWork } from "./appState.ts";
import { bundleOf, tableNameOf } from "./bundles.ts";
import { stateNow } from "./react.ts";
import { FILES_CHANGED, NOT_TAKEN_IN, remoteChanges, remoteEdits, remoteViewRows, type RemoteViewRows } from "./remoteRows.ts";
import { fieldChanges, type IndexCheck, type ParsedTable, type Row, type TableSchema, type View, type ViewRows } from "@workspace.sh/table-core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IndexDatabase } from "./indexHost.ts";
import { changedRow, heldText, withHeld, type HeldRows, type RowChange } from "./indexed.ts";

/**
 * A bundle's index, as this hook asks of it: the device's IndexDatabase,
 * the web's WebDatabase, or Linux's node:sqlite host behind an adapter.
 */
export interface IndexedTablesDatabase extends Omit<IndexDatabase, "heldRows" | "checked" | "check"> {
  /** Its rows as checked (IndexDatabase.checked): where the platform checks them. */
  checked?: IndexDatabase["checked"];
  /** Check its rows (IndexDatabase.check), where the platform does. */
  check?: IndexDatabase["check"];
  /**
   * Every row of a table whose index can't be made, read into memory: for
   * holding it there instead. Null when there's nothing to read it from
   * (its archive no longer held); throws when what there is can't be read.
   */
  heldRows(name: string): HeldRows | null | Promise<HeldRows | null>;
  /**
   * The head of a table's rows as stored, with their formulas worked out:
   * shown while its index is made. Only where nothing else gives them
   * (`hold`): Linux reads them from the table's own file.
   */
  firstRows?(name: string, schema: TableSchema): Promise<Row[]>;
  /**
   * Its index is of the file itself, which a change made elsewhere is in
   * before it's told (Linux): one that can't be taken in where it is, the
   * index is made again from there. Absent, it's of a folder of the app's own
   * (iOS, the Mac), which hasn't it until the rows are next saved.
   */
  ofTheFile?: true;
  /** Where its storage is, when the platform can say: "elsewhere" when another window of the app holds it (the web's OPFS). */
  storage?(): Promise<string>;
}

export interface IndexedTables<D extends IndexedTablesDatabase = IndexedTablesDatabase> {
  /** The table on screen is held in the index, and it's being read into it: how far along. */
  building: { done: number; total: number } | null;
  /**
   * While it's read: its rows as stored, as many as are in so far, to show
   * and scroll through meanwhile. They grow as the reading goes on.
   */
  reading: ViewRows | undefined;
  /** The view on screen's rows, once read; undefined for a table in memory, or while they're on their way. */
  source: ViewRows | undefined;
  /** The rows on screen are from before the last change to the view or the search: the new ones are on their way. */
  stale: boolean;
  /**
   * The table on screen was held in the index, and can't be read here: this
   * device no longer has it ("gone"), or another window of the app holds its
   * storage ("elsewhere", on the web).
   */
  lost: "gone" | "elsewhere" | null;
  /** Whether the table on screen can be edited yet: its rows read, into memory or into its index (isEditable). */
  editable: boolean;
  /**
   * A bundle just read from an archive: its large tables' first rows by
   * `bundle/table` key, and, where it was read straight into one, the
   * database each bundle's index is in.
   */
  hold(first: Record<string, Row[]>, databases?: Record<string, D>): void;
  /** A bundle's database, as `openIndexDatabase` gave it (the web asks it for timings). */
  databaseOf(bundle: string): Promise<D>;
  /** Every row of an indexed table, in file order: for what needs the whole table at once, like an archive. */
  everyRow(key: string, table: ParsedTable): Promise<Row[]>;
  /**
   * After the rest is saved: the indexed tables' rows, to the files kept beside their indexes.
   * `later`: a save of rows alone (no field changed) waits for `flush`, so the host decides
   * when (leaving the file, the app going to the background). A field's change is saved at once.
   * Says whether anything waits.
   */
  save(tables: Record<string, ParsedTable>, later?: boolean): Promise<boolean>;
  /** Save what waits (the rows of `save(…, true)`). */
  flush(): Promise<void>;
  /**
   * What the bundle's single file was as of the last change made elsewhere
   * that its folder holds (ChangesElsewhere.tell's `at`): a pack of the folder
   * over that file loses nothing. Said once: undefined when there's been none
   * since it was last asked.
   */
  takenAt(bundle: string): string | undefined;
  /** A file closed: its database is let go of (closed, with `closeUnheld`), so its folder is no longer held open. */
  closeBundle(bundle: string): Promise<void>;
}

/** Rows a build puts in at a time: the last of them may not be in yet when its count is told. */
const BUILD_BATCH = 5000;

/** How long after a table is ready its search index is started: the view's first rows come first. */
const SEARCH_AFTER_MS = 1500;

/** How long a save whose files were written by something else waits to be told what it was, before the index is made again. */
const NEWS_WAIT_MS = 500;

/** Said where a table isn't saved over a change its index hasn't. */
const notWritten = (table: string) => `“${table}” was changed somewhere else, and that couldn't be read in here, so it wasn't saved over. Your edits are kept, and saved once it can be.`;

/** The pages changes to rows change: what each reads now, null for none. */
const pagesIn = (changes: readonly RowChange[]) =>
  Object.fromEntries(changes.flatMap((c): [string, string | null][] => (c.op === "page" ? [[c.row, c.to ?? null]] : c.op === "delete" || (c.op === "erase" && c.erasure.field === undefined) ? [[changedRow(c), null]] : c.op === "insert" && c.page !== undefined ? [[c.row, c.page]] : [])));

/** What of a schema an index is made for: its fields' names and types, and their formulas, whose results it holds. */
const indexedFor = (schema: TableSchema) => JSON.stringify(schema.fields.map((f) => [f.name, f.type, f.computed ?? null]));

export function useIndexedTables<D extends IndexedTablesDatabase = IndexedTablesDatabase>(input: {
  state: AppState;
  dispatch: (action: AppAction) => void;
  /** The view on screen as shown (arranged). */
  view: View;
  tell: (heading: string, body?: string) => void;
  /**
   * A bundle's database, or one on its way (the web's worker). Undefined while
   * there's none to be had yet (Linux: the bundle has no folder yet): asked
   * again as the tables change.
   */
  openIndexDatabase: (bundle: string) => D | Promise<D> | undefined;
  /**
   * Close a bundle's database once none of its tables is held, and every one
   * when the screen goes. Off on a device, whose index host keeps them for
   * the next time the file is opened.
   */
  closeUnheld?: boolean;
  /** Whether a bundle was erased whole since it was read (`isGone`): its rows are written nowhere. */
  isGone?: (bundle: string) => boolean;
  /**
   * Read the file again: something changed elsewhere can't be taken into a
   * large table's index where it stands. Not asked while there are edits here
   * its file hasn't: those are kept, and the next save says it was changed.
   */
  readAgain?: () => void;
}): IndexedTables<D> {
  const { state, dispatch, view, tell, openIndexDatabase, closeUnheld = false } = input;
  const hosts = useRef(new Map<string, Promise<D>>());
  const [made, setMade] = useState<Record<string, "building" | "ready" | "lost" | "elsewhere">>({});
  const [progress, setProgress] = useState<Record<string, { done: number; total: number }>>({});
  const [first, setFirst] = useState<Record<string, Row[]>>({});
  const asked = useRef(new Set<string>());
  const madeFor = useRef(new Map<string, TableSchema>());
  // Tables whose rows changed in the index since they were last written.
  const unsaved = useRef(new Set<string>());
  // The screen has gone: what an index answers after isn't for anyone.
  const gone = useRef(false);
  const now = { tell, dispatch, tables: state.tables, news: state.indexNews, dirty: state.dirty, work: state.indexWork, openIndexDatabase, isGone: input.isGone, readAgain: input.readAgain };
  const latest = useRef(now);
  latest.current = now;

  /** A bundle's database, if there is one yet: the one its archive was read into, or the one this device kept from before. */
  const hostIf = useCallback((bundle: string): Promise<D> | undefined => {
    let host = hosts.current.get(bundle);
    if (!host) {
      const opened = latest.current.openIndexDatabase(bundle);
      if (opened) hosts.current.set(bundle, (host = Promise.resolve(opened)));
    }
    return host;
  }, []);
  const hostOf = useCallback((bundle: string): Promise<D> => hostIf(bundle) ?? Promise.reject(new Error(`${bundle} has no index here`)), [hostIf]);

  const hold = useCallback((rows: Record<string, Row[]>, databases?: Record<string, D>) => {
    for (const [bundle, db] of Object.entries(databases ?? {})) hosts.current.set(bundle, Promise.resolve(db));
    setFirst((was) => ({ ...was, ...rows }));
  }, []);

  /** Its first rows, read from where they're stored, where the platform can and nothing gave them (hold). */
  const readFirst = (key: string, schema: TableSchema, host: D) => {
    void host.firstRows?.(tableNameOf(key), schema).then(
      (rows) => !gone.current && setFirst((was) => ({ ...was, [key]: rows })),
      () => {},
    );
  };

  /**
   * Its rows' check (#867, step 2c): the one kept with the index, said at once when it's of the rows
   * as they are; otherwise "checking" is said, and `later` makes it, behind whatever the screen asks.
   */
  const checkRows = (key: string, schema: TableSchema, host: D): (() => Promise<void>) | null => {
    if (!host.checked || !host.check) return null;
    const name = tableNameOf(key);
    const still = () => !gone.current && madeFor.current.get(key) === schema && !!latest.current.tables[key]?.indexed;
    const say = (checked: IndexCheck | "checking" | null): void => {
      if (still()) latest.current.dispatch({ type: "checked", key, checked });
    };
    // "checking" from the start, never "not checked" first: the kept one, if it's of the rows as they are, takes its place.
    say("checking");
    const kept = host.checked(name).catch(() => null);
    void kept.then((had) => had && !had.stale && say(had));
    return () =>
      kept.then((had) => {
        if (had && !had.stale) return;
        const pages = Object.keys(latest.current.tables[key]?.bodies ?? {});
        return host.check!(name, schema, pages).then(say, () => say(null));
      });
  };

  const ready = (key: string, schema: TableSchema, count: number, host: D, after = SEARCH_AFTER_MS) => {
    madeFor.current.set(key, schema);
    latest.current.dispatch({ type: "indexed", key, count });
    setMade((was) => ({ ...was, [key]: "ready" }));
    const check = checkRows(key, schema, host);
    // After the view has its first rows, behind whatever the screen asks for: what a change of fields
    // left to work out (IndexDatabase.fill), and then the search's own index. Once filled, the view
    // is asked again: what it sorts or filters by may now be the index's to answer.
    setTimeout(() => {
      if (gone.current) return;
      const filled = host.fill(tableNameOf(key), schema).then(() => {
        const table = latest.current.tables[key];
        if (!gone.current && table?.indexed && madeFor.current.get(key) === schema) latest.current.dispatch({ type: "indexed", key, count: table.indexed.count });
      });
      // Its rows checked first, filled or not: a few seconds, where the search's own index takes
      // tens of seconds at a million rows, and taking turns with it would hold the check up as long.
      // Until it's made, a search reads every row's text, as it does now.
      const checked = filled
        .catch(() => {})
        .then(() => (gone.current ? undefined : check?.()))
        .catch(() => {});
      void filled.then(() => checked).then(() => (gone.current ? undefined : host.search(tableNameOf(key)))).catch(() => {});
    }, after);
  };

  /** Let go of a bundle's database: closed, where they're closed. */
  const release = (bundle: string) => {
    const host = hosts.current.get(bundle);
    hosts.current.delete(bundle);
    return closeUnheld && host ? host.then((h) => h.close()).catch(() => {}) : Promise.resolve();
  };

  // Make each indexed table's index ready, once, as it's first held.
  useEffect(() => {
    // Here again after it went (React's development mode mounts each screen twice): it isn't
    // gone, and its indexes, let go of, are asked for again.
    if (gone.current) {
      gone.current = false;
      asked.current.clear();
      hosts.current.clear();
    }
    // A table no longer held (its file closed) is forgotten, so a file opened again under the
    // same name is read afresh rather than taken for the one that was here.
    const dropped = [...asked.current].filter((key) => !state.tables[key]);
    if (dropped.length > 0) {
      const drop = <T>(was: Record<string, T>) => Object.fromEntries(Object.entries(was).filter(([key]) => !dropped.includes(key)));
      for (const key of dropped) {
        asked.current.delete(key);
        madeFor.current.delete(key);
        unsaved.current.delete(key);
        lacking.current.delete(key);
      }
      for (const bundle of new Set(dropped.map(bundleOf))) {
        if (!Object.keys(state.tables).some((key) => bundleOf(key) === bundle)) void release(bundle);
      }
      setMade(drop);
      setProgress(drop);
      setFirst(drop);
    }
    for (const [key, table] of Object.entries(state.tables)) {
      if (!table.indexed || asked.current.has(key)) continue;
      const opening = hostIf(bundleOf(key));
      // No database to be had yet: asked again as the tables change.
      if (!opening) continue;
      asked.current.add(key);
      // An index taken as it is (the same file opened again) isn't read: nothing says it is.
      if (!table.indexed.kept) setMade((was) => ({ ...was, [key]: "building" }));
      const schema = table.schema;
      void opening
        .then((host) => {
          // Something to look at meanwhile: the head of its rows.
          if (!table.indexed?.kept) readFirst(key, schema, host);
          return host.ensure(tableNameOf(key), schema, (done, total) => setProgress((was) => ({ ...was, [key]: { done, total } }))).then(async (count) => {
            // Edits from before the app was last ended, in the index and never saved: written with the next save, or as the table is left.
            const left = (await host.unsaved?.(tableNameOf(key)).catch(() => false)) ?? false;
            if (gone.current) return;
            ready(key, schema, count, host);
            if (!left) return;
            unsaved.current.add(key);
            waitingSave.current = { ...(waitingSave.current ?? {}), [key]: table };
          });
        })
        .catch(async (error: unknown) => {
          // The screen has gone (its file closed) while the index was made: nothing is waiting for it.
          if (gone.current) return;
          // No index to be had (a line of its rows that couldn't be read, no space, no SQLite): while
          // there is something to read it from, the table is read into memory instead, with what
          // couldn't be read kept, and says so (#567). With nothing to read it from (the app was
          // started again), or what there is damaged, its rows are lost to this device.
          let held: HeldRows | null = null;
          let unread: unknown;
          try {
            held = await (await opening).heldRows(tableNameOf(key));
          } catch (failed) {
            unread = failed;
          }
          if (gone.current) return;
          if (held) {
            const { indexed: _indexed, ...rest } = table;
            asked.current.delete(key);
            setMade(({ [key]: _was, ...others }) => others);
            // Said on the table, as its summary's "held in memory", not as an alert (workspace#711).
            latest.current.dispatch({
              type: "reloaded",
              key,
              table: { ...rest, ...withHeld(held) },
              held: heldText(tableNameOf(key), error, held),
            });
            return;
          }
          setMade((was) => ({ ...was, [key]: "lost" }));
          if (unread !== undefined) latest.current.tell(`Couldn't read ${tableNameOf(key)}`, unread instanceof Error ? unread.message : String(unread));
          // Not gone if another window holds the storage: it's there, and this one can't reach it.
          void opening
            .then((host) => host.storage?.())
            .then(
              (storage) => storage === "elsewhere" && setMade((was) => ({ ...was, [key]: "elsewhere" })),
              () => {},
            );
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tables]);

  // Gone (the screen closed): its databases are let go of.
  useEffect(
    () => () => {
      gone.current = true;
      // Still known here: what's written as it goes is written from it, and it's closed after that.
      const held = [...hosts.current];
      for (const [bundle] of held) void release(bundle);
      for (const [bundle, host] of held) hosts.current.set(bundle, host);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const closeBundle = useCallback(async (bundle: string) => {
    await release(bundle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = state.tables[state.active];
  const isReady = !!active?.indexed && made[state.active] === "ready";
  const fits = (key: string, table: ParsedTable) => {
    const was = madeFor.current.get(key);
    return !!was && indexedFor(was) === indexedFor(table.schema);
  };

  // The view on screen's rows.
  const [source, setSource] = useState<{ key: string; asked: string; rows: RemoteViewRows } | undefined>(undefined);
  const askingOf = (version: number | string) =>
    `${state.active}\u0000${version}\u0000${JSON.stringify([view.filter, view.sort, view.order, view.group, view.totals, view.hidden])}\u0000${state.search}`;
  const asking = askingOf(active?.indexed?.version ?? "");
  const [turn, setTurn] = useState(0);
  const showing = { active: state.active, source, view, search: state.search, askingOf };
  const shownNow = useRef(showing);
  shownNow.current = showing;
  useEffect(() => {
    if (!isReady || !active || !fits(state.active, active)) return;
    // Already here: an edit brings the next snapshot's rows with it (below).
    if (source?.asked === asking) return;
    let current = true;
    void hostOf(bundleOf(state.active))
      .then((host) => remoteViewRows(host.rows, tableNameOf(state.active), active, view, state.search))
      .then(
        (rows) => current && setSource({ key: state.active, asked: asking, rows }),
        (error: unknown) => current && latest.current.tell("Couldn't read this table's rows", error instanceof Error ? error.message : String(error)),
      );
    return () => {
      current = false;
    };
    // `asking` stands for the table's snapshot, the view's query and the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, asking]);

  // A table on screen whose index has changed: its next snapshot, opened with the rows it is showing read
  // ahead, so the change shows in one draw and not after three.
  const nextShown = async (host: D, key: string, table: ParsedTable, count: number) => {
    const shown = shownNow.current;
    if (key !== shown.active || !shown.source || shown.source.key !== key) return undefined;
    const version = (table.indexed?.version ?? 0) + 1;
    const rows = await remoteViewRows(host.rows, tableNameOf(key), { ...table, indexed: { count, version } }, shown.view, shown.search);
    await rows.readAhead(shown.source.rows.recent());
    return { key, asked: shown.askingOf(version), rows };
  };

  // What was changed elsewhere, taken into the index in the order it was told; and, of each table, how far that has
  // got, how far its files have, and what its single file was then.
  const taken = useRef(new Map<string, { n: number; at?: string }>());
  const filed = useRef(new Map<string, string>());
  const filedTo = useRef(new Map<string, number>());
  const taking = useRef(new Map<string, Promise<void>>());
  // Tables whose index hasn't something their files have: it couldn't be taken in, nor the index made again, when the
  // news up to this was told. Nothing is written from it, and edits wait, until it can be.
  // When each index of a table's own files was last begun to be made again from them.
  const madeAt = useRef(new Map<string, number>());
  const lacking = useRef(new Map<string, number>());
  // Bundles whose folder lacks a change their single file has: packed over it, that would be gone, so it's never said
  // to have been taken in, and the pack is refused as changed elsewhere.
  const strayed = useRef(new Set<string>());
  // Whoever waits to hear of something told since the `n`th.
  const waiting = useRef(new Set<() => void>());
  useEffect(() => {
    for (const heard of [...waiting.current]) heard();
  }, [state.indexNews]);
  /** Once something is told of a table since `n`, or NEWS_WAIT_MS. */
  const newsOf = (key: string, n: number): Promise<void> =>
    new Promise((resolve) => {
      const heard = () => {
        if (!latest.current.news.some((w) => w.key === key && w.n > n)) return;
        done();
      };
      const done = () => {
        clearTimeout(timer);
        waiting.current.delete(heard);
        resolve();
      };
      // A timer, as nothing says that nothing will be told: another app wrote it, or its folder isn't in a workspace.
      const timer = setTimeout(done, NEWS_WAIT_MS);
      waiting.current.add(heard);
      heard();
    });
  const say = (error: unknown) => latest.current.tell("Couldn't show a change made elsewhere", error instanceof Error ? error.message : String(error));

  const takeNews = (key: string): Promise<void> => {
    const run = async () => {
      while (madeFor.current.has(key)) {
        if (lacking.current.has(key)) {
          if (!(await makeAgain(key))) return;
          continue;
        }
        const next = latest.current.news.find((w) => w.key === key && w.n > (taken.current.get(key)?.n ?? 0));
        if (!next) return;
        if (next.when !== undefined && next.when <= (madeAt.current.get(key) ?? 0)) {
          // Told before the index was made from its files, and heard here after: it's in it, with any edit made to it since.
          latest.current.dispatch({ type: "newsTaken", key, n: next.n, count: latest.current.tables[key]?.indexed?.count ?? 0, pages: pagesIn(next.changes) });
          taken.current.set(key, { n: next.n });
          continue;
        }
        let why: unknown;
        const made = await takeOne(key, next).catch((error: unknown) => {
          why = error;
          return false;
        });
        const bundle = bundleOf(key);
        if (!made) {
          if ((await hostOf(bundle)).ofTheFile) {
            lacking.current.set(key, next.n);
            if (await makeAgain(key)) continue;
            return;
          }
          strayed.current.add(bundle);
          filed.current.delete(bundle);
          if (why !== undefined) say(why);
          const { tables, dirty, work } = latest.current;
          latest.current.dispatch({ type: "newsTaken", key, n: next.n, count: tables[key]?.indexed?.count ?? 0, pages: {}, missed: next.changes });
          // The file read again shows it, and leaves the folder: only with nothing in that to lose.
          if (!unsaved.current.has(key) && !dirty.includes(bundle) && !work.some((w) => bundleOf(w.key) === bundle)) latest.current.readAgain?.();
        }
        const at = next.at ?? taken.current.get(key)?.at;
        taken.current.set(key, { n: next.n, ...(at === undefined ? {} : { at }) });
      }
    };
    const done = (taking.current.get(key) ?? Promise.resolve()).then(run);
    taking.current.set(key, done.catch(() => {}));
    return done;
  };
  /** Make an index of a table's own files again from them: they have what was changed elsewhere, and its host makes the edits here in it again. Whether it could. */
  const makeAgain = async (key: string): Promise<boolean> => {
    const host = await hostOf(bundleOf(key));
    const name = tableNameOf(key);
    const schema = latest.current.tables[key]?.schema;
    if (!schema) return false;
    // In the files before it was told, all of it.
    const told = latest.current.news.filter((w) => w.key === key);
    const n = Math.max(lacking.current.get(key) ?? 0, ...told.map((w) => w.n));
    setProgress(({ [key]: _old, ...rest }) => rest);
    readFirst(key, schema, host);
    setMade((m) => ({ ...m, [key]: "building" }));
    const from = performance.now();
    try {
      const count = await host.build(name, schema, (done, total) => setProgress((p) => ({ ...p, [key]: { done, total } })));
      madeAt.current.set(key, from);
      lacking.current.delete(key);
      taken.current.set(key, { n });
      latest.current.dispatch({ type: "newsTaken", key, n, count, pages: Object.assign({}, ...told.map((w) => pagesIn(w.changes))) as Record<string, string | null> });
      ready(key, schema, count, host);
      return true;
    } catch (error) {
      lacking.current.set(key, n);
      setMade((m) => ({ ...m, [key]: "ready" }));
      say(error);
      return false;
    }
  };
  /** One set told, taken into the index. False when it can't be where the index stands. */
  const takeOne = async (key: string, news: IndexNews): Promise<boolean> => {
    const host = await hostOf(bundleOf(key));
    const name = tableNameOf(key);
    const table = latest.current.tables[key];
    if (!table?.indexed) return true;
    const { schema } = table;
    const was = madeFor.current.get(key)!;
    // Its fields first, where they're changed as they'd be by an edit here.
    const answers = indexedFor(was) === indexedFor(schema) || (await host.alter(name, was, schema));
    const made = answers ? await remoteChanges(host.rows, name, table, news.changes, news.at) : null;
    if (!made) return false;
    if (news.fields) madeFor.current.set(key, schema);
    // It's in: what's on screen is asked for again, at the latest as it's next drawn.
    const then = await nextShown(host, key, table, made.count).catch(() => undefined);
    latest.current.dispatch({ type: "newsTaken", key, n: news.n, count: made.count, pages: made.pages });
    if (then) setSource(then);
    // What a change of fields left to work out, and its rows' check.
    if (news.fields) ready(key, schema, made.count, host, 0);
    return true;
  };

  // The edits queued for a table, made in its index in order: as they're drawn, and before a save, which may be of one
  // nothing will draw (typed as the table was left).
  const making = useRef(new Map<string, Promise<void>>());
  const madeOnes = useRef(new WeakSet<IndexWork>());
  const makeQueued = (key: string): Promise<void> => {
    const run = async () => {
      const now = stateNow(latest.current.dispatch) ?? { indexWork: latest.current.work, tables: latest.current.tables };
      const work: IndexWork[] = now.indexWork.filter((w) => w.key === key && !madeOnes.current.has(w));
      const table = now.tables[key];
      if (work.length === 0 || !table?.indexed || lacking.current.has(key) || !fits(key, table)) return;
      const done = work.at(-1)!.n;
      for (const w of work) madeOnes.current.add(w);
      try {
        const host = await hostOf(bundleOf(key));
        const { count, back } = await remoteEdits(host.rows, tableNameOf(key), table, work);
        const then = await nextShown(host, key, table, count);
        if (work.some((w) => w.kind !== "body")) unsaved.current.add(key);
        latest.current.dispatch({ type: "indexed", key, count, done, back });
        if (then) setSource(then);
      } catch (error) {
        latest.current.tell("Couldn't make that change", error instanceof Error ? error.message : String(error));
        latest.current.dispatch({ type: "indexed", key, count: table.indexed.count, done });
      }
    };
    const made = (making.current.get(key) ?? Promise.resolve()).then(run);
    making.current.set(key, made.catch(() => {}));
    return made;
  };

  // Queued edits, made in order, one table's at a time; what was changed elsewhere first.
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current) return;
    const told = state.indexNews.find((w) => made[w.key] === "ready" && w.n > (taken.current.get(w.key)?.n ?? 0) && w.n > (lacking.current.get(w.key) ?? 0));
    if (told) {
      busy.current = true;
      void takeNews(told.key).finally(() => {
        busy.current = false;
        // Whatever was asked meanwhile.
        setTurn((n) => n + 1);
      });
      return;
    }
    // For one that couldn't take in what was changed elsewhere, edits wait: writing them tries again, and says why if it can't.
    const waits = state.indexWork.find((w) => lacking.current.has(w.key) && !state.dirty.includes(bundleOf(w.key)));
    if (waits) dispatch({ type: "editsWait", key: waits.key });
    const next = state.indexWork.find((w) => made[w.key] === "ready" && !lacking.current.has(w.key) && !madeOnes.current.has(w));
    if (!next) return;
    const table = state.tables[next.key];
    if (!table || !fits(next.key, table)) return;
    busy.current = true;
    void makeQueued(next.key).finally(() => {
      busy.current = false;
      setTurn((n) => n + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.indexWork, state.indexNews, made, turn]);

  // The tables whose rows wait for flush, as they were last asked to be saved.
  const waitingSave = useRef<Record<string, ParsedTable> | null>(null);
  const save = useCallback(
    async (tables: Record<string, ParsedTable>, later = false): Promise<boolean> => {
      let waits = false;
      for (const [key, table] of Object.entries(tables)) {
        if (!table.indexed || !madeFor.current.has(key) || latest.current.isGone?.(bundleOf(key))) continue;
        const host = await hostOf(bundleOf(key));
        // What was changed elsewhere goes in first: these rows are written over it.
        await takeNews(key);
        if (lacking.current.has(key)) throw new Error(notWritten(tableNameOf(key)));
        await makeQueued(key);
        const was = madeFor.current.get(key)!;
        // Matched by id (D62): a field renamed is the same field, its values kept (#709).
        const changed = fieldChanges(was, table.schema);
        const { gone, renamed } = changed;
        // Changed elsewhere, and its folder about to be packed over the file that has it: written there too.
        const behind = !host.ofTheFile && (taken.current.get(key)?.n ?? 0) > (filedTo.current.get(key) ?? 0);
        const rows = unsaved.current.has(key) || gone.length > 0 || behind;
        // Its fields changed in a way the index holds: it's changed in place, or made
        // again from the rows saved here, so edits wait from now (they'd be lost between the two).
        const again = indexedFor(was) !== indexedFor(table.schema);
        // Rows alone, when the host says when: they wait (in the index, and marked there) for flush.
        if (later && !again && gone.length === 0 && renamed.length === 0) {
          madeFor.current.set(key, table.schema);
          if (rows) {
            waitingSave.current = {
              ...(waitingSave.current ?? {}),
              [key]: table,
            };
            waits = true;
          }
          continue;
        }
        if (again) setMade((m) => ({ ...m, [key]: "building" }));
        // An undo brought fields back (#562): the index is changed first, so the rows it
        // writes have their values again, kept hidden since they were removed.
        const restore = (table.indexed.restore ?? []).filter((name) => !was.fields.some((f) => f.name === name));
        // So does a rename (D63): its rows are written with the new name only once the index
        // has it. Saved first, every row would be written without the field.
        if (again && (restore.length > 0 || renamed.length > 0) && (await host.alter(tableNameOf(key), was, table.schema, { restore }).catch(() => false))) {
          unsaved.current.delete(key);
          try {
            await host.save(tableNameOf(key), table.schema, true, gone, true);
          } catch (error) {
            unsaved.current.add(key);
            setMade((m) => ({ ...m, [key]: "ready" }));
            throw error;
          }
          ready(key, table.schema, latest.current.tables[key]?.indexed?.count ?? table.indexed.count, host, 0);
          continue;
        }
        if (again && renamed.length > 0) {
          // The index can't take the new name where it is: nothing is written, so no row
          // loses the field's values. The file keeps its old name until it's saved again.
          setMade((m) => ({ ...m, [key]: "ready" }));
          latest.current.tell("Couldn't rename the field", "This table's index couldn't be changed. Its file is as it was.");
          continue;
        }
        unsaved.current.delete(key);
        let saved: boolean;
        // As far as what was told elsewhere is in what's written.
        let upTo = taken.current.get(key);
        const write = async (): Promise<boolean> => {
          for (let tries = 0; ; tries++) {
            try {
              return await host.save(tableNameOf(key), was, rows, gone, again);
            } catch (error) {
              if (!(error instanceof Error && error.message.includes(FILES_CHANGED)) || tries === 5) throw error;
              // Its files were written since the index last had what's in them. What that was is told: heard, and taken in.
              // Nothing told, as of something else that writes them, the index is made again from them.
              const had = taken.current.get(key)?.n ?? 0;
              await newsOf(key, had);
              await takeNews(key);
              if (!lacking.current.has(key) && (taken.current.get(key)?.n ?? 0) === had) {
                lacking.current.set(key, had);
                await takeNews(key);
              }
              if (lacking.current.has(key)) throw new Error(notWritten(tableNameOf(key)));
              upTo = taken.current.get(key);
            }
          }
        };
        try {
          saved = await write();
          // More came while it was written, which stopped it: written again with that.
          while (!saved && !again) {
            await takeNews(key);
            if (lacking.current.has(key)) throw new Error(notWritten(tableNameOf(key)));
            if (taken.current.get(key)?.n === upTo?.n) break;
            upTo = taken.current.get(key);
            saved = await write();
          }
        } catch (error) {
          if (rows) unsaved.current.add(key);
          if (again) setMade((m) => ({ ...m, [key]: "ready" }));
          if (!(error instanceof Error && error.message.includes(NOT_TAKEN_IN))) throw error;
          // Found by another view of the same file: made again the next time, as one found here is.
          lacking.current.set(key, taken.current.get(key)?.n ?? 0);
          throw new Error(notWritten(tableNameOf(key)));
        }
        if (!saved) {
          // An edit landed while it was written: it's saved again after that edit.
          if (rows) unsaved.current.add(key);
          // Never left waiting for a build that isn't coming.
          if (again) setMade((m) => ({ ...m, [key]: "ready" }));
          continue;
        }
        if (rows) {
          filedTo.current.set(key, upTo?.n ?? 0);
          if (upTo?.at !== undefined && !strayed.current.has(bundleOf(key))) filed.current.set(bundleOf(key), upTo.at);
        }
        if (!again) {
          madeFor.current.set(key, table.schema);
          continue;
        }
        const schema = table.schema;
        // Changed where it is when it can be: the table answers for its new fields at once,
        // and what has to be worked out again is, behind it.
        if (await host.alter(tableNameOf(key), was, schema).catch(() => false)) {
          ready(key, schema, latest.current.tables[key]?.indexed?.count ?? table.indexed.count, host, 0);
          continue;
        }
        // Not awaited: the save is done, and the table shows its first rows while this runs.
        setProgress(({ [key]: _old, ...rest }) => rest);
        readFirst(key, schema, host);
        void host
          .build(tableNameOf(key), schema, (done, total) => setProgress((p) => ({ ...p, [key]: { done, total } })))
          .then(
            (count) => ready(key, schema, count, host),
            (error: unknown) => latest.current.tell("Couldn't read this table again", error instanceof Error ? error.message : String(error)),
          );
      }
      return waits;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const flush = useCallback(async () => {
    const waiting = waitingSave.current;
    if (!waiting) return;
    waitingSave.current = null;
    await save(waiting).catch((error: unknown) => {
      waitingSave.current = { ...waiting, ...(waitingSave.current ?? {}) };
      throw error;
    });
  }, [save]);

  const state_ = active?.indexed ? made[state.active] : undefined;
  const lost = state_ === "lost" ? "gone" : state_ === "elsewhere" ? "elsewhere" : null;
  // The rows read so far, as a source the table view can scroll through: the
  // first ones are here already, the rest are asked of the index, which sees
  // what its build has put in. One snapshot that only grows, so what the view
  // has read of it stays good.
  const firstHere = first[state.active];
  // (Kept past the end of the reading, until the view's own rows have arrived: nothing blanks between the two.)
  const stillReading = state_ === "building" || ((state_ === "ready" || (state_ === undefined && active?.indexed?.kept)) && source?.key !== state.active);
  const readSoFar = active?.indexed && stillReading && firstHere ? (state_ === "ready" ? active.indexed.count : Math.max(firstHere.length, (progress[state.active]?.done ?? 0) - BUILD_BATCH)) : 0;
  const reading = useMemo((): ViewRows | undefined => {
    if (readSoFar === 0 || !firstHere) return undefined;
    const key = state.active;
    const rows = async (start: number, end: number): Promise<Row[]> => {
      const from = Math.max(0, start);
      const to = Math.min(end, readSoFar);
      if (to <= from) return [];
      if (to <= firstHere.length) return firstHere.slice(from, to);
      return (await hostOf(bundleOf(key))).peek(tableNameOf(key), from, to);
    };
    return {
      count: readSoFar,
      inView: readSoFar,
      version: `reading ${key}`,
      rows,
      peek: (start, end) => (Math.min(end, readSoFar) <= firstHere.length ? firstHere.slice(Math.max(0, start), Math.min(end, readSoFar)) : undefined),
      ids: async (start, end) => (await rows(start, end)).map((r) => r.id),
      placeOf: async (id) => firstHere.findIndex((r) => r.id === id),
      row: async (id) => firstHere.find((r) => r.id === id),
      totals: async () => ({}),
      groups: async () => [],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.active, readSoFar, firstHere]);
  const everyRow = useCallback(
    async (key: string, table: ParsedTable): Promise<Row[]> => {
      const host = await hostOf(bundleOf(key));
      // The table as stored: no view's order, filters or search.
      const all = await remoteViewRows(host.rows, tableNameOf(key), table, { id: "", name: "", layout: "table" }, "");
      try {
        return await all.rows(0, all.count);
      } finally {
        all.release();
      }
    },
    [hostOf],
  );

  const building =
    active?.indexed && state_ !== "ready" && lost === null && !(state_ === undefined && active.indexed.kept) ? (progress[state.active] ?? { done: 0, total: active.indexed.count }) : null;
  return {
    hold,
    databaseOf: hostOf,
    save,
    flush,
    takenAt: (bundle) => {
      const at = filed.current.get(bundle);
      filed.current.delete(bundle);
      return at;
    },
    closeBundle,
    everyRow,
    building,
    editable: isEditable(active, building !== null || lost !== null),
    reading,
    source: isReady && source?.key === state.active ? source.rows : undefined,
    lost,
    stale: isReady && source?.key === state.active && source.asked !== asking,
  };
}
