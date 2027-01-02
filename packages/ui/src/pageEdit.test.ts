import { test } from "node:test";
import assert from "node:assert/strict";

import { pageSave } from "./pageEdit.ts";

test("typing is saved; unchanged text isn't", () => {
  assert.equal(pageSave("# Plan", "# Plan!"), "save");
  assert.equal(pageSave("# Plan", "# Plan"), "none");
  assert.equal(pageSave("", "First words"), "save");
});

test("wiping a page deletes it as it's closed, not as you type", () => {
  assert.equal(pageSave("# Plan", ""), "delete");
  assert.equal(pageSave("# Plan", "  \n"), "delete");
});

test("a new page left empty saves nothing and deletes nothing", () => {
  assert.equal(pageSave("", ""), "none");
  assert.equal(pageSave("", "  \n"), "none");
});
