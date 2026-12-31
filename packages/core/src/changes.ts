// What changed between two versions of a bundle, as plain values, and those
// changes applied to a bundle.
//
// For anything that keeps one `.table` in more than one place: git, a file
// sync service, a peer-to-peer log. Nothing here knows of any of them. The
// caller chooses the order changes are applied in; the same bundle and the
// same ordered changes always give the same bundle.
//
// A change names one cell, one row or one property, so edits to different
// ones all survive. Two edits to one cell: the later in the caller's order
// stands. A row deleted by one side and edited by the other is kept, with the
// edit: a delete names the last change to the row its writer had seen, and an
// edit that isn't among those brings the row back. No edit disappears without
// someone choosing it. A second copy of a row that was deleted is no edit:
// only an insert that names the deletion puts it back.
//
// An erasure is final, and the other way round (SPEC section 15): an edit
// made by someone who hadn't seen it goes with what was erased, wherever in
// the order it comes. `settle.ts` works out which changes stand.

import { agreedWordings } from "./agreed.js";
import { answers } from "./answers.js";
import { AFTER_ERASING, Erased, eraseInBundle, erasures, withoutErased } from "./erase.js";
import { newId } from "./id.js";
import { settled, type SettledChange } from "./settle.js";
import type { Answer, BundleMeta, CellFormula, Erasure, Field, AgreedWording, HeldEntry, ParsedBundle, ParsedTable, Row, View } from "./types.js";

/** A table's content, for a table added whole. */
export interface TableContent {
  schema: ParsedTable["schema"];
  rows: Row[];
  views: View[];
  meta: ParsedTable["meta"];
  bodies?: Record<string, string>;
  cells?: CellFormula[];
  /** Its held entries (SPEC section 4, "Held entries"). */
  heldEntries?: HeldEntry[];
  /** What its forms' consents said (SPEC section 4, "Text in a form"). */
  agreed?: AgreedWording[];
  /** What's kept of each answer its forms took (SPEC section 4, "What is kept of an answer"). */
  answers?: Answer[];
  /** What was erased from it (SPEC section 15). */
  erased?: Erasure[];
}

/** What a change to a row says of itself, for a later one to have seen or not. */
export interface RowChangeNames {
  /** This change's own name: random, one for everything a diff finds. */
  change: string;
  /** The last changes to the row its writer had seen; absent when there were none. */
  saw?: string[];
}

export type BundleChange =
  /** `after`: the erasures of this field its writer had seen (SPEC section 15). */
  | ({ op: "set"; table: string; row: string; field: string; to?: unknown; after?: string[] } & RowChangeNames)
  /** `saw`, with a `change`: the deletion it puts the row back after. Without, it's a row added. */
  | ({ op: "insert"; table: string; row: string; values: Row; after: string | null; page?: string; cells?: CellFormula[] } & Partial<RowChangeNames>)
  /** Never what the row held: whoever has it knows, and nobody else is told. */
  | ({ op: "delete"; table: string; row: string } & RowChangeNames)
  /** An edit whose value isn't to be had (erased since, or not for this reader): it counts as one, and changes no value. */
  | ({ op: "touch"; table: string; row: string } & RowChangeNames)
  | { op: "move"; table: string; row: string; after: string | null }
  | ({ op: "page"; table: string; row: string; to?: string } & RowChangeNames)
  | ({ op: "cell"; table: string; row: string; field: string; to?: CellFormula; after?: string[] } & RowChangeNames)
  | { op: "field"; table: string; name: string; to?: Field }
  | { op: "field-order"; table: string; names: string[] }
  | { op: "view"; table: string; id: string; to?: View }
  | { op: "view-order"; table: string; ids: string[] }
  | { op: "meta"; table: string | null; key: string; to?: unknown }
  | { op: "schema"; table: string; key: string; to?: unknown }
  /** A held entry (SPEC section 4, "Held entries"): held with `to`, taken out without. */
  | ({ op: "held"; table: string; id: string; to: HeldEntry } & Partial<RowChangeNames>)
  | { op: "held"; table: string; id: string; to?: undefined; change: string }
  /** What's kept of an answer (SPEC section 4, "What is kept of an answer"). */
  | { op: "answer"; table: string; id: string; to: Answer }
  /** Something erased for good (SPEC section 15). */
  | { op: "erase"; table: string; erasure: Erasure }
  /** A consent's wording (SPEC section 4, "Text in a form"): kept with `to`, taken out without. */
  | { op: "agreed"; table: string; id: string; to?: AgreedWording }
  | { op: "table-add"; table: string; content: TableContent }
  | { op: "table-remove"; table: string };

/** A table whose rows aren't in memory (read later, or held in the index) can't be compared. */
export class RowsNotLoadedError extends Error {
  constructor(table: string) {
    super(`table "${table}" doesn't have its rows in memory`);
    this.name = "RowsNotLoadedError";
  }
}

/** Stamped by whoever edits, so it never counts as a change: it would conflict on every save. */
const UNCOMPARED_META = new Set(["modified_at"]);

const isEmpty = (v: unknown) => v === undefined || v === null || v === "";

/** JSON with its object keys sorted, so one value always reads the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return v;
    const source = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(source).sort().map(k => [k, source[k]]));
  }) ?? "undefined";
}

const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || canonical(a) === canonical(b);

const copy = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

const computedOf = (table: ParsedTable) => new Set(table.schema.fields.filter(f => f.computed).map(f => f.name));

function storedRow(row: Row, computed: ReadonlySet<string>): Row {
  const out: Row = { ...row };
  for (const name of computed) delete out[name];
  return out;
}

/** The line that applies for each cell: the first, when a merge has left two (D54). */
function cellLines(cells: readonly CellFormula[] | undefined): Map<string, CellFormula> {
  const out = new Map<string, CellFormula>();
  for (const line of cells ?? []) {
    const key = `${line.id}\u0000${line.field}`;
    if (!out.has(key)) out.set(key, line);
  }
  return out;
}

const cellsOfRow = (cells: readonly CellFormula[] | undefined, row: string) => (cells ?? []).filter(c => c.id === row);

function assertLoaded(name: string, table: ParsedTable): void {
  if (table.indexed || table.loading) throw new RowsNotLoadedError(name);
}

/** Indices of a longest increasing run in `values`: the rows that needn't move. */
function longestIncreasing(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]!]! < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[i] = tails[low - 1]!;
    tails[low] = i;
  });
  const keep = new Set<number>();
  for (let at = tails.length > 0 ? tails[tails.length - 1]! : -1; at !== -1; at = previous[at]!) keep.add(at);
  return keep;
}

function diffProps(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  skip: ReadonlySet<string>,
  make: (key: string, to: unknown) => BundleChange,
): BundleChange[] {
  const out: BundleChange[] = [];
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    if (skip.has(key) || same(before[key], after[key])) continue;
    out.push(make(key, copy(after[key])));
  }
  return out;
}

function diffTable(name: string, was: ParsedTable, now: ParsedTable, change: string): BundleChange[] {
  assertLoaded(name, was);
  assertLoaded(name, now);
  const out: BundleChange[] = [];

  // Erasures first, and neither side as holding what they ended: it isn't a change that it's gone, or that an old copy has it still.
  const erased = erasures(was.erased, now.erased);
  const said = new Set((was.erased ?? []).map(e => e.id));
  for (const erasure of erased) if (!said.has(erasure.id)) out.push({ op: "erase", table: name, erasure: copy(erasure) });
  const before = withoutErased(was, erased);
  const after = withoutErased(now, erased);
  const ended = new Erased(erased, after.schema);
  /** What a change to a row names: itself, and the last changes to the row there have been here. */
  const namesOf = (row: string): { change: string; saw?: string[] } => {
    const last = before.changed?.[row]?.last;
    return { change, ...(last?.length ? { saw: [...last] } : {}) };
  };
  /** The changes that deleted a row, or took it out of the held entries: what putting it back names. */
  const takenOut = (row: string): string[] => [...(before.changed?.[row]?.deleted ?? []), ...(before.changed?.[row]?.taken ?? [])];
  /** The erasures of a row's field that what's there now came after. */
  const erasuresSeen = (row: string, field: string, named: unknown): { after?: string[] } => {
    const mine = ended.of(row, field).filter(id => Array.isArray(named) && named.includes(id));
    return mine.length > 0 ? { after: mine } : {};
  };

  // Fields first, so a change to a new field's cells has its field.
  const beforeFields = new Map(before.schema.fields.map(f => [f.name, f]));
  const afterFields = new Map(after.schema.fields.map(f => [f.name, f]));
  for (const field of after.schema.fields) {
    if (!same(beforeFields.get(field.name), field)) out.push({ op: "field", table: name, name: field.name, to: copy(field) });
  }
  for (const fieldName of beforeFields.keys()) {
    if (!afterFields.has(fieldName)) out.push({ op: "field", table: name, name: fieldName });
  }
  const keptFields = before.schema.fields.map(f => f.name).filter(n => afterFields.has(n));
  const shownFields = after.schema.fields.map(f => f.name);
  if (!same(keptFields, shownFields.filter(n => beforeFields.has(n)))) {
    out.push({ op: "field-order", table: name, names: shownFields });
  }
  out.push(
    ...diffProps(before.schema, after.schema, new Set(["fields"]), (key, to) => ({
      op: "schema",
      table: name,
      key,
      ...(to === undefined ? {} : { to }),
    })),
  );

  const computed = new Set([...computedOf(before), ...computedOf(after)]);
  const beforeRows = new Map(before.rows.map(r => [r.id, r]));
  const afterRows = new Map(after.rows.map(r => [r.id, r]));

  for (const row of before.rows) {
    if (!afterRows.has(row.id)) out.push({ op: "delete", table: name, row: row.id, ...namesOf(row.id) });
  }

  // An entry added as a row is taken out before its row is put in, which says so: it's no copy of one deleted.
  const heldBefore = before.heldEntries?.length ? heldById(before) : new Map<string, HeldEntry>();
  const heldNow = after.heldEntries?.length ? heldById(after) : new Map<string, HeldEntry>();
  for (const id of heldBefore.keys()) if (!heldNow.has(id)) out.push({ op: "held", table: name, id, change });

  // Rows kept: those out of order move, after the row now before them.
  const beforeIndex = new Map(before.rows.map((r, i) => [r.id, i]));
  const kept = after.rows.filter(r => beforeRows.has(r.id));
  const staying = longestIncreasing(kept.map(r => beforeIndex.get(r.id)!));
  const movers = new Set(kept.filter((_, i) => !staying.has(i)).map(r => r.id));

  after.rows.forEach((row, i) => {
    const previous = i === 0 ? null : after.rows[i - 1]!.id;
    const old = beforeRows.get(row.id);
    if (old === undefined) {
      const page = after.bodies?.[row.id];
      const cells = cellsOfRow(after.cells, row.id);
      const back = [...takenOut(row.id), ...(heldBefore.has(row.id) && !heldNow.has(row.id) ? [change] : [])];
      out.push({
        op: "insert",
        table: name,
        row: row.id,
        values: copy(storedRow(row, computed)),
        after: previous,
        ...(page === undefined ? {} : { page }),
        ...(cells.length ? { cells: copy(cells) } : {}),
        ...(back.length > 0 ? { change, saw: back } : {}),
      });
      return;
    }
    if (movers.has(row.id)) out.push({ op: "move", table: name, row: row.id, after: previous });
    for (const field of new Set([...Object.keys(row), ...Object.keys(old)])) {
      if (field === "id" || field === AFTER_ERASING || computed.has(field) || same(old[field], row[field])) continue;
      out.push({ op: "set", table: name, row: row.id, field, ...(isEmpty(row[field]) ? {} : { to: copy(row[field]) }), ...namesOf(row.id), ...erasuresSeen(row.id, field, row[AFTER_ERASING]) });
    }
    if (!same(before.bodies?.[row.id], after.bodies?.[row.id])) {
      const to = after.bodies?.[row.id];
      out.push({ op: "page", table: name, row: row.id, ...(to === undefined ? {} : { to }), ...namesOf(row.id) });
    }
  });

  const beforeCells = cellLines(before.cells);
  const afterCells = cellLines(after.cells);
  for (const [key, line] of afterCells) {
    if (!beforeRows.has(line.id) || same(beforeCells.get(key), line)) continue;
    out.push({ op: "cell", table: name, row: line.id, field: line.field, to: copy(line), ...namesOf(line.id), ...erasuresSeen(line.id, line.field, line[AFTER_ERASING]) });
  }
  for (const [key, line] of beforeCells) {
    if (!afterRows.has(line.id) || afterCells.has(key)) continue;
    out.push({ op: "cell", table: name, row: line.id, field: line.field, ...namesOf(line.id), ...erasuresSeen(line.id, line.field, line[AFTER_ERASING]) });
  }

  const beforeViews = new Map(before.views.map(v => [v.id, v]));
  const afterViews = new Map(after.views.map(v => [v.id, v]));
  for (const view of after.views) {
    if (!same(beforeViews.get(view.id), view)) out.push({ op: "view", table: name, id: view.id, to: copy(view) });
  }
  for (const id of beforeViews.keys()) if (!afterViews.has(id)) out.push({ op: "view", table: name, id });
  const keptViews = before.views.map(v => v.id).filter(id => afterViews.has(id));
  const shownViews = after.views.map(v => v.id);
  if (!same(keptViews, shownViews.filter(id => beforeViews.has(id)))) out.push({ op: "view-order", table: name, ids: shownViews });

  out.push(
    ...diffProps(before.meta as Record<string, unknown>, after.meta as Record<string, unknown>, UNCOMPARED_META, (key, to) => ({
      op: "meta",
      table: name,
      key,
      ...(to === undefined ? {} : { to }),
    })),
  );
  out.push(...diffHeld(name, before, after, change));
  out.push(...diffAgreed(name, before, after));
  if (after.answers?.length) {
    const kept = new Map(answers(before).map(a => [a.id, a]));
    for (const now of answers(after)) {
      const was = kept.get(now.id);
      // No longer kept longer: said, as a change that leaves it out says nothing of it (one made without knowing).
      const a = was?.longer !== undefined && now.longer === undefined && now.until !== undefined ? { ...now, longer: now.until } : now;
      if (!same(was, a)) out.push({ op: "answer", table: name, id: a.id, to: copy(a) });
    }
  }
  return out;
}

function diffAgreed(name: string, before: ParsedTable, after: ParsedTable): BundleChange[] {
  if (!before.agreed?.length && !after.agreed?.length) return [];
  const was = new Map(agreedWordings(before).map((w) => [w.id, w]));
  const now = new Map(agreedWordings(after).map((w) => [w.id, w]));
  const out: BundleChange[] = [];
  for (const id of was.keys()) if (!now.has(id)) out.push({ op: "agreed", table: name, id });
  for (const [id, wording] of now) if (!same(was.get(id), wording)) out.push({ op: "agreed", table: name, id, to: copy(wording) });
  return out;
}

/** The first held line for each id: the one that's used. */
function heldById(table: ParsedTable): Map<string, HeldEntry> {
  const out = new Map<string, HeldEntry>();
  for (const e of table.heldEntries ?? []) if (!out.has(e.id)) out.set(e.id, e);
  return out;
}

/** Entries held, or held again with something else said of them. Those taken out are said before the rows (diffTable). */
function diffHeld(name: string, before: ParsedTable, after: ParsedTable, change: string): BundleChange[] {
  if (!after.heldEntries?.length) return [];
  const was = heldById(before);
  const rows = new Set(after.rows.map(r => r.id));
  const out: BundleChange[] = [];
  for (const [id, entry] of heldById(after)) {
    if (rows.has(id) || same(was.get(id), entry)) continue;
    if (was.has(id)) out.push({ op: "held", table: name, id, change });
    const seen = before.changed?.[id];
    const back = [...(seen?.deleted ?? []), ...(seen?.taken ?? []), ...(was.has(id) ? [change] : [])];
    out.push({ op: "held", table: name, id, to: copy(entry), ...(back.length > 0 ? { change, saw: back } : {}) });
  }
  return out;
}

/**
 * What changed from `before` to `after`, as values that can be stored or sent.
 *
 * `before` is the bundle as these changes' writer last had it with everyone
 * else's applied (`applyChanges`' answer): it knows which changes to each row
 * that was (`ParsedTable.changed`), which these then name. Give its answer
 * back as `before` next time, or what was seen is forgotten and a delete
 * reads as made without having seen the row's last edit.
 */
export function diffBundle(before: ParsedBundle, after: ParsedBundle, options: { change?: string } = {}): BundleChange[] {
  const change = options.change ?? newId();
  const out: BundleChange[] = [];
  for (const [name, table] of Object.entries(after.tables)) {
    const old = before.tables[name];
    if (old !== undefined) {
      out.push(...diffTable(name, old, table, change));
      continue;
    }
    assertLoaded(name, table);
    const { schema, rows, views, meta, bodies, cells, heldEntries, agreed, answers: kept, erased } = withoutErased(table);
    out.push({
      op: "table-add",
      table: name,
      content: copy({ schema, rows, views, meta, ...(bodies ? { bodies } : {}), ...(cells ? { cells } : {}), ...(heldEntries?.length ? { heldEntries } : {}), ...(agreed?.length ? { agreed } : {}), ...(kept?.length ? { answers: kept } : {}), ...(erased?.length ? { erased } : {}) }),
    });
  }
  for (const name of Object.keys(before.tables)) if (!(name in after.tables)) out.push({ op: "table-remove", table: name });
  out.push(
    ...diffProps(before.meta as Record<string, unknown>, after.meta as Record<string, unknown>, UNCOMPARED_META, (key, to) => ({
      op: "meta",
      table: null,
      key,
      ...(to === undefined ? {} : { to }),
    })),
  );
  return out;
}

/** From how many rows put in one after another on, their places are found all together. */
const MANY_INSERTS = 64;

/** Put rows in, in this order, each as one alone is: after the row it names, first where that's null, last where there's none by that name; one there already stays as it is. */
function placeMany(table: ParsedTable, inserts: readonly { row: string; values: Row; after: string | null; page?: string; cells?: CellFormula[] }[]): void {
  // Each row's next, so a row is put in without moving the others.
  const byId = new Map<string, { row: Row; next: string | null }>();
  let first: string | null = null;
  let last: string | null = null;
  const put = (row: Row, after: string | null) => {
    const at = after === null ? null : byId.has(after) ? after : last;
    const next = at === null ? first : byId.get(at)!.next;
    byId.set(row.id, { row, next });
    if (at === null) first = row.id;
    else byId.get(at)!.next = row.id;
    if (next === null) last = row.id;
  };
  for (const row of table.rows) {
    // Two rows with one id (a file made by hand): what the map can't hold is placed one at a time.
    if (byId.has(row.id)) return void inserts.forEach((c) => table.rows.some((r) => r.id === c.row) || takeIn(table, c));
    put(row, last);
  }
  for (const c of inserts) {
    if (byId.has(c.row)) continue;
    put(copy(c.values), c.after);
    besideRow(table, c);
  }
  const rows: Row[] = [];
  for (let id = first as string | null; id !== null; ) {
    const node: { row: Row; next: string | null } = byId.get(id)!;
    rows.push(node.row);
    id = node.next;
  }
  table.rows = rows;
}

function takeIn(table: ParsedTable, change: { row: string; values: Row; after: string | null; page?: string; cells?: CellFormula[] }): void {
  placeAfter(table.rows, copy(change.values), change.after);
  besideRow(table, change);
}

/** What comes in with a row: its page and its cells' lines. A held entry with its id is added by it, and goes. */
function besideRow(table: ParsedTable, change: { row: string; page?: string; cells?: CellFormula[] }): void {
  if (table.heldEntries?.some(e => e.id === change.row)) table.heldEntries = table.heldEntries.filter(e => e.id !== change.row);
  if (change.page !== undefined) (table.bodies ??= {})[change.row] = change.page;
  if (change.cells?.length) table.cells = [...(table.cells ?? []), ...copy(change.cells)];
}

function placeAfter(rows: Row[], row: Row, after: string | null): void {
  const at = after === null ? -1 : rows.findIndex(r => r.id === after);
  // Its neighbour has gone: the end, the same place on every device.
  if (after !== null && at === -1) rows.push(row);
  else rows.splice(at + 1, 0, row);
}

function setProp(target: Record<string, unknown>, key: string, to: unknown): void {
  if (to === undefined) delete target[key];
  else target[key] = copy(to);
}

/**
 * The bundle with these changes applied, in this order. The bundle given isn't
 * changed. An edit can bring back a row deleted among the same changes; what
 * a row deleted by an earlier call held is gone, so an edit that may bring one
 * back is applied with the delete (`needsEarlier` says when).
 */
export function applyChanges(bundle: ParsedBundle, changes: readonly BundleChange[]): ParsedBundle {
  const standing = settled(bundle, changes);
  return withChanged(applySettled(bundle, standing.changes), standing.changed);
}

/** The bundle, each table knowing the changes made to its rows. */
export function withChanged(bundle: ParsedBundle, changed: ReadonlyMap<string, ParsedTable["changed"]>): ParsedBundle {
  const tables = { ...bundle.tables };
  for (const [name, seen] of changed) {
    const table = tables[name];
    if (!table || (seen === undefined && table.changed === undefined)) continue;
    const { changed: _, ...rest } = table;
    tables[name] = seen === undefined ? rest : { ...rest, changed: seen };
  }
  return { ...bundle, tables };
}

/** Changes that stand (settle.ts), applied. */
export function applySettled(bundle: ParsedBundle, changes: readonly SettledChange[]): ParsedBundle {
  let out: ParsedBundle = { ...bundle, meta: { ...bundle.meta } as BundleMeta, tables: {} };
  // Only what the changes reach is new: a table, row or view they don't touch
  // stays the same object, so a view showing it has nothing to draw again.
  const opsOn = new Map<string, Set<SettledChange["op"]>>();
  for (const c of changes) {
    if (c.table === null) continue;
    if (!opsOn.has(c.table)) opsOn.set(c.table, new Set());
    opsOn.get(c.table)!.add(c.op);
  }
  for (const [name, table] of Object.entries(bundle.tables)) {
    const ops = opsOn.get(name);
    if (!ops) {
      out.tables[name] = table;
      continue;
    }
    assertLoaded(name, table);
    const touchesSchema = ops.has("field") || ops.has("field-order") || ops.has("schema");
    const touchesViews = ops.has("view") || ops.has("view-order");
    out.tables[name] = {
      ...table,
      schema: touchesSchema ? copy(table.schema) : table.schema,
      rows: [...table.rows],
      views: touchesViews ? copy(table.views) : table.views,
      meta: ops.has("meta") ? { ...table.meta } : table.meta,
      ...(table.bodies ? { bodies: { ...table.bodies } } : {}),
      ...(table.cells ? { cells: [...table.cells] } : {}),
      ...(table.heldEntries ? { heldEntries: [...table.heldEntries] } : {}),
      ...(table.agreed ? { agreed: [...table.agreed] } : {}),
      ...(table.answers ? { answers: [...table.answers] } : {}),
    };
  }
  // Rows copied so far: a row is copied once, the first time a change writes to it.
  const owned = new WeakSet<Row>();
  const writable = (table: ParsedTable, at: number): Row => {
    const row = table.rows[at]!;
    if (owned.has(row)) return row;
    const mine = { ...row };
    owned.add(mine);
    table.rows[at] = mine;
    return mine;
  };
  // Rows deleted so far, so an edit made without seeing the delete can bring one back.
  const removed = new Map<string, { values: Row; page?: string; cells?: CellFormula[] }>();
  const removedKey = (table: string, row: string) => `${table}\u0000${row}`;

  const rowFor = (table: ParsedTable, tableName: string, id: string): Row | undefined => {
    const at = table.rows.findIndex(r => r.id === id);
    if (at !== -1) return writable(table, at);
    const gone = removed.get(removedKey(tableName, id));
    if (!gone) return undefined;
    removed.delete(removedKey(tableName, id));
    const back = copy(gone.values);
    owned.add(back);
    table.rows.push(back);
    if (gone.page !== undefined) (table.bodies ??= {})[id] = gone.page;
    if (gone.cells?.length) table.cells = [...(table.cells ?? []), ...copy(gone.cells)];
    return back;
  };

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i]!;
    if (change.op === "meta" && change.table === null) {
      setProp(out.meta as Record<string, unknown>, change.key, change.to);
      continue;
    }
    const name = change.table as string;
    if (change.op === "table-add") {
      out.tables[name] = { ...copy(change.content), path: `${bundle.path}/tables/${name}` } as ParsedTable;
      continue;
    }
    if (change.op === "table-remove") {
      delete out.tables[name];
      continue;
    }
    const table = out.tables[name];
    if (table === undefined) continue;

    switch (change.op) {
      case "set": {
        const row = rowFor(table, name, change.row);
        if (row) setProp(row, change.field, change.to);
        break;
      }
      case "insert": {
        // Many in a row (the rest of a large table, come at once): each found its place by looking through every row,
        // which for half of 100,000 rows took 50 seconds.
        const run: Extract<SettledChange, { op: "insert" }>[] = [change];
        for (let next = changes[i + run.length]; next?.op === "insert" && next.table === name; next = changes[i + run.length]) run.push(next);
        if (run.length >= MANY_INSERTS) {
          placeMany(table, run);
          for (const c of run) removed.delete(removedKey(name, c.row));
          i += run.length - 1;
          break;
        }
        if (table.rows.some(r => r.id === change.row)) break;
        removed.delete(removedKey(name, change.row));
        takeIn(table, change);
        break;
      }
      case "delete": {
        const at = table.rows.findIndex(r => r.id === change.row);
        if (at === -1) break;
        const row = table.rows[at]!;
        const cells = cellsOfRow(table.cells, change.row);
        const page = table.bodies?.[change.row];
        removed.set(removedKey(name, change.row), {
          values: row,
          ...(page === undefined ? {} : { page }),
          ...(cells.length ? { cells } : {}),
        });
        table.rows.splice(at, 1);
        if (table.bodies) delete table.bodies[change.row];
        if (cells.length) table.cells = table.cells!.filter(c => c.id !== change.row);
        break;
      }
      case "touch":
        rowFor(table, name, change.row);
        break;
      case "erase": {
        // One after another in one table, taken out together.
        const more = [change.erasure];
        for (let next = changes[i + 1]; next?.op === "erase" && next.table === name; next = changes[i + 1]) {
          more.push(next.erasure);
          i++;
        }
        // What a row deleted among these changes held is erased too, and the attachments only it pointed at.
        const deleted = more.flatMap(e => (e.field === undefined && removed.get(removedKey(name, e.row))?.values) || []);
        for (const e of more) if (e.field === undefined) removed.delete(removedKey(name, e.row));
        out = eraseInBundle(deleted.length > 0 ? { ...out, tables: { ...out.tables, [name]: { ...table, rows: [...table.rows, ...deleted] } } } : out, name, more);
        for (const [key, gone] of removed) {
          if (!key.startsWith(`${name}\u0000`)) continue;
          const left = withoutErased({ ...out.tables[name]!, rows: [gone.values], cells: gone.cells ?? [] });
          removed.set(key, { ...gone, values: left.rows[0]!, cells: left.cells ?? [] });
        }
        break;
      }
      case "answer": {
        const kept = table.answers ?? [];
        // Known already: the earlier of two last days stands (answers.ts).
        const [one] = answers({ answers: [...kept.filter(a => a.id === change.id), copy(change.to)] });
        table.answers = kept.some(a => a.id === change.id) ? kept.map(a => (a.id === change.id ? one! : a)) : [...kept, one!];
        break;
      }
      case "move": {
        const at = table.rows.findIndex(r => r.id === change.row);
        if (at === -1) break;
        const [row] = table.rows.splice(at, 1);
        placeAfter(table.rows, row!, change.after);
        break;
      }
      case "page": {
        if (!rowFor(table, name, change.row)) break;
        if (change.to === undefined) {
          if (table.bodies) delete table.bodies[change.row];
        } else (table.bodies ??= {})[change.row] = change.to;
        break;
      }
      case "cell": {
        if (!rowFor(table, name, change.row)) break;
        const rest = (table.cells ?? []).filter(c => !(c.id === change.row && c.field === change.field));
        table.cells = change.to ? [...rest, copy(change.to)] : rest;
        break;
      }
      case "field": {
        const at = table.schema.fields.findIndex(f => f.name === change.name);
        if (change.to === undefined) {
          if (at !== -1) table.schema.fields.splice(at, 1);
        } else if (at === -1) table.schema.fields.push(copy(change.to));
        else table.schema.fields[at] = copy(change.to);
        break;
      }
      case "field-order": {
        const rank = new Map(change.names.map((n, i) => [n, i]));
        const ranked = (f: Field, i: number) => rank.get(f.name) ?? change.names.length + i;
        table.schema.fields = table.schema.fields
          .map((f, i) => [ranked(f, i), f] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, f]) => f);
        break;
      }
      case "view": {
        const at = table.views.findIndex(v => v.id === change.id);
        if (change.to === undefined) {
          if (at !== -1) table.views.splice(at, 1);
        } else if (at === -1) table.views.push(copy(change.to));
        else table.views[at] = copy(change.to);
        break;
      }
      case "view-order": {
        const rank = new Map(change.ids.map((id, i) => [id, i]));
        table.views = table.views
          .map((v, i) => [rank.get(v.id) ?? change.ids.length + i, v] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v);
        break;
      }
      case "meta":
        setProp(table.meta as Record<string, unknown>, change.key, change.to);
        break;
      case "held": {
        const held = table.heldEntries ?? [];
        if (change.to === undefined) {
          if (held.some(e => e.id === change.id)) table.heldEntries = held.filter(e => e.id !== change.id);
          break;
        }
        // Held already, or a row: two devices given one entry hold it once.
        if (change.to.id !== change.id || held.some(e => e.id === change.id) || table.rows.some(r => r.id === change.id)) break;
        table.heldEntries = [...held, copy(change.to)];
        break;
      }
      case "agreed": {
        const kept = table.agreed ?? [];
        const others = kept.filter(w => w.id !== change.id);
        if (change.to === undefined) {
          if (others.length < kept.length) table.agreed = others;
          break;
        }
        if (change.to.id !== change.id) break;
        // Kept already: the earlier of the two times stands.
        const [first] = agreedWordings({ agreed: [...kept.filter(w => w.id === change.id), copy(change.to)] });
        table.agreed = [...others, first!];
        break;
      }
      case "schema":
        setProp(table.schema as Record<string, unknown>, change.key, change.to);
        break;
    }
  }
  return out;
}
