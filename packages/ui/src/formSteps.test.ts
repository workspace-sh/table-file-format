import { test } from "node:test";
import assert from "node:assert/strict";

import type { FormDefinition, FormField, FormSection } from "@workspace.sh/table-core";
import { askedForm, CONSENT, EMPTY_FORM, formPieces, formReduce, formTroubles, TOP, type FormDrafts, type FormState } from "./formFill";
import { INFORMATION } from "./formInformation";
import { formProgress, formSteps, LAST_STEP, START_STEP, stepAt, stepCount, stepOf, stepStops, stepTroubles } from "./formSteps";

const ask = (name: string, more: Partial<FormField> = {}): FormField => ({ id: `id-${name}`, name, type: "string", label: name, required: false, choices: [], constraints: {}, ...more });
const text = (id: string, before?: string, more: Partial<FormSection> = {}): FormSection => ({ id, title: id, ...(before ? { before } : {}), ...more });
const form = (more: Partial<FormDefinition> = {}): FormDefinition => ({ id: "f", title: "Join", fields: [ask("a"), ask("b"), ask("c")], pages: "questions", ...more });
const steps = (f: FormDefinition, drafts: FormDrafts = {}) => formSteps(f, formPieces(f, askedForm(f, drafts), drafts));
const names = (f: FormDefinition, drafts: FormDrafts = {}) => steps(f, drafts)?.map((s) => s.pieces.map((p) => (p.kind === "question" ? p.field.name : `#${p.section.id}`)).join(" "));

test("a form is one page unless it says otherwise, in words this knows", () => {
  const { pages: _one, ...plain } = form();
  assert.equal(steps(plain), null);
  assert.equal(steps(form({ pages: "cards" as never })), null);
  assert.equal(steps(form({ fields: [] })), null);
});

test("a question at a time: the start, each question with the text over it, and the last", () => {
  assert.deepEqual(names(form()), ["", "a", "b", "c", ""]);
  assert.deepEqual(names(form({ sections: [text("intro", "b"), text("more", "b"), text("after")] })), ["", "a", "#intro #more b", "c", "#after"]);
});

test("a section at a time: a page for each with a title, and one for what's before the first", () => {
  assert.deepEqual(names(form({ pages: "sections", sections: [text("two", "b")] })), ["", "a", "#two b c", ""]);
  assert.deepEqual(names(form({ pages: "sections", sections: [text("one", "a"), text("two", "c")] })), ["", "#one a b", "#two c", ""]);
  // Text without a title, or folded, is only text.
  assert.deepEqual(names(form({ pages: "sections", sections: [text("one", "a"), { id: "note", text: "Read this.", before: "b" }, text("small", "c", { folded: true })] })), ["", "#one a #note b #small c", ""]);
});

test("a section at a time with no sections to go by is one page", () => {
  assert.equal(steps(form({ pages: "sections" })), null);
  assert.equal(steps(form({ pages: "sections", sections: [text("after")] })), null);
  assert.equal(steps(form({ pages: "sections", sections: [text("small", "b", { folded: true })] })), null);
});

test("every question asked and all the text shown is on one step, once", () => {
  const f = form({ sections: [text("one", "a"), text("two", "b", { folded: true }), text("after"), text("end")] });
  for (const pages of ["questions", "sections"] as const) {
    const all = names({ ...f, pages })!.join(" ").split(" ").filter(Boolean);
    assert.deepEqual(all, ["#one", "a", "#two", "b", "c", "#after", "#end"], pages);
  }
});

const more = form({ fields: [ask("reply", { type: "boolean", required: true }), ask("mail", { when: [{ field: "reply", operator: "eq", value: true }] }), ask("c")] });

test("a follow-up has its page only while it's asked, and the count follows", () => {
  assert.deepEqual(names(more, { reply: "no" }), ["", "reply", "c", ""]);
  assert.deepEqual(names(more, { reply: "yes" }), ["", "reply", "mail", "c", ""]);
  assert.deepEqual(stepCount(steps(more, { reply: "yes" })!, 2), { n: 2, of: 3 });
  assert.deepEqual(stepCount(steps(more, { reply: "no" })!, 2), { n: 2, of: 2 });
  assert.equal(stepCount(steps(more)!, 0), null);
  assert.equal(stepCount(steps(more)!, 3), null);
});

test("a page keeps its name as others come and go, and one that has gone is the nearest there is", () => {
  const without = steps(more, { reply: "no" })!;
  const having = steps(more, { reply: "yes" })!;
  assert.equal(without[2]!.id, having[3]!.id);
  assert.equal(stepAt(having, having[3]!.id), 3);
  assert.equal(stepAt(without, having[2]!.id, 2), 2);
  assert.equal(stepAt(without, "page:gone", 99), without.length - 1);
});

test("a section's page with nothing asked on it is passed over, and its text doesn't land on the next", () => {
  const f = form({ pages: "sections", fields: [ask("reply", { type: "boolean", required: true }), ask("mail", { when: [{ field: "reply", operator: "eq", value: true }] }), ask("c")], sections: [text("you", "mail"), text("rest", "c")] });
  assert.deepEqual(names(f, { reply: "no" }), ["", "reply", "#rest c", ""]);
  assert.deepEqual(names(f, { reply: "yes" }), ["", "reply", "#you mail", "#rest c", ""]);
});

test("a link, a mistake and the way back each lead to the step they're on", () => {
  const all = steps(form({ consent: "I agree.", sections: [text("two", "b"), text("after")] }))!;
  assert.equal(stepOf(all, TOP), START_STEP);
  assert.equal(stepOf(all, CONSENT), LAST_STEP);
  assert.equal(stepOf(all, `#${INFORMATION}`), LAST_STEP);
  assert.equal(stepOf(all, "#after"), LAST_STEP);
  assert.equal(stepOf(all, "b"), all[2]!.id);
  assert.equal(stepOf(all, "#two"), all[2]!.id);
});

test("Next is held back by what's wrong on its step alone, and says that alone", () => {
  const f = form({ consent: "I agree.", fields: [ask("a", { required: true }), ask("b", { required: true })] });
  const check = (values: Record<string, unknown>, given: { consent: boolean }) => [
    ...f.fields.filter((x) => values[x.name] === undefined).map((x) => ({ field: x.name, code: "value.required" as const, details: {}, message: "" })),
    ...(given.consent ? [] : [{ code: "entry.consent" as const, details: {}, message: "" }]),
  ];
  const context = { form: f, check };
  const all = steps(f)!;
  assert.deepEqual(stepStops(f, all[1]!), ["a"]);
  assert.deepEqual(stepStops(f, all[3]!), [CONSENT]);
  assert.deepEqual(stepTroubles(f, all[1]!, formTroubles(EMPTY_FORM, context)).map((t) => t.at), ["a"]);
  assert.deepEqual(stepTroubles(f, all[0]!, formTroubles(EMPTY_FORM, context)), []);
  const tried: FormState = formReduce(EMPTY_FORM, { type: "tried", only: ["a"] }, context);
  assert.deepEqual(Object.keys(tried.said), ["a"]);
  // Said of one step, what's said of another stays.
  assert.deepEqual(Object.keys(formReduce(tried, { type: "tried", only: ["b"] }, context).said).sort(), ["a", "b"]);
  assert.deepEqual(Object.keys(formReduce(EMPTY_FORM, { type: "tried" }, context).said).length, 3);
});

test("progress on one page is as far down as the last answer, and by steps the steps gone past", () => {
  const { pages: _one, ...plain } = form();
  const at = (drafts: FormDrafts) => formProgress(plain, drafts, null, 0);
  assert.equal(at({}), 0);
  assert.equal(at({ a: "x" }), 1 / 3);
  assert.equal(at({ a: "", b: "x" }), 2 / 3);
  assert.equal(at({ c: "x" }), 1);
  const all = steps(form())!;
  assert.deepEqual(all.map((_, i) => formProgress(form(), {}, all, i)), [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(formProgress(form({ fields: [] }), {}, null, 0), 0);
});
