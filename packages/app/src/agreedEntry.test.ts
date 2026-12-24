// A form's entry that agreed to its consent, sent from the app: the row and the words in one step.

import { test } from "node:test";
import assert from "node:assert/strict";

import { formDefinition, wordingId, type ParsedTable, type View } from "@workspace.sh/table-core";
import { addFormEntry } from "./formEntry.ts";

const view: View = { id: "v", name: "Sign up", layout: "form", fields: ["name"], form: { consent: "I agree.", consent_field: "agreed_to" } };
const schema: ParsedTable["schema"] = { fields: [{ name: "name", type: "string" }, { name: "agreed_to", type: "string" }] };

test("sending adds the row and keeps the wording it agreed to", async () => {
  const added: unknown[][] = [];
  const form = formDefinition(schema, view);
  const answer = addFormEntry({ schema, view, form, rows: [], onAddRow: (...given) => (added.push(given), "r1") }, { name: "Ada" }, { consent: true });
  assert.deepEqual(await answer, { ok: true });
  assert.equal(added.length, 1);
  const [row, wording] = added[0] as [Record<string, unknown>, { id: string; text: string }];
  assert.equal(row["name"], "Ada");
  assert.equal(row["agreed_to"], wordingId("I agree."));
  assert.equal(wording.id, row["agreed_to"]);
  assert.equal(wording.text, "I agree.");
});
