import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import type { Field, ParsedTable, Row } from "@workspace.sh/table-core";
import { AttachmentsProvider, EditableCell } from "@workspace.sh/table-gtk";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// A row linked from another table shows what it is where it's picked (table-ui's linkedRows): its picture, else the
// dot of the colour its board sorts it into, else its name alone.

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#08f"/></svg>';
let dir: string;
let server: Server;
let origin = "";
let hits: string[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-linked-"));
  writeFileSync(join(dir, "a.svg"), SVG);
  await new Promise<void>((resolve) => {
    server = createServer((request, response) => {
      hits.push(request.url ?? "");
      response.writeHead(200, { "content-type": "image/svg+xml" });
      response.end(SVG);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      origin = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}`;
      resolve();
    });
  });
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
afterEach(async () => {
  hits = [];
  await cleanup();
});

const places = (rows: Partial<Row>[], photo: Partial<Field> = { attachment: true }) =>
  ({
    path: "places",
    meta: {},
    schema: { fields: [{ name: "name", type: "string" }, { name: "kind", type: "string", constraints: { enum: [{ value: "park", color: "green" }, "hall"] } }, { name: "photo", type: "string", ...photo }] },
    rows: rows.map((r, i) => ({ id: `p${i}`, name: `Place ${i}`, ...r })),
    views: [{ id: "b", name: "Kinds", layout: "board", board_field: "kind" }, { id: "g", name: "Photos", layout: "gallery", gallery_field: "photo" }],
  }) as unknown as ParsedTable;
const one = { name: "place", type: "string", relation: { table: "places", field: "id" } } as Field;
const several = { name: "places", type: "array", relation: { table: "places", field: "id", cardinality: "many" } } as unknown as Field;
const MIXED = [{ photo: "a.svg", kind: "park" }, { kind: "park" }, { kind: "hall" }];

/** Every label inside `w`, in order. */
function labelsIn(w: Gtk.Widget): Gtk.Label[] {
  const out: Gtk.Label[] = [];
  for (let c = w.getFirstChild(); c; c = c.getNextSibling()) {
    if (c instanceof Gtk.Label) out.push(c);
    out.push(...labelsIn(c));
  }
  return out;
}
/** What is before a name: its picture, once it's read, a dot, or nothing. */
function markOf(label: Gtk.Label): string | null {
  const mark = label.getPrevSibling()?.getFirstChild();
  if (mark instanceof Gtk.Image) return mark.getPaintable() ? "picture" : "a picture not read";
  return mark ? "dot" : null;
}
const draw = (field: Field, value: unknown, table: ParsedTable, mayLoad?: (url: string) => boolean) =>
  render(
    <AttachmentsProvider value={() => undefined} linked={(_table, file) => join(dir, file)}>
      <EditableCell field={field} value={value} relatedTables={{ places: table }} {...(mayLoad ? { remoteImages: { mayLoad } } : {})} onCommit={() => {}} />
    </AttachmentsProvider>,
  );
const openSeveral = async () => ((await screen.findAllByRole(Gtk.AccessibleRole.BUTTON)).find((b) => b instanceof Gtk.MenuButton) as Gtk.MenuButton).popup();

describe("linked rows on Linux", () => {
  it("several are ticked in a list of their pictures, colours or names, each named by its name alone", async () => {
    await draw(several, ["p0"], places(MIXED));
    await openSeveral();
    // Asked at once: with no desktop around it, the list soon closes.
    const boxes = await screen.findAllByRole(Gtk.AccessibleRole.CHECKBOX, { name: /^Place \d$/ });
    await waitFor(() => expect(boxes.map((b) => markOf(labelsIn(b)[0]!))).toEqual(["picture", "dot", null]));
  });

  it("a long list scrolls, rather than being as tall as all of it", async () => {
    await draw(several, [], places(Array.from({ length: 60 }, () => ({}))));
    await openSeveral();
    const [box] = await screen.findAllByRole(Gtk.AccessibleRole.CHECKBOX);
    let list: Gtk.Widget | null = box!;
    while (list && !(list instanceof Gtk.ScrolledWindow)) list = list.getParent();
    const [, natural] = list!.measure(Gtk.Orientation.VERTICAL, -1);
    const [, all] = box!.getParent()!.measure(Gtk.Orientation.VERTICAL, -1);
    expect(natural).toBeLessThanOrEqual(360);
    expect(all).toBeGreaterThan(1000);
  });

  it("one is picked from a list of them, and the button has the chosen one's", async () => {
    await draw(one, "p0", places(MIXED));
    await userEvent.click((await screen.findByText("Place 0")).getParent()!.getParent()!);
    let down: Gtk.DropDown | undefined;
    await waitFor(async () => {
      down = (await screen.findAllByRole(Gtk.AccessibleRole.COMBO_BOX)).find((w) => w instanceof Gtk.DropDown) as Gtk.DropDown | undefined;
      expect(down).toBeDefined();
    });
    await waitFor(() => expect(labelsIn(down!).filter((l) => l.getLabel() === "Place 0").map(markOf)).toContain("picture"));
  });

  it("a picture whose file hasn't arrived yet is there the next time the list is shown", async () => {
    const late = places([{ photo: "late.svg" }]);
    const mark = async () => {
      await openSeveral();
      const [box] = await screen.findAllByRole(Gtk.AccessibleRole.CHECKBOX);
      return () => markOf(labelsIn(box!)[0]!);
    };
    await draw(several, [], late);
    const before = await mark();
    await new Promise((r) => setTimeout(r, 200));
    // Nothing in its place meanwhile: the row has no colour either.
    expect(before()).toBeNull();
    await cleanup();
    writeFileSync(join(dir, "late.svg"), SVG);
    await draw(several, [], late);
    const after = await mark();
    await waitFor(() => expect(after()).toBe("picture"));
  });

  it("a picture on the web is fetched only from a site agreed to, and only once the list is open", async () => {
    const web = places([{ photo: `${origin}/a.svg`, kind: "park" }, { photo: `${origin}/b.svg`, kind: "park" }], { format: "uri" });
    await draw(several, [], web, (url) => url.endsWith("/a.svg"));
    await new Promise((r) => setTimeout(r, 200));
    expect(hits).toEqual([]);
    await openSeveral();
    const boxes = await screen.findAllByRole(Gtk.AccessibleRole.CHECKBOX);
    await waitFor(() => expect(boxes.map((b) => markOf(labelsIn(b)[0]!))).toEqual(["picture", "dot"]));
    expect(hits).toEqual(["/a.svg"]);
  });
});
