import { test } from "node:test";
import assert from "node:assert/strict";

import { bundles, tables } from "@workspace.sh/table-fixtures";
import { fromBundle } from "./bundles.ts";
import { sheetShown, showView } from "./showView.ts";

// The fixtures, keyed `bundle/table` as an app holds them.
const held = Object.assign({}, ...Object.entries(bundles).map(([key, b]) => fromBundle(key, b)));
const view = (key: string, id: string) => held[key]!.views.find((v: { id: string }) => v.id === id)!;

test("a saved view's filter and sort decide the rows", () => {
  const shown = showView(held, "crm/companies", view("crm/companies", "puifj4tbwywzp"));
  assert.deepEqual(
    shown.rows.map((r) => r.name),
    ["Atlas Freight", "Tidal Energy", "Northwind Traders"],
  );
  assert.equal(shown.inView, 3);
});

test("a search narrows what the view shows, and says how many the view had", () => {
  const shown = showView(held, "crm/companies", view("crm/companies", "hnmryzi51j6jz"), { search: "freight" });
  assert.deepEqual(shown.rows.map((r) => r.name), ["Atlas Freight"]);
  assert.equal(shown.inView, tables["companies"]!.rows.length);
});

test("a viewer's own sort shows over the saved view, which stays as saved", () => {
  const saved = view("crm/companies", "hnmryzi51j6jz");
  const shown = showView(held, "crm/companies", saved, {
    arrangement: { sort: [{ field: "employees", direction: "asc" }] },
  });
  assert.equal(shown.rows[0]!.name, "Fern Studio");
  assert.equal(shown.view.sort?.[0]?.field, "employees");
  assert.equal(saved.sort, undefined);
});

test("a Sheet view numbers its rows in its saved order; another view has no grid", () => {
  const sheet = sheetShown(held, "household-budget/ledger", view("household-budget/ledger", "87jkeekgwbfgr"));
  assert.ok(sheet);
  assert.equal(sheet.order.length, 10);
  assert.equal(sheet.position.get(sheet.order[0]!), 1);
  assert.ok(sheet.sheets.length > 0);
  assert.equal(sheetShown(held, "household-budget/ledger", view("household-budget/ledger", "f179qhc4jxi7y")), undefined);
});

test("before the first frame, a table view whose rows don't need its computed values shows them without; the same rows, in the same order (workspace#1256)", () => {
  const v = view("shop/orders", "hnmryzi51j6jz");
  const later = showView(held, "shop/orders", v, { formulasLater: true });
  const now = showView(held, "shop/orders", v);
  assert.equal(later.formulasLater, true);
  assert.equal(now.formulasLater, undefined);
  assert.deepEqual(later.rows.map((r) => r.id), now.rows.map((r) => r.id));
  assert.ok(now.rows.some((r) => r.total !== undefined));
  assert.ok(later.rows.every((r) => r.total === undefined));
});

test("formulas aren't left for later where they decide the rows: a sort or filter on them, a Sheet, a search, a board", () => {
  for (const [key, id, search] of [
    ["crm/deals", "6wfiqak18zfgo", ""], // reads a computed field
    ["household-budget/budget", "435dx9iqim5iz", ""], // a Sheet
    ["shop/orders", "hnmryzi51j6jz", "a"], // searched
    ["crm/companies", "fjpuu35p7dxdw", ""], // a board
  ] as const) {
    const shown = showView(held, key, view(key, id), { formulasLater: true, search });
    assert.equal(shown.formulasLater, undefined, `${key} ${id}`);
  }
});
