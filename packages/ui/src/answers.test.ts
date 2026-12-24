import { test } from "node:test";
import assert from "node:assert/strict";

import { answerMatches } from "./answers";

test("an answer is found by any of what was asked, whatever its case", () => {
  const row = { id: "r", name: "Ada Lovelace", tags: ["Web", "Mac"], note: "secret" };
  assert.equal(answerMatches(row, ["name", "tags"], ""), true);
  assert.equal(answerMatches(row, ["name", "tags"], "love"), true);
  assert.equal(answerMatches(row, ["name", "tags"], "mac"), true);
  assert.equal(answerMatches(row, ["name", "tags"], "secret"), false);
});
