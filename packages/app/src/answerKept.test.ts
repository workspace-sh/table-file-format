// How long an answer is kept, once it's in: a form whose time is changed, and one answer kept longer (SPEC section 4).
import { test } from "node:test";
import assert from "node:assert/strict";

import { answers, answersBefore, answersText, applyChanges, diffBundle, formDefinition, informationText, lastDayOf, makeEntry, parseAnswersText, takeLinkedEntry, type ParsedBundle, type ParsedTable, type View } from "@workspace.sh/table-core";

import { answerKept, keptForLonger } from "./answerKept.ts";
import { initialAppState, tableApp, type AppAction, type AppState } from "./appState.ts";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const day = (at: Date) => at.toISOString().slice(0, 10);
const LONGER = "If there’s a complaint about it, until that is settled.";
const form = (more: View["form"] = {}): View => ({ id: "v1", name: "Sign up", layout: "form", fields: ["name"], audience: "link", form: { about: { who: "Example Studio", contact: "hello@example.org", why: "To write to you." }, retain: "P1Y", ...more } });
const empty = (view: View): ParsedBundle => ({ path: "", meta: { tables: ["t"] }, tables: { t: { path: "", schema: { fields: [{ id: "f1", name: "name", type: "string" }] }, rows: [], views: [view], meta: {} } } });

/** The table with an answer received on each of these days, through its form as it is. */
function answered(view: View, received: readonly Date[]): { bundle: ParsedBundle; ids: string[] } {
  let bundle = empty(view);
  const ids: string[] = [];
  for (const at of received) {
    const entry = makeEntry(formDefinition(bundle.tables.t!.schema, bundle.tables.t!.views[0]!), { name: "Marigold" }, { at: at.toISOString().replace(/\.\d+Z$/, "Z") });
    const taken = takeLinkedEntry(bundle, view.id, JSON.stringify(entry), { id: entry.id, receivedAt: at.toISOString(), log: [] });
    assert.ok(taken && "changes" in taken, JSON.stringify(taken));
    bundle = applyChanges(bundle, taken.changes);
    ids.push(entry.id);
  }
  return { bundle, ids };
}
const start = (bundle: ParsedBundle): AppState => initialAppState({ tables: { "x/t": bundle.tables.t! }, bundles: { x: { tables: ["t"] } } });
const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(tableApp, s);
const table = (s: AppState): ParsedTable => s.tables["x/t"]!;
const until = (s: AppState) => Object.fromEntries(answers(table(s)).map((a) => [a.id, a.until]));
const asked = (s: AppState) => (s.asking?.kind === "confirm" ? s.asking.confirm : null);
/** What another device has, given the changes this one made. */
const elsewhere = (was: ParsedBundle, s: AppState) => applyChanges(was, diffBundle(was, { ...was, tables: { t: table(s) } }));

test("a shorter time is for answers from then on; for those a form has already, where whoever may erase says so, told how many", () => {
  const { bundle, ids } = answered(form(), [ago(200), ago(10)]);
  const before = until(start(bundle));
  const shorter = { form: { ...form().form, retain: "P30D" } };
  // By someone who may not erase: nothing asked, and none of them goes sooner.
  const theirs = run(start(bundle), { type: "updateView", patch: shorter, mayErase: false });
  assert.equal(theirs.asking, null);
  assert.equal(table(theirs).views[0]!.form!.retain, "P30D");
  assert.deepEqual(until(theirs), before);
  assert.equal(keptForLonger(table(theirs), table(theirs).views[0]!), 2);
  // By someone who may: asked, with how many.
  let s = run(start(bundle), { type: "updateView", patch: shorter });
  assert.match(asked(s)!.body, /^2 answers already here were to be kept longer\. They would go sooner, .* 1 of them is past that already, and will be erased for good\.$/);
  assert.deepEqual(asked(s)!.responses.map((r) => r.id), ["cancel", "new", "shorten"]);
  assert.deepEqual(until(s), before, "nothing yet");
  assert.equal(table(run(s, { type: "answer", response: "cancel" })).views[0]!.form!.retain, "P1Y");
  const onlyNew = run(s, { type: "answer", response: "new" });
  assert.deepEqual([table(onlyNew).views[0]!.form!.retain, until(onlyNew)], ["P30D", before]);
  s = run(s, { type: "answer", response: "shorten" });
  const sooner = { [ids[0]!]: day(ago(170)), [ids[1]!]: day(ago(-20)) };
  assert.deepEqual(until(s), sooner);
  assert.equal(keptForLonger(table(s), table(s).views[0]!), 0);
  assert.deepEqual(answersBefore(elsewhere(bundle, s).tables.t!, day(new Date())).map((a) => a.id), [ids[0]]);
  // Set by one, and given to the older ones by another, later.
  const later = run(theirs, { type: "shortenAnswers" });
  assert.deepEqual(asked(later)!.responses.map((r) => r.id), ["cancel", "shorten"]);
  assert.deepEqual(until(run(later, { type: "answer", response: "shorten" })), sooner);
  assert.equal(run(s, { type: "shortenAnswers" }).asking, null, "none is left");
  // Longer again: they were promised the shorter time.
  const longer = run(s, { type: "updateView", patch: { form: { ...form().form, retain: "P5Y" } } });
  assert.equal(longer.asking, null);
  assert.deepEqual(until(longer), until(s));
  const never = run(s, { type: "updateView", patch: { form: { ...form().form, retain: "until_deleted" } } });
  assert.deepEqual(until(never), until(s));
});

test("an undo gives no answer its longer time back anywhere the shorter one has reached", () => {
  const { bundle } = answered(form(), [ago(10)]);
  const shorter = run(start(bundle), { type: "updateView", patch: { form: { ...form().form, retain: "P30D" } } }, { type: "answer", response: "shorten" });
  const there = elsewhere(bundle, shorter);
  assert.deepEqual(answers(elsewhere(there, run(shorter, { type: "undo" })).tables.t!).map((a) => a.until), Object.values(until(shorter)));
});

test("one is kept longer only where its sender was told that it might be, and by whoever may", () => {
  const told = answered(form({ retain: "P30D", retain_longer: LONGER }), [ago(40)]);
  const [id] = told.ids as [string];
  const today = day(new Date());
  assert.deepEqual(answersBefore(told.bundle.tables.t!, today).map((a) => [a.id, a.longer]), [[id, LONGER]]);
  assert.match(answerKept(told.bundle.tables.t!, id)!.label, /^Past Its Last Day, /);
  // For whoever may not, it's said and no more.
  let s = run(start(told.bundle), { type: "answerKept", rowId: id, may: false });
  assert.ok(asked(s)!.body.includes(LONGER));
  assert.deepEqual(asked(s)!.responses.map((r) => r.id), ["cancel"]);
  assert.equal(run(s, { type: "answer", response: "P1Y" }).tables, s.tables);
  s = run(start(told.bundle), { type: "answerKept", rowId: id, may: true }, { type: "answer", response: "P3M" });
  const kept = answers(table(s))[0]!;
  assert.ok(kept.longer! > day(ago(-85)), "from today, as its day has gone");
  assert.equal(kept.until, day(ago(10)), "what was promised is still said");
  assert.deepEqual(answersBefore(table(s), today), []);
  assert.equal(answerKept(table(s), id)!.past, false);
  // It gets everywhere, and through the file; and so does taking it back.
  const there = elsewhere(told.bundle, s);
  assert.deepEqual(answers(there.tables.t!), [kept]);
  assert.deepEqual(parseAnswersText(answersText(there.tables.t!)!, [], []), [kept]);
  assert.deepEqual(answersBefore(elsewhere(there, run(s, { type: "undo" })).tables.t!, today).map((a) => a.id), [id]);

  // Not told: neither offered, nor heeded where something else wrote it.
  const not = answered(form({ retain: "P30D" }), [ago(40)]);
  const [other] = not.ids as [string];
  // The form says it now. This one's sender never saw that.
  const later = run(start(not.bundle), { type: "updateView", patch: { form: { ...form({ retain: "P30D", retain_longer: LONGER }).form } } });
  s = run(later, { type: "answerKept", rowId: other, may: true });
  assert.deepEqual(asked(s)!.responses.map((r) => r.id), ["cancel"]);
  assert.match(asked(s)!.body, /not that it might be kept longer/);
  const forced = { ...table(later), answers: answers(table(later)).map((a) => ({ ...a, longer: "2099-01-01" })) };
  assert.equal(lastDayOf(forced, forced.answers[0]!), day(ago(10)));
  // Nor where the words kept for its sender have been changed since.
  const changed = { ...told.bundle.tables.t!, answers: [{ ...answers(told.bundle.tables.t!)[0]!, longer: "2099-01-01" }] };
  assert.equal(lastDayOf(changed, changed.answers[0]!), "2099-01-01");
  assert.equal(lastDayOf({ agreed: changed.agreed!.map((w) => ({ ...w, text: `${w.text} ` })) }, changed.answers[0]!), day(ago(10)));
});

test("a form says it may keep one longer only beside a length of time, and in full", () => {
  const { schema } = empty(form()).tables.t!;
  const says = (more: View["form"]) => formDefinition(schema, form(more)).retain_longer;
  assert.equal(says({ retain_longer: ` ${LONGER} ` }), LONGER);
  assert.equal(says({ retain: "until_deleted", retain_longer: LONGER }), undefined);
  assert.equal(says({ retain_longer: "x".repeat(501) }), undefined);
  assert.equal(says({ retain_longer: "  " }), undefined);
  assert.notEqual(informationText(formDefinition(schema, form({ retain_longer: LONGER }))), informationText(formDefinition(schema, form())));
});

test("a row that isn't an answer, or has no last day, says nothing of one", () => {
  const { bundle, ids } = answered(form({ retain: "until_deleted" }), [ago(400)]);
  assert.equal(answerKept(bundle.tables.t!, ids[0]!), undefined);
  assert.equal(answerKept(bundle.tables.t!, "nobody"), undefined);
  const s = start(bundle);
  assert.equal(run(s, { type: "answerKept", rowId: ids[0]!, may: true }), s);
});
