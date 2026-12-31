// A card dragged on a board: what's drawn under the pointer is the card, and its drop is one edit.
import "../../../packages/app/src/testing/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ParsedTable, Row, TableSchema, View } from "@workspace.sh/table-core";
import { BoardView, type ViewProps } from "@workspace.sh/table-ui";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// A drag asks what scrolls around it; and it follows the page's frames.
globalThis.getComputedStyle ??= window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame ??= window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame ??= window.cancelAnimationFrame.bind(window);

const schema: TableSchema = {
  fields: [
    { id: "f1", name: "name", type: "string" },
    { id: "f2", name: "state", type: "string", enum: ["open", "done"] },
    { id: "f3", name: "team", type: "string", relation: { table: "teams" } },
  ],
};
const teams = { schema: { fields: [{ id: "t1", name: "title", type: "string" }] }, views: [], rows: [{ id: "t-red", title: "Red Team" }], bodies: {} } as unknown as ParsedTable;
const rows: Row[] = [
  { id: "a", name: "Ada", state: "open", team: "t-red" },
  { id: "b", name: "Bo", state: "done", team: "t-red" },
  { id: "c", name: "Cy", state: "open" },
];
const view: View = { id: "v", name: "V", layout: "board", board_field: "state", fields: ["name", "team"] };

/** Every row's place once Ada is before Bo. */
const ORDER = ["a", "b", "c"];

/** The board, drawn with Ada over Cy in a column on the left and Bo in one on the right, and a drag from `Ada` to `to`. */
async function dragged(to: { x: number; y: number }, more: Partial<ViewProps>, during?: () => void): Promise<void> {
  const rect = (left: number, top: number, width: number, height: number) => ({ x: left, y: top, left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;
  const box = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    const [ada, bo, cy] = ["Ada", "Bo", "Cy"].map((name) => this.textContent!.includes(name));
    if (bo) return ada || cy ? rect(0, 0, 600, 400) : rect(300, 0, 200, 100);
    if (ada) return cy ? rect(0, 0, 200, 400) : rect(0, 0, 200, 50);
    return cy ? rect(0, 70, 200, 50) : rect(0, 0, 600, 400);
  };
  const at = document.body.appendChild(document.createElement("div"));
  const root = createRoot(at);
  const pointer = (type: string, x: number, y: number) => Object.assign(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 1 });
  try {
    await act(async () => root.render(<BoardView view={view} schema={schema} rows={rows} relatedTables={{ teams }} bodies={{ a: "Hello" }} {...more} />));
    const card = [...at.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent === "Ada")!;
    await act(async () => void card.dispatchEvent(pointer("pointerdown", 50, 20)));
    await act(async () => void card.dispatchEvent(pointer("pointermove", 80, 30)));
    await act(async () => void card.dispatchEvent(pointer("pointermove", to.x, to.y)));
    during?.();
    await act(async () => void card.dispatchEvent(pointer("pointerup", to.x, to.y)));
  } finally {
    await act(async () => root.unmount());
    at.remove();
    Element.prototype.getBoundingClientRect = box;
  }
}

test("the card under the pointer is drawn as the card is: its linked rows by name, and its page's badge", async () => {
  let drawn = "";
  await dragged({ x: 400, y: 20 }, { onUpdateRow: () => {}, onUpdateView: () => {} }, () => (drawn = document.body.textContent!));
  assert.equal(drawn.split("Ada").length - 1, 2, "in its column, and under the pointer");
  assert.equal(drawn.split("Red Team").length - 1, 3, "on each of the three cards drawn");
  assert.ok(!drawn.includes("t-red"), "never the linked row's id");
  assert.equal(drawn.split(/page/i).length - 1, 2, "the badge on both of Ada's");
});

test("a card dropped in another column is one edit: its value and its place", async () => {
  const done: unknown[] = [];
  const said = { onUpdateRow: (...a: unknown[]) => done.push(["row", ...a]), onUpdateView: (...a: unknown[]) => done.push(["view", ...a]) };
  await dragged({ x: 400, y: 20 }, { ...said, onMoveCard: (...a) => done.push(["card", ...a]) });
  assert.deepEqual(done, [["card", "a", { field: "state", value: "done" }, ORDER]]);
  // A host with only the two calls is still given both.
  done.length = 0;
  await dragged({ x: 400, y: 20 }, said);
  assert.deepEqual(done, [["row", "a", "state", "done"], ["view", { order: ORDER }]]);
});

test("a card moved within its column is an edit to its place; let go in the gap it came from, it's none", async () => {
  const done: unknown[] = [];
  const said: Partial<ViewProps> = { onUpdateRow: (...a) => done.push(["row", ...a]), onUpdateView: (...a) => done.push(["view", ...a]), onMoveCard: (id, to, order) => done.push([id, to, order.filter((r) => r !== "b")]) };
  await dragged({ x: 50, y: 200 }, said);
  assert.deepEqual(done, [["a", null, ["c", "a"]]]);
  done.length = 0;
  await dragged({ x: 50, y: 60 }, said);
  assert.deepEqual(done, []);
});
