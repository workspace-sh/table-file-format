// The first rows a view shows, its count and its totals, from rows given a
// batch at a time and not kept: for a view drawn in place that shows a few
// rows of a large table (SPEC section 10).

import { applyFilters, applyGroup, applyOrder, applySort } from "./arrange.js";
import { exactSum, isBlank } from "./query.js";
import type { RowGroup } from "./row-source.js";
import type { ParsedTable, Row, View, ViewTotal } from "./types.js";
import { computeRows, readsOnlyItsTable, rowLocal } from "./workbook.js";

export interface TopRows {
  /** The first rows the view shows, in its order: as many as were asked for, or all there are. */
  rows: Row[];
  /** How many rows the view shows. */
  count: number;
  /** The view's totals (SPEC section 4), by field: what viewTotal gives over every row shown. */
  totals: Record<string, number | undefined>;
  /** When the view groups: the groups its first rows are in, as memoryViewRows gives them (each one's whole count). */
  groups?: RowGroup[];
}

export interface TopRowsReader {
  /** The table's next rows, in file order. */
  add(rows: Row[]): void;
  /** Null when there were more groups than it keeps (GROUPS_AT_MOST): the table is read whole. */
  done(): TopRows | null;
}

/** The most groups a grouped view's first rows are worked out among: each keeps up to `n` rows. */
export const GROUPS_AT_MOST = 1000;

interface Total {
  kind: ViewTotal;
  count: number;
  empty: number;
  numbers: number;
  /** What an exact sum of the numbers so far comes to, in parts that add up to it exactly. */
  parts: number[];
  min: number;
  max: number;
}

/**
 * Reads the first `n` rows of a view without keeping the rest. Null when it
 * can't promise what applyView and viewTotal give over every row at once:
 * a formula that reads other rows or the clock, or a cell's own formula.
 * The caller then reads the table whole. A manual order wins over a sort, as
 * in applyView. A grouped view's first rows are its first groups', in the
 * order memoryViewRows puts them: each group's first `n` rows are kept, and
 * how many it has.
 *
 * The rows are given once each, as a whole read has them: a repeated `id`
 * is the caller's to settle.
 */
export function topRows(table: Pick<ParsedTable, "schema" | "cells" | "meta">, view: View, n: number): TopRowsReader | null {
  const { schema } = table;
  const computed = schema.fields.filter((f) => f.computed);
  if (computed.length > 0 && !rowLocal(schema, computed)) return null;
  if (table.cells?.some((c) => c.expr !== undefined) || table.meta?.iteration) return null;

  const hidden = new Set(view.hidden ?? []);
  const order = view.order && view.order.length > 0 ? view.order : null;
  const sorts = view.sort ?? [];
  const totals = Object.entries(view.totals ?? {}).map(
    ([field, kind]): [string, Total] => [field, { kind, count: 0, empty: 0, numbers: 0, parts: [], min: Infinity, max: -Infinity }],
  );
  /** The first `n` of `kept` and `rows` in the view's order: `kept` came first in the file, so it stays before any it ties with. */
  const first = (kept: Row[], rows: Row[]): Row[] => {
    // Ordered by hand: the rows it names in its order, then the rest as they come.
    if (order) return applyOrder(kept.concat(rows), order).slice(0, n);
    if (sorts.length === 0) return kept.length < n ? kept.concat(rows.slice(0, n - kept.length)) : kept;
    return applySort(kept.concat(rows), sorts, schema).slice(0, n);
  };
  const by = view.group?.field;
  let best: Row[] = [];
  // Grouped: each group's first rows and how many it has, and where each row kept was in the file.
  const groups = new Map<string, { best: Row[]; count: number }>();
  const seq = new WeakMap<Row, number>();
  let count = 0;
  let tooMany = false;

  const totalsNow = () => Object.fromEntries(totals.map(([field, t]) => [field, totalOf(t)]));

  return {
    add(batch) {
      let rows = computed.length > 0 ? computeRows(schema, batch).rows : batch;
      if (view.filter) rows = applyFilters(rows, view.filter, schema);
      if (hidden.size > 0) rows = rows.filter((r) => !hidden.has(r.id));
      for (const [field, t] of totals) for (const row of rows) addTo(t, row[field]);
      if (by === undefined) {
        count += rows.length;
        best = first(best, rows);
        return;
      }
      if (tooMany) return;
      const into = new Map<string, Row[]>();
      for (const row of rows) {
        seq.set(row, count++);
        const key = groupKey(row[by]);
        const more = into.get(key);
        if (more) more.push(row);
        else into.set(key, [row]);
      }
      for (const [key, more] of into) {
        let group = groups.get(key);
        if (!group) {
          if (groups.size >= GROUPS_AT_MOST) {
            tooMany = true;
            groups.clear();
            return;
          }
          groups.set(key, (group = { best: [], count: 0 }));
        }
        group.count += more.length;
        group.best = first(group.best, more);
      }
    },
    done() {
      if (by === undefined) return { rows: best, count, totals: totalsNow() };
      if (tooMany) return null;
      // The rows kept, as the view orders them: each group's first rows in its order, and the
      // groups where their first row puts them, as grouping the whole view would.
      const kept = [...groups.values()].flatMap((g) => g.best).sort((a, b) => seq.get(a)! - seq.get(b)!);
      const arranged = order ? applyOrder(kept, order) : sorts.length > 0 ? applySort(kept, sorts, schema) : kept;
      const rows: Row[] = [];
      const shown: RowGroup[] = [];
      let start = 0;
      for (const [key, members] of applyGroup(arranged, by, schema)) {
        if (start >= n) break;
        shown.push({ key, start, count: groups.get(key)!.count });
        rows.push(...members.slice(0, n - rows.length));
        start += groups.get(key)!.count;
      }
      return { rows, count, totals: totalsNow(), groups: shown };
    },
  };
}

/**
 * What topRows gives, from every row of the table at once: for a view whose
 * formulas read other rows of the table, which topRows can't follow a piece
 * at a time. The formulas are worked out over all of `rows` as the table
 * works them out, and the view is then read as topRows reads it. Null when a
 * formula reads what isn't in the table's files (the clock, a random draw,
 * another table: readsOnlyItsTable), when the table has cells' own formulas
 * or works its loops out by iteration, or when a formula can't be worked out
 * here.
 */
export function topRowsOfAll(table: Pick<ParsedTable, "schema" | "cells" | "meta" | "views">, view: View, n: number, rows: Row[]): TopRows | null {
  const { schema } = table;
  const computed = schema.fields.filter((f) => f.computed);
  if (!readsOnlyItsTable(computed)) return null;
  if (table.cells?.some((c) => c.expr !== undefined) || table.meta?.iteration) return null;
  const worked = computeRows(schema, rows, { views: table.views });
  if (worked.diagnostics.length > 0) return null;
  // Its formulas' values now in its rows: the view is read as any other.
  const plain = { ...schema, fields: schema.fields.map(({ computed: _computed, ...field }) => field) };
  const reader = topRows({ ...table, schema: plain }, view, n)!;
  reader.add(worked.rows);
  return reader.done();
}

/** The group a value puts its row in, as applyGroup says it. */
const groupKey = (value: unknown): string => (value === undefined || value === null || value === "" ? "(empty)" : String(value));

/** exactSum's step: `parts` and one more number. */
function exactParts(parts: number[], x: number): void {
  let kept = 0;
  for (let y of parts) {
    if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
    const hi = x + y;
    const lo = y - (hi - x);
    if (lo !== 0) parts[kept++] = lo;
    x = hi;
  }
  parts.length = kept;
  parts.push(x);
}

function addTo(t: Total, v: unknown): void {
  if (isBlank(v)) t.empty++;
  else t.count++;
  if (typeof v !== "number" || !Number.isFinite(v)) return;
  t.numbers++;
  if (t.kind === "sum" || t.kind === "average") exactParts(t.parts, v);
  t.min = Math.min(t.min, v);
  t.max = Math.max(t.max, v);
}

function totalOf(t: Total): number | undefined {
  if (t.kind === "count") return t.count;
  if (t.kind === "count_empty") return t.empty;
  if (t.numbers === 0) return undefined;
  if (t.kind === "min") return t.min;
  if (t.kind === "max") return t.max;
  return t.kind === "sum" ? exactSum(t.parts) : exactSum(t.parts) / t.numbers;
}
