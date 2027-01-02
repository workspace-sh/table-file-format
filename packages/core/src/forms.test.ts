// Forms: the shared cases (conformance/forms), through the engine as WebAssembly and natively, then
// what's this wrapper's own: patterns, what isn't JSON, a table's rows, its warnings.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadEdn } from "../../../edn/js/src/index.js";
import { RowsNotLoadedError } from "./changes.js";
import { formulaEngine, setFormulaEngine } from "./engine.js";
import { acceptEntry, checkEntry, formDefinition, formProblems, makeEntry, shownFields, type FormDefinition } from "./forms.js";
import { addressOf, missingForPublic, oneLine } from "./formAbout.js";
import { newId } from "./id.js";
import { problemsOf } from "./problems.js";
import type { HeldEntry, ParsedTable, Row, TableSchema, View } from "./types.js";

type Said = { message?: string; code: string; field?: string };
interface Cases {
  schema: TableSchema;
  forms: { name: string; view: View; definition: FormDefinition; missing: string[]; problems: Said[] }[];
  checks: { description: string; form: string; values: Record<string, unknown>; consent?: boolean; now?: string; problems: Said[] }[];
  entries: { description: string; form: string; rows?: Row[]; held?: HeldEntry[]; many?: number; entry: unknown; receivedAt: string; answer: Record<string, unknown> }[];
}
const { schema, forms, checks, entries } = JSON.parse(readFileSync(new URL("../../../conformance/forms/cases.json", import.meta.url), "utf8")) as Cases;
const form = (name: string) => forms.find((f) => f.name === name)!;
const unworded = (problems: readonly Said[]) =>
  problems.map(({ message, ...p }) => {
    assert.ok(message && !message.includes("undefined"), `${p.code}: ${message}`);
    return p;
  });

const engine = formulaEngine()!;
for (const binding of ["wasm", "native"] as const) {
  // The native one is built for each machine: the committed one is linux-x64's.
  const loaded = await loadEdn({ binding }).catch((why: unknown) => {
    if (binding === "native") return null;
    throw why;
  });
  const skip = loaded ? false : "no native engine is built for this machine (edn/js/build-native.sh)";
  const through = (name: string, run: () => void) =>
    test(`${name} (${binding})`, { skip }, () => {
      setFormulaEngine(loaded as never);
      try {
        run();
      } finally {
        setFormulaEngine(engine);
      }
    });

  through("conformance/forms: what each form asks for, and why it can't work", () => {
    for (const { name, view, definition, missing, problems } of forms) {
      assert.deepEqual(formDefinition(schema, view), definition, name);
      assert.deepEqual(missingForPublic(formDefinition(schema, view)), missing, name);
      assert.deepEqual(unworded(formProblems(schema, view)), problems, name);
    }
  });
  through("conformance/forms: values checked", () => {
    for (const { description, form: name, values, consent, now, problems } of checks) {
      assert.deepEqual(unworded(checkEntry(form(name).definition, values, { consent, now })), problems, description);
    }
  });
  through("conformance/forms: entries accepted", () => {
    for (const { description, form: name, rows = [], held, many, entry, receivedAt, answer } of entries) {
      const said = acceptEntry({ schema, rows, ...(held ? { heldEntries: held } : {}) }, form(name).view, entry, { receivedAt, ...(many !== undefined ? { many } : {}) });
      assert.deepEqual("problems" in said ? { ...said, problems: unworded(said.problems) } : said, answer, description);
      // Its bytes as a line are these keys in this order.
      if ("row" in said) assert.deepEqual(Object.keys(said.row), Object.keys(answer["row"] as Row), description);
    }
  });
}

const definition = form("sign-up").definition;
const view = form("sign-up").view;
const good = { email: "ada@example.org", name: "Ada", platforms: ["web"] };
const receivedAt = "2026-12-13T19:05:00Z";

test("a send_label is given trimmed, and left out when it's empty or longer than 40 characters", () => {
  const given = (label: unknown) => {
    const v = { ...view, form: { ...(view as { form: object }).form, send_label: label } } as View;
    return [formDefinition(schema, v).send_label, formProblems(schema, v).map((p) => p.code).includes("form.send-label")];
  };
  assert.deepEqual(given(undefined), [undefined, false]);
  assert.deepEqual(given("  Join the waitlist "), ["Join the waitlist", false]);
  assert.deepEqual(given(""), [undefined, false]);
  assert.deepEqual(given("   "), [undefined, false]);
  assert.deepEqual(given("x".repeat(40)), ["x".repeat(40), false]);
  assert.deepEqual(given("x".repeat(41)), [undefined, true]);
});

test("an entry made is one that's accepted, with an id and a time of its own", () => {
  const entry = makeEntry(definition, { ...good, size: "", status: "joined" }, { consent: true });
  assert.match(entry.id, /^[ybndrfg8ejkmcpqxot1uwisza345h769]{26}$/);
  assert.match(entry.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.deepEqual(entry.values, good);
  assert.equal(entry.consent, definition.consent);
  assert.deepEqual(Object.keys(entry.asked), definition.fields.map((f) => f.name));
  assert.equal(acceptEntry({ schema, rows: [] }, view, entry, { receivedAt }).answer, "row");
  assert.equal(makeEntry(definition, good).consent, undefined);
  assert.throws(() => makeEntry(definition, good, { id: "r1" }), /26 characters/);
  assert.throws(() => makeEntry(definition, good, { at: "now" }), /"at"/);
});

test("values that aren't JSON's are said to be wrong, and never throw", () => {
  const codes = (values: Record<string, unknown>) => checkEntry(definition, { ...good, ...values }, { consent: true }).map((p) => p.code);
  assert.deepEqual(codes({ size: NaN }), ["value.type"]);
  assert.deepEqual(codes({ size: undefined }), []);
  const loop: Record<string, unknown> = {};
  loop["name"] = loop;
  assert.deepEqual(checkEntry(definition, loop, { consent: true }).map((p) => p.code), ["entry.malformed"]);
  assert.deepEqual(codes({ size: 10n }), ["entry.malformed"]);
  assert.deepEqual(codes({ name: "a".repeat(300_000) }), ["entry.malformed"]);
  // `pattern` isn't in `values` of an object's own: nothing is asked of what it inherits.
  assert.deepEqual(checkEntry({ ...definition, fields: [{ ...definition.fields[7]!, name: "toString" }] }, {}, { consent: true }), []);
});

test("whatever is received has an answer", () => {
  const deep = `${'{"a":'.repeat(50_000)}1${"}".repeat(50_000)}`;
  let nested: unknown = 1;
  for (let i = 0; i < 50_000; i++) nested = [nested];
  const loop: { self?: unknown } = {};
  loop.self = loop;
  const entry = makeEntry(definition, good, { consent: true });
  for (const received of [undefined, null, 0, "", "null", "\u0000", deep, nested, loop, () => 1, Symbol("x"), [entry], new Date(), { ...entry, id: {} }, { ...entry, values: "x" }, `{"id":"\ud800"}`, JSON.stringify(entry).replace("Ada", "\\ud800"), "x".repeat(1_000_000)]) {
    const said = acceptEntry({ schema, rows: [] }, view, received, { receivedAt });
    assert.ok(said.answer === "refused" && said.problems[0]!.code === "entry.malformed", String(JSON.stringify(said)));
  }
  // `__proto__` is a name like any other, and writes nothing.
  const said = acceptEntry({ schema, rows: [] }, view, JSON.stringify(entry).replace('"values":{', '"values":{"__proto__":{"status":"joined"},'), { receivedAt });
  assert.ok(said.answer === "row");
  assert.equal(said.row["status"], undefined);
  assert.throws(() => acceptEntry({ schema, rows: [] }, view, entry, { receivedAt: "today" }), /receivedAt/);
});

test("an entry is compared with every row, so a table whose rows aren't here can't take one", () => {
  const entry = makeEntry(definition, good, { consent: true });
  const table = { schema, rows: [], indexed: {}, path: "people" } as unknown as ParsedTable;
  assert.throws(() => acceptEntry(table, view, entry, { receivedAt }), RowsNotLoadedError);
});

test("the table's keys: what's empty is the same in a primary key, and nothing in another (SPEC section 2)", () => {
  const keyed = { ...schema, primaryKey: ["name", "size"], uniqueKeys: [["name", "site"]] } as TableSchema;
  const entry = makeEntry(definition, good, { consent: true });
  const other = newId();
  const said = acceptEntry({ schema: keyed, rows: [{ id: other, name: "Ada" }] }, view, entry, { receivedAt });
  assert.ok(said.answer === "held");
  assert.deepEqual(said.problems.map((p) => [p.code, p.details]), [["key.primary", { fields: "name,size", other }]]);
  assert.match(said.problems[0]!.message, /primary key/);
});

test("a pattern that isn't a RegExp checks nothing, and one the form doesn't ask for is still the row's", () => {
  const fields = (pattern: string) => ({ ...schema, fields: schema.fields.map((f) => (f.name === "code" ? { ...f, constraints: { pattern } } : f)) });
  assert.deepEqual(checkEntry(formDefinition(fields("("), view), { ...good, code: "x" }, { consent: true }), []);
  const timed = { ...schema, fields: schema.fields.map((f) => (f.name === "made" ? { ...f, constraints: { pattern: "^1999" } } : f)) };
  const said = acceptEntry({ schema: timed, rows: [] }, view, makeEntry(definition, good, { consent: true, at: "2026-12-13T19:04:11Z" }), { receivedAt });
  assert.ok(said.answer === "held");
  assert.deepEqual(said.problems.map((p) => [p.field, p.code]), [["made", "value.pattern"]]);
});

test("a form that can't work as it's written is the table's warning, of its view", () => {
  const awkward = form("awkward");
  const table = { schema, rows: [], views: [awkward.view, view, { id: "v1", name: "All", layout: "table", fields: ["gone"] }] } as unknown as ParsedTable;
  const problems = problemsOf(table, "people").filter((p) => p.code.startsWith("form."));
  assert.deepEqual(problems.map((p) => p.code), awkward.problems.map((p) => p.code));
  assert.ok(problems.every((p) => p.severity === "warning" && p.at.kind === "view" && p.at.view === "v3" && p.fixes.length === 0 && p.table === "people"));
  assert.deepEqual(problems[0], { code: "form.no-field", severity: "warning", table: "people", at: { kind: "view", view: "v3" }, details: { view: "Awkward", field: "gone", key: "fields" }, message: "Awkward: the form's fields names gone, which the table hasn't", fixes: [] });
});

test("shownFields leaves out what the answers don't call for, and marks what has to be answered", () => {
  const form = {
    id: "f",
    title: "f",
    fields: [
      { id: "a", name: "kind", type: "string", label: "Kind", required: true, choices: [{ value: "other", label: "Other" }], constraints: {} },
      { id: "b", name: "which", type: "string", label: "Which", required: false, required_when_asked: true, when: [{ field: "kind", operator: "eq", value: "other" }], choices: [], constraints: {} },
    ],
  } as FormDefinition;
  assert.deepEqual(shownFields(form, {}).map((f) => f.name), ["kind"]);
  assert.deepEqual(shownFields(form, { kind: "other" }).map((f) => [f.name, f.required]), [["kind", true], ["which", true]]);
});

test("before the engine has loaded, a question that waits on an answer waits for it too", () => {
  const before = formulaEngine();
  setFormulaEngine(null);
  try {
    const form = { id: "f", title: "f", fields: [{ name: "a" }, { name: "b", when: [{ field: "a", operator: "not_empty" }] }] } as unknown as FormDefinition;
    assert.deepEqual(shownFields(form, { a: "x" }).map((f) => f.name), ["a"]);
  } finally {
    setFormulaEngine(before);
  }
});

test("a contact and a link open only what they seem to: an email address, a phone number or a web page", () => {
  assert.equal(addressOf("hello@example.org"), "mailto:hello@example.org");
  assert.equal(addressOf(" +44 (0)20 7946 0000 "), "tel:+4402079460000");
  assert.equal(addressOf("https://example.org/contact?a=1#b"), "https://example.org/contact?a=1#b");
  assert.equal(addressOf("example.org/contact"), "https://example.org/contact");
  for (const not of ["", "ask at the desk", "javascript:alert(1)", "http://example.org", "data:text/html,x", "https://example.org@example.net/", "https://example.org\\@example.net", "https://ex\u0430mple.org", "a@b", "a@example.org?bcc=c@example.org", "12"])
    assert.equal(addressOf(not), null, not);
});

test("a contact nobody could use is one a form open to anyone is still without", () => {
  const { definition } = form("sign-up");
  assert.deepEqual(missingForPublic({ ...definition, about: { ...definition.about, contact: "ask at the desk" } }), ["contact"]);
});

test("someone else's words are one line, with nothing that turns round what's beside them", () => {
  assert.equal(oneLine(" Example\n\n Studio\u202e ", 80), "Example Studio");
  assert.equal(oneLine("x".repeat(100), 10), `${"x".repeat(9)}…`);
});
