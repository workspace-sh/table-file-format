// A form answered over a link: what can be linked, and what an entry comes to.

import { test } from "node:test";
import assert from "node:assert/strict";

import { lastDay } from "./answers.js";
import { applyChanges, type BundleChange } from "./changes.js";
import { formsForLinks, formLinkProblems, formLinkQuestions, takeLinkedEntry, takeMemberEntry } from "./formLink.js";
import { agreedWording } from "./agreed.js";
import { makeEntry, wordingId, type FormDefinition } from "./forms.js";
import { addHeldChanges, deleteHeldChanges, heldEntries } from "./held.js";
import type { ParsedBundle, ParsedTable, TableSchema, View } from "./types.js";

const NOW = "2026-12-14T12:00:00Z";
const LATER = "2026-12-14T12:00:05Z";

const schema: TableSchema = {
  fields: [
    { id: "aaaaaaaaaaaaa", name: "name", type: "string", constraints: { required: true, maxLength: 20 } },
    { id: "bbbbbbbbbbbbb", name: "email", type: "string", format: "email" },
    { id: "ccccccccccccc", name: "sent", type: "datetime" },
    { id: "ddddddddddddd", name: "notes", type: "string" },
  ],
};
const signUp: View = { id: "f1", name: "Sign up", layout: "form", audience: "link", fields: ["name", "email"], form: { time_field: "sent", consent: "Write to me.", retain: "P1Y", about: { who: "Example Studio", contact: "hello@example.org", why: "To write to you." } } };

const bundleOf = (view: Partial<View> = {}, given: Partial<TableSchema> = {}, rows: ParsedTable["rows"] = [{ id: "r1", name: "Ada", notes: "ours" }]): ParsedBundle =>
  ({ path: "a.table", meta: {}, tables: { people: { path: "a.table/tables/people", schema: { ...schema, ...given }, rows, views: [{ id: "t1", name: "All", layout: "table" }, { ...signUp, ...view }], meta: {} } } }) as unknown as ParsedBundle;

const questions = (bundle: ParsedBundle): FormDefinition => {
  const form = formLinkQuestions(bundle, "f1", { now: NOW });
  assert.ok(form !== null && form !== "closed");
  return form;
};
const entryFor = (bundle: ParsedBundle, values: Record<string, unknown> = { name: "Grace", email: "grace@example.org" }, consent = true) =>
  makeEntry(questions(bundle), values, { at: NOW, consent });
const take = (bundle: ParsedBundle, entry: { id: string }, id = entry.id, given: { many?: number; log?: BundleChange[] } = {}) => takeLinkedEntry(bundle, "f1", JSON.stringify(entry), { id, receivedAt: LATER, log: [], ...given });
const codes = (bundle: ParsedBundle) => formLinkProblems(bundle, "f1")?.map((p) => p.code);

test("an entry becomes a row named by its id, at the end, and once", () => {
  const bundle = bundleOf();
  const entry = entryFor(bundle);
  const taken = take(bundle, entry);
  assert.ok(taken?.answer === "added");
  const after = applyChanges(bundle, taken.changes) as ParsedBundle;
  assert.deepEqual(after.tables["people"]!.rows, [
    { id: "r1", name: "Ada", notes: "ours" },
    // The time it arrived (LATER), never the time its sender claims (NOW).
    { id: entry.id, name: "Grace", email: "grace@example.org", sent: LATER },
  ]);
  assert.deepEqual(take(after, entry), { answer: "already" });
  // Two devices given one entry, neither having heard of the other's row: one row.
  assert.equal((applyChanges(after, taken.changes) as ParsedBundle).tables["people"]!.rows.length, 2);
});

test("what's kept of an answer: the day, its last day as its sender was told it, and what they were shown", () => {
  const keptOf = (bundle: ParsedBundle, entry: { id: string }) => {
    const taken = take(bundle, entry);
    assert.ok(taken && "changes" in taken);
    return (applyChanges(bundle, taken.changes) as ParsedBundle).tables["people"]!.answers;
  };
  // The form everything here is made from says who's asking: without that, there's nothing to say was shown.
  const plain = bundleOf({ form: { time_field: "sent", consent: "Write to me." } });
  const entry = entryFor(plain);
  assert.deepEqual(keptOf(plain, entry), [{ id: entry.id, form: "f1", received: "2026-12-14" }]);

  const about = { who: "Ada", contact: "ada@example.org", why: "To plan the alpha." };
  const year = bundleOf({ form: { ...signUp.form, about, retain: "P1Y", sections: [{ id: "privacy", title: "Your answers", text: "Read by two of us." }] } });
  const told = makeEntry(questions(year), { name: "Grace" }, { at: NOW, consent: true });
  assert.equal(told.retain, "P1Y");
  const [answer] = keptOf(year, told)!;
  assert.deepEqual(answer, { id: told.id, form: "f1", received: "2026-12-14", until: "2027-12-14", information: told.information });
  // What they were shown is kept once, under its id; another answer to the same form keeps no second.
  const taken = take(year, told);
  assert.ok(taken && "changes" in taken);
  const after = applyChanges(year, taken.changes) as ParsedBundle;
  const text = agreedWording(after.tables["people"]!, told.information!)?.text;
  assert.deepEqual(JSON.parse(text!), { about, retain: "P1Y", sections: [{ title: "Your answers", text: "Read by two of us." }] });
  assert.equal(told.information, wordingId(text!));
  const next = take(after, makeEntry(questions(after), { name: "Joan" }, { at: NOW, consent: true }));
  assert.deepEqual(next && "changes" in next && next.changes.map((c) => c.op), ["insert", "answer"]);
  // The form says longer since, or until it's deleted, or nothing: what the sender was told stands. Shorter: that does.
  const until = (retain: string | undefined) => keptOf(bundleOf({ form: { ...signUp.form, ...(retain ? { retain } : {}) } }), told)![0]!.until;
  assert.deepEqual(["P2Y", "until_deleted", undefined, "P30D", "no length"].map(until), ["2027-12-14", "2027-12-14", "2027-12-14", "2027-01-13", "2027-12-14"]);
  // It says something else by now: which version they saw is kept, and not passed off as what the form says.
  const changed = bundleOf({ form: { ...signUp.form, about: { ...about, why: "To sell it." }, retain: "P1Y" } });
  assert.notEqual(makeEntry(questions(changed), { name: "Grace" }, { at: NOW, consent: true }).information, told.information);
  const late = take(changed, told);
  assert.ok(late && "changes" in late);
  assert.equal(agreedWording((applyChanges(changed, late.changes) as ParsedBundle).tables["people"]!, told.information!), undefined);
  // An entry comes from a stranger: what isn't an id isn't kept.
  assert.equal(keptOf(year, { ...told, information: "call me <b>now</b>" } as never)![0]!.information, undefined);
  // Held, it has its last day too.
  const held = keptOf(bundleOf({ form: { ...signUp.form, retain: "P1M", hold: [{ filter: [{ field: "name", operator: "contains", value: "rac" }] }] } }), told);
  assert.equal(held![0]!.until, "2027-01-14");
});

test("a last day: a year or a month on is the same day, or that month's last; never past what a date holds", () => {
  const cases: [string, string, string | undefined][] = [
    ["2026-12-14", "P1Y", "2027-12-14"],
    ["2026-12-14", "P3M", "2027-03-14"],
    ["2026-01-31", "P1M", "2026-02-28"],
    ["2028-02-29", "P1Y", "2029-02-28"],
    ["2026-12-14", "P2W", "2026-12-28"],
    ["2026-12-31", "P1Y2M3D", "2028-03-03"],
    ["2026-12-14", "PT36H", "2026-12-16"],
    ["2026-12-14", "P0D", "2026-12-14"],
    ["2026-12-14", "P", undefined],
    ["2026-12-14", "PT", undefined],
    ["2026-12-14", "one year", undefined],
    ["2026-12-14", "P9000Y", undefined],
    ["2026-12-14", "P99999999999999999Y", undefined],
    ["yesterday", "P1Y", undefined],
  ];
  for (const [day, duration, expected] of cases) assert.equal(lastDay(day, duration), expected, `${day} ${duration}`);
});

test("a send_label that's too long never stops a form being linked or answered: the app's own word stands in", () => {
  const bundle = bundleOf({ form: { ...signUp.form, send_label: "x".repeat(41) } });
  assert.deepEqual(codes(bundle), []);
  assert.equal(questions(bundle).send_label, undefined);
  assert.ok(take(bundle, entryFor(bundle))?.answer === "added");
  assert.equal(questions(bundleOf({ form: { ...signUp.form, send_label: " Join " } })).send_label, "Join");
});

test("a form can't be given a link until it says who's asking, how to reach them, why and for how long; a link given already goes on working", () => {
  const { about: _a, retain: _r, ...bare } = signUp.form!;
  const missing = (form: View["form"]) => formLinkProblems(bundleOf({ form }), "f1")?.map((p) => [p.code, p.missing]);
  assert.deepEqual(missing(signUp.form), []);
  assert.deepEqual(missing(bare), [["link.about", ["who", "contact", "why", "retain"]]]);
  assert.deepEqual(missing({ ...signUp.form, about: { ...signUp.form!.about, contact: "ask at the desk" } }), [["link.about", ["contact"]]]);
  const bundle = bundleOf({ form: bare });
  assert.ok(take(bundle, entryFor(bundle))?.answer === "added");
});

test("the questions hold nothing of the table but what's asked", () => {
  const said = JSON.stringify(questions(bundleOf()));
  for (const kept of ["notes", "ours", "Ada", "r1", "people"]) assert.ok(!said.includes(`"${kept}"`), kept);
});

test("an entry that doesn't answer the form isn't added", () => {
  const bundle = bundleOf();
  const entry = entryFor(bundle);
  assert.deepEqual(take(bundle, entryFor(bundle, { email: "grace@example.org" })), { answer: "invalid" });
  assert.deepEqual(take(bundle, entryFor(bundle, { name: "Grace", email: "nowhere" })), { answer: "invalid" });
  assert.deepEqual(take(bundle, entry, "y".repeat(26)), { answer: "invalid" }, "carried under another id");
  assert.deepEqual(take(bundle, { ...entry, id: "../../r1" }), { answer: "invalid" });
  for (const text of ["", "null", "[]", "{", '"x"']) assert.deepEqual(takeLinkedEntry(bundle, "f1", text, { id: entry.id, receivedAt: LATER, log: [] }), { answer: "invalid" }, text);
  // A row that's there isn't written over, nor said to be there, under an id it didn't come with.
  assert.deepEqual(take(bundle, entry, "r1"), { answer: "invalid" });
});

test("a field it wasn't asked for is never written", () => {
  const bundle = bundleOf();
  const entry = entryFor(bundle);
  const taken = take(bundle, { ...entry, asked: { ...entry.asked, notes: "ddddddddddddd" }, values: { ...entry.values, notes: "mine now" } } as typeof entry);
  assert.deepEqual(taken, { answer: "changed" });
});

test("an entry made for earlier questions is told so", () => {
  const entry = entryFor(bundleOf());
  assert.deepEqual(take(bundleOf({ fields: ["name"] }), entry), { answer: "changed" });
  assert.deepEqual(take(bundleOf({ form: { ...signUp.form, consent: "Write to me often." } }), entry), { answer: "changed" });
});

test("a closed form gives no questions and takes nothing", () => {
  const entry = entryFor(bundleOf());
  const closed = bundleOf({ form: { ...signUp.form, closes: "2026-12-14T11:00:00Z" } });
  assert.equal(formLinkQuestions(closed, "f1", { now: NOW }), "closed");
  assert.deepEqual(take(closed, entry), { answer: "closed" });
});

test("an entry held for what only the table's editors see is held, and its sender told it was received", () => {
  assert.deepEqual(codes(bundleOf()), []);
  const unique = schema.fields.map((f) => (f.name === "email" ? { ...f, constraints: { unique: true } } : f));
  const taken = [{ id: "r1", name: "Ada", email: "grace@example.org" }];
  const cases: [string[], ParsedBundle][] = [
    [["value.unique"], bundleOf({}, { fields: unique }, taken)],
    [["key.primary", "email.repeated"], bundleOf({}, { primaryKey: ["email"] }, taken)],
    // Its letters' case aside, the same address.
    [["email.repeated"], bundleOf({}, {}, [{ id: "r1", name: "Ada", email: "Grace@Example.org" }])],
    [["entry.held-by-rule"], bundleOf({ form: { ...signUp.form, hold: [{ filter: [{ field: "name", operator: "contains", value: "rac" }] }] } })],
  ];
  for (const [reasons, bundle] of cases) {
    const code = reasons.join();
    // Nothing about them keeps a form from having a link.
    assert.deepEqual(codes(bundle), [], code);
    const entry = entryFor(bundle);
    const answer = take(bundle, entry);
    assert.ok(answer?.answer === "held", code);
    assert.deepEqual(answer.changes.map((c) => c.op), ["held", "agreed", "answer"]);
    const change = answer.changes[0]!;
    assert.ok(change.op === "held" && change.to, code);
    assert.equal(change.id, entry.id);
    assert.deepEqual(change.to.reasons.map((r) => r.code), reasons);
    assert.deepEqual(Object.keys(change.to), ["id", "form", "received", "at", "reasons", "row"]);
    assert.equal(change.to.received, LATER);
    assert.deepEqual(change.to.row, { id: entry.id, name: "Grace", email: "grace@example.org", sent: LATER });
    // Held, it's no row; sent again, it's there already.
    const after = applyChanges(bundle, answer.changes) as ParsedBundle;
    assert.equal(after.tables["people"]!.rows.length, bundle.tables["people"]!.rows.length);
    assert.deepEqual(heldEntries(after.tables["people"]!).map((e) => e.id), [entry.id]);
    assert.deepEqual(take(after, entry), { answer: "already" });
    // Two devices given it: held once.
    assert.equal((applyChanges(after, answer.changes) as ParsedBundle).tables["people"]!.heldEntries!.length, 1);
  }
  // A link's form for members only still closes, saying nothing why.
  const members = bundleOf({ audience: "members" });
  assert.deepEqual(codes(members), ["link.audience"]);
  assert.equal(formLinkQuestions(members, "f1", { now: NOW }), "closed");
});

test("an address held already is the same address again; a flood is held; so is a member's", () => {
  const bundle = bundleOf();
  const first = take(bundle, entryFor(bundle), undefined, { many: 20 });
  assert.ok(first?.answer === "held");
  assert.deepEqual(first.changes[0]!.op === "held" && first.changes[0]!.to!.reasons, [{ code: "entry.many", details: { most: 20 } }]);
  const after = applyChanges(bundle, first.changes) as ParsedBundle;
  const again = take(after, entryFor(after, { name: "Grace", email: "GRACE@example.org" }));
  assert.ok(again?.answer === "held");
  const held = again.changes[0]!;
  assert.ok(held.op === "held" && held.to);
  assert.deepEqual(held.to.reasons, [{ code: "email.repeated", field: "email", details: { other: (first.changes[0] as { id: string }).id } }]);
  const unique = schema.fields.map((f) => (f.name === "email" ? { ...f, constraints: { unique: true } } : f));
  const members = bundleOf({ audience: "members" }, { fields: unique }, [{ id: "r1", name: "Ada", email: "grace@example.org" }]);
  const entry = makeEntry(questions(bundleOf()), { name: "Grace", email: "grace@example.org" }, { at: NOW, consent: true });
  const theirs = takeMemberEntry(members, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] });
  assert.ok(theirs?.answer === "held");
  assert.deepEqual(reasonsIn(applyChanges(members, theirs.changes) as ParsedBundle), [["value.unique"]]);
});

const reasonsIn = (bundle: ParsedBundle) => heldEntries(bundle.tables["people"]!).map((e) => e.reasons.map((r) => r.code));

test("what a member sent is never let go of: whatever stops it going in, it's held, and says why", () => {
  const send = (now: ParsedBundle, asked: ParsedBundle, values: Record<string, unknown>, at = NOW) => {
    const entry = makeEntry(questions(asked), values, { at, consent: true });
    const taken = takeMemberEntry(now, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] });
    assert.ok(taken?.answer === "held", JSON.stringify(taken));
    const after = applyChanges(now, taken.changes) as ParsedBundle;
    // Held once, taken by two devices; and never offered again.
    assert.equal(heldEntries((applyChanges(after, taken.changes) as ParsedBundle).tables["people"]!).length, heldEntries(after.tables["people"]!).length);
    assert.deepEqual(takeMemberEntry(after, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] }), { answer: "already" });
    return after;
  };
  const there = bundleOf({}, {}, [{ id: "r1", name: "Ada", email: "grace@example.org" }]);
  const twice = send(there, there, { name: "Grace", email: "GRACE@example.org" });
  assert.deepEqual(reasonsIn(twice), [["email.repeated"]]);
  // However many wait: a link's form closes to strangers, and they've been told theirs was sent.
  assert.equal(reasonsIn(send(twice, there, { name: "Lin", email: "grace@example.org" })).length, 2);
  // A key of the table's; a form closed since; one that asks for more now; one that agrees to other words.
  const key = bundleOf({}, { uniqueKeys: [["name"]] }, [{ id: "r1", name: "Grace" }]);
  assert.deepEqual(reasonsIn(send(key, bundleOf(), { name: "Grace", email: "g@example.org" })), [["key.unique"]]);
  assert.deepEqual(reasonsIn(send(bundleOf({ form: { ...signUp.form, closes: NOW } }), bundleOf(), { name: "Grace", email: "g@example.org" }, "2026-12-14T11:00:00Z")), [["entry.closed"]]);
  assert.deepEqual(reasonsIn(send(bundleOf({ form: { ...signUp.form, questions: { email: { required: true } } } }), bundleOf(), { name: "Grace" })), [["value.required"]]);
  assert.deepEqual(reasonsIn(send(bundleOf({ form: { ...signUp.form, consent: "Other words." } }), bundleOf(), { name: "Grace", email: "g@example.org" })), [["entry.consent"]]);
});

test("with as many held as its table keeps, a form's link answers as closed", () => {
  const bundle = bundleOf({}, {}, [{ id: "r1", name: "Ada", email: "grace@example.org" }]);
  const answer = take(bundle, entryFor(bundle));
  assert.ok(answer?.answer === "held");
  const full = applyChanges(bundle, answer.changes) as ParsedBundle;
  assert.equal(formLinkQuestions(full, "f1", { now: NOW, mostHeld: 1 }), "closed");
  const next = entryFor(bundle, { name: "Lin", email: "grace@example.org" });
  assert.deepEqual(takeLinkedEntry(full, "f1", JSON.stringify(next), { id: next.id, receivedAt: LATER, log: [], mostHeld: 1 }), { answer: "closed" });
  // One that's added still is: only held entries are counted.
  const fine = entryFor(bundle, { name: "Lin", email: "lin@example.org" });
  assert.equal(takeLinkedEntry(full, "f1", JSON.stringify(fine), { id: fine.id, receivedAt: LATER, log: [], mostHeld: 1 })?.answer, "added");
  assert.notEqual(formLinkQuestions(full, "f1", { now: NOW }), "closed");
});

test("a held entry added is its row, after the last; deleted, it's gone", () => {
  const bundle = bundleOf({}, {}, [{ id: "r1", name: "Ada", email: "grace@example.org" }]);
  const answer = take(bundle, entryFor(bundle));
  assert.ok(answer?.answer === "held");
  const held = applyChanges(bundle, answer.changes) as ParsedBundle;
  const table = held.tables["people"]!;
  const id = heldEntries(table)[0]!.id;
  const added = applyChanges(held, addHeldChanges("people", table, [id, "nobody"])) as ParsedBundle;
  assert.deepEqual(added.tables["people"]!.rows.map((r) => r.id), ["r1", id]);
  assert.deepEqual(added.tables["people"]!.heldEntries, []);
  const deleted = applyChanges(held, deleteHeldChanges("people", [id])) as ParsedBundle;
  assert.deepEqual(deleted.tables["people"]!.rows.map((r) => r.id), ["r1"]);
  assert.deepEqual(deleted.tables["people"]!.heldEntries, []);
  // A reader that doesn't know held changes gets the row from the insert alone.
  const older = applyChanges(bundle, addHeldChanges("people", table, [id]).filter((c) => c.op !== "held")) as ParsedBundle;
  assert.deepEqual(older.tables["people"]!.rows.map((r) => r.id), ["r1", id]);
});

test("the forms to choose from are those for anyone with a link", () => {
  assert.deepEqual(formsForLinks(bundleOf()), [{ view: "f1", title: "Sign up" }]);
  assert.deepEqual(formsForLinks(bundleOf({ form: { title: "Join us" } })), [{ view: "f1", title: "Join us" }]);
  assert.deepEqual(formsForLinks(bundleOf({ audience: "members" })), []);
  assert.deepEqual(formsForLinks(bundleOf({ audience: undefined })), []);
});

test("a form's own problems are said too", () => {
  assert.deepEqual(codes(bundleOf({ fields: ["email"] })), ["form.schema-required-not-asked"]);
});

test("no such form, or two with one id: nothing is answered", () => {
  const bundle = bundleOf();
  const entry = entryFor(bundle);
  const twice = { ...bundle, tables: { ...bundle.tables, others: bundle.tables["people"]! } };
  assert.equal(formLinkProblems(bundle, "t1"), null, "a view that isn't a form");
  for (const [at, view] of [[bundle, "nope"], [twice, "f1"]] as const) {
    assert.equal(formLinkProblems(at, view), null);
    assert.equal(formLinkQuestions(at, view, { now: NOW }), null);
    assert.equal(takeLinkedEntry(at, view, JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] }), null);
  }
});

test("a member's entry to a form for members becomes a row, where a link's is turned away (workspace-protocol#166)", () => {
  const bundle = bundleOf({ audience: "members" });
  const entry = makeEntry(questions(bundleOf()), { name: "Grace", email: "grace@example.org" }, { at: NOW, consent: true });
  // Not a form for links: a link can't send to it.
  assert.deepEqual(take(bundle, entry), { answer: "closed" });
  const taken = takeMemberEntry(bundle, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] });
  assert.ok(taken?.answer === "added");
  const after = applyChanges(bundle, taken.changes) as ParsedBundle;
  assert.equal(after.tables["people"]!.rows.at(-1)!.id, entry.id);
  assert.deepEqual(takeMemberEntry(after, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log: [] }), { answer: "already" });
  // Checked as a link's entry is: one that doesn't answer the form isn't added, and waits for someone to look at.
  const missing = makeEntry(questions(bundleOf()), { email: "grace@example.org" }, { at: NOW, consent: true });
  assert.equal(takeMemberEntry(bundle, "f1", JSON.stringify(missing), { id: missing.id, receivedAt: LATER, log: [] })?.answer, "held");
});

test("a form that asks for the stronger check says so in its questions, and one that doesn't says nothing of it", () => {
  assert.equal(questions(bundleOf({ form: { ...signUp.form, extra_check: true } })).extra_check, true);
  assert.equal("extra_check" in questions(bundleOf()), false);
});

test("a form shown a step at a time says so in its questions, and one in a way nobody knows is one page", () => {
  for (const pages of ["sections", "questions"] as const) assert.equal(questions(bundleOf({ form: { ...signUp.form, pages } })).pages, pages);
  assert.equal("pages" in questions(bundleOf()), false);
  assert.equal("pages" in questions(bundleOf({ form: { ...signUp.form, pages: "cards" as never } })), false);
});

test("an entry deleted from the table isn't added again when it's sent again, whoever sends it", () => {
  const log: BundleChange[] = [];
  let bundle = bundleOf({ form: { ...signUp.form, hold: [{ filter: [{ field: "name", operator: "contains", value: "Hal" }] }] } });
  const does = (changes: BundleChange[]) => {
    log.push(...changes);
    bundle = applyChanges(bundle, changes) as ParsedBundle;
  };
  const rowOf = (id: string) => bundle.tables["people"]!.rows.find((r) => r.id === id);
  const added = entryFor(bundle);
  const held = entryFor(bundle, { name: "Hal", email: "hal@example.org" });
  const kept = entryFor(bundle, { name: "Hal", email: "hal2@example.org" });
  for (const entry of [added, held, kept]) {
    const taken = take(bundle, entry, entry.id, { log });
    assert.ok(taken?.answer === "added" || taken?.answer === "held");
    does(taken.changes);
  }
  // Edited, then deleted; one held is deleted, and one is added and then deleted.
  does([{ op: "set", table: "people", row: added.id, field: "notes", to: "rang", change: "c1" }]);
  assert.equal(rowOf(added.id)!["notes"], "rang");
  does([{ op: "delete", table: "people", row: added.id, change: "c2", saw: ["c1"] }]);
  does(deleteHeldChanges("people", [held.id]));
  does(addHeldChanges("people", bundle.tables["people"]!, [kept.id]));
  does([{ op: "delete", table: "people", row: kept.id, change: "c3" }]);
  assert.deepEqual(bundle.tables["people"]!.rows.map((r) => r.id), ["r1"]);
  assert.deepEqual(heldEntries(bundle.tables["people"]!), []);

  for (const entry of [added, held, kept]) {
    // Its sender is told what one sent twice is told: nothing says it was deleted.
    assert.deepEqual(take(bundle, entry, entry.id, { log }), { answer: "already" });
    assert.deepEqual(takeMemberEntry(bundle, "f1", JSON.stringify(entry), { id: entry.id, receivedAt: LATER, log }), { answer: "already" });
    // The same id with other values.
    assert.deepEqual(take(bundle, { ...entryFor(bundle, { name: "Eve", email: "eve@example.org" }), id: entry.id }, entry.id, { log }), { answer: "already" });
  }
  // By its id alone: what the log says it held needn't be there any more.
  assert.deepEqual(take(bundle, added, added.id, { log: [{ op: "delete", table: "people", row: added.id, change: "c2" }] }), { answer: "already" });
  // Another entry with the same values is another entry.
  assert.equal(take(bundle, entryFor(bundle), undefined, { log })?.answer, "added");
  // An id carried for another's entry is still not its own.
  assert.deepEqual(take(bundle, entryFor(bundle), added.id, { log }), { answer: "invalid" });
});
