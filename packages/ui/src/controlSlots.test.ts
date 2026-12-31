import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { cardActions, cellActions, columnActions, columnsActions, rangeActions, rowActions, rowsActions } from "./controlSlots.ts";

test("a row's actions: page, inserts, then delete last and destructive", () => {
  const done: string[] = [];
  const actions = rowActions("r1", {
    onOpenBody: (id) => done.push(`open ${id}`),
    hasBody: true,
    onInsertRow: (id, where) => done.push(`insert ${where} ${id}`),
    onDeleteRow: (id) => done.push(`delete ${id}`),
  });
  assert.deepEqual(actions.map((a) => a.id), ["open-page", "insert-above", "insert-below", "delete"]);
  assert.deepEqual(actions.map((a) => !!a.destructive), [false, false, false, true]);
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["open r1", "insert above r1", "insert below r1", "delete r1"]);
});

test("a row's height: fit always, reset only for a resized row, both before delete", () => {
  const done: string[] = [];
  const actions = rowActions("r1", {
    onInsertRow: () => {},
    onFitRow: (id) => done.push(`fit ${id}`),
    onResetRowHeight: (id) => done.push(`reset ${id}`),
    onDeleteRow: () => {},
  });
  assert.deepEqual(actions.map((a) => a.id), ["insert-above", "insert-below", "fit-row", "reset-row-height", "delete"]);
  assert.deepEqual(actions.slice(2, 4).map((a) => a.label), ["Fit Row to Content", "Reset Row Height"]);
  actions[2]!.onSelect();
  actions[3]!.onSelect();
  assert.deepEqual(done, ["fit r1", "reset r1"]);
  assert.deepEqual(rowActions("r1", { onFitRow: () => {} }).map((a) => a.id), ["fit-row"]);
});

test("a row without a page offers to add one, opened the same way", () => {
  const opened: string[] = [];
  const actions = rowActions("r1", { onOpenBody: (id) => opened.push(id), hasBody: false, onDeleteRow: () => {} });
  assert.deepEqual(actions.map((a) => [a.id, a.label]), [["add-page", "Add Page"], ["delete", "Delete Row"]]);
  actions[0]!.onSelect();
  assert.deepEqual(opened, ["r1"]);
});

test("only what the view can do: nothing at all for a read-only view", () => {
  assert.deepEqual(rowActions("r1", { hasBody: true, onDeleteRow: () => {} }).map((a) => a.id), ["delete"]);
  assert.deepEqual(rowActions("r1", {}), []);
});

test("a card's menu is its row's, without what only a table has", () => {
  const done: string[] = [];
  const can = {
    bodies: { r1: "" },
    onOpenBody: (id: string) => done.push(`open ${id}`),
    onDeleteRow: (id: string) => done.push(`delete ${id}`),
    onUpdateView: (patch: object) => done.push(JSON.stringify(patch)),
  };
  const actions = cardActions("r1", { hidden: ["r0"] }, can);
  assert.deepEqual(actions.map((a) => a.label), ["Open Page", "Hide Row", "Delete Row"]);
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["open r1", '{"hidden":["r0","r1"]}', "delete r1"]);
  assert.equal(cardActions("r2", {}, can)[0]!.label, "Add Page");
  assert.deepEqual(cardActions("r1", {}, {}), []);
  // How long an answer is kept, and erasing it, where that's to be had.
  const erased: unknown[] = [];
  const more = cardActions("r1", {}, { ...can, onErase: (what) => void erased.push(...what), kept: { of: () => ({ label: "Kept until 1 May" }) as never, open: () => {} } });
  assert.deepEqual(more.map((a) => a.id), ["open-page", "hide-row", "kept", "delete", "erase"]);
  more.at(-1)!.onSelect();
  assert.deepEqual(erased, [{ row: "r1" }]);
  // A held answer's isn't hidden.
  assert.deepEqual(cardActions("r1", {}, { ...can, onAddToTable: (ids) => done.push(ids.join()) }).map((a) => a.id), ["add-to-table", "open-page", "delete"]);
});

test("labels are title case", () => {
  const actions = rowActions("r1", { onOpenBody: () => {}, hasBody: true, onInsertRow: () => {}, onDeleteRow: () => {} });
  assert.deepEqual(actions.map((a) => a.label), ["Open Page", "Insert Row Above", "Insert Row Below", "Delete Row"]);
});

test("each action names its symbol on both phones", () => {
  const actions = rowActions("r1", { onOpenBody: () => {}, hasBody: true, onInsertRow: () => {}, onDeleteRow: () => {} });
  for (const a of actions) assert.ok(a.symbol?.sf && a.symbol?.material, a.id);
});

test("every Material Symbol a menu names is drawn on Android (internal/material)", () => {
  const all = { onOpenBody: () => {}, onInsertRow: () => {}, onFitRow: () => {}, onResetRowHeight: () => {}, onDeleteRow: () => {}, onCellNote: () => {}, onCellFormula: () => {}, onHideRow: () => {} };
  const actions = [
    ...rowActions("r1", { ...all, hasBody: true }),
    ...rowActions("r1", { ...all, hasBody: false, onMergeCells: () => {} }),
    ...rowActions("r1", { ...all, onUnmergeCells: () => {} }),
    ...columnActions("status", { onInsertField: () => {}, onResetWidth: () => {}, onDeleteField: () => {} }),
  ];
  // The menu's own map (RowActions.android), which Metro bundles: each name in it, with its drawable.
  const menu = readFileSync(new URL("./internal/RowActions.android.tsx", import.meta.url), "utf8");
  for (const a of actions) {
    const material = a.symbol?.material;
    assert.ok(material, a.id);
    assert.ok(existsSync(new URL(`./internal/material/${material}.xml`, import.meta.url)), `${a.id}: ${material}.xml`);
    assert.ok(menu.includes(`${material}: require("./material/${material}.xml")`), `${a.id}: ${material} in RowActions.android's symbols`);
  }
});

test("a column's actions: insert either side, reset a resized width, delete last", () => {
  const done: string[] = [];
  const can = {
    onInsertField: (name: string, side: "before" | "after") => done.push(`insert ${side} ${name}`),
    onResetWidth: (name: string) => done.push(`reset ${name}`),
    onDeleteField: (name: string) => done.push(`delete ${name}`),
  };
  const actions = columnActions("status", can);
  assert.deepEqual(actions.map((a) => a.id), ["insert-left", "insert-right", "reset-width", "delete-field"]);
  assert.deepEqual(actions.map((a) => !!a.destructive), [false, false, false, true]);
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["insert before status", "insert after status", "reset status", "delete status"]);
  // Right to left, the column on the left comes after it.
  done.length = 0;
  for (const a of columnActions("status", { ...can, rtl: true }).slice(0, 2)) a.onSelect();
  assert.deepEqual(done, ["insert after status", "insert before status"]);
  // Nothing it can't do: a width never set has nothing to reset.
  assert.deepEqual(columnActions("status", { onInsertField: can.onInsertField }).map((a) => a.id), ["insert-left", "insert-right"]);
});

test("a Sheet view's selected cell offers Merge Cells…, or Unmerge Cells when it's in a merged block, never both (D58)", () => {
  const ids = (can: Parameters<typeof rowActions>[1]) => rowActions("r1", can).map((a) => a.id);
  assert.deepEqual(ids({ onMergeCells: () => {} }), ["merge-cells"]);
  assert.deepEqual(ids({ onMergeCells: () => {}, onUnmergeCells: () => {} }), ["unmerge-cells"]);
});

test("a range of cells selected offers Merge Cells, taking the place of the others (D58)", () => {
  const ids = (can: Parameters<typeof rowActions>[1]) => rowActions("r1", can).map((a) => a.id);
  assert.deepEqual(ids({ onMergeRange: () => {}, onMergeCells: () => {}, onUnmergeCells: () => {} }), ["merge-range"]);
});

test("a cell's formula is offered where asked, before its note, with its symbols", () => {
  const started: string[] = [];
  const actions = rowActions("r1", { onCellFormula: () => started.push("formula"), onCellNote: () => {}, onDeleteRow: () => {} });
  assert.deepEqual(actions.map((a) => a.id), ["cell-formula", "cell-note", "delete"]);
  assert.equal(actions[0]!.label, "Cell Formula…");
  assert.deepEqual(actions[0]!.symbol, { sf: "function", material: "function" });
  actions[0]!.onSelect();
  assert.deepEqual(started, ["formula"]);
  assert.ok(!rowActions("r1", { onCellNote: () => {} }).some((a) => a.id === "cell-formula"));
});

test("a cell's menu: Copy first, what acts on the cell, then the way to its row and column (#917)", () => {
  const done: string[] = [];
  const actions = cellActions({
    onCopy: () => done.push("copy"),
    onOpenBody: () => done.push("page"),
    hasBody: false,
    onCellNote: () => done.push("note"),
    onUnmergeCells: () => done.push("unmerge"),
    onMergeCells: () => done.push("merge"),
    onSelectRow: () => done.push("row"),
    onSelectColumn: () => done.push("column"),
  });
  assert.deepEqual(actions.map((a) => a.label), ["Copy", "Add Page", "Cell Note…", "Unmerge Cells", "Select Row", "Select Column"]);
  assert.ok(!actions.some((a) => a.destructive), "nothing on a cell deletes its row or field");
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["copy", "page", "note", "unmerge", "row", "column"]);
  assert.deepEqual(cellActions({}), []);
});

test("a range's menu is about the range alone: Copy and Merge Cells", () => {
  assert.deepEqual(rangeActions({ onCopy: () => {}, onMergeRange: () => {} }).map((a) => a.label), ["Copy", "Merge Cells"]);
  assert.deepEqual(rangeActions({ onCopy: () => {} }).map((a) => a.id), ["copy"]);
});

test("whole rows' menu: Copy, inserts beside them, what applies to them all with their count, delete last", () => {
  const done: string[] = [];
  const actions = rowsActions(["r1", "r2", "r3"], {
    onCopy: () => done.push("copy"),
    onOpenBody: () => done.push("page"),
    onInsertRow: (id, where) => done.push(`${where} ${id}`),
    onHideRows: (ids) => done.push(`hide ${ids.join()}`),
    onFitRows: (ids) => done.push(`fit ${ids.join()}`),
    onResetRowHeights: (ids) => done.push(`reset ${ids.join()}`),
    onDeleteRows: (ids) => done.push(`delete ${ids.join()}`),
  });
  assert.deepEqual(actions.map((a) => a.label), ["Copy", "Insert Row Above", "Insert Row Below", "Hide 3 Rows", "Fit 3 Rows to Content", "Reset Row Heights", "Delete 3 Rows"]);
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["copy", "above r1", "below r3", "hide r1,r2,r3", "fit r1,r2,r3", "reset r1,r2,r3", "delete r1,r2,r3"]);
  const one = rowsActions(["r1"], { onOpenBody: () => {}, hasBody: true, onDeleteRows: () => {} }).map((a) => a.label);
  assert.deepEqual(one, ["Open Page", "Delete Row"], "one row: its page, and singular labels");
  assert.deepEqual(rowsActions([], { onDeleteRows: () => {} }), []);
  // Erasing is for good, so it comes after deleting, asks (its label's …), and is offered only where it's given.
  const erased: string[] = [];
  const last = (actions: { label: string; destructive?: boolean; onSelect: () => void }[], n: number) => actions.slice(-n).map((a) => (a.onSelect(), [a.label, a.destructive]));
  assert.deepEqual(last(rowsActions(["r1", "r2"], { onDeleteRows: () => {}, onEraseRows: (ids) => erased.push(ids.join()) }), 1), [["Erase 2 Rows…", true]]);
  assert.deepEqual(last(rowActions("r1", { onDeleteRow: () => {}, onEraseRow: (id) => erased.push(id), onEraseCell: () => erased.push("cell") }), 2), [["Erase Cell…", true], ["Erase Row…", true]]);
  assert.deepEqual(last(cellActions({ onCopy: () => {}, onEraseCell: () => erased.push("its cell"), onEraseRow: () => erased.push("its row") }), 2), [["Erase Cell…", true], ["Erase Row…", true]]);
  assert.deepEqual(erased, ["r1,r2", "cell", "r1", "its cell", "its row"]);
});

test("whole columns' menu: Copy, inserts beside them as seen, one field's settings, delete last", () => {
  const done: string[] = [];
  const actions = columnsActions(["a", "b"], {
    onCopy: () => done.push("copy"),
    onInsertField: (n, side) => done.push(`${side} ${n}`),
    onResetWidths: (ns) => done.push(`widths ${ns.join()}`),
    onFieldSettings: (n) => done.push(`settings ${n}`),
    onDeleteFields: (ns) => done.push(`delete ${ns.join()}`),
  });
  assert.deepEqual(actions.map((a) => a.label), ["Copy", "Insert Field Left", "Insert Field Right", "Reset Column Widths", "Delete 2 Fields"], "settings are one field's");
  for (const a of actions) a.onSelect();
  assert.deepEqual(done, ["copy", "before a", "after b", "widths a,b", "delete a,b"]);
  const one = columnsActions(["a"], { onFieldSettings: () => {}, onDeleteFields: () => {}, onResetWidths: () => {} }).map((a) => a.label);
  assert.deepEqual(one, ["Reset Column Width", "Field Settings…", "Delete Field"]);
  const rtl: string[] = [];
  for (const a of columnsActions(["a", "b"], { onInsertField: (n, side) => rtl.push(`${side} ${n}`), rtl: true })) a.onSelect();
  assert.deepEqual(rtl, ["after b", "before a"], "right to left, Left is after the last as seen");
});
