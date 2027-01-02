// A row linked from another table shows what it is where it's picked (table-ui's linkedRows): its picture, else the
// colour its board sorts it into, else its name alone. Only the rows on screen ask for their pictures.
import "../../../packages/app/src/testing/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, ParsedTable, Row, TableSchema, View } from "@workspace.sh/table-core";
import { AttachmentsProvider, TableView } from "@workspace.sh/table-ui";
import { dotColor } from "@workspace.sh/table-ui/shared";

const late = globalThis as Record<string, any>;
for (const name of ["requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "DOMRect"]) late[name] ??= (name === "DOMRect" ? (window as any)[name] : (window as any)[name].bind(window));
const places = (rows: Partial<Row>[], photo: Partial<Field> = { attachment: true }) =>
  ({
    path: "places",
    meta: {},
    schema: { fields: [{ name: "name", type: "string" }, { name: "kind", type: "string", constraints: { enum: [{ value: "park", color: "green" }, "hall"] } }, { name: "photo", type: "string", ...photo }] },
    rows: rows.map((r, i) => ({ id: `p${i}`, name: `Place ${i}`, ...r })),
    views: [{ id: "b", name: "Kinds", layout: "board", board_field: "kind" }, { id: "g", name: "Photos", layout: "gallery", gallery_field: "photo" }],
  }) as unknown as ParsedTable;
const visits = { fields: [{ name: "day", type: "string" }, { name: "place", type: "string", relation: { table: "places", field: "id" } }, { name: "also", type: "array", relation: { table: "places", field: "id", cardinality: "many" } }] } as TableSchema;

/** The picker of a visit's `field` open: each row's name, its picture's address, and its dot's colour. */
async function pick(field: "place" | "also", linked: ParsedTable, more: object = {}, files = true, row: Partial<Row> = { place: "p0", also: ["p0"] }) {
  const asked: string[] = [];
  const saved: unknown[] = [];
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const rows = [{ id: "v", day: "Saturday", ...row }];
  const find = (table: string, file: string) => (asked.push(`${table}/${file}`), `files/${file}`);
  await act(async () =>
    root.render(
      <AttachmentsProvider value={() => "another table's"} {...(files ? { linked: find } : {})}>
        <TableView view={{ id: "v", name: "All", layout: "table" } as View} schema={visits} rows={rows} allRows={rows} relatedTables={{ places: linked }} onUpdateRow={(_row, _name, value) => saved.push(value)} {...more} />
      </AttachmentsProvider>,
    ),
  );
  assert.deepEqual(asked, [], "nothing is asked for until the list is open");
  // Nothing is laid out here, and a list is as tall as the window it opens in: each element is a window's size.
  const unsized = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 800);
  // Both cells say what's chosen. One click selects it, the next opens its list.
  const cell = () => [...page.querySelectorAll<HTMLElement>("span")].filter((e) => e.textContent === linked.rows.find((r) => r.id === row.place)!["name"]).at(field === "place" ? 0 : -1)!;
  for (let i = 0; i < 2; i++) await act(async () => void cell().dispatchEvent(new window.MouseEvent("click", { bubbles: true })));
  await act(async () => new Promise((r) => setTimeout(r, 30)));
  const options = [...document.querySelectorAll('[role="option"]')] as HTMLElement[];
  const shown = options.map((o) => [o.textContent, o.querySelector("img")?.getAttribute("src") ?? /#[0-9a-f]{6}/.exec([...o.querySelectorAll('[aria-hidden="true"]:not(svg)')].map((e) => e.getAttribute("style")).join())?.[0] ?? null]);
  return { asked, saved, options, shown, done: () => act(async () => ((HTMLElement.prototype.getBoundingClientRect = unsized), root.unmount(), page.remove())) };
}
const green = dotColor("green", false);

for (const field of ["place", "also"] as const) {
  test(`${field === "place" ? "one row" : "several"}: each has its picture, its colour's dot or its name alone, and only the name is read out`, async () => {
    const at = await pick(field, places([{ photo: "a.jpg", kind: "park" }, { kind: "park" }, { kind: "hall" }]));
    assert.deepEqual(at.shown.slice(-3), [["Place 0", "files/a.jpg"], ["Place 1", green], ["Place 2", null]]);
    assert.ok(at.options.every((o) => [...o.querySelectorAll("img")].every((i) => i.alt === "" && i.closest('[aria-hidden="true"]'))));
    assert.deepEqual([...new Set(at.asked)], ["places/a.jpg"]);
    await act(async () => at.options.at(-1)!.click());
    assert.deepEqual(at.saved, [field === "place" ? "p2" : ["p0", "p2"]]);
    await at.done();
  });
}

test("a host that can't say where a linked table's files are shows its colours, never a file of the table drawn", async () => {
  const at = await pick("place", places([{ photo: "a.jpg", kind: "park" }]), {}, false);
  assert.deepEqual(at.shown.at(-1), ["Place 0", green]);
  await at.done();
});

test("a picture on the web is drawn only from a site agreed to", async () => {
  const web = places([{ photo: "https://agreed.example/a.jpg", kind: "park" }, { photo: "https://other.example/b.jpg", kind: "park" }], { format: "uri" });
  const at = await pick("also", web, { remoteImages: { mayLoad: (url: string) => url.includes("agreed") } });
  assert.deepEqual(at.shown, [["Place 0", "https://agreed.example/a.jpg"], ["Place 1", green]]);
  await at.done();
  const unasked = await pick("also", web);
  assert.deepEqual(unasked.shown, [["Place 0", green], ["Place 1", green]]);
  await unasked.done();
});

for (const field of ["place", "also"] as const) {
  test(`a long list of ${field === "place" ? "one choice" : "several"} opens at the one chosen nearest the top, with the keyboard on it, and asks for the pictures near it`, async () => {
    const at = await pick(field, places(Array.from({ length: 500 }, (_, i) => ({ photo: `${i}.jpg` }))), {}, true, { place: "p300", also: ["p300", "p450"] });
    assert.equal(at.options.length, field === "place" ? 501 : 500);
    const asked = [...new Set(at.asked)];
    assert.ok(asked.includes("places/300.jpg") && !asked.includes("places/0.jpg") && !asked.includes("places/450.jpg") && asked.length < 60, asked.join());
    assert.equal(document.activeElement?.textContent, "Place 300");
    const press = (key: string) => act(async () => void document.activeElement!.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    await press("ArrowDown");
    assert.equal(document.activeElement?.textContent, "Place 301");
    await press("Escape");
    assert.equal(document.querySelector('[role="listbox"]'), null);
    await at.done();
  });
}

test("with neither pictures nor colours, one row is picked from the browser's own select, as before", async () => {
  const at = await pick("place", { ...places([{}, {}]), views: [] });
  assert.equal(at.options.length, 0);
  assert.deepEqual([...document.querySelectorAll("select option")].map((o) => o.textContent), ["—", "Place 0", "Place 1"]);
  await at.done();
});
