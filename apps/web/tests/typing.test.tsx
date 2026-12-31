// What's typed is kept however its editor goes (table-ui's typing.ts, D65): the table left, another table or view
// shown, its row drawn as another, the app sent away from. Only cancelling lets it go.
import "../../../packages/app/src/testing/web";
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import { derive, embedFilesWith, readTableFileWith, type EmbedShown } from "@workspace.sh/table-app";
import { useEmbeddedTable, type EmbeddedTable } from "@workspace.sh/table-app/react";
import { memoryFs, readBundle, writeBundleTo, type TableFs } from "@workspace.sh/table-core/io";
import type { ParsedBundle, ParsedTable, Row } from "@workspace.sh/table-core";
import { BodyEditor, CellEditorContext, EditRow, TableView, ViewSettings, type CellEditor, type CellEditSession } from "@workspace.sh/table-ui";
import { FORMULA_DIALECT } from "@workspace.sh/table-ui/shared";
import { FormulaCellPanel, SchemaFieldEditor } from "../../../packages/ui/src/SchemaEditor";

const AT = "/docs/people.table";
const table = (rows: Row[], more: Partial<ParsedTable> = {}): ParsedTable => ({
  path: "",
  schema: {
    fields: [
      { id: "f1", name: "name", type: "string" },
      { id: "f2", name: "age", type: "number" },
      { id: "f3", name: "tags", type: "array" },
      { id: "f4", name: "next", type: "number", computed: { expr: "(+ age 1)", dialect: FORMULA_DIALECT } },
    ],
  },
  rows,
  views: [
    { id: "v1", name: "All", layout: "table" },
    { id: "v2", name: "Other", layout: "table" },
  ],
  meta: {},
  ...more,
});

interface Drawn {
  at: () => EmbeddedTable;
  /** Everything on the page goes, as Back leaves a file. */
  leave: () => Promise<void>;
  /** A table's rows as its file has them. */
  saved: (name?: string) => Promise<ParsedTable>;
  cell: (row: string, name: string) => HTMLElement;
}

/** The file open, as an app has it: its table drawn by table-ui's own view, over the state that writes it. */
async function open(draw?: (t: EmbeddedTable) => ReactNode, editor?: CellEditor): Promise<Drawn> {
  const fs: TableFs = memoryFs();
  const people = table([{ id: "a", name: "Ada", age: 36 }, { id: "b", name: "Bo", age: 41, tags: ["x"] }]);
  const places = table([{ id: "a", name: "Oslo", age: 1 }]);
  await writeBundleTo(fs, AT, { path: AT, meta: { tables: ["people", "places"] }, tables: { people, places } } as ParsedBundle);
  const read = (await readTableFileWith(fs, AT)) as EmbedShown;
  assert.equal(read.kind, "shown");
  let now: EmbeddedTable | undefined;
  let rows: Row[] = [];
  function File() {
    const t = useEmbeddedTable(read, embedFilesWith(fs));
    now = t;
    const { table: shown, view } = derive(t.state);
    rows = derive(t.state).shown.rows;
    return (
      <CellEditorContext.Provider value={editor ?? null}>
        <div data-table={t.tableName}>
          <TableView key={t.state.active} tableKey={t.state.active} view={view} schema={shown.schema} rows={rows} allRows={rows} cells={shown.cells} relatedTables={t.related} {...t.callbacks} />
        </div>
        {draw?.(t)}
      </CellEditorContext.Provider>
    );
  }
  let shut: () => void = () => {};
  function App() {
    const [shown, setShown] = useState(true);
    shut = () => setShown(false);
    return shown ? <File /> : null;
  }
  const page = document.createElement("div");
  document.body.replaceChildren(page);
  const root = createRoot(page);
  await act(async () => root.render(<App />));
  return {
    at: () => now!,
    leave: async () => {
      await act(async () => shut());
      await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    },
    saved: async (name = "people") => (await readBundle(fs, AT)).tables[name]!,
    cell: (row, name) => {
      const text = String(rows.find((r) => r.id === row)![name]);
      const leaf = [...page.querySelectorAll<HTMLElement>("*")].find((el) => el.childElementCount === 0 && el.textContent === text);
      assert.ok(leaf, `${row}.${name} (${text}) is drawn in: ${page.textContent}`);
      return leaf;
    },
  };
}

const click = (el: HTMLElement) => act(async () => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true })) as never);
const box = () => {
  const el = document.querySelector<HTMLInputElement>("[data-table] input, [data-table] textarea");
  assert.ok(el, "it's being typed in");
  return el;
};
const type = (el: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
const press = (el: HTMLElement, key: string) => act(async () => void el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
/** Open a cell to type in: selected by one click, edited by the next. */
const edit = async (d: Drawn, row: string, name: string) => {
  await click(d.cell(row, name));
  await click(d.cell(row, name));
  return box();
};

for (const name of ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver", "IntersectionObserver", "MutationObserver", "navigator"]) {
  if (!(name in globalThis) || name === "navigator") Object.defineProperty(globalThis, name, { value: typeof window[name as never] === "function" && !/Observer/.test(name) ? (window[name as never] as (...a: unknown[]) => unknown).bind(window) : window[name as never], configurable: true, writable: true });
}

test("a cell being typed in when its table is left is saved", async () => {
  const d = await open();
  await type(await edit(d, "a", "name"), "Ada L");
  await d.leave();
  assert.equal((await d.saved()).rows[0]!["name"], "Ada L");
});

test("one the column can't hold is kept as typed, and Escape lets go of what's typed", async () => {
  const d = await open();
  await type(await edit(d, "a", "age"), "about 36");
  await d.leave();
  assert.equal((await d.saved()).rows[0]!["age"], "about 36");
  const e = await open();
  const el = await edit(e, "a", "name");
  await type(el, "No");
  await press(el, "Escape");
  await e.leave();
  assert.equal((await e.saved()).rows[0]!["name"], "Ada");
});

test("another table, or another view, gone to: saved in the one it was typed in", async () => {
  const d = await open();
  await type(await edit(d, "a", "name"), "Ada L");
  await act(async () => d.at().dispatch({ type: "showTable", key: d.at().state.active.replace(/people$/, "places") }));
  assert.equal(d.at().tableName, "places");
  await d.leave();
  assert.deepEqual([(await d.saved()).rows[0]!["name"], (await d.saved("places")).rows[0]!["name"]], ["Ada L", "Oslo"]);
  const e = await open();
  await type(await edit(e, "a", "name"), "Ada L");
  await act(async () => e.at().dispatch({ type: "showView", key: e.at().state.active, viewId: "v2" }));
  await e.leave();
  assert.equal((await e.saved()).rows[0]!["name"], "Ada L");
});

test("the app sent away from: saved, and still being typed in; back, Enter saves the rest, and Escape puts back what was there first", async () => {
  for (const [key, name] of [["Enter", "Ada Lovelace"], ["Escape", "Ada"]] as const) {
    const d = await open();
    const el = await edit(d, "a", "name");
    await type(el, "Ada Love");
    await act(async () => d.at().front(false));
    assert.equal((await d.saved()).rows[0]!["name"], "Ada Love");
    assert.equal(box(), el);
    await act(async () => d.at().front(true));
    await type(box(), "Ada Lovelace");
    await press(box(), key);
    await d.leave();
    assert.equal((await d.saved()).rows[0]!["name"], name);
  }
});

test("a plain list, typed", async () => {
  const d = await open();
  await type(await edit(d, "b", "tags"), "x, y");
  await d.leave();
  assert.deepEqual((await d.saved()).rows[1]!["tags"], ["x", "y"]);
});

/** The phone's editor, outside the table: what the table hands it. */
function outside(): { editor: CellEditor; session: () => CellEditSession } {
  let session: CellEditSession | null = null;
  return {
    editor: { select: () => {}, begin: (s) => ((session = s), true), end: () => (session = null), attach: () => {} },
    session: () => session!,
  };
}

test("in the phone's field above the keyboard: Back keeps it, ✕ doesn't, and so with a column's formula", async () => {
  const begin = async (row: string, name: string) => {
    const o = outside();
    const d = await open(undefined, o.editor);
    await click(d.cell(row, name));
    await click(d.cell(row, name));
    assert.ok(o.session(), "it's being edited");
    return { d, o };
  };
  for (const [name, typed, want] of [["name", "Ada L", "Ada L"], ["age", "about", "about"]] as const) {
    const { d, o } = await begin("a", name);
    await act(async () => void o.session().change(typed));
    await d.leave();
    assert.equal((await d.saved()).rows[0]![name], want);
  }
  const shut = await begin("a", "name");
  const kept = shut.o.session();
  await act(async () => void kept.change("Ada L"));
  await act(async () => shut.d.at().front(false));
  assert.equal((await shut.d.saved()).rows[0]!["name"], "Ada L");
  await act(async () => kept.cancel());
  await shut.d.leave();
  assert.equal((await shut.d.saved()).rows[0]!["name"], "Ada");

  // Typed back to what it was, after it was kept: that's what it is.
  const back = await begin("a", "name");
  await act(async () => void back.o.session().change("Ada L"));
  await act(async () => back.d.at().front(false));
  await act(async () => void back.o.session().change("Ada"));
  await back.d.leave();
  assert.equal((await back.d.saved()).rows[0]!["name"], "Ada");

  const f = await begin("a", "next");
  await act(async () => void f.o.session().change("age + 2"));
  await f.d.leave();
  assert.equal((await f.d.saved()).schema.fields[3]!.computed!.expr, "(+ age 2)");
});

const fieldOf = (d: Drawn, name: string) => d.at().state.tables[d.at().state.active]!.schema.fields.find((f) => f.name === name)!;
const input = (label: string) => {
  const el = [...document.querySelectorAll<HTMLInputElement>("input")].find((i) => i.getAttribute("aria-label") === label || i.value === label);
  assert.ok(el, label);
  return el;
};

test("a column's name, its formula and a formula cell's own panel, closed any way but Escape or Cancel", async () => {
  const settings = (name: string) => (t: EmbeddedTable) => {
    const field = t.state.tables[t.state.active]!.schema.fields.find((f) => f.id === name)!;
    return <SchemaFieldEditor field={field} fields={t.state.tables[t.state.active]!.schema.fields} fieldIndex={0} totalFields={4} anchorRect={{ top: 0, left: 0, width: 10, height: 10 }} onUpdate={(p) => t.callbacks.onUpdateField!(field.name, p)} onRename={(to) => t.callbacks.onRenameField!(field.name, to)} onAddEnumValue={() => {}} onMove={() => {}} onClose={() => {}} />;
  };
  const d = await open(settings("f1"));
  await type(input("Name in formulas"), "full_name");
  await d.leave();
  assert.deepEqual([(await d.saved()).schema.fields[0]!.name, (await d.saved()).rows[0]!["full_name"]], ["full_name", "Ada"]);

  const e = await open(settings("f4"));
  await type(input(document.querySelectorAll<HTMLInputElement>("input")[1]!.value), "age + ");
  await e.leave();
  assert.equal((await e.saved()).schema.fields[3]!.computed!.expr, "age +");

  for (const [key, expr] of [["", "(+ age 5)"], ["Escape", "(+ age 1)"]] as const) {
    const panel = (t: EmbeddedTable) => (
      <FormulaCellPanel field={fieldOf({ at: () => t } as Drawn, "next")} row={{ id: "a", age: 36 }} fields={t.state.tables[t.state.active]!.schema.fields} anchorRect={{ top: 0, left: 0, width: 10, height: 10 }} renderValue={(_, v) => String(v)} onSave={(p) => t.callbacks.onUpdateField!("next", p)} onClose={() => {}} />
    );
    const p = await open(panel);
    const el = document.querySelector<HTMLInputElement>("input")!;
    await type(el, "age + 5");
    if (key) await press(el, key);
    await p.leave();
    assert.equal((await p.saved()).schema.fields[3]!.computed!.expr, expr);
  }
});

test("a view's name and a row's page", async () => {
  const d = await open((t) => {
    const { table: shown, view } = derive(t.state);
    return (
      <>
        <ViewSettings view={view} schema={shown.schema} onChange={t.callbacks.onUpdateView!} onClose={() => {}} />
        <BodyEditor rowId="a" rowTitle="Ada" content="" onSave={(content) => t.dispatch({ type: "updateBody", rowId: "a", content, table: t.state.active })} onClose={() => {}} />
      </>
    );
  });
  await type(input("All"), "Everyone");
  await type(document.querySelector<HTMLTextAreaElement>('textarea')!, "Her page.");
  await d.leave();
  const saved = await d.saved();
  assert.deepEqual([saved.views[0]!.name, saved.bodies?.["a"]?.trim()], ["Everyone", "Her page."]);
});

test("a row's sheet, its changes not yet saved: kept as the table is left, and as the app is; discarded after, the row is as it was", async () => {
  const sheet = (t: EmbeddedTable) => {
    const { table: shown, view } = derive(t.state);
    return <EditRow title="Ada" row={shown.rows[0]!} view={view} schema={shown.schema} onSave={(values) => t.dispatch({ type: "editRow", rowId: "a", values })} onClose={() => {}} />;
  };
  const d = await open(sheet);
  await type(input("Ada"), "Ada L");
  await d.leave();
  assert.equal((await d.saved()).rows[0]!["name"], "Ada L");
  const e = await open(sheet);
  await type(input("Ada"), "Ada L");
  await act(async () => e.at().front(false));
  assert.equal((await e.saved()).rows[0]!["name"], "Ada L");
  await type(input("Ada L"), "Ada");
  await e.leave();
  assert.equal((await e.saved()).rows[0]!["name"], "Ada");
});
