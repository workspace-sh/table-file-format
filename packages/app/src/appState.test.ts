import { test } from "node:test";
import assert from "node:assert/strict";

import { checkStamp, type BundleMeta, type IndexCheck, type ParsedTable } from "@workspace.sh/table-core";
import { bundles as fixtures } from "@workspace.sh/table-fixtures";

import { derive, initialAppState, isEditable, tableApp, viewCallbacks, viewIdOf, type AppAction, type AppState } from "./appState.ts";
import { bundleOf, fromBundle } from "./bundles.ts";
import { attachedNames } from "./droppedAttachments.ts";
import { undoToast } from "./undoToast.ts";
import { filteredRows } from "./filteredRows.ts";
import { namedForLayout, newView, withNewFile } from "./creating.ts";
import { viewAddress } from "./history.ts";
import type { Library } from "./library.ts";

const examples = (): Library => {
  const tables: Record<string, ParsedTable> = {};
  const bundles: Record<string, BundleMeta> = {};
  for (const [key, b] of Object.entries(fixtures)) {
    Object.assign(tables, fromBundle(key, b));
    bundles[key] = b.meta;
  }
  return { tables, bundles, paths: {}, problems: {} };
};

const start = (over: Partial<Parameters<typeof initialAppState>[0]> = {}): AppState => {
  const { tables, bundles } = examples();
  return initialAppState({ tables, bundles, ...over });
};

const run = (state: AppState, ...actions: AppAction[]): AppState => actions.reduce(tableApp, state);

const rowIds = (s: AppState, key = s.active) => s.tables[key]!.rows.map((r) => r.id);
const viewOf = (s: AppState) => viewIdOf(s, s.active);

// Starting

test("starts on the default table's first view, with its address recorded and its file unfolded", () => {
  const s = start({ stored: { sidebar: { foldedFiles: ["projects", "crm"] } } });
  assert.equal(s.active, "projects/projects");
  assert.equal(viewOf(s), "juycicwios88m");
  assert.deepEqual(s.history.at, { address: viewAddress("projects/projects", "juycicwios88m") });
  assert.deepEqual(s.sidebar.foldedFiles, ["crm"]);
  assert.deepEqual(s.dirty, []);
  assert.equal(s.asking, null);
});

test("starts at an address: its table, its view, and its row's page when it has one", () => {
  const s = start({ start: viewAddress("projects/projects", "9d493f96hyaax", "ryumw55g4nqi7ytmzrudb7fyru") });
  assert.equal(s.active, "projects/projects");
  assert.equal(viewOf(s), "9d493f96hyaax");
  assert.equal(s.openPage, "ryumw55g4nqi7ytmzrudb7fyru");
  assert.equal(start({ start: "nowhere.table#view=x" }).active, "projects/projects");
});

test("the viewer's stored settings come in as they were", () => {
  const s = start({ stored: { display: { locale: "fr-FR" }, arrangements: { "crm/deals": { all: { sort: null } } } } });
  assert.equal(s.display.locale, "fr-FR");
  assert.deepEqual(s.arrangements, { "crm/deals": { all: { sort: null } } });
});

// Where you are

test("showTable shows the table on the view it was left on, and closes a page open elsewhere", () => {
  let s = run(start(), { type: "showView", key: "crm/deals", viewId: "6wfiqak18zfgo" }, { type: "showTable", key: "projects/projects" });
  s = run(s, { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" }, { type: "showTable", key: "crm/deals" });
  assert.equal(s.active, "crm/deals");
  assert.equal(viewOf(s), "6wfiqak18zfgo");
  assert.equal(s.openPage, null);
});

test("choosing a view from the sidebar closes the page open, even in the same table", () => {
  const s = run(start(), { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" }, { type: "showView", key: "projects/projects", viewId: "mufe9nmjruiq5" });
  assert.equal(s.openPage, null);
  const t = run(start(), { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" }, { type: "showTable", key: "projects/projects" });
  assert.equal(t.openPage, null);
});

test("showTable and showView ignore what isn't held", () => {
  const s = start();
  assert.equal(tableApp(s, { type: "showTable", key: "nope/nope" }), s);
  assert.equal(tableApp(s, { type: "showView", key: "crm/deals", viewId: "nope" }), s);
});

test("openPage opens a row of the table on screen, and null closes it", () => {
  let s = run(start(), { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" });
  assert.equal(s.openPage, "ryumw55g4nqi7ytmzrudb7fyru");
  assert.equal(tableApp(s, { type: "openPage", rowId: "ytjc8tj8w8ftnbf9h86s5k9jfk" }), s, "a row that isn't in this table");
  s = run(s, { type: "openPage", rowId: null });
  assert.equal(s.openPage, null);
});

test("follow goes where an address leads, on the Tables side, opening the row's page when it has one", () => {
  const s = run(
    start({ stored: { sidebar: { files: true } } }),
    { type: "follow", target: { key: "crm/deals", viewId: "hnmryzi51j6jz", openBody: "jddy8scd44w9r1kqur3j4meoii" } },
  );
  assert.equal(s.active, "crm/deals");
  assert.equal(viewOf(s), "hnmryzi51j6jz");
  assert.equal(s.openPage, "jddy8scd44w9r1kqur3j4meoii");
  assert.equal(s.sidebar.files, undefined);
});

test("search and settings are set as asked", () => {
  const s = run(start(), { type: "search", text: "ship" }, { type: "settings", open: true });
  assert.equal(s.search, "ship");
  assert.equal(s.settingsOpen, true);
});

// Rule 1: leaving a view clears its search and closes its settings

test("leaving: another view or table clears the search and closes the settings", () => {
  const busy = run(start(), { type: "search", text: "ship" }, { type: "settings", open: true });
  for (const action of [
    { type: "showView", key: "projects/projects", viewId: "mufe9nmjruiq5" },
    { type: "showTable", key: "crm/deals" },
    { type: "follow", target: { key: "crm/deals", openBody: null } },
  ] satisfies AppAction[]) {
    const s = tableApp(busy, action);
    assert.equal(s.search, "", action.type);
    assert.equal(s.settingsOpen, false, action.type);
  }
});

test("leaving: choosing the view already on screen keeps both", () => {
  const busy = run(start(), { type: "search", text: "ship" }, { type: "settings", open: true });
  const s = run(busy, { type: "showView", key: "projects/projects", viewId: "juycicwios88m" }, { type: "showTable", key: "projects/projects" });
  assert.equal(s.search, "ship");
  assert.equal(s.settingsOpen, true);
});

test("leaving: back and forward put back each view's own search, and close the settings", () => {
  let s = run(start(), { type: "showTable", key: "crm/deals" }, { type: "search", text: "x" }, { type: "back" });
  assert.equal(s.active, "projects/projects");
  assert.equal(s.search, "", "this view was left with no search");
  s = run(s, { type: "search", text: "y" }, { type: "settings", open: true }, { type: "forward" });
  assert.equal(s.active, "crm/deals");
  assert.equal(s.search, "x", "the search it was left with");
  assert.equal(s.settingsOpen, false);
  s = run(s, { type: "back" });
  assert.equal(s.search, "y");
});

test("leaving: a new view is the exception, opening on its settings", () => {
  const s = run(start(), { type: "search", text: "ship" }, { type: "addView", id: "new-1" });
  assert.equal(viewOf(s), "new-1");
  assert.deepEqual(s.tables["projects/projects"]!.views.at(-1), newView("new-1"));
  assert.equal(s.settingsOpen, true);
  assert.equal(s.search, "");
});

test("leaving: a reset and an opened file change the table on screen, so they clear too", () => {
  const busy = run(start(), { type: "search", text: "x" }, { type: "settings", open: true }, { type: "showTable", key: "crm/deals" }, { type: "search", text: "y" });
  const reset = run(busy, { type: "reset", fresh: examples() }, { type: "answer", response: "reset" });
  assert.equal(reset.search, "");
  const opened = run(busy, { type: "opened", library: { ...one("notes"), paths: { notes: "/x/notes.table" } } });
  assert.equal(opened.active, "notes/notes");
  assert.equal(opened.search, "");
});

test("a form view has nothing to search: arriving clears the search, and one typed there is ignored", () => {
  const s0 = start();
  const [key, form] = Object.entries(s0.tables).flatMap(([k, t]) => t.views.filter((v) => v.layout === "form").map((v) => [k, v.id] as const))[0]!;
  const searched = run(s0, { type: "showTable", key }, { type: "search", text: "ship" });
  const onForm = run(searched, { type: "showView", key, viewId: form });
  assert.equal(onForm.search, "");
  assert.equal(run(onForm, { type: "search", text: "Android" }).search, "");
  assert.equal(derive(run(onForm, { type: "search", text: "Android" })).summary.found, derive(onForm).summary.found);
});

// Rule 2: history

test("history: each view shown is recorded once, and back and forward walk it", () => {
  let s = run(
    start(),
    { type: "showTable", key: "crm/deals" },
    { type: "showTable", key: "crm/deals" },
    { type: "showView", key: "crm/deals", viewId: "6wfiqak18zfgo" },
  );
  assert.deepEqual(s.history.back.map((e) => e.address), [viewAddress("projects/projects", "juycicwios88m"), viewAddress("crm/deals", "6dc54nqbzhf64")]);
  s = run(s, { type: "back" }, { type: "back" });
  assert.equal(s.active, "projects/projects");
  assert.equal(derive(s).canGoBack, false);
  assert.equal(derive(s).canGoForward, true);
  s = run(s, { type: "forward" });
  assert.equal(viewOf(s), "6dc54nqbzhf64");
});

test("history: back with nowhere to go changes nothing", () => {
  const s = start();
  assert.equal(tableApp(s, { type: "back" }), s);
  assert.equal(tableApp(s, { type: "forward" }), s);
});

test("history: back skips a view deleted since, and opens again the page it was left with", () => {
  let s = run(start(), { type: "showTable", key: "crm/deals" }, { type: "openPage", rowId: "jddy8scd44w9r1kqur3j4meoii" }, { type: "showTable", key: "projects/projects" });
  s = run(s, { type: "addView", id: "gone" }, { type: "deleteView" });
  assert.equal(viewOf(s), "juycicwios88m");
  s = run(s, { type: "back" });
  assert.equal(s.active, "crm/deals");
  assert.equal(viewOf(s), "6dc54nqbzhf64");
  assert.equal(s.openPage, "jddy8scd44w9r1kqur3j4meoii");
});

test("history: a reset starts it again", () => {
  const s = run(start(), { type: "showTable", key: "crm/deals" }, { type: "reset", fresh: examples() }, { type: "answer", response: "reset" });
  assert.deepEqual(s.history, { back: [], at: { address: viewAddress("projects/projects", "juycicwios88m") }, forward: [] });
});

test("history: the address a table is opened at starts it; one followed later is a step", () => {
  const opened = run(start(), { type: "follow", target: { key: "crm/deals", openBody: null }, start: true });
  assert.deepEqual(opened.history, { back: [], at: { address: viewAddress("crm/deals", "6dc54nqbzhf64") }, forward: [] });
  assert.equal(derive(opened).canGoBack, false);
  const later = run(opened, { type: "follow", target: { key: "projects/projects", openBody: null } });
  assert.equal(derive(later).canGoBack, true);
});

// Rule 3: the file on screen unfolds

test("file unfold: showing a table in a folded file unfolds it; folding it again is the viewer's", () => {
  let s = run(start(), { type: "toggleFile", bundle: "crm" });
  assert.deepEqual(s.sidebar.foldedFiles, ["crm"]);
  s = run(s, { type: "follow", target: { key: "crm/deals", openBody: null } });
  assert.deepEqual(s.sidebar.foldedFiles, []);
  s = run(s, { type: "toggleFile", bundle: "crm" });
  assert.deepEqual(s.sidebar.foldedFiles, ["crm"], "still on screen, folded by the viewer");
});

// Rule 4: questions, and edits

test("edits change the table on screen and mark its bundle to write", () => {
  const s = run(
    start(),
    { type: "showTable", key: "crm/deals" },
    { type: "updateRow", rowId: "jddy8scd44w9r1kqur3j4meoii", field: "title", value: "Renamed" },
    { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "# Notes" },
    { type: "addChoice", name: "stage", value: "Parked" },
  );
  const deals = s.tables["crm/deals"]!;
  assert.equal(deals.rows.find((r) => r.id === "jddy8scd44w9r1kqur3j4meoii")!.title, "Renamed");
  assert.equal(deals.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"], "# Notes");
  assert.deepEqual(s.dirty, ["crm"]);
});

test("a page's save names its table, so one landing after a move edits that table", () => {
  const s = run(
    start(),
    { type: "showTable", key: "crm/deals" },
    { type: "showTable", key: "projects/projects" },
    { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "# Late", table: "crm/deals" },
  );
  assert.equal(s.tables["crm/deals"]!.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"], "# Late");
  assert.equal(s.tables["projects/projects"]!.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"], undefined);
  assert.deepEqual(s.dirty, ["crm"]);
});

test("an edit that changes nothing marks nothing", () => {
  const s = start();
  assert.equal(tableApp(s, { type: "moveField", name: "title", delta: -1 }), s);
  assert.equal(tableApp(s, { type: "addChoice", name: "nope", value: "x" }), s);
});

test("fields: inserted beside a column, on either side", () => {
  const names = (s: ReturnType<typeof start>) => s.tables["projects/projects"]!.schema.fields.map((f) => f.name);
  const first = names(start())[0]!;
  let s = run(start(), { type: "addField", field: { name: "left", type: "string" }, place: { name: first, side: "before" } });
  assert.deepEqual(names(s).slice(0, 2), ["left", first]);
  s = run(s, { type: "addField", field: { name: "right", type: "string" }, place: { name: first, side: "after" } });
  assert.deepEqual(names(s).slice(0, 3), ["left", first, "right"]);
  // A place that's gone puts it at the end.
  s = run(s, { type: "addField", field: { name: "end", type: "string" }, place: { name: "gone", side: "before" } });
  assert.equal(names(s).at(-1), "end");
});

test("fields: added to the view on screen, patched and moved", () => {
  let s = run(start(), { type: "addField", field: { name: "extra", type: "string" } });
  assert.equal(s.tables["projects/projects"]!.schema.fields.at(-1)!.name, "extra");
  s = run(s, { type: "moveField", name: "extra", delta: -1 }, { type: "updateField", name: "extra", patch: { title: "Extra" } });
  const fields = s.tables["projects/projects"]!.schema.fields;
  assert.equal(fields.at(-2)!.name, "extra");
  assert.equal(fields.at(-2)!.title, "Extra");
  assert.deepEqual(s.dirty, ["projects"]);
});

test("addRow puts the adapter's id at the end", () => {
  const s = run(start(), { type: "addRow", id: "r-new" });
  assert.equal(rowIds(s).at(-1), "r-new");
});

test("insertRow goes where the sheet says, and nowhere a sort decides", () => {
  let s = run(start(), { type: "showView", key: "household-budget/budget", viewId: "435dx9iqim5iz" });
  const before = rowIds(s);
  s = run(s, { type: "insertRow", anchor: before[1]!, where: "above", id: "r-new" });
  assert.deepEqual(rowIds(s).slice(0, 3), [before[0], "r-new", before[1]]);
  const sorted = run(start(), { type: "showView", key: "household-budget/ledger", viewId: "87jkeekgwbfgr" });
  assert.equal(tableApp(sorted, { type: "insertRow", anchor: "z4bfkjkfy5csqpyjgrj8ctqz4o", where: "below", id: "x" }), sorted);
});

test("insertRow is refused outside a Sheet view, even an unsorted one", () => {
  const s = start();
  assert.equal(tableApp(s, { type: "insertRow", anchor: "xsdxifzn73ohismzm8q5uri8fe", where: "below", id: "x" }), s);
});

test("a page open closes when another table shows, even one with a row of the same id", () => {
  const { tables } = examples();
  const copy: Library = {
    tables: { "crm-2/companies": { ...tables["crm/companies"]!, path: "crm-2.table/tables/companies" } },
    bundles: { "crm-2": { title: "CRM", tables: ["companies"] } },
    paths: { "crm-2": "/x/crm-2.table" },
    problems: {},
  };
  const open = run(start(), { type: "showTable", key: "crm/companies" }, { type: "openPage", rowId: "wexwuo344aoowkqiieeb8fk56z" });
  assert.equal(open.openPage, "wexwuo344aoowkqiieeb8fk56z");
  const s = run(open, { type: "opened", library: copy });
  assert.equal(s.active, "crm-2/companies");
  assert.equal(s.openPage, null);
  const back = run(s, { type: "openPage", rowId: "wexwuo344aoowkqiieeb8fk56z" }, { type: "back" });
  assert.equal(back.active, "crm/companies");
  assert.equal(back.openPage, "wexwuo344aoowkqiieeb8fk56z", "the page this table was left with, not the other table's row of the same id");
});

test("deleteRow deletes it at once, with its page, and closes the page", () => {
  const gone = run(start(), { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" }, { type: "deleteRow", rowId: "ryumw55g4nqi7ytmzrudb7fyru" });
  assert.equal(gone.asking, null);
  assert.ok(!rowIds(gone).includes("ryumw55g4nqi7ytmzrudb7fyru"));
  assert.equal(gone.openPage, null);
  assert.deepEqual(gone.dirty, ["projects"]);
  assert.equal(run(gone, { type: "deleteRow", rowId: "nobody" }), gone);
});

test("deleteRow leaves another row's page open", () => {
  const s = run(start(), { type: "openPage", rowId: "jqujockyrs4yw6k6uue9h97tp1" }, { type: "deleteRow", rowId: "ryumw55g4nqi7ytmzrudb7fyru" });
  assert.equal(s.openPage, "jqujockyrs4yw6k6uue9h97tp1");
});

test("an answer that isn't one of the question's responses does nothing", () => {
  const before = run(start(), { type: "showTable", key: "crm/deals" });
  const asked = run(before, { type: "deleteTable" });
  const s = run(asked, { type: "answer", response: "reset" });
  assert.equal(s.asking, null);
  assert.equal(s.tables, before.tables);
  assert.equal(tableApp(start(), { type: "answer", response: "delete" }).asking, null);
});

// What a delete says, and that Undo puts back exactly what was there: the whole table as it was, its rows' values,
// pages, notes, formulas and the files they name among it.
const deletes: { what: string; key: string; view?: string; action: AppAction; says: RegExp; undoName: string; gone: (t: ParsedTable) => boolean }[] = [
  { what: "a row and its page", key: "projects/projects", action: { type: "deleteRow", rowId: "ryumw55g4nqi7ytmzrudb7fyru" }, says: /^“.+” deleted$/, undoName: "Delete Row", gone: (t) => t.bodies!["ryumw55g4nqi7ytmzrudb7fyru"] === undefined },
  { what: "rows", key: "projects/projects", action: { type: "deleteRows", rowIds: ["ryumw55g4nqi7ytmzrudb7fyru", "xsdxifzn73ohismzm8q5uri8fe"] }, says: /^2 rows deleted$/, undoName: "Delete Rows", gone: (t) => !t.rows.some((r) => r.id === "xsdxifzn73ohismzm8q5uri8fe") },
  { what: "a row with a file attached", key: "crm/companies", action: { type: "deleteRow", rowId: "wexwuo344aoowkqiieeb8fk56z" }, says: /^“Atlas Freight” deleted$/, undoName: "Delete Row", gone: (t) => !attachedNames(t)!.has("co-atlas.svg") },
  { what: "a field and its values", key: "crm/companies", action: { type: "deleteField", name: "logo" }, says: /^“Logo” deleted$/, undoName: "Delete Field", gone: (t) => attachedNames(t)!.size === 0 && t.views.every((v) => v.gallery_field === undefined) },
  { what: "fields", key: "crm/companies", action: { type: "deleteFields", names: ["industry", "tags"] }, says: /^2 fields deleted$/, undoName: "Delete Fields", gone: (t) => t.rows.every((r) => !("industry" in r) && !("tags" in r)) },
  { what: "a choice, and what had it", key: "crm/companies", action: { type: "removeChoice", name: "industry", value: "Design" }, says: /^“Design” removed, and cleared from \d+ rows?$/, undoName: "Remove Choice", gone: (t) => t.rows.every((r) => r["industry"] !== "Design") },
  { what: "a view", key: "crm/deals", view: "6wfiqak18zfgo", action: { type: "deleteView" }, says: /^“.+” deleted$/, undoName: "Delete View", gone: (t) => !t.views.some((v) => v.id === "6wfiqak18zfgo") },
  { what: "a page", key: "projects/projects", action: { type: "updateBody", rowId: "ryumw55g4nqi7ytmzrudb7fyru", content: "" }, says: /^Page deleted$/, undoName: "Delete Page", gone: (t) => !("ryumw55g4nqi7ytmzrudb7fyru" in t.bodies!) },
  { what: "a sheet that formulas read", key: "household-budget/ledger", view: "87jkeekgwbfgr", action: { type: "updateView", patch: { coordinates: undefined } }, says: /^(1 formula now shows|\d+ formulas now show) #REF!$/, undoName: "Change View", gone: (t) => t.views[0]!.coordinates === undefined },
  { what: "the view they read", key: "household-budget/ledger", view: "87jkeekgwbfgr", action: { type: "deleteView" }, says: /^“By date” deleted\. .+ now shows? #REF!$/, undoName: "Delete View", gone: (t) => !t.views.some((v) => v.id === "87jkeekgwbfgr") },
];
for (const { what, key, view, action, says, undoName, gone } of deletes)
  test(`deleted at once, said, and undone whole: ${what}`, () => {
    const before = run(start(), { type: "showTable", key }, ...(view ? [{ type: "showView", key, viewId: view } as const] : []));
    const s = run(before, action);
    assert.equal(s.asking, null);
    assert.ok(gone(s.tables[key]!), "gone");
    assert.match(undoToast(s)!.label, says);
    assert.equal(derive(s).undoName, undoName);
    const back = run(s, undoToast(s)!.undo);
    assert.deepEqual(back.tables[key], before.tables[key]);
    assert.deepEqual(back.dirty, [bundleOf(key)], "to be written again");
    assert.equal(undoToast(back), null);
  });

test("what was deleted is said while Undo would take it back: until anything else is done to the table, or another shows", () => {
  const s = run(start(), { type: "deleteRow", rowId: "ryumw55g4nqi7ytmzrudb7fyru" });
  assert.ok(undoToast(s));
  assert.ok(undoToast(run(s, { type: "search", text: "x" })), "looking isn't an edit");
  assert.equal(undoToast(run(s, { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" })), null);
  assert.equal(undoToast(run(s, { type: "showTable", key: "crm/deals" })), null);
  assert.equal(undoToast(run(s, { type: "departedDone" })), null);
  // One after another: each is said, its time started again, and Undo takes them back one at a time.
  const two = run(s, { type: "deleteRow", rowId: "xsdxifzn73ohismzm8q5uri8fe" });
  assert.notEqual(undoToast(two)!.n, undoToast(s)!.n);
  assert.ok(rowIds(run(two, undoToast(two)!.undo)).includes("xsdxifzn73ohismzm8q5uri8fe"));
  // A row with no name isn't called by its id.
  assert.equal(undoToast(run(start(), { type: "addRow", id: "blank" }, { type: "deleteRow", rowId: "blank" }))!.label, "Row deleted");
});

test("a page typed in and then emptied: Undo brings back what was typed, not only what was there before", () => {
  const rowId = "ryumw55g4nqi7ytmzrudb7fyru";
  const typed = run(start(), { type: "openPage", rowId }, { type: "updateBody", rowId, content: "Typed for an hour" });
  const gone = run(typed, { type: "updateBody", rowId, content: "" }, { type: "openPage", rowId: null });
  assert.equal(run(gone, { type: "undo" }).tables[gone.active]!.bodies![rowId], "Typed for an hour");
});

test("a field's settings cancelled after a choice was removed: the choice is back, and in the rows that had it", () => {
  const before = run(start(), { type: "showTable", key: "crm/companies" });
  const t = before.tables["crm/companies"]!;
  const s = run(before, { type: "updateField", name: "industry", patch: { title: "Trade" } }, { type: "removeChoice", name: "industry", value: "Design" }, { type: "restoreSchema", schema: t.schema });
  assert.deepEqual(s.tables["crm/companies"]!.schema, t.schema);
  assert.deepEqual(s.tables["crm/companies"]!.rows, t.rows);
});

test("a change made elsewhere after a delete: Undo brings the row back and keeps the change", () => {
  const key = "crm/companies";
  const [first, second] = ["znqnjiyryfpbdjfb57fzm6119k", "wexwuo344aoowkqiieeb8fk56z"];
  const before = run(start(), { type: "showTable", key }, { type: "deleteRow", rowId: second });
  const elsewhere = (to: string): AppAction => ({ type: "changesApplied", bundle: "crm", changes: [{ op: "set", table: "companies", row: first, field: "name", to }, { op: "set", table: "contacts", row: "nobody", field: "name", to }] });
  const s = run(before, elsewhere("Changed"), elsewhere("Changed again"));
  assert.match(undoToast(s)!.label, /^“Atlas Freight” deleted$/);
  const back = run(s, { type: "undo" }).tables[key]!;
  const was = start().tables[key]!;
  assert.deepEqual(back.rows, was.rows.map((r) => (r.id === first ? { ...r, name: "Changed again" } : r)));
  // Redone, and undone again, with another change between.
  const again = run(s, { type: "undo" }, { type: "redo" }, elsewhere("And again"), { type: "undo" }).tables[key]!;
  assert.deepEqual(again.rows.map((r) => r["name"]), back.rows.map((r) => (r.id === first ? "And again" : r["name"])));
  // A field renamed changed other tables too: what's from there back is let go, as it would undo the other side's.
  const renamed = run(start(), { type: "showTable", key }, { type: "renameField", name: "name", to: "company_name" }, { type: "deleteRow", rowId: second }, elsewhere("x"));
  assert.equal(renamed.undo[key]!.past.length, renamed.undo[key]!.past.filter((u) => !("others" in u)).length);
});

test("deleteView of a table's last view asks nothing and does nothing", () => {
  const s = run(start(), { type: "showTable", key: "shop/lines" });
  assert.equal(tableApp(s, { type: "deleteView" }), s);
});

test("updateView: most changes are made at once", () => {
  const s = run(start(), { type: "updateView", patch: { name: "Everything" } });
  assert.equal(s.asking, null);
  assert.equal(s.tables["projects/projects"]!.views[0]!.name, "Everything");
  assert.deepEqual(s.dirty, ["projects"]);
});

test("reset asks first; reset brings the examples back, keeping folders opened from disk", () => {
  const mine = { ...one("notes"), paths: { notes: "/home/me/notes.table" } };
  const edited = run(
    start(),
    { type: "opened", library: mine },
    { type: "showTable", key: "projects/projects" },
    { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "title", value: "Changed" },
    { type: "reset", fresh: examples() },
  );
  assert.equal(edited.asking?.kind, "confirm");
  assert.match(edited.asking!.kind === "confirm" ? edited.asking.confirm.body : "", /Folders you opened from disk/);
  const s = run(edited, { type: "answer", response: "reset" });
  assert.equal(s.tables["projects/projects"]!.rows[0]!.title, examples().tables["projects/projects"]!.rows[0]!.title);
  assert.ok(s.tables["notes/notes"], "the opened folder is kept");
  assert.deepEqual(s.opened, { notes: "/home/me/notes.table" });
  assert.deepEqual(s.dirty, [], "nothing of the examples is left to write");
  assert.equal(s.active, "projects/projects");
});

test("reset to nothing of the examples still shows a held table", () => {
  const empty: Library = { tables: {}, bundles: {}, paths: {}, problems: {} };
  const s = run(start(), { type: "opened", library: { ...one("notes"), paths: { notes: "/x" } } }, { type: "showTable", key: "crm/deals" }, { type: "reset", fresh: empty }, { type: "answer", response: "reset" });
  assert.equal(s.active, "notes/notes");
});

test("a new table is made at once, called the next number, and its name is ready to type over", () => {
  const s = run(start(), { type: "create", making: { kind: "table", bundle: "crm" } });
  assert.equal(s.asking, null);
  assert.equal(s.active, "crm/table-4");
  assert.equal(s.tables[s.active]!.meta.title, "Table 4");
  assert.equal(s.bundles["crm"]!.tables?.at(-1), "table-4");
  assert.deepEqual(s.dirty, ["crm"]);
  assert.equal(s.naming, s.active);
  // What's typed is its title; its key stays. Nothing typed leaves it "Table 4".
  const named = run(s, { type: "nameTable", key: s.active, title: " Leads " });
  assert.equal(named.tables["crm/table-4"]!.meta.title, "Leads");
  assert.equal(named.naming, s.active, "still there to type in");
  assert.equal(run(s, { type: "nameTable", key: s.active, title: "  ", done: true }).tables, s.tables);
  assert.equal(run(named, { type: "nameTable", key: s.active, title: "Leads", done: true }).naming, null);
  // A form made in it before it was named is headed by the name it's given.
  const form = run(s, { type: "startAs", layout: "form" }, { type: "nameTable", key: s.active, title: "Sign up" });
  assert.equal(form.tables[s.active]!.views[0]!.name, "Sign up");
});

test("a new table's name is there until the table has something in it, or is left", () => {
  const s = run(start(), { type: "create", making: { kind: "table", bundle: "crm" } });
  assert.equal(run(s, { type: "startAs", layout: "board" }).naming, s.active, "what it starts as is part of making it");
  assert.equal(run(s, { type: "addRow", id: "r1" }).naming, null);
  const left = run(s, { type: "showTable", key: "crm/deals" });
  assert.equal(left.naming, null);
  // What was typed is saved as its box goes, which is after the table was left.
  assert.equal(run(left, { type: "nameTable", key: s.active, title: "Leads" }).tables[s.active]!.meta.title, "Leads");
  assert.equal(run(s, { type: "create", making: { kind: "table", bundle: "crm" } }).tables["crm/table-5"]!.meta.title, "Table 5");
});

test("a new file's name is asked for; a blank one, or none, makes nothing", () => {
  const asked = run(start(), { type: "create", making: { kind: "file" } });
  assert.equal(asked.asking?.kind, "name");
  assert.equal(run(asked, { type: "answer", response: "create", text: "  " }).tables, asked.tables);
  assert.equal(run(asked, { type: "answer", response: "cancel", text: "Leads" }).tables, asked.tables);
});

test("create a file makes a bundle of its own", () => {
  const s = run(start(), { type: "create", making: { kind: "file" } }, { type: "answer", response: "create", text: "Trips" });
  assert.equal(s.active, "trips/trips");
  assert.deepEqual(s.dirty, ["trips"]);
});

// This viewer's own

test("arrange is this viewer's own; save for everyone writes it into the view, reset drops it", () => {
  let s = run(start(), { type: "arrange", patch: { sort: [{ field: "title", direction: "asc" }] } });
  assert.deepEqual(s.arrangements["projects/projects"]?.["juycicwios88m"], { sort: [{ field: "title", direction: "asc" }] });
  assert.equal(s.tables["projects/projects"]!.views[0]!.sort, undefined);
  assert.deepEqual(s.dirty, []);
  assert.equal(derive(s).arranged, true);
  const dropped = run(s, { type: "resetArrangement" });
  assert.deepEqual(dropped.arrangements, {});
  s = run(s, { type: "saveForEveryone" });
  assert.deepEqual(s.tables["projects/projects"]!.views[0]!.sort, [{ field: "title", direction: "asc" }]);
  assert.deepEqual(s.arrangements, {});
  assert.deepEqual(s.dirty, ["projects"]);
  assert.equal(tableApp(s, { type: "saveForEveryone" }), s, "nothing arranged, nothing saved");
});

test("Cancel puts back everything the view settings changed; Done keeps it", () => {
  const before = start({ stored: { arrangements: { "projects/projects": { v1: { filter: [{ field: "status", operator: "eq", value: "active" }] } } } } });
  const changed = run(
    before,
    { type: "settings", open: true },
    { type: "updateView", patch: { name: "Renamed" } },
    { type: "arrange", patch: { sort: [{ field: "title", direction: "asc" }] } },
    { type: "saveForEveryone" },
    { type: "arrange", patch: { group: { field: "status" } } },
  );
  assert.equal(changed.tables["projects/projects"]!.views[0]!.name, "Renamed");

  const cancelled = run(changed, { type: "settings", open: false, revert: true });
  assert.equal(cancelled.settingsOpen, false);
  assert.deepEqual(cancelled.tables["projects/projects"]!.views, before.tables["projects/projects"]!.views);
  assert.deepEqual(cancelled.arrangements, before.arrangements);
  assert.equal(cancelled.settingsBefore, null);

  const kept = run(changed, { type: "settings", open: false });
  assert.equal(kept.tables["projects/projects"]!.views[0]!.name, "Renamed");
  assert.deepEqual(kept.arrangements["projects/projects"]?.["juycicwios88m"], { group: { field: "status" } });
  assert.equal(kept.settingsBefore, null);
});

test("Cancel after adding a view from the settings drops it and goes back to the view that was open", () => {
  const open = run(start(), { type: "settings", open: true });
  const before = open.tables["projects/projects"]!.views.length;
  const added = run(open, { type: "addView", id: "new-1" });
  assert.equal(added.tables["projects/projects"]!.views.length, before + 1);
  assert.equal(added.settingsOpen, true);

  const cancelled = run(added, { type: "settings", open: false, revert: true });
  assert.equal(cancelled.tables["projects/projects"]!.views.length, before);
  assert.equal(cancelled.viewIds["projects/projects"], open.viewIds["projects/projects"]);
});

test("Cancel on a new view's settings drops the view; Done keeps it", () => {
  const start0 = start();
  const added = run(start0, { type: "addView", id: "new-1" });
  assert.equal(added.settingsOpen, true);
  assert.equal(added.viewIds["projects/projects"], "new-1");

  const cancelled = run(added, { type: "settings", open: false, revert: true });
  assert.deepEqual(cancelled.tables["projects/projects"]!.views, start0.tables["projects/projects"]!.views);
  assert.equal(viewOf(cancelled), viewOf(start0));

  const kept = run(added, { type: "settings", open: false });
  assert.ok(kept.tables["projects/projects"]!.views.some((v) => v.id === "new-1"));
});

test("a field's settings cancelled put the schema back, version and all, so it isn't 'changed'", () => {
  const before = start();
  const schema = before.tables["projects/projects"]!.schema;
  const changed = run(
    before,
    { type: "updateField", name: "status", patch: { deprecated: true } },
    { type: "moveField", name: "status", delta: 1 },
  );
  assert.equal(derive(changed).summary.schemaChanged, true);
  const restored = run(changed, { type: "restoreSchema", schema });
  assert.equal(restored.tables["projects/projects"]!.schema, schema);
  assert.equal(derive(restored).summary.schemaChanged, false);
});

test("Cancel on settings opened with nothing changed changes nothing", () => {
  const open = run(start(), { type: "settings", open: true });
  const cancelled = run(open, { type: "settings", open: false, revert: true });
  assert.equal(cancelled.tables, open.tables);
  assert.deepEqual(cancelled.dirty, []);
});

test("display, the sidebar's side and collapse, and the Files side's folders and file", () => {
  let s = run(
    start(),
    { type: "display", choice: { kind: "locale", value: "ar-EG" } },
    { type: "setFilesSide", files: true },
    { type: "setSidebarCollapsed", collapsed: true },
    { type: "toggleDir", id: "crm/tables/deals", open: true },
    { type: "showFile", file: { bundle: "crm", path: "meta.json" } },
  );
  assert.equal(s.display.locale, "ar-EG");
  assert.deepEqual(s.sidebar, { files: true, collapsed: true });
  assert.deepEqual(s.openedDirs, { "crm/tables/deals": true });
  assert.deepEqual(s.shownFile, { bundle: "crm", path: "meta.json" });
  s = run(s, { type: "setFilesSide", files: false }, { type: "setSidebarCollapsed", collapsed: false });
  assert.deepEqual(s.sidebar, {});
  s = run(s, { type: "setDisplayFolded", folded: true });
  assert.deepEqual(s.sidebar, { foldedDisplay: true });
  assert.deepEqual(run(s, { type: "setDisplayFolded", folded: false }).sidebar, { foldedDisplay: false });
});

// Files in, messages, writing

function one(bundle: string): Library {
  const { tables } = examples();
  const table = { ...tables["shop/lines"]!, path: `${bundle}.table/tables/${bundle}` };
  return { tables: { [`${bundle}/${bundle}`]: table }, bundles: { [bundle]: { title: "Notes" } }, paths: {}, problems: {} };
}

test("replaced: a file read again takes the place of what's held of it, its unwritten edits let go", () => {
  const opened = run(start(), { type: "opened", library: { ...one("notes"), singleFiles: { notes: "/docs/notes.table" } } });
  // Edited, and the save found the file changed elsewhere: still to write.
  const edited = { ...opened, dirty: ["notes", "crm"] };
  const again = one("notes");
  const fresh: Library = { ...again, tables: { "notes/ideas": again.tables["notes/notes"]! }, paths: { notes: "/app/work/notes.table" }, singleFiles: { notes: "/docs/notes.table" } };
  const s = run(edited, { type: "replaced", library: fresh });
  assert.deepEqual(Object.keys(s.tables).filter((k) => k.startsWith("notes/")), ["notes/ideas"], "a table the file no longer has is gone");
  assert.deepEqual(s.dirty, ["crm"], "the file's edits aren't written over it; others still are");
  assert.equal(s.active, "notes/ideas");
  assert.deepEqual(s.singleFiles, { notes: "/docs/notes.table" });
});

test("renaming a field renames it everywhere in its file, and undo and redo take every table with it", () => {
  const s0 = run(start(), { type: "showTable", key: "crm/deals" }, { type: "place", place: { rowId: "r", field: "company" } });
  const formula = (s: AppState, key: string, field: string) => s.tables[key]!.schema.fields.find((f) => f.name === field)?.computed?.expr;
  const s1 = run(s0, { type: "renameField", name: "company", to: "account" });
  assert.ok(s1.tables["crm/deals"]!.rows.every((r) => "account" in r && !("company" in r)));
  assert.equal(formula(s1, "crm/deals", "industry"), '(related "account" "industry")');
  assert.equal(formula(s1, "crm/companies", "open_pipeline"), '(sum (linked "deals" "account" "open_value"))');
  assert.ok(s1.dirty.includes("crm"));
  assert.equal(s1.place.field, "account", "the cell selected stays selected");
  assert.equal(s1.tables["crm/contacts"], s0.tables["crm/contacts"]);
  // Undone: both tables as they were; redone: both renamed again.
  const s2 = run(s1, { type: "undo" });
  assert.equal(s2.tables["crm/deals"], s0.tables["crm/deals"]);
  assert.equal(s2.tables["crm/companies"], s0.tables["crm/companies"]);
  const s3 = run(s2, { type: "redo" });
  assert.equal(formula(s3, "crm/companies", "open_pipeline"), '(sum (linked "deals" "account" "open_value"))');
  assert.ok(s3.tables["crm/deals"]!.rows.every((r) => "account" in r));
  // A name in use is refused, and changes nothing.
  assert.equal(run(s0, { type: "renameField", name: "company", to: "stage" }), s0);
});

test("opened: a folder is held and shown, and isn't written back until edited", () => {
  const s = run(start({ stored: { sidebar: { files: true } } }), { type: "opened", library: { ...one("notes"), paths: { notes: "/x/notes.table" } } });
  assert.equal(s.active, "notes/notes");
  assert.equal(s.sidebar.files, undefined);
  assert.deepEqual(s.opened, { notes: "/x/notes.table" });
  assert.deepEqual(s.dirty, []);
});

test("opened: an archive has no folder yet, so it's written; what was skipped is told", () => {
  const s = run(start(), { type: "opened", library: one("notes"), skipped: ["rows/0001.ndjson: line 2 isn't JSON"] });
  assert.deepEqual(s.opened, {});
  assert.deepEqual(s.dirty, ["notes"]);
  assert.deepEqual(s.telling, { heading: `Opened "Notes", but skipped 1 thing it couldn't read:`, body: "rows/0001.ndjson: line 2 isn't JSON" });
  assert.equal(run(s, { type: "told" }).telling, null);
});

test("tell shows a message until told", () => {
  const s = run(start(), { type: "tell", message: { heading: "Couldn't open x.zip: bad" } });
  assert.deepEqual(s.telling, { heading: "Couldn't open x.zip: bad" });
});

test("written clears what was written, but not a bundle edited again meanwhile", () => {
  const edited = run(start(), { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "title", value: "A" }, { type: "showTable", key: "crm/deals" }, { type: "updateRow", rowId: "jddy8scd44w9r1kqur3j4meoii", field: "title", value: "B" });
  assert.deepEqual(edited.dirty, ["projects", "crm"]);
  const snapshot = edited.tables;
  const again = run(edited, { type: "updateRow", rowId: "jddy8scd44w9r1kqur3j4meoii", field: "title", value: "C" });
  const s = run(again, { type: "written", bundles: ["projects", "crm"], tables: snapshot });
  assert.deepEqual(s.dirty, ["crm"]);
  assert.deepEqual(run(s, { type: "written", bundles: ["crm"] }).dirty, []);
});

// Selectors

test("derive: the view on screen as this viewer sees it, with its summary and breadcrumb", () => {
  const s = run(start(), { type: "showView", key: "crm/deals", viewId: "hnmryzi51j6jz" }, { type: "search", text: "zzzz-nothing" });
  const d = derive(s, { locale: "en-GB" });
  assert.equal(d.table, s.tables["crm/deals"]);
  assert.equal(d.view.id, "hnmryzi51j6jz");
  assert.equal(d.shown.rows.length, 0);
  assert.equal(d.summary.count, "0 of 8 matching");
  assert.equal(d.breadcrumb.text, "CRM (crm.table) › Deals");
  assert.equal(d.direction, "ltr");
  assert.equal(d.mode, "tables");
  assert.deepEqual(d.filesTree, []);
});

test("derive: a search of only spaces isn't searching", () => {
  const d = derive(run(start(), { type: "showView", key: "crm/deals", viewId: "hnmryzi51j6jz" }, { type: "search", text: "  " }));
  assert.equal(d.summary.count, "8 of 8 rows");
});

test("derive: the viewer's language sets the direction; the platform's when they chose none", () => {
  assert.equal(derive(start(), { locale: "he-IL" }).direction, "rtl");
  assert.equal(derive(run(start(), { type: "display", choice: { kind: "locale", value: "en-US" } }), { locale: "he-IL" }).direction, "ltr");
});

test("derive: the sidebar expands the table on screen and marks its view", () => {
  const d = derive(run(start(), { type: "showView", key: "crm/deals", viewId: "6wfiqak18zfgo" }));
  const views = d.sidebarEntries.filter((e) => e.kind === "view");
  assert.ok(views.every((e) => e.key === "crm/deals"));
  assert.deepEqual(views.filter((e) => e.view.active).map((e) => e.view.id), ["6wfiqak18zfgo"]);
});

test("derive: the Files side's tree, only on that side", () => {
  const d = derive(run(start(), { type: "setFilesSide", files: true }), { attachmentsOf: () => ["a.png"] });
  assert.equal(d.mode, "files");
  assert.deepEqual(d.filesTree.map((b) => b.bundle), Object.keys(examples().bundles));
});

test("derive: commands say what's possible, and the address names the open page", () => {
  const s = run(start(), { type: "setSidebarCollapsed", collapsed: true }, { type: "showTable", key: "crm/deals" }, { type: "openPage", rowId: "jddy8scd44w9r1kqur3j4meoii" });
  const d = derive(s);
  const byId = Object.fromEntries(d.commands.map((c) => [c.id, c]));
  assert.equal(byId["toggle-sidebar"]!.label, "Show Sidebar");
  assert.equal(byId["go-back"]!.enabled, true);
  assert.equal(byId["go-forward"]!.enabled, false);
  assert.equal(d.address, viewAddress("crm/deals", "6dc54nqbzhf64", "jddy8scd44w9r1kqur3j4meoii"));
});

test("derive: schema changed since opened", () => {
  const s = run(start(), { type: "addField", field: { name: "extra", type: "string" } });
  assert.equal(derive(start()).summary.schemaChanged, false);
  assert.equal(derive(s).summary.schemaChanged, true);
});

test("viewCallbacks dispatch the named actions, with the adapter's ids", () => {
  const seen: AppAction[] = [];
  let n = 0;
  const cb = viewCallbacks(start(), (a) => seen.push(a), () => `id-${++n}`);
  assert.equal(cb.onAddRow(), "id-1");
  cb.onInsertRow("xsdxifzn73ohismzm8q5uri8fe", "below");
  cb.onDeleteRow("xsdxifzn73ohismzm8q5uri8fe");
  cb.onOpenBody("ryumw55g4nqi7ytmzrudb7fyru");
  cb.onOpenRelation(viewAddress("crm/deals", "hnmryzi51j6jz"));
  cb.onOpenRelation("nowhere.table");
  cb.onAddEnumValue("status", "New");
  assert.deepEqual(seen, [
    { type: "addRow", id: "id-1" },
    { type: "insertRow", anchor: "xsdxifzn73ohismzm8q5uri8fe", where: "below", id: "id-2" },
    { type: "deleteRow", rowId: "xsdxifzn73ohismzm8q5uri8fe" },
    { type: "openPage", rowId: "ryumw55g4nqi7ytmzrudb7fyru" },
    { type: "follow", target: { key: "crm/deals", viewId: "hnmryzi51j6jz", openBody: null } },
    { type: "addChoice", name: "status", value: "New", table: start().active },
  ]);
});

test("history: the cell selected and how far down come back with a view, and a new view starts at its top", () => {
  let s = run(
    start(),
    { type: "place", place: { rowId: "4csppbyqkcmq3kf4y7zbxeeumg", field: "status", top: { rowId: "1h38m5st7rwanz3hyjb6dy8igr", offset: 18 } } },
    { type: "showTable", key: "crm/deals" },
  );
  assert.deepEqual(s.place, {}, "a view arrived at afresh starts at its top");
  s = run(s, { type: "place", place: { rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", field: "value" } }, { type: "back" });
  assert.deepEqual(s.place, { rowId: "4csppbyqkcmq3kf4y7zbxeeumg", field: "status", top: { rowId: "1h38m5st7rwanz3hyjb6dy8igr", offset: 18 } });
  assert.deepEqual(s.restoring?.place, { rowId: "4csppbyqkcmq3kf4y7zbxeeumg", field: "status", top: { rowId: "1h38m5st7rwanz3hyjb6dy8igr", offset: 18 } });
  const n = s.restoring!.n;
  s = run(s, { type: "forward" });
  assert.deepEqual(s.place, { rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", field: "value" });
  assert.equal(s.restoring!.n, n + 1);
});

// Tables held in the index

const indexedStart = (): AppState => {
  const { tables, bundles } = examples();
  const key = "projects/projects";
  return initialAppState({ tables: { ...tables, [key]: { ...tables[key]!, rows: [], indexed: { count: 17, version: 0 } } }, bundles });
};

test("edits to an indexed table's rows are queued for the index, in order, and its rows stay out of the state", () => {
  const s = run(
    indexedStart(),
    { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Renamed" },
    { type: "addRow", id: "p-new" },
    { type: "updateBody", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "A page" },
  );
  assert.deepEqual(s.tables["projects/projects"]!.rows, []);
  assert.deepEqual(
    s.indexWork.map(({ n, kind, rowId }) => [n, kind, rowId]),
    [[1, "cell", "xsdxifzn73ohismzm8q5uri8fe"], [2, "add", "p-new"], [3, "body", "xsdxifzn73ohismzm8q5uri8fe"]],
  );
  assert.equal(s.tables["projects/projects"]!.bodies?.["xsdxifzn73ohismzm8q5uri8fe"], "A page");
  // Nothing to write until the index has them.
  assert.equal(s.dirty.includes("projects") && s.indexWork.length === 0, false);
});

test("deleting an indexed table's row queues it, and says so once Undo can bring it back", () => {
  const key = indexedStart().active;
  const s = run(indexedStart(), { type: "deleteRow", rowId: "4csppbyqkcmq3kf4y7zbxeeumg" });
  assert.equal(s.asking, null);
  assert.deepEqual(s.indexWork.map(({ kind, rowId }) => [kind, rowId]), [["remove", "4csppbyqkcmq3kf4y7zbxeeumg"]]);
  assert.equal(undoToast(s), null);
  const made = run(s, { type: "indexed", key, count: 16, done: 1, back: { 1: { kind: "restore", rowId: "4csppbyqkcmq3kf4y7zbxeeumg", row: { id: "4csppbyqkcmq3kf4y7zbxeeumg" }, at: 3 } } });
  assert.equal(undoToast(made)!.label, "Row deleted");
  assert.equal(run(made, undoToast(made)!.undo).indexWork.at(-1)!.kind, "restore");
});

test("once the app has made them, the edits leave the queue and the table is to be written", () => {
  const edited = run(indexedStart(), { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" }, { type: "addRow", id: "p-new" });
  const during = run(edited, { type: "addRow", id: "later" });
  const s = run(during, { type: "indexed", key: "projects/projects", count: 18, done: 2 });
  assert.deepEqual(s.indexWork.map((w) => w.rowId), ["later"]);
  assert.deepEqual(s.tables["projects/projects"]!.indexed, { count: 18, version: 1 });
  assert.ok(s.dirty.includes("projects"));
  // A build's count is news to the views, and nothing to write.
  const built = run(indexedStart(), { type: "indexed", key: "projects/projects", count: 17 });
  assert.deepEqual(built.dirty, []);
  assert.equal(built.tables["projects/projects"]!.indexed!.version, 1);
});

test("an indexed table's summary counts what the index holds, and says its rows weren't checked", () => {
  const s = indexedStart();
  assert.equal(derive(s).summary.count, "17 of 17 rows");
  assert.equal(derive(s).summary.validity, "not checked");
  const searching = run(s, { type: "search", text: "x" });
  assert.equal(derive(searching, { indexedShown: { count: 3, inView: 12 } }).summary.count, "3 of 12 matching");
  assert.deepEqual(derive(s).shown.rows, []);
});

test("an indexed table's rows checked: said while checking, then its problems; an edit landing leaves the check as from before it", () => {
  const key = "projects/projects";
  const s = indexedStart();
  const table = s.tables[key]!;
  const checking = run(s, { type: "checked", key, checked: "checking" });
  assert.equal(derive(checking).summary.validity, "checking");
  // Not known yet: drawn as the row count is, not green.
  assert.equal(derive(checking).summary.standing, "unchecked");
  const check: IndexCheck = { rules: 1, stamp: checkStamp(table), rows: 17, total: 0, counts: {}, found: [], lines: [] };
  const checked = run(checking, { type: "checked", key, checked: check });
  assert.equal(derive(checked).summary.validity, "schema valid");
  assert.equal(derive(checked).summary.standing, "valid");
  // Its errors counted as the rows are, with the same formatter.
  const many = run(checking, { type: "checked", key, checked: { ...check, total: 1_330_274, counts: { "value.maximum": 1_330_274 } } });
  assert.equal(derive(many).summary.validity, `${(1_330_274).toLocaleString()} validation errors`);
  assert.equal(derive(many).summary.standing, "invalid");
  // A build's count (or a fill's) keeps it as it is.
  assert.deepEqual(run(checked, { type: "indexed", key, count: 17 }).tables[key]!.indexed!.checked, check);
  // An edit landing: from before it.
  const edited = run(checked, { type: "indexed", key, count: 17, done: 1 });
  assert.equal(derive(edited).summary.validity, "not checked since edited");
  assert.equal(derive(edited).summary.standing, "unchecked");
  // None to go by: not checked.
  assert.equal(derive(run(checked, { type: "checked", key, checked: null })).summary.validity, "not checked");
});

// Undo and redo

const titleOf = (s: AppState, rowId: string) => s.tables["crm/deals"]!.rows.find((r) => r.id === rowId)?.title;

test("undo puts the table back as it was before its last edit, and redo makes the edit again", () => {
  const before = run(start(), { type: "showTable", key: "crm/deals" });
  const was = titleOf(before, "jddy8scd44w9r1kqur3j4meoii");
  assert.equal(derive(before).canUndo, false);
  const edited = run(before, { type: "updateRow", rowId: "jddy8scd44w9r1kqur3j4meoii", field: "title", value: "Renamed" }, { type: "addRow", id: "dl-new" });
  assert.equal(derive(edited).canUndo, true);
  assert.equal(derive(edited).canRedo, false);

  const once = run(edited, { type: "undo" });
  assert.equal(rowIds(once).includes("dl-new"), false);
  assert.equal(titleOf(once, "jddy8scd44w9r1kqur3j4meoii"), "Renamed");
  const twice = run(once, { type: "undo" });
  assert.equal(titleOf(twice, "jddy8scd44w9r1kqur3j4meoii"), was);
  assert.equal(twice.tables["crm/deals"], before.tables["crm/deals"]);
  assert.equal(derive(twice).canUndo, false);
  assert.equal(tableApp(twice, { type: "undo" }), twice);

  const again = run(twice, { type: "redo" }, { type: "redo" });
  assert.equal(again.tables["crm/deals"], edited.tables["crm/deals"]);
  assert.equal(derive(again).canRedo, false);
  assert.equal(tableApp(again, { type: "redo" }), again);
});

test("undo: the commands say whether there's anything to undo or redo", () => {
  const command = (s: AppState, id: string) => derive(s).commands.find((c) => c.id === id)!;
  const edited = run(start(), { type: "addRow", id: "r-new" });
  assert.equal(command(start(), "undo").enabled, false);
  assert.equal(command(edited, "undo").enabled, true);
  assert.equal(command(edited, "redo").enabled, false);
  assert.equal(command(run(edited, { type: "undo" }), "redo").enabled, true);
});

test("undo: a table put back is to be written again", () => {
  const edited = run(start(), { type: "addRow", id: "r-new" });
  const written = run(edited, { type: "written", bundles: ["projects"], tables: edited.tables });
  assert.deepEqual(written.dirty, []);
  assert.deepEqual(run(written, { type: "undo" }).dirty, ["projects"]);
});

test("undo: a new edit after an undo leaves nothing to redo", () => {
  const s = run(start(), { type: "addRow", id: "a" }, { type: "undo" }, { type: "addRow", id: "b" });
  assert.equal(derive(s).canRedo, false);
  assert.equal(rowIds(run(s, { type: "undo" })).includes("b"), false);
});

test("undo: each table has its own steps, and it's the table on screen that goes back", () => {
  const s = run(
    start(),
    { type: "addRow", id: "p-new" },
    { type: "showTable", key: "crm/deals" },
    { type: "addRow", id: "dl-new" },
    { type: "undo" },
  );
  assert.equal(rowIds(s, "crm/deals").includes("dl-new"), false);
  assert.equal(rowIds(s, "projects/projects").includes("p-new"), true);
  assert.equal(derive(s).canUndo, false);
  const back = run(s, { type: "showTable", key: "projects/projects" });
  assert.equal(derive(back).canUndo, true);
  assert.equal(rowIds(run(back, { type: "undo" })).includes("p-new"), false);
});

test("undo: fields, views and a deleted row come back", () => {
  const before = start();
  const view = viewOf(before);
  const s = run(
    before,
    { type: "addField", field: { name: "extra", type: "string" } },
    { type: "updateView", patch: { title: "Renamed view" } },
    { type: "deleteRow", rowId: rowIds(before)[0]! },
  );
  assert.equal(rowIds(s).length, rowIds(before).length - 1);
  const row = run(s, { type: "undo" });
  assert.deepEqual(rowIds(row), rowIds(before));
  const title = run(row, { type: "undo" });
  assert.equal(title.tables[before.active]!.views.find((v) => v.id === view)!.title, before.tables[before.active]!.views.find((v) => v.id === view)!.title);
  assert.equal(title.tables[before.active]!.schema.fields.at(-1)!.name, "extra");
  assert.equal(run(title, { type: "undo" }).tables[before.active], before.tables[before.active]);
});

test("undo: where you are isn't an edit, and stays", () => {
  const s = run(start(), { type: "addRow", id: "r-new" }, { type: "search", text: "x" }, { type: "undo" });
  assert.equal(s.search, "x");
  assert.equal(tableApp(run(start(), { type: "search", text: "x" }), { type: "undo" }).search, "x");
  assert.equal(derive(run(start(), { type: "search", text: "x" })).canUndo, false);
});

test("undo: a page typed in goes back whole, and one opened again is its own step", () => {
  const before = run(start(), { type: "showTable", key: "crm/deals" }, { type: "openPage", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h" });
  const was = before.tables["crm/deals"]!.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"];
  const typed = run(before, { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "a" }, { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "ab" });
  assert.equal(typed.undo["crm/deals"]!.past.length, 1);
  assert.equal(run(typed, { type: "undo" }).tables["crm/deals"]!.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"], was);

  const later = run(typed, { type: "openPage", rowId: null }, { type: "openPage", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h" }, { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "abc" });
  assert.equal(later.undo["crm/deals"]!.past.length, 2);
  assert.equal(run(later, { type: "undo" }).tables["crm/deals"]!.bodies?.["neh69ghtrhcnhgnbbzqnfwjb4h"], "ab");
  // Another row's page between two saves of this one is its own step too.
  const other = run(typed, { type: "updateBody", rowId: "jddy8scd44w9r1kqur3j4meoii", content: "x" }, { type: "updateBody", rowId: "neh69ghtrhcnhgnbbzqnfwjb4h", content: "abc" });
  assert.equal(other.undo["crm/deals"]!.past.length, 3);
});

test("undo: a page open on a row that undo takes away closes", () => {
  const s = run(start(), { type: "addRow", id: "r-new" }, { type: "openPage", rowId: "r-new" });
  assert.equal(s.openPage, "r-new");
  assert.equal(run(s, { type: "undo" }).openPage, null);
});

test("undo: a table keeps its last hundred steps", () => {
  let s = start();
  for (let i = 0; i < 130; i++) s = tableApp(s, { type: "addRow", id: `n${i}` });
  assert.equal(s.undo[s.active]!.past.length, 100);
  for (let i = 0; i < 130; i++) s = tableApp(s, { type: "undo" });
  assert.deepEqual(rowIds(s).filter((id) => id.startsWith("n")).length, 30);
});

test("undo: nothing is undone on the Files side, where no table is on screen", () => {
  const s = run(start(), { type: "addRow", id: "r-new" }, { type: "setFilesSide", files: true });
  assert.equal(derive(s).canUndo, false);
  assert.equal(tableApp(s, { type: "undo" }), s);
});

test("undo: a reset, a file opened over a table, and a table read again let its steps go", () => {
  const edited = run(start(), { type: "addRow", id: "r-new" });
  const key = edited.active;
  assert.deepEqual(run(edited, { type: "reset", fresh: examples() }, { type: "answer", response: "reset" }).undo, {});
  assert.equal(run(edited, { type: "opened", library: examples() }).undo[key], undefined);
  assert.equal(run(edited, { type: "reloaded", key, table: edited.tables[key]! }).undo[key], undefined);
  // Why it's held in memory is said in its summary, not as an alert; read again with an index, it's gone.
  const held = run(edited, { type: "reloaded", key, table: edited.tables[key]!, held: "too big to index" });
  assert.equal(held.held?.[key], "too big to index");
  assert.equal(run(held, { type: "reloaded", key, table: edited.tables[key]! }).held?.[key], undefined);
  // A table whose rows have just gone to the index: the steps listed them as they were here.
  assert.equal(run(edited, { type: "indexed", key, count: 18 }).undo[key], undefined);
});

const workOf = (s: AppState) => s.indexWork.map(({ n: _, key: __, ...edit }) => edit);

test("undo on an indexed table: its views go back here, and nothing is asked of the index", () => {
  const before = indexedStart();
  const key = before.active;
  const view = viewOf(before);
  const titleNow = (s: AppState) => s.tables[key]!.views.find((v) => v.id === view)!.title;
  const s = run(before, { type: "updateView", patch: { title: "Renamed view" } });
  const undone = run(s, { type: "undo" });
  assert.equal(titleNow(undone), titleNow(before));
  assert.deepEqual(undone.tables[key]!.indexed, s.tables[key]!.indexed);
  assert.deepEqual(undone.indexWork, []);
  assert.equal(titleNow(run(undone, { type: "redo" })), "Renamed view");
});

test("undo on an indexed table: a cell goes back to what the index said it held, once it has said", () => {
  const key = indexedStart().active;
  const edited = run(indexedStart(), { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" });
  assert.equal(derive(edited).canUndo, true);
  // The app hasn't made the edit yet, so what undoes it isn't known: nothing happens.
  assert.equal(tableApp(edited, { type: "undo" }), edited);

  const made = run(edited, { type: "indexed", key, count: 17, done: 1, back: { 1: { kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Was" } } });
  const undone = run(made, { type: "undo" });
  assert.deepEqual(workOf(undone), [{ kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Was" }]);
  assert.equal(derive(undone).canUndo, false);
  assert.equal(derive(undone).canRedo, true);
  // The undo is an edit like any other to the app, and is not itself a step.
  const heard = run(undone, { type: "indexed", key, count: 17, done: 1, back: { 1: { kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" } } });
  assert.equal(derive(heard).canUndo, false);
  const redone = run(heard, { type: "redo" });
  assert.deepEqual(workOf(redone), [{ kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" }]);
  assert.equal(derive(redone).canUndo, true);
  assert.equal(derive(redone).canRedo, false);
});

test("undo on an indexed table: a row added is removed, and a row removed comes back where it was with its page", () => {
  const key = indexedStart().active;
  const added = run(indexedStart(), { type: "addRow", id: "p-new" });
  assert.deepEqual(workOf(run(added, { type: "undo" })).at(-1), { kind: "remove", rowId: "p-new" });

  const paged = run(indexedStart(), { type: "updateBody", rowId: "4csppbyqkcmq3kf4y7zbxeeumg", content: "# Its page" }, { type: "indexed", key, count: 17, done: 1 });
  const removed = run(paged, { type: "deleteRow", rowId: "4csppbyqkcmq3kf4y7zbxeeumg" });
  assert.equal(removed.tables[key]!.bodies?.["4csppbyqkcmq3kf4y7zbxeeumg"], undefined);
  const row = { id: "4csppbyqkcmq3kf4y7zbxeeumg", name: "Third" };
  // The queue was empty, so the count starts again: the removal is the first edit in it.
  const made = run(removed, { type: "indexed", key, count: 16, done: 1, back: { 1: { kind: "restore", rowId: "4csppbyqkcmq3kf4y7zbxeeumg", row, at: 3 } } });
  const undone = run(made, { type: "undo" });
  assert.deepEqual(workOf(undone), [{ kind: "restore", rowId: "4csppbyqkcmq3kf4y7zbxeeumg", row, at: 3, content: "# Its page" }]);
  assert.equal(undone.tables[key]!.bodies?.["4csppbyqkcmq3kf4y7zbxeeumg"], "# Its page");
  const redone = run(undone, { type: "indexed", key, count: 17, done: 1 }, { type: "redo" });
  assert.deepEqual(workOf(redone), [{ kind: "remove", rowId: "4csppbyqkcmq3kf4y7zbxeeumg" }]);
  assert.equal(redone.tables[key]!.bodies?.["4csppbyqkcmq3kf4y7zbxeeumg"], undefined);
});

test("undo on an indexed table: a page typed in goes back whole, here and in the index", () => {
  const key = indexedStart().active;
  const typed = run(
    indexedStart(),
    { type: "updateBody", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "a" },
    { type: "updateBody", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "ab" },
    { type: "indexed", key, count: 17, done: 2 },
  );
  assert.equal(typed.undo[key]!.past.length, 1);
  const undone = run(typed, { type: "undo" });
  assert.equal(undone.tables[key]!.bodies?.["xsdxifzn73ohismzm8q5uri8fe"], undefined);
  assert.deepEqual(workOf(undone), [{ kind: "body", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "" }]);
  assert.ok(undone.dirty.includes("projects"));
  const redone = run(undone, { type: "redo" });
  assert.equal(redone.tables[key]!.bodies?.["xsdxifzn73ohismzm8q5uri8fe"], "ab");
  assert.deepEqual(workOf(redone).at(-1), { kind: "body", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "ab" });
});

test("undo on an indexed table: an edit that changed nothing, or failed, leaves no step", () => {
  const key = indexedStart().active;
  const s = run(
    indexedStart(),
    { type: "updateRow", rowId: "nobody", field: "name", value: "A" },
    { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "B" },
    { type: "updateRow", rowId: "1h38m5st7rwanz3hyjb6dy8igr", field: "name", value: "C" },
    // The second was made; the first found no row; the third is still to make.
    { type: "indexed", key, count: 17, done: 2, back: { 2: { kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Was" } } },
  );
  assert.deepEqual(s.undo[key]!.past.map((step) => ("rows" in step ? [step.rows.n, step.rows.back?.kind ?? null] : null)), [[2, "cell"], [3, null]]);
});

test("undo on an indexed table: edits to its views and its rows go back in the order they were made", () => {
  const before = indexedStart();
  const key = before.active;
  const view = viewOf(before);
  const titleNow = (s: AppState) => s.tables[key]!.views.find((v) => v.id === view)!.title;
  const s = run(
    before,
    { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "A" },
    { type: "indexed", key, count: 17, done: 1, back: { 1: { kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Was" } } },
    { type: "updateView", patch: { title: "Renamed view" } },
  );
  const once = run(s, { type: "undo" });
  assert.equal(titleNow(once), titleNow(before));
  assert.deepEqual(once.indexWork, []);
  assert.deepEqual(workOf(run(once, { type: "undo" })), [{ kind: "cell", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "name", value: "Was" }]);
});

test("undo on an indexed table: a change to its fields is a step, and earlier steps are kept (#562)", () => {
  const key = indexedStart().active;
  const s = run(indexedStart(), { type: "updateView", patch: { title: "Renamed view" } }, { type: "addField", field: { name: "extra", type: "string" } });
  assert.equal(s.undo[key]?.past.length, 2);
  assert.equal(derive(s).undoName, "Add Field");
  // Undone in turn: the field goes, then the view's title.
  const once = run(s, { type: "undo" });
  assert.equal(once.tables[key]!.schema.fields.some((f) => f.name === "extra"), false);
  assert.equal(derive(once).undoName, "Rename View");
});

test("undo says what it would take back: the step's name, and the commands' labels", () => {
  const label = (s: AppState, id: string) => derive(s).commands.find((c) => c.id === id)!.label;
  const before = run(start(), { type: "showTable", key: "crm/deals" });
  assert.equal(derive(before).undoName, null);
  assert.equal(label(before, "undo"), "Undo");
  assert.equal(label(before, "redo"), "Redo");

  const title = before.tables["crm/deals"]!.schema.fields.find((f) => f.name === "title")!.title ?? "Title";
  const edited = run(before, { type: "updateRow", rowId: "jddy8scd44w9r1kqur3j4meoii", field: "title", value: "Renamed" }, { type: "addRow", id: "dl-new" });
  assert.equal(derive(edited).undoName, "Add Row");
  assert.equal(label(edited, "undo"), "Undo Add Row");
  const once = run(edited, { type: "undo" });
  assert.equal(label(once, "undo"), `Undo Edit ${title}`);
  assert.equal(derive(once).redoName, "Add Row");
  assert.equal(label(once, "redo"), "Redo Add Row");
  // On the Files side there's no table to act on, and the labels are plain.
  assert.equal(label(run(once, { type: "setFilesSide", files: true }), "undo"), "Undo");
});

test("a card dropped on a board is one step: undo puts back its column and the view's order together", () => {
  const before = run(start(), { type: "showView", key: "crm/deals", viewId: "6wfiqak18zfgo" });
  const [first, ...rest] = rowIds(before);
  const stage = (s: AppState) => s.tables["crm/deals"]!.rows.find((r) => r.id === first)!.stage;
  const order = (s: AppState) => s.tables["crm/deals"]!.views.find((v) => v.id === viewOf(s))!.order;
  const was = { stage: stage(before), order: order(before) };
  assert.notEqual(was.stage, "won");

  const moved = run(before, { type: "moveCard", rowId: first!, to: { field: "stage", value: "won" }, order: [...rest, first!] });
  assert.equal(derive(moved).undoName, "Move Card");
  assert.deepEqual({ stage: stage(moved), order: order(moved) }, { stage: "won", order: [...rest, first] });
  const back = run(moved, { type: "undo" });
  assert.deepEqual({ stage: stage(back), order: order(back) }, was);
  assert.equal(derive(back).undoName, null);
  assert.equal(derive(back).redoName, "Move Card");
  const again = run(back, { type: "redo" });
  assert.deepEqual({ stage: stage(again), order: order(again) }, { stage: "won", order: [...rest, first] });

  // Within its column only its place changes, and it's called the same.
  const within = run(before, { type: "moveCard", rowId: first!, to: null, order: [...rest, first!] });
  assert.equal(stage(within), was.stage);
  assert.equal(derive(within).undoName, "Move Card");
});

test("undo names: each kind of edit has its own", () => {
  const named = (...actions: AppAction[]) => derive(run(start(), ...actions)).undoName;
  const first = rowIds(start())[0]!;
  assert.equal(named({ type: "deleteRow", rowId: first }), "Delete Row");
  assert.equal(named({ type: "updateBody", rowId: first, content: "# Page" }), "Edit Page");
  assert.equal(named({ type: "addField", field: { name: "extra", type: "string" } }), "Add Field");
  assert.equal(named({ type: "addField", field: { name: "extra", type: "string" } }, { type: "updateField", name: "extra", patch: { title: "Extra" } }), "Rename Field");
  assert.equal(named({ type: "addField", field: { name: "extra", type: "string" } }, { type: "updateField", name: "extra", patch: { type: "number" } }), "Change Field");
  assert.equal(named({ type: "addField", field: { name: "extra", type: "string" } }, { type: "moveField", name: "extra", delta: -1 }), "Move Field");
  assert.equal(named({ type: "updateView", patch: { title: "Renamed view" } }), "Rename View");
  assert.equal(named({ type: "updateView", patch: { sort: [] } }), "Change View");
  assert.equal(named({ type: "addView", id: "v-new" }), "Add View");
});

test("undo names on an indexed table: its rows' edits are named as any are", () => {
  const key = indexedStart().active;
  const field = indexedStart().tables[key]!.schema.fields[0]!;
  const cell = run(indexedStart(), { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: field.name, value: "A" });
  assert.equal(field.title, undefined);
  assert.equal(derive(cell).undoName, `Edit ${field.name[0]!.toUpperCase()}${field.name.slice(1)}`);
  // A field with no title is called by its key, as a menu writes a name.
  assert.equal(derive(run(indexedStart(), { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: "close_date", value: "A" })).undoName, "Edit Close Date");
  const titled = run(indexedStart(), { type: "updateField", name: field.name, patch: { title: "the name" } }, { type: "updateRow", rowId: "xsdxifzn73ohismzm8q5uri8fe", field: field.name, value: "A" });
  assert.equal(derive(titled).undoName, "Edit the name");
  assert.equal(derive(run(indexedStart(), { type: "addRow", id: "p-new" })).undoName, "Add Row");
  assert.equal(derive(run(indexedStart(), { type: "updateBody", rowId: "xsdxifzn73ohismzm8q5uri8fe", content: "a" })).undoName, "Edit Page");
  const removed = run(indexedStart(), { type: "deleteRow", rowId: "4csppbyqkcmq3kf4y7zbxeeumg" });
  assert.equal(derive(removed).undoName, "Delete Row");
  const heard = run(removed, { type: "indexed", key, count: 16, done: 1, back: { 1: { kind: "restore", rowId: "4csppbyqkcmq3kf4y7zbxeeumg", row: { id: "4csppbyqkcmq3kf4y7zbxeeumg" }, at: 3 } } });
  assert.equal(derive(run(heard, { type: "undo" })).redoName, "Delete Row");
});

test("undo on an indexed table: a change of fields is a step, and a field deleted comes back said to be restored (#562)", () => {
  const before = indexedStart();
  const key = before.active;
  const fields = (s: AppState) => s.tables[key]!.schema.fields.map((f) => f.name);
  const gone = fields(before)[1]!;
  const deleted = run(before, { type: "deleteField", name: gone });
  assert.equal(fields(deleted).includes(gone), false);
  assert.equal(derive(deleted).canUndo, true, "a step to undo");
  // Undone: the field is back where it was, and the index is to restore its values.
  const undone = run(deleted, { type: "undo" });
  assert.deepEqual(fields(undone), fields(before));
  assert.deepEqual(undone.tables[key]!.indexed?.restore, [gone]);
  assert.equal(undone.tables[key]!.rows.length, 0, "rows stay in the index");
  // Said until the index has changed: an edit's count doesn't clear it.
  assert.deepEqual(run(undone, { type: "indexed", key, count: 17 }).tables[key]!.indexed?.restore, [gone]);
  // Redone: gone again, nothing to restore.
  const redone = run(undone, { type: "redo" });
  assert.equal(fields(redone).includes(gone), false);
  assert.equal(redone.tables[key]!.indexed?.restore, undefined);
  // A later change of fields clears it: a field added then is new.
  const later = run(undone, { type: "addField", field: { name: "extra", type: "string" } });
  assert.equal(later.tables[key]!.indexed?.restore, undefined);
});

test("a single file opened is said to be one: Export as a Single File is off for it, on for a folder, and closing it forgets it", () => {
  const { tables, bundles } = examples();
  const s = initialAppState({ tables, bundles });
  const exportOn = (state: AppState) => derive(state).commands.find((c) => c.id === "export-file")!.enabled;
  assert.equal(exportOn(s), true);
  const one = { tables: { "sent/tasks": { ...tables["projects/tasks"]! } }, bundles: { sent: bundles.projects! }, paths: { sent: "/cache/x/sent.table" }, problems: {}, singleFiles: { sent: "/docs/sent.table" } };
  const opened = run(s, { type: "opened", library: one });
  assert.equal(opened.active.startsWith("sent/"), true);
  assert.deepEqual(opened.singleFiles, { sent: "/docs/sent.table" });
  assert.equal(exportOn(opened), false);
  // Another table, from a folder: on again.
  assert.equal(exportOn(run(opened, { type: "showTable", key: "projects/tasks" })), true);
  // Closed: forgotten.
  const closed = run(opened, { type: "close", bundle: "sent" }, { type: "answer", response: "close" });
  assert.deepEqual(closed.singleFiles, {});
});

// Opened without its rows (a reader's rows: "later")

test("a table opened without its rows can't be edited until they're read; then it has them, as the reader read them", () => {
  const s0 = start();
  const key = s0.active;
  const table = s0.tables[key]!;
  const loading = { ...s0, tables: { ...s0.tables, [key]: { ...table, rows: [], loading: { estimate: table.rows.length } } } };
  assert.equal(isEditable(loading.tables[key]), false);
  // An edit asked meanwhile changes nothing: not its fields, not its views.
  const asked = run(loading, { type: "addField", field: { name: "extra", type: "string" } }, { type: "updateView", patch: { name: "Renamed" } });
  assert.equal(asked.tables[key], loading.tables[key]);
  assert.equal(asked.undo[key], undefined);
  const read = run(loading, { type: "rowsRead", key, rows: table.rows, rowFiles: [{ name: "0001.ndjson", ids: table.rows.map((r) => r.id) }], unread: [], diagnostics: [] });
  assert.equal(read.tables[key]!.loading, undefined);
  assert.deepEqual(read.tables[key]!.rows, table.rows);
  assert.deepEqual(read.tables[key]!.rowFiles, [{ name: "0001.ndjson", ids: table.rows.map((r) => r.id) }]);
  assert.equal(isEditable(read.tables[key]), true);
  // Now an edit is made, and reading its rows again changes nothing.
  assert.ok(run(read, { type: "addField", field: { name: "extra", type: "string" } }).tables[key]!.schema.fields.some((f) => f.name === "extra"));
  assert.equal(run(read, { type: "rowsRead", key, rows: [], rowFiles: [], unread: [], diagnostics: [] }), read);
  // A table whose rows are being read into its index can't be edited yet either.
  assert.equal(isEditable(read.tables[key], true), false);
  assert.equal(isEditable(undefined), false);
});

test("fixes chosen together are one edit, undone at once, named as chosen", () => {
  const before = run(start(), { type: "showTable", key: "crm/deals" });
  const id = "jddy8scd44w9r1kqur3j4meoii";
  const fixed = run(before, {
    type: "applyFixes",
    name: "Make It 0",
    fixes: [
      { kind: "set-value", row: id, field: "title", value: "Fixed", label: "Make it Fixed", changesSchema: false },
      { kind: "clear-value", row: "dl-none", field: "title", label: "Clear it", changesSchema: false },
    ],
  });
  assert.equal(titleOf(fixed, id), "Fixed");
  assert.equal(derive(fixed).undoName, "Make It 0");
  assert.equal(fixed.dirty.includes("crm"), true);
  const undone = run(fixed, { type: "undo" });
  assert.equal(undone.tables["crm/deals"], before.tables["crm/deals"]);
});

// Whole tables that come or go while a file is open: taken in place, never by reading it again

test("a table added to an open file by another device is held at once, and the one on screen stays", () => {
  const s = start();
  const before = s.active;
  const content = { ...s.tables["crm/deals"]! } as unknown as Record<string, unknown>;
  delete content["path"];
  const next = run(s, { type: "changesApplied", bundle: "crm", changes: [{ op: "table-add", table: "leads", content } as never] });
  assert.ok(next.tables["crm/leads"], "the new table is held");
  assert.deepEqual(next.tables["crm/leads"]!.rows.map((r) => r.id), s.tables["crm/deals"]!.rows.map((r) => r.id));
  assert.equal(next.active, before);
});

test("a table removed while it's on screen leaves, and another of the same file is shown, with no page open", () => {
  const s = run(start(), { type: "showTable", key: "crm/deals" } as never);
  assert.equal(s.active, "crm/deals");
  const next = run(s, { type: "changesApplied", bundle: "crm", changes: [{ op: "table-remove", table: "deals" }] });
  assert.equal(next.tables["crm/deals"], undefined);
  assert.equal(next.active.startsWith("crm/"), true, `shows another of crm's tables, not ${next.active}`);
  assert.ok(next.tables[next.active]);
  assert.equal(next.openPage, null);
  assert.equal(next.viewIds["crm/deals"], undefined);
});

test("a view nobody has named takes its table's name when it becomes a form; a named one keeps its own", () => {
  const made = run(start(), { type: "addView", id: "new-1" }, { type: "updateView", patch: { layout: "form", fields: ["title"] } });
  const table = made.tables[made.active]!;
  const view = table.views.find((v) => v.id === "new-1")!;
  assert.equal(view.name, table.meta?.title);
  assert.notEqual(view.name, "New view");
  const named = run(start(), { type: "addView", id: "new-1" }, { type: "updateView", patch: { name: "Sign up" } }, { type: "updateView", patch: { layout: "form", fields: ["title"] } });
  assert.equal(named.tables[named.active]!.views.find((v) => v.id === "new-1")!.name, "Sign up");
});

test("a column added from a form is asked by it, in one step to undo, though the form listed nothing", () => {
  const form = run(start(), { type: "addView", id: "new-1" }, { type: "updateView", patch: { layout: "form" } });
  const added = run(form, { type: "addField", field: { name: "company", type: "string" } });
  assert.deepEqual(added.tables[added.active]!.views.find((v) => v.id === "new-1")!.fields, ["company"]);
  const undone = run(added, { type: "undo" });
  assert.equal(undone.tables[undone.active]!.schema.fields.some((f) => f.name === "company"), false);
  assert.equal(undone.tables[undone.active]!.views.find((v) => v.id === "new-1")!.fields, undefined);
});

test("choosing a layout whose column the table hasn't adds it, and one undo takes back both", () => {
  const made = run(start(), { type: "showTable", key: "charts/sales" }, { type: "addView", id: "new-1" });
  const table = made.tables[made.active]!;
  const plain = { ...table, schema: { ...table.schema, fields: table.schema.fields.filter((f) => f.type !== "date" && f.type !== "datetime") } };
  const without: AppState = { ...made, tables: { ...made.tables, [made.active]: plain } };
  const changed = run(without, { type: "updateView", patch: { layout: "calendar", calendar_field: "date" } });
  const now = changed.tables[changed.active]!;
  assert.equal(now.schema.fields.find((f) => f.name === "date")?.type, "date");
  assert.equal(now.views.find((v) => v.id === "new-1")!.calendar_field, "date");
  const undone = run(changed, { type: "undo" }).tables[changed.active]!;
  assert.equal(undone.schema.fields.some((f) => f.name === "date"), false);
  assert.equal(undone.views.find((v) => v.id === "new-1")!.layout, "table");
});

test("a new table's first view becomes a form named from the table, though it's called All", () => {
  const made = withNewFile({}, {}, "Sign ups");
  const table = made.tables[made.key]!;
  const view = table.views[0]!;
  assert.equal(view.name, "All");
  assert.equal(namedForLayout(view, table, "sign-ups", { layout: "form" }).name, "Sign ups");
  // "All" beside other views was someone's own choice of name.
  assert.equal(namedForLayout(view, { ...table, views: [view, { ...view, id: "two" }] }, "sign-ups", { layout: "form" }).name, undefined);
});

test("a row added with what's in it is one step to undo", () => {
  const before = start();
  const rows = before.tables[before.active]!.rows.length;
  const added = run(before, { type: "addRow", id: "new-row", values: { title: "Party" } });
  assert.equal(added.tables[added.active]!.rows.find((r) => r.id === "new-row")!.title, "Party");
  assert.equal(run(added, { type: "undo" }).tables[added.active]!.rows.length, rows);
});

test("a new table's one view made something else is called that", () => {
  const made = withNewFile({}, {}, "Events");
  const table = made.tables[made.key]!;
  const view = table.views[0]!;
  assert.equal(namedForLayout(view, table, "events", { layout: "calendar" }).name, "Calendar");
  assert.equal(namedForLayout(view, table, "events", { layout: "board" }).name, "Board");
  assert.equal(namedForLayout(view, table, "events", { layout: "gallery" }).name, "Gallery");
  assert.equal(namedForLayout({ ...view, name: "Mine" }, table, "events", { layout: "board" }).name, undefined);
});

// A file's tables

test("a table made in a file is shown, last in the file's order, and the file is to write", () => {
  const made = run(start(), { type: "create", making: { kind: "table", bundle: "crm" }, name: " Testers " });
  assert.equal(made.naming, null, "named already");
  assert.equal(made.active, "crm/testers");
  assert.equal(made.tables["crm/testers"]!.meta.title, "Testers");
  assert.equal(made.bundles["crm"]!.tables!.at(-1), "testers");
  assert.deepEqual(made.dirty, ["crm"]);
});

test("renaming a table changes its title, never its key, and is undone", () => {
  const s = start({ start: "crm.table/tables/deals" });
  const before = s.tables[s.active]!.meta.title;
  const asked = run(s, { type: "renameTable" });
  assert.equal(asked.asking?.kind === "name" && asked.asking.prompt.value, before);
  const renamed = run(asked, { type: "answer", response: "create", text: "Sales" });
  assert.equal(renamed.active, s.active);
  assert.equal(renamed.tables[s.active]!.meta.title, "Sales");
  assert.equal(run(renamed, { type: "undo" }).tables[s.active]!.meta.title, before);
  assert.equal(run(asked, { type: "answer", response: "create", text: "  " }).tables, asked.tables);
});

test("deleting a table asks, shows the next, and undo puts it back whole; redo deletes it again", () => {
  const made = run(start(), { type: "create", making: { kind: "table", bundle: "crm" }, name: "Testers" });
  const key = made.active;
  const added = run(made, { type: "addView", id: "aaaaaaaaaaaay" });
  const asked = run(added, { type: "deleteTable" });
  assert.equal(asked.asking?.kind === "confirm" && asked.asking.confirm.body, "The table is removed from the file.");
  assert.equal(run(asked, { type: "answer", response: "cancel" }).tables[key], added.tables[key]);
  const gone = run(asked, { type: "answer", response: "delete" });
  assert.equal(gone.tables[key], undefined);
  assert.notEqual(gone.active, key);
  assert.ok(gone.active.startsWith("crm/"));
  assert.deepEqual(gone.dirty, ["crm"]);
  const back = run(gone, { type: "undo" });
  assert.equal(back.tables[key], added.tables[key]);
  assert.equal(back.active, gone.active);
  const again = run(back, { type: "redo" });
  assert.equal(again.tables[key], undefined);
  assert.equal(run(again, { type: "undo" }).tables[key], added.tables[key]);
});

test("a file's only table can't be deleted; one with files attached says it can't be undone", () => {
  const only = run(start(), { type: "create", making: { kind: "file" }, name: "Alone" });
  assert.equal(run(only, { type: "deleteTable" }).asking, null);
  const made = run(start(), { type: "create", making: { kind: "table", bundle: "crm" }, name: "Files" });
  const t = made.tables[made.active]!;
  const held = { ...t, schema: { ...t.schema, fields: [...t.schema.fields, { name: "cv", type: "string" as const, attachment: true }] }, rows: [{ id: "r1", cv: "a.pdf" }] };
  const s: AppState = { ...made, tables: { ...made.tables, [made.active]: held } };
  const asked = run(s, { type: "deleteTable" });
  assert.equal(asked.asking?.kind === "confirm" && asked.asking.confirm.body, "The table, with its 1 row, is removed from the file. This can’t be undone.");
  const gone = run(asked, { type: "answer", response: "delete" });
  assert.equal(derive(gone).canUndo, false);
});

test("a form moved to another table asks there what it asked, under its own id, and leaves the answers it had", () => {
  const field = (id: string, name: string, type: "string" | "integer", more = {}) => ({ id, name, type, ...more });
  const base = run(start(), { type: "create", making: { kind: "file" }, name: "Survey" });
  const from = base.active;
  const form = { id: "ffffffffffffy", name: "Short", layout: "form" as const, fields: ["who", "score", "why"], form: { title: "Hello", questions: { who: { label: "Who?" }, why: { when: [{ field: "score", operator: "gt" as const, value: 3 }] } }, sections: [{ id: "s", text: "t", before: "score" }] } };
  const answers: ParsedTable = {
    ...base.tables[from]!,
    schema: { ...base.tables[from]!.schema, fields: [field("a", "who", "string", { constraints: { required: true, maxLength: 9 } }), field("b", "score", "integer"), field("c", "why", "string"), field("d", "notes", "string")] },
    rows: [{ id: "r1", who: "Ada", score: 5 }],
    views: [form],
  };
  const made = run({ ...base, tables: { ...base.tables, [from]: answers } }, { type: "create", making: { kind: "table", bundle: "survey" }, name: "Testers" });
  const to = made.active;
  // It has a "score" of its own, which is text, and a row.
  const other: ParsedTable = { ...made.tables[to]!, schema: { ...made.tables[to]!.schema, fields: [field("x", "title", "string"), field("y", "score", "string"), field("z", "why", "string")] }, rows: [{ id: "r2", title: "One" }] };
  const s = run({ ...made, tables: { ...made.tables, [to]: other } }, { type: "showTable", key: from });
  const moved = run(s, { type: "moveForm", to });
  assert.equal(moved.active, to);
  assert.equal(viewOf(moved), form.id);
  const there = moved.tables[to]!;
  assert.deepEqual(there.schema.fields.map((f) => [f.name, f.type]), [["title", "string"], ["score", "string"], ["why", "string"], ["who", "string"], ["score_2", "integer"]]);
  // Not required of the row it had: of the form's answers.
  assert.deepEqual(there.schema.fields.find((f) => f.name === "who")!.constraints, { maxLength: 9 });
  const view = there.views.at(-1)!;
  assert.deepEqual(view.fields, ["who", "score_2", "why"]);
  assert.deepEqual(view.form!.questions, { who: { label: "Who?", required: true }, why: { when: [{ field: "score_2", operator: "gt", value: 3 }] } });
  assert.equal(view.form!.sections![0]!.before, "score_2");
  assert.deepEqual(there.rows, other.rows);
  assert.deepEqual(moved.tables[from]!.rows, answers.rows);
  assert.deepEqual(moved.tables[from]!.views.map((v) => v.layout), ["table"]);
  const back = run(moved, { type: "undo" });
  assert.equal(back.tables[to], s.tables[to]);
  assert.equal(back.tables[from], s.tables[from]);
});

test("a form given a new table has its questions as all the columns there, and gives it its name", () => {
  const base = run(start(), { type: "create", making: { kind: "file" }, name: "Survey" }, { type: "startAs", layout: "form" });
  const id = viewOf(base);
  const moved = run(base, { type: "moveForm", to: null });
  assert.equal(moved.asking, null);
  // The form is called Survey, and so is the table it leaves.
  assert.equal(moved.tables[moved.active]!.meta.title, "Survey 2");
  assert.equal(viewOf(moved), id);
  const fields = moved.tables[moved.active]!.schema.fields.map((f) => f.name);
  assert.deepEqual(fields, moved.tables[moved.active]!.views.at(-1)!.fields);
  assert.ok(fields.length > 0);
  assert.equal(moved.tables[base.active]!.views[0]!.layout, "table");
  const back = run(moved, { type: "undo" });
  assert.equal(back.tables[base.active], base.tables[base.active]);
  assert.equal(back.tables[moved.active]!.schema.fields.length, 1);
});

test("showing all the rows a filter hides is this viewer's own, keeps their sort, and is put back", () => {
  const base = run(start(), { type: "create", making: { kind: "file" }, name: "Rows" });
  const t = base.tables[base.active]!;
  const view = { ...t.views[0]!, filter: [{ field: "title", operator: "eq" as const, value: "a" }] };
  const s: AppState = { ...base, tables: { ...base.tables, [base.active]: { ...t, rows: [{ id: "1", title: "a" }, { id: "2", title: "b" }], views: [view] } } };
  assert.equal(derive(s).shown.rows.length, 1);
  const all = run(s, { type: "showAllRows", on: true });
  assert.equal(derive(all).shown.rows.length, 2);
  assert.equal(all.tables, s.tables);
  assert.deepEqual(all.dirty, s.dirty);
  const sorted = run(all, { type: "arrange", patch: { sort: [{ field: "title", direction: "desc" }] } }, { type: "showAllRows", on: false });
  assert.equal(derive(sorted).shown.rows.length, 1);
  assert.deepEqual(derive(sorted).shown.view.sort, [{ field: "title", direction: "desc" }]);
  assert.equal(run(all, { type: "showAllRows", on: false }).arrangements[s.active], undefined);
  // What's said of it, and the way there and back. Nothing while searching.
  const sent: AppAction[] = [];
  const said = (at: AppState) => filteredRows(at, derive(at), (a) => sent.push(a));
  assert.deepEqual([said(s)?.text, said(s)?.action], ["1 of 2 rows · Filtered by title", "Show All"]);
  assert.deepEqual([said(all)?.text, said(all)?.action], ["All 2 rows", "Filter Again"]);
  said(s)!.toggle();
  said(all)!.toggle();
  assert.deepEqual(sent, [{ type: "showAllRows", on: true }, { type: "showAllRows", on: false }]);
  assert.equal(said(run(s, { type: "search", text: "a" })), undefined);
});

test("several of a row's columns changed at once are one edit, undone together", () => {
  const s = start({ start: "crm.table/tables/deals" });
  const id = rowIds(s)[0]!;
  const row = () => s.tables[s.active]!.rows[0]!;
  const [a, b] = Object.keys(row()).filter((k) => k !== "id");
  const next = run(s, { type: "editRow", rowId: id, values: { [a!]: "one", [b!]: undefined } });
  assert.equal(next.tables[next.active]!.rows[0]![a!], "one");
  assert.equal(next.tables[next.active]!.rows[0]![b!], undefined);
  assert.equal(derive(next).undoName, "Edit Row");
  assert.deepEqual(run(next, { type: "undo" }).tables[s.active]!.rows[0], row());
  assert.equal(run(s, { type: "editRow", rowId: "nobody", values: { [a!]: "x" } }).tables, s.tables);
});

test("a row just added stays last in a view that sorts or filters it away, until it's left", () => {
  const s = start();
  const key = s.active;
  const view = s.tables[key]!.views[0]!;
  const field = s.tables[key]!.schema.fields[0]!.name;
  const sifted = { ...view, layout: "table", filter: [{ field, operator: "not_empty" }], sort: [{ field, direction: "asc" }] } as typeof view;
  const arranged: AppState = { ...s, tables: { ...s.tables, [key]: { ...s.tables[key]!, views: [sifted, ...s.tables[key]!.views.slice(1)] } } };
  const before = derive(arranged).shown.rows.length;
  const added = run(arranged, { type: "addRow", id: "r-new" });
  assert.equal(derive(added).shown.rows.at(-1)!.id, "r-new");
  assert.equal(derive(added).shown.rows.length, before + 1);
  // Typed into, it sorts first: still where it was put, while it's the row being worked on.
  const typed = run(added, { type: "atRow", rowId: "r-new" }, { type: "updateRow", rowId: "r-new", field, value: "! first" });
  assert.equal(derive(typed).shown.rows.at(-1)!.id, "r-new");
  // Left, it goes where the view has it; left empty, the filter hides it.
  assert.notEqual(derive(run(typed, { type: "atRow" })).shown.rows.at(-1)!.id, "r-new");
  assert.equal(derive(run(added, { type: "atRow", rowId: "r-new" }, { type: "atRow", rowId: "other" })).shown.rows.length, before);
  // Undone, it's gone.
  assert.ok(!derive(run(added, { type: "undo" })).shown.rows.some((r) => r.id === "r-new"));
});
