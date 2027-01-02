import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { loadLibrary } from "@workspace.sh/table-app/node";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import { fixturesDir } from "../src/fixtures.js";
import { clickFresh } from "./clickFresh.js";

// A row's page, opened from the quick list, edited as text, and read back
// as bodies/{id}.md.

let dir: string;
let bundle: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-pages-"));
  bundle = join(dir, "projects.table");
  cpSync(join(fixturesDir()!, "projects.table"), bundle, { recursive: true });
});

afterEach(async () => {
  await cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const page = (name: string) => join(bundle, "tables", "projects", "bodies", `${name}.md`);

async function openList() {
  const library = await loadLibrary([bundle]);
  await render(<App library={library} initialTable="projects/projects" initialView="4bteo61c6agby" />);
}

async function textView(): Promise<Gtk.TextView> {
  let view: Gtk.TextView | undefined;
  await waitFor(async () => {
    view = (await screen.findAllByRole(Gtk.AccessibleRole.TEXT_BOX)).find((w) => w instanceof Gtk.TextView) as Gtk.TextView | undefined;
    expect(view).toBeDefined();
  });
  return view!;
}

const dialogOf = async () => (await screen.findAllByRole(Gtk.AccessibleRole.DIALOG)).find((w) => w instanceof Adw.Dialog && !(w instanceof Adw.AlertDialog)) as Adw.Dialog;

describe("row pages on Linux", () => {
  it("a row with a page opens it, and Done leaves the edit in its file", async () => {
    await openList();
    await userEvent.click(await screen.findByText("Table file format spike"));
    const view = await textView();
    expect(view.getBuffer().text.startsWith("# Table file format spike")).toBe(true);
    await userEvent.type(view, " Edited.");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Done" }));
    await waitFor(() => expect(readFileSync(page("table-file-format-spike--1h38m5st7rwanz3hyjb6dy8igr"), "utf8")).toContain("Edited."));
  });

  it("typing is saved after a pause, with the page still open", async () => {
    await openList();
    await userEvent.click(await screen.findByText("Table file format spike"));
    await userEvent.type(await textView(), " Typed.");
    await waitFor(() => expect(readFileSync(page("table-file-format-spike--1h38m5st7rwanz3hyjb6dy8igr"), "utf8")).toContain("Typed."), { timeout: 5000 });
    expect(await screen.findByText("Saved")).toBeDefined();
  });

  it("a row without a page starts one, saved as a new file", async () => {
    await openList();
    expect(existsSync(page("workspace-v1--xsdxifzn73ohismzm8q5uri8fe"))).toBe(false);
    await userEvent.click(await screen.findByText("Workspace v1"));
    expect(await screen.findByText("bodies/workspace-v1--xsdxifzn73ohismzm8q5uri8fe.md · new")).toBeDefined();
    await userEvent.type(await textView(), "# Plan");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Done" }));
    await waitFor(() => expect(readFileSync(page("workspace-v1--xsdxifzn73ohismzm8q5uri8fe"), "utf8")).toBe("# Plan\n"));
  });

  it("closing the dialog keeps what was typed", async () => {
    await openList();
    await userEvent.click(await screen.findByText("Table file format spike"));
    await userEvent.type(await textView(), " Kept.");
    (await dialogOf()).close();
    await waitFor(() => expect(readFileSync(page("table-file-format-spike--1h38m5st7rwanz3hyjb6dy8igr"), "utf8")).toContain("Kept."));
  });

  it("a page wiped and closed is deleted, and Undo puts its file back", async () => {
    await openList();
    await userEvent.click(await screen.findByText("Table file format spike"));
    const file = page("table-file-format-spike--1h38m5st7rwanz3hyjb6dy8igr");
    const before = readFileSync(file, "utf8");
    (await textView()).getBuffer().text = "";
    // Not as it's typed: a whole page is often pasted over.
    expect(await screen.findByText("Empty: closing deletes it")).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(readFileSync(file, "utf8")).toBe(before);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Done" }));
    await waitFor(() => expect(existsSync(file)).toBe(false));
    expect(await screen.findByText("Page deleted")).toBeDefined();
    await clickFresh(() => screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Undo" }));
    await waitFor(() => expect(readFileSync(file, "utf8")).toBe(before));
  });
});
