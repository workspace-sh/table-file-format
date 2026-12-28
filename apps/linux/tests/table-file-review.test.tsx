import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkWindow } from "@gtkx/jsx/gtk";
import { act, cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";
import { clickFresh } from "./clickFresh.js";

// Answers held for review (SPEC section 4, "Held entries"): a press on one chooses it, and the bar's
// Add to Table and Delete act on it.
let root: string;
let table: string;
const entry = (id: string, name: string) =>
  JSON.stringify({ id, form: "6ukc6eci5u1cn", received: "2026-12-28T10:00:00Z", reasons: [{ code: "entry.many", details: { most: 20 } }], row: { id, name, email: `${id}@example.com` } });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "table-review-"));
  cpSync(join(fixturesDir()!, "signups.table"), join(root, "signups.table"), { recursive: true });
  table = join(root, "signups.table", "tables", "signups");
  writeFileSync(join(table, "held.ndjson"), `${entry("held1", "Held One")}\n${entry("held2", "Held Two")}\n`);
});
afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const held = () => (existsSync(join(table, "held.ndjson")) ? readFileSync(join(table, "held.ndjson"), "utf8") : "");
const rows = () => readdirSync(join(table, "rows")).map((f) => readFileSync(join(table, "rows", f), "utf8")).join("");
const button = async (name: string) => (await screen.findAllByName(name))[0] as Gtk.Button;

async function review(extraCheckName?: string) {
  await render(
    <GtkWindow defaultWidth={1000} defaultHeight={700}>
      <TableFile path={join(root, "signups.table")} {...(extraCheckName !== undefined ? { extraCheckName } : {})} />
    </GtkWindow>,
  );
  const views = (await screen.findAllByName("table-file-views"))[0] as Gtk.DropDown;
  await act(() => views.setSelected(views.getModel()!.getNItems() - 1));
  await screen.findByText("Held One");
}
const press = (text: string) =>
  clickFresh(async () => (await screen.findAllByText(text)).find((w) => w.getMapped())!);

describe("answers held for review", () => {
  it("adds the answer pressed to the table, and leaves the others held", async () => {
    await review();
    expect((await button("table-file-add-to-table")).getSensitive()).toBe(false);
    await press("Held Two");
    await waitFor(async () => expect((await button("table-file-add-to-table")).getSensitive()).toBe(true));
    // An answer isn't sized: its row has no grip.
    expect(screen.queryAllByName("resize-row-grip")).toHaveLength(0);
    await userEvent.click(await button("table-file-add-to-table"));
    await waitFor(() => expect(rows()).toContain("Held Two"));
    await waitFor(() => expect(held()).not.toContain("Held Two"));
    expect(held()).toContain("Held One");
    expect(rows()).not.toContain("Held One");
    // The picker still names the view on screen, whose name counts what's left.
    const views = (await screen.findAllByName("table-file-views"))[0] as Gtk.DropDown;
    expect((views.getSelectedItem() as Gtk.StringObject).getString()).toBe("To review (1) · Table");
  });

  it("deletes the answer pressed once that's agreed to, without adding it", async () => {
    await review();
    await press("Held One");
    await waitFor(async () => expect((await button("table-file-delete-answer")).getSensitive()).toBe(true));
    await userEvent.click(await button("table-file-delete-answer"));
    let asked: Adw.AlertDialog | undefined;
    await waitFor(async () => {
      asked = (await screen.findAllByRole(Gtk.AccessibleRole.ALERT_DIALOG)).find((w) => w instanceof Adw.AlertDialog) as Adw.AlertDialog | undefined;
      expect(asked).toBeDefined();
    });
    expect(held()).toContain("Held One");
    await userEvent.click((await screen.findAllByText("Delete")).filter((w) => w.isAncestor(asked!)).at(-1)!);
    await waitFor(() => expect(held()).not.toContain("Held One"));
    expect(held()).toContain("Held Two");
    expect(rows()).not.toContain("Held One");
  });

  it("offers the form's stronger check beside answers that came too many at once, by the app's name for it", async () => {
    const views = () => readFileSync(join(table, "views.json"), "utf8");
    await review("Extra Spam Protection");
    await screen.findByText("Extra Spam Protection");
    const check = (await screen.findAllByName("table-file-extra-check"))[0] as Gtk.Switch;
    expect(check.getActive()).toBe(false);
    await act(() => check.setActive(true));
    await waitFor(() => expect(views()).toContain('"extra_check": true'));
    // Turning it on is about what comes next: these still wait.
    expect(held()).toContain("Held One");
    await act(() => check.setActive(false));
    await waitFor(() => expect(views()).not.toContain("extra_check"));
  });

  it("offers no such check where the app has no name for one", async () => {
    await review();
    expect(screen.queryAllByName("table-file-extra-check")).toHaveLength(0);
  });
});
