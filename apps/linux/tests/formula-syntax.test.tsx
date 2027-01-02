import type * as Gtk from "@gtkx/gi/gtk";
import { GtkWindow } from "@gtkx/jsx/gtk";
import { cleanup, render, screen, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";

// How formulas are written is the reader's choice, which the app gives the table it shows.

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "table-syntax-"));
  cpSync(join(fixturesDir()!, "household-budget.table"), join(root, "household-budget.table"), { recursive: true });
});
afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const shown = (formulaSyntax?: "excel" | "stored") => (
  <GtkWindow defaultWidth={1600} defaultHeight={700}>
    <TableFile path={join(root, "household-budget.table")} {...(formulaSyntax ? { formulaSyntax } : {})} />
  </GtkWindow>
);

/** What its header says of the quarter's total, as it's pointed at. */
async function quarter(): Promise<string> {
  const header = (await screen.findAllByText("F Q1")).find((w) => w.getTooltipText()) as Gtk.Label;
  return header.getTooltipText()!;
}

it("writes formulas as a spreadsheet does, or as the file stores them, and changes as it's told to", async () => {
  const { rerender } = await render(shown());
  expect(await quarter()).toContain("jan + feb + mar");
  await rerender(shown("stored"));
  await waitFor(async () => expect(await quarter()).toContain("(+ jan feb mar)"));
});
