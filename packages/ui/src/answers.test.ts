import { test } from "node:test";
import assert from "node:assert/strict";

import { answerMatches, answerSummary, answerText } from "./answers";

test("an answer is found by any of what was asked, whatever its case", () => {
  const row = { id: "r", name: "Ada Lovelace", tags: ["Web", "Mac"], note: "secret" };
  assert.equal(answerMatches(row, ["name", "tags"], ""), true);
  assert.equal(answerMatches(row, ["name", "tags"], "love"), true);
  assert.equal(answerMatches(row, ["name", "tags"], "mac"), true);
  assert.equal(answerMatches(row, ["name", "tags"], "secret"), false);
});

test("an answer is headed by the first question it answers, the rest on a line", () => {
  const asked = [
    { name: "title", type: "string" as const },
    { name: "who", type: "string" as const },
    { name: "news", type: "boolean" as const },
    { name: "kit", type: "array" as const, categories: [{ value: "m", label: "Mac" }, "web"] },
  ];
  assert.deepEqual(answerSummary({ id: "a", who: "A Stranger", news: false, kit: ["m", "web"] }, asked), { heading: "A Stranger", line: "No · Mac, web" });
  assert.deepEqual(answerSummary({ id: "b" }, asked), { heading: "Nothing answered", line: "" });
  assert.match(answerSummary({ id: "c", who: "B", sent: "2026-12-24T14:03:00Z" }, asked, "sent", "en-GB").line, /^24 Dec, \d\d:03$/);
  assert.equal(answerText(asked[3]!, []), "");
});
