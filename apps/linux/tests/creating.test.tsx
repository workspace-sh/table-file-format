import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { parseBundle } from "@workspace.sh/table-core/parser";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// New tables, named where they are, and .table files, named in a dialog, read back from disk.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-new-"));
  bundle = join(dir, "projects.table");
  cpSync(join(fixturesDir()!, "projects.table"), bundle, { recursive: true });
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

async function name(text: string) {
  const entry = (await screen.findAllByRole(Gtk.AccessibleRole.TEXT_BOX)).find((w) => w instanceof Gtk.Entry && w.getPlaceholderText() === "Name") as Gtk.Entry;
  await userEvent.type(entry, text);
  await userEvent.click(await screen.findByText("Create"));
}

describe("making tables and files on Linux", () => {
  it("a new table goes into its bundle and the manifest's order", async () => {
    const library = await loadLibrary([bundle]);
    await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" newFilesIn={dir} />);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New Table in Projects" }));
    // Made already, its name over it with the keyboard in it: what's typed takes the name's place, trimmed.
    expect(await screen.findByText("Projects (projects.table) › Table 3")).toBeDefined();
    const entry = (await screen.findAllByName("table-name"))[0] as Gtk.Entry;
    expect(entry.getPlaceholderText()).toBe("Table 3");
    await waitFor(() => {
      const focused = entry.getRoot()?.getFocus();
      expect(!!focused && (focused === entry || focused.isAncestor(entry))).toBe(true);
    });
    await userEvent.type(entry, "  Reading list ");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(async () => {
      const b = await parseBundle(bundle);
      expect(b.meta.tables).toEqual(["projects", "tasks", "table-3"]);
      expect(b.tables["table-3"]?.meta.title).toBe("Reading list");
    });
    await waitFor(() => expect(screen.queryAllByName("table-name")).toHaveLength(0));
  });

  it("a new .table file is made in the new-files folder", async () => {
    const library = await loadLibrary([bundle]);
    await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" newFilesIn={dir} />);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New .table File" }));
    await name("Garden");
    await waitFor(async () => {
      expect(existsSync(join(dir, "garden.table", "meta.json"))).toBe(true);
      const b = await parseBundle(join(dir, "garden.table"));
      expect(b.meta.title).toBe("Garden");
      expect(Object.keys(b.tables)).toEqual(["garden"]);
    });
  });

  it("with a folder of your own open, a new .table file is made beside it, and never in a folder already there", async () => {
    // No examples library: the app was started on this one folder.
    mkdirSync(join(dir, "garden.table"));
    writeFileSync(join(dir, "garden.table", "keep.txt"), "someone else's");
    const library = await loadLibrary([bundle]);
    await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" />);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New .table File" }));
    await name("Garden");
    await waitFor(async () => {
      expect(existsSync(join(dir, "garden-2.table", "meta.json"))).toBe(true);
      expect((await parseBundle(join(dir, "garden-2.table"))).meta.title).toBe("Garden");
    });
    // The folder that was there is as it was.
    expect(readdirSync(join(dir, "garden.table"))).toEqual(["keep.txt"]);
  });

  it("a blank name makes no file", async () => {
    const library = await loadLibrary([bundle]);
    await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" newFilesIn={dir} />);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New .table File" }));
    await name("   ");
    // A file made would be shown at once; the one open is still open.
    expect(await screen.findByText("Projects (projects.table) › Tasks")).toBeDefined();
    expect(screen.queryByText(/^Projects \(projects\.table\) › (?!Tasks$)/)).toBeNull();
  });

  it("a new view opens its settings, where it's made into what's wanted", async () => {
    const library = await loadLibrary([bundle]);
    await render(<App library={library} initialTable="projects/tasks" initialView="juycicwios88m" />);
    expect(screen.queryByText("Filters")).toBeNull();
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "New View" }));
    expect(await screen.findByText("Filters")).toBeDefined();
  });
});
