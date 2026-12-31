import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { act, cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// A form's settings say which of the file's tables its answers are saved in: choosing another moves the form there, and shows it.

let root: string;
let path: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "save-answers-"));
  path = join(root, "survey.table");
  const table = (name: string, title: string, fields: object[], views: object[], rows: object[]) => {
    const dir = join(path, "tables", name);
    mkdirSync(join(dir, "rows"), { recursive: true });
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ title }));
    writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields }));
    writeFileSync(join(dir, "views.json"), JSON.stringify(views));
    writeFileSync(join(dir, "rows", "0001.ndjson"), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
  };
  mkdirSync(path);
  writeFileSync(join(path, "meta.json"), JSON.stringify({ title: "Survey", tables: ["answers", "people"] }));
  table("answers", "Answers", [{ id: "aaaaaaaaaaaaa", name: "name", type: "string", title: "Your name" }], [{ id: "viewformaaaaa", name: "Sign up", layout: "form", fields: ["name"], form: { title: "Sign up" } }], [{ id: "a".repeat(26), name: "Ada" }]);
  table("people", "People", [{ id: "bbbbbbbbbbbbb", name: "city", type: "string", title: "City" }], [{ id: "viewallaaaaaa", name: "All", layout: "table" }], [{ id: "b".repeat(26), city: "Cork" }]);
});
afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const views = (name: string) => (JSON.parse(readFileSync(join(path, "tables", name, "views.json"), "utf8")) as { id: string; layout: string }[]).map((v) => `${v.id} ${v.layout}`);
async function choice(): Promise<Adw.ComboRow> {
  let at: Gtk.Widget | null = (await screen.findByText("Save Answers In")) as unknown as Gtk.Widget;
  while (at && !(at instanceof Adw.ComboRow)) at = at.getParent();
  return at as Adw.ComboRow;
}
const options = (row: Adw.ComboRow) => Array.from({ length: row.getModel()!.getNItems() }, (_, i) => (row.getModel() as Gtk.StringList).getString(i));
const show = async () => {
  await render(<AdwApplication><AdwApplicationWindow defaultWidth={1000} defaultHeight={800}><TableFile path={path} /></AdwApplicationWindow></AdwApplication>, { container: rootElement });
  await screen.findAllByText("Your name");
  await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "View Settings" }));
};
const choose = async (label: string) => {
  const row = await choice();
  await act(() => row.setSelected(options(row).indexOf(label)));
};

describe("Save Answers In, on Linux", () => {
  it("lists the file's tables, then New Table, on the one it saves in now", async () => {
    await show();
    const row = await choice();
    expect(options(row)).toEqual(["Answers", "People", "New Table"]);
    expect(row.getSelected()).toBe(0);
  }, 30_000);

  it("choosing another table moves the form there and shows it, still on that table in the settings", async () => {
    await show();
    await choose("People");
    await waitFor(() => expect(views("people")).toContain("viewformaaaaa form"), { timeout: 10_000 });
    expect(views("answers").some((v) => v.includes("viewformaaaaa"))).toBe(false);
    // Its answers stay where they were, and its question is a column of the table it moved to.
    expect(readFileSync(join(path, "tables", "answers", "rows", "0001.ndjson"), "utf8")).toContain("Ada");
    expect(readFileSync(join(path, "tables", "people", "schema.json"), "utf8")).toContain("Your name");
    await waitFor(async () => expect((await screen.findAllByText("Your name")).some((w) => w.getMapped())).toBe(true));
    const row = await choice();
    expect(options(row)[row.getSelected()]).toBe("People");
  }, 30_000);

  it("New Table makes one, named after the form", async () => {
    await show();
    await choose("New Table");
    await waitFor(() => expect(existsSync(join(path, "tables", "sign-up", "views.json"))).toBe(true), { timeout: 10_000 });
    expect(views("sign-up")).toContain("viewformaaaaa form");
    const row = await choice();
    await waitFor(() => expect(options(row)).toEqual(["Answers", "People", "Sign up", "New Table"]));
    expect(options(row)[row.getSelected()]).toBe("Sign up");
  }, 30_000);
});
