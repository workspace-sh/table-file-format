// tableProblems against the schema-errors example (workspace-fixtures): each
// of its rows says in its Problem column what is wrong with it, and each is
// found, with its code, place and fixes. The other examples have none.

import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { parseBundle } from "./parser.js";
import { problemsOf, tableProblems, type Problem, type ProblemCode } from "./problems.js";
import { formQuestionFields, formQuestionList } from "./forms.js";
import { UnreadableSchemaError } from "./parse-text.js";
import { fixtureBundles, fixturesDir } from "./test-fixtures.js";
import type { FieldType } from "./types.js";

const schemaErrors = () => parseBundle(resolve(fixturesDir, "schema-errors.table"));

/** The row whose Problem column starts with `label`. */
async function rowLabelled(label: string): Promise<string> {
  const row = (await schemaErrors()).tables["problems"]!.rows.find((r) => String(r["problem"]).startsWith(label));
  assert.ok(row, `no row labelled ${label}`);
  return row.id;
}

const at = (p: Problem) => (p.at.kind === "cell" || p.at.kind === "row" ? p.at.row : undefined);

test("every labelled row of schema-errors has its problem, and the row with none has none", async () => {
  const problems = tableProblems(await schemaErrors(), { problems: ["receipt.txt", "unused.txt"] });
  const cases: [string, ProblemCode][] = [
    ["Wrong type: text in a whole-number", "value.type"],
    ["Wrong type: not a year and month", "value.type"],
    ["Wrong type: not a date", "value.type"],
    ["Required:", "value.required"],
    ["Not a choice: status", "value.choice"],
    ["Not a choice: a tag", "value.choice"],
    ["Below the minimum", "value.minimum"],
    ["Above the maximum", "value.maximum"],
    ["Not above the exclusive minimum", "value.exclusive-minimum"],
    ["Not below the exclusive maximum", "value.exclusive-maximum"],
    ["Before the minimum date", "value.minimum"],
    ["Too short", "value.min-length"],
    ["Too long", "value.max-length"],
    ["Doesn't match the pattern", "value.pattern"],
    ["Not unique: email (second)", "value.unique"],
    ["Primary key: sku and region (second)", "key.primary"],
    ["Unique key: person and week (second)", "key.unique"],
    ["A formula for a field the table hasn't", "cell.no-field"],
    ["Dangling link", "relation.dangling"],
    ["A cell's formula twice", "cell.repeated"],
    ["A value typed over a cell's formula", "cell.typed-over"],
  ];
  for (const [label, code] of cases) {
    const id = await rowLabelled(label);
    assert.ok(problems.some((p) => p.code === code && at(p) === id), `${label}: ${code}`);
  }
  const clean = await rowLabelled("No problem");
  assert.deepEqual(problems.filter((p) => at(p) === clean), []);
});

test("schema-errors has every problem that has no row of its own: lines, files, fields and warnings", async () => {
  const problems = tableProblems(await schemaErrors(), { problems: ["receipt.txt", "unused.txt"] });
  const codes = new Set(problems.map((p) => p.code));
  for (const code of [
    "id.missing", "body.orphaned", "cell.no-row", "field.id-repeated", "line.not-json", "line.not-row", "line.conflict-marker",
    "line.id-repeated", "line.repeat-left-out", "cell.line-unreadable", "file.malformed", "bundle.not-a-table", "attachment.orphaned",
  ] as ProblemCode[]) {
    assert.ok(codes.has(code), code);
  }
  const marker = problems.filter((p) => p.code === "line.conflict-marker");
  assert.deepEqual(marker.map((p) => (p.at.kind === "line" ? p.at.text : "")), ["<<<<<<< ours", "=======", ">>>>>>> theirs"]);
  assert.equal(problems.find((p) => p.code === "attachment.orphaned")!.details["file"], "unused.txt");
  // A choice no row has yet is how a table starts, not a problem (a form's options before anyone answers).
  assert.ok(!problems.some((p) => (p.code as string) === "choice.unused"));
});

test("each problem has a severity by what it is: invalid, pointing nowhere, or only said", async () => {
  const problems = tableProblems(await schemaErrors());
  const of = (code: ProblemCode) => problems.find((p) => p.code === code)!.severity;
  assert.equal(of("value.type"), "error");
  assert.equal(of("line.conflict-marker"), "error");
  assert.equal(of("relation.dangling"), "warning");
  assert.equal(of("line.repeat-left-out"), "notice");
  assert.equal(of("cell.typed-over"), "notice");
});

test("a value's fixes correct it first, then widen the rule, which says it changes the schema", async () => {
  const problems = tableProblems(await schemaErrors());
  const below = problems.find((p) => p.code === "value.minimum" && p.details["limit"] === 0)!;
  assert.deepEqual(below.fixes.map((f) => [f.kind, f.label, f.changesSchema]), [
    ["set-value", "Make it 0", false],
    ["change-field", "Lower the minimum to -5", true],
  ]);
  const tag = problems.find((p) => p.code === "value.choice" && p.details["value"] === '"blue"')!;
  assert.deepEqual(tag.fixes.map((f) => f.label), ["Remove “blue”", "Add “blue” as a choice"]);
  const repeated = problems.find((p) => p.code === "line.id-repeated")!;
  assert.deepEqual(repeated.fixes.map((f) => f.kind), ["choose-line", "keep-as-new-row", "remove-line"]);
});

test("the other examples have no errors and no warnings", async () => {
  for (const [name, bundle] of Object.entries(await fixtureBundles())) {
    const found = tableProblems(bundle).filter((p) => p.severity !== "notice");
    assert.deepEqual(found.map((p) => `${p.table}: ${p.message}`), [], name);
  }
});

test("a table read through its index says its rows aren't checked, and nothing about them", async () => {
  const table = { ...(await schemaErrors()).tables["problems"]!, rows: [], indexed: { count: 40, version: 1 } };
  const problems = problemsOf(table, "problems");
  assert.ok(problems.some((p) => p.code === "rows.not-checked" && p.severity === "notice"));
  assert.ok(!problems.some((p) => p.code.startsWith("value.") || p.code === "cell.no-row" || p.code === "body.orphaned"));
});

test("a schema.json that isn't JSON is fatal, and says so by its code", async () => {
  await assert.rejects(parseBundle(resolve(fixturesDir, "broken", "schema-unreadable.table")), (err: unknown) => {
    assert.ok(err instanceof UnreadableSchemaError);
    assert.equal(err.code, "schema.unreadable");
    assert.match(err.path, /schema\.json$/);
    return true;
  });
});

test("formula-errors has a column of every field type", async () => {
  const all: FieldType[] = ["string", "number", "integer", "boolean", "date", "datetime", "time", "year", "yearmonth", "array", "object", "duration", "geopoint", "geojson", "any"];
  const types = new Set((await fixtureBundles())["formula-errors"]!.tables["errors"]!.schema.fields.map((f) => f.type));
  assert.deepEqual(all.filter((t) => !types.has(t)), []);
});

test("a formula in a column a form fills is a problem; elsewhere it isn't", () => {
  const schema = { fields: [{ name: "name", type: "string" }, { name: "notes", type: "string" }] } as never;
  const views = [{ id: "f", name: "Sign up", layout: "form", fields: ["name"], form: {} }] as never;
  const table = { schema, rows: [{ id: "r1", name: "a", notes: "b" }], views, cells: [{ id: "r1", field: "name", expr: "(str 1)" }, { id: "r1", field: "notes", expr: "(str 2)" }] } as never;
  const codes = problemsOf(table, "t").filter((p) => p.code.startsWith("cell.")).map((p) => `${p.code}:${(p as { details?: { field?: string } }).details?.field}`);
  assert.deepEqual(codes, ["cell.form-question:name"]);
});

test("formQuestionFields: a form's questions and its time_field", () => {
  const views = [
    { id: "f", name: "F", layout: "form", fields: ["a", "b"], form: { time_field: "at" } },
    { id: "g", name: "G", layout: "table", fields: ["c"] },
  ] as never;
  assert.deepEqual([...formQuestionFields(views)].sort(), ["a", "at", "b"]);
});

test("formQuestionList: the same list while the views are the same, a new one when they change, one empty list for none", () => {
  const views = [{ id: "f", name: "F", layout: "form", fields: ["a"], form: { time_field: "at" } }] as never;
  const first = formQuestionList(views);
  assert.deepEqual([...first].sort(), ["a", "at"]);
  assert.equal(formQuestionList(views), first);
  const changed = [{ id: "f", name: "F", layout: "form", fields: ["a", "b"] }] as never;
  assert.deepEqual([...formQuestionList(changed)].sort(), ["a", "b"]);
  assert.equal(formQuestionList(undefined), formQuestionList([{ id: "t", name: "T", layout: "table" }] as never));
  assert.equal(formQuestionList(undefined).length, 0);
});
