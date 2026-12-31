// A row shown as a card has the row's own menu (table-ui's cardActions), in every view that draws one.
import "../../../packages/app/src/testing/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row, TableSchema, View } from "@workspace.sh/table-core";
import { BoardView, CalendarView, GalleryView, ListView, type ViewProps } from "@workspace.sh/table-ui";

// Views that fit their width measure it, which this document has nothing to do with.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const schema: TableSchema = {
  fields: [
    { id: "f1", name: "name", type: "string" },
    { id: "f2", name: "state", type: "string", enum: ["open", "done"] },
    { id: "f3", name: "day", type: "date" },
  ],
};
const rows: Row[] = [
  { id: "a", name: "Ada", state: "open", day: "2026-03-04" },
  { id: "b", name: "Bo", state: "done", day: "2026-03-05" },
];

for (const [View, layout, of] of [
  [GalleryView, "gallery", {}],
  [BoardView, "board", { board_field: "state" }],
  [ListView, "list", {}],
  [CalendarView, "calendar", { calendar_field: "day" }],
] as [(props: ViewProps) => React.ReactNode, View["layout"], Partial<View>][]) {
  test(`a card's menu in a ${layout} is its row's`, async () => {
    const at = document.body.appendChild(document.createElement("div"));
    const root = createRoot(at);
    const done: string[] = [];
    const props: ViewProps = {
      view: { id: "v", name: "V", layout, ...of },
      schema,
      rows,
      bodies: { b: "Hello" },
      onOpenBody: (id) => done.push(`open ${id}`),
      onDeleteRow: (id) => done.push(`delete ${id}`),
      onUpdateView: (patch) => done.push(JSON.stringify(patch)),
    };
    const drawn = <T extends Partial<ViewProps>>(more: T) => act(async () => root.render(<View {...props} {...more} />));
    const rightClick = async (title: string) => {
      const label = [...document.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent === title)!;
      assert.ok(label, `${title} is drawn`);
      await act(async () => void label.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })));
    };
    const item = (label: string) => [...document.querySelectorAll("*")].findLast((el) => el.textContent?.trim() === label);
    try {
      await drawn({});
      await rightClick("Bo");
      for (const label of ["Open Page", "Hide Row", "Delete Row"]) assert.ok(item(label), `${layout}: ${label}`);
      await act(async () => void item("Delete Row")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
      assert.deepEqual(done, ["delete b"]);
      await rightClick("Ada");
      await act(async () => void item("Hide Row")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
      assert.deepEqual(done, ["delete b", '{"hidden":["a"]}']);

      // Only to look at: no menu.
      await drawn({ onOpenBody: undefined, onDeleteRow: undefined, onUpdateView: undefined });
      await rightClick("Ada");
      assert.equal(item("Delete Row"), undefined);
    } finally {
      await act(async () => root.unmount());
      at.remove();
    }
  });
}
