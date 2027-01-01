// A choice shows its colour beside its name wherever it's picked (table-ui's choiceDots): a colour for a choice, for a
// colouring rule, and a filter's value. The browser's own select can't, so those are the views' own menu.
import "../../../packages/app/src/testing/web";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, FormDefinition, TableSchema, View } from "@workspace.sh/table-core";
import { ViewSettings } from "@workspace.sh/table-ui";
import { dotColor } from "@workspace.sh/table-ui/shared";
import { TableForm } from "@workspace.sh/table-ui/form";
import { SchemaFieldEditor } from "../../../packages/ui/src/SchemaEditor";

const stage = { id: "f1", name: "stage", type: "string", constraints: { enum: [{ value: "won", label: "Won", color: "green" }, { value: "lost", label: "Lost" }] } } as unknown as Field;
const schema = { fields: [stage] } as TableSchema;

const late = globalThis as Record<string, any>;
for (const name of ["requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle"]) late[name] ??= (window as any)[name].bind(window);

async function draw(what: ReactNode) {
  const root = document.createElement("div");
  document.body.append(root);
  const r = createRoot(root);
  await act(async () => r.render(what));
  return { root, done: () => act(async () => (r.unmount(), root.remove())) };
}
/** The menu opened from the button that says `chosen`. */
async function open(root: HTMLElement, chosen: string): Promise<HTMLElement[]> {
  const button = [...root.querySelectorAll("button")].find((b) => b.textContent!.startsWith(chosen) && b.getAttribute("aria-haspopup") === "listbox");
  assert.ok(button, `a menu showing ${chosen}`);
  await act(async () => button!.click());
  // The menu waits to be measured.
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  return [...document.querySelectorAll('[role="option"]')] as HTMLElement[];
}
/** Each option by its name and its dot's colour, or null. */
const shown = (options: HTMLElement[]) => options.map((o) => [o.textContent, /#[0-9a-f]{6}/.exec(o.querySelector('[aria-hidden="true"]:not(svg)')?.getAttribute("style") ?? "")?.[0] ?? null]);

test("a colour for a choice shows each colour, and picking one sets it", async () => {
  let changed: unknown;
  const at = await draw(<SchemaFieldEditor field={stage} fields={[stage]} fieldIndex={0} totalFields={1} anchorRect={{ top: 0, left: 0, width: 10, height: 10 }} onUpdate={(p) => (changed = p)} onAddEnumValue={() => {}} onMove={() => {}} onClose={() => {}} />);
  const options = await open(document.body, "Green");
  assert.deepEqual(shown(options).filter(([name]) => name === "None" || name === "Red"), [["None", null], ["Red", dotColor("red", false)]]);
  await act(async () => options.find((o) => o.textContent === "Red")!.click());
  assert.match(JSON.stringify(changed), /"value":"won","label":"Won","color":"red"/);
  assert.equal(document.querySelector('[role="listbox"]'), null);
  // The keyboard is back on the button, as a browser leaves it on a select.
  assert.equal(document.activeElement?.getAttribute("aria-haspopup"), "listbox");
  await at.done();
});

test("a filter's value and a rule's colour show theirs", async () => {
  const view = { id: "v", name: "All", layout: "table", filter: [{ field: "stage", operator: "eq", value: "won" }], colors: [{ filter: [{ field: "stage", operator: "eq", value: "lost" }], color: "purple" }] } as unknown as View;
  const at = await draw(<ViewSettings view={view} schema={schema} onChange={() => {}} onClose={() => {}} />);
  assert.deepEqual(shown(await open(at.root, "Won")), [["Choose…", null], ["Won", dotColor("green", false)], ["Lost", null]]);
  await act(async () => (document.querySelector('[aria-selected="true"]') as HTMLElement).click());
  const colours = shown(await open(at.root, "Purple"));
  assert.deepEqual(colours.find(([name]) => name === "Purple"), ["Purple", dotColor("purple", false)]);
  await at.done();
});

test("a form's choices show theirs, as rows and, when there are many, in a list; picking one answers it", async () => {
  const coloured = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `Choice ${i}`, ...(i === 1 ? { color: "blue" } : {}) }));
  const ask = (name: string, n: number) => ({ id: name, name, type: "string", label: name, required: false, choices: coloured(n), constraints: {} });
  const form = { name: "f", title: "F", fields: [ask("few", 3), ask("many", 12)] } as unknown as FormDefinition;
  let told: unknown;
  const at = await draw(<TableForm form={form} bare check={() => []} onSubmit={async (values: unknown) => ((told = values), { ok: true })} {...({} as any)} />);
  const rows = [...at.root.querySelectorAll("fieldset label")] as HTMLElement[];
  assert.deepEqual(shown(rows), [["Choice 0", null], ["Choice 1", dotColor("blue", false)], ["Choice 2", null]]);
  // The list is a box named by its question, and doesn't open as focus comes to it.
  const box = at.root.querySelector('[role="combobox"]') as HTMLElement;
  assert.equal(box.getAttribute("aria-label"), "many");
  await act(async () => box.focus());
  assert.equal(document.querySelector('[role="listbox"]'), null);
  const options = await open(at.root, "Choose");
  assert.deepEqual(shown(options)[2], ["Choice 1", dotColor("blue", false)]);
  await act(async () => options[2]!.click());
  assert.equal((at.root.querySelector('[role="combobox"]') as HTMLElement).textContent, "Choice 1");
  await at.done();
});
