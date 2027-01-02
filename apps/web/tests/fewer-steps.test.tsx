// Nothing to answer on the way: a delete is said with Undo beside it, a new table is made and named where it is,
// a new field needs no name, and a row with nothing in it can be added.
import "../../../packages/app/src/testing/web";
import { act, useReducer } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import { tableApp, initialAppState, type AppState } from "@workspace.sh/table-app";
import { TableNaming, UndoToastView } from "@workspace.sh/table-app/embed-view";
import { useUndoToast } from "@workspace.sh/table-app/react";
import type { Field, ParsedTable, TableSchema } from "@workspace.sh/table-core";
import { AddFieldButton, ListView } from "@workspace.sh/table-ui";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const schema: TableSchema = { fields: [{ id: "f1", name: "name", type: "string" }, { id: "f2", name: "town", type: "string" }] };
const people: ParsedTable = { path: "", schema, rows: [{ id: "a", name: "Ada", town: "Bath" }, { id: "b", name: "Bo" }], views: [{ id: "v1", name: "All", layout: "list" }], meta: { title: "People" }, bodies: {} };

async function drawn(what: React.ReactNode, then: (at: HTMLElement) => Promise<void>) {
  const at = document.body.appendChild(document.createElement("div"));
  const root = createRoot(at);
  await act(async () => root.render(what));
  try {
    await then(at);
  } finally {
    await act(async () => root.unmount());
    at.remove();
  }
}
const button = (label: string) => [...document.querySelectorAll("button")].findLast((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label)!;
const press = (el: Element) => act(async () => void el.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
const type = (el: HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
const key = (el: Element, key: string) => act(async () => void el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true })));

let state: AppState;
function App({ first }: { first: Parameters<typeof tableApp>[1] }) {
  const [now, dispatch] = useReducer(tableApp, undefined, () => tableApp(initialAppState({ tables: { "b/people": people }, bundles: { b: {} } }), first));
  state = now;
  const toast = useUndoToast(now, dispatch);
  return (
    <>
      <TableNaming state={now} dispatch={dispatch} />
      <UndoToastView toast={toast} over="table" />
    </>
  );
}

test("a row deleted is said, and Undo beside it brings it back", () =>
  drawn(<App first={{ type: "deleteRow", rowId: "a" }} />, async (at) => {
    const said = at.querySelector('[role="status"]')!;
    assert.match(said.textContent!, /^Deleted “Ada”/);
    await press(button("Undo"));
    assert.deepEqual(state.tables["b/people"]!.rows, people.rows);
    assert.equal(said.textContent, "");
  }));

test("a new table's name is there to type over, and nothing typed leaves it", () =>
  drawn(<App first={{ type: "create", making: { kind: "table", bundle: "b" } }} />, async (at) => {
    const name = at.querySelector("input")!;
    assert.equal(name.placeholder, "Table 2");
    assert.equal(document.activeElement, name);
    await type(name, "Sign-ups");
    await key(name, "Enter");
    assert.equal(state.tables["b/table-2"]!.meta.title, "Sign-ups");
    assert.equal(at.querySelector("input"), null);
    // The next: left as it is called.
    await drawn(<App first={{ type: "create", making: { kind: "table", bundle: "b" } }} />, async (other) => {
      const again = other.querySelector("input")!;
      await type(again, "Half");
      await key(again, "Escape");
      assert.equal(state.tables["b/table-2"]!.meta.title, "Table 2");
      assert.equal(other.querySelector("input"), null);
    });
  }));

test("on a touch screen neither name opens the keyboard by itself", async () => {
  const was = window.matchMedia;
  window.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)", addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  try {
    await drawn(<App first={{ type: "create", making: { kind: "table", bundle: "b" } }} />, async (at) => assert.notEqual(document.activeElement, at.querySelector("input")));
    await drawn(<AddFieldButton existingNames={new Set()} fields={[]} onAdd={() => {}} />, async () => {
      await press(button("Add a field"));
      assert.notEqual(document.activeElement, document.querySelector('input[aria-label="Field name"]'));
    });
  } finally {
    window.matchMedia = was;
  }
});

test("a field is added with nothing typed, called the next number", async () => {
  const added: Field[] = [];
  await drawn(<AddFieldButton existingNames={new Set(schema.fields.map((f) => f.name))} fields={schema.fields} onAdd={(f) => added.push(f)} />, async () => {
    await press(button("Add a field"));
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Field name"]')!;
    assert.equal(name.placeholder, "Field 3");
    await press(button("Add field"));
  });
  assert.deepEqual(added, [{ name: "field_3", title: "Field 3", type: "string" }]);
});

test("a row with nothing in it is added", async () => {
  const added: unknown[] = [];
  await drawn(<ListView view={people.views[0]!} schema={schema} rows={people.rows} onAddRow={(values) => void added.push(values)} />, async () => {
    await press([...document.querySelectorAll("*")].findLast((el) => el.textContent?.trim() === "+ New")!);
    assert.equal(button("Add").disabled, false);
    await press(button("Add"));
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  });
  assert.deepEqual(added, [{}]);
});
