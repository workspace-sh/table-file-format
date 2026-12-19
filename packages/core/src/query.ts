import type { ViewTotal, ParsedTable, Row, TableSchema, View } from "./types.js";
import { computeRows, type ComputeOptions } from "./workbook.js";
import { applyFilters, applyOrder, applySort } from "./arrange.js";
import type { TextOrder } from "./collate.js";

// How views arrange rows lives in arrange.ts, which Sheet view grids share.
export { applyFilters, applySort, applyGroup, applyOrder } from "./arrange.js";

/**
 * Browser-safe text search: case-insensitive substring match over every
 * string-typed field plus the system `id`. Does not search nested objects
 * or arrays. Optional `bodies` lets the search reach into long-form
 * markdown content too.
 *
 * This is the spec-mandated fallback path for readers without
 * `index.sqlite` (or with a stale one). The Node-side FTS5-backed search
 * via `queryIndex` will be more performant for large tables; this scans
 * linearly.
 */
export function searchRows(
  rows: Row[],
  query: string,
  options?: { schema?: TableSchema; bodies?: Record<string, string> },
): Row[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return rows;
  const needle = trimmed.toLowerCase();
  const stringFields = options?.schema
    ? options.schema.fields
        .filter((f) => f.type === "string" || f.type === "date" || f.type === "datetime")
        .map((f) => f.name)
    : null;

  return rows.filter((row) => {
    if (typeof row.id === "string" && row.id.toLowerCase().includes(needle)) return true;
    const fieldNames = stringFields ?? Object.keys(row);
    for (const name of fieldNames) {
      const v = row[name];
      if (typeof v === "string" && v.toLowerCase().includes(needle)) return true;
    }
    const body = options?.bodies?.[row.id];
    if (typeof body === "string" && body.toLowerCase().includes(needle)) return true;
    return false;
  });
}

/**
 * A view's rows: computed, filtered, then in its manual order or its sort.
 * `text` sorts text in a viewer's own order, for a sort only they see
 * (D41); a saved sort uses the saved order, the same on every device.
 */
export function applyView(
  parsed: ParsedTable,
  view: View,
  options: ComputeOptions & { text?: TextOrder; computed?: boolean } = {},
): Row[] {
  const { text, computed = true, ...compute } = options;
  // Computed fields first, so a view can filter and sort on them. The
  // results live only in the returned rows — never in parsed.rows.
  // `options.tables` lets lookups and linked rows reach other tables (D36),
  // and the table's own views let formulas read its Sheet views (D41).
  // `computed: false` leaves them out, for a view drawn before they're worked out (readsComputed says when it may be).
  let rows = !computed ? parsed.rows : computeRows(parsed.schema, parsed.rows, { views: parsed.views, ...(parsed.cells ? { cells: parsed.cells } : {}), ...(parsed.meta?.iteration ? { iteration: parsed.meta.iteration } : {}), ...compute }).rows;
  if (view.filter) rows = applyFilters(rows, view.filter, parsed.schema);
  // Rows hidden by hand (D58).
  if (view.hidden && view.hidden.length > 0) {
    const hidden = new Set(view.hidden);
    rows = rows.filter((r) => !hidden.has(r.id));
  }
  // Manual order takes precedence over sort. The user dragged things
  // into place; the view becomes manual-order until the order array is
  // cleared.
  if (view.order && view.order.length > 0) {
    rows = applyOrder(rows, view.order);
  } else if (view.sort) {
    rows = applySort(rows, view.sort, parsed.schema, text ? { text } : {});
  }
  return rows;
}

/**
 * Whether a view's rows depend on its table's computed values: a filter, sort, grouping or colour rule that
 * names a computed field, or a field with cells' own formulas (D52). Such a view is drawn only once they're worked
 * out; any other can be drawn first with them left out and take them a moment later. Every name in those
 * settings counts, so a filter's value that happens to be such a name counts too: it says yes when unsure.
 */
export function readsComputed(parsed: ParsedTable, view: View): boolean {
  const computed = new Set(parsed.schema.fields.filter((f) => f.computed).map((f) => f.name));
  for (const c of parsed.cells ?? []) computed.add(c.field);
  if (computed.size === 0) return false;
  const named = (value: unknown): boolean =>
    typeof value === "string" ? computed.has(value) : Array.isArray(value) ? value.some(named) : value !== null && typeof value === "object" ? Object.values(value).some(named) : false;
  return named([view.filter, view.sort, view.group, view.colors]);
}

/**
 * The sum of some numbers, exactly: what they add up to as real numbers,
 * rounded once to the nearest double. Adding them one at a time rounds at
 * every step, so the answer would depend on their order, and a total would
 * change in its last digits when a view is sorted. (Shewchuk's exact
 * summation, as Python's math.fsum has it.)
 */
export function exactSum(values: Iterable<number>): number {
  const partials: number[] = [];
  for (let x of values) {
    let kept = 0;
    for (let y of partials) {
      if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
      const hi = x + y;
      const lo = y - (hi - x);
      if (lo !== 0) partials[kept++] = lo;
      x = hi;
    }
    partials.length = kept;
    partials.push(x);
  }
  let n = partials.length;
  if (n === 0) return 0;
  let hi = partials[--n]!;
  let lo = 0;
  while (n > 0) {
    const x = hi;
    const y = partials[--n]!;
    hi = x + y;
    lo = y - (hi - x);
    if (lo !== 0) break;
  }
  // Half way between two doubles: what's left says which way to round.
  if (n > 0 && ((lo < 0 && partials[n - 1]! < 0) || (lo > 0 && partials[n - 1]! > 0))) {
    const y = lo * 2;
    const x = hi + y;
    if (y === x - hi) hi = x;
  }
  return hi;
}

export const isBlank = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * A totals footer's value for one column (SPEC section 4, `totals`), over
 * the rows a view shows. Sums and averages read numbers and skip anything
 * else, and are exact (exactSum), so they don't depend on the rows' order; counts count values, or blanks. Undefined when there's nothing to
 * total.
 */
export function viewTotal(rows: Row[], field: string, kind: ViewTotal): number | undefined {
  const values = rows.map((r) => r[field]);
  if (kind === "count") return values.filter((v) => !isBlank(v)).length;
  if (kind === "count_empty") return values.filter(isBlank).length;
  const nums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (nums.length === 0) return undefined;
  switch (kind) {
    case "sum":
      return exactSum(nums);
    case "average":
      return exactSum(nums) / nums.length;
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
  }
}

