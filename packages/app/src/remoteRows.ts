// A view's rows asked for across a thread: the index lives in a worker, and
// a page that ran the indexer itself would send it one message a statement,
// a dozen to open a view. Here the worker runs the indexer (`rowsServer`)
// and the page holds a ViewRows whose every answer is one message
// (`remoteViewRows`). Edits go the same way. No platform here: the web's
// worker and Linux's both serve it.

import type { ParsedTable, Row, RowGroup, SqlDriver, View, ViewRows } from "@workspace.sh/table-core";

import { changedRow, indexedViewRows, makeIndexEdits, takeInChanges, type IndexEdit, type RowChange, type TakenIn } from "./indexed.ts";

/** What of a table a worker needs to answer for it: not its rows, which it holds. */
export type TableFacts = Pick<ParsedTable, "schema" | "bodies" | "indexed" | "erased">;

export type RowsRequest =
  | { ask: "view"; name: string; table: TableFacts; view: View; search: string }
  | { ask: "rows" | "ids"; handle: number; start: number; end: number }
  | { ask: "placeOf" | "row"; handle: number; id: string }
  | { ask: "totals" | "groups" | "release"; handle: number }
  | { ask: "edits"; name: string; table: TableFacts; edits: IndexEdit[] }
  /** Changes made elsewhere (takeInChanges): `null` answered when the index is to be made again. `at`: its files as of them (IndexNews.at). */
  | { ask: "elsewhere"; name: string; table: TableFacts; changes: RowChange[]; at?: string };

/**
 * Why an index of a table's own files doesn't write them: they aren't as the
 * index last saw them. Something wrote them that it hasn't been told of, or
 * not yet.
 */
export const FILES_CHANGED = "This table's files were changed since its index last saw them, so its rows aren't written.";

/**
 * Why an index of a table's own files doesn't write them: they have a change
 * made elsewhere that it couldn't take in, and its rows would take that away.
 * Built again from them, it has that, and the edits made here since they
 * were last written.
 */
export const NOT_TAKEN_IN = "Something changed elsewhere isn't in this table's index, so its rows aren't written.";

interface Opened {
  handle: number;
  count: number;
  inView: number;
  version: string;
}

const whole = (table: TableFacts): ParsedTable => ({ rows: [], views: [], meta: {}, path: "", ...table });

/** The worker's side: answers RowsRequests over `db`, holding the last few views open. */
export function rowsServer(db: SqlDriver, keep = 6): (request: RowsRequest) => Promise<unknown> {
  const open = new Map<number, ViewRows>();
  let next = 1;
  const held = (handle: number): ViewRows => {
    const rows = open.get(handle);
    if (!rows) throw new Error("that view of the table is no longer open");
    return rows;
  };
  return async (request) => {
    switch (request.ask) {
      case "view": {
        const rows = await indexedViewRows(db, request.name, whole(request.table), request.view, request.search);
        const handle = next++;
        open.set(handle, rows);
        // The oldest go: a page asks only of the view on screen and the one before it.
        for (const old of open.keys()) {
          if (open.size <= keep) break;
          open.delete(old);
        }
        return { handle, count: rows.count, inView: rows.inView, version: rows.version } satisfies Opened;
      }
      case "rows":
        return held(request.handle).rows(request.start, request.end);
      case "ids":
        return held(request.handle).ids(request.start, request.end);
      case "placeOf":
        return held(request.handle).placeOf(request.id);
      case "row":
        return held(request.handle).row(request.id);
      case "totals":
        return held(request.handle).totals();
      case "groups":
        return held(request.handle).groups();
      case "release":
        open.delete(request.handle);
        return undefined;
      case "edits":
        return makeIndexEdits(db, request.name, whole(request.table), request.edits);
      case "elsewhere":
        return takeInChanges(db, request.name, whole(request.table), request.changes);
    }
  };
}

export interface RemoteViewRows extends ViewRows {
  /** The windows read of late, as [start, end]. */
  recent(): [number, number][];
  /** Read these windows now, so they are held (`peek`) when a list asks. */
  readAhead(windows: [number, number][]): Promise<void>;
  release(): void;
}

/** The page's side: the rows a view of an indexed table shows, each answer one message to the worker. */
export async function remoteViewRows(
  ask: (request: RowsRequest) => Promise<unknown>,
  name: string,
  table: TableFacts,
  view: View,
  search = "",
): Promise<RemoteViewRows> {
  const { schema, bodies, indexed } = table;
  const opened = (await ask({ ask: "view", name, table: { schema, ...(bodies ? { bodies } : {}), ...(indexed ? { indexed } : {}) }, view, search })) as Opened;
  const { handle } = opened;
  // The last few windows read, kept: what `peek` answers from, and what the next snapshot reads ahead.
  const kept = new Map<string, Row[]>();
  const keep = (start: number, end: number, rows: Row[]) => {
    kept.delete(`${start}:${end}`);
    kept.set(`${start}:${end}`, rows);
    for (const old of kept.keys()) {
      if (kept.size <= 6) break;
      kept.delete(old);
    }
    return rows;
  };
  const read = async (start: number, end: number) => keep(start, end, (await ask({ ask: "rows", handle, start, end })) as Row[]);
  return {
    peek: (start, end) => kept.get(`${start}:${end}`),
    recent: () => [...kept.keys()].map((k) => k.split(":").map(Number) as [number, number]),
    readAhead: async (windows) => {
      await Promise.all(windows.map(([start, end]) => read(start, end)));
    },
    count: opened.count,
    inView: opened.inView,
    version: opened.version,
    rows: (start, end) => (end <= Math.max(0, start) ? Promise.resolve([]) : read(start, end)),
    ids: (start, end) => (end <= Math.max(0, start) ? Promise.resolve([]) : (ask({ ask: "ids", handle, start, end }) as Promise<string[]>)),
    placeOf: (id) => ask({ ask: "placeOf", handle, id }) as Promise<number>,
    row: (id) => ask({ ask: "row", handle, id }) as Promise<Row | undefined>,
    totals: () => ask({ ask: "totals", handle }) as Promise<Record<string, number | undefined>>,
    groups: () => ask({ ask: "groups", handle }) as Promise<RowGroup[]>,
    release: () => void ask({ ask: "release", handle }).catch(() => {}),
  };
}

/**
 * The page's side of edits: made in the worker, which says how many rows
 * the table has after, and what undoes each (`back`, by the edit's `n`;
 * none for an edit that changed nothing, or a page's).
 */
export async function remoteEdits(
  ask: (request: RowsRequest) => Promise<unknown>,
  name: string,
  table: TableFacts,
  edits: readonly (IndexEdit & { n: number })[],
): Promise<{ count: number; back: Record<number, IndexEdit> }> {
  const { schema, bodies, indexed, erased } = table;
  const made = (await ask({
    ask: "edits",
    name,
    table: { schema, ...(bodies ? { bodies } : {}), ...(indexed ? { indexed } : {}), ...(erased ? { erased } : {}) },
    edits: edits.map(({ n: _, ...edit }) => edit as IndexEdit),
  })) as { count: number; back: (IndexEdit | null)[] };
  const back: Record<number, IndexEdit> = {};
  made.back.forEach((edit, i) => {
    if (edit) back[edits[i]!.n] = edit;
  });
  return { count: made.count, back };
}

/** The page's side of changes made elsewhere: taken into the index where it is, or null when it's to be made again. */
export function remoteChanges(ask: (request: RowsRequest) => Promise<unknown>, name: string, table: TableFacts, changes: RowChange[], at?: string): Promise<TakenIn | null> {
  const { schema, bodies = {}, erased } = table;
  // Of its pages, those of the rows named.
  const pages = Object.fromEntries(changes.flatMap((c) => (bodies[changedRow(c)] === undefined ? [] : [[changedRow(c), bodies[changedRow(c)]!]])));
  return ask({ ask: "elsewhere", name, table: { schema, bodies: pages, ...(erased ? { erased } : {}) }, changes, ...(at === undefined ? {} : { at }) }) as Promise<TakenIn | null>;
}

/**
 * A table's rows while they're being read (its `loading`): about as many as
 * it has, none of them yet. A list sized from it has its scroll range from
 * the first frame, and draws empty rows until the table has its own.
 */
export function loadingViewRows(key: string, estimate: number): ViewRows {
  return {
    count: estimate,
    inView: estimate,
    version: `loading ${key}`,
    rows: async () => [],
    peek: () => undefined,
    ids: async () => [],
    placeOf: async () => -1,
    row: async () => undefined,
    totals: async () => ({}),
    groups: async () => [],
  };
}
