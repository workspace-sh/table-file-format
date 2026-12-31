import assert from "node:assert/strict";
import { test } from "node:test";
import { whyNot } from "./whyNot.ts";

test("why a file wasn't saved is said in words, whatever the system called it", () => {
  const change = "You don’t have permission to change this file.";
  assert.equal(whyNot(new Error("Calling the 'replace' function has failed\n→ Caused by: The operation couldn’t be completed. Operation not permitted")), change);
  assert.equal(whyNot(new Error("Failed to rename '/x/a.tmp' to '/x/a'. Permission denied")), change);
  assert.equal(whyNot(new Error("EACCES: permission denied, open '/x/a'"), "open"), "You don’t have permission to open this file.");
  assert.equal(whyNot(new Error("ENOSPC: no space left on device, write")), "This device is out of space.");
  assert.equal(whyNot(new Error("ENOENT: no such file or directory, open '/x/a'")), "A file it needs isn’t there. It may have been moved or renamed.");
  assert.equal(whyNot(new Error("The operation couldn’t be completed. (Some.Error error 3.)")), "Something went wrong. Try again.");
});

test("a sentence of the library's own is said as it is", () => {
  assert.equal(whyNot(new Error("it has too many rows to show in a document yet.")), "it has too many rows to show in a document yet.");
});
