import { test } from "node:test";
import assert from "node:assert/strict";

import { shownText, tabSeparated } from "./cellCopy.ts";

test("a cell copies as it's shown: its text, a choice's label, a list's labels, a relation's names, a file's name", () => {
  assert.equal(shownText({ kind: "text", text: "€1,920.00", oneToken: true }), "€1,920.00");
  assert.equal(shownText({ kind: "pills", pills: [{ value: "w", label: "Won" }, { value: "l", label: "Lost" }] }), "Won, Lost");
  assert.equal(shownText({ kind: "relations", links: [{ id: "r1", label: "Acme", address: "a#row=r1" }, { id: "r2", label: null, address: "a#row=r2" }] }), "Acme, r2");
  assert.equal(shownText({ kind: "attachment", fileName: "plan.pdf" }), "plan.pdf");
  assert.equal(shownText({ kind: "link", text: "example.com", href: "https://example.com", external: true }), "example.com");
});

test("rows copy as tab-separated lines, quoting only a cell with a tab, a line break or a quote", () => {
  assert.equal(tabSeparated([["Spain", "€1.00"], ["Italy", ""]]), "Spain\t€1.00\nItaly\t");
  assert.equal(tabSeparated([["two\nlines", 'say "hi"', "a\tb"]]), '"two\nlines"\t"say ""hi"""\t"a\tb"');
  assert.equal(tabSeparated([]), "");
});
