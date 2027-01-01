import { test } from "node:test";
import assert from "node:assert/strict";

import type { EntryProblem, FormDefinition, FormField } from "@workspace.sh/table-core";
import {
  askedForm,
  formPieces,
  draftOf,
  draftsChanged,
  firstTyped,
  initialDrafts,
  CONSENT,
  EMPTY_FORM,
  cannotSend,
  durationDraft,
  durationOf,
  durationParts,
  entryValue,
  entryValues,
  formControl,
  formInputHints,
  formReduce,
  formStops,
  formTroubles,
  monthDraft,
  monthParts,
  nextStop,
  readNumber,
  requiredNote,
  roomLeft,
  tidyAddress,
  troublesSaid,
  type FormContext,
  type FormEvent,
  type FormState,
} from "./formFill";

const ask = (name: string, type: FormField["type"], more: Partial<FormField> = {}): FormField => ({ id: name, name, type, label: name, required: false, choices: [], constraints: {}, ...more });
const some = (...values: string[]) => values.map((value) => ({ value, label: value }));
const formOf = (...fields: FormField[]): FormDefinition => ({ id: "f", title: "F", fields });

/** Stands in for the engine's check: what's required, an email's @, a number, and agreeing. */
const contextOf = (form: FormDefinition): FormContext => ({
  form,
  check: (values, { consent }) => {
    const problems: EntryProblem[] = [];
    for (const f of form.fields) {
      const v = values[f.name];
      if (v === undefined) {
        if (f.required) problems.push({ field: f.name, code: "value.required", details: {}, message: "" });
      } else if (f.type === "integer" && !Number.isInteger(v)) problems.push({ field: f.name, code: "value.type", details: {}, message: "" });
      else if (f.format === "email" && !String(v).includes("@")) problems.push({ field: f.name, code: "value.format", details: {}, message: "" });
    }
    if (form.consent && !consent) problems.push({ code: "entry.consent", details: {}, message: "" });
    return problems;
  },
});
const after = (context: FormContext, ...events: FormEvent[]): FormState => events.reduce((s, e) => formReduce(s, e, context), EMPTY_FORM);
const saidIn = (state: FormState, context: FormContext) => troublesSaid(state, formTroubles(state, context)).map((t) => `${t.at}: ${t.code}`);

test("each kind of field is answered with its own control", () => {
  assert.equal(formControl(ask("a", "string")), "line");
  assert.equal(formControl(ask("a", "string", { constraints: { maxLength: 80 } })), "line");
  assert.equal(formControl(ask("a", "string", { constraints: { maxLength: 500 } })), "lines");
  // An address is one line however long it may be.
  assert.equal(formControl(ask("a", "string", { format: "uri", constraints: { maxLength: 500 } })), "line");
  assert.equal(formControl(ask("a", "integer")), "number");
  assert.equal(formControl(ask("a", "year")), "number");
  assert.equal(formControl(ask("a", "yearmonth")), "month");
  assert.equal(formControl(ask("a", "duration")), "duration");
  assert.equal(formControl(ask("a", "array", { choices: some("x") })), "many");
  assert.equal(formControl(ask("a", "array")), "list");
  assert.equal(formControl(ask("a", "string", { choices: some("x", "y") })), "one");
  assert.equal(formControl(ask("a", "string", { choices: some(..."abcdefghijkl") })), "pick");
  assert.equal(formControl(ask("a", "string", { unsupported: "attachment" })), "unsupported");
  assert.equal(formControl(ask("a", "object")), "unsupported");
});

test("a yes or no that's needed is asked, not taken from a box left empty", () => {
  assert.equal(formControl(ask("a", "boolean")), "checkbox");
  assert.equal(formControl(ask("a", "boolean", { required: true })), "yesNo");
  assert.equal(entryValue(ask("a", "boolean"), undefined), false);
  assert.equal(entryValue(ask("a", "boolean", { required: true }), undefined), undefined);
  assert.equal(entryValue(ask("a", "boolean", { required: true }), "no"), false);
});

test("a number is read as someone writes it, and never guessed at", () => {
  assert.equal(readNumber("1,200", "en"), 1200);
  assert.equal(readNumber("1,200.5", "en"), 1200.5);
  assert.equal(readNumber("1.200,5", "de"), 1200.5);
  assert.equal(readNumber("1.200", "de"), 1200);
  assert.equal(readNumber("1.5", "de"), 1.5);
  assert.equal(readNumber("1,5", "en"), 1.5);
  assert.equal(readNumber("1 200,50", "fr"), 1200.5);
  assert.equal(readNumber("− 3", "en"), -3);
  assert.equal(readNumber("١٢", "ar"), 12);
  assert.equal(readNumber("1.2.3", "en"), null);
  assert.equal(readNumber("12 people", "en"), null);
  assert.equal(readNumber("1e5", "en"), null);
  assert.equal(readNumber("", "en"), null);
});

test("what can't be a value is handed over as typed, so it's refused and not lost", () => {
  assert.equal(entryValue(ask("a", "integer"), "a few"), "a few");
  assert.equal(entryValue(ask("a", "integer"), "2.5"), 2.5);
  assert.equal(entryValue(ask("a", "integer"), "  "), undefined);
  assert.equal(entryValue(ask("a", "duration"), "ages hours"), "ages");
});

test("text loses the space around it, and nothing typed is no answer", () => {
  assert.equal(entryValue(ask("a", "string"), "  Ada "), "Ada");
  assert.equal(entryValue(ask("a", "string"), "   "), undefined);
  assert.deepEqual(entryValue(ask("a", "array"), "one\n\n two \n"), ["one", "two"]);
});

test("a web address typed without its start is given it; anything else is left", () => {
  assert.equal(tidyAddress("example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(tidyAddress(" https://example.com "), "https://example.com");
  assert.equal(tidyAddress("mailto:ada@example.org"), "mailto:ada@example.org");
  assert.equal(tidyAddress("my website"), "my website");
  assert.equal(tidyAddress("ada@example.org"), "ada@example.org");
});

test("choices go in the order they're listed, whatever order they were chosen in", () => {
  assert.deepEqual(entryValue(ask("a", "array", { choices: some("x", "y", "z") }), ["z", "x"]), ["x", "z"]);
  assert.equal(entryValue(ask("a", "array", { choices: some("x") }), []), undefined);
  assert.equal(entryValue(ask("a", "integer", { choices: some("1", "2") }), "2"), 2);
});

test("a time has its seconds, and a date and time is the moment it is", () => {
  assert.equal(entryValue(ask("a", "time"), "09:30"), "09:30:00");
  assert.equal(entryValue(ask("a", "datetime"), "2026-04-01T09:30"), new Date(2026, 3, 1, 9, 30).toISOString().replace(".000Z", "Z"));
});

test("a month is two halves, and half of one isn't an answer", () => {
  const form = formOf(ask("paid", "yearmonth"));
  const context = contextOf(form);
  assert.deepEqual(monthParts(monthDraft("2026", "05")), { year: "2026", month: "05" });
  assert.equal(entryValue(form.fields[0]!, "2026-05"), "2026-05");
  assert.equal(entryValue(form.fields[0]!, monthDraft("", "05")), undefined);
  const half = after(context, { type: "answer", at: "paid", draft: monthDraft("", "05") }, { type: "leave", at: "paid" });
  assert.deepEqual(saidIn(half, context), ["paid: value.unfinished"]);
  assert.equal(monthDraft("", ""), "");
});

test("a duration is an amount of a unit, the one its bounds are in to begin with", () => {
  assert.deepEqual(durationParts(ask("a", "duration"), undefined), { amount: "", unit: "hours" });
  assert.deepEqual(durationParts(ask("a", "duration", { constraints: { minimum: "P1D" } }), undefined), { amount: "", unit: "days" });
  assert.deepEqual(durationParts(ask("a", "duration", { constraints: { maximum: "PT90M" } }), undefined), { amount: "", unit: "minutes" });
  assert.deepEqual(durationParts(ask("a", "duration"), durationDraft("", "weeks")), { amount: "", unit: "weeks" });
  assert.equal(entryValue(ask("a", "duration"), durationDraft("90", "minutes")), "PT90M");
  assert.equal(entryValue(ask("a", "duration"), durationDraft("", "weeks")), undefined);
  assert.equal(durationOf(1.5, "hours"), "PT1H30M");
  assert.equal(durationOf(1.5, "weeks"), "P10DT12H");
  // Half a month isn't a number of days.
  assert.equal(durationOf(1.5, "months"), undefined);
});

test("only what was answered is in the entry, and only what the form asks", () => {
  const form = formOf(ask("name", "string"), ask("size", "integer"), ask("cv", "string", { unsupported: "attachment" }));
  assert.deepEqual(entryValues(form, { name: "Ada", cv: "x", gone: "y" }), { name: "Ada" });
});

test("the keyboard and what a device can fill in follow the form, never a guess from a name", () => {
  assert.equal(formInputHints(ask("e", "string", { format: "email" })).autocomplete, "email");
  assert.equal(formInputHints(ask("e", "string", { format: "email" })).mode, "email");
  assert.equal(formInputHints(ask("s", "string", { format: "uri" })).autocomplete, "url");
  assert.equal(formInputHints(ask("name", "string")).autocomplete, undefined);
  const name = formInputHints(ask("n", "string", { autocomplete: "given-name" }));
  assert.deepEqual([name.autocomplete, name.autocapitalize, name.autocorrect], ["given-name", "words", false]);
  assert.equal(formInputHints(ask("p", "string", { autocomplete: "tel" })).mode, "tel");
  assert.equal(formInputHints(ask("y", "year")).mode, "numeric");
  for (const token of ["current-password", "new-password", "one-time-code", "cc-number", "section-a cc-csc"]) assert.equal(formInputHints(ask("x", "string", { autocomplete: token })).autocomplete, undefined);
});

test("room left is said near the limit, and past it", () => {
  const field = ask("a", "string", { constraints: { maxLength: 100 } });
  assert.equal(roomLeft(field, "x".repeat(50)), null);
  assert.equal(roomLeft(field, "x".repeat(85)), 15);
  assert.equal(roomLeft(field, "x".repeat(104)), -4);
  assert.equal(roomLeft(ask("a", "string"), "x"), null);
  // Characters as the check counts them: an emoji is one.
  assert.equal(roomLeft(field, "😀".repeat(95)), 5);
  // Lines to write in say how much is wanted from the start; a limit nobody would reach doesn't.
  const long = { ...field, constraints: { maxLength: 1000 } };
  assert.equal(formControl(long), "lines");
  assert.equal(roomLeft(long, undefined), 1000);
  assert.equal(roomLeft(long, "x".repeat(260)), 740);
  const most = { ...field, constraints: { maxLength: 20_000 } };
  assert.equal(roomLeft(most, "x"), null);
  assert.equal(roomLeft(most, "x".repeat(19_960)), 40);
});

test("what's wrong is said once someone leaves an answer, not while they type it", () => {
  const context = contextOf(formOf(ask("email", "string", { required: true, format: "email" })));
  const typing = after(context, { type: "answer", at: "email", draft: "ada" });
  assert.deepEqual(saidIn(typing, context), []);
  const left = formReduce(typing, { type: "leave", at: "email" }, context);
  assert.deepEqual(saidIn(left, context), ["email: value.format"]);
  // Until it's right, and then at once.
  assert.deepEqual(saidIn(formReduce(left, { type: "answer", at: "email", draft: "ada.example" }, context), context), ["email: value.format"]);
  const right = formReduce(left, { type: "answer", at: "email", draft: "ada@example.org" }, context);
  assert.deepEqual(saidIn(right, context), []);
  // Coming back to change it is typing again.
  assert.deepEqual(saidIn(formReduce(right, { type: "answer", at: "email", draft: "ada" }, context), context), []);
});

test("a question passed over isn't a mistake yet; one emptied is", () => {
  const context = contextOf(formOf(ask("name", "string", { required: true })));
  assert.deepEqual(saidIn(after(context, { type: "leave", at: "name" }), context), []);
  assert.deepEqual(saidIn(after(context, { type: "answer", at: "name", draft: "A" }, { type: "answer", at: "name", draft: "" }, { type: "leave", at: "name" }), context), ["name: value.required"]);
});

test("starting to answer clears that it was missing, and says nothing more until it's left", () => {
  const context = contextOf(formOf(ask("email", "string", { required: true, format: "email" })));
  const tried = after(context, { type: "tried" });
  assert.deepEqual(saidIn(tried, context), ["email: value.required"]);
  assert.deepEqual(saidIn(formReduce(tried, { type: "answer", at: "email", draft: "a" }, context), context), []);
});

test("trying to send says everything that's wrong, in the order it's asked, agreeing last", () => {
  const form = { ...formOf(ask("name", "string", { required: true }), ask("size", "integer"), ask("email", "string", { required: true, format: "email" })), consent: "I agree." };
  const context = contextOf(form);
  const tried = after(context, { type: "answer", at: "size", draft: "few" }, { type: "tried" });
  assert.deepEqual(saidIn(tried, context), ["name: value.required", "size: value.type", "email: value.required", `${CONSENT}: entry.consent`]);
  assert.deepEqual(saidIn(formReduce(tried, { type: "consent", agreed: true }, context), context).length, 3);
});

test("part of a date is said to be part of one, before that it's missing", () => {
  const context = contextOf(formOf(ask("day", "date", { required: true })));
  const part = after(context, { type: "leave", at: "day", unfinished: true });
  assert.deepEqual(saidIn(part, context), ["day: value.unfinished"]);
  assert.deepEqual(saidIn(formReduce(part, { type: "answer", at: "day", draft: "2026-05-01" }, context), context), []);
});

test("while it's being sent nothing changes, and a failure keeps everything", () => {
  const context = contextOf(formOf(ask("name", "string", { required: true })));
  const sending = after(context, { type: "answer", at: "name", draft: "Ada" }, { type: "sending" });
  assert.equal(formReduce(sending, { type: "answer", at: "name", draft: "Eve" }, context), sending);
  const failed = formReduce(sending, { type: "answered", answer: { ok: false, message: "No connection" } }, context);
  assert.equal(failed.phase, "filling");
  assert.equal(failed.drafts["name"], "Ada");
  assert.deepEqual(failed.failed, { code: "other", message: "No connection" });
  assert.equal(formReduce(failed, { type: "sending" }, context).failed, null);
});

test("an answer refused by whoever receives it is said at its question until it's changed", () => {
  const context = contextOf(formOf(ask("email", "string", { format: "email" })));
  const refused = after(context, { type: "answer", at: "email", draft: "ada@example.org" }, { type: "sending" }, { type: "answered", answer: { ok: false, problems: [{ field: "email", code: "value.unique", details: {}, message: "" }] } });
  assert.deepEqual(saidIn(refused, context), ["email: value.unique"]);
  assert.equal(refused.failed, null);
  const changed = formReduce(refused, { type: "answer", at: "email", draft: "ada2@example.org" }, context);
  assert.deepEqual(formTroubles(changed, context), []);
});

test("a form that closed meanwhile says so, and a problem with nowhere to be said is a failure to send", () => {
  const context = contextOf(formOf(ask("name", "string")));
  const answered = (code: EntryProblem["code"], field?: string) =>
    after(context, { type: "sending" }, { type: "answered", answer: { ok: false, problems: [{ code, details: {}, message: "", ...(field ? { field } : {}) }] } }).failed;
  assert.deepEqual(answered("entry.closed"), { code: "entry.closed" });
  assert.deepEqual(answered("entry.malformed"), { code: "other" });
  assert.deepEqual(answered("value.required", "not-asked"), { code: "other" });
});

test("sent, it's empty, and another can be started", () => {
  const context = contextOf(formOf(ask("name", "string")));
  const sent = after(context, { type: "answer", at: "name", draft: "Ada" }, { type: "sending" }, { type: "answered", answer: { ok: true } });
  assert.equal(sent.phase, "sent");
  assert.deepEqual(sent.drafts, {});
  assert.equal(formReduce(sent, { type: "another" }, context), EMPTY_FORM);
});

test("focus goes from question to question, past what can't be answered, and the last one sends", () => {
  const form = { ...formOf(ask("a", "string"), ask("cv", "string", { unsupported: "attachment" }), ask("b", "string")), consent: "I agree." };
  assert.deepEqual(formStops(form), ["a", "b", CONSENT]);
  assert.equal(nextStop(form, "a"), "b");
  assert.equal(nextStop(form, "b"), CONSENT);
  assert.equal(nextStop(form, CONSENT), null);
});

test("the questions asked can change while it's filled in: what was answered is kept, and sent only while it's asked", () => {
  const all = formOf(ask("a", "string"), ask("b", "string", { required: true }));
  const fewer = formOf(ask("a", "string"));
  const state = after(contextOf(all), { type: "answer", at: "b", draft: "kept" });
  assert.deepEqual(formTroubles(state, contextOf(fewer)), []);
  assert.deepEqual(entryValues(fewer, state.drafts), {});
  assert.deepEqual(entryValues(all, state.drafts), { b: "kept" });
});

test("a form that needs what can't be given here can't be sent; one that only offers it can", () => {
  const cv = ask("cv", "string", { unsupported: "attachment" });
  assert.equal(cannotSend(formOf(ask("a", "string"), cv)), false);
  assert.equal(cannotSend(formOf(ask("a", "string"), { ...cv, required: true })), true);
});

test("which questions need an answer is said when there's something to tell apart", () => {
  const needed = ask("a", "string", { required: true });
  assert.equal(requiredNote(formOf(needed)), null);
  assert.equal(requiredNote(formOf(needed, ask("b", "string"))), "some");
  assert.equal(requiredNote(formOf(needed, { ...needed, name: "b" })), "all");
  assert.equal(requiredNote(formOf(ask("a", "string"), ask("b", "string"))), null);
});

test("a form filled in before it's drawn holds what's known as its controls would", () => {
  const form = formOf(ask("name", "string"), ask("when", "datetime"), ask("day", "date"), ask("done", "boolean"), ask("sure", "boolean", { required: true }), ask("size", "number"), ask("tags", "array", { choices: some("a", "b") }));
  const known = { when: "2026-12-25T09:00:00", day: "2026-12-25", done: true, sure: false, size: 3, tags: ["b"], gone: "x" };
  assert.deepEqual(initialDrafts(form, known), { when: "2026-12-25T09:00", day: "2026-12-25", done: true, sure: "no", size: "3", tags: ["b"] });
  assert.equal(draftOf(form.fields[0]!, null), undefined);
  assert.equal(firstTyped(form), "name");
  assert.equal(firstTyped(formOf(ask("done", "boolean"))), undefined);
  const start = initialDrafts(form, { day: "2026-12-25" });
  assert.equal(draftsChanged(start, { ...start, name: "" }), false);
  assert.equal(draftsChanged(start, { ...start, name: "Party" }), true);
  assert.equal(draftsChanged(start, { ...start, day: "2026-12-26" }), true);
});

test("a section sits above the question it names, and the rest follow the last one", () => {
  const field = (name: string) => ({ name, id: name, type: "string", label: name, choices: [], required: false, constraints: {} }) as unknown as FormField;
  const form = {
    title: "T",
    fields: [field("a"), field("b")],
    sections: [{ id: "end", text: "e" }, { id: "above-b", title: "B", before: "b" }, { id: "gone", title: "G", before: "nothing" }],
  } as unknown as FormDefinition;
  const names = formPieces(form, askedForm(form, {}), {}).map((p) => (p.kind === "section" ? `#${p.section.id}` : p.field.name));
  assert.deepEqual(names, ["a", "#above-b", "b", "#end", "#gone"]);
});

test("what the host says of an entry just sent stays until another is begun", () => {
  const context = { form: { id: "f", title: "Join", fields: [] }, check: () => [] };
  const sent = formReduce({ ...EMPTY_FORM, phase: "sending" }, { type: "answered", answer: { ok: true, note: "It waits here." } }, context);
  assert.deepEqual([sent.phase, sent.sentNote], ["sent", "It waits here."]);
  assert.equal(formReduce(sent, { type: "another" }, context).sentNote, undefined);
  assert.equal("sentNote" in formReduce({ ...EMPTY_FORM, phase: "sending" }, { type: "answered", answer: { ok: true } }, context), false);
});
