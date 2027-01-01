import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// A list, a board or a gallery of a thousand rows makes only those near the screen (#1159), and is otherwise like any other.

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
  views.push({ id: "longboard0000", name: "Shelves", layout: "board", board_field: "genre", fields: ["title", "author"] });
  views.push({ id: "longgallery00", name: "Covers", layout: "gallery", fields: ["title", "author", "year"] });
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
/** What's drawn is where the scroller is: just scrolled, it's still as it was, and would be looked at for what it was. */
function expectDrawn(scroller: Gtk.ScrolledWindow): void {
  const content = scroller.getChild()!.getFirstChild()!;
  const [known, bounds] = content.computeBounds(scroller);
  expect(known).toBe(true);
  expect(Math.abs(bounds.getY() - content.getMarginTop() + scroller.getVadjustment().getValue())).toBeLessThan(1);
}
/** The made rows on screen: each one's number, and how far down the page it is. */
function onScreen(scroller: Gtk.ScrolledWindow): { number: number; top: number; height: number }[] {
  expectDrawn(scroller);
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

/** Where the made cards on screen are, by their left edge: a board's columns, or a gallery's. */
function columnsOnScreen(scroller: Gtk.ScrolledWindow): { top: number; height: number; number: number }[][] {
  expectDrawn(scroller);
  const page = scroller.getVadjustment().getPageSize();
  const columns = new Map<number, { top: number; height: number; number: number }[]>();
  for (const label of made()) {
    const [, bounds] = buttonOf(label).computeBounds(scroller);
    if (bounds.getHeight() <= 0 || bounds.getY() + bounds.getHeight() <= 0 || bounds.getY() >= page) continue;
    const x = Math.round(bounds.getX());
    columns.set(x, [...(columns.get(x) ?? []), { top: bounds.getY(), height: bounds.getHeight(), number: Number(label.getLabel().slice(5)) }]);
  }
  return [...columns].sort(([a], [b]) => a - b).map(([, cards]) => cards.sort((a, b) => a.top - b.top));
}
/** Each column full from the top of the page to its foot, its cards `gap` apart. */
function expectColumnsFull(scroller: Gtk.ScrolledWindow, gap: number, head = 60): ReturnType<typeof columnsOnScreen> {
  const columns = columnsOnScreen(scroller);
  const page = scroller.getVadjustment().getPageSize();
  expect(columns.length).toBeGreaterThan(1);
  for (const cards of columns) {
    expect(cards[0]!.top).toBeLessThanOrEqual(head);
    expect(cards.at(-1)!.top + cards.at(-1)!.height).toBeGreaterThanOrEqual(page - 2 * gap);
    cards.slice(1).forEach((card, i) => expect(Math.abs(card.top - cards[i]!.top - cards[i]!.height - gap)).toBeLessThan(1));
  }
  return columns;
}

it("makes a board's cards near the screen, in every column", async () => {
  await open("longboard0000");
  const scroller = scrollerOf((await screen.findAllByText(/^Book \d+$/))[0]!);
  const down = scroller.getVadjustment();
  await waitFor(() => expectColumnsFull(scroller, 8));
  expect(made().length).toBeLessThan(400);
  // As tall as what's in it needs, with nothing left over.
  await waitFor(() => {
    const card = buttonOf(made()[0]!);
    const [, bounds] = card.computeBounds(scroller);
    expect(bounds.getHeight()).toBeGreaterThan(0);
    expect(bounds.getHeight()).toBe(card.measure(Gtk.Orientation.VERTICAL, card.getWidth())[1]);
  });
  const seen = new Set<number>();
  for (let at = 0; at < 4000; at += Math.floor(down.getPageSize() / 2)) {
    down.setValue(at);
    await waitFor(() => expectColumnsFull(scroller, 8));
    for (const number of numbers()) seen.add(number);
  }
  // No card left out on the way: each column's, in order, with none between.
  const order = (await waitFor(() => expectColumnsFull(scroller, 8)))[0]!.map((card) => card.number);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(seen.size).toBeGreaterThan(200);

  // To a column's end and back by the keyboard, and across from a card far down.
  down.setValue(0);
  const start = `Book ${(await waitFor(() => expectColumnsFull(scroller, 8)))[0]![0]!.number}`;
  const window = scroller.getRoot() as unknown as Gtk.Window;
  const has = () => made().find((label) => buttonOf(label) === window.getFocus());
  const first = made().find((label) => label.getLabel() === start)!;
  buttonOf(first).grabFocus();
  await userEvent.keyboard(buttonOf(first), "{End}");
  await waitFor(() => {
    expect(has()).toBeDefined();
    expect(has()!.getLabel()).not.toBe(start);
    expect(down.getValue()).toBeGreaterThan(5000);
  });
  const end = has()!.getLabel();
  await waitFor(() => {
    const [, bounds] = buttonOf(has()!).computeBounds(scroller);
    expect(bounds.getY()).toBeGreaterThanOrEqual(0);
    expect(bounds.getY() + bounds.getHeight()).toBeLessThanOrEqual(down.getPageSize() + 1);
  });
  await userEvent.keyboard(buttonOf(has()!), "{ArrowRight}");
  await waitFor(() => expect(has()?.getLabel()).not.toBe(end));
  await userEvent.keyboard(buttonOf(has()!), "{ArrowLeft}");
  await waitFor(() => expect(has()).toBeDefined());
  await userEvent.keyboard(buttonOf(has()!), "{Home}");
  await waitFor(() => expect(has()?.getLabel()).toBe(start));
}, 60_000);

it("makes a gallery's lines near the screen, and its last card at its end", async () => {
  await open("longgallery00");
  const scroller = scrollerOf((await screen.findAllByText("Book 1"))[0]!);
  const down = scroller.getVadjustment();
  const start = await waitFor(() => expectColumnsFull(scroller, 12));
  const perRow = start.length;
  expect(made().length).toBeLessThan(400);
  // In order, line by line.
  const line = start.map((cards) => cards[1]!.number);
  expect(line).toEqual(Array.from({ length: perRow }, (_, i) => perRow + i + 1));
  down.setValue(5000);
  const there = await waitFor(() => expectColumnsFull(scroller, 12));
  const first = made().find((label) => label.getLabel() === `Book ${there[0]![0]!.number}`)!;
  buttonOf(first).grabFocus();
  await userEvent.keyboard(buttonOf(first), "{End}");
  await waitFor(() => {
    const focus = (scroller.getRoot() as unknown as Gtk.Window).getFocus();
    expect(made().find((label) => buttonOf(label) === focus)?.getLabel()).toBe("Book 1000");
    expect(columnsOnScreen(scroller).flat().map((card) => card.number)).toContain(1000);
  });
}, 60_000);

it("keeps what's on screen where it is when a taller row turns up", async () => {
  // Only the 700th has a page, and its excerpt makes its line of the gallery taller than any before it.
  const rows = readFileSync(join(bundle, "tables/books/rows/0001.ndjson"), "utf8").trimEnd().split("\n");
  const id = (JSON.parse(rows[699]!) as { id: string }).id;
  mkdirSync(join(bundle, "tables/books/bodies"), { recursive: true });
  writeFileSync(join(bundle, "tables/books/bodies", `${id}.md`), "A page long enough to be three lines of its card. ".repeat(8));
  await open("longgallery00");
  const scroller = scrollerOf((await screen.findAllByText("Book 1"))[0]!);
  const down = scroller.getVadjustment();
  const start = await waitFor(() => expectColumnsFull(scroller, 12));
  const perRow = start.length;
  const before = start[0]!;
  const step = before[1]!.top - before[0]!.top;
  // A little above it: made, and not on screen yet.
  const at = Math.floor(699 / perRow) * step - down.getPageSize() - 200;
  const top = Math.floor(at / step) * perRow + 1;
  down.setValue(at);
  const now = await waitFor(() => {
    const columns = expectColumnsFull(scroller, 12);
    expect(columns[0]![0]!.height).toBeGreaterThan(before[0]!.height + 20);
    return columns;
  });
  expect(Math.abs(now[0]![0]!.number - top)).toBeLessThanOrEqual(perRow);
}, 60_000);
