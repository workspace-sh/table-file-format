import { test } from "node:test";
import assert from "node:assert/strict";

import type { Field, Row, TableSchema, View } from "@workspace.sh/table-core";
import {
  boardCardMove,
  boardColumns,
  canStep,
  dateKey,
  galleryLayout,
  initialMonth,
  monthGrid,
  orderAfterDrop,
  orderMovedTo,
  rowTitle,
  orderSwapped,
  slotNear,
  rowsByDay,
} from "./cards.ts";

const schema: TableSchema = {
  fields: [
    { name: "title", type: "string" },
    { name: "stage", type: "string", constraints: { enum: ["lead", "won", "lost"] } },
    { name: "due", type: "date" },
  ],
};
const rows: Row[] = [
  { id: "a", title: "A", stage: "won", due: "2026-03-10" },
  { id: "b", title: "B", stage: "lead", due: "2026-02-03" },
  { id: "c", title: "C", stage: "odd" },
  { id: "d", title: "D", stage: "lead", due: "2026-02-03T09:00:00Z" },
];
const board: View = { id: "v", name: "Board", layout: "board", board_field: "stage" };

test("every choice is a board column, empty ones too, and stray values follow", () => {
  const cols = boardColumns(board, rows, schema);
  assert.deepEqual(cols.keys, ["lead", "won", "lost", "odd"]);
  assert.deepEqual((cols.groups["lead"] ?? []).map((r) => r.id), ["b", "d"]);
});

test("a card dropped on a card lands beside it; on the column, after its last card", () => {
  const cols = boardColumns(board, rows, schema);
  assert.deepEqual(orderAfterDrop(rows, cols, "a", "lead", { id: "b", after: false }), ["a", "b", "c", "d"]);
  assert.deepEqual(orderAfterDrop(rows, cols, "a", "lead", { id: "b", after: true }), ["b", "a", "c", "d"]);
  assert.deepEqual(orderAfterDrop(rows, cols, "c", "lead", null), ["a", "b", "d", "c"]);
  assert.deepEqual(orderAfterDrop(rows, cols, "b", "lost", null), ["a", "c", "d", "b"]);
});

test("a list moves a row to where it's dropped; the keyboard swaps neighbours", () => {
  assert.deepEqual(orderMovedTo(rows, "d", "a"), ["d", "a", "b", "c"]);
  assert.deepEqual(orderMovedTo(rows, "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(orderSwapped(rows, "a", "b"), ["b", "a", "c", "d"]);
});

test("a gallery fits as many 240-wide cards as it can and shares the width", () => {
  assert.deepEqual(galleryLayout(0), { perRow: 1, cardWidth: 240 });
  assert.deepEqual(galleryLayout(500), { perRow: 2, cardWidth: 244 });
  assert.deepEqual(galleryLayout(200), { perRow: 1, cardWidth: 200 });
});

test("a month is six weeks from the locale's first day, padded with its neighbours", () => {
  // February 2026 starts on a Sunday.
  const sunday = monthGrid(new Date(2026, 1, 1), 0);
  assert.equal(sunday.length, 42);
  assert.equal(dateKey(sunday[0]!.date), "2026-02-01");
  const monday = monthGrid(new Date(2026, 1, 1), 1);
  assert.equal(dateKey(monday[0]!.date), "2026-01-26");
  assert.equal(monday[0]!.inMonth, false);
  assert.equal(dateKey(monday[6]!.date), "2026-02-01");
  assert.equal(monday.filter((c) => c.inMonth).length, 28);
});

test("rows are bucketed by day, datetimes by their date, undated left out", () => {
  const byDay = rowsByDay(rows, "due");
  assert.deepEqual((byDay.get("2026-02-03") ?? []).map((r) => r.id), ["b", "d"]);
  assert.equal([...byDay.values()].flat().length, 3);
});

test("a calendar opens on the month of the row nearest today, inside its range", () => {
  const cal: View = { id: "c", name: "Cal", layout: "calendar", calendar_field: "due" };
  assert.equal(dateKey(initialMonth(cal, rows, new Date(2026, 0, 1))), "2026-02-01");
  const ranged = { ...cal, calendar_range: { start: "2026-03-01", end: "2026-04-30" } };
  assert.equal(dateKey(initialMonth(ranged, rows, new Date(2026, 0, 1))), "2026-03-01");
  assert.deepEqual(canStep(ranged, new Date(2026, 2, 1)), { prev: false, next: true });
  assert.deepEqual(canStep(ranged, new Date(2026, 3, 1)), { prev: true, next: false });
  assert.equal(dateKey(initialMonth({ ...cal, calendar_field: undefined }, rows, new Date(2026, 6, 9))), "2026-07-01");
});

test("Alt+arrows on a board card: to the next column, or swapped in its own; nothing past an edge", () => {
  const columns = [["a", "b"], [], ["c"]];
  const keys = ["todo", "doing", "done"];
  assert.deepEqual(boardCardMove(columns, keys, "a", "ArrowRight"), { kind: "column", column: "doing" });
  assert.equal(boardCardMove(columns, keys, "a", "ArrowLeft"), null);
  assert.deepEqual(boardCardMove(columns, keys, "c", "ArrowLeft"), { kind: "column", column: "doing" });
  assert.deepEqual(boardCardMove(columns, keys, "a", "ArrowDown"), { kind: "swap", with: "b" });
  assert.equal(boardCardMove(columns, keys, "b", "ArrowDown"), null);
  assert.equal(boardCardMove(columns, keys, "a", "Enter"), null);
  assert.equal(boardCardMove(columns, keys, "zz", "ArrowDown"), null);
});


test("slotNear: a card let go in a column lands at the place nearest it", () => {
  const cards = [
    { id: "a", y: 100, height: 100 },
    { id: "b", y: 210, height: 100 },
  ];
  assert.deepEqual(slotNear(cards, 20), { id: "a", after: false }, "on the header, above every card");
  assert.deepEqual(slotNear(cards, 120), { id: "a", after: false }, "a card's top half");
  assert.deepEqual(slotNear(cards, 180), { id: "a", after: true }, "a card's bottom half");
  assert.deepEqual(slotNear(cards, 205), { id: "b", after: false }, "between two cards");
  assert.deepEqual(slotNear(cards, 900), { id: "b", after: true }, "below them all");
  assert.equal(slotNear([], 120), null, "an empty column");
});

test("a row led by choices is called what they say, never what's stored", () => {
  const field: Field = { name: "for", type: "array", constraints: { enum: [{ value: "a", label: "Alpha", color: "red" }] } };
  const row = { id: "r1", for: ["a", "b"] } as unknown as Row;
  assert.equal(rowTitle(row, "for", { field, display: {} as never }), "Alpha, b");
  assert.doesNotMatch(rowTitle(row, "for"), /[[\]"]/);
  assert.equal(rowTitle(row, undefined), "r1");
});
