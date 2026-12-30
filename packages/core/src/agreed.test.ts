// What a form's consent said, kept in `agreed.ndjson` (SPEC section 4, "Text in a form").

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agreedText, agreedWording, parseAgreedText } from "./agreed.js";
import { applyChanges, diffBundle } from "./changes.js";
import { formDefinition, makeEntry, wordingId } from "./forms.js";
import { takeLinkedEntry } from "./formLink.js";
import { readTable, writeTableTo } from "./io.js";
import { nodeFs } from "./node-fs.js";
import { renameField } from "./renameField.js";
import type { ParsedBundle, ParsedTable, View } from "./types.js";

const view: View = {
  id: "v1",
  name: "Sign up",
  layout: "form",
  audience: "link",
  fields: ["name"],
  form: {
    consent: "I agree to [how you use my answers](#privacy).",
    consent_field: "agreed_to",
    sections: [{ id: "privacy", title: "How we use your answers", text: "Kept until the alpha ends.", folded: true }],
  },
};
const table = (): ParsedTable => ({ path: "x", schema: { fields: [{ name: "name", type: "string" }, { name: "agreed_to", type: "string" }] }, rows: [], views: [view], meta: {} });
const bundle = (t: ParsedTable): ParsedBundle => ({ path: "x", meta: {}, tables: { people: t } });

const receivedAt = "2026-12-24T19:05:00Z";

function take(t: ParsedTable, at = receivedAt) {
  const form = formDefinition(t.schema, view);
  const entry = makeEntry(form, { name: "Ada" }, { at, consent: true });
  const taken = takeLinkedEntry(bundle(t), "v1", JSON.stringify(entry), { id: entry.id, receivedAt: at, log: [] });
  assert.equal(taken?.answer, "added");
  return { entry, form, changes: taken.changes };
}

test("an entry that agrees adds its row and, once, the wording it agreed to", () => {
  const first = take(table());
  assert.deepEqual(first.changes.map((c) => c.op), ["agreed", "insert", "answer"]);
  const after = applyChanges(bundle(table()), first.changes).tables["people"]!;
  const id = after.rows[0]!["agreed_to"] as string;
  assert.equal(id, wordingId(first.form.consent!));
  assert.equal(agreedWording(after, id)?.text, first.form.consent);
  assert.match(agreedWording(after, id)!.text, /## How we use your answers\n\nKept until the alpha ends\./);
  assert.deepEqual(take(after).changes.map((c) => c.op), ["insert", "answer"]);
});

test("the file keeps one line a wording, the earliest, and lines it can't read", () => {
  const unread: string[] = [];
  const agreed = parseAgreedText(
    ['{"id":"b","text":"Two","since":"2026-12-02T00:00:00Z"}', '{"id":"a","text":"One","since":"2026-12-03T00:00:00Z"}', "half a li", '{"id":"a","text":"One","since":"2026-12-01T00:00:00Z"}', ""].join("\n"),
    [],
    unread,
  );
  assert.equal(
    agreedText({ agreed, unreadAgreed: unread }),
    ['{"id":"a","text":"One","since":"2026-12-01T00:00:00Z"}', '{"id":"b","text":"Two","since":"2026-12-02T00:00:00Z"}', "half a li", ""].join("\n"),
  );
  assert.equal(agreedText({}), null);
});

test("a wording is written with its table and read back, and is a change like any other", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agreed-"));
  try {
    const before = bundle(table());
    const after = applyChanges(before, take(table()).changes);
    await writeTableTo(nodeFs, join(dir, "people"), after.tables["people"]!);
    assert.match(await readFile(join(dir, "people", "agreed.ndjson"), "utf8"), /"since":"2026-12-24T19:05:00Z"/);
    const read = await readTable(nodeFs, join(dir, "people"));
    assert.deepEqual(read.agreed, after.tables["people"]!.agreed);
    assert.deepEqual(applyChanges(before, diffBundle(before, after)).tables["people"]!.agreed, after.tables["people"]!.agreed);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("renaming a field follows it into the form's consent_field and sections", () => {
  const t = table();
  t.views = [{ ...view, form: { ...view.form, sections: [{ id: "about", title: "About", before: "name", when: [{ field: "name", op: "neq", value: "" }] }] } }];
  const renamed = renameField(renameField({ people: t }, "people", "agreed_to", "consented"), "people", "name", "full_name");
  const form = renamed["people"]!.views[0]!.form!;
  assert.equal(form.consent_field, "consented");
  assert.equal(form.sections![0]!.before, "full_name");
  assert.equal(form.sections![0]!.when![0]!.field, "full_name");
});
