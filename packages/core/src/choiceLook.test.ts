// A choice's icon and picture (SPEC section 2, "Choices"; DECISIONS D75).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { CHOICE_ICONS, choiceIcon, choicePicture } from "./choiceLook.js";
import { categoriesPatch } from "./fieldForm.js";
import { enumOptions } from "./types.js";
import type { Field } from "./types.js";

const root = join(import.meta.dirname, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(root, "schema", "schema.schema.json"), "utf8"));
const allowed = (name: "choiceIcon" | "choiceImage") => new Ajv2020({ strict: true }).compile(schema.$defs[name]);

test("the spec, the schema and the code have the same names, in the same order", () => {
  assert.deepEqual(schema.$defs.choiceIcon.anyOf[0].enum, CHOICE_ICONS);
  const spec = readFileSync(join(root, "docs", "SPEC.md"), "utf8").split("The names an icon may have belong to this format.")[1]!;
  const rows = spec.split("|---|---|\n")[1]!.split("\n\n")[0]!;
  assert.deepEqual([...rows.matchAll(/`([a-z]+)`/g)].map((m) => m[1]), CHOICE_ICONS);
  assert.equal(new Set(CHOICE_ICONS).size, CHOICE_ICONS.length);
});

test("an icon is an emoji or a name on the list, and anything else is none", () => {
  const ok = allowed("choiceIcon");
  for (const icon of [...CHOICE_ICONS, "🍎", "👩🏽‍🚀", "🇮🇪", "❤️", "1️⃣", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "🏳️‍🌈"]) {
    assert.equal(choiceIcon(icon), icon);
    assert.ok(ok(icon), `the schema refuses ${icon}`);
  }
  for (const not of ["building.2", "Home", "constructor", "", " ", "1", 3, null, undefined, ["bus"]]) {
    assert.equal(choiceIcon(not), undefined, String(not));
    assert.ok(!ok(not ?? null), `the schema takes ${String(not)}`);
  }
  // Only a reader can tell these from an emoji.
  for (const not of ["🍎🍎", "🍎 apple", "é"]) assert.equal(choiceIcon(not), undefined, not);
});

test("a picture is a file by a relative path, never hidden or from the web", () => {
  const ok = allowed("choiceImage");
  for (const path of ["lake.jpg", "./lake.jpg", "../Pictures/a b.png", "é/…/lake.jpg", "a/b:c.png"]) {
    assert.equal(choicePicture(path), path);
    assert.ok(ok(path), `the schema refuses ${path}`);
  }
  for (const not of ["https://example.com/lake.jpg", "data:image/png;base64,AA", "//example.com/lake.jpg", "/lake.jpg", ".hidden/lake.jpg", "a/.lake.jpg", "../.workspace/lake.jpg", "...", "a\nb.png", "", 3, null, undefined]) {
    assert.equal(choicePicture(not), undefined, String(not));
    assert.ok(!ok(not ?? null), `the schema takes ${String(not)}`);
  }
});

test("a choice keeps its icon and its picture as its field is read and written", () => {
  const field: Field = { name: "where", type: "string", categories: [{ value: "lake", icon: "boat", image: "pictures/lake.jpg" }, "sea"] };
  assert.deepEqual(enumOptions(field), [{ value: "lake", icon: "boat", image: "pictures/lake.jpg" }, { value: "sea" }]);
  assert.deepEqual(categoriesPatch(field, field.categories!).categories, field.categories);
});
