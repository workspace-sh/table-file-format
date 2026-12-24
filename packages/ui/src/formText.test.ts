// A form's text in its settings: the list it shares with the questions, and linking to it.

import { test } from "node:test";
import assert from "node:assert/strict";

import type { TableSchema, View } from "@workspace.sh/table-core";
import { addTextPatch, deleteSectionPatch, listedQuestions, moveListed, questionShownPatch, sectionName, sectionPatch, withLink } from "./viewEdit";

const schema: TableSchema = { fields: [{ name: "name", type: "string" }, { name: "email", type: "string" }] };
const view: View = { id: "v", name: "Sign up", layout: "form", fields: ["name", "email"] };
const patched = (v: View, patch: Partial<View> | null): View => ({ ...v, ...patch });
const order = (v: View) => listedQuestions(v, schema).map((l) => (l.kind === "text" ? `#${l.section.id}` : l.column.field.name));

test("text is added after the last question, with an id a link can name", () => {
  assert.equal(addTextPatch(view, { title: "  ", text: "" }), null);
  const one = patched(view, addTextPatch(view, { title: "How we use it!", text: "Kept." }));
  const two = patched(one, addTextPatch(one, { title: "How we use it", text: "" }));
  assert.deepEqual(two.form!.sections, [{ id: "how-we-use-it", title: "How we use it!", text: "Kept." }, { id: "how-we-use-it-2", title: "How we use it" }]);
  assert.deepEqual(order(two), ["name", "email", "#how-we-use-it", "#how-we-use-it-2"]);
});

test("moving a line keeps each piece of text above the question that follows it", () => {
  const one = patched(view, addTextPatch(view, { title: "About", text: "" }));
  const up = patched(one, moveListed(one, schema, 2, 1));
  assert.deepEqual(order(up), ["name", "#about", "email"]);
  assert.equal(up.form!.sections![0]!.before, "email");
  // The question below it moves to the top, and the text stays above what now follows it.
  const swapped = patched(up, moveListed(up, schema, 2, 0));
  assert.deepEqual(order(swapped), ["email", "name", "#about"]);
  assert.deepEqual(swapped.fields, ["email", "name"]);
  assert.equal("before" in swapped.form!.sections![0]!, false);
});

test("a question turned off leaves its text above the next one", () => {
  const one = patched(view, addTextPatch(view, { title: "About", text: "" }));
  const first = patched(one, moveListed(one, schema, 2, 0));
  assert.equal(first.form!.sections![0]!.before, "name");
  const off = patched(first, questionShownPatch(first, schema, "name", false));
  assert.equal(off.form!.sections![0]!.before, "email");
});

test("a link goes at the end of the words, and goes with the text it names", () => {
  const one = patched(view, addTextPatch(view, { title: "Use [of] answers", text: "" }));
  const section = one.form!.sections![0]!;
  const consent = withLink("I agree to  ", section);
  assert.equal(consent, "I agree to [Use of answers](#use-of-answers)");
  const linked = { ...one, form: { ...one.form, consent, description: `See ${consent}`, sections: [section, { id: "more", text: `As ${withLink("in", section)}.` }] } };
  const gone = patched(linked, deleteSectionPatch(linked, section.id));
  assert.equal(gone.form!.consent, "I agree to Use of answers");
  assert.equal(gone.form!.description, "See I agree to Use of answers");
  assert.deepEqual(gone.form!.sections, [{ id: "more", text: "As in Use of answers." }]);
});

test("a change keeps the id, and what's emptied is left unsaid", () => {
  const one = patched(view, addTextPatch(view, { title: "About", text: "Words" }));
  const next = patched(one, sectionPatch(one, "about", { title: "", folded: false, when: null, text: "Other words" }));
  assert.deepEqual(next.form!.sections, [{ id: "about", text: "Other words" }]);
  assert.equal(sectionName(next.form!.sections![0]!), "Other words");
});
