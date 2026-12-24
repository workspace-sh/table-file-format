// A form's text in its settings: the list it shares with the questions, and linking to it.

import { test } from "node:test";
import assert from "node:assert/strict";

import type { TableSchema, View } from "@workspace.sh/table-core";
import { addTextPatch, deleteSectionPatch, listedQuestions, moveListed, questionShownPatch, sectionName, sectionPatch, editedWords, formLinks, linkWords, newLink, plainWords, unlinkAt } from "./viewEdit";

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

test("a field shows the words, and its links apart from them", () => {
  const md = "I agree to [how you use my answers](#use), and [the rules](https://example.org/r).";
  assert.equal(plainWords(md), "I agree to how you use my answers, and [the rules](https://example.org/r).");
  assert.deepEqual(formLinks(md), [{ words: "how you use my answers", to: "use" }]);
  assert.equal(unlinkAt(md, 0), "I agree to how you use my answers, and [the rules](https://example.org/r).");
});

test("typing leaves a link on its words", () => {
  const md = "I agree to [how answers are used](#use).";
  const typed = (next: string) => editedWords(md, next);
  // Before, after and at either edge: the link is unchanged.
  assert.equal(typed("Yes, I agree to how answers are used."), "Yes, I agree to [how answers are used](#use).");
  assert.equal(typed("I agree to how answers are used. Thanks"), "I agree to [how answers are used](#use). Thanks");
  assert.equal(typed("I agree to see how answers are used."), "I agree to see [how answers are used](#use).");
  // Inside them: taken in. Some deleted: what's left. All deleted: gone.
  assert.equal(typed("I agree to how your answers are used."), "I agree to [how your answers are used](#use).");
  assert.equal(typed("I agree to how answers."), "I agree to [how answers](#use).");
  assert.equal(typed("I agree answers are used."), "I agree [answers are used](#use).");
  assert.equal(typed("I agree to ."), "I agree to .");
  assert.equal(editedWords("plain", "plainer"), "plainer");
});

test("a link is put on words the field has, once each", () => {
  assert.equal(linkWords("I agree to the terms.", "the terms", "use"), "I agree to [the terms](#use).");
  assert.equal(linkWords("[see](#a) and see", "see", "b"), "[see](#a) and [see](#b)");
  assert.equal(linkWords("I agree.", "disagree", "use"), null);
  assert.equal(linkWords("one\ntwo", "one\ntwo", "use"), null);
  assert.deepEqual(newLink("consent", "I agree.", [{ id: "use" }]), { field: "consent", words: "I agree.", to: "use" });
  assert.deepEqual(newLink("description", "One.\n\nTwo.", [{ id: "a" }, { id: "b" }]), { field: "description", words: "", to: "" });
});

test("text deleted leaves its links' words", () => {
  const one = patched(view, addTextPatch(view, { title: "Use [of] answers", text: "" }));
  const section = one.form!.sections![0]!;
  const consent = linkWords("I agree to how answers are used", "how answers are used", section.id)!;
  const linked = { ...one, form: { ...one.form, consent, description: `See ${consent}`, sections: [section, { id: "more", text: `As in [that](#${section.id}).` }] } };
  const gone = patched(linked, deleteSectionPatch(linked, section.id));
  assert.equal(gone.form!.consent, "I agree to how answers are used");
  assert.equal(gone.form!.description, "See I agree to how answers are used");
  assert.deepEqual(gone.form!.sections, [{ id: "more", text: "As in that." }]);
});

test("a change keeps the id, and what's emptied is left unsaid", () => {
  const one = patched(view, addTextPatch(view, { title: "About", text: "Words" }));
  const next = patched(one, sectionPatch(one, "about", { title: "", folded: false, when: null, text: "Other words" }));
  assert.deepEqual(next.form!.sections, [{ id: "about", text: "Other words" }]);
  assert.equal(sectionName(next.form!.sections![0]!), "Other words");
});
