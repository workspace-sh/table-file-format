import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { getClassType } from "@gtkx/runtime";
import { GtkWindow } from "@gtkx/jsx/gtk";
import { act, cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { openIndexHost } from "@workspace.sh/table-app/node";
import { parseTable } from "@workspace.sh/table-core/parser";
import { filesOfFolder, readTableArchive } from "@workspace.sh/table-core";
import { bundleToArchive } from "@workspace.sh/table-app";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";
import { clickFresh } from "./clickFresh.js";

// A .table opened as a document of its own: a folder, written back where it
// is, or a single-file .table, edited as its working folder and packed back into it.
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "table-file-"));
  for (const name of ["projects.table", "crm.table"]) cpSync(join(fixturesDir()!, name), join(root, name), { recursive: true });
});
afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const open = (path: string) =>
  render(
    <GtkWindow defaultWidth={1000} defaultHeight={700}>
      <TableFile path={path} />
    </GtkWindow>,
  );
const picker = async (name: string) => (await screen.findAllByName(name))[0] as Gtk.DropDown;
/** The Tables menu, and choosing one of its actions as its entries do. */
const tablesMenu = async () => (await screen.findAllByName("table-file-tables"))[0] as Gtk.MenuButton;
const choose = async (action: string) => {
  const menu = await tablesMenu();
  await act(() => {
    menu.activateAction(`tables.${action}`, null);
  });
};
/** What the menu holds, section by section. */
const entries = async () => {
  const model = ((await tablesMenu()).getPopover() as Gtk.PopoverMenu).getMenuModel()!;
  return Array.from({ length: model.getNItems() }, (_, s) => {
    const section = model.getItemLink(s, "section")!;
    return Array.from({ length: section.getNItems() }, (_, i) => section.getItemAttributeValue(i, "label", null)!.getString()[0]);
  });
};
const pick = (dropDown: Gtk.DropDown, index: number) =>
  act(() => {
    dropDown.setSelected(index);
  });
/** A cell, once it is on screen to stay: the table builds its rows again when it learns its width. */
async function cell(text: string): Promise<Gtk.Widget> {
  let found: Gtk.Widget | null = null;
  await waitFor(async () => {
    const widget = (await screen.findAllByText(text)).find((w) => w.getRoot() !== null && w.getMapped());
    expect(widget).toBeDefined();
    found = widget!;
  });
  return found!;
}
const count = async () => ((await screen.findAllByName("table-file-count"))[0] as Gtk.Label).getLabel();

describe("a .table opened as a document", () => {
  it("opens on its first table, in that table's first view, with the file's tables and its views to choose from", async () => {
    await open(join(root, "projects.table"));
    // projects is the first table of projects.table; its first view is a table of seventeen rows.
    expect(await screen.findByText("Workspace v1")).toBeDefined();
    await waitFor(async () => expect(await count()).toBe("17 of 17 rows"));
    const views = await picker("table-file-views");
    expect((await tablesMenu()).getLabel()).toBe("Projects");
    expect((await entries())[0]).toEqual(["Projects", "Tasks"]);
    expect((views.getModel() as Gtk.StringList).getString(0)).toBe("All projects · Table");
  });

  it("goes to another table, and another view, when they are chosen", async () => {
    await open(join(root, "projects.table"));
    await screen.findByText("Workspace v1");
    await choose("show-1");
    expect(await screen.findByText("Land .table extension")).toBeDefined();
    await waitFor(async () => expect(await count()).toBe("8 of 8 rows"));
    expect(await screen.findByText("+ New row")).toBeDefined();
    // The tasks table's second view is its board: cards, and no table's "+ New row".
    await pick(await picker("table-file-views"), 1);
    await waitFor(() => expect(screen.queryByText("+ New row")).toBeNull());
    expect(await screen.findByText("Land .table extension")).toBeDefined();
    expect((await picker("table-file-views")).getSelected()).toBe(1);
  });

  it("narrows to what is searched for", async () => {
    await open(join(root, "projects.table"));
    await screen.findByText("Workspace v1");
    const search = (await screen.findAllByRole(Gtk.AccessibleRole.SEARCH_BOX))[0] as Gtk.SearchEntry;
    await userEvent.type(search, "Sync engine");
    await waitFor(async () => expect(await count()).toBe("1 of 17 matching"));
    expect(screen.queryByText("Workspace v1")).toBeNull();
  });

  it("adds a view, saved to the folder, and opens a view's settings", async () => {
    await open(join(root, "projects.table"));
    await screen.findByText("Workspace v1");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New View" }));
    await waitFor(async () => expect((await parseTable(join(root, "projects.table", "tables", "projects"))).views).toHaveLength(11));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "View Settings" }));
    expect((await screen.findAllByText("Layout")).length).toBeGreaterThan(0);
  });

  it("saves a cell retyped to the folder", async () => {
    await open(join(root, "projects.table"));
    await clickFresh(() => cell("Workspace v1"));
    const entry = (await screen.findByDisplayValue("Workspace v1")) as Gtk.Entry;
    await userEvent.clear(entry);
    await userEvent.type(entry, "Workspace one");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(async () => expect((await parseTable(join(root, "projects.table", "tables", "projects"))).rows.find((r) => r.id === "xsdxifzn73ohismzm8q5uri8fe")?.title).toBe("Workspace one"));
  });

  it("opens a single-file .table to edit: an edit is saved back into the file, a single file still (D49)", async () => {
    const bundle = await readBundle(nodeFs, join(root, "crm.table"));
    const file = join(root, "single", "crm.table");
    mkdirSync(join(root, "single"));
    writeFileSync(file, await bundleToArchive("crm", { ...bundle, files: await filesOfFolder(nodeFs, join(root, "crm.table")) }));
    await open(file);
    await clickFresh(() => cell("Atlas Freight"));
    const entry = (await screen.findByDisplayValue("Atlas Freight")) as Gtk.Entry;
    await userEvent.clear(entry);
    await userEvent.type(entry, "Atlas Shipping");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(async () => {
      expect(statSync(file).isFile()).toBe(true);
      const saved = await readTableArchive(new Uint8Array(readFileSync(file)));
      expect(saved.tables.companies!.rows.some((r) => r.name === "Atlas Shipping")).toBe(true);
    });
    // Its attachments (the companies' logos) are still in it.
    const saved = await readTableArchive(new Uint8Array(readFileSync(file)));
    expect(Object.keys(saved.files ?? {}).filter((p) => p.includes("/attachments/")).length).toBe(6);
  });

  it("goes where the app says: a table, a view", async () => {
    const path = join(root, "projects.table");
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={path} at={{ address: `${path}#table=tasks&view=mufe9nmjruiq5`, n: 1 }} />
      </GtkWindow>,
    );
    await waitFor(async () => {
      expect((await tablesMenu()).getLabel()).toBe("Tasks");
      expect((await picker("table-file-views")).getSelected()).toBe(1);
    });
  });

  it("goes to a linked row of the same file in place, its page open when it has one", async () => {
    const opened: string[] = [];
    const path = join(root, "projects.table");
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={path} at={{ address: `${path}#table=tasks`, n: 1 }} onOpenLink={(to) => opened.push(to)} />
      </GtkWindow>,
    );
    // A task's project is a linked row of the projects table: this one has a page.
    await clickFresh(() => cell("Table file format spike"));
    await waitFor(async () => expect((await tablesMenu()).getLabel()).toBe("Projects"));
    expect(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Done" })).toBeDefined();
    // Not handed to the app: it was in this file.
    expect(opened).toEqual([]);
  });

  it("a filter added is this reader's own until saved for everyone (D4), and is kept for the next opening", async () => {
    const path = join(root, "projects.table");
    const views = () => JSON.parse(readFileSync(join(path, "tables", "projects", "views.json"), "utf8")) as { id: string; filter?: unknown[] }[];
    const kept: Record<string, string> = {};
    const store = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v), removeItem: (k: string) => void delete kept[k] };
    const opened = await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={path} store={store} />
      </GtkWindow>,
    );
    await screen.findByText("Workspace v1");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "View Settings" }));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Add Filter" }));
    expect(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Save for Everyone" })).toBeDefined();
    // The file is as it was; the filter is kept apart from it, under this file's path.
    expect(views().find((v) => v.id === "juycicwios88m")?.filter).toBeUndefined();
    await waitFor(() => expect(Object.keys(kept).some((k) => k.startsWith(path))).toBe(true));

    const filtered = await count();
    expect(filtered).not.toBe("17 of 17 rows");
    // Saying why rows are missing (#595).
    expect(filtered).toMatch(/ of 17 rows · Filtered by \S/);
    await opened.unmount();

    // Opened again with the same store: still this reader's filter.
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={path} store={store} />
      </GtkWindow>,
    );
    await waitFor(async () => expect(await count()).toBe(filtered));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "View Settings" }));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Save for Everyone" }));
    await waitFor(() => expect(views().find((v) => v.id === "juycicwios88m")?.filter).toHaveLength(1));
  });

  it("shows the rows a view's filter hides, for this reader only, and filters again", async () => {
    const path = join(root, "projects.table");
    const file = join(path, "tables", "projects", "views.json");
    const before = readFileSync(file, "utf8");
    await open(path);
    await cell("Workspace v1");
    const button = () => screen.queryAllByName("table-file-show-all")[0] as Gtk.Button | undefined;
    // Nothing hidden, nothing offered.
    expect(button()).toBeUndefined();
    await pick(await picker("table-file-views"), 1);
    await waitFor(async () => expect(await count()).toMatch(/^\d+ of 17 rows · Filtered by status$/));
    const filtered = await count();
    expect(button()!.getLabel()).toBe("Show All");
    await userEvent.click(button()!);
    await waitFor(async () => expect(await count()).toBe("All 17 rows"));
    expect(button()!.getLabel()).toBe("Filter Again");
    await userEvent.click(button()!);
    await waitFor(async () => expect(await count()).toBe(filtered));
    // The settings are the view's own: opening them puts its filter back.
    await userEvent.click(button()!);
    await waitFor(async () => expect(await count()).toBe("All 17 rows"));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "View Settings" }));
    await waitFor(async () => expect(await count()).toBe(filtered));
    expect(screen.queryByRole(Gtk.AccessibleRole.BUTTON, { name: "Save for Everyone" })).toBeNull();
    // The file is as it was.
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("reads a table of 50,000 rows through its index, as the table app does: shown, counted, and an edit written back to the file", async () => {
    const tasks = join(root, "projects.table", "tables", "tasks");
    let rows = "";
    for (let i = 0; i < 50_000; i++) rows += `{"id":"b${i}","title":"Big ${i}","priority":${i}}\n`;
    writeFileSync(join(tasks, "rows", "0001.ndjson"), rows);
    const path = join(root, "projects.table");
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        {/* The index in this thread, as the table app's tests have it; the app's own is a worker. */}
        <TableFile path={path} at={{ address: `${path}#table=tasks&view=juycicwios88m`, n: 1 }} openIndex={openIndexHost} />
      </GtkWindow>,
    );
    // Sorted by priority, from the index: the first rows, and every row counted.
    await waitFor(async () => expect(await count()).toBe("50,000 of 50,000 rows"), { timeout: 30_000 });
    await clickFresh(() => cell("Big 0"));
    const entry = (await screen.findByDisplayValue("Big 0")) as Gtk.Entry;
    await userEvent.clear(entry);
    await userEvent.type(entry, "Edited through the index");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(() => expect(readFileSync(join(tasks, "rows", "0001.ndjson"), "utf8").split("\n")[0]).toContain("Edited through the index"), { timeout: 30_000 });
    expect(readFileSync(join(tasks, "rows", "0001.ndjson"), "utf8").trimEnd().split("\n")).toHaveLength(50_000);
    // The file's other table is held in memory as ever.
    await choose("show-0");
    expect(await screen.findByText("Workspace v1")).toBeDefined();
  }, 60_000);

  it("a linked row in another .table beside it shows its name, and is handed to the app as that file's address (D47)", async () => {
    // orders.table's orders name a supplier; suppliers.table, beside it, holds them.
    await writeBundleTo(nodeFs, join(root, "suppliers.table"), {
      meta: {},
      tables: { suppliers: { schema: { fields: [{ name: "name", type: "string" }] }, rows: [{ id: "s1", name: "Acme Supplies" }], views: [{ id: "hnmryzi51j6jz", name: "All", layout: "table" }], meta: {} } },
    } as never);
    await writeBundleTo(nodeFs, join(root, "orders.table"), {
      meta: {},
      tables: {
        orders: {
          schema: { fields: [{ name: "title", type: "string" }, { name: "supplier", type: "string", relation: { table: "suppliers", field: "id" } }] },
          rows: [{ id: "o1", title: "First order", supplier: "s1" }],
          views: [{ id: "hnmryzi51j6jz", name: "All", layout: "table" }],
          meta: {},
        },
      },
    } as never);
    const opened: string[] = [];
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={join(root, "orders.table")} onOpenLink={(to) => opened.push(to)} />
      </GtkWindow>,
    );
    // The supplier by its name, read from the file beside it.
    await clickFresh(() => cell("Acme Supplies"));
    expect(opened).toEqual([`${join(root, "suppliers.table")}#table=suppliers&row=s1`]);
    // The file beside it is read, not shown as one of this file's tables.
    expect((await entries())[0]).toHaveLength(1);
  });

  it("says why when it can't be opened", async () => {
    await open(join(root, "nowhere.table"));
    expect(await screen.findByText("“nowhere.table” isn’t there any more.")).toBeDefined();
  });
});

describe("a file's tables, from its Tables menu", () => {
  const tablesOf = (path: string) => (JSON.parse(readFileSync(join(path, "meta.json"), "utf8")) as { tables?: string[] }).tables;
  const answer = async (name: string) => userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name }));
  /** Whether the keyboard is in a field of the dialog on screen. */
  const typingInDialog = () => {
    const dialog = screen.queryAllByRole(Gtk.AccessibleRole.TEXT_BOX).find((w) => w.getMapped() && w.getRoot() && w.getAncestor(getClassType(Adw.Dialog) as never)) as unknown as Gtk.Widget | undefined;
    const focused = dialog?.getRoot()?.getFocus();
    return !!dialog && !!focused && (focused === dialog || focused.isAncestor(dialog));
  };
  const typeName = async (text: string) => {
    const entry = (await screen.findAllByRole(Gtk.AccessibleRole.TEXT_BOX)).find((w) => w.getMapped() && w.getRoot() && w.getAncestor(getClassType(Adw.Dialog) as never)) as unknown as Gtk.Entry;
    await userEvent.clear(entry as never);
    await userEvent.type(entry as never, text);
  };
  /** What a new table is called: typed over its name, above it, where the keyboard already is. */
  const nameNew = async (text: string) => {
    const entry = (await screen.findAllByName("table-name"))[0] as Gtk.Entry;
    await waitFor(() => {
      const focused = entry.getRoot()?.getFocus();
      expect(!!focused && (focused === entry || focused.isAncestor(entry))).toBe(true);
    });
    await userEvent.type(entry, text);
    await userEvent.keyboard(entry, "{Enter}");
  };

  it("is there for a file with one table, and makes, renames and deletes one, each in the file", async () => {
    const path = join(root, "one.table");
    const row = { id: "aaaaaaaaaaaaaaaaaaaaaaaaaa", name: "Ada" };
    mkdirSync(join(path, "tables", "people", "rows"), { recursive: true });
    writeFileSync(join(path, "meta.json"), JSON.stringify({ title: "One", tables: ["people"] }));
    writeFileSync(join(path, "tables", "people", "schema.json"), JSON.stringify({ fields: [{ id: "aaaaaaaaaaaaa", name: "name", type: "string" }] }));
    writeFileSync(join(path, "tables", "people", "meta.json"), JSON.stringify({ title: "People_here" }));
    writeFileSync(join(path, "tables", "people", "rows", "0001.ndjson"), `${JSON.stringify(row)}\n`);
    await open(path);
    await screen.findByText("Ada");
    // Its only table can't be deleted. An underscore is drawn, not read as a mark.
    expect((await tablesMenu()).getLabel()).toBe("People_here");
    expect(await entries()).toEqual([["People__here"], ["New Table…", "Rename Table…"]]);

    await choose("new");
    // Made at once as "Table 2", the keyboard in its name over it: typing is all there is to do.
    await waitFor(async () => expect((await tablesMenu()).getLabel()).toBe("Table 2"));
    await nameNew("Sign-ups");
    await waitFor(async () => expect((await tablesMenu()).getLabel()).toBe("Sign-ups"));
    await waitFor(() => expect(tablesOf(path)).toEqual(["people", "table-2"]), { timeout: 10_000 });
    expect(await entries()).toEqual([["People__here", "Sign-ups"], ["New Table…", "Rename Table…", "Delete Table…"]]);

    await choose("rename");
    await screen.findByText("Rename Table");
    await waitFor(() => expect(typingInDialog()).toBe(true));
    await typeName("Testers");
    await answer("Rename");
    await waitFor(async () => expect((await tablesMenu()).getLabel()).toBe("Testers"));
    // Its title: the name addresses and relations go by stays.
    await waitFor(() => expect(JSON.parse(readFileSync(join(path, "tables", "table-2", "meta.json"), "utf8")).title).toBe("Testers"), { timeout: 10_000 });

    // Deleted once asked, with what goes said; cancelled, nothing is.
    await choose("show-0");
    await choose("delete");
    await screen.findByText("Delete “People_here”?");
    await screen.findByText("The table, with its 1 row, is removed from the file.");
    await answer("Cancel");
    expect((await tablesMenu()).getLabel()).toBe("People_here");
    await choose("delete");
    await answer("Delete");
    await waitFor(async () => expect((await tablesMenu()).getLabel()).toBe("Testers"));
    await waitFor(() => expect(tablesOf(path)).toEqual(["table-2"]), { timeout: 10_000 });
    await waitFor(() => expect(existsSync(join(path, "tables", "people"))).toBe(false), { timeout: 10_000 });
    // And put back whole.
    await userEvent.keyboard(await tablesMenu(), "{Control>}z{/Control}");
    await waitFor(() => expect(readFileSync(join(path, "tables", "people", "rows", "0001.ndjson"), "utf8")).toContain("Ada"), { timeout: 10_000 });
    expect((await entries())[0]).toHaveLength(2);
  }, 60_000);

  it("offers a new table a layout until something is done with it", async () => {
    const path = join(root, "projects.table");
    await open(path);
    await cell("Workspace v1");
    const offered = () => screen.queryAllByName("table-file-choose-layout")[0] as Gtk.MenuButton | undefined;
    const start = (layout: string) =>
      act(() => {
        offered()!.activateAction(`start.${layout}`, null);
      });
    // A table with rows in it is what it is.
    expect(offered()).toBeUndefined();
    await choose("new");
    await nameNew("Plans");
    await waitFor(() => expect(offered()).toBeDefined());
    const views = () => (JSON.parse(readFileSync(join(path, "tables", "table-3", "views.json"), "utf8")) as { layout: string }[]).map((v) => v.layout);
    const fields = () => (JSON.parse(readFileSync(join(path, "tables", "table-3", "schema.json"), "utf8")) as { fields: unknown[] }).fields.length;
    await start("calendar");
    await waitFor(() => expect(views()).toEqual(["calendar"]), { timeout: 10_000 });
    expect(fields()).toBe(2);
    // Another can be chosen, and leaves nothing of the last behind.
    await start("table");
    await waitFor(() => expect(views()).toEqual(["table"]), { timeout: 10_000 });
    expect(fields()).toBe(1);
    // A row in it, and it isn't offered any more.
    await clickFresh(() => cell("+ New row"));
    await waitFor(() => expect(offered()).toBeUndefined());
  }, 60_000);

  it("does the same in a single file", async () => {
    const path = join(root, "single", "crm.table");
    mkdirSync(join(root, "single"));
    writeFileSync(path, await bundleToArchive("crm", { ...(await readBundle(nodeFs, join(root, "crm.table"))), files: await filesOfFolder(nodeFs, join(root, "crm.table")) }));
    const before = Object.keys((await readTableArchive(new Uint8Array(readFileSync(path)))).tables);
    await open(path);
    await tablesMenu();
    await choose("new");
    await nameNew("Testers");
    await waitFor(async () => expect(Object.keys((await readTableArchive(new Uint8Array(readFileSync(path)))).tables).sort()).toEqual([...before, `table-${before.length + 1}`].sort()), { timeout: 10_000 });
    await choose("delete");
    await answer("Delete");
    await waitFor(async () => expect(Object.keys((await readTableArchive(new Uint8Array(readFileSync(path)))).tables).sort()).toEqual([...before].sort()), { timeout: 10_000 });
    expect(statSync(path).isFile()).toBe(true);
  }, 60_000);

  it("offers only the file's tables where it's to look at, and nothing for one table", async () => {
    await render(
      <GtkWindow defaultWidth={1000} defaultHeight={700}>
        <TableFile path={join(root, "projects.table")} readOnly />
      </GtkWindow>,
    );
    await cell("Workspace v1");
    expect(await entries()).toEqual([["Projects", "Tasks"]]);
  });
});

describe("changes made elsewhere", () => {
  it("applies them to the table on screen, without opening it again", async () => {
    const { diffBundle } = await import("@workspace.sh/table-core");
    const path = join(root, "projects.table");
    const before = await readBundle(nodeFs, path);
    const after = structuredClone(before);
    const projects = after.tables["projects"]!;
    const row = projects.rows.find((r) => r["title"] === "Workspace v1")!;
    row["title"] = "Workspace v1, renamed elsewhere";
    const changes = diffBundle(before, after);
    let deliver: (() => void) | null = null;
    function Host() {
      const onChanges = (at: string, hear: (made: typeof changes) => void) => {
        if (at === path) deliver = () => hear(changes);
        return () => {};
      };
      return (
        <GtkWindow defaultWidth={1000} defaultHeight={700}>
          <TableFile path={path} onChanges={onChanges} />
        </GtkWindow>
      );
    }
    await render(<Host />);
    await cell("Workspace v1");
    await act(() => deliver!());
    await cell("Workspace v1, renamed elsewhere");
  });
});
