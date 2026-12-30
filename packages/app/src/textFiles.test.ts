import { test } from "node:test";
import assert from "node:assert/strict";

import { textFilesBeside } from "./textFiles.ts";

test("only the Markdown files in the table's own folder are listed or read, whatever a form names", async () => {
  const asked: string[] = [];
  const files = textFilesBeside(
    {
      list: async (path) => (path === "/w" ? [{ name: "privacy.md", directory: false }, { name: "About.markdown", directory: false }, { name: "notes.md", directory: true }, { name: ".hidden.md", directory: false }, { name: "keys.txt", directory: false }] : null),
      readText: async (path) => (asked.push(path), "Words."),
    },
    "/w/Sign-ups.table/",
  );
  assert.deepEqual(await files.list(), ["About.markdown", "privacy.md"]);
  assert.equal(await files.read("privacy.md"), "Words.");
  for (const not of ["../secret.md", "/etc/x.md", "sub/x.md", "..\\x.md", "keys.txt"]) assert.equal(await files.read(not), null, not);
  assert.deepEqual(asked, ["/w/privacy.md"]);
});
