import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { bundleToArchive } from "@workspace.sh/table-app";
import { syncedSingleFiles } from "@workspace.sh/table-app/node";
import { filesOfFolder, readTableArchive } from "@workspace.sh/table-core";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixturesDir } from "../src/fixtures.js";
import { clickFresh } from "./clickFresh.js";

// A single-file .table opened as a document, in an app that syncs it too: the sync and the table on
// screen edit one working folder, and a save that can't reach the file is said above the table.

let dir: string;
let file: string;
const cache = process.env.XDG_CACHE_HOME;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "table-file-single-"));
  process.env.XDG_CACHE_HOME = join(dir, "xdg-cache");
  file = join(dir, "crm.table");
  const folder = join(fixturesDir()!, "crm.table");
  writeFileSync(file, await bundleToArchive("crm", { ...(await readBundle(nodeFs, folder)), files: await filesOfFolder(nodeFs, folder) }));
});

afterEach(async () => {
  chmodSync(dir, 0o755);
  await cleanup();
  if (cache === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = cache;
  rmSync(dir, { recursive: true, force: true });
});

const companiesIn = async (path: string) => (await readTableArchive(new Uint8Array(readFileSync(path)))).tables.companies!.rows.map((r) => r.name);
const show = () => render(<AdwApplication><AdwApplicationWindow defaultWidth={1000} defaultHeight={700}><TableFile path={file} at={{ address: `${file}#table=companies`, n: 1 }} /></AdwApplicationWindow></AdwApplication>, { container: rootElement });

async function rename(from: string, to: string) {
  // The table is read before it's on screen: the label is there to find a moment before it can be clicked.
  const onScreen = () =>
    waitFor(async () => {
      const label = (await screen.findAllByText(from)).find((w) => w.getMapped());
      expect(label, `“${from}” on screen`).toBeDefined();
      return label!;
    });
  await clickFresh(onScreen);
  const entry = (await screen.findByDisplayValue(from)) as Gtk.Entry;
  await userEvent.clear(entry);
  await userEvent.type(entry, to);
  await userEvent.keyboard(entry, "{Enter}");
}

/** Someone else's app writes the file: a company renamed. */
async function theyChangeIt() {
  const theirs = await readTableArchive(new Uint8Array(readFileSync(file)));
  const rows = theirs.tables.companies!.rows.map((r) => (r.name === "Fern Studio" ? { ...r, name: "Fern Studios Ltd" } : r));
  writeFileSync(file, await bundleToArchive("crm", { ...theirs, tables: { ...theirs.tables, companies: { ...theirs.tables.companies!, rows } } }));
}

describe("a single-file .table as a document, on Linux", () => {
  it("saves into the file, after the app's sync wrote in it too", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    await syncedSingleFiles.edit(file, async (workDir) => {
      const bundle = await readBundle(nodeFs, workDir);
      await writeBundleTo(nodeFs, workDir, bundle);
    });
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    expect(screen.queryByText(/changed somewhere else|aren’t saved/)).toBeNull();
  }, 60_000);

  it("changed outside the app while it's open: not saved over, not read afresh by the sync, and said above the table", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    await theyChangeIt();
    await expect(syncedSingleFiles.open(file)).rejects.toThrow(/open here/);
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("“crm.table” was changed somewhere else"), { timeout: 15000 });
    expect(await companiesIn(file)).not.toContain("Atlas Shipping");
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Keep my edits as a copy" }));
    const copy = join(dir, "crm (edited here).table");
    await waitFor(() => expect(existsSync(copy)).toBe(true), { timeout: 10000 });
    expect(await companiesIn(copy)).toContain("Atlas Shipping");
    // Read again as they left it, and no longer said.
    await waitFor(async () => expect((await screen.findAllByText("Fern Studios Ltd")).length).toBeGreaterThan(0), { timeout: 10000 });
    await waitFor(() => expect(screen.queryByText("“crm.table” was changed somewhere else")).toBeNull());
    expect(await companiesIn(file)).toContain("Fern Studios Ltd");
    expect(await companiesIn(file)).not.toContain("Atlas Shipping");
  }, 60_000);

  it("a folder that can't be written: said, kept, and saved when tried again", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    chmodSync(dir, 0o555);
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("Your changes aren’t saved yet"), { timeout: 15000 });
    chmodSync(dir, 0o755);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Try Again" }));
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    await waitFor(() => expect(screen.queryByText("Your changes aren’t saved yet")).toBeNull());
  }, 60_000);
});
