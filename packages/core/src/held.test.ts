// Held entries (SPEC section 4, "Held entries"; D71): the file, the `held` change, and the view's table.

import { test } from "node:test";
import assert from "node:assert/strict";

import { readTableArchive, writeTableArchive } from "./archive.js";
import { applyChanges, diffBundle, type BundleChange } from "./changes.js";
import { addHeldChanges, deleteHeldChanges, HELD_FIELDS, heldEntries, heldLine, heldTable, holdChange, parseHeldText } from "./held.js";
import { memoryFs, readBundle, writeBundleTo } from "./io.js";
import type { HeldEntry, ParsedBundle, ParsedTable, ValidationError } from "./types.js";

const A = "yhdiq49pj16qtqm6tf344rtkxd";
const B = "b1c5n7qkz3m8r4ty6wexh9oadf";

const entry = (id: string, code = "email.repeated"): HeldEntry => ({
  id,
  form: "v2",
  received: "2026-12-13T19:05:00Z",
  at: "2026-12-13T19:04:11Z",
  reasons: [{ code, field: "email", details: { other: "r1" } }],
  row: { id, email: "ada@example.org", made: "2026-12-13T19:05:00Z" },
});

const bundle = (held?: HeldEntry[]): ParsedBundle =>
  ({
    path: "a.table",
    meta: {},
    tables: {
      people: {
        path: "a.table/tables/people",
        schema: { fields: [{ id: "bbbbbbbbbbbbb", name: "email", type: "string", format: "email", constraints: { unique: true } }, { id: "eeeeeeeeeeeee", name: "made", type: "datetime" }] },
        rows: [{ id: "r1", email: "ada@example.org" }],
        views: [{ id: "v2", name: "Sign up", layout: "form", fields: ["email"] }, { id: "v3", name: "To review", layout: "table", held: true, group: HELD_FIELDS.reason }],
        meta: {},
        ...(held ? { heldEntries: held } : {}),
      },
    },
  }) as unknown as ParsedBundle;

test("a line is a held entry's keys in the SPEC's order, and back", () => {
  const line = heldLine(entry(A));
  assert.equal(line, `{"id":"${A}","form":"v2","received":"2026-12-13T19:05:00Z","at":"2026-12-13T19:04:11Z","reasons":[{"code":"email.repeated","field":"email","details":{"other":"r1"}}],"row":{"id":"${A}","email":"ada@example.org","made":"2026-12-13T19:05:00Z"}}`);
  const diagnostics: ValidationError[] = [];
  const unread: string[] = [];
  const bad = ["not json", `{"id":"${B}","form":"v2","received":"x","reasons":[],"row":{"id":"${B}"}}`, `{"id":"${B}","form":"v2","received":"x","reasons":[{"code":"c"}],"row":{"id":"other"}}`];
  const read = parseHeldText([line, ...bad, ""].join("\n"), diagnostics, unread);
  assert.deepEqual(read, [entry(A)]);
  assert.deepEqual(unread, bad);
  assert.deepEqual(diagnostics.map((d) => [d.code, d.rowIndex]), [["held.line-unreadable", 1], ["held.line-unreadable", 2], ["held.line-unreadable", 3]]);
});

test("held.ndjson is written when there are held entries, kept when the table doesn't say, and removed when there are none", async () => {
  const fs = memoryFs();
  await writeBundleTo(fs, "/a.table", bundle([entry(A), entry(B)]));
  const path = "/a.table/tables/people/held.ndjson";
  assert.equal(fs.files.get(path), `${heldLine(entry(A))}\n${heldLine(entry(B))}\n`);
  const read = await readBundle(fs, "/a.table");
  assert.deepEqual(read.tables["people"]!.heldEntries, [entry(A), entry(B)]);
  // An unreadable line is kept, after the held entries.
  fs.files.set(path, `oops\n${heldLine(entry(A))}\n`);
  const again = await readBundle(fs, "/a.table");
  assert.deepEqual(again.tables["people"]!.unreadHeld, ["oops"]);
  await writeBundleTo(fs, "/a.table", again);
  assert.equal(fs.files.get(path), `${heldLine(entry(A))}\noops\n`);
  // A table that says nothing of held entries leaves the file be; one with none removes it.
  await writeBundleTo(fs, "/a.table", bundle());
  assert.ok(fs.files.has(path));
  await writeBundleTo(fs, "/a.table", bundle([]));
  assert.ok(!fs.files.has(path));
});

test("a held entry whose id is a row's, or a repeat, isn't shown, and a writer leaves the first out", async () => {
  const b = bundle([entry(A), { ...entry("r1"), row: { id: "r1" } }, entry(A, "entry.many")]);
  const table = b.tables["people"]!;
  assert.deepEqual(heldEntries(table).map((e) => [e.id, e.reasons[0]!.code]), [[A, "email.repeated"]]);
  const fs = memoryFs();
  await writeBundleTo(fs, "/a.table", b);
  assert.equal(fs.files.get("/a.table/tables/people/held.ndjson"), `${heldLine(entry(A))}\n${heldLine(entry(A, "entry.many"))}\n`);
});

test("held entries travel in the single-file form", async () => {
  const bytes = await writeTableArchive("a", bundle([entry(A)]));
  const read = await readTableArchive(bytes);
  assert.deepEqual(read.tables["people"]!.heldEntries, [entry(A)]);
  assert.equal(read.files, undefined);
});

test("what changed in held entries is said as held changes, and applies back", () => {
  const before = bundle([entry(A)]);
  const held = applyChanges(before, [holdChange("people", entry(B))]);
  assert.deepEqual(diffBundle(before, held), [{ op: "held", table: "people", id: B, to: entry(B) }]);
  const table = held.tables["people"]!;
  const added = applyChanges(held, addHeldChanges("people", table, [B]));
  const deleted = applyChanges(added, deleteHeldChanges("people", [A]));
  const changes = diffBundle(held, deleted);
  assert.deepEqual(
    changes.map((c) => c.op + (c.op === "held" && c.to ? "+" : "")),
    // Taken out first: the row then says it's what was held, not another copy.
    ["held", "held", "insert"],
  );
  const { changed: _, ...applied } = applyChanges(held, changes).tables["people"]!;
  const { changed: __, ...want } = deleted.tables["people"]!;
  assert.deepEqual(applied, want);
  assert.deepEqual(deleted.tables["people"]!.heldEntries, []);
  assert.deepEqual(deleted.tables["people"]!.rows.map((r) => r.id), ["r1", B]);
  // The bundle given isn't changed.
  assert.equal(before.tables["people"]!.heldEntries!.length, 1);
});

test("one held entry added by two devices, then deleted by one, is gone whatever order that settles in; added by one and deleted by the other, it's a row", () => {
  const before = bundle([entry(A)]);
  const [t1, i1] = addHeldChanges("people", before.tables["people"]!, [A]);
  const [t2, i2] = addHeldChanges("people", before.tables["people"]!, [A]);
  const mine = applyChanges(before, [t1!, i1!]);
  const [gone] = diffBundle(mine, applyChanges(mine, [{ op: "delete", table: "people", row: A, change: "d" }]));
  assert.equal(gone!.op, "delete");
  const has = (order: BundleChange[]) => applyChanges(before, order).tables["people"]!.rows.some((r) => r.id === A);
  const merges = (a: BundleChange[], b: BundleChange[]): BundleChange[][] => (a.length === 0 ? [b] : b.length === 0 ? [a] : [...merges(a.slice(1), b).map((m) => [a[0]!, ...m]), ...merges(a, b.slice(1)).map((m) => [b[0]!, ...m])]);
  for (const order of merges([t1!, i1!, gone!], [t2!, i2!])) assert.equal(has(order), false, order.map((c) => c.op).join(" "));
  for (const order of merges([t1!, i1!], deleteHeldChanges("people", [A]))) assert.equal(has(order), true, order.map((c) => c.op).join(" "));
  // Deleted, then held again by an undo: held. Another copy arriving isn't.
  const out = applyChanges(before, deleteHeldChanges("people", [A]));
  assert.deepEqual(applyChanges(out, [holdChange("people", entry(A))]).tables["people"]!.heldEntries, []);
  assert.deepEqual(applyChanges(out, diffBundle(out, before)).tables["people"]!.heldEntries, [entry(A)]);
});

test("a held view's table is the held entries as rows, with their reasons, received time and form", () => {
  const b = bundle([entry(A), { ...entry(B, "entry.held-by-rule"), reasons: [{ code: "entry.held-by-rule", details: { rule: 0 } }, { code: "entry.many", details: { most: 20 } }] }]);
  const t: ParsedTable = heldTable(b.tables["people"]!);
  assert.deepEqual(t.rows, [
    { id: A, email: "ada@example.org", made: "2026-12-13T19:05:00Z", "held.reason": "email.repeated", "held.reasons": ["email.repeated"], "held.received": "2026-12-13T19:05:00Z", "held.form": "v2" },
    { id: B, email: "ada@example.org", made: "2026-12-13T19:05:00Z", "held.reason": "entry.held-by-rule", "held.reasons": ["entry.held-by-rule", "entry.many"], "held.received": "2026-12-13T19:05:00Z", "held.form": "v2" },
  ]);
  assert.deepEqual(t.schema.fields.map((f) => [f.name, f.type]), [["email", "string"], ["made", "datetime"], ["held.reason", "string"], ["held.reasons", "array"], ["held.received", "datetime"], ["held.form", "string"]]);
  assert.deepEqual(t.schema.fields[2]!.categories, ["email.repeated", "entry.held-by-rule", "entry.many"]);
  // Not checked as rows: a unique value another row has is why one is held.
  assert.equal(t.schema.fields[0]!.constraints, undefined);
  assert.deepEqual(t.views.map((v) => v.id), ["v3"]);
  assert.deepEqual(heldTable(bundle().tables["people"]!).rows, []);
});
