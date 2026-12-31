// A page left open with a table in it, or its preview, or the table opened by itself: what is changed in the file on
// another device is there, however it comes: before the table is drawn, two at once, or in a file its rows link to.
import "./testing/web.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act } from "react";

import { applyChanges, diffBundle, type BundleChange, type ParsedBundle, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { memoryFs, readBundle, writeBundleTo, type TableFs } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";

import { changesElsewhere } from "./changesElsewhere.ts";
import { embedFilesWith, embedReaderWith, heardFrom, readEmbedWith, type EmbedRead, type EmbedShown } from "./embed.ts";
import type { PreviewStore } from "./embedPreview.ts";
import { useEmbedPreview } from "./embedPreviewHook.ts";
import { useChangesElsewhere, useEmbeddedTable } from "./react.ts";
import { inTurnAt } from "./heldFiles.ts";
import { renderHook, settle, settleUntil } from "./testing/hook.ts";

const AT0 = "/docs/people.table";
const people: ParsedTable = {
  path: "",
  schema: { fields: [{ id: "f1", name: "name", type: "string" }, { id: "f2", name: "town", type: "string" }] },
  rows: [{ id: "a", name: "Ada" }, { id: "b", name: "Bo" }, { id: "c", name: "Cy" }],
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
};
const visits: ParsedTable = {
  path: "",
  schema: { fields: [{ id: "g1", name: "who", type: "string", relation: { table: "people", field: "id" } }] },
  rows: [{ id: "x", who: "a" }],
  views: [{ id: "v1", name: "All", layout: "table" }],
  meta: {},
};

/** A document's folder, and another device that changes a table in it: in its files, then told, as core's sync does. */
async function place(fs: TableFs = memoryFs(), docs = "/docs") {
  const AT = `${docs}/people.table`;
  await writeBundleTo(fs, AT, { path: AT, meta: { tables: ["people"] }, tables: { people } } as ParsedBundle);
  await writeBundleTo(fs, `${docs}/visits.table`, { path: `${docs}/visits.table`, meta: { tables: ["visits"] }, tables: { visits } } as ParsedBundle);
  const changes = changesElsewhere();
  const change = async (rows: (rows: Row[]) => Row[]): Promise<BundleChange[]> => {
    const before = await readBundle(fs, AT);
    const table = before.tables.people!;
    const made = diffBundle(before, { ...before, tables: { people: { ...table, rows: rows(table.rows) } } });
    await writeBundleTo(fs, AT, applyChanges(before, made));
    return made;
  };
  return { AT, fs, changes, change, elsewhere: async (rows: (rows: Row[]) => Row[]) => changes.tell(AT, await change(rows)) };
}
const target = (file = "people", docs = "/docs") => ({ address: `${file}.table#table=${file}&embed=1`, baseDir: docs });
const add = (rows: Row[]): Row[] => [...rows, { id: "d", name: "Dot" }];
const edit = (rows: Row[]): Row[] => rows.map((r) => (r.id === "b" ? { ...r, name: "Bodil", town: "Oslo" } : r));
const remove = (rows: Row[]): Row[] => rows.filter((r) => r.id !== "c");
const AFTER = ["Ada", "Bodil Oslo", "Dot"];
const shownAs = (read: EmbedRead) => {
  assert.equal(read.kind, "shown");
  return read as EmbedShown;
};
const drawn = async (fs: TableFs, read: EmbedRead) => {
  const h = await renderHook((shown: EmbedShown) => useEmbeddedTable(shown, embedFilesWith(fs)), shownAs(read));
  await settle();
  return { names: () => h.current().derived.shown.rows.map((r) => [r["name"], r["town"]].filter(Boolean).join(" ")), h };
};

test("a row added, changed and deleted on another device are, in a table drawn already", async () => {
  const { fs, changes, elsewhere } = await place();
  const { names, h } = await drawn(fs, await readEmbedWith(fs, target(), { changes }));
  for (const each of [add, edit, remove]) await act(() => elsewhere(each));
  assert.deepEqual(names(), AFTER);
  // Not its edits: nothing is written of them, and nothing heard once it's gone.
  assert.deepEqual(h.current().state.dirty, []);
  await h.unmount();
  await elsewhere((rows) => rows.slice(1));
});

test("told together, before it can draw again, each is taken", async () => {
  const { AT, fs, changes, change } = await place();
  const { names, h } = await drawn(fs, await readEmbedWith(fs, target(), { changes }));
  const made = [await change(add), await change(edit), await change(remove)];
  await act(async () => made.forEach((each) => changes.tell(AT, each)));
  assert.deepEqual(names(), AFTER);
  await h.unmount();
});

test("a sync's write and a view's save take turns: saved just as another device's change is written, both are in the file, and neither is taken back by the next save", async () => {
  const { AT, fs, changes, change } = await place();
  const { names, h } = await drawn(fs, await readEmbedWith(fs, target(), { changes }));
  const saved = async () => (await readBundle(fs, AT)).tables.people!.rows.map((r) => [r["name"], r["town"]].filter(Boolean).join(" "));
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "a", field: "name", value: "Ada mine" }));
  // All before it can draw again: the sync writes and tells, and the save, of what was drawn before, comes after.
  await act(async () => {
    const synced = inTurnAt(`${AT}/`, async () => {
      const made = await change(edit);
      await new Promise((r) => setTimeout(r, 20));
      changes.tell(AT, made);
    });
    const flushed = h.current().flush();
    await synced;
    await flushed;
  });
  assert.deepEqual(await saved(), ["Ada mine", "Bodil Oslo", "Cy"]);
  assert.deepEqual(names(), ["Ada mine", "Bodil Oslo", "Cy"]);
  // One told and drawn long since is in no later save again.
  await act(async () => h.current().dispatch({ type: "updateRow", rowId: "b", field: "town", value: "Bergen" }));
  await act(async () => void (await h.current().flush()));
  assert.deepEqual(await saved(), ["Ada mine", "Bodil Bergen", "Cy"]);
  await h.unmount();
});

test("changed while its file is being read, or read and waiting its turn to be drawn, it's drawn as it is now", async () => {
  const { AT, fs, changes, elsewhere } = await place();
  let begun = () => {};
  const reading = new Promise<void>((resolve) => (begun = resolve));
  let go = () => {};
  const waits = new Promise<void>((resolve) => (go = resolve));
  // Its rows are read, and what was read is a moment on its way.
  const slow: TableFs = {
    ...fs,
    readText: async (p) => {
      const text = await fs.readText(p);
      if (p.startsWith(`${AT}/tables/people/rows/`)) {
        begun();
        await waits;
      }
      return text;
    },
  };
  const read = readEmbedWith(slow, target(), { changes });
  await reading;
  await elsewhere(add);
  go();
  const was = await read;
  await elsewhere(edit);
  await elsewhere(remove);
  const { names, h } = await drawn(fs, was);
  assert.deepEqual(names(), AFTER);
  // Given again (a view made anew of one reading), it comes to the same.
  await h.unmount();
  const again = await drawn(fs, was);
  assert.deepEqual(again.names(), AFTER);
  await again.h.unmount();
});

test("a document's next embed of the file reads it again once it's changed, and shares one read until then", async () => {
  const { fs, changes, elsewhere } = await place();
  const reader = embedReaderWith(fs, { changes });
  const first = shownAs(await reader(target()));
  assert.equal(shownAs(await reader(target())).library, first.library);
  changes.tell("/docs/visits.table", [{ op: "meta", table: null, key: "title", to: "Visits" } as BundleChange]);
  assert.equal(shownAs(await reader(target())).library, first.library, "not for another file's");
  await elsewhere(add);
  assert.deepEqual(shownAs(await reader(target())).library.tables["people/people"]!.rows.map((r) => r["name"]), ["Ada", "Bo", "Cy", "Dot"]);
});

test("a linked row's name changes with the file it's in", async () => {
  const { fs, changes, elsewhere } = await place();
  const { h } = await drawn(fs, await readEmbedWith(fs, target("visits"), { changes }));
  const name = () => Object.values(h.current().state.tables).flatMap((t) => t.rows).find((r) => r.id === "a")?.["name"];
  assert.equal(name(), "Ada");
  await act(() => elsewhere((rows) => rows.map((r) => (r.id === "a" ? { ...r, name: "Adele" } : r))));
  assert.equal(name(), "Adele");
  await h.unmount();
});

test("a preview changed elsewhere gives way to the table, and so does one of a file whose linked rows were", async (t) => {
  for (const file of ["people", "visits"]) {
    // From the disk, whose files say when they changed.
    const docs = mkdtempSync(join(tmpdir(), "changes-elsewhere-"));
    t.after(() => rmSync(docs, { recursive: true, force: true }));
    const { fs, changes, elsewhere } = await place(nodeFs, docs);
    const held = new Map<string, string>();
    const store: PreviewStore = { get: async (k) => held.get(k) ?? null, set: async (k, v) => void held.set(k, v), remove: async (k) => void held.delete(k) };
    const h = await renderHook(() => useEmbedPreview(store, fs, target(file, docs), { changes }, 480), undefined);
    await settleUntil(() => h.current().previewed !== undefined);
    if (h.current().previewed === null) assert.fail(`${file}: no preview`);
    assert.equal(h.current().readTable, false);
    await act(() => elsewhere(remove));
    assert.equal(h.current().readTable, true, file);
    await h.unmount();
  }
});

test("told by the host in its own way of writing a path, for as long as the page is open", async () => {
  const { AT, fs, change } = await place();
  let tell: ((path: string, changes: BundleChange[]) => void) | null = null;
  const page = await renderHook(
    () =>
      useChangesElsewhere(
        (t) => ((tell = t), () => void (tell = null)),
        (p) => p.replace(/^file:\/\//, ""),
      ),
    undefined,
  );
  const changes = page.current();
  const n = changes.now();
  const { names, h } = await drawn(fs, heardFrom(await readEmbedWith(fs, target()), changes, n));
  const made = await change(edit);
  await act(async () => tell!(`file://${AT}/`, made));
  assert.deepEqual(names(), ["Ada", "Bodil Oslo", "Cy"]);
  await h.unmount();
  await page.unmount();
  assert.equal(tell, null);
});

/** As a view applies each set: afresh, not weighed against the names of an earlier one. */
const applied = (to: ParsedBundle, changes: BundleChange[]): ParsedBundle => {
  const made = applyChanges(to, changes);
  return { ...made, tables: Object.fromEntries(Object.entries(made.tables).map(([name, { changed: _, ...t }]) => [name, t])) };
};

test("what's said again leaves only its last: a page open for a week keeps no more than what changed, and any reading of it is brought up to date by that", async () => {
  let seed = 3;
  const random = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
  for (let go = 0; go < 40; go++) {
    const changes = changesElsewhere();
    const whole: BundleChange[][] = [];
    let now = { path: AT0, meta: {}, tables: { people } } as ParsedBundle;
    // What a reading at each moment had.
    const read = [now];
    for (let step = 0; step < 60; step++) {
      const rows = now.tables.people!.rows;
      const any = () => rows[random(Math.max(1, rows.length))]?.id ?? "nobody";
      const next = ((): Row[] => {
        switch (random(12)) {
          case 0:
            return [...rows.slice(0, 1), { id: `n${step}`, name: `New ${step}` }, ...rows.slice(1)];
          case 1:
            return rows.filter((r) => r.id !== any());
          case 2:
            return [...rows].reverse();
          default: {
            const id = any();
            return rows.map((r) => (r.id === id ? { ...r, [random(2) ? "name" : "town"]: `Said ${step}` } : r));
          }
        }
      })();
      const views = random(3) ? now.tables.people!.views : [{ ...now.tables.people!.views[0]!, name: `View ${step}` }];
      // Now and then "town" goes, or is back.
      const fields = people.schema.fields.filter((f) => f.name !== "town");
      const has = now.tables.people!.schema.fields.some((f) => f.name === "town");
      const schema = random(8) ? now.tables.people!.schema : { ...people.schema, fields: has ? fields : [...fields, { id: "f_town", name: "town", type: "string" as const }] };
      const kept = schema.fields.some((f) => f.name === "town") ? next : next.map(({ town: _, ...r }) => r as Row);
      const made = diffBundle(now, { ...now, tables: { people: { ...now.tables.people!, schema, rows: kept, views } } });
      now = applied(now, made);
      whole.push(made);
      changes.tell(AT0, made);
      read.push(now);
    }
    for (const n of [0, 1, random(60), random(60), 59, 60]) {
      let mine = read[n]!;
      changes.hear(AT0, n, (each) => (mine = applied(mine, each)))();
      assert.deepEqual([mine.tables.people!.rows, mine.tables.people!.views], [now.tables.people!.rows, now.tables.people!.views], `${go}, read at ${n}`);
    }
    assert.ok(changes.kept() <= whole.flat().length);
  }
  const typing = changesElsewhere();
  for (let i = 0; i < 10_000; i++) typing.tell(AT0, [{ op: "set", table: "people", row: "a", field: "name", to: `Typed ${i}`, change: `c${i}` }]);
  assert.deepEqual([typing.kept(), typing.now()], [1, 10_000]);
});
