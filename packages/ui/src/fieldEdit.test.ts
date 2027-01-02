import { describe, it, test } from "node:test";
import assert from "node:assert/strict";

import { enumOptions, type EnumOption, type Field } from "@workspace.sh/table-core";
import { tables } from "@workspace.sh/table-fixtures";
import {
  addableChoices,
  isBlankValue,
  kindOf,
  retypePatch,
  CHOICE_COLOURS,
  choiceColour,
  choiceLabel,
  choicesPatch,
  movedChoices,
  alignLabel,
  alignPatch,
  fieldFormula,
  formatFamily,
  formatState,
  friendlyType,
  newChoice,
  newField,
  nextFieldName,
  requiredPatch,
  takesChoices,
} from "./fieldEdit";

const budget = tables["budget"]!.schema.fields;
const deals = tables["deals"]!.schema.fields;
const f = (fields: Field[], name: string) => fields.find((x) => x.name === name)!;

test("types and alignments are called what people call them", () => {
  assert.equal(friendlyType("boolean"), "Checkbox");
  assert.equal(alignLabel("start", false), "Left");
  assert.equal(alignLabel("start", true), "Right");
  assert.equal(alignLabel("center", true), "Center");
  assert.deepEqual(alignPatch("auto"), { align: undefined });
  assert.deepEqual(alignPatch("end"), { align: "end" });
});

test("a number's format picker: currency keeps its code, decimal its places", () => {
  const value = formatState(f(deals, "value"), deals, { locale: "en-GB" })!;
  assert.equal(value.family, "number");
  assert.equal(value.kind, "currency");
  assert.equal(value.code, "USD");
  assert.deepEqual(value.choose("decimal"), { display: "decimal:2" });
  // Already currency in dollars: nothing to change.
  assert.deepEqual(value.choose("currency"), {});
  assert.deepEqual(value.choose(""), { display: undefined });
  assert.equal(value.notes.length, 1);
  assert.equal(value.notes[0]!.kind, "note");
});

test("scientific keeps its places, and negatives in brackets go with decimal and currency only (D53)", () => {
  const n = (display?: string): Field => ({ name: "n", type: "number", ...(display ? { display } : {}) });
  const sci = formatState(n("scientific:3"), [n("scientific:3")], {})!;
  assert.equal(sci.kind, "scientific");
  assert.equal(sci.digits, 3);
  assert.equal(sci.takesParens, false);
  assert.deepEqual(sci.choose("decimal"), { display: "decimal:3" });
  const money = formatState(n("currency:EUR:parens"), [n("currency:EUR:parens")], {})!;
  assert.equal(money.kind, "currency");
  assert.equal(money.code, "EUR");
  assert.equal(money.parens, true);
  assert.deepEqual(money.currency("GBP"), { display: "currency:GBP:parens" });
  assert.deepEqual(money.choose("decimal"), { display: "decimal:2:parens" });
  // A kind that can't show brackets drops them.
  assert.deepEqual(money.choose("fraction"), { display: "fraction" });
  assert.deepEqual(money.setParens(false), { display: "currency:EUR" });
  const places = formatState(n("decimal:1"), [n("decimal:1")], {})!;
  assert.deepEqual(places.setParens(true), { display: "decimal:1:parens" });
  assert.ok(places.choices.some((c) => c.value === "fraction"));
});

test("a formula shows its inputs' currency, and warns when shown in another", () => {
  const quarter = formatState(f(budget, "quarter"), budget, {})!;
  assert.equal(quarter.choices[0]!.label, "Same as inputs (GBP)");
  // Switched to currency, a formula takes its inputs' (yen here), not the reader's.
  const yen: Field[] = [{ name: "a", type: "number", display: "currency:JPY" }, { name: "b", type: "number", computed: { expr: "(* a 2)" } } as Field];
  assert.deepEqual(formatState(yen[1]!, yen, {})!.choose("currency"), { display: "currency:JPY" });
  const inDollars = formatState({ ...f(budget, "quarter"), display: "currency:USD" }, budget, {})!;
  assert.equal(inDollars.notes[0]!.kind, "warn");
  assert.match(inDollars.notes[0]!.text, /worked out from values in GBP/);
});

test("date formats show today as an example; types without formats have none", () => {
  const close = formatState(f(deals, "close_date"), deals, { locale: "en-GB" }, new Date("2026-03-04T12:00:00Z"))!;
  assert.match(close.choices.find((c) => c.value === "iso")!.label, /2026-03-04/);
  assert.equal(formatFamily("boolean"), null);
  assert.equal(formatState(f(deals, "renewal"), deals, {}), null);
});

test("required is set and cleared; the constraints go when empty", () => {
  const title: Field = { name: "t", type: "string" };
  assert.deepEqual(requiredPatch(title, true), { constraints: { required: true } });
  assert.deepEqual(requiredPatch({ ...title, constraints: { required: true } }, false), { constraints: undefined });
  assert.deepEqual(requiredPatch({ ...title, constraints: { required: true, maxLength: 3 } }, false), { constraints: { maxLength: 3 } });
});

test("a new choice is trimmed, and refused when empty or already there", () => {
  const stage = f(deals, "stage");
  assert.equal(takesChoices(stage), true);
  assert.equal(takesChoices(f(deals, "title")), false);
  assert.equal(newChoice(stage, "  won "), null);
  assert.equal(newChoice(stage, "   "), null);
  assert.equal(newChoice(stage, " Paused "), "Paused");
});

test("a changed formula saves, with a new type when its family changes; the same one doesn't", () => {
  const quarter = f(budget, "quarter");
  assert.equal(fieldFormula(quarter, budget, "(+ jan feb mar)").save, undefined);
  assert.deepEqual(fieldFormula(quarter, budget, "=jan*2").save, { computed: { expr: "(* jan 2)", dialect: "table-expr-v1" } });
  assert.equal(fieldFormula(quarter, budget, '(concatenate item "!")').save?.type, "string");
  assert.equal(fieldFormula(quarter, budget, "(+ jan").compiled.ok, false);
});

test("a field nobody names is called the next number", () => {
  const two: Field[] = [{ name: "title", type: "string" }, { name: "n", title: "Count", type: "number" }];
  assert.equal(nextFieldName([]), "Field 1");
  assert.equal(nextFieldName(two), "Field 3");
  const made = newField({ name: nextFieldName(two), type: "string", existing: new Set(two.map((f) => f.name)), fields: two }).field!;
  assert.deepEqual(made, { name: "field_3", title: "Field 3", type: "string" });
  // One deleted since: the number already used is passed over, by its title or its key.
  assert.equal(nextFieldName([two[0]!, made]), "Field 4");
  assert.equal(nextFieldName([two[0]!, { name: "field_3", title: "Notes", type: "string" }]), "Field 4");
});

test("a new field's key comes from its name, never clashing; a formula field needs a formula that compiles", () => {
  const existing = new Set(budget.map((x) => x.name));
  assert.deepEqual(newField({ name: "Notes", type: "string", existing, fields: budget }).field, { name: "notes", title: "Notes", type: "string" });
  assert.equal(newField({ name: "jan", type: "number", existing, fields: budget }).key, "jan_2");
  // A name that's already a plain key needs no separate title.
  assert.deepEqual(newField({ name: "notes", type: "string", existing, fields: budget }).field, { name: "notes", type: "string" });
  assert.equal(newField({ name: "  ", type: "string", existing, fields: budget }).field, null);
  assert.equal(newField({ name: "Half", type: "formula", formula: "(/ jan", existing, fields: budget }).field, null);
  const half = newField({ name: "Half", type: "formula", formula: "=jan/2", existing, fields: budget }).field!;
  assert.deepEqual(half.computed, { expr: "(/ jan 2)", dialect: "table-expr-v1" });
  assert.equal(half.type, "number");
  assert.equal(addableChoices().at(-1)!.value, "formula");
});

describe("a field's choices, as Field settings changes them", () => {
  const field: Field = { name: "status", type: "string", constraints: { enum: ["todo", { value: "doing", color: "blue" }, "done"] } };

  it("are written back bare when a choice has no label or colour, and as an object when it has either", () => {
    assert.deepEqual(choicesPatch(field, [{ value: "todo", label: "To do" }, { value: "doing" }, { value: "done", color: "green" }]).categories, [
      { value: "todo", label: "To do" },
      "doing",
      { value: "done", color: "green" },
    ]);
  });

  it("keep the field's other constraints", () => {
    const required: Field = { ...field, constraints: { ...field.constraints, required: true } };
    assert.equal(choicesPatch(required, [{ value: "todo" }]).constraints?.required, true);
  });

  it("take a label only when it says something the value doesn't", () => {
    assert.deepEqual(choiceLabel({ value: "todo", color: "red" }, "  To do "), { value: "todo", color: "red", label: "To do" });
    assert.deepEqual(choiceLabel({ value: "todo", label: "To do" }, "todo"), { value: "todo" });
    assert.deepEqual(choiceLabel({ value: "todo", label: "To do" }, "  "), { value: "todo" });
  });

  it("take a colour, and None takes it away", () => {
    assert.deepEqual(choiceColour({ value: "todo" }, "red"), { value: "todo", color: "red" });
    assert.deepEqual(choiceColour({ value: "todo", label: "To do", color: "red" }, "none"), { value: "todo", label: "To do" });
    assert.equal(CHOICE_COLOURS[0]!.value, "none");
  });

  it("move one place, and stay as they are past either end", () => {
    const choices = [{ value: "a" }, { value: "b" }, { value: "c" }];
    assert.deepEqual(
      movedChoices(choices, 2, 0).map((c) => c.value),
      ["c", "a", "b"],
    );
    assert.equal(movedChoices(choices, 0, -1), choices);
    assert.equal(movedChoices(choices, 2, 3), choices);
  });
});

test("a choice keeps its icon and its picture as its field's choices are edited, with a label and a colour or without", () => {
  const field: Field = { name: "where", type: "string", categories: [{ value: "lake", icon: "boat", image: "pictures/lake.jpg" }, { value: "hills", image: "pictures/hills.jpg" }, { value: "sea", icon: "🌊", color: "blue" }, "town"] };
  // Another choice's label changed, one's colour taken away, one's place moved: each is every choice written back.
  const [lake, hills, sea, town] = enumOptions(field) as [EnumOption, EnumOption, EnumOption, EnumOption];
  assert.deepEqual(choicesPatch(field, [lake, hills, sea, choiceLabel(town, "Town")]).categories, [...field.categories!.slice(0, 3), { value: "town", label: "Town" }]);
  assert.deepEqual(choicesPatch(field, [lake, hills, choiceColour(sea, "none"), town]).categories, [lake, hills, { value: "sea", icon: "🌊" }, "town"]);
  assert.deepEqual(choicesPatch(field, movedChoices([lake, hills, sea, town], 0, 1)).categories, [hills, lake, sea, "town"]);
});

test("a new field can be each kind the format makes from a stored type", () => {
  const make = (type: Parameters<typeof newField>[0]["type"]) => newField({ name: "x", type, existing: new Set(), fields: [] }).field;
  assert.deepEqual(make("list"), { name: "x", type: "array", categories: [] });
  assert.deepEqual(make("choice"), { name: "x", type: "string", categories: [] });
  assert.deepEqual(make("file"), { name: "x", type: "string", attachment: true });
  assert.deepEqual(make("link"), { name: "x", type: "string", format: "uri" });
  assert.deepEqual(make("email"), { name: "x", type: "string", format: "email" });
  assert.deepEqual(make("phone"), { name: "x", type: "string", display: "phone" });
  assert.deepEqual(make("longText"), { name: "x", type: "string", display: "markdown" });
  assert.deepEqual(make("time"), { name: "x", type: "time" });
  // Each list starts its own choices.
  assert.notEqual(make("list")!.categories, make("list")!.categories);
  const labels = addableChoices().map((c) => c.label);
  for (const l of ["List", "Choice", "Image or file", "Link", "Long text"]) assert.ok(labels.includes(l), l);
});

test("an empty column's type can be switched to any picker choice", () => {
  const plain: Field = { name: "flag", type: "string" };
  assert.equal(kindOf(plain), "string");
  assert.deepEqual(withoutUndefined(retypePatch(plain, "file")), { type: "string", attachment: true });
  const list: Field = { name: "langs", type: "array", categories: ["ca", "es"], constraints: { required: true, minLength: 1 } };
  assert.equal(kindOf(list), "list");
  // Between a list and a choice the choices stay; rules only the old type had go, save required.
  assert.deepEqual(withoutUndefined(retypePatch(list, "choice")), { type: "string", categories: ["ca", "es"], constraints: { required: true } });
  assert.deepEqual(withoutUndefined(retypePatch({ name: "n", type: "number", display: "percent" }, "integer")), { type: "integer" });
  assert.deepEqual(retypePatch(list, "list"), {});
  assert.equal(kindOf({ name: "f", type: "number", computed: { expr: "(+ 1 1)", dialect: "table-expr-v1" } }), null);
  assert.equal(kindOf({ name: "o", type: "string", relation: { table: "people", field: "id" } }), null);
  assert.equal(kindOf({ name: "g", type: "geopoint" }), null);
  assert.ok(isBlankValue(undefined) && isBlankValue("") && isBlankValue([]) && isBlankValue(null) && !isBlankValue(0) && !isBlankValue(false));
});

function withoutUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
