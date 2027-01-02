import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, waitFor } from "@gtkx/testing";
import type { Field } from "@workspace.sh/table-core";
import { AttachmentsProvider, EditableCell } from "@workspace.sh/table-gtk";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// What a choice looks like (D77): its picture, or else its icon, before its name in its tag; in a tag its colour is the ground.

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#08f"/></svg>';
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "table-linux-looks-"));
  writeFileSync(join(dir, "lake.svg"), SVG);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(async () => {
  await cleanup();
});

const categories = [
  { value: "lake", label: "Lake", color: "blue", icon: "boat", image: "lake.svg" },
  { value: "gone", label: "Gone", color: "green", icon: "leaf", image: "missing.svg" },
  { value: "web", label: "Web", color: "red", image: "https://example.org/no.svg" },
  { value: "town", label: "Town", icon: "building" },
  { value: "sea", label: "Sea", icon: "🌊" },
  { value: "odd", label: "Odd", icon: "nothing-we-know" },
];
const one = { name: "where", type: "string", categories } as Field;
const several = { name: "wheres", type: "array", categories } as Field;

function labelsIn(w: Gtk.Widget): Gtk.Label[] {
  const out: Gtk.Label[] = [];
  for (let c = w.getFirstChild(); c; c = c.getNextSibling()) {
    if (c instanceof Gtk.Label) out.push(c);
    out.push(...labelsIn(c));
  }
  return out;
}
/** What's in the place before a name: an image (a picture or an outline), an emoji's text, or nothing. */
function markOf(label: Gtk.Label): string | null {
  const place = label.getPrevSibling();
  const mark = place instanceof Gtk.Box && place.getVisible() ? place.getFirstChild() : null;
  if (mark instanceof Gtk.Image) return mark.getPaintable() instanceof Gtk.Svg ? "outline" : mark.getPaintable() ? "picture" : "not read yet";
  return mark instanceof Gtk.Label ? mark.getLabel() : null;
}
const draw = (field: Field, value: unknown) =>
  render(
    <AttachmentsProvider value={() => undefined} choices={(path) => (path === "missing.svg" ? undefined : join(dir, path))}>
      <EditableCell field={field} value={value} onCommit={() => {}} />
    </AttachmentsProvider>,
  );

describe("what a choice looks like on Linux", () => {
  it.each([
    ["lake", "Lake", "picture"],
    ["gone", "Gone", "outline"],
    ["web", "Web", null],
    ["town", "Town", "outline"],
    ["sea", "Sea", "🌊"],
    ["odd", "Odd", null],
  ])("the tag of %s", async (value, name, mark) => {
    const { container } = await draw(one, value);
    await waitFor(() => {
      const label = labelsIn(container as unknown as Gtk.Widget).find((l) => l.getLabel() === name);
      expect(label).toBeDefined();
      expect(markOf(label!)).toBe(mark);
    });
  });

  it("several, each with its own", async () => {
    const { container } = await draw(several, ["lake", "sea", "town"]);
    await waitFor(() => {
      const labels = labelsIn(container as unknown as Gtk.Widget);
      expect(["Lake", "Sea", "Town"].map((name) => markOf(labels.find((l) => l.getLabel() === name)!))).toEqual(["picture", "🌊", "outline"]);
    });
  });
});
