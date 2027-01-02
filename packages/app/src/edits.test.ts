import { test } from "node:test";
import assert from "node:assert/strict";

import type { ParsedTable } from "@workspace.sh/table-core";
import { tables } from "@workspace.sh/table-fixtures";
import {
  onTable,
  rowTitleFor,
  withBody,
  withCell,
  withChoice,
  withField,
  withoutChoice,
  withoutField,
  rowsHolding,
  withFieldMoved,
  withFieldPatch,
  withoutRow,
  withoutView,
  withRow,
  withRowAt,
  withViewPatch,
} from "./edits.ts";

const tasks = tables["tasks"]!;
const ledger = tables["ledger"]!;
const version = (t: ParsedTable) => (t.schema["schema-version"] as number | undefined) ?? 1;

test("an edit returns a new table and leaves the one it was given alone", () => {
  const edited = withCell(tasks, "ytjc8tj8w8ftnbf9h86s5k9jfk", "title", "Renamed");
  assert.equal(edited.rows.find((r) => r.id === "ytjc8tj8w8ftnbf9h86s5k9jfk")!.title, "Renamed");
  assert.equal(tasks.rows.find((r) => r.id === "ytjc8tj8w8ftnbf9h86s5k9jfk")!.title, "Land .table extension");
  assert.equal(edited.rows.length, tasks.rows.length);
});

test("a new row is an id at the end; deleting one takes its body with it", () => {
  const added = withRow(tasks, "new1");
  assert.deepEqual(added.rows.at(-1), { id: "new1" });
  const withPage = withBody(added, "new1", "# Notes");
  assert.equal(withPage.bodies?.["new1"], "# Notes");
  const gone = withoutRow(withPage, "new1");
  assert.equal(gone.rows.some((r) => r.id === "new1"), false);
  assert.equal(gone.bodies?.["new1"], undefined);
  assert.equal(withBody(withPage, "new1", "").bodies?.["new1"], undefined);
});

test("a page saved after its row was deleted leaves no orphan body", () => {
  const gone = withoutRow(withRow(tasks, "new1"), "new1");
  assert.equal(withBody(gone, "new1", "# Late"), gone);
});

test("a row goes above or below another in a Sheet view's file order", () => {
  const first = ledger.rows[0]!.id;
  const below = withRowAt(ledger, "f179qhc4jxi7y", first, "below", "ins");
  assert.equal(below.rows[1]!.id, "ins");
  const above = withRowAt(ledger, "f179qhc4jxi7y", first, "above", "ins");
  assert.equal(above.rows[0]!.id, "ins");
});

test("a field's title is cosmetic; its constraints, formula or relation bump the schema version", () => {
  assert.equal(version(withFieldPatch(tasks, "title", { title: "Task" })), version(tasks));
  assert.equal(version(withFieldPatch(tasks, "priority", { constraints: { minimum: 1 } })), version(tasks) + 1);
  assert.equal(version(withFieldPatch(tasks, "priority", { computed: { expr: "1" } } as never)), version(tasks) + 1);
});

test("a choice is added once, whether the schema writes it as a string or an object", () => {
  // Deals' stages are objects ({ value, label, color }).
  const deals = tables["deals"]!;
  assert.equal(withChoice(deals, "stage", "won"), deals);
  const status = tasks.schema.fields.find((f) => f.name === "status")!;
  const first = (status.categories ?? status.constraints!.enum!)[0]!;
  const existing = typeof first === "string" ? first : first.value;
  assert.equal(withChoice(tasks, "status", existing), tasks);
  const added = withChoice(tasks, "status", "blocked");
  assert.equal(added.schema.fields.find((f) => f.name === "status")!.categories!.length, (status.categories ?? status.constraints!.enum!).length + 1);
  assert.equal(version(added), version(tasks) + 1);
});

test("fields move one place, not past either end", () => {
  const moved = withFieldMoved(tasks, "project", -1);
  assert.deepEqual(moved.schema.fields.slice(0, 2).map((f) => f.name), ["project", "title"]);
  assert.equal(withFieldMoved(tasks, "title", -1), tasks);
});

test("a new field joins the view it was added from, when that view lists its fields", () => {
  const listing = withViewPatch(withViewPatch(tasks, "juycicwios88m", { fields: ["title"] }), "mufe9nmjruiq5", { fields: ["title", "status"] });
  const added = withField(listing, { name: "notes", type: "string" }, "juycicwios88m");
  assert.deepEqual(added.views.find((v) => v.id === "juycicwios88m")!.fields, ["title", "notes"]);
  assert.deepEqual(added.views.find((v) => v.id === "mufe9nmjruiq5")!.fields, ["title", "status"]);
  assert.equal(withField(added, { name: "notes", type: "string" }, "juycicwios88m"), added);
});

test("the last view is never removed", () => {
  const one = withoutView(tasks, "mufe9nmjruiq5");
  assert.equal(one.views.length, 1);
  assert.equal(withoutView(one, "juycicwios88m"), one);
});

test("onTable edits one table in an app's map and leaves the rest", () => {
  const all = { "projects/tasks": tasks, "household-budget/ledger": ledger };
  const next = onTable(all, "projects/tasks", (t) => withCell(t, "ytjc8tj8w8ftnbf9h86s5k9jfk", "priority", 9));
  assert.equal(next["household-budget/ledger"], ledger);
  assert.equal(next["projects/tasks"]!.rows[0]!.priority, 9);
  assert.equal(onTable(all, "nope/none", (t) => t), all);
});

test("a row is named by its first text field", () => {
  assert.equal(rowTitleFor(tasks, "ytjc8tj8w8ftnbf9h86s5k9jfk"), "Land .table extension");
  assert.equal(rowTitleFor(tasks, "missing"), "missing");
});

test("removing a choice takes it from the field and from every row that held it", () => {
  const companies = tables["companies"]!;
  const held = rowsHolding(companies, "industry", "Design");
  assert.ok(held > 0);
  const without = withoutChoice(companies, "industry", "Design");
  const values = (without.schema.fields.find((f) => f.name === "industry")!.categories ?? []).map((o) => (typeof o === "string" ? o : o.value));
  assert.ok(!values.includes("Design"));
  assert.equal(rowsHolding(without, "industry", "Design"), 0);
  assert.ok(version(without) > version(companies));
  // A list keeps its other items.
  const tagged = companies.rows.find((r) => Array.isArray(r.tags) && (r.tags as string[]).includes("agency") && (r.tags as string[]).length > 1)!;
  const after = withoutChoice(companies, "tags", "agency").rows.find((r) => r.id === tagged.id)!;
  assert.deepEqual(after.tags, (tagged.tags as string[]).filter((t) => t !== "agency"));
});

test("deleting a field takes it from the schema, every row and every view that names it", () => {
  const companies = tables["companies"]!;
  const without = withoutField(companies, "industry");
  assert.ok(!without.schema.fields.some((f) => f.name === "industry"));
  assert.ok(without.rows.every((r) => !("industry" in r)));
  for (const v of without.views) {
    assert.ok(!(v.fields ?? []).includes("industry"));
    assert.ok(!(v.sort ?? []).some((s) => s.field === "industry"));
    assert.ok(!(v.filter ?? []).some((f) => f.field === "industry"));
    assert.notEqual(v.group?.field, "industry");
    assert.notEqual(v.board_field, "industry");
  }
  assert.equal(withoutField(companies, "no-such-field"), companies);
});

test("deleting a field takes the colour rules that colour it or ask about it, and leaves the rest (D53)", () => {
  const companies = tables["companies"]!;
  const colors = [
    { filter: [{ field: "industry", operator: "eq" as const, value: "Retail" }], color: "red" },
    { filter: [{ field: "employees", operator: "gt" as const, value: 100 }], color: "green", field: "industry" },
    { filter: [{ field: "employees", operator: "gt" as const, value: 100 }], color: "blue" },
  ];
  const coloured = { ...companies, views: companies.views.map((v, i) => (i === 0 ? { ...v, colors } : v)) };
  assert.deepEqual(withoutField(coloured, "industry").views[0]!.colors, [colors[2]]);
  assert.equal("colors" in withoutField(withoutField(coloured, "industry"), "employees").views[0]!, false);
});

test("withField: beside a field, in the schema and the view that lists its fields", () => {
  const view = tasks.views[0]!;
  const listed = { ...tasks, views: [{ ...view, fields: tasks.schema.fields.map((f) => f.name) }, ...tasks.views.slice(1)] };
  const second = listed.schema.fields[1]!.name;
  const out = withField(listed, { name: "extra", type: "string" }, view.id, { name: second, side: "before" });
  assert.equal(out.schema.fields[1]!.name, "extra");
  assert.equal(out.views[0]!.fields![1], "extra");
  const after = withField(listed, { name: "extra", type: "string" }, view.id, { name: second, side: "after" });
  assert.equal(after.schema.fields[2]!.name, "extra");
  assert.equal(after.views[0]!.fields![2], "extra");
});

test("deleting a field takes the merged blocks with a corner in it, and keeps the rest (D58)", () => {
  const companies = tables["companies"]!;
  const [first, ...others] = companies.views;
  const merged = [
    { from: { field: "industry", row: "a" }, to: { field: "name", row: "b" } },
    { from: { field: "name", row: "a" }, to: { field: "name", row: "b" } },
  ];
  const table = { ...companies, views: [{ ...first!, merged }, ...others] };
  assert.deepEqual(withoutField(table, "industry").views[0]!.merged, [merged[1]]);
  assert.equal("merged" in withoutField({ ...table, views: [{ ...first!, merged: [merged[0]!] }] }, "industry").views[0]!, false);
});
