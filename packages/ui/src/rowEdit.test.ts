import { test } from "node:test";
import assert from "node:assert/strict";

import { changedProblems, rowChanges } from "./rowEdit.ts";

test("only what was changed is an edit, and a value emptied is taken out", () => {
  const row = { id: "r", name: "Ada", tags: ["a"], score: 3, note: "x" };
  const asked = ["name", "tags", "score", "note", "gone"];
  assert.deepEqual(rowChanges(row, asked, { name: "Ada", tags: ["a"], score: 3, note: "x", gone: "" }), {});
  const changes = rowChanges(row, asked, { name: "Grace", tags: [], score: 0, note: "" });
  assert.deepEqual(changes, { name: "Grace", tags: undefined, score: 0, note: undefined });
  assert.ok("tags" in changes);
  // A column not asked for is never touched.
  assert.deepEqual(rowChanges({ id: "r", secret: 1 }, ["name"], {}), {});
});

test("a row wrong already can be corrected a column at a time", () => {
  const row = { id: "r", email: "nope" };
  const problems = [{ code: "value.format", field: "email", message: "" }, { code: "value.required", field: "name", message: "" }] as never[];
  assert.deepEqual(changedProblems(row, { email: "nope", note: "new" }, problems), []);
  assert.equal(changedProblems(row, { email: "worse" }, problems).length, 1);
});
