import { test } from "node:test";
import assert from "node:assert/strict";
import { CHOICE_ICONS, formDefinition, type Field, type TableSchema, type View } from "@workspace.sh/table-core";

import { CHOICE_DRAWINGS, choiceDrawing } from "./choiceIcons.ts";
import { choiceLook, choiceOptions, formWithPictures, hasMarks } from "./choiceLook.ts";
import { describeCell, linesNeeded, pillFor } from "./display.ts";
import { menuMark } from "./menuDots.ts";

const pictures = { url: (path: string) => `file:///work/${path}` };

test("every name an icon may have is drawn, and nothing else is", () => {
  assert.deepEqual(Object.keys(CHOICE_DRAWINGS), CHOICE_ICONS);
  for (const name of CHOICE_ICONS) {
    const { paths, sf } = choiceDrawing(name)!;
    assert.ok(paths.length > 0 && paths.every((d) => /^M[\d\s.,MLHVCSQTAZmlhvcsqtaz-]+$/.test(d)), name);
    assert.match(sf, /^[a-z0-9.]+$/, name);
  }
  for (const not of ["building.2", "toString", "__proto__", "🍎", ""]) assert.equal(choiceDrawing(not), undefined, not);
  // No two drawn alike, which would say one thing for two names.
  assert.equal(new Set(CHOICE_ICONS.map((n) => choiceDrawing(n)!.paths.join())).size, CHOICE_ICONS.length);
  assert.equal(new Set(CHOICE_ICONS.map((n) => choiceDrawing(n)!.sf)).size, CHOICE_ICONS.length);
});

test("a choice has the picture a host can find, and never one from the web or hidden", () => {
  const lake = choiceLook({ color: "blue", icon: "boat", image: "pictures/lake.jpg" }, pictures);
  assert.deepEqual([lake.color, lake.icon, lake.picture?.name, lake.picture?.url()], ["blue", "boat", "pictures/lake.jpg", "file:///work/pictures/lake.jpg"]);
  assert.equal(choiceLook({ image: "pictures/lake.jpg" }).picture, undefined, "no host to find it");
  for (const image of ["https://example.org/lake.jpg", "data:image/png;base64,AA", "/lake.jpg", ".private/lake.jpg", "notes.pdf"]) assert.equal(choiceLook({ image }, pictures).picture, undefined, image);
  // A kind only Apple's platforms draw.
  assert.equal(choiceLook({ image: "lake.heic" }, pictures).picture, undefined);
  assert.ok(choiceLook({ image: "lake.heic" }, { ...pictures, os: "ios" }).picture);
  assert.equal(choiceLook({ icon: "a name from a newer version" }).icon, undefined);
});

const field: Field = { name: "where", type: "string", categories: [{ value: "lake", label: "Lake", icon: "boat", image: "lake.jpg" }, { value: "sea", color: "blue" }, "town"] };

test("a menu's choices carry what they look like, and a tag too", () => {
  const options = choiceOptions(field, pictures);
  assert.deepEqual(options.map(({ picture, ...o }) => ({ ...o, picture: picture?.name })), [
    { value: "lake", label: "Lake", icon: "boat", picture: "lake.jpg" },
    { value: "sea", label: "sea", color: "blue", picture: undefined },
    { value: "town", label: "town", picture: undefined },
  ]);
  assert.deepEqual([hasMarks(options), hasMarks(options.slice(2)), hasMarks([{ icon: "boat" }])], [true, false, true]);
  assert.deepEqual(pillFor(field, "lake"), { value: "lake", label: "Lake", icon: "boat", image: "lake.jpg" });
});

test("a tag's picture or icon has its room in a row's height", () => {
  const list = (icon?: string): Field => ({ name: "by", type: "array", categories: ["walk", "bike"].map((value) => ({ value, ...(icon ? { icon } : {}) })) });
  const width = 2 * 16 + 2 * (4 * 6.5 + 24) + 1;
  assert.equal(linesNeeded(describeCell(list(), ["walk", "bike"], {}), width), 1);
  assert.equal(linesNeeded(describeCell(list("walk"), ["walk", "bike"], {}), width), 2);
});

test("a form in the app has its choices' pictures; the definition anyone is sent has only their icons", () => {
  const schema: TableSchema = { fields: [{ id: "aaaaaaaaaaaaa", name: "name", type: "string" }, { id: "bbbbbbbbbbbbb", ...field }] };
  const sent = formDefinition(schema, { id: "v", name: "Trip", layout: "form", fields: ["name", "where"] } as View);
  assert.ok(!JSON.stringify(sent).includes("lake.jpg"));
  assert.deepEqual(sent.fields[1]!.choices[0], { value: "lake", label: "Lake", icon: "boat" });
  assert.deepEqual(formWithPictures(sent, schema).fields[1]!.choices, [{ value: "lake", label: "Lake", icon: "boat", image: "lake.jpg" }, { value: "sea", label: "sea", color: "blue" }, { value: "town", label: "town" }]);
  const plain: TableSchema = { fields: [schema.fields[0]!] };
  const form = formDefinition(plain, { id: "v", name: "Trip", layout: "form", fields: ["name"] } as View);
  assert.equal(formWithPictures(form, plain), form);
});

test("in UIKit's menu a choice has its icon's symbol, in its colour, and an emoji leads its name", () => {
  assert.deepEqual(menuMark("Lake", { icon: "boat", color: "red" }), { actionTitle: "Lake", icon: { type: "IMAGE_SYSTEM", imageValue: { systemName: "sailboat" }, imageOptions: { tint: "systemRed", renderingMode: "alwaysOriginal" } } });
  assert.deepEqual(menuMark("Lake", { icon: "boat" }), { actionTitle: "Lake", icon: { type: "IMAGE_SYSTEM", imageValue: { systemName: "sailboat" } } });
  assert.deepEqual(menuMark("Sea", { icon: "🌊", color: "blue" }), { actionTitle: "🌊 Sea" });
  assert.equal(menuMark("Sea", { color: "blue" }).icon?.imageValue.systemName, "circle.fill");
  assert.deepEqual(menuMark("Town", {}), { actionTitle: "Town" });
});
