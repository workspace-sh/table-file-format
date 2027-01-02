import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { parseTable } from "@workspace.sh/table-core/parser";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// A row shown as a card has the row's own menu (table-ui/shared's cardActions), however it's shown.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-card-menus-"));
  bundle = join(dir, "projects.table");
  cpSync(join(fixturesDir()!, "projects.table"), bundle, { recursive: true });
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const onDisk = () => parseTable(join(bundle, "tables", "projects"));

/** The projects in one view of the layout asked for. */
async function open(layout: "gallery" | "board" | "list" | "calendar") {
  const file = join(bundle, "tables", "projects", "views.json");
  const of = { gallery: {}, board: { group: { field: "status" } }, list: {}, calendar: { calendar_field: "launched" } }[layout];
  writeFileSync(file, JSON.stringify([{ id: "mine", name: "Mine", layout, ...of }]));
  await render(<App library={await loadLibrary([bundle])} initialTable="projects/projects" initialView="mine" />);
}

/** The button a card's menu hangs from: its card is what it's laid over. */
async function menuOf(title: string): Promise<Gtk.MenuButton> {
  for (let w: Gtk.Widget | null = (await screen.findAllByText(title))[0]!; w; w = w.getParent()) {
    if (!(w instanceof Gtk.Overlay)) continue;
    for (let c = w.getFirstChild(); c; c = c.getNextSibling()) if (c instanceof Gtk.MenuButton && c.getTooltipText() === "Row Actions") return c;
  }
  throw new Error(`no menu over ${title}`);
}

const controllersOf = (w: Gtk.Widget) => {
  const all = w.observeControllers();
  return Array.from({ length: all.getNItems() }, (_, i) => all.getItem(i));
};
const rightClick = async (button: Gtk.MenuButton) => {
  await fireEvent(controllersOf(button.getParent()!).find((c): c is Gtk.GestureClick => c instanceof Gtk.GestureClick && c.getButton() === 3)!, "pressed", 1, 5, 5);
  await waitFor(() => expect(button.getPopover()?.getVisible()).toBe(true));
};
const labels = (button: Gtk.MenuButton) => {
  const found: string[] = [];
  const model = (button.getPopover() as Gtk.PopoverMenu).getMenuModel()!;
  for (let s = 0; s < model.getNItems(); s++) {
    const section = model.getItemLink(s, "section")!;
    for (let i = 0; i < section.getNItems(); i++) found.push(section.getItemAttributeValue(i, "label", null)!.getString()[0]);
  }
  return found;
};

describe("a card's menu on Linux", () => {
  it.each(["gallery", "board", "list", "calendar"] as const)("is the row's, right-clicked in a %s", async (layout) => {
    await open(layout);
    const row = (await onDisk()).rows.find((r) => r.launched && r.status)!;
    // A calendar opens on the month it has the most to show in: a row of that month.
    const title = layout === "calendar" ? ((screen.getAllByName("calendar-bar")[0] as Gtk.Box).getTooltipText() ?? "") : String(row.title);
    const id = (await onDisk()).rows.find((r) => r.title === title)!.id;
    const button = await menuOf(title);
    await rightClick(button);
    expect(labels(button).slice(1)).toEqual(["Hide Row", "Delete Row"]);
    expect(labels(button)[0]).toMatch(/^(Open|Add) Page$/);

    await act(() => void button.activateAction("row.hide", null));
    await waitFor(async () => expect((await onDisk()).views[0]!.hidden).toEqual([id]), { timeout: 5000 });
    await waitFor(() => expect(screen.queryAllByText(title)).toEqual([]));
  });

  it("deletes the row it's over, and says so", async () => {
    await open("gallery");
    const button = await menuOf("Search v2");
    await rightClick(button);
    await act(() => void button.activateAction("row.delete", null));
    expect(await screen.findByText("“Search v2” deleted")).toBeTruthy();
  });

  it("opens from the keyboard, with the card chosen", async () => {
    await open("list");
    const button = await menuOf("Search v2");
    const card = button.getParent()!;
    const key = controllersOf(card).find((c): c is Gtk.EventControllerKey => c instanceof Gtk.EventControllerKey)!;
    await fireEvent(key, "key-pressed", Gdk.KEY_F10, 0, 0);
    expect(button.getPopover()).toBeNull();
    await fireEvent(key, "key-pressed", Gdk.KEY_F10, 0, Gdk.ModifierType.SHIFT_MASK);
    await waitFor(() => expect(button.getPopover()?.getVisible()).toBe(true));
  });
});
