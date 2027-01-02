// What a choice looks like (D77), as the web draws it: one thing before its name, everywhere a choice is.
import "../../../packages/app/src/testing/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, TableSchema, View } from "@workspace.sh/table-core";
import { AttachmentsProvider, BoardView, TableView, ViewSettings } from "@workspace.sh/table-ui";
import { CHOICE_DOTS, CHOICE_DRAWINGS } from "@workspace.sh/table-ui/shared";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const late = globalThis as Record<string, any>;
for (const name of ["requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "DOMRect"]) late[name] ??= name === "DOMRect" ? (window as any)[name] : (window as any)[name].bind(window);

const where: Field = {
  id: "aaaaaaaaaaaaa",
  name: "where",
  type: "string",
  categories: [
    { value: "lake", label: "By the lake", color: "blue", icon: "boat", image: "pictures/lake.png" },
    { value: "town", label: "In town", color: "purple", icon: "building" },
    { value: "web", label: "On the web", color: "red", image: "https://example.org/no.png" },
    { value: "beach", label: "Beach", icon: "🏖️" },
    { value: "odd", label: "Odd", icon: "nothing-we-know" },
  ],
};
const schema: TableSchema = { fields: [{ id: "bbbbbbbbbbbbb", name: "name", type: "string" }, where] };
const rows = ["lake", "town", "web", "beach", "odd"].map((v, i) => ({ id: `r${i}`, name: `Trip ${i}`, where: v }));
const table = { id: "v", name: "All", layout: "table" } as View;

async function drawn(what: React.ReactNode, then: (asked: string[]) => Promise<void>, found = (path: string): string | undefined => `https://files.test/${path}`) {
  const at = document.body.appendChild(document.createElement("div"));
  const root = createRoot(at);
  // This document lays nothing out: a menu is placed in a window, and asks only for the pictures near what's on screen.
  const unsized = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 800);
  const asked: string[] = [];
  const choices = (path: string) => (asked.push(path), found(path));
  await act(async () => root.render(<AttachmentsProvider value={() => undefined} choices={choices}>{what}</AttachmentsProvider>));
  try {
    await then(asked);
  } finally {
    HTMLElement.prototype.getBoundingClientRect = unsized;
    await act(async () => root.unmount());
    at.remove();
  }
}
/** The last thing on the page that says `label`, with what's before it. */
function beside(label: string): string {
  const name = [...document.querySelectorAll("*")].findLast((el) => el.children.length === 0 && el.textContent === label)!;
  assert.ok(name, `${label} is drawn`);
  const mark = name.previousElementSibling;
  const path = mark?.querySelector("path")?.getAttribute("d");
  if (path) return Object.entries(CHOICE_DRAWINGS).find(([, { paths }]) => paths[0] === path)![0];
  return mark?.querySelector("img")?.getAttribute("src") ?? mark?.textContent ?? "";
}

test("a cell's tag has its picture, or else its icon, before its name, and nothing for what isn't one", () =>
  drawn(<TableView view={table} schema={schema} rows={rows} />, async (asked) => {
    assert.equal(beside("By the lake"), "https://files.test/pictures/lake.png");
    assert.equal(beside("In town"), "building");
    assert.equal(beside("Beach"), "🏖️");
    assert.equal(beside("On the web"), "");
    assert.equal(beside("Odd"), "");
    assert.deepEqual([...new Set(asked)], ["pictures/lake.png"], "a web address is never looked for");
  }));

test("a picture that isn't there, or can't be read, gives way to the icon", async () => {
  await drawn(<TableView view={table} schema={schema} rows={rows} />, async () => assert.equal(beside("By the lake"), "boat"), () => undefined);
  await drawn(<TableView view={table} schema={schema} rows={rows} />, async () => {
    const image = document.querySelector("img")!;
    await act(async () => void image.dispatchEvent(new window.Event("error")));
    assert.equal(beside("By the lake"), "boat");
  });
});

test("a board's column has it before its name", () =>
  drawn(<BoardView view={{ id: "v", name: "Board", layout: "board", board_field: "where" } as View} schema={schema} rows={rows} />, async () => {
    assert.equal(beside("By the lake"), "https://files.test/pictures/lake.png");
    assert.equal(beside("In town"), "building");
    assert.equal(beside("On the web"), "");
  }));

test("a filter's value and its list have it, a dot where there's only a colour", () =>
  drawn(<ViewSettings view={{ ...table, filter: [{ field: "where", operator: "eq", value: "town" }] } as View} schema={schema} onChange={() => {}} onClose={() => {}} />, async () => {
    const chosen = [...document.querySelectorAll('[role="combobox"]')].find((el) => el.textContent?.includes("In town"))!;
    assert.ok(chosen.querySelector("path"), "its icon, on the filter's own button");
    await act(async () => void chosen.dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
    assert.equal(beside("By the lake"), "https://files.test/pictures/lake.png");
    assert.equal(beside("Beach"), "🏖️");
    const line = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent === "On the web")!;
    assert.ok(line.innerHTML.includes(CHOICE_DOTS["red"]!.light), "its colour's dot");
  }));
