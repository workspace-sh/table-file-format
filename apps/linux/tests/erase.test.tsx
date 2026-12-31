import type * as Gio from "@gtkx/gi/gio";
import * as GLib from "@gtkx/gi/glib";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixturesDir } from "../src/fixtures.js";

// Erasing from a row's menu (SPEC section 15): the menu is about the cell it
// was opened on, and nothing is erased before the question is answered.

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-erase-"));
  file = join(dir, "crm.table");
  cpSync(join(fixturesDir()!, "crm.table"), file, { recursive: true, dereference: true });
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const show = (erase?: (what: { table: string; row: string; field?: string }[], title: string) => void) =>
  render(<AdwApplication><AdwApplicationWindow defaultWidth={1300} defaultHeight={700}><TableFile path={file} at={{ address: `${file}#table=companies`, n: 1 }} {...(erase ? { erase } : {})} /></AdwApplicationWindow></AdwApplication>, { container: rootElement });

function labels(model: Gio.MenuModel): string[] {
  const out: string[] = [];
  for (let i = 0; i < model.getNItems(); i++) {
    const label = model.getItemAttributeValue(i, "label", GLib.VariantType.new("s"));
    if (label) out.push(label.getString()[0]);
    const section = model.getItemLink(i, "section");
    if (section) out.push(...labels(section));
  }
  return out;
}

/** A right-click on what's drawn at `label`: heard by the row it's in, where it was pressed. */
async function rightClick(text: string): Promise<{ menu: Gtk.PopoverMenu; button: Gtk.MenuButton }> {
  const label = await waitFor(async () => {
    const drawn = (await screen.findAllByText(text)).find((w) => w.getMapped() && w.getWidth() > 0);
    expect(drawn, text).toBeDefined();
    return drawn!;
  });
  let button: Gtk.MenuButton | undefined;
  let row = label.getParent();
  for (; row && !button; row = button ? row : row.getParent()) {
    for (let c = row.getFirstChild(); c; c = c.getNextSibling()) if (c instanceof Gtk.MenuButton && c.getTooltipText() === "Row Actions") button = c;
    if (button) break;
  }
  const [, at] = label.computeBounds(row!);
  const controllers = row!.observeControllers();
  for (let i = 0; i < controllers.getNItems(); i++) {
    const c = controllers.getItem(i);
    if (c instanceof Gtk.GestureClick && c.getButton() === 3) c.emit("pressed", 1, at.getX() + at.getWidth() / 2, at.getY() + at.getHeight() / 2);
  }
  await waitFor(() => expect(button!.getPopover()?.getMapped()).toBe(true));
  return { menu: button!.getPopover() as Gtk.PopoverMenu, button: button! };
}

describe("erasing from a row's menu on Linux", () => {
  it("Erase Cell is about the cell the menu was opened on, whichever that is, and asks first", async () => {
    const erase = vi.fn();
    await show(erase);
    let { menu, button } = await rightClick("Media");
    expect(labels(menu.getMenuModel()!)).toEqual(expect.arrayContaining(["Erase Cell…", "Erase Row…"]));
    // Opened where it was pressed, and not at the row's start.
    expect(menu.getPointingTo()[1].x).toBeGreaterThan(200);
    menu.popdown();
    ({ menu, button } = await rightClick("55%"));
    menu.popdown();
    button.activateAction("row.erase-cell", null);
    await screen.findByText("Erase “Growth” of “Quill & Co” for good?");
    expect(erase).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Erase" }));
    await waitFor(() => expect(erase).toHaveBeenCalledTimes(1));
    const [what, title] = erase.mock.calls[0]!;
    expect(what).toEqual([{ table: "companies", row: "w5bqp8gjqebacfc6gnjgp93a98", field: "growth" }]);
    expect(title).toBe("“Growth” of “Quill & Co”");
  });

  it("Erase Row, cancelled, erases nothing", async () => {
    const erase = vi.fn();
    await show(erase);
    const { menu, button } = await rightClick("Quill & Co");
    menu.popdown();
    button.activateAction("row.erase", null);
    await screen.findByText("Erase “Quill & Co” for good?");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Erase “Quill & Co” for good?")).toBeNull());
    expect(erase).not.toHaveBeenCalled();
  });

  it("whoever may not erase isn't offered it, and still has the cell's note", async () => {
    await show();
    const { menu } = await rightClick("Media");
    const offered = labels(menu.getMenuModel()!);
    expect(offered).toContain("Cell Note…");
    expect(offered.filter((label) => label.startsWith("Erase"))).toEqual([]);
  });
});
