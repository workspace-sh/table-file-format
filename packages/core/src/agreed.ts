// What was agreed to (SPEC section 4, "Text in a form"): the wording of a
// form's consent, kept once in a table's `agreed.ndjson` under its id, which
// is what a row's `consent_field` holds. Read and written here, changed by
// the `agreed` operation (changes.ts). Nothing edits a wording: new words are
// another id.

import type { BundleChange } from "./changes.js";
import type { AgreedWording, ParsedTable, ValidationError } from "./types.js";

/** The file, in its table's folder. */
export const AGREED_FILE = "agreed.ndjson";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A line as a wording: null when it isn't one. */
export function agreedWordingOf(v: unknown): AgreedWording | null {
  if (!isObject(v)) return null;
  const { id, text, since } = v;
  if (typeof id !== "string" || id === "" || typeof text !== "string" || typeof since !== "string") return null;
  return { id, text, since };
}

/** `agreed.ndjson`'s lines, skip-and-collect as rows are: a line that isn't a wording is kept in `unread`, as it was, and said. */
export function parseAgreedText(raw: string, diagnostics: ValidationError[], unread: string[]): AgreedWording[] {
  const out: AgreedWording[] = [];
  raw.split("\n").forEach((line, i) => {
    if (line.trim().length === 0) return;
    let wording: AgreedWording | null = null;
    try {
      wording = agreedWordingOf(JSON.parse(line));
    } catch {
      wording = null;
    }
    if (wording) return void out.push(wording);
    diagnostics.push({ rowIndex: i, code: "agreed.line-unreadable", file: AGREED_FILE, text: line, message: `${AGREED_FILE}: line ${i + 1} isn't a wording that was agreed to, and is kept as it is: ${line.slice(0, 60)}` });
    unread.push(line);
  });
  return out;
}

const earlier = (a: AgreedWording, b: AgreedWording): boolean => {
  const at = Date.parse(a.since);
  const bt = Date.parse(b.since);
  return Number.isNaN(bt) ? !Number.isNaN(at) : at < bt;
};

/** The wordings there are: one for each id, the earliest of its lines, oldest first and then by id (SPEC section 4). */
export function agreedWordings(table: Pick<ParsedTable, "agreed">): AgreedWording[] {
  const byId = new Map<string, AgreedWording>();
  for (const w of table.agreed ?? []) {
    const had = byId.get(w.id);
    if (!had || earlier(w, had)) byId.set(w.id, w);
  }
  return [...byId.values()].sort((a, b) => (earlier(a, b) ? -1 : earlier(b, a) ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The wording with this id: what a row's `consent_field` says was agreed to. */
export function agreedWording(table: Pick<ParsedTable, "agreed">, id: string): AgreedWording | undefined {
  return agreedWordings(table).find((w) => w.id === id);
}

/** The file's text for a table: every wording once, then the lines that couldn't be read. Null when there's nothing to keep: the file goes. */
export function agreedText(table: Pick<ParsedTable, "agreed" | "unreadAgreed">): string | null {
  const lines = [...agreedWordings(table).map(({ id, text, since }) => JSON.stringify({ id, text, since })), ...(table.unreadAgreed ?? [])];
  return lines.length === 0 ? null : lines.join("\n") + "\n";
}

/** Keep a wording (SPEC section 4, "As changes"). */
export const agreedChange = (table: string, wording: AgreedWording): BundleChange => ({ op: "agreed", table, id: wording.id, to: wording });
