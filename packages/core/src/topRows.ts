// The first rows a view shows, its count and its totals, from rows given a
// batch at a time and not kept: for a view drawn in place that shows a few
// rows of a large table (SPEC section 10).

import { applyFilters, applyOrder, applySort } from "./arrange.js";
import { exactSum, isBlank } from "./query.js";
import type { ParsedTable, Row, View, ViewTotal } from "./types.js";
import { computeRows, rowLocal } from "./workbook.js";

export interface TopRows {
  /** The first rows the view shows, in its order: as many as were asked for, or all there are. */
  rows: Row[];
  /** How many rows the view shows. */
  count: number;
  /** The view's totals (SPEC section 4), by field: what viewTotal gives over every row shown. */
  totals: Record<string, number | undefined>;
}

export interface TopRowsReader {
  /** The table's next rows, in file order. */
  add(rows: Row[]): void;
  done(): TopRows;
}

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
 * a formula that reads other rows or the clock, a cell's own formula, or a
 * grouped view. The caller then reads the table whole. A manual order wins
 * over a sort, as in applyView.
 *
 * The rows are given once each, as a whole read has them: a repeated `id`
 * is the caller's to settle.
 */
export function topRows(table: Pick<ParsedTable, "schema" | "cells" | "meta">, view: View, n: number): TopRowsReader | null {
  const { schema } = table;
  const computed = schema.fields.filter((f) => f.computed);
  if (computed.length > 0 && !rowLocal(schema, computed)) return null;
  if (table.cells?.some((c) => c.expr !== undefined) || table.meta?.iteration) return null;
  if (view.group) return null;

  const hidden = new Set(view.hidden ?? []);
  const order = view.order && view.order.length > 0 ? view.order : null;
  const sorts = view.sort ?? [];
  const totals = Object.entries(view.totals ?? {}).map(
    ([field, kind]): [string, Total] => [field, { kind, count: 0, empty: 0, numbers: 0, parts: [], min: Infinity, max: -Infinity }],
  );
  let best: Row[] = [];
  let count = 0;

  return {
    add(batch) {
      let rows = computed.length > 0 ? computeRows(schema, batch).rows : batch;
      if (view.filter) rows = applyFilters(rows, view.filter, schema);
      if (hidden.size > 0) rows = rows.filter((r) => !hidden.has(r.id));
      count += rows.length;
      for (const [field, t] of totals) for (const row of rows) addTo(t, row[field]);
      if (order) {
        // Ordered by hand: the rows it names in its order, then the rest as they come.
        best = applyOrder(best.concat(rows), order).slice(0, n);
      } else if (sorts.length === 0) {
        if (best.length < n) best = best.concat(rows.slice(0, n - best.length));
      } else {
        // The rows kept came first in the file, so they stay before any they tie with.
        best = applySort(best.concat(rows), sorts, schema).slice(0, n);
      }
    },
    done: () => ({ rows: best, count, totals: Object.fromEntries(totals.map(([field, t]) => [field, totalOf(t)])) }),
  };
}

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
