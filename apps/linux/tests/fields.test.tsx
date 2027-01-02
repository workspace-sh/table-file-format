import * as Gtk from "@gtkx/gi/gtk";
import * as Adw from "@gtkx/gi/adw";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { rawChoices } from "@workspace.sh/table-core";
import { parseTable } from "@workspace.sh/table-core/parser";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// The field editor and "add a field", through their widgets, read back
// from the file's schema.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-fields-"));
  bundle = join(dir, "projects.table");
  cpSync(join(fixturesDir()!, "projects.table"), bundle, { recursive: true });
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const schemaOnDisk = async () => (await parseTable(join(bundle, "tables", "tasks"))).schema;

async function openTasks() {
  const library = await loadLibrary([bundle]);
  await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" />);
}

/**
 * The entry row titled `title`, in whichever dialog is open, waiting for it:
 * the sidebar's rows are list items too, and are there before the dialog.
 */
async function entryRow(title: string): Promise<Adw.EntryRow> {
  let found: Adw.EntryRow | undefined;
  await waitFor(async () => {
    // An entry row is a list item to accessibility, not a text box.
    const rows = (await screen.findAllByRole(Gtk.AccessibleRole.LIST_ITEM)).filter((w) => w instanceof Adw.EntryRow) as Adw.EntryRow[];
    found = rows.find((r) => r.getTitle() === title);
    expect(found, `entry row "${title}"`).toBeDefined();
  });
  return found!;
}

/** Every widget under `w`. */
function descendants(w: Gtk.Widget): Gtk.Widget[] {
  const out: Gtk.Widget[] = [];
  for (let c = w.getFirstChild(); c; c = c.getNextSibling()) out.push(c, ...descendants(c));
  return out;
}

describe("fields on Linux", () => {
  it("a field's title is edited from its header and saved to the schema", async () => {
    await openTasks();
    await userEvent.click(await screen.findByText("status"));
    const title = await entryRow("Title");
    await userEvent.type(title, "State");
    title.emit("apply");
    await waitFor(async () => {
      expect((await schemaOnDisk()).fields.find((f) => f.name === "status")?.title).toBe("State");
    });
  });

  it("a choice added in the editor is saved, and the schema version goes up", async () => {
    await openTasks();
    const before = (await schemaOnDisk())["schema-version"] ?? 1;
    await userEvent.click(await screen.findByText("status"));
    const add = await entryRow("Add Choice");
    await userEvent.type(add, "blocked");
    add.emit("apply");
    await waitFor(async () => {
      const schema = await schemaOnDisk();
      expect(rawChoices(schema.fields.find((f) => f.name === "status"))).toContain("blocked");
      expect(schema["schema-version"]).toBe(Number(before) + 1);
    });
  });

  it("a choice is moved, labelled and coloured in the editor, and saved as the schema has it", async () => {
    await openTasks();
    const choicesOnDisk = async () => rawChoices((await schemaOnDisk()).fields.find((f) => f.name === "status"));
    await userEvent.click(await screen.findByText("status"));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Move doing Earlier" }));
    await waitFor(async () => expect(await choicesOnDisk()).toEqual(["doing", "todo", "done"]));
    // Opened, the choice's label and colour.
    const choiceRow = async (title: string) => (await screen.findAllByRole(Gtk.AccessibleRole.LIST_ITEM)).find((w) => w instanceof Adw.ExpanderRow && w.getTitle() === title) as Adw.ExpanderRow;
    let row = await choiceRow("todo");
    row.setExpanded(true);
    const within = (w: Gtk.Widget) => {
      for (let p: Gtk.Widget | null = w; p; p = p.getParent()) if (p === row) return true;
      return false;
    };
    const label = (await screen.findAllByRole(Gtk.AccessibleRole.LIST_ITEM)).find((w) => w instanceof Adw.EntryRow && w.getTitle() === "Label" && within(w)) as Adw.EntryRow;
    await userEvent.type(label, "Not started");
    label.emit("apply");
    await waitFor(async () => expect(await choicesOnDisk()).toEqual(["doing", { value: "todo", label: "Not started" }, "done"]));
    // Shown by its label now.
    row = await choiceRow("Not started");
    const colour = descendants(row).find((w) => w instanceof Adw.ComboRow && w.getTitle() === "Colour") as Adw.ComboRow;
    // "None" first, then the schema's colours: Grey, Brown, Red.
    colour.setSelected(3);
    await waitFor(async () => expect(await choicesOnDisk()).toEqual(["doing", { value: "todo", label: "Not started", color: "red" }, "done"]));
  });

  it("a choice that rows hold is removed, and comes out of those rows", async () => {
    await openTasks();
    const held = (await parseTable(join(bundle, "tables", "tasks"))).rows.filter((r) => r.status === "done").length;
    expect(held).toBeGreaterThan(0);
    await userEvent.click(await screen.findByText("status"));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Remove done" }));
    await waitFor(async () => {
      const table = await parseTable(join(bundle, "tables", "tasks"));
      expect(rawChoices(table.schema.fields.find((f) => f.name === "status"))).not.toContain("done");
      expect(table.rows.some((r) => r.status === "done")).toBe(false);
    });
  });

  it("Cancel puts the field back as it was when its editor opened", async () => {
    await openTasks();
    const before = await schemaOnDisk();
    await userEvent.click(await screen.findByText("status"));
    const title = await entryRow("Title");
    await userEvent.type(title, "State");
    title.emit("apply");
    await waitFor(async () => expect((await schemaOnDisk()).fields.find((f) => f.name === "status")?.title).toBe("State"));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Cancel" }));
    await waitFor(async () => expect(await schemaOnDisk()).toEqual(before));
  });

  it("Delete Field in the editor closes it and removes the field", async () => {
    await openTasks();
    await userEvent.click(await screen.findByText("status"));
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Delete Field" }));
    await waitFor(async () => expect((await schemaOnDisk()).fields.some((f) => f.name === "status")).toBe(false));
  });

  it("a field renamed in its editor is renamed in its rows and in the formulas that read it; the editor stays on it", async () => {
    const library = await loadLibrary([bundle]);
    // Active by owner shows every field.
    await render(<App library={library} initialTable="projects/projects" initialView="mufe9nmjruiq5" />);
    const projectsOnDisk = () => parseTable(join(bundle, "tables", "projects"));
    await userEvent.click((await screen.findAllByText("budget"))[0]!);
    const name = await entryRow("Name");
    // A name in use is refused, and says why.
    name.setText("status");
    name.emit("apply");
    await waitFor(async () => expect((await screen.findAllByText(/There's already a field “status”/)).length).toBeGreaterThan(0));
    name.setText("spend");
    name.emit("apply");
    await waitFor(async () => {
      const t = await projectsOnDisk();
      expect(t.schema.fields.find((f) => f.name === "per_month")?.computed?.expr).toBe("(round (/ spend 12) 0)");
      expect(t.rows.some((r) => "spend" in r)).toBe(true);
      expect(t.rows.some((r) => "budget" in r)).toBe(false);
    });
    // Still its editor, now on the new name.
    expect((await entryRow("Name")).getText()).toBe("spend");
  });

  it("a field nobody names is called the next number, its name chosen to be typed over", async () => {
    await openTasks();
    const unnamed = `Field ${(await schemaOnDisk()).fields.length + 1}`;
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Add Field" }));
    const name = (await entryRow("Name")) as Adw.EntryRow;
    expect(name.getText()).toBe(unnamed);
    await waitFor(() => expect([...name.getSelectionBounds()]).toEqual([true, 0, unnamed.length]));
    await userEvent.click((await screen.findAllByRole(Gtk.AccessibleRole.BUTTON, { name: "Add Field" })).at(-1)!);
    await waitFor(async () => expect((await schemaOnDisk()).fields.at(-1)).toMatchObject({ name: unnamed.toLowerCase().replace(" ", "_"), title: unnamed, type: "string" }));
  });

  it("a field added with a name gets a key from it and is saved", async () => {
    await openTasks();
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Add Field" }));
    await userEvent.clear(await entryRow("Name"));
    await userEvent.type(await entryRow("Name"), "Due soon");
    await userEvent.click((await screen.findAllByRole(Gtk.AccessibleRole.BUTTON, { name: "Add Field" })).at(-1)!);
    await waitFor(async () => {
      // With a random id of its own (D62).
      const { id, ...added } = (await schemaOnDisk()).fields.at(-1)!;
      expect(added).toEqual({ name: "due_soon", title: "Due soon", type: "string" });
      expect(id).toMatch(/^[ybndrfg8ejkmcpqxot1uwisza345h769]{13}$/);
    });
  });
});
