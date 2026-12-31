// An embed drawn from its preview handing over to its table (embedHandover.ts).
import "./testing/web.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { act } from "react";

import { openedNow, removeErasedTable } from "@workspace.sh/table-core";

import type { EmbedRead } from "./embed.ts";
import { usePreviewHandover } from "./embedHandover.ts";
import type { EmbedPreviewed } from "./embedPreviewRead.ts";
import { tellHeld } from "./heldFiles.ts";
import { useUntilErased } from "./react.ts";
import { renderHook } from "./testing/hook.ts";

const previewed: EmbedPreviewed = {
  path: "/docs/deals.table",
  tableName: "deals",
  size: { rows: 5 },
  preview: { format: 1, stamp: "s", view: { id: "v1", name: "All", layout: "table" }, schema: { fields: [] }, rows: [], count: 100, totals: {}, pages: [], linked: {} },
};

const shown = { kind: "shown", key: "/docs/deals.table/deals", viewId: "v1", size: { rows: 5 }, library: { tables: {}, bundles: {}, paths: { "/docs/deals.table": "/docs/deals.table" } } } as unknown as EmbedRead;

type Props = { read: EmbedRead | null; preview: EmbedPreviewed | null; onWanted?: () => void };
const handover = ({ read, preview, onWanted }: Props) => usePreviewHandover(read, preview, onWanted);

test("a preview is drawn while the table isn't read, and Open opens the file at its view", async () => {
  const h = await renderHook(handover, { read: null, preview: previewed });
  assert.equal(h.current().previewing, true);
  assert.equal(h.current().openAt, "/docs/deals.table#table=deals&view=v1");
  await h.unmount();
});

test("without a preview, nothing is handed over", async () => {
  const h = await renderHook(handover, { read: null, preview: null });
  assert.equal(h.current().previewing, false);
  assert.equal(h.current().onSettled, undefined);
  await h.unmount();
});

test("the table read stays under the preview until it has settled, then takes its place with the cell chosen", async () => {
  const h = await renderHook(handover, { read: null, preview: previewed });
  h.current().onPlace({ rowId: "r3", field: "title" });
  await h.update({ read: shown, preview: previewed });
  assert.equal(h.current().previewing, true, "read, but not yet settled");
  assert.equal(h.current().restore, null);
  await act(async () => h.current().onSettled!());
  assert.equal(h.current().previewing, false);
  assert.deepEqual(h.current().restore, { place: { rowId: "r3", field: "title" }, n: 1 });
  await h.unmount();
});

test("a table taking over from a preview where no cell was chosen chooses none", async () => {
  const h = await renderHook(handover, { read: null, preview: previewed });
  h.current().onPlace({});
  await h.update({ read: shown, preview: previewed });
  await act(async () => h.current().onSettled!());
  assert.equal(h.current().restore, null);
  await h.unmount();
});

test("a table that can't be read isn't covered by its preview", async () => {
  const h = await renderHook(handover, { read: { kind: "problem", text: "gone" }, preview: previewed });
  assert.equal(h.current().previewing, false);
  await h.unmount();
});

test("wanted, the host is asked for the table; with more, it opens past its count", async () => {
  let asked = 0;
  const onWanted = () => void asked++;
  const h = await renderHook(handover, { read: null, preview: previewed, onWanted });
  await act(async () => h.current().want());
  assert.equal(asked, 1);
  assert.equal(h.current().more, false);
  await act(async () => h.current().want({ more: true }));
  assert.equal(asked, 2);
  assert.equal(h.current().more, true);
  await h.unmount();
});

test("the file changed by another view while it's drawn from its preview: the table is wanted, and only until it's read", async () => {
  let asked = 0;
  const onWanted = () => void asked++;
  const h = await renderHook(handover, { read: null, preview: previewed, onWanted });
  tellHeld(previewed.path, "deals", { path: "", meta: {}, views: [], schema: { fields: [] }, rows: [] }, {});
  assert.equal(asked, 1);
  await h.update({ read: shown, preview: previewed, onWanted });
  tellHeld(previewed.path, "deals", { path: "", meta: {}, views: [], schema: { fields: [] }, rows: [] }, {});
  assert.equal(asked, 1);
  await h.unmount();
});

test("keys typed on the preview's chosen cell ask for the table, and its edit of the cell starts with them", async () => {
  let asked = 0;
  const onWanted = () => void asked++;
  const h = await renderHook(handover, { read: null, preview: previewed, onWanted });
  h.current().onPlace({ rowId: "r3", field: "title" });
  for (const key of ["H", "i", "x", "Backspace", "!"]) h.current().typeAhead(key);
  assert.equal(asked, 5);
  await h.update({ read: shown, preview: previewed, onWanted });
  await act(async () => h.current().onSettled!());
  assert.deepEqual(h.current().restore, { place: { rowId: "r3", field: "title" }, n: 1, edit: true, text: "Hi!" });
  await h.unmount();
});

test("Backspace alone typed on the preview's cell starts the table's edit of it empty", async () => {
  const h = await renderHook(handover, { read: null, preview: previewed });
  h.current().onPlace({ rowId: "r3", field: "title" });
  h.current().typeAhead("Backspace");
  await h.update({ read: shown, preview: previewed });
  await act(async () => h.current().onSettled!());
  assert.deepEqual(h.current().restore, { place: { rowId: "r3", field: "title" }, n: 1, edit: true, text: "" });
  await h.unmount();
});

test("a row asked for in the preview is asked of the table once it has taken the preview's place", async () => {
  let wanted = 0;
  const h = await renderHook(handover, { read: null, preview: previewed, onWanted: () => void wanted++ });
  await act(async () => {
    h.current().want();
    h.current().want({ add: true });
  });
  assert.equal(wanted, 2);
  await h.update({ read: shown, preview: previewed });
  assert.equal(h.current().add, false, "not before it's there to add to");
  await act(async () => h.current().onSettled!());
  assert.equal(h.current().add, true);
  await act(async () => h.current().added());
  assert.equal(h.current().add, false, "once");
  await h.unmount();
});

test("a table erased whole offers no Open, whether it was drawn or its preview was: there is nothing to open", async () => {
  const path = previewed.path;
  // Read, or drawn, just now each time.
  const read = (): EmbedRead => ({ ...shown, key: "deals/deals", library: { tables: {}, bundles: {}, paths: { deals: path }, problems: {}, opened: openedNow() } }) as EmbedRead;
  for (const [what, given] of [
    ["the table", () => ({ read: read(), preview: null })],
    ["the preview", () => ({ read: null, preview: { ...previewed } })],
    ["the table over its preview", () => ({ read: read(), preview: { ...previewed } })],
  ] as const) {
    const h = await renderHook(({ read, preview }: Props) => {
      const now = useUntilErased(read, preview);
      return { now, ...usePreviewHandover(now, preview, undefined) };
    }, given());
    assert.ok(h.current().openAt, what);
    await act(async () => void (await removeErasedTable(path, async () => {})));
    assert.equal(h.current().now?.kind, "problem", what);
    assert.equal(h.current().openAt, null, what);
    assert.equal(h.current().previewing, false, what);
    await h.unmount();
  }
});
