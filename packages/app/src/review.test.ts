// "To review": a table's held answers as one of its views, Add to Table and Delete, and undo.

import { test } from "node:test";
import assert from "node:assert/strict";

import { HELD_FIELDS, type HeldEntry, type ParsedTable } from "@workspace.sh/table-core";

import { derive, initialAppState, reviewCallbacks, tableApp, viewIdOf, type AppAction, type AppState } from "./appState.ts";
import { viewsMenu } from "./commands.ts";
import { floodedForm, heldAsAsked, offeredName, reasonWords, REVIEW_VIEW_ID, reviewTable, viewsOffered, waitingCount, withHeldAdded, withoutHeld } from "./review.ts";

const held = (id: string, code: string, email: string, received: string): HeldEntry => ({
  id,
  form: "v2",
  received,
  reasons: [{ code, ...(code === "email.repeated" ? { field: "email" } : {}), details: {} }],
  row: { id, name: `Person ${id}`, email },
});

const table = (entries: HeldEntry[] = [held("h1", "email.repeated", "ada@example.org", "2026-12-13T10:00:00Z"), held("h2", "entry.many", "bo@example.org", "2026-12-13T09:00:00Z"), held("h3", "email.repeated", "cy@example.org", "2026-12-13T11:00:00Z")]): ParsedTable =>
  ({
    path: "signups.table/tables/people",
    schema: {
      fields: [
        { name: "name", type: "string", title: "Name" },
        { name: "email", type: "string", format: "email", title: "Email" },
        { name: "notes", type: "string" },
      ],
    },
    rows: [{ id: "r1", name: "Ada", email: "ada@example.org" }],
    views: [
      { id: "v1", name: "Everyone", layout: "table" },
      { id: "v2", name: "Sign up", layout: "form", fields: ["name", "email"] },
    ],
    meta: { title: "People" },
    heldEntries: entries,
  }) as ParsedTable;

const start = (t = table()): AppState => initialAppState({ tables: { "signups/people": t }, bundles: { signups: { title: "Sign-ups" } } });
const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(tableApp, s);

test("a table with held answers offers To review, with how many, after its own views", () => {
  const t = table();
  const views = viewsOffered(t);
  assert.deepEqual(views.map((v) => v.id), ["v1", "v2", REVIEW_VIEW_ID]);
  const review = views[2]!;
  assert.equal(review.held, true);
  assert.equal(review.audience, "owners");
  // The form's fields, between Reason and when each came; grouped by reason, oldest first.
  assert.deepEqual(review.fields, [HELD_FIELDS.reason, "name", "email", HELD_FIELDS.received]);
  assert.deepEqual(review.group, { field: HELD_FIELDS.reason });
  assert.equal(offeredName(review, t), "To review (3)");
  assert.deepEqual(viewsMenu({ views: views.map((v) => ({ ...v, menuName: offeredName(v, t) })), view: "v1", showView: () => {} }).map((i) => i.label), ["Everyone", "Sign up", "To review (3)"]);
});

test("none offered with nothing held, or to someone who can't edit the table; a held view of its own is used", () => {
  assert.deepEqual(viewsOffered(table([])).map((v) => v.id), ["v1", "v2"]);
  assert.deepEqual(viewsOffered(table(), { editor: false }).map((v) => v.id), ["v1", "v2"]);
  const own = { ...table(), views: [...table().views, { id: "v9", name: "Answers to check", layout: "table" as const, held: true }] };
  assert.deepEqual(viewsOffered(own).map((v) => v.id), ["v1", "v2", "v9"]);
  // Its own, with nothing left to review, stays only while it's on screen.
  const emptied = { ...own, heldEntries: [] };
  assert.deepEqual(viewsOffered(emptied).map((v) => v.id), ["v1", "v2"]);
  assert.deepEqual(viewsOffered(emptied, { shown: "v9" }).map((v) => v.id), ["v1", "v2", "v9"]);
  assert.equal(waitingCount({ ...table(), indexed: { count: 10 } } as unknown as ParsedTable), 0);
});

test("its Reason reads as words, its choices the codes, so a saved filter or group still matches", () => {
  const shown = reviewTable(table());
  const reason = shown.schema.fields.find((f) => f.name === HELD_FIELDS.reason)!;
  assert.equal(reason.title, "Reason");
  assert.deepEqual(
    (reason.categories as { value: string; label: string }[]).map((o) => [o.value, o.label]),
    [["email.repeated", "Someone has already answered with this email address"], ["entry.many", "Many answers at once"]],
  );
  assert.equal(shown.schema.fields.find((f) => f.name === HELD_FIELDS.form)!.categories!.length, 1);
  assert.deepEqual((shown.schema.fields.find((f) => f.name === HELD_FIELDS.form)!.categories as { label: string }[])[0]!.label, "Sign up");
  assert.equal(reviewTable(table()) === reviewTable(table()), false);
  const t = table();
  assert.equal(reviewTable(t), reviewTable(t));
  assert.equal(reasonWords("entry.held-by-rule"), "Matches your hold rule");
  assert.equal(reasonWords("value.unique"), "A row has this value already, and each has to have its own");
  assert.equal(reasonWords("value.maxLength"), "Doesn't fit the form now");
  assert.equal(reasonWords("someone.elses"), "Another reason");
});

test("To review shows the held answers in place of the rows, oldest first", () => {
  const s = run(start(), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  assert.equal(viewIdOf(s, s.active), REVIEW_VIEW_ID);
  const d = derive(s);
  assert.equal(d.view.id, REVIEW_VIEW_ID);
  // Oldest first; the grid groups them by reason as it draws (groupedRows).
  assert.deepEqual(d.shown.rows.map((r) => r.id), ["h2", "h1", "h3"]);
  assert.deepEqual(d.views.map((v) => v.id), ["v1", "v2", REVIEW_VIEW_ID]);
  assert.equal(d.stored.rows.length, 1);
});

test("one is changed as it's added: what's put right is in the row, what's emptied isn't, and it's one step to undo", () => {
  const s = run(start(), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  assert.equal(heldAsAsked(s.tables["signups/people"]!, "h1").id, "v2", "asked as its form asked it");
  const added = run(s, { type: "addHeld", rowIds: ["h1"], values: { email: "ada.two@example.org", name: undefined } });
  assert.deepEqual(added.tables["signups/people"]!.rows.at(-1), { id: "h1", email: "ada.two@example.org" });
  assert.deepEqual(added.tables["signups/people"]!.heldEntries!.map((e) => e.id), ["h2", "h3"]);
  const undone = run(added, { type: "undo" }).tables["signups/people"]!;
  assert.deepEqual([undone.rows.length, undone.heldEntries!.length], [1, 3]);
  assert.equal(undone.heldEntries![0]!.row["email"], "ada@example.org");
});

test("Add to Table makes rows of answers, after the last row, and undo puts them back to review", () => {
  const s = run(start(), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  const added = run(s, { type: "addHeld", rowIds: ["h3", "h1"] });
  const t = added.tables["signups/people"]!;
  assert.deepEqual(t.rows.map((r) => r.id), ["r1", "h3", "h1"]);
  assert.deepEqual(t.rows[1], { id: "h3", name: "Person h3", email: "cy@example.org" });
  assert.deepEqual(t.heldEntries!.map((e) => e.id), ["h2"]);
  assert.deepEqual(added.dirty, ["signups"]);
  assert.equal(derive(added).undoName, "Add 2 to Table");
  assert.equal(derive(added).view.id, REVIEW_VIEW_ID);
  const undone = run(added, { type: "undo" });
  assert.deepEqual(undone.tables["signups/people"]!.rows.map((r) => r.id), ["r1"]);
  assert.deepEqual(undone.tables["signups/people"]!.heldEntries!.map((e) => e.id), ["h1", "h2", "h3"]);
  // A row's id isn't held: nothing to add.
  assert.equal(run(s, { type: "addHeld", rowIds: ["r1"] }), s);
});

test("Delete asks first, as deleting rows does, and is undone as one", () => {
  const s = run(start(), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  const asked = run(s, { type: "deleteHeld", rowIds: ["h1", "h2"] });
  assert.equal(asked.asking?.kind, "confirm");
  assert.equal(asked.asking?.kind === "confirm" && asked.asking.confirm.heading, "Delete 2 answers?");
  assert.deepEqual(asked.tables, s.tables);
  assert.equal(run(asked, { type: "answer", response: "cancel" }).tables, s.tables);
  const deleted = run(asked, { type: "answer", response: "delete" });
  assert.deepEqual(deleted.tables["signups/people"]!.heldEntries!.map((e) => e.id), ["h3"]);
  assert.deepEqual(deleted.tables["signups/people"]!.rows.map((r) => r.id), ["r1"]);
  assert.equal(derive(deleted).undoName, "Delete Answers");
  assert.deepEqual(run(deleted, { type: "undo" }).tables["signups/people"]!.heldEntries!.map((e) => e.id), ["h1", "h2", "h3"]);
  const one = run(s, { type: "deleteHeld", rowIds: ["h1"] });
  assert.equal(one.asking?.kind === "confirm" && one.asking.confirm.heading, "Delete “Person h1”?");
});

test("with the last answer gone, To review stays on screen, empty, until another view is chosen", () => {
  const s = run(start(table([held("h1", "entry.many", "a@example.org", "2026-12-13T10:00:00Z")])), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  const added = run(s, { type: "addHeld", rowIds: ["h1"] });
  assert.equal(derive(added).view.id, REVIEW_VIEW_ID);
  assert.deepEqual(derive(added).shown.rows, []);
  const left = run(added, { type: "showView", key: "signups/people", viewId: "v1" });
  assert.deepEqual(derive(left).views.map((v) => v.id), ["v1", "v2"]);
  assert.equal(run(left, { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID }), left);
});

test("a change to the offered view saves it, held, with the change", () => {
  const s = run(start(), { type: "showView", key: "signups/people", viewId: REVIEW_VIEW_ID });
  const widened = run(s, { type: "updateView", patch: { columnWidths: { email: 240 } } });
  const saved = widened.tables["signups/people"]!.views.find((v) => v.id === REVIEW_VIEW_ID)!;
  assert.equal(saved.held, true);
  assert.deepEqual(saved.columnWidths, { email: 240 });
});

test("its callbacks add and delete answers, and edit nothing else", () => {
  const actions: AppAction[] = [];
  const can = reviewCallbacks((a) => actions.push(a));
  can.onAddToTable!(["h1"]);
  can.onDeleteRow!("h2");
  can.onDeleteRows!(["h1", "h3"]);
  assert.deepEqual(actions, [
    { type: "addHeld", rowIds: ["h1"] },
    { type: "deleteHeld", rowIds: ["h2"] },
    { type: "deleteHeld", rowIds: ["h1", "h3"] },
  ]);
  assert.deepEqual(Object.keys(can).sort(), ["onAddToTable", "onDeleteRow", "onDeleteRows", "onUpdateView"]);
});

test("adding and deleting are the table's edits: rows after the last, held entries taken out", () => {
  const t = table();
  assert.equal(withHeldAdded(t, ["nobody"]), t);
  assert.equal(withoutHeld(t, ["nobody"]), t);
  assert.deepEqual(withHeldAdded(t, ["h2", "h2"]).rows.map((r) => r.id), ["r1", "h2"]);
});

test("answers held for coming too many at once offer their form's stronger check, which is one edit to undo", () => {
  const flooded = table([held("h1", "email.repeated", "a@example.org", "2026-12-13T10:00:00Z"), held("h2", "entry.many", "b@example.org", "2026-12-13T09:00:00Z")]);
  assert.equal(floodedForm(table([held("h1", "email.repeated", "a@example.org", "2026-12-13T10:00:00Z")])), null);
  assert.deepEqual(floodedForm(flooded), { form: "v2", extraCheck: false });
  const at = "signups/people";
  const on = run(start(flooded), { type: "extraCheck", form: "v2", on: true });
  assert.deepEqual(floodedForm(on.tables[at]!), { form: "v2", extraCheck: true });
  const off = run(on, { type: "extraCheck", form: "v2", on: false });
  assert.equal("extra_check" in (off.tables[at]!.views.find((v) => v.id === "v2")!.form ?? {}), false);
  assert.deepEqual(floodedForm(run(on, { type: "undo" }).tables[at]!), { form: "v2", extraCheck: false });
});
