import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkWindow } from "@gtkx/jsx/gtk";
import { act, cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { writeEverything } from "@workspace.sh/table-app/react";
import { parseTable } from "@workspace.sh/table-core/parser";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";

// What's typed is kept however its editor goes (D65): only Escape and Cancel let it go.
let dir: string;
let bundle: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "typing-kept-"));
  bundle = join(dir, "projects.table");
  cpSync(join(fixturesDir()!, "projects.table"), bundle, { recursive: true });
});
afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const row = async () => (await parseTable(join(bundle, "tables", "tasks"))).rows.find((r) => r.id === "ytjc8tj8w8ftnbf9h86s5k9jfk");
const typeInCell = async (text: string) => {
  // The view is drawn afresh once as the file opens, and a press on the first drawing goes nowhere: pressed until the cell opens.
  await waitFor(async () => {
    await userEvent.click(await screen.findByText("Land .table extension"));
    await screen.findByDisplayValue("Land .table extension", { timeout: 300 });
  }, { timeout: 5000 });
  const entry = (await screen.findByDisplayValue("Land .table extension")) as Gtk.Entry;
  await userEvent.clear(entry);
  await userEvent.type(entry, text);
  return entry;
};
const openFile = () =>
  render(
    <GtkWindow defaultWidth={1000} defaultHeight={700}>
      <TableFile path={bundle} at={{ address: `${bundle}#table=tasks&view=juycicwios88m`, n: 1 }} />
    </GtkWindow>,
  );

describe("what's typed is kept", () => {
  it("in a cell, as its file is left", async () => {
    await openFile();
    await typeInCell("Typed and left");
    await cleanup();
    await waitFor(async () => expect((await row())?.title).toBe("Typed and left"));
  });

  it("in a cell, as the app is about to go, still open to go on with; Escape then puts back what was there", async () => {
    await openFile();
    const entry = await typeInCell("Typed so far");
    await act(() => writeEverything());
    expect((await row())?.title).toBe("Typed so far");
    expect(entry.getText()).toBe("Typed so far");
    await userEvent.keyboard(entry, "{Escape}");
    await waitFor(async () => expect((await row())?.title).toBe("Land .table extension"));
  });

  it("in a column's title typed and not applied, as its settings close with the table", async () => {
    await openFile();
    let title: Adw.EntryRow | undefined;
    await waitFor(async () => {
      if (screen.queryAllByText("Description").length === 0) await userEvent.click(await screen.findByText("status"));
      title = (await screen.findAllByRole(Gtk.AccessibleRole.LIST_ITEM)).find((w) => w instanceof Adw.EntryRow && w.getTitle() === "Title") as Adw.EntryRow | undefined;
      expect(title).toBeDefined();
    });
    await userEvent.type(title!, "State");
    await cleanup();
    await waitFor(async () => expect((await parseTable(join(bundle, "tables", "tasks"))).schema.fields.find((f) => f.name === "status")?.title).toBe("State"));
  });
});
