// Erasing (SPEC section 15): a row, or one field of a row, forgotten for good.
// What was erased is said in a table's `erased.ndjson`, and from then on
// nothing for it counts, wherever it turns up again: a copy merged back in, a
// line that couldn't be read, a change made by someone who hadn't seen it.
//
// Pure: `without…` takes something and gives it back without what was erased,
// the same object when there was nothing in it. `eraseFiles.ts` does the same
// to a table's files.

import type { BundleChange } from "./changes.js";
import type { EditEvent, RowCells } from "./edit-log.js";
import { derivedFieldId } from "./fieldIds.js";
import { newId } from "./id.js";
import { rowIdOfBodyFile } from "./layout.js";
import type { CellFormula, Erasure, HeldEntry, ParsedBundle, ParsedTable, Row, TableSchema, ValidationError } from "./types.js";

/** The file, in its table's folder. */
export const ERASED_FILE = "erased.ndjson";

/**
 * The key of a row, a `cells/` line or a history event that names the
 * erasures its values came after. A value of an erased field counts only when
 * it names every erasure of that field: anything else was written by someone
 * who hadn't seen it.
 */
export const AFTER_ERASING = "erased.after";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

/** A line as an erasure: null when it isn't one. */
export function erasureOf(v: unknown): Erasure | null {
  if (!isObject(v)) return null;
  const { id, row, field, on, reason } = v;
  if (!isText(id) || !isText(row) || !isText(on) || !isText(reason)) return null;
  if (field !== undefined && !isText(field)) return null;
  return { id, row, ...(field !== undefined ? { field } : {}), on, reason };
}

/** `erased.ndjson`'s lines, skip-and-collect as rows are: a line that isn't an erasure is kept in `unread`, as it was, and said. */
export function parseErasedText(raw: string, diagnostics: ValidationError[], unread: string[]): Erasure[] {
  const out: Erasure[] = [];
  raw.split("\n").forEach((line, i) => {
    if (line.trim().length === 0) return;
    let erasure: Erasure | null = null;
    try {
      erasure = erasureOf(JSON.parse(line));
    } catch {
      erasure = null;
    }
    if (erasure) return void out.push(erasure);
    diagnostics.push({ rowIndex: i, code: "erased.line-unreadable", file: ERASED_FILE, text: line, message: `${ERASED_FILE}: line ${i + 1} doesn't say what was erased, and is kept as it is: ${line.slice(0, 60)}` });
    unread.push(line);
  });
  return out;
}

/** Erasures once each, by `id`, oldest first and then by `id`: the same order whoever writes them. */
export function erasures(...lists: (readonly Erasure[] | undefined)[]): Erasure[] {
  const byId = new Map<string, Erasure>();
  for (const list of lists) for (const e of list ?? []) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The file's text for a table: every erasure once, then the lines that couldn't be read. Null when nothing was ever erased. */
export function erasedText(table: Pick<ParsedTable, "erased" | "unreadErased">): string | null {
  const lines = [...erasures(table.erased).map(({ id, row, field, on, reason }) => JSON.stringify({ id, row, ...(field !== undefined ? { field } : {}), on, reason })), ...new Set(table.unreadErased ?? [])];
  return lines.length === 0 ? null : lines.join("\n") + "\n";
}

/** What to erase: a row, or one of its fields by name. */
export interface ToErase {
  row: string;
  field?: string;
}

/** A field's id: its own, or the one its name derives (D62). */
const idOfField = (f: { id?: string; name: string }): string => (isText(f.id) ? f.id : derivedFieldId(f.name));

/** New erasures of `what` in a table with this schema. Throws for a field the table hasn't: nothing would be erased, and nobody told. */
export function newErasures(schema: Pick<TableSchema, "fields">, what: readonly ToErase[], given: { on: string; reason: Erasure["reason"]; id?: () => string }): Erasure[] {
  const id = given.id ?? newId;
  return what.map(({ row, field }) => {
    if (field === undefined) return { id: id(), row, on: given.on, reason: given.reason };
    const f = schema.fields.find((x) => x.name === field);
    if (!f) throw new Error(`there's no field ${JSON.stringify(field)} to erase`);
    return { id: id(), row, field: idOfField(f), on: given.on, reason: given.reason };
  });
}

/** A letter, digit, `-` or `_`: what an id is made of, so what can't be beside one that's named. */
const WORD = /[\p{L}\p{N}_-]/u;

/** Whether a text that can't be read names `word`, whole: `p1` isn't named by `p10`. */
export function names(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = [...text.slice(Math.max(0, at - 2), at)].at(-1) ?? "";
    const after = [...text.slice(at + word.length, at + word.length + 2)][0] ?? "";
    if (!WORD.test(before) && !WORD.test(after)) return true;
  }
  return false;
}

/** What was erased from a table, ready to ask of its rows, lines and events. */
export class Erased {
  readonly rows = new Set<string>();
  /** The erasures of each erased field, by row and then by the field's id. */
  private readonly fields = new Map<string, Map<string, string[]>>();
  /** Each field's id by its name; a name the table hasn't is a field renamed or removed since. */
  private readonly ids: Map<string, string>;
  /** Whether every id is text a JSON file writes as it is, so a file without it anywhere needn't be read. */
  private readonly plain: boolean;

  constructor(erased: readonly Erasure[] | undefined, schema: Pick<TableSchema, "fields">) {
    for (const e of erased ?? []) {
      if (e.field === undefined) {
        this.rows.add(e.row);
        continue;
      }
      let mine = this.fields.get(e.row);
      if (!mine) this.fields.set(e.row, (mine = new Map()));
      mine.set(e.field, [...(mine.get(e.field) ?? []), e.id]);
    }
    for (const row of this.rows) this.fields.delete(row);
    this.ids = new Map(schema.fields.map((f) => [f.name, idOfField(f)]));
    this.plain = [...this.named()].every((id) => /^[\x20-\x7e]*$/.test(id) && !/["\\]/.test(id));
  }

  get none(): boolean {
    return this.rows.size === 0 && this.fields.size === 0;
  }

  /** Whether only whole rows were erased. */
  get onlyRows(): boolean {
    return this.fields.size === 0;
  }

  /** Every row something was erased of. */
  *named(): Iterable<string> {
    yield* this.rows;
    yield* this.fields.keys();
  }

  /** Whether something of this row was erased. */
  has(row: string): boolean {
    return this.rows.has(row) || this.fields.has(row);
  }

  /** Whether a text could hold a line for anything erased: false says it needn't be read. */
  mayBeIn(text: string): boolean {
    if (this.none) return false;
    if (!this.plain || text.includes("\\u")) return true;
    for (const id of this.named()) if (text.includes(id)) return true;
    return false;
  }

  /** Whether a line nobody could read has to go: it names a row something was erased of, and what else it says can't be told. */
  inUnreadable(text: string): boolean {
    for (const id of this.named()) if (names(text, id)) return true;
    return false;
  }

  /** The erasures a value of this row's field has to name: none when it wasn't erased. */
  of(row: string, field: string): readonly string[] {
    const id = this.ids.get(field);
    return (id !== undefined && this.fields.get(row)?.get(id)) || [];
  }

  /**
   * Whether a value of a row's field stands, written by someone who had seen
   * the erasures `after`. In a row with an erased field, a name the table
   * hasn't may be that field's before it was renamed, so it goes too.
   */
  stands(row: string, field: string, after: unknown): boolean {
    if (this.rows.has(row)) return false;
    if (!this.fields.has(row)) return true;
    if (!this.ids.has(field)) return false;
    const seen = Array.isArray(after) ? after : [];
    return this.of(row, field).every((id) => seen.includes(id));
  }

  /** A row without its erased values; null for an erased row. */
  row(row: Row): Row | null {
    if (this.rows.has(row.id)) return null;
    if (!this.fields.has(row.id)) return row;
    const gone = Object.keys(row).filter((k) => k !== "id" && k !== AFTER_ERASING && !this.stands(row.id, k, row[AFTER_ERASING]));
    if (gone.length === 0) return row;
    const out: Row = { ...row };
    for (const k of gone) delete out[k];
    return out;
  }

  /** A `cells/` line; null when its row or its cell was erased. */
  cell(line: CellFormula): CellFormula | null {
    return this.stands(line.id, line.field, line[AFTER_ERASING]) ? line : null;
  }

  /** A held entry without its erased values; null for an erased one. */
  held(entry: HeldEntry): HeldEntry | null {
    if (!this.has(entry.id)) return entry;
    const row = this.row(entry.row);
    if (!row) return null;
    // Why it's held can quote a value, and what no field takes was asked for under a name: neither is kept.
    const { earlier, ...rest } = entry;
    if (row === entry.row && earlier === undefined && entry.reasons.every((r) => Object.keys(r.details ?? {}).length === 0)) return entry;
    return { ...rest, reasons: entry.reasons.map((r) => ({ ...r, details: {} })), row };
  }

  /** A history event without its erased values; null when nothing of it is left to say. */
  event(event: EditEvent): EditEvent | null {
    if (!this.has(event.row)) return event;
    if (this.rows.has(event.row)) return null;
    switch (event.op) {
      case "set":
      case "formula":
      case "note":
        return this.stands(event.row, event.field, event[AFTER_ERASING]) ? event : null;
      case "insert":
      case "delete": {
        const values = this.row({ ...event.values, id: event.row });
        if (!values) return null;
        if (!event.cells) return { ...event, values };
        const cells: RowCells = Object.fromEntries(Object.entries(event.cells).filter(([field, c]) => this.stands(event.row, field, c[AFTER_ERASING])));
        const { cells: _, ...rest } = event;
        return { ...rest, values, ...(Object.keys(cells).length > 0 ? { cells } : {}) };
      }
      default:
        return event;
    }
  }

  /** What the reader said of a line that has gone. */
  private saidOf(d: ValidationError): boolean {
    if (d.file === ERASED_FILE) return false;
    return (d.rowId !== undefined && this.rows.has(d.rowId)) || (d.text !== undefined && this.inUnreadable(d.text));
  }

  /** Lines of a file, each kept as it is, written again without what was erased, or left out; the same text when none changed. */
  private lines(text: string, line: (value: Record<string, unknown>) => unknown): string {
    if (!this.mayBeIn(text)) return text;
    let changed = false;
    const out: string[] = [];
    for (const raw of text.split("\n")) {
      if (raw.trim().length === 0) {
        out.push(raw);
        continue;
      }
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        value = undefined;
      }
      const next = isObject(value) ? line(value) : undefined;
      if (next === value && next !== undefined) out.push(raw);
      else if (next === undefined && !this.inUnreadable(raw)) out.push(raw);
      else {
        changed = true;
        if (next !== undefined && next !== null) out.push(JSON.stringify(next));
      }
    }
    return changed ? out.join("\n") : text;
  }

  /** A rows file's text. */
  rowsText(text: string): string {
    return this.lines(text, (v) => (isText(v["id"]) ? this.row(v as Row) : undefined));
  }

  /** A `cells/` file's text. */
  cellsText(text: string): string {
    return this.lines(text, (v) => (isText(v["id"]) && isText(v["field"]) ? this.cell(v as CellFormula) : undefined));
  }

  /** `held.ndjson`'s text. */
  heldText(text: string): string {
    return this.lines(text, (v) => (isText(v["id"]) && isObject(v["row"]) && Array.isArray(v["reasons"]) && v["reasons"].every(isObject) ? this.held(v as unknown as HeldEntry) : undefined));
  }

  /** `answers.ndjson`'s text: an answer's line goes with its row, and holds no field's value. */
  answersText(text: string): string {
    return this.lines(text, (v) => (isText(v["id"]) ? (this.rows.has(v["id"]) ? null : v) : undefined));
  }

  /**
   * A history file's text. An event of a kind this reader doesn't know, for a
   * row something was erased of, goes: it may hold the value.
   */
  historyText(text: string): string {
    return this.lines(text, (v) => {
      if (!isText(v["row"])) return undefined;
      if (!this.has(v["row"])) return v;
      const event = v as unknown as EditEvent;
      const known =
        ((event.op === "insert" || event.op === "delete") && isObject(event.values) && (event.cells === undefined || (isObject(event.cells) && Object.values(event.cells).every(isObject)))) ||
        ((event.op === "set" || event.op === "formula" || event.op === "note") && isText(event.field)) ||
        event.op === "page";
      return known ? this.event(event) : null;
    });
  }

  /** One of a table's files, by its path in the table's folder, as it reads without what was erased; the text itself for one that holds none. */
  fileText(path: string, text: string): string {
    const [folder, file] = path.split("/");
    if (folder === "rows" || path === "rows.ndjson") return this.rowsText(text);
    if (folder === "cells") return this.cellsText(text);
    if (folder === "history" && file !== undefined) return this.historyText(text);
    if (path === "held.ndjson") return this.heldText(text);
    if (path === "answers.ndjson") return this.answersText(text);
    if (path === "saving.ndjson") return this.historyText(text);
    return text;
  }

  /**
   * A change to this table without what was erased; null when nothing of it is
   * left. For whoever keeps the changes themselves: what's kept of an answer
   * (its form, its days) stays, as that's what says it was one.
   */
  change(change: BundleChange): BundleChange | null {
    switch (change.op) {
      case "set":
        return this.stands(change.row, change.field, change.after) ? change : null;
      case "cell":
        return this.stands(change.row, change.field, change.after) && (!change.to || this.cell(change.to) !== null) ? change : null;
      case "page":
        return this.rows.has(change.row) ? null : change;
      case "insert": {
        if (!this.has(change.row)) return change;
        const values = this.row(change.values.id === change.row ? change.values : { ...change.values, id: change.row });
        if (!values) return null;
        const cells = change.cells?.filter((c) => this.cell(c) !== null);
        if (values === change.values && cells?.length === change.cells?.length) return change;
        const { cells: _, ...rest } = change;
        return { ...rest, values, ...(cells && cells.length > 0 ? { cells } : {}) };
      }
      case "held": {
        if (!change.to) return change;
        const to = this.held(change.to);
        return to === null ? null : to === change.to ? change : { ...change, to };
      }
      case "table-add": {
        const was = change.content;
        const { schema, rows, views, meta, bodies, cells, heldEntries, agreed, erased } = this.table({ ...was, path: "" } as ParsedTable);
        if (rows === was.rows && bodies === was.bodies && cells === was.cells && heldEntries === was.heldEntries) return change;
        const { answers } = was;
        return {
          ...change,
          content: { schema, rows, views, meta, ...(bodies ? { bodies } : {}), ...(cells ? { cells } : {}), ...(heldEntries ? { heldEntries } : {}), ...(agreed ? { agreed } : {}), ...(answers ? { answers } : {}), ...(erased ? { erased } : {}) },
        };
      }
      default:
        return change;
    }
  }

  /** Whether a page's file is an erased row's. */
  isPage(fileName: string): boolean {
    const id = rowIdOfBodyFile(fileName);
    return id !== null && this.rows.has(id);
  }

  /** A table without anything erased. */
  table(table: ParsedTable): ParsedTable {
    if (this.none) return table;
    const out: ParsedTable = { ...table };
    let changed = false;
    const list = <K extends "rows" | "cells" | "heldEntries" | "answers" | "unread" | "unreadCells" | "unreadHeld" | "unreadAnswers" | "diagnostics">(key: K, each: (item: never) => unknown) => {
      const was = table[key] as unknown[] | undefined;
      if (!was) return;
      const now = was.map((x) => each(x as never)).filter((x) => x !== null);
      if (now.length === was.length && now.every((x, i) => x === was[i])) return;
      changed = true;
      if (now.length === 0 && key !== "rows" && key !== "heldEntries" && key !== "answers") delete out[key];
      else (out as unknown as Record<string, unknown>)[key] = now;
    };
    const keptText = (text: string) => (this.inUnreadable(text) ? null : text);
    list("rows", (r: Row) => this.row(r));
    list("cells", (c: CellFormula) => this.cell(c));
    list("heldEntries", (h: HeldEntry) => this.held(h));
    list("answers", (a: { id: string }) => (this.rows.has(a.id) ? null : a));
    // A row's repeated line is a line kept as it was, and is written again without the value where it can be.
    list("unread", (u: { after: string | null; text: string }) => {
      const text = this.rowsText(u.text);
      return text === "" ? null : text === u.text ? u : { ...u, text };
    });
    list("unreadCells", keptText);
    list("unreadHeld", keptText);
    list("unreadAnswers", keptText);
    list("diagnostics", (d: ValidationError) => (this.saidOf(d) ? null : d));
    if (table.bodies && Object.keys(table.bodies).some((id) => this.rows.has(id))) {
      changed = true;
      const bodies = Object.fromEntries(Object.entries(table.bodies).filter(([id]) => !this.rows.has(id)));
      if (Object.keys(bodies).length > 0) out.bodies = bodies;
      else delete out.bodies;
    }
    if (table.rowFiles?.some((f) => f.ids.some((id) => this.rows.has(id)))) {
      changed = true;
      out.rowFiles = table.rowFiles.map((f) => ({ name: f.name, ids: f.ids.filter((id) => !this.rows.has(id)) }));
    }
    if (table.changed && Object.keys(table.changed).some((id) => this.rows.has(id))) {
      changed = true;
      out.changed = Object.fromEntries(Object.entries(table.changed).filter(([id]) => !this.rows.has(id)));
    }
    if (table.history) {
      const history = this.historyText(table.history);
      if (history !== table.history) {
        changed = true;
        if (history.trim() === "") delete out.history;
        else out.history = history;
      }
    }
    return changed ? out : table;
  }
}

/** A table without anything its `erased` says was erased (and `more`, which it then says too): the same table when there's nothing to take out or add. */
export function withoutErased(table: ParsedTable, more: readonly Erasure[] = []): ParsedTable {
  const said = new Set((table.erased ?? []).map((e) => e.id));
  const all = more.some((e) => !said.has(e.id)) ? erasures(table.erased, more) : table.erased;
  if (!all?.length) return table;
  const out = new Erased(all, table.schema).table(table);
  return all === table.erased ? out : { ...out, erased: all };
}

/**
 * Erase rows, or single fields of rows, from a table held in memory. Written
 * with `writeTableTo`, `writeBundleTo` or `writeTableFileTo`, it goes from
 * every file the table has. An erasure is final: nothing here takes one back.
 */
export function eraseRows(table: ParsedTable, what: readonly ToErase[], given: { on: string; reason: Erasure["reason"]; id?: () => string }): ParsedTable {
  return withoutErased(table, newErasures(table.schema, what, given));
}

/** The same, said as changes (SPEC section 15, "As changes"): one for each. */
export const eraseChanges = (table: string, erased: readonly Erasure[]): BundleChange[] => erased.map((erasure) => ({ op: "erase", table, erasure }));

/**
 * A row with a value set (undefined: none) in a field, naming the erasures of
 * that field it comes after. Every edit to a cell goes through this: a value
 * of an erased field that names none reads as the old one, and is dropped.
 */
export function rowWith(table: Pick<ParsedTable, "schema" | "erased">, row: Row, field: string, value: unknown): Row {
  const next: Row = { ...row };
  if (value === undefined) delete next[field];
  else next[field] = value;
  const after = afterErasing(table, row.id, field, row[AFTER_ERASING]);
  if (after) next[AFTER_ERASING] = after;
  return next;
}

/** The erasures something written now for a row's field names, with those it named `already`; undefined when that field was never erased. */
export function afterErasing(table: Pick<ParsedTable, "schema" | "erased">, row: string, field: string, already?: unknown): string[] | undefined {
  if (!table.erased?.length) return undefined;
  const mine = new Erased(table.erased, table.schema).of(row, field);
  if (mine.length === 0) return undefined;
  return [...new Set([...(Array.isArray(already) ? (already as string[]) : []), ...mine])].sort();
}

/** Every text in a value, however deep. */
function* textsIn(value: unknown): Iterable<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const v of value) yield* textsIn(v);
  else if (isObject(value)) for (const v of Object.values(value)) yield* textsIn(v);
}

/** Whether a text points at a file of `attachments/`, by its name as it is or as an address writes it. */
export const pointsAt = (text: string, file: string): boolean => names(text, file) || names(text, encodeURI(file)) || names(text, encodeURIComponent(file));

/**
 * A single file's other files (`ParsedBundle.files`) after table `name` went
 * from `before` to `after`: its attachments that only what's gone pointed at go.
 */
function filesWithout(files: Record<string, Uint8Array>, name: string, before: ParsedTable, after: ParsedTable): Record<string, Uint8Array> {
  const inside = `tables/${name}/attachments/`;
  const held = Object.keys(files).filter((p) => p.startsWith(inside));
  if (held.length === 0) return files;
  const content = ({ rows, cells, bodies, heldEntries, history, unread, unreadHeld }: ParsedTable) => [...textsIn([rows, cells, bodies ? Object.values(bodies) : [], heldEntries, history, unread, unreadHeld])];
  const was = content(before);
  const now = content(after);
  const gone = new Set(held.filter((p) => was.some((t) => pointsAt(t, p.slice(inside.length))) && !now.some((t) => pointsAt(t, p.slice(inside.length)))));
  return gone.size === 0 ? files : Object.fromEntries(Object.entries(files).filter(([p]) => !gone.has(p)));
}

/** A bundle with erasures made in one of its tables: the table, and the attachments a single file carries for it. */
export function eraseInBundle(bundle: ParsedBundle, name: string, more: readonly Erasure[]): ParsedBundle {
  const table = bundle.tables[name];
  if (!table) return bundle;
  const after = withoutErased(table, more);
  if (after === table) return bundle;
  return { ...bundle, tables: { ...bundle.tables, [name]: after }, ...(bundle.files ? { files: filesWithout(bundle.files, name, table, after) } : {}) };
}
