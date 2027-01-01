import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";

// A list that shows every field keeps to its window (#1152): as many as fit, the title readable beside them.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-list-"));
  bundle = join(dir, "library.table");
  cpSync(join(fixturesDir()!, "library.table"), bundle, { recursive: true });
  const path = join(bundle, "tables/books/views.json");
  const views = JSON.parse(readFileSync(path, "utf8")) as object[];
  views.push({ id: "widelist00000", name: "Everything", layout: "list" });
  writeFileSync(path, JSON.stringify(views));
  // A few rows: a list draws every one it has, and a thousand take seconds.
  const rows = join(bundle, "tables/books/rows/0001.ndjson");
  writeFileSync(rows, `${readFileSync(rows, "utf8").split("\n").slice(0, 20).join("\n")}\n`);
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

/** The first row's line: its title's box, then a box for each field shown. */
async function firstRow(): Promise<{ title: Gtk.Widget; fields: number; page: Gtk.ScrolledWindow }> {
  const title = (await screen.findAllByText(TITLE))[0]!;
  const line = title.getParent()!.getParent()!;
  let fields = -1;
  for (let w = line.getFirstChild(); w; w = w.getNextSibling()) fields++;
  let page: Gtk.Widget | null = line;
  while (page && !(page instanceof Gtk.ScrolledWindow)) page = page.getParent();
  return { title, fields, page: page as Gtk.ScrolledWindow };
}
const { title: TITLE, author: AUTHOR } = JSON.parse(readFileSync(join(fixturesDir()!, "library.table/tables/books/rows/0001.ndjson"), "utf8").split("\n")[0]!) as { title: string; author: string };

it("shows as many fields as fit, and the window can be made narrower and wider again", async () => {
  await render(<App library={await loadLibrary([bundle])} initialTable="library/books" initialView="widelist00000" />);
  const window = (await screen.findAllByText(TITLE))[0]!.getRoot() as unknown as Gtk.Window;
  const shown: number[] = [];
  for (const width of [1000, 640, 1000]) {
    window.setDefaultSize(width, 700);
    await waitFor(async () => {
      const { page, title, fields } = await firstRow();
      expect(window.getWidth()).toBe(width);
      // Nothing past the page's edge, and room taken for every field that fits.
      const across = page.getHadjustment();
      expect(across.getUpper()).toBeLessThanOrEqual(across.getPageSize());
      expect(title.getParent()!.getWidth()).toBeGreaterThanOrEqual(200);
      expect(title.getParent()!.getWidth()).toBeLessThan(200 + 156 + 1);
      // A value that fits its place is drawn whole.
      const author = (await screen.findAllByText(AUTHOR))[0] as Gtk.Label;
      expect(author.getLayout().isEllipsized()).toBe(false);
      shown.push(fields);
    });
  }
  const [wide, narrow, wider] = [shown[0]!, shown[1]!, shown[2]!];
  expect(narrow).toBeLessThan(wide);
  expect(wider).toBeGreaterThanOrEqual(wide);
});
