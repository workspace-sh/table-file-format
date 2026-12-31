// How long an answer is kept, in the menu of its row, on a table read each way an app reads one: a folder, a single file,
// one large enough for an index, and embedded in a document. A view's rows say nothing of it, so it is lost wherever a
// reader leaves the table's answers behind, or a menu is made without asking.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { dayOfTime, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { cellActions, keptIn, rowActions, rowsActions } from "@workspace.sh/table-ui/shared";

import { keptOf } from "./answerKept.ts";
import { derive, initialAppState, tableApp } from "./appState.ts";
import { readEmbedWith, type EmbedRead } from "./embed.ts";
import { createIndexHost } from "./indexHost.ts";
import { readLargeTableFile } from "./largeDocument.ts";
import { openLibrary, writeLibraryBundle } from "./library.ts";
import { readEmbed, readTableFile } from "./node.ts";
import { unpackTableFile } from "./singleFile.ts";
import { readTableArchiveFile, readTableFileWith } from "./tableFile.ts";
import { bundleToArchive } from "./tableFiles.ts";
import { platformIn } from "./testing/indexPlatform.ts";

const DAY = 86_400_000;
const day = (n: number) => dayOfTime(Date.now() + n * DAY);
const people = (more: number): ParsedTable => ({
  path: "",
  schema: { fields: [{ id: "f1", name: "name", type: "string" }] },
  rows: [{ id: "past", name: "Ingrid" }, { id: "soon", name: "Bodil" }, { id: "hand", name: "Not an answer" }, ...Array.from({ length: more }, (_, i): Row => ({ id: `r${i}`, name: "x".repeat(400) }))],
  views: [{ id: "all", name: "Everyone", layout: "table" }, { id: "form", name: "Sign up", layout: "form", fields: ["name"], form: { title: "Sign up", retain: "P1Y" } }],
  meta: {},
  answers: [
    { id: "past", form: "form", received: day(-368), until: day(-3) },
    { id: "soon", form: "form", received: day(-363), until: day(2) },
  ],
});

/** What the menus of a row say of its last day: of a cell in it, of the row, and of the row selected whole. */
function said(read: EmbedRead, rowId: string): (string | undefined)[] {
  assert.equal(read.kind, "shown", read.kind === "problem" ? read.text : "");
  if (read.kind !== "shown") return [];
  const { library, key, viewId } = read;
  const state = initialAppState({ tables: library.tables, bundles: library.bundles, opened: library.paths, start: { tablePath: key, viewId } });
  const pressed: string[] = [];
  const kept = keptOf(derive(state).stored, (id) => pressed.push(id), { locale: "en-GB" });
  const none = () => {};
  const menus = [cellActions({ onCopy: none, ...keptIn(kept, [rowId]) }), rowActions(rowId, { onDeleteRow: none, ...keptIn(kept, [rowId]) }), rowsActions([rowId], { onCopy: none, onDeleteRows: none, ...keptIn(kept, [rowId]) })];
  const items = menus.map((menu) => menu.find((a) => a.id === "kept"));
  for (const item of items) item?.onSelect();
  assert.equal(pressed.length, items.filter(Boolean).length);
  if (items[0]) assert.equal(tableApp(state, { type: "answerKept", rowId, may: false, locale: "en-GB" }).asking?.kind, "confirm", "and pressed, it says more");
  // Of several rows there isn't one day to say.
  assert.ok(!rowsActions([rowId, "hand"], { onDeleteRows: none, ...keptIn(kept, [rowId, "hand"]) }).some((a) => a.id === "kept"));
  return items.map((i) => i?.label);
}
const says = (n: number) => new Date(Date.now() + n * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

async function onDisk(more = 0) {
  const root = mkdtempSync(join(tmpdir(), "kept-menus-"));
  const folder = join(root, "Folder.table");
  await writeLibraryBundle(nodeFs, { library: { tables: {}, bundles: {}, paths: { x: folder }, problems: {} }, tables: { "x/people": people(more) }, metas: { x: { tables: ["people"] } }, bundle: "x", saving: {} });
  const { tables, bundles } = await openLibrary(nodeFs, [folder]);
  const bytes = await bundleToArchive("File", { path: folder, meta: bundles["Folder"]!, tables: { people: tables["Folder/people"]! } });
  const file = join(root, "File.table");
  writeFileSync(file, bytes);
  return { root, folder, file, bytes };
}

test("the menu of an answer's row says how long it's kept, however the table was read", async () => {
  const cache = process.env.XDG_CACHE_HOME;
  const { root, folder, file, bytes } = await onDisk();
  process.env.XDG_CACHE_HOME = join(root, "cache");
  try {
    const work = join(root, "work", "File.table");
    await unpackTableFile(nodeFs, bytes, work, "one", { attachmentsLater: true });
    const openFile = async () => openLibrary(nodeFs, [work]);
    const at = (name: string) => ({ address: `${name}#table=people&embed=1`, baseDir: root });
    const ways: Record<string, EmbedRead> = {
      "Linux, a folder": await readTableFile(folder),
      "Linux, a single file": await readTableFile(file),
      "Linux, embedded": await readEmbed(at("Folder.table")),
      "Linux, a single file embedded": await readEmbed(at("File.table")),
      "the Mac and phones, a folder": await readTableFileWith(nodeFs, folder),
      "the Mac and phones, a single file": await readTableFileWith(nodeFs, work),
      "the Mac and phones, a file only to look at": await readTableArchiveFile(bytes, "File.table"),
      "the Mac and phones, embedded": await readEmbedWith(nodeFs, at("Folder.table")),
      "the Mac and phones, a single file embedded": await readEmbedWith(nodeFs, at("File.table"), { openFile }),
    };
    for (const [way, read] of Object.entries(ways)) {
      assert.deepEqual(said(read, "soon"), Array(3).fill(`Kept Until ${says(2)}…`), way);
      assert.deepEqual(said(read, "past"), Array(3).fill(`Past Its Last Day, ${says(-3)}…`), way);
      assert.deepEqual(said(read, "hand"), Array(3).fill(undefined), way);
    }
  } finally {
    if (cache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = cache;
    rmSync(root, { recursive: true, force: true });
  }
});

test("and one large enough to be read through an index says so too, though its rows aren't held", async () => {
  const { root, bytes } = await onDisk(3000);
  try {
    const large = await readLargeTableFile(bytes, "File.table", { ...createIndexHost(platformIn(root)), openZip: (b: Uint8Array, taken: Iterable<string>) => createIndexHost(platformIn(root)).openZip(b, taken, 1000) });
    assert.ok(large?.read.kind === "shown" && large.read.library.tables[large.read.key]!.indexed);
    assert.deepEqual(said(large!.read, "soon"), Array(3).fill(`Kept Until ${says(2)}…`));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("and in views, no menu of rows is made without asking", () => {
  const packages = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  let menus = 0;
  for (const dir of ["ui/src", "gtk/src"]) {
    for (const name of readdirSync(join(packages, dir), { recursive: true }) as string[]) {
      if (!/\.tsx$/.test(name)) continue;
      const text = readFileSync(join(packages, dir, name), "utf8");
      for (const call of text.matchAll(/\b(cellActions|rowActions|rowsActions)\(/g)) {
        // The whole of what the menu is given: to the bracket that closes the call.
        let end = call.index + call[0].length;
        for (let depth = 1; depth > 0; end++) depth += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
        menus++;
        assert.match(text.slice(call.index, end), /keptIn\(|onKept/, `${dir}/${name}: ${call[1]}`);
      }
    }
  }
  assert.ok(menus >= 5, `${menus} menus looked at`);
});
