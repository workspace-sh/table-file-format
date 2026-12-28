import * as Gtk from "@gtkx/gi/gtk";
import { AdwWindow } from "@gtkx/jsx/adw";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";
import { clickFresh } from "./clickFresh.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "table-adding-"));
  cpSync(join(fixturesDir()!, "signups.table"), join(root, "signups.table"), { recursive: true });
  const views = join(root, "signups.table", "tables", "signups", "views.json");
  const [first, ...rest] = JSON.parse(readFileSync(views, "utf8"));
  writeFileSync(views, JSON.stringify([{ ...first, filter: undefined, group: undefined, sort: [{ field: "name", direction: "asc" }] }, ...rest]));
});
afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const shown = async (text: string) => (await screen.findAllByText(text)).find((w) => w.getMapped())!;
const top = async (text: string) => {
  const widget = await shown(text);
  const [, bounds] = widget.computeBounds(widget.getRoot() as unknown as Gtk.Widget);
  return bounds.getY();
};

it("keeps a new row at the end while it's typed into, and sorts it once another row is chosen", async () => {
  await render(
    <AdwWindow defaultWidth={1000} defaultHeight={700}>
      <TableFile path={join(root, "signups.table")} />
    </AdwWindow>,
  );
  const other = "Ingrid Solheim";
  await userEvent.click(await shown("+ New row"));
  // Its first cell is open for typing.
  const typing = await waitFor(async () => {
    const at = ((await shown(other)).getRoot() as Gtk.Window).getFocus();
    expect(at).toBeInstanceOf(Gtk.Text);
    return at as Gtk.Text;
  });
  await userEvent.type(typing, "Aaa");
  await userEvent.keyboard(typing, "{Enter}");
  await waitFor(async () => expect(await top("Aaa")).toBeGreaterThan(await top(other)));
  await clickFresh(() => shown(other));
  // The row pressed is the one opened, though the rows moved under it: its name is in the editor.
  await waitFor(async () => {
    const at = ((await shown("Aaa")).getRoot() as Gtk.Window).getFocus() as Gtk.Text;
    expect(at.getText()).toBe(other);
    const [, entry] = at.computeBounds(at.getRoot() as unknown as Gtk.Widget);
    expect(await top("Aaa")).toBeLessThan(entry.getY());
  });
});
