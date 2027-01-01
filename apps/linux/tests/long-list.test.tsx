import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// A list of a thousand rows makes only those near the screen (#1159), and is otherwise a list like any other.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-long-"));
  bundle = join(dir, "library.table");
  cpSync(join(fixturesDir()!, "library.table"), bundle, { recursive: true });
  const rows = join(bundle, "tables/books/rows/0001.ndjson");
  // Each title its place, so a row says where it is.
  const lines = readFileSync(rows, "utf8").trimEnd().split("\n");
  writeFileSync(rows, `${lines.map((line, i) => JSON.stringify({ ...(JSON.parse(line) as object), title: `Book ${i + 1}` })).join("\n")}\n`);
  const path = join(bundle, "tables/books/views.json");
  const views = JSON.parse(readFileSync(path, "utf8")) as object[];
  views.push({ id: "longlist00000", name: "Everything", layout: "list", fields: ["title", "author"] });
  views.push({ id: "longgroups000", name: "Genres", layout: "list", fields: ["title", "author"], group: { field: "genre" } });
  writeFileSync(path, JSON.stringify(views));
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const open = async (view: string) => render(<App library={await loadLibrary([bundle])} initialTable="library/books" initialView={view} />);
const made = () => screen.queryAllByText(/^Book \d+$/) as Gtk.Label[];
const numbers = () => made().map((label) => Number(label.getLabel().slice(5)));
const scrollerOf = (widget: Gtk.Widget) => widget.getAncestor(Gtk.ScrolledWindow) as Gtk.ScrolledWindow;
const buttonOf = (label: Gtk.Widget) => label.getAncestor(Gtk.Button) as Gtk.Button;
/** The made rows on screen: each one's number, and how far down the page it is. */
function onScreen(scroller: Gtk.ScrolledWindow): { number: number; top: number; height: number }[] {
  const page = scroller.getVadjustment().getPageSize();
  return made()
    .map((label) => {
      const [, bounds] = buttonOf(label).computeBounds(scroller);
      return { number: Number(label.getLabel().slice(5)), top: bounds.getY(), height: bounds.getHeight() };
    })
    .filter((row) => row.height > 0 && row.top + row.height > 0 && row.top < page)
    .sort((a, b) => a.top - b.top);
}
/** The page is full of rows, one under the other. */
function expectFull(scroller: Gtk.ScrolledWindow): void {
  const rows = onScreen(scroller);
  const page = scroller.getVadjustment().getPageSize();
  expect(rows[0]!.top).toBeLessThanOrEqual(12);
  expect(rows.at(-1)!.top + rows.at(-1)!.height).toBeGreaterThanOrEqual(page - 50);
  rows.slice(1).forEach((row, i) => expect(Math.abs(row.top - rows[i]!.top - rows[i]!.height)).toBeLessThan(1));
}

it("makes the rows near the screen, wherever it's scrolled, and is as long as all of them", async () => {
  await open("longlist00000");
  const scroller = scrollerOf((await screen.findAllByText("Book 1"))[0]!);
  const down = scroller.getVadjustment();
  await waitFor(() => expectFull(scroller));
  expect(made().length).toBeLessThan(120);
  const tall = onScreen(scroller)[0]!.height;
  expect(down.getUpper()).toBeGreaterThan(1000 * tall);
  expect(down.getUpper()).toBeLessThan(1000 * tall + 100);

  down.setValue(500 * tall);
  await waitFor(() => {
    expectFull(scroller);
    expect(Math.abs(onScreen(scroller)[0]!.number - 501)).toBeLessThanOrEqual(1);
  });
  expect(made().length).toBeLessThan(150);

  down.setValue(down.getUpper());
  await waitFor(() => expect(onScreen(scroller).at(-1)!.number).toBe(1000));
  down.setValue(0);
  await waitFor(() => {
    expectFull(scroller);
    expect(onScreen(scroller)[0]!.number).toBe(1);
  });
}, 60_000);

it("takes the keyboard to rows that aren't made, and keeps the one that has it", async () => {
  await open("longlist00000");
  const first = buttonOf((await screen.findAllByText("Book 1"))[0]!);
  const scroller = scrollerOf(first);
  const has = () => {
    const focus = (scroller.getRoot() as unknown as Gtk.Window).getFocus();
    return made().find((label) => buttonOf(label) === focus)?.getLabel();
  };
  await waitFor(() => expectFull(scroller));
  first.grabFocus();
  await userEvent.keyboard(first, "{End}");
  await waitFor(() => {
    expect(has()).toBe("Book 1000");
    expect(onScreen(scroller).at(-1)!.number).toBe(1000);
  });
  await userEvent.keyboard(buttonOf(screen.queryAllByText("Book 1000")[0]!), "{ArrowUp}");
  await waitFor(() => expect(has()).toBe("Book 999"));

  // Scrolled far away with the wheel, the row with the keyboard is still there, and a key goes on from it.
  scroller.getVadjustment().setValue(0);
  await waitFor(() => expectFull(scroller));
  expect(has()).toBe("Book 999");
  expect(numbers()).not.toContain(900);
  await userEvent.keyboard(buttonOf(screen.queryAllByText("Book 999")[0]!), "{ArrowUp}");
  await waitFor(() => {
    expect(has()).toBe("Book 998");
    expect(onScreen(scroller).map((row) => row.number)).toContain(998);
  });
  await userEvent.keyboard(buttonOf(screen.queryAllByText("Book 998")[0]!), "{Home}");
  await waitFor(() => {
    expect(has()).toBe("Book 1");
    expect(onScreen(scroller)[0]!.number).toBe(1);
  });
}, 60_000);

it("leaves room for its groups' headings", async () => {
  await open("longgroups000");
  const scroller = scrollerOf((await screen.findAllByText(/^Book \d+$/))[0]!);
  const down = scroller.getVadjustment();
  await waitFor(() => expect(onScreen(scroller).length).toBeGreaterThan(5));
  let headings = 0;
  let seen = 0;
  for (let at = 0; at < down.getUpper() - down.getPageSize(); at += Math.floor(down.getPageSize() / 2)) {
    down.setValue(at);
    await waitFor(() => {
      const rows = onScreen(scroller);
      // Every row the same height, one under a heading too.
      expect(new Set(rows.map((row) => row.height)).size).toBe(1);
      // Nothing but rows, and headings between them.
      const gaps = rows.slice(1).map((row, i) => row.top - rows[i]!.top - rows[i]!.height);
      expect(rows[0]!.top).toBeLessThan(60);
      expect(rows.at(-1)!.top + rows.at(-1)!.height).toBeGreaterThan(down.getPageSize() - 60);
      for (const gap of gaps) expect(gap < 1 || (gap > 25 && gap < 50)).toBe(true);
      seen = gaps.filter((gap) => gap > 25).length;
    });
    headings += seen;
  }
  down.setValue(down.getUpper());
  await waitFor(() => expect(down.getUpper() - down.getPageSize() - down.getValue()).toBeLessThan(1));
  expect(headings).toBeGreaterThan(0);
}, 60_000);
