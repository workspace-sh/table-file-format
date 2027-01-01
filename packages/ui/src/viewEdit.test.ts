import { test } from "node:test";
import assert from "node:assert/strict";

import type { Field, TableSchema, View } from "@workspace.sh/table-core";
import {
  sheetNote,
  columnToAdd,
  filterOnField,
  conditionPatch,
  conditionalQuestions,
  earlierQuestions,
  moveCondition,
  newCondition,
  questionConditions,
  filtersPatch,
  filterWithOperator,
  layoutOptions,
  layoutPatch,
  moveQuestion,
  unfinishedCondition,
  conditionFor,
  formPagesNote,
  formPagesOf,
  formPagesPatch,
  formTextPatch,
  questionWordsPatch,
  addingView,
  columnWords,
  questionField,
  questionLabel,
  NEW_QUESTION,
  questionColumns,
  questionShownPatch,
  questionsNote,
  newFilter,
  newSort,
  picksChoice,
  sortsPatch,
  moveSort,
  shownColumns,
  columnShownPatch,
  viewFieldChoices,
  filterValueFrom,
  filterValueText,
  layoutFieldFor,
  operatorsFor,
  takesValue,
} from "./viewEdit.ts";

const budget: Field = { name: "budget", type: "number" };
const status: Field = { name: "status", type: "string", constraints: { enum: ["todo", "doing", "done"] } };
const title: Field = { name: "title", type: "string" };
const done: Field = { name: "shipped", type: "boolean" };
const due: Field = { name: "due", type: "date" };

test("each field offers the operators that mean something for it", () => {
  assert.ok(operatorsFor(budget).includes("gt"));
  assert.ok(!operatorsFor(budget).includes("contains"));
  assert.ok(operatorsFor(title).includes("contains"));
  assert.ok(!operatorsFor(status).includes("contains"));
  assert.deepEqual(operatorsFor(done), ["eq", "neq", "empty", "not_empty"]);
  assert.ok(operatorsFor(due).includes("lt"));
});

test("typed values are stored as the field's type", () => {
  assert.equal(filterValueFrom(budget, "gt", " 10000 "), 10000);
  assert.equal(filterValueFrom(done, "eq", "true"), true);
  assert.equal(filterValueFrom(title, "contains", " Sync "), "Sync");
  assert.equal(filterValueFrom(due, "lt", "2026-04-01"), "2026-04-01");
  // Not a number yet: kept as typed, so nothing the person wrote is lost.
  assert.equal(filterValueFrom(budget, "gt", "10k"), "10k");
});

test("any of / none of take a comma-separated list", () => {
  assert.deepEqual(filterValueFrom(status, "in", "todo, doing,"), ["todo", "doing"]);
  assert.deepEqual(filterValueFrom(budget, "not_in", "1, 2"), [1, 2]);
  assert.equal(filterValueText(["todo", "doing"]), "todo, doing");
});

test("is empty and is not empty stand alone", () => {
  assert.equal(takesValue("empty"), false);
  assert.equal(filterValueFrom(title, "not_empty", "ignored"), undefined);
  assert.equal(filterValueText(undefined), "");
});

test("a layout starts from the field it needs, and isn't offered without one", () => {
  const schema: TableSchema = { fields: [title, budget, status, due] };
  assert.equal(layoutFieldFor("board", schema), "status");
  assert.equal(layoutFieldFor("calendar", schema), "due");
  const plain: TableSchema = { fields: [title] };
  assert.equal(layoutFieldFor("board", plain), "title");
});

test("a list field is asked about its items", () => {
  const tags: Field = { name: "tags", type: "array", constraints: { enum: ["emea", "priority"] } };
  assert.deepEqual(operatorsFor(tags), ["contains", "not_contains", "in", "not_in", "empty", "not_empty"]);
  assert.equal(filterValueFrom(tags, "contains", " emea "), "emea");
  assert.deepEqual(filterValueFrom(tags, "in", "emea, priority"), ["emea", "priority"]);
});


test("every layout can be chosen; one the table has no column for says what it adds", () => {
  const plain: TableSchema = { fields: [{ name: "title", type: "string" }] };
  const view = { id: "v", name: "V", layout: "table" as const };
  const labels = layoutOptions(plain, view).map((o) => o.label);
  assert.deepEqual(labels, ["Table", "Board (adds Status)", "List", "Gallery", "Calendar (adds Date)", "Chart", "Form"]);
  assert.deepEqual(columnToAdd("calendar", view, plain), { name: "date", title: "Date", type: "date" });
  assert.deepEqual(columnToAdd("board", view, plain)!.categories, ["To do", "In progress", "Done"]);
  assert.deepEqual(layoutPatch(view, plain, "board"), { layout: "board", board_field: "status" });
  // Nothing is added where a column will do, or one already named still does.
  const has: TableSchema = { fields: [{ name: "stage", type: "string", categories: ["a"] }, { name: "due", type: "datetime" }] };
  assert.equal(columnToAdd("board", view, has), null);
  assert.equal(columnToAdd("calendar", view, has), null);
  assert.equal(columnToAdd("board", { ...view, board_field: "title" }, plain), null);
  // A name already taken is left alone.
  assert.equal(columnToAdd("calendar", view, { fields: [{ name: "date", type: "string" }] })!.name, "date_2");
});

test("switching to a board or calendar starts from a field it can use, and keeps one already set", () => {
  const schema = { fields: [{ name: "title", type: "string" as const }, { name: "when", type: "date" as const }] };
  const view = { id: "v", name: "V", layout: "table" as const };
  assert.deepEqual(layoutPatch(view, schema, "calendar"), { layout: "calendar", calendar_field: "when" });
  assert.deepEqual(layoutPatch({ ...view, board_field: "title" }, schema, "board"), { layout: "board" });
  assert.deepEqual(layoutPatch({ ...view, calendar_field: "when" }, schema, "calendar"), { layout: "calendar" });
});

test("a sort drops a dragged order; no filters or sorts is none at all", () => {
  assert.deepEqual(sortsPatch([{ field: "a", direction: "asc" }]), { sort: [{ field: "a", direction: "asc" }], order: undefined });
  assert.deepEqual(sortsPatch([]), { sort: undefined, order: undefined });
  assert.deepEqual(filtersPatch([]), { filter: undefined });
});

test("new filters and sorts start on a field; a sort never repeats one", () => {
  const live = [{ name: "a", type: "string" as const }, { name: "n", type: "number" as const }];
  assert.equal(newFilter(live)!.field, "a");
  assert.equal(newFilter([]), null);
  assert.deepEqual(newSort(live, [{ field: "a", direction: "asc" }]), { field: "n", direction: "asc" });
  assert.equal(newSort(live, [{ field: "a", direction: "asc" }, { field: "n", direction: "desc" }]), null);
});

test("a filter keeps its operator on a field that has it, and carries a typed value to a new operator", () => {
  const text = { name: "t", type: "string" as const };
  const num = { name: "n", type: "number" as const };
  assert.equal(filterOnField({ field: "t", operator: "contains", value: "x" }, text).operator, "contains");
  const moved = filterOnField({ field: "t", operator: "starts_with", value: "x" }, num);
  assert.deepEqual(moved, { field: "n", operator: operatorsFor(num)[0] });
  assert.deepEqual(filterWithOperator({ field: "n", operator: "eq" }, num, "gt", "5"), { field: "n", operator: "gt", value: 5 });
  assert.deepEqual(filterWithOperator({ field: "n", operator: "eq", value: 5 }, num, "empty", "5"), { field: "n", operator: "empty" });
});

test("a choice field's value is picked for is, is not, contains; typed otherwise", () => {
  const status = { name: "s", type: "string" as const, constraints: { enum: ["a", "b"] } };
  assert.equal(picksChoice(status, "eq"), true);
  assert.equal(picksChoice(status, "starts_with"), false);
  assert.equal(picksChoice({ name: "t", type: "string" }, "eq"), false);
  const link = { name: "l", type: "string" as const, relation: { table: "t", field: "id" } };
  const { board, date, group, live } = viewFieldChoices({ fields: [status, link, { name: "d", type: "date" }, { name: "f", type: "number", computed: { expr: "1" } } as never, { name: "old", type: "string", deprecated: true }] });
  assert.deepEqual(live.map((f) => f.name), ["s", "l", "d", "f"]);
  // A relation's values are ids: no board columns from those.
  assert.deepEqual(board.map((f) => f.name), ["s"]);
  assert.deepEqual(date.map((f) => f.name), ["d"]);
  assert.deepEqual(group.map((f) => f.name), ["s", "l", "d"]);
});

test("a sort moves to another place, and a move out of range changes nothing", () => {
  const a = { field: "a", direction: "asc" as const };
  const b = { field: "b", direction: "desc" as const };
  const c = { field: "c", direction: "asc" as const };
  assert.deepEqual(moveSort([a, b, c], 2, 0), [c, a, b]);
  assert.deepEqual(moveSort([a, b, c], 0, 1), [b, a, c]);
  assert.deepEqual(moveSort([a, b], 0, 2), [a, b]);
});

test("columns are shown and hidden in the schema's order; all shown is no list; one always stays", () => {
  const schema = { fields: [{ name: "a", type: "string" }, { name: "b", type: "string" }, { name: "c", type: "string" }] } as unknown as Parameters<typeof shownColumns>[1];
  const view = { id: "v", name: "V", layout: "table" } as Parameters<typeof shownColumns>[0];
  assert.deepEqual([...shownColumns(view, schema)], ["a", "b", "c"]);
  assert.deepEqual(columnShownPatch(view, schema, "b", false), { fields: ["a", "c"] });
  assert.deepEqual(columnShownPatch({ ...view, fields: ["c", "a"] }, schema, "b", true), { fields: undefined });
  assert.equal(columnShownPatch({ ...view, fields: ["a"] }, schema, "a", false), null);
});

test("colour rules: a new one takes an unused colour and the whole row, and none left is no colors (D53)", async () => {
  const { colorRulesPatch, colorTargetPatch, newColorRule, withColorRule, withFirstCondition } = await import("./viewEdit");
  const live: Field[] = [{ name: "status", type: "string" }, { name: "budget", type: "number" }];
  const first = newColorRule(live, [])!;
  assert.deepEqual(first, { filter: [{ field: "status", operator: "eq" }], color: "red" });
  assert.equal(newColorRule(live, [first])!.color, "orange");
  assert.equal(newColorRule([], []), null);
  const cell = colorTargetPatch(first, "budget");
  assert.equal(cell.field, "budget");
  assert.equal("field" in colorTargetPatch(cell, ""), false);
  const two = { ...first, filter: [{ field: "status", operator: "eq" as const, value: "a" }, { field: "budget", operator: "gt" as const, value: 1 }] };
  assert.deepEqual(withFirstCondition(two, { field: "budget", operator: "lt", value: 5 }).filter, [{ field: "budget", operator: "lt", value: 5 }, two.filter[1]]);
  assert.deepEqual(withColorRule([first, cell], 0, null), [cell]);
  assert.deepEqual(colorRulesPatch([]), { colors: undefined });
});

test("a view's frozen columns (D58): the first by default, none to all but one, the first alone said by nothing, frozen rows kept", async () => {
  const { frozenColumnsOf, frozenOptions, frozenPatch } = await import("./viewEdit.ts");
  assert.equal(frozenColumnsOf({}), 1);
  assert.equal(frozenColumnsOf({ frozen: { columns: 0 } }), 0);
  assert.deepEqual(frozenOptions(3).map((o) => o.value), ["0", "1", "2"]);
  assert.deepEqual(frozenOptions(1).map((o) => o.value), ["0", "1"]);
  assert.equal(frozenOptions(20).at(-1)!.label, "First 5 columns");
  assert.deepEqual(frozenPatch({}, 2), { frozen: { columns: 2 } });
  assert.deepEqual(frozenPatch({ frozen: { columns: 2 } }, 1), { frozen: undefined });
  assert.deepEqual(frozenPatch({ frozen: { columns: 2, rows: 1 } }, 1), { frozen: { rows: 1 } });
  assert.deepEqual(frozenPatch({}, 0), { frozen: { columns: 0 } });
});

test("a view's frozen rows (D58): the header alone by default, up to five, none said by nothing, frozen columns kept", async () => {
  const { frozenRowsOf, frozenRowOptions, frozenRowsPatch } = await import("./viewEdit.ts");
  assert.equal(frozenRowsOf({}), 0);
  assert.deepEqual(frozenRowOptions().map((o) => o.value), ["0", "1", "2", "3", "4", "5"]);
  assert.deepEqual(frozenRowsPatch({}, 2), { frozen: { rows: 2 } });
  assert.deepEqual(frozenRowsPatch({ frozen: { rows: 2 } }, 0), { frozen: undefined });
  assert.deepEqual(frozenRowsPatch({ frozen: { columns: 2, rows: 1 } }, 0), { frozen: { columns: 2 } });
});

test("the Sheet switch says what it means, and, while formulas read the sheet by place, that they depend on it (D41)", () => {
  const sheet = { id: "v", name: "v", layout: "table", coordinates: true } as View;
  assert.equal(sheetNote(sheet), "Letter the columns and number the rows, so formulas can use =B7.");
  assert.match(sheetNote(sheet, 1), /A formula reads this sheet by place: it shows #REF! if this stops being a sheet\.$/);
  assert.match(sheetNote(sheet, 3), /3 formulas read this sheet by place/);
  // Not a sheet: nothing reads it by place, whatever the count says.
  assert.equal(sheetNote({ ...sheet, coordinates: undefined }, 3), "Letter the columns and number the rows, so formulas can use =B7.");
});

test("a form's conditions: offered for later questions, about earlier ones, and written beside what a question already says", () => {
  const schema = { fields: [{ name: "email", type: "string", constraints: { required: true } }, { name: "devices", type: "array" }, { name: "phone", type: "string" }, { name: "cv", type: "string", attachment: true }, { name: "other", type: "string" }] } as unknown as TableSchema;
  let view = { id: "v", name: "F", layout: "form", fields: ["email", "devices", "phone", "cv", "other"], form: { questions: { phone: { label: "Which phone?" } } } } as unknown as View;
  assert.deepEqual(conditionalQuestions(view, schema).map((f) => f.name), ["devices", "phone", "other"]);
  assert.deepEqual(earlierQuestions(view, schema, "other").map((f) => f.name), ["email", "devices", "phone"]);
  const made = newCondition(view, schema)!;
  assert.deepEqual([made.question, made.when[0]!.field], ["devices", "email"]);
  view = { ...view, ...conditionPatch(view, "phone", [{ field: "devices", operator: "contains", value: "Phone" }]) };
  assert.equal(view.form!.questions!.phone!.label, "Which phone?");
  assert.deepEqual(questionConditions(view).map((c) => c.question), ["phone"]);
  view = { ...view, ...moveCondition(view, schema, "phone", "other") };
  assert.deepEqual(view.form!.questions, { phone: { label: "Which phone?" }, other: { when: [{ field: "devices", operator: "contains", value: "Phone" }] } });
  view = { ...view, ...conditionPatch(view, "other", null) };
  assert.deepEqual(view.form!.questions, { phone: { label: "Which phone?" } });
});

const formSchema: TableSchema = {
  fields: [
    { name: "id", type: "string" },
    { name: "name", type: "string", title: "Your name", constraints: { required: true } },
    { name: "email", type: "string", format: "email" },
    { name: "total", type: "number", computed: { expr: "1", dialect: "cel" } },
    { name: "tags", type: "array", constraints: { enum: ["a", "b"] } },
    { name: "loose", type: "array" },
    { name: "photo", type: "string", attachment: true },
    { name: "old", type: "string", deprecated: true },
  ],
};
const plainView = { id: "v", name: "V", layout: "table" as const };

test("a view made a form asks every column a person can fill in, and back again is as it was", () => {
  const made = layoutPatch(plainView, formSchema, "form");
  assert.deepEqual(made, { layout: "form", fields: ["name", "email", "tags"] });
  const back = layoutPatch({ ...plainView, ...made }, formSchema, "table");
  assert.ok("fields" in back && back.fields === undefined);
  // Columns it already showed are what it asks, in their order.
  assert.deepEqual(layoutPatch({ ...plainView, fields: ["email", "total", "name"] }, formSchema, "form").fields, ["email", "name"]);
  // A form whose questions were changed keeps them, with what no form asks after them.
  const changed = { ...plainView, layout: "form" as const, fields: ["email", "name"] };
  const columns = layoutPatch(changed, formSchema, "list").fields!;
  assert.deepEqual(columns, ["email", "name", "id", "total", "loose", "photo", "old"]);
  assert.deepEqual(layoutPatch({ ...changed, layout: "list", fields: columns }, formSchema, "form").fields, ["email", "name"]);
});

test("questions are listed in the form's order, then the columns it could ask; one every row needs stays", () => {
  const view = { ...plainView, layout: "form" as const, fields: ["email", "name", "total"] };
  assert.deepEqual(
    questionColumns(view, formSchema).map((q) => [q.field.name, q.asked, q.locked, q.cannot]),
    [["email", true, false, false], ["name", true, true, false], ["total", true, false, true], ["tags", false, false, false]],
  );
  assert.equal(questionShownPatch(view, formSchema, "name", false), null);
  assert.deepEqual(questionShownPatch(view, formSchema, "tags", true), { fields: ["email", "name", "total", "tags"] });
  assert.deepEqual(questionShownPatch(view, formSchema, "total", false), { fields: ["email", "name"] });
  // The last question that can be answered stays.
  assert.equal(questionShownPatch({ ...view, fields: ["email", "total"] }, formSchema, "email", false), null);
  assert.deepEqual(moveQuestion(view, formSchema, 1, 0), { fields: ["name", "email", "total"] });
  assert.equal(moveQuestion(view, formSchema, 0, 3), null);
  assert.equal(
    questionsNote(view, formSchema, "Touch and hold to reorder."),
    "Every row needs Your name, so it's always asked. Columns added later start off. Touch and hold to reorder.",
  );
});

test("a column with nothing else to call it is shown as words, as the engine shows it", () => {
  const shown: [string, string][] = [["title", "Title"], ["launched_at", "Launched at"], ["launchedAt", "Launched at"], ["éte_2", "Éte 2"], ["Full name", "Full name"], ["iPhone", "iPhone"], ["userID", "userID"], ["e-mail", "e-mail"], ["URL", "URL"], ["_", "_"]];
  for (const [name, words] of shown) assert.equal(columnWords(name), words, name);
  assert.equal(questionLabel(plainView, { name: "launched_at", type: "string" }), "Launched at");
  assert.equal(questionLabel(plainView, { name: "launched_at", type: "string", title: "Went live" }), "Went live");
});

test("a new question makes the column its answers need, titled with the words asked", () => {
  const make = (kind: typeof NEW_QUESTION.kind, words: string, choices = "", services: typeof NEW_QUESTION.services = []) => questionField({ kind, words, choices, services }, formSchema);
  assert.deepEqual(make("phone", "Your number"), { name: "your_number", title: "Your number", type: "string", display: "phone" });
  assert.equal(make("profile", "Where are you?"), null, "on no service, it could take nothing");
  assert.deepEqual(make("profile", "Where are you?", "", ["nostr", "x"]), { name: "where_are_you", title: "Where are you?", type: "string", format: "uri", profiles: ["nostr", "x"] });
  assert.deepEqual(make("words", " What do you do? "), { name: "what_do_you_do", title: "What do you do?", type: "string" });
  assert.deepEqual(make("email", "email"), { name: "email_2", title: "email", type: "string", format: "email" });
  assert.equal(make("number", "Team size")!.type, "number");
  assert.equal(make("date", "Start")!.type, "date");
  assert.equal(make("yesno", "Coming")!.type, "boolean");
  assert.equal(make("words", "id")!.name, "id_2");
  const long = make("words", "What would you most like us to build before the alpha opens?")!;
  assert.deepEqual([long.name, long.title], ["what_would_you_most_like_us_to_build", "What would you most like us to build before the alpha opens?"]);
  assert.equal(make("words", "x".repeat(60))!.name, "x".repeat(40));
  assert.equal(make("words", "  "), null);
  assert.equal(make("choice", "Size"), null);
  assert.deepEqual(make("choice", "Size", "Small, Large,Small, \n")!.categories, ["Small", "Large"]);
});

test("a row added from a view is asked every column a person can fill in, the view's own first", () => {
  const asked = addingView({ ...plainView, layout: "board", fields: ["email", "total", "name"] }, formSchema);
  assert.deepEqual([asked.layout, asked.fields], ["form", ["email", "name", "tags"]]);
});

test("a form's words and a question's are kept as typed, and nothing is left behind once cleared", () => {
  const view = { ...plainView, layout: "form" as const, fields: ["name", "email"] };
  assert.deepEqual(formTextPatch(view, "consent", "I agree "), { form: { consent: "I agree " } });
  assert.deepEqual(formTextPatch({ ...view, form: { consent: "Yes" } }, "consent", ""), { form: undefined });
  const worded = questionWordsPatch(view, "email", { label: "Your email", required: true });
  assert.deepEqual(worded, { form: { questions: { email: { label: "Your email", required: true } } } });
  assert.deepEqual(questionWordsPatch({ ...view, ...worded }, "email", { label: "", required: false }), { form: undefined });
  assert.equal(conditionFor(view, formSchema, "name"), null);
  assert.equal(conditionFor(view, formSchema, "email")![0]!.field, "name");
});

test("a condition without what it compares with is unfinished", () => {
  assert.equal(unfinishedCondition({ field: "a", operator: "eq" }), true);
  assert.equal(unfinishedCondition({ field: "a", operator: "in", value: [] }), true);
  assert.equal(unfinishedCondition({ field: "a", operator: "eq", value: false }), false);
  assert.equal(unfinishedCondition({ field: "a", operator: "empty" }), false);
});

test("how a form is shown is chosen, and one page is saying nothing", () => {
  const view: View = { id: "f", name: "Join", layout: "form", form: { title: "Join" } };
  assert.equal(formPagesOf(view), "one");
  const stepped = { ...view, ...formPagesPatch(view, "questions") } as View;
  assert.deepEqual(stepped.form, { title: "Join", pages: "questions" });
  assert.deepEqual(formPagesPatch(stepped, "one"), { form: { title: "Join" } });
  assert.equal(formPagesOf({ ...view, form: { pages: "cards" as never } }), "one");
  const sections = { ...view, form: { pages: "sections" as const } };
  assert.match(formPagesNote(sections), /start a section/);
  assert.doesNotMatch(formPagesNote({ ...sections, form: { ...sections.form, sections: [{ id: "you", title: "About you", before: "mail" }] } }), /start a section/);
});
