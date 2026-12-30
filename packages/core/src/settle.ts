// Which of an ordered list of changes stand (changes.ts), worked out before
// any is applied: what a delete had seen, which insert is only another copy,
// and what an erasure ends. What comes out is applied as it is, in memory
// (`applyChanges`) or by the engine, so both follow one rule.

import type { BundleChange, TableContent } from "./changes.js";
import { AFTER_ERASING, Erased, erasures, withoutErased } from "./erase.js";
import { derivedFieldId } from "./fieldIds.js";
import type { CellFormula, Erasure, ParsedBundle, ParsedTable, Row, RowSeen, TableSchema } from "./types.js";

/** A row's change that stands. A delete's row goes; `touch` is an edit whose value doesn't count: it only brings its row back. */
export type SettledRowChange =
  | { op: "set"; table: string; row: string; field: string; to?: unknown }
  | { op: "insert"; table: string; row: string; values: Row; after: string | null; page?: string; cells?: CellFormula[] }
  | { op: "delete"; table: string; row: string }
  | { op: "touch"; table: string; row: string }
  | { op: "move"; table: string; row: string; after: string | null }
  | { op: "page"; table: string; row: string; to?: string }
  | { op: "cell"; table: string; row: string; field: string; to?: CellFormula };

export type SettledChange = SettledRowChange | Exclude<BundleChange, { op: SettledRowChange["op"] }>;

const union = (a: readonly string[] | undefined, b: readonly string[] | undefined): string[] => [...new Set([...(a ?? []), ...(b ?? [])])].sort();

/** One table, as its changes are walked. */
class Walk {
  readonly changed: Map<string, RowSeen>;
  /** Everything erased of it, by any change of the list, however late. */
  erased: Erased;
  /** Erased rows whose erasure has been reached: nothing for them counts. Before it, they hold their place and no value. */
  readonly over: Set<string>;
  /** Rows a change of this list deleted: what they held is at hand, so an edit can bring them back. */
  readonly here = new Set<string>();
  /** The erasures each row names, as its changes add to them. */
  private readonly named = new Map<string, string[]>();
  /** The table's rows before these changes, made once it's asked; and those the changes put in or took out. */
  private present: Set<string> | null = null;
  private readonly moved = new Map<string, boolean>();

  constructor(
    public table: Pick<ParsedTable, "rows" | "changed" | "schema">,
    erased: readonly Erasure[],
    said: readonly Erasure[],
    fields: Pick<TableSchema, "fields">,
  ) {
    this.changed = new Map(Object.entries(table.changed ?? {}));
    this.erased = new Erased(erased, fields);
    this.over = new Set(said.filter((e) => e.field === undefined).map((e) => e.row));
  }

  hasRow(id: string): boolean {
    const now = this.moved.get(id);
    if (now !== undefined) return now;
    this.present ??= new Set(this.table.rows.map((r) => r.id));
    return this.present.has(id);
  }

  put(id: string): void {
    this.moved.set(id, true);
  }

  gone(id: string): void {
    this.moved.set(id, false);
  }

  names(id: string, more: readonly string[]): string[] {
    const was = this.named.get(id) ?? (this.table.rows.find((r) => r.id === id)?.[AFTER_ERASING] as string[] | undefined);
    const now = union(was, more);
    this.named.set(id, now);
    return now;
  }
}

/**
 * Every name each field has had: its table's schema's, and those its changes
 * give it. A value set before a rename is under the old one.
 */
function everyName(schema: Pick<TableSchema, "fields">, changes: readonly BundleChange[], name: string): Pick<TableSchema, "fields"> {
  const fields = [...schema.fields];
  const had = new Set(fields.map((f) => f.name));
  const add = (f: TableSchema["fields"][number]) => {
    if (had.has(f.name)) return;
    had.add(f.name);
    fields.push(f.id ? f : { ...f, id: derivedFieldId(f.name) });
  };
  for (const c of changes) {
    if (c.table !== name) continue;
    if (c.op === "field" && c.to) add(c.to);
    if (c.op === "table-add") c.content.schema.fields.forEach(add);
  }
  return { fields };
}

export function settled(bundle: ParsedBundle, changes: readonly BundleChange[]): { changes: SettledChange[]; changed: Map<string, Record<string, RowSeen> | undefined> } {
  // What's erased is erased for the whole list, wherever in it that's said.
  const erasedIn = new Map<string, Erasure[]>();
  const alsoErased = (name: string, more: readonly Erasure[] | undefined) => {
    if (more?.length) erasedIn.set(name, erasures(erasedIn.get(name), more));
  };
  for (const [name, table] of Object.entries(bundle.tables)) alsoErased(name, table.erased);
  for (const c of changes) {
    if (c.op === "erase") alsoErased(c.table, [c.erasure]);
    else if (c.op === "table-add") alsoErased(c.table, c.content.erased);
  }

  const walks = new Map<string, Walk>();
  const has = new Set(Object.keys(bundle.tables));
  const EMPTY = { rows: [], schema: { fields: [] } } as unknown as TableContent;
  const walkOf = (name: string): Walk => {
    let walk = walks.get(name);
    if (!walk) {
      const table = bundle.tables[name]!;
      const all = erasedIn.get(name) ?? [];
      walks.set(name, (walk = new Walk(table, all, table.erased ?? [], all.some((e) => e.field !== undefined) ? everyName(table.schema, changes, name) : table.schema)));
    }
    return walk;
  };

  const standing: SettledChange[] = [];
  for (const c of changes) {
    if (c.table === null || (c.op !== "table-add" && !has.has(c.table))) {
      if (c.table === null) standing.push(c);
      continue;
    }
    const name = c.table;
    if (c.op === "table-remove") {
      has.delete(name);
      walks.delete(name);
      standing.push(c);
      continue;
    }
    if (c.op === "table-add") {
      has.add(name);
      const all = erasedIn.get(name) ?? [];
      // Added whole: without what was erased of it, whenever, and saying so.
      const content = all.length > 0 ? contentWithout(c.content, all) : c.content;
      walks.set(name, new Walk({ ...EMPTY, ...content }, all, all, everyName(content.schema, changes, name)));
      standing.push(content === c.content ? c : { ...c, content });
      continue;
    }
    if (c.op === "erase") {
      if (c.erasure.field === undefined) {
        const w = walkOf(name);
        w.over.add(c.erasure.row);
        w.changed.delete(c.erasure.row);
        w.gone(c.erasure.row);
      }
      standing.push(c);
      continue;
    }
    if (c.op === "answer") {
      if (!walkOf(name).erased.rows.has(c.id)) standing.push(c);
      continue;
    }
    if (c.op !== "set" && c.op !== "insert" && c.op !== "delete" && c.op !== "move" && c.op !== "page" && c.op !== "cell" && c.op !== "touch" && c.op !== "held") {
      standing.push(c);
      continue;
    }

    const w = walkOf(name);
    const id = c.op === "held" ? c.id : c.row;
    if (w.over.has(id)) continue;
    const seen = w.changed.get(id);
    const saw = ("saw" in c && c.saw) || [];
    const dying = w.erased.rows.has(id);

    if (c.op === "move") {
      if (!seen?.deleted) standing.push(c);
      continue;
    }

    if (c.op === "delete") {
      // An edit whoever deleted it hadn't seen: that edit stands, and so does the row.
      if ((seen?.last ?? []).some((e) => !saw.includes(e))) continue;
      w.changed.set(id, { ...(seen?.taken ? { taken: seen.taken } : {}), deleted: union(seen?.deleted, [c.change]) });
      if (!seen?.deleted) {
        w.here.add(id);
        w.gone(id);
        standing.push({ op: "delete", table: name, row: id });
      }
      continue;
    }

    if (c.op === "insert" || (c.op === "held" && c.to)) {
      // Deleted, or taken out of the held entries: only what names that puts it back. Anything else is
      // another copy of it. Put back after a delete, it's as good as edited; added from the held
      // entries it isn't, since another device may add the same one.
      const out = seen?.deleted ?? seen?.taken;
      if (out) {
        if (!saw.some((x) => out.includes(x))) continue;
        w.changed.set(id, seen!.deleted && c.change !== undefined ? { last: [c.change] } : {});
        w.here.delete(id);
      }
      if (c.op === "held") {
        const to = dying ? null : w.erased.held(c.to!);
        if (to) standing.push({ ...c, to });
        continue;
      }
      const values = dying ? { id } : (w.erased.row(c.values) ?? { id });
      const { page, cells, change: _, saw: __, ...rest } = c;
      const kept = dying ? [] : (cells ?? []).filter((l) => w.erased.cell(l) !== null);
      standing.push({ ...rest, values, ...(page !== undefined && !dying ? { page } : {}), ...(kept.length > 0 ? { cells: kept } : {}) });
      w.put(id);
      continue;
    }

    if (c.op === "held") {
      // Taken out. Unless it's a row by now (someone added it), it stays out as a deleted row does.
      if (!w.hasRow(id)) w.changed.set(id, { ...seen, taken: union(seen?.taken, [c.change]) });
      standing.push(c);
      continue;
    }

    // An edit. To a row deleted before this list, there's nothing left to bring back.
    if (seen?.deleted && !w.here.has(id)) continue;
    w.changed.set(id, { last: union((seen?.last ?? []).filter((e) => !saw.includes(e)), [c.change]) });
    if (seen?.deleted) {
      w.here.delete(id);
      w.put(id);
    }
    const touch = { op: "touch", table: name, row: id } as const;
    if (dying || c.op === "touch") {
      standing.push(touch);
      continue;
    }
    if (c.op === "page") {
      standing.push({ op: "page", table: name, row: id, ...(c.to !== undefined ? { to: c.to } : {}) });
      continue;
    }
    if (c.op === "cell") {
      if (!w.erased.stands(id, c.field, c.after)) standing.push(touch);
      else standing.push({ op: "cell", table: name, row: id, field: c.field, ...(c.to !== undefined ? { to: c.to } : {}) });
      continue;
    }
    if (!w.erased.stands(id, c.field, c.after)) {
      standing.push(touch);
      continue;
    }
    standing.push({ op: "set", table: name, row: id, field: c.field, ...(c.to !== undefined ? { to: c.to } : {}) });
    if (c.after?.length) standing.push({ op: "set", table: name, row: id, field: AFTER_ERASING, to: w.names(id, c.after) });
  }

  const changed = new Map(
    [...walks].map(([name, w]) => {
      const seen = [...w.changed].filter(([, s]) => Object.keys(s).length > 0);
      return [name, seen.length > 0 ? Object.fromEntries(seen) : undefined];
    }),
  );
  return { changes: standing, changed };
}

/**
 * Whether these changes can only be applied right together with the ones
 * already in `bundle`: an edit to a row deleted there may bring it back, and
 * what the row held isn't kept. Whoever keeps a table to apply changes to as
 * they come then applies all of them again, from the start.
 */
export function needsEarlier(bundle: ParsedBundle, changes: readonly BundleChange[]): boolean {
  return changes.some((c) => (c.op === "set" || c.op === "page" || c.op === "cell" || c.op === "touch") && bundle.tables[c.table]?.changed?.[c.row]?.deleted !== undefined);
}

/** A table's content without what `all` says was erased, saying so. */
function contentWithout(content: TableContent, all: readonly Erasure[]): TableContent {
  const { path: _, ...rest } = withoutErased({ ...content, path: "" } as ParsedTable, all);
  return rest as TableContent;
}
