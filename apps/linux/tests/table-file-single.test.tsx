import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { bundleToArchive, INDEXED_FROM } from "@workspace.sh/table-app";
import { openIndexHost, syncedSingleFiles } from "@workspace.sh/table-app/node";
import { type BundleChange, diffBundle, filesOfFolder, parseEditLog, readTableArchive } from "@workspace.sh/table-core";
import { readBundle, writeBundleTo } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { TableFile } from "@workspace.sh/table-gtk/embed";
import { mkdirSync, chmodSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

  it("a file that can't be written: said, kept, and saved when tried again", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    chmodSync(file, 0o444);
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("Your changes aren’t saved yet"), { timeout: 15000 });
    chmodSync(file, 0o644);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Try Again" }));
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    await waitFor(() => expect(screen.queryByText("Your changes aren’t saved yet")).toBeNull());
  }, 60_000);

  it.each([["couldn't be written", false], ["was changed elsewhere", true]] as const)("a large table whose workspace leaves with edits its file hasn't got, as it %s: they're in a copy, it shows what its file holds, and goes on being saved", async (_why, theirs) => {
    const crm = await readTableArchive(new Uint8Array(readFileSync(file)));
    const companies = crm.tables.companies!;
    // Without the fields worked out from other tables, which would hold it in memory.
    const schema = { ...companies.schema, fields: companies.schema.fields.filter((f) => !f.computed) };
    const more = Array.from({ length: INDEXED_FROM }, (_, i) => ({ id: `more${i}`, name: `Company ${i}` }));
    writeFileSync(file, await bundleToArchive("crm", { ...crm, tables: { ...crm.tables, companies: { ...companies, schema, rows: [...companies.rows, ...more] } } }));
    let hear: ((changes: BundleChange[]) => void) | undefined;
    const onChanges = (_path: string, each: (changes: BundleChange[]) => void) => ((hear = each), () => {});
    await render(<AdwApplication><AdwApplicationWindow defaultWidth={1000} defaultHeight={700}><TableFile path={file} openIndex={openIndexHost} onChanges={onChanges} at={{ address: `${file}#table=companies`, n: 1 }} /></AdwApplicationWindow></AdwApplication>, { container: rootElement });
    await screen.findAllByText("Atlas Freight", { timeout: 20000 });
    const index = readdirSync(join(dir, "xdg-cache"), { recursive: true }).find((f) => String(f).endsWith("index.sqlite"));
    expect(index, "held in its index").toBeDefined();
    // Its first rows are shown while the index is made, and edited once it is.
    await waitFor(async () => {
      await clickFresh(async () => (await screen.findAllByText("Atlas Freight")).find((w) => w.getMapped())!);
      const entry = await screen.findByDisplayValue("Atlas Freight", { timeout: 500 });
      await userEvent.keyboard(entry, "{Escape}");
    }, { timeout: 30000 });
    if (theirs) await theyChangeIt();
    else chmodSync(file, 0o444);
    await rename("Atlas Freight", "Atlas Shipping");
    const said = theirs ? "“crm.table” was changed somewhere else" : "Your changes aren’t saved yet";
    await waitFor(() => screen.findByText(said), { timeout: 15000 });

    const copy = await syncedSingleFiles.leave(file);
    expect(copy).toBe(join(dir, "crm (edited here).table"));
    expect(await companiesIn(copy!)).toContain("Atlas Shipping");
    const [shown, holds] = [await readTableArchive(new Uint8Array(readFileSync(copy!))), await readTableArchive(new Uint8Array(readFileSync(file)))];
    hear!(diffBundle(shown, holds));
    await waitFor(() => expect(screen.queryAllByText("Atlas Freight").length).toBeGreaterThan(0), { timeout: 15000 });
    expect(screen.queryAllByText("Atlas Shipping")).toEqual([]);

    chmodSync(file, 0o644);
    await rename("Northwind Traders", "Northwind Works");
    await waitFor(async () => expect(await companiesIn(file)).toContain("Northwind Works"), { timeout: 15000 });
    expect((await companiesIn(file)).includes("Fern Studios Ltd")).toBe(theirs);
    expect(await companiesIn(file)).toContain("Atlas Freight");
    expect(await companiesIn(file)).not.toContain("Atlas Shipping");
    await waitFor(() => expect(screen.queryByText(said)).toBeNull());
  }, 90_000);

  it("left with edits that couldn't be saved, and opened again: still said, and saved when tried again", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    chmodSync(file, 0o444);
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("Your changes aren’t saved yet"), { timeout: 15000 });
    await cleanup();
    await show();
    await screen.findAllByText("Atlas Shipping");
    await screen.findByText("Your changes aren’t saved yet");
    expect(await companiesIn(file)).not.toContain("Atlas Shipping");
    // Still not writable: it goes on saying so.
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Try Again" }));
    await screen.findByText("Your changes aren’t saved yet");
    chmodSync(file, 0o644);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Try Again" }));
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    await waitFor(() => expect(screen.queryByText("Your changes aren’t saved yet")).toBeNull());
  }, 60_000);

  it("moved by the sync just after it's opened at its new place: shown once it's there, with what couldn't be saved", async () => {
    const was = file;
    await show();
    await screen.findAllByText("Atlas Freight");
    chmodSync(file, 0o444);
    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("Your changes aren’t saved yet"), { timeout: 15000 });
    await cleanup();
    file = join(dir, "clients.table");
    await show();
    await screen.findByText(/isn’t there any more/);
    await syncedSingleFiles.move(was, file, async () => renameSync(was, file));
    await screen.findAllByText("Atlas Shipping");
    await screen.findByText("Your changes aren’t saved yet");
    expect(readdirSync(dir).filter((name) => name.endsWith(".table"))).toEqual(["clients.table"]);
    chmodSync(file, 0o644);
    await userEvent.click(await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Try Again" }));
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    expect(readdirSync(dir).filter((name) => name.endsWith(".table"))).toEqual(["clients.table"]);
  }, 60_000);

  it("a history that can't be written, though the table is: said once, and written when the window is come back to", async () => {
    await show();
    await screen.findAllByText("Atlas Freight");
    const work = readdirSync(join(dir, "xdg-cache"), { recursive: true, encoding: "utf8" }).find((at) => at.endsWith("tables/companies"))!;
    const history = join(dir, "xdg-cache", work, "history", "0001.ndjson");
    mkdirSync(dirname(history), { recursive: true });
    if (!existsSync(history)) writeFileSync(history, "");
    chmodSync(history, 0o444);
    const edits = () => readFileSync(history, "utf8").split("\n").filter((line) => line.includes("Atlas Shipping")).length;

    await rename("Atlas Freight", "Atlas Shipping");
    await waitFor(() => screen.findByText("Your changes aren’t saved yet"), { timeout: 15000 });
    await waitFor(async () => expect(await companiesIn(file)).toContain("Atlas Shipping"), { timeout: 15000 });
    expect(screen.queryAllByText("Your changes aren’t saved yet")).toHaveLength(1);
    expect(edits()).toBe(0);

    chmodSync(history, 0o644);
    const page = (await screen.findAllByName("table-file"))[0]!;
    page.setStateFlags(Gtk.StateFlags.BACKDROP, false);
    page.unsetStateFlags(Gtk.StateFlags.BACKDROP);
    await waitFor(() => expect(edits()).toBe(1), { timeout: 15000 });
    await waitFor(() => expect(screen.queryByText("Your changes aren’t saved yet")).toBeNull());
    expect((await readTableArchive(new Uint8Array(readFileSync(file)))).tables.companies!.history).toContain("Atlas Shipping");
  }, 60_000);

  it("a page being typed in when its window is left: its history is written then, not once it has been still", async () => {
    const folder = join(dir, "projects.table");
    cpSync(join(fixturesDir()!, "projects.table"), folder, { recursive: true, dereference: true });
    const history = join(folder, "tables", "projects", "history", "0001.ndjson");
    const events = () => (existsSync(history) ? parseEditLog(readFileSync(history, "utf8")).events : []);
    await render(<AdwApplication><AdwApplicationWindow defaultWidth={1000} defaultHeight={700}><TableFile path={folder} at={{ address: `${folder}#table=projects&row=1h38m5st7rwanz3hyjb6dy8igr`, n: 1 }} /></AdwApplicationWindow></AdwApplication>, { container: rootElement });
    const page = await waitFor(async () => {
      const view = (await screen.findAllByRole(Gtk.AccessibleRole.TEXT_BOX)).find((w) => w instanceof Gtk.TextView);
      expect(view).toBeDefined();
      return view as Gtk.TextView;
    });
    await userEvent.type(page, " Typed as the window went.");
    await new Promise((r) => setTimeout(r, 1500));
    expect(events()).toEqual([]);

    const drawn = (await screen.findAllByName("table-file"))[0]!;
    drawn.setStateFlags(Gtk.StateFlags.BACKDROP, false);
    await waitFor(() => expect(events().map((e) => e.op)).toEqual(["page"]), { timeout: 15000 });
    expect(JSON.stringify(events()[0])).toContain("Typed as the window went.");
  }, 60_000);
});
