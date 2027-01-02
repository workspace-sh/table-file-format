import { test } from "node:test";
import assert from "node:assert/strict";
import type { Field } from "@workspace.sh/table-core";

import { CHOICE_DOTS, choiceDot, dotColor, hasDots } from "./choiceDots.ts";
import { choiceOptions } from "./choiceLook.ts";
import { PILL_PALETTE } from "./display.ts";
import { CHOICE_COLOURS } from "./fieldEdit.ts";
import { menuDot } from "./menuDots.ts";
import { RULE_COLORS, RULE_COLOR_CHOICES } from "./viewEdit.ts";

test("every colour the format names has a dot, and a name it doesn't is gray", () => {
  assert.deepEqual(Object.keys(CHOICE_DOTS).sort(), Object.keys(PILL_PALETTE).sort());
  for (const name of ["magenta", "toString", "__proto__", ""]) assert.equal(choiceDot(name), CHOICE_DOTS["gray"], name);
  assert.notEqual(dotColor("red", false), dotColor("red", true));
});

test("a colour picked for a choice or for a rule shows itself, and None has none", () => {
  assert.deepEqual(CHOICE_COLOURS.map((c) => c.color), CHOICE_COLOURS.map((c) => (c.value === "none" ? undefined : c.value)));
  assert.deepEqual(RULE_COLOR_CHOICES.map((c) => c.color), RULE_COLORS);
});

test("a field's choices carry their colours to a menu, and only those that have one", () => {
  const field = { name: "stage", type: "string", constraints: { enum: [{ value: "won", label: "Won", color: "green" }, "lost"] } } as unknown as Field;
  assert.deepEqual(choiceOptions(field), [{ value: "won", label: "Won", color: "green" }, { value: "lost", label: "lost" }]);
  assert.deepEqual([hasDots(choiceOptions(field)), hasDots([{ color: undefined }])], [true, false]);
  assert.deepEqual(choiceOptions(undefined), []);
});

test("a dot in UIKit's menu keeps its own colour: the system's where the package knows its name, else a light and a dark one", () => {
  assert.deepEqual(menuDot("red").imageOptions, { tint: "systemRed", renderingMode: "alwaysOriginal" });
  // systemMint is a name react-native-ios-context-menu takes for no colour at all.
  assert.deepEqual(menuDot("mint").imageOptions!.tint, { dynamic: { light: CHOICE_DOTS["mint"]!.light, dark: CHOICE_DOTS["mint"]!.dark } });
});
