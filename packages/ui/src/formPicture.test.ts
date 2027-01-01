import { test } from "node:test";
import assert from "node:assert/strict";

import type { EntryProblem, FormDefinition, FormField } from "@workspace.sh/table-core";
import { EMPTY_FORM, formReduce, type FormCheck, type FormState } from "./formFill";
import { draftNow, formPictureOf, type PictureRow } from "./formPicture";
import { FORM_WORDS } from "./formWords";

const ask = (name: string, type: FormField["type"], more: Partial<FormField> = {}): FormField => ({ id: name, name, type, label: name, required: false, choices: [], constraints: {}, ...more });
const some = (...values: string[]) => values.map((value) => ({ value, label: value }));
const formOf = (...fields: FormField[]): FormDefinition => ({ id: "f", title: "Dinner", description: "Come along.\n\nBring a friend.", fields });

/** Stands in for the engine's check: what's required. */
let asked: FormDefinition;
const check: FormCheck = (values, { consent }) => {
  const problems: EntryProblem[] = [];
  if (asked.consent && !consent) problems.push({ code: "entry.consent", details: {}, message: "" });
  for (const f of asked.fields) if (f.required && (values[f.name] === "" || values[f.name] === undefined)) problems.push({ field: f.name, code: "value.required", details: {}, message: "" });
  return problems;
};

const picture = (form: FormDefinition, state: FormState = EMPTY_FORM, more: Partial<Parameters<typeof formPictureOf>[0]> = {}) => ((asked = form), formPictureOf({ form, state, check, words: FORM_WORDS, canSubmit: true, ...more }));
const rowsOf = (form: FormDefinition, state?: FormState) => picture(form, state).sections.map((s) => s.rows);

test("Send says the form's own words where it has them, and the app's otherwise", () => {
  const form = formOf(ask("name", "string"));
  assert.equal(picture({ ...form, send_label: "Join the waitlist" }).send?.label, "Join the waitlist");
  assert.equal(picture({ ...form, send_label: "   " }).send?.label, FORM_WORDS.send);
  assert.equal(picture(form, EMPTY_FORM, { words: { ...FORM_WORDS, send: "Enviar" } }).send?.label, "Enviar");
});

test("each question is a section: its words, (optional) where it is, and its help", () => {
  const p = picture(formOf(ask("name", "string", { required: true, help: "As on your passport." }), ask("note", "string")));
  assert.equal(p.title, "Dinner");
  assert.deepEqual(p.description, ["Come along.", "Bring a friend."]);
  assert.deepEqual(
    p.sections.map((s) => [s.header, s.help]),
    [
      ["name", "As on your passport."],
      ["note (optional)", undefined],
    ],
  );
  assert.equal(p.note, FORM_WORDS.skipOptional);
  assert.equal(p.send?.label, FORM_WORDS.send);
  assert.equal(p.send?.enabled, true);
});

test("each kind of answer is the control the platform asks it with", () => {
  const form = formOf(
    ask("name", "string", { autocomplete: "name" }),
    ask("email", "string", { format: "email" }),
    ask("count", "integer", { constraints: { minimum: 0 } }),
    ask("stay", "boolean"),
    ask("meal", "string", { choices: some("Meat", "Fish") }),
    ask("tags", "array", { choices: some("a", "b") }),
    ask("day", "date"),
    ask("for", "duration"),
  );
  const kinds = rowsOf(form).map((rows) => rows.map((r) => r.kind));
  assert.deepEqual(kinds, [["text"], ["text"], ["text"], ["toggle"], ["options"], ["options"], ["toggle"], ["pair"]]);
  const [name, email, count] = rowsOf(form) as [PictureRow[], PictureRow[], PictureRow[]];
  assert.deepEqual(name[0], { kind: "text", at: "name", key: "0:name", seed: "", placeholder: "name", keyboard: "default", capitalize: "words", autocorrect: false, several: false, content: "name", returns: "next" });
  assert.equal(email[0]!.kind === "text" && email[0]!.keyboard, "email");
  assert.equal(count[0]!.kind === "text" && count[0]!.keyboard, "integer");
});

test("the last question's Return sends", () => {
  const rows = rowsOf(formOf(ask("a", "string"), ask("b", "string")));
  assert.equal(rows[0]![0]!.kind === "text" && rows[0]![0]!.returns, "next");
  assert.equal(rows[1]![0]!.kind === "text" && rows[1]![0]!.returns, "send");
});

test("a date is a switch, and the system's picker once it's on", () => {
  const form = formOf(ask("day", "date"));
  assert.deepEqual(rowsOf(form)[0], [{ kind: "toggle", at: "day", label: FORM_WORDS.giveDate.date, on: false, role: "giveDate" }]);
  const answered = formReduce(EMPTY_FORM, { type: "answer", at: "day", draft: "2027-03-04" }, { form, check });
  assert.deepEqual(rowsOf(form, answered)[0], [
    { kind: "date", at: "day", label: "day", mode: "date", draft: "2027-03-04", clear: FORM_WORDS.clearDate },
  ]);
});

test("choices are ticked, and an optional one can be let go of", () => {
  const form = formOf(ask("meal", "string", { choices: some("Meat", "Fish") }));
  const chosen = formReduce(EMPTY_FORM, { type: "answer", at: "meal", draft: "Fish" }, { form, check });
  assert.deepEqual(rowsOf(form, chosen)[0], [
    {
      kind: "options",
      at: "meal",
      many: false,
      options: [
        { value: "Meat", label: "Meat", on: false },
        { value: "Fish", label: "Fish", on: true },
      ],
      clear: FORM_WORDS.clearAnswer,
    },
  ]);
});

test("a choice's colour goes with its name, in rows and in a menu, for every platform that draws the picture", () => {
  const coloured = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `${i}`, label: `Choice ${i}`, ...(i > 0 ? { color: "teal" } : {}) }));
  for (const n of [3, 12]) {
    const form = formOf(ask("stage", "string", { choices: coloured(n) }));
    const row = rowsOf(form, EMPTY_FORM)[0]![0] as unknown as { kind: string; options: { value: string; color?: string }[] };
    assert.equal(row.kind, n === 3 ? "options" : "menu");
    assert.deepEqual(row.options.filter((o) => o.value !== "").slice(0, 2).map((o) => o.color), [undefined, "teal"]);
  }
});

test("what's wrong is said under its question, and listed by Send once it's been pressed", () => {
  const form = formOf(ask("name", "string", { required: true }));
  asked = form;
  const tried = formReduce(EMPTY_FORM, { type: "tried" }, { form, check });
  const p = picture(form, tried, { tries: 1 });
  assert.ok(p.sections[0]!.wrong);
  assert.equal(p.send?.summary, FORM_WORDS.summary(1));
});

test("sent, closed and already answered say so in place of the questions", () => {
  const form = formOf(ask("name", "string"));
  const sent = formReduce(formReduce(EMPTY_FORM, { type: "sending" }, { form, check }), { type: "answered", answer: { ok: true } }, { form, check });
  assert.deepEqual(picture(form, sent).sent, { paragraphs: [FORM_WORDS.confirmation], another: FORM_WORDS.sendAnother });
  assert.equal(picture(form, sent).description, undefined);
  assert.equal(picture(form, EMPTY_FORM, { closed: true }).message, FORM_WORDS.closed);
  assert.equal(picture(form, EMPTY_FORM, { alreadySent: true }).message, FORM_WORDS.alreadySent);
  assert.deepEqual(picture(form, EMPTY_FORM, { closed: true }).sections, []);
});

test("a preview says what sending does, and can't send with nowhere to send to", () => {
  const form = formOf(ask("name", "string"));
  assert.match(picture(form, EMPTY_FORM, { preview: true }).preview ?? "", new RegExp(FORM_WORDS.previewAdds.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(picture(form, EMPTY_FORM, { canSubmit: false }).send?.enabled, false);
});

test("another entry is a new set of text fields", () => {
  const form = formOf(ask("name", "string"));
  const key = (round: number) => {
    const row = picture(form, EMPTY_FORM, { round }).sections[0]!.rows[0]!;
    return row.kind === "text" ? row.key : null;
  };
  assert.notEqual(key(0), key(1));
});

test("a date picked is the draft the web's inputs write, in local time", () => {
  const d = new Date(2027, 2, 4, 19, 30);
  assert.equal(draftNow("date", d), "2027-03-04");
  assert.equal(draftNow("time", d), "19:30");
  assert.equal(draftNow("datetime", d), "2027-03-04T19:30");
});

test("a switch says what it is, with no heading over it saying it again", () => {
  const p = picture(formOf(ask("stay", "boolean"), ask("name", "string")));
  assert.equal(p.sections[0]!.header, undefined);
  assert.equal(p.sections[1]!.header, "name (optional)");
});

test("where it can't be sent, Send says why: the table can only be viewed here", () => {
  const form = formOf(ask("name", "string"));
  assert.equal(picture(form, EMPTY_FORM, { canSubmit: false }).send?.why, FORM_WORDS.viewOnly);
  assert.equal(picture(form).send?.why, undefined);
  assert.equal(picture(form, EMPTY_FORM, { canSubmit: false, closed: true }).send?.why, undefined);
});

test("agreeing is a switch here, and the words say so", () => {
  const form = { ...formOf(ask("name", "string")), consent: "I agree." };
  asked = form;
  const tried = formReduce(EMPTY_FORM, { type: "tried" }, { form, check });
  assert.equal(picture(form, tried, { tries: 1 }).consent?.wrong, FORM_WORDS.consentSwitch);
});

test("text among the questions is drawn in its place, folded or not, with where its words go", () => {
  const form = formOf(ask("name", "string"));
  const sectioned = {
    ...form,
    description: "Read [the plan](#plan) first.",
    consent_words: "I agree to [how answers are used](#use).",
    consent: "I agree to [how answers are used](#use).\n\n## Use\n\nKept a year.",
    sections: [
      { id: "plan", title: "The plan", text: "A **short** one. See [use](#use) and [nowhere](#gone).", before: form.fields[0]!.name },
      { id: "use", title: "How answers are used", text: "Kept a year.", folded: true },
    ],
  } as unknown as FormDefinition;
  const at = (opened: ReadonlySet<string>) => formPictureOf({ form: sectioned, state: EMPTY_FORM, check: () => [], words: FORM_WORDS, canSubmit: true, opened });
  const picture = at(new Set());
  assert.equal(picture.sections[0]!.at, "#plan");
  assert.equal(picture.sections[0]!.header, "The plan");
  assert.deepEqual(picture.sections[0]!.rows, [{ kind: "note", text: "A short one. See use and nowhere.", own: true, markdown: "A **short** one. See use and nowhere.", links: [{ to: "use", label: "How answers are used" }] }]);
  // A link followed leaves a way back where it led, to where it was.
  const came = (from: string) => formPictureOf({ form: sectioned, state: EMPTY_FORM, check: () => [], words: FORM_WORDS, canSubmit: true, trail: [{ from, to: "use" }] }).sections.at(-1)!.back;
  assert.deepEqual(came("#plan"), { label: "Back to The plan" });
  assert.deepEqual(came("#top"), { label: "Back to the start" });
  assert.deepEqual(came("\u0000consent"), { label: "Back to what you agree to" });
  assert.equal(picture.sections.at(-1)!.back, undefined);
  assert.equal(picture.sections[1]!.at, form.fields[0]!.name);
  assert.deepEqual(picture.sections.at(-1)!.fold, { title: "How answers are used", open: false });
  assert.deepEqual(at(new Set(["use"])).sections.at(-1)!.fold, { title: "How answers are used", open: true });
  assert.deepEqual(picture.descriptionLinks, [{ to: "plan", label: "The plan" }]);
  assert.deepEqual(picture.consent!.paragraphs, ["I agree to how answers are used."]);
  assert.deepEqual(picture.consent!.links, [{ to: "use", label: "How answers are used" }]);
  // A sheet of questions alone has no sections, so it keeps the whole of what's agreed to.
  const bare = formPictureOf({ form: sectioned, state: EMPTY_FORM, check: () => [], words: FORM_WORDS, canSubmit: true, bare: true });
  assert.equal(bare.sections[0]!.at, form.fields[0]!.name);
  assert.ok(bare.consent!.paragraphs.includes("Kept a year."));
});

test("a form a step at a time is drawn whole by a drawing that doesn't ask for steps", () => {
  const f: FormDefinition = { id: "f", title: "Join", description: "Hello.", pages: "questions", fields: ["a", "b"].map((name) => ({ id: name, name, type: "string", label: name, required: false, choices: [], constraints: {} })) };
  const draw = (step?: { id: string; at: number }) => formPictureOf({ form: f, state: EMPTY_FORM, check: () => [], words: FORM_WORDS, canSubmit: true, ...(step ? { step } : {}) });
  const whole = draw();
  assert.deepEqual([whole.step, whole.sections.length, whole.send?.label], [undefined, 2, "Send"]);
  const start = draw({ id: "start", at: 0 });
  assert.deepEqual([start.title, start.description, start.sections.length, start.send, start.step?.next, start.step?.back], ["Join", ["Hello."], 0, undefined, "Start", undefined]);
  const second = draw({ id: "page:b", at: 2 });
  assert.deepEqual([second.title, second.description, second.sections.map((x) => x.at), second.step], ["", undefined, ["b"], { id: "page:b", count: "Question 2 of 2", next: "Next", back: "Back" }]);
  const last = draw({ id: "last", at: 3 });
  assert.deepEqual([last.sections.length, last.send?.label, last.step?.next, last.step?.title], [0, "Send", undefined, FORM_WORDS.steps.last]);
});
