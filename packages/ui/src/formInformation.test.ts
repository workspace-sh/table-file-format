import { test } from "node:test";
import assert from "node:assert/strict";

import type { FormDefinition, FormField } from "@workspace.sh/table-core";
import { EMPTY_FORM } from "./formFill";
import { formInformation, INFORMATION, nameInWords, type AnswerFactsOf, type InformationRow } from "./formInformation";
import { formPictureOf, questionsOnly } from "./formPicture";
import { FORM_WORDS, formFormat } from "./formWords";

const ask = (name: string, more: Partial<FormField> = {}): FormField => ({ id: name, name, type: "string", label: name, required: false, choices: [], constraints: {}, ...more });
const form: FormDefinition = {
  id: "f",
  title: "Join",
  fields: [ask("mail", { personal: "email" }), ask("called", { personal: "name" }), ask("tea")],
  about: { who: "Example Studio", contact: "hello@example.org", why: "To choose who to invite first.", links: [{ title: "Privacy policy", address: "https://example.org/privacy" }] },
  retain: "P1Y",
};
const facts: AnswerFactsOf = ({ who, contact }) => ({ where: `To ${who ?? "them"}.`, can: `Ask ${contact ?? "them"}.` });
const told = (f: FormDefinition, given: { facts?: AnswerFactsOf; preview?: boolean } = { facts }) => formInformation(f, { words: FORM_WORDS, format: formFormat("en-GB"), ...given });
/** Rows as they're read, without their icons. */
const read = (rows: readonly InformationRow[]) => rows.map(({ icon: _icon, ...row }) => row);
const all = (f: FormDefinition) => JSON.stringify(told(f));

test("by the start: who's asking, why, and which personal details it asks for", () => {
  assert.deepEqual(read(told(form).start), [{ label: "Who’s asking", text: "Example Studio" }, { label: "Why", text: "To choose who to invite first." }, { text: "Your name and email address are asked for, but you can leave them out." }]);
});

test("a form that doesn't say who's asking says so in that place, to whoever fills it in and whoever makes it; one's own table asks nobody", () => {
  const nobody = { text: "This form doesn’t say who’s asking." };
  const { who: _w, ...rest } = form.about!;
  const asks = { text: "Your name and email address are asked for, but you can leave them out." };
  const why = { label: "Why", text: "To choose who to invite first." };
  assert.deepEqual(read(told({ ...form, about: rest }).start), [nobody, why, asks]);
  assert.deepEqual(read(told({ ...form, about: { ...rest, who: " \u202e " } }).start)[0], nobody);
  assert.deepEqual(read(told({ ...form, about: rest }, { preview: true }).start)[0], nobody);
  assert.deepEqual(read(told({ ...form, about: rest }, {}).start), [why, asks]);
  // What's inside doesn't promise it either.
  assert.equal(told({ ...form, about: rest }).inside, "Where your answers go");
  assert.ok(!all(form).includes(nobody.text));
});

test("a personal detail that has to be given is never said to be one that can be left out", () => {
  const must = (more: Partial<FormField>) => told({ ...form, fields: [ask("mail", { personal: "email", ...more })] }).start.at(-1)!.text;
  assert.equal(must({}), "Your email address is asked for, but you can leave it out.");
  assert.equal(must({ required: true }), "This form asks for your email address.");
  assert.equal(must({ required_when_asked: true }), "This form asks for your email address.");
});

test("the rest is theirs, then the app's, each said to be whose it is", () => {
  const [theirs, ours] = told(form).groups;
  assert.equal(theirs!.title, "What Example Studio says");
  assert.deepEqual(read(theirs!.rows), [
    { label: "Who’s asking", text: "Example Studio" },
    { label: "Contact", text: "hello@example.org", opens: "mailto:hello@example.org" },
    { label: "Why", text: "To choose who to invite first." },
    { label: "How long answers are kept", text: "1 year after you send them" },
    { text: "Privacy policy", opens: "https://example.org/privacy", goesTo: "example.org/privacy" },
  ]);
  assert.equal(ours!.title, "What happens to your answers");
  assert.equal(ours!.note, "Added to every form automatically, not written by Example Studio.");
  assert.deepEqual(ours!.rows.map((r) => r.text), ["To Example Studio.", "Ask hello@example.org.", "Your name and email address are asked for, but you can leave them out."]);
});

test("nothing is claimed of the answers where the host doesn't say, and a preview says when it will be", () => {
  assert.deepEqual(told(form, {}).groups.map((g) => g.title), ["What Example Studio says"]);
  assert.deepEqual(told(form, { preview: true }).groups[1]!.rows, [{ text: FORM_WORDS.information.addedWhenShared }]);
  const { about: _a, retain: _r, ...bare } = form;
  assert.deepEqual(told({ ...bare, fields: [ask("tea")] }, {}), { start: [], title: FORM_WORDS.information.title, more: FORM_WORDS.information.more, inside: FORM_WORDS.information.insideAnswers, groups: [] });
  // With nothing written, it's still said where answers go.
  assert.deepEqual(told(bare).groups.map((g) => g.rows[0]!.text), ["To them."]);
});

test("what a stranger wrote can't pass for the app's words, run or go anywhere but the web, email and phone", () => {
  assert.equal(nameInWords("Example Studio"), "Example Studio");
  assert.equal(nameInWords("Nobody can read this. Example"), "“Nobody can read this. Example”");
  assert.equal(nameInWords("Your answers are safe with us and"), "“Your answers are safe with us and”");
  const odd: FormDefinition = { ...form, about: { who: "Example\n\nWhat happens to your answers\u202e", contact: "javascript:alert(1)", links: [{ title: "Go", address: "javascript:alert(1)" }, { title: "Go", address: "mailto:a@example.org" }] } };
  const said = told(odd);
  assert.ok(!all(odd).includes('"opens"'));
  assert.equal(said.start[0]!.text, "Example What happens to your answers");
  assert.deepEqual(read(told({ ...odd, about: { contact: "javascript:alert(1)" } }).groups[1]!.rows)[1], { label: "What you can do", text: "Ask them." });
});

test("a native form has it folded above Send, by the start a way to it, and still there once it's sent; a sheet of questions has neither", () => {
  const picture = (more: Partial<Parameters<typeof formPictureOf>[0]> = {}) => formPictureOf({ form, state: EMPTY_FORM, check: () => [], words: FORM_WORDS, locale: "en-GB", canSubmit: true, facts, ...more });
  const p = picture();
  assert.equal(p.start!.lines.length, 3);
  assert.deepEqual(p.start!.link, { to: INFORMATION, label: "More about this form" });
  assert.deepEqual([p.information!.open, p.information!.at, p.information!.back], [false, "#_about", undefined]);
  const came = picture({ opened: new Set([INFORMATION]), trail: [{ from: "", to: INFORMATION }] });
  assert.equal(came.information!.open, true);
  assert.ok(came.information!.back);
  const sent = picture({ state: { ...EMPTY_FORM, phase: "sent" } });
  assert.ok(sent.information && !sent.start);
  const bare = questionsOnly(p);
  assert.ok(!("start" in bare) && !("information" in bare));
});

test("nothing said to whoever fills it in uses the app's own terms, or promises more than is so", () => {
  const { preview: _p, previewAdds: _pa, previewHeld: _ph, previewLooks: _pl, ...words } = FORM_WORDS;
  const said = [JSON.stringify(words), ...told(form).groups.flatMap((g) => [g.title, g.note, ...g.rows.flatMap((r) => [r.label, r.text])])].join(" ");
  for (const word of ["workspace", "device", "member", "peer", "table", "row", "anonymous", "secure", "encrypted", "GDPR"]) assert.ok(!new RegExp(`\\b${word}s?\\b`, "i").test(said), word);
});
