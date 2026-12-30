// Held entries (SPEC section 4, "Held entries"; D71): form entries kept in a
// table's `held.ndjson` until someone who can edit the table adds them as rows
// or deletes them. Read and written here, changed by the `held` operation
// (changes.ts), and shown by a view with `held: true` as a table of their own
// (`heldTable`), so the grid, grouping and a row's menu work on them as on rows.

import type { BundleChange } from "./changes.js";
import { derivedFieldId } from "./fieldIds.js";
import { newId } from "./id.js";
import type { Field, HeldEntry, HeldReason, ParsedTable, Row, ValidationError } from "./types.js";

/** The file, in its table's folder. */
export const HELD_FILE = "held.ndjson";

/** The most entries an app keeps held for one table before its forms' links answer as closed (Workspace's). */
export const MOST_HELD = 5_000;

/** The fields a held view has besides the table's own (SPEC section 4, "Shown as a view"). */
export const HELD_FIELDS = { reason: "held.reason", reasons: "held.reasons", received: "held.received", form: "held.form" } as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function reasonOf(v: unknown): HeldReason | null {
  if (!isObject(v) || typeof v["code"] !== "string" || v["code"] === "") return null;
  if (v["field"] !== undefined && typeof v["field"] !== "string") return null;
  const details = isObject(v["details"]) ? (v["details"] as HeldReason["details"]) : {};
  return { code: v["code"], ...(typeof v["field"] === "string" ? { field: v["field"] } : {}), details };
}

/** A line as a held entry: null when it isn't one. */
export function heldEntryOf(v: unknown): HeldEntry | null {
  if (!isObject(v)) return null;
  const { id, form, received, at, reasons, row, earlier } = v;
  if (typeof id !== "string" || id === "" || typeof form !== "string" || typeof received !== "string") return null;
  if (!isObject(row) || row["id"] !== id || !Array.isArray(reasons) || reasons.length === 0) return null;
  const said = reasons.map(reasonOf);
  if (said.some((r) => r === null)) return null;
  if (at !== undefined && typeof at !== "string") return null;
  if (earlier !== undefined && !Array.isArray(earlier)) return null;
  return {
    id,
    form,
    received,
    ...(typeof at === "string" ? { at } : {}),
    reasons: said as HeldReason[],
    row: row as Row,
    ...(Array.isArray(earlier) && earlier.length > 0 ? { earlier: earlier as HeldEntry["earlier"] } : {}),
  };
}

/** `held.ndjson`'s lines, skip-and-collect as rows are: a line that isn't a held entry is kept in `unread`, as it was, and said. */
export function parseHeldText(raw: string, diagnostics: ValidationError[], unread: string[]): HeldEntry[] {
  const out: HeldEntry[] = [];
  raw.split("\n").forEach((line, i) => {
    if (line.trim().length === 0) return;
    let entry: HeldEntry | null = null;
    try {
      entry = heldEntryOf(JSON.parse(line));
    } catch {
      entry = null;
    }
    if (entry) return void out.push(entry);
    diagnostics.push({ rowIndex: i, code: "held.line-unreadable", file: HELD_FILE, text: line, message: `${HELD_FILE}: line ${i + 1} isn't a held entry, and is kept as it is: ${line.slice(0, 60)}` });
    unread.push(line);
  });
  return out;
}

/** A held entry as its line, its keys in the SPEC's order. */
export function heldLine(entry: HeldEntry): string {
  const { id, form, received, at, reasons, row, earlier } = entry;
  const line = {
    id,
    form,
    received,
    ...(at !== undefined ? { at } : {}),
    reasons: reasons.map((r) => ({ code: r.code, ...(r.field !== undefined ? { field: r.field } : {}), details: r.details ?? {} })),
    row,
    ...(earlier && earlier.length > 0 ? { earlier } : {}),
  };
  return JSON.stringify(line);
}

/**
 * The file's text for a table: every held entry, then the lines that couldn't be read. One whose id is a
 * row's is left out, as the row was added. Null when there's nothing to keep: the file goes.
 */
export function heldText(table: Pick<ParsedTable, "rows" | "heldEntries" | "unreadHeld">): string | null {
  const rows = new Set(table.rows.map((r) => r.id));
  const lines = [...(table.heldEntries ?? []).filter((e) => !rows.has(e.id)).map(heldLine), ...(table.unreadHeld ?? [])];
  return lines.length === 0 ? null : lines.join("\n") + "\n";
}

/** The held entries that are shown: the first line for each id, and none whose id is a row's (SPEC section 4). */
export function heldEntries(table: Pick<ParsedTable, "rows" | "heldEntries">): HeldEntry[] {
  if (!table.heldEntries?.length) return [];
  const rows = new Set(table.rows.map((r) => r.id));
  const seen = new Set<string>();
  return table.heldEntries.filter((e) => !rows.has(e.id) && !seen.has(e.id) && (seen.add(e.id), true));
}

/** Hold an entry (SPEC section 4, "As changes"). */
export const holdChange = (table: string, entry: HeldEntry): BundleChange => ({ op: "held", table, id: entry.id, to: entry });

/** Delete held entries `ids`, as one change each. */
export function deleteHeldChanges(table: string, ids: readonly string[]): BundleChange[] {
  const change = newId();
  return ids.map((id) => ({ op: "held", table, id, change }));
}

/**
 * Add held entries `ids` as rows, in the order given, after the table's last row: for each, the held
 * entry taken out, then its row inserted as it is, saying it's what was taken out and no other copy.
 * An id that isn't held is left out.
 */
export function addHeldChanges(name: string, table: Pick<ParsedTable, "rows" | "heldEntries">, ids: readonly string[]): BundleChange[] {
  const held = new Map(heldEntries(table).map((e) => [e.id, e]));
  const out: BundleChange[] = [];
  const change = newId();
  let after = table.rows.at(-1)?.id ?? null;
  for (const id of ids) {
    const entry = held.get(id);
    if (!entry) continue;
    held.delete(id);
    out.push({ op: "held", table: name, id, change }, { op: "insert", table: name, row: id, values: { ...entry.row }, after, change, saw: [change] });
    after = id;
  }
  return out;
}

const own = (name: string, type: Field["type"], categories?: string[]): Field => ({
  id: derivedFieldId(name),
  name,
  type,
  ...(categories && categories.length > 0 ? { categories } : {}),
});

/**
 * The table's held entries as a table of their own, for a view with `held: true` to draw as it draws rows:
 * each the row it would become, with `held.reason`, `held.reasons`, `held.received` and `held.form`
 * (`HELD_FIELDS`), whose choices are the codes and forms there are. A field of the table with one of those
 * names gives way. Read only: what's done to it is `addHeldChanges` and `deleteHeldChanges`.
 */
export function heldTable(table: ParsedTable): ParsedTable {
  const entries = heldEntries(table);
  const codes = [...new Set(entries.flatMap((e) => e.reasons.map((r) => r.code)))];
  const forms = [...new Set(entries.map((e) => e.form))];
  const names = new Set<string>(Object.values(HELD_FIELDS));
  const fields: Field[] = [
    ...table.schema.fields.filter((f) => !names.has(f.name)),
    own(HELD_FIELDS.reason, "string", codes),
    own(HELD_FIELDS.reasons, "array", codes),
    own(HELD_FIELDS.received, "datetime"),
    own(HELD_FIELDS.form, "string", forms),
  ];
  // Held entries aren't checked as rows: a unique value another row has is why one may be held.
  const schema = { ...table.schema, fields: fields.map(({ constraints: _, ...f }) => f as Field) };
  delete (schema as { primaryKey?: unknown }).primaryKey;
  delete (schema as { uniqueKeys?: unknown }).uniqueKeys;
  const rows = entries.map((e) => ({
    ...e.row,
    [HELD_FIELDS.reason]: e.reasons[0]!.code,
    [HELD_FIELDS.reasons]: e.reasons.map((r) => r.code),
    [HELD_FIELDS.received]: e.received,
    [HELD_FIELDS.form]: e.form,
  }));
  return { schema, rows, views: table.views.filter((v) => v.held === true), meta: table.meta, path: table.path };
}
