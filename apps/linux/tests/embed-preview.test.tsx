import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox, GtkScrolledWindow, GtkWindow } from "@gtkx/jsx/gtk";
import { act, cleanup, fireEvent, getController, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableEmbed } from "@workspace.sh/table-gtk/embed";
import { EMBED_MAX_HEIGHT, rowsFilling, tellHeld, type PreviewStore } from "@workspace.sh/table-app";
import { openIndexHost, readEmbed } from "@workspace.sh/table-app/node";
import { packTableFileFrom } from "@workspace.sh/table-core";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// An embed of a large table that asks for a few rows is drawn from its preview: what it shows,
// and nothing else of the table, until it's pressed.
let root: string;
let rowsFile: string;
let store: PreviewStore & { held: Map<string, string> };
const ADDRESS = "big.table#table=tasks&view=v1&rows=5&rest=more&embed=1";
const N = 6000;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "embed-preview-"));
  const dir = join(root, "big.table", "tables", "tasks");
  mkdirSync(join(dir, "rows"), { recursive: true });
  writeFileSync(join(root, "big.table", "meta.json"), JSON.stringify({ format: "table", formatVersion: 3, tables: ["tasks"] }));
  const field = (name: string, type = "string") => ({ name, type });
  writeFileSync(join(dir, "schema.json"), JSON.stringify({ fields: [field("title"), field("n", "number"), field("secret"), { name: "team", type: "string", title: "Team" }, { name: "file", type: "string", attachment: true }] }));
  writeFileSync(
    join(dir, "views.json"),
    JSON.stringify([{ id: "v1", name: "Top", layout: "table", fields: ["title", "n"], sort: [{ field: "n", direction: "desc" }], totals: { n: "sum" } }, { id: "v2", name: "List", layout: "list", fields: ["title", "n"], sort: [{ field: "n", direction: "desc" }] }, { id: "v3", name: "By team", layout: "table", fields: ["title", "n"], sort: [{ field: "n", direction: "desc" }], group: { field: "team" } }, { id: "v4", name: "By n", layout: "table", fields: ["title", "n"], group: { field: "n" } }, { id: "v5", name: "With files", layout: "table", fields: ["title", "file", "n"], sort: [{ field: "n", direction: "desc" }] }]),
  );
  rowsFile = join(dir, "rows", "0001.ndjson");
  writeFileSync(rowsFile, Array.from({ length: N }, (_, i) => `${JSON.stringify({ id: `r${i}`, title: `Task ${i}`, n: i, secret: `${i} ${"x".repeat(80)}`, team: i % 3 === 0 ? "red" : "blue", ...(i % 2 === 0 ? { file: `photo-${i}.png` } : {}) })}\n`).join(""));
  const held = new Map<string, string>();
  store = { held, get: async (k) => held.get(k) ?? null, set: async (k, v) => void held.set(k, v), remove: async (k) => void held.delete(k) };
});

afterEach(async () => {
  await cleanup();
  rmSync(root, { recursive: true, force: true });
});

const inDocument = (embed: React.ReactNode) => (
  <GtkWindow defaultWidth={720} defaultHeight={900}>
    <GtkScrolledWindow>
      <GtkBox orientation={Gtk.Orientation.VERTICAL} valign={Gtk.Align.START}>
        {embed}
      </GtkBox>
    </GtkScrolledWindow>
  </GtkWindow>
);

const embed = (more: Partial<React.ComponentProps<typeof TableEmbed>> = {}) => <TableEmbed address={ADDRESS} baseDir={root} within={root} previews={store} openIndex={openIndexHost} caption="Top tasks" {...more} />;
const drawn = async () => screen.findByName("table-embed-preview");
const preview = () => screen.queryByName("table-embed-preview");

describe("an embed drawn from its preview", () => {
  it("shows its rows, the totals of every row, and how many more there are", async () => {
    await render(inDocument(embed()));
    await drawn();
    for (let i = N - 1; i > N - 6; i--) expect(screen.queryAllByText(`Task ${i}`).length, `Task ${i}`).toBeGreaterThan(0);
    expect(screen.queryAllByText(`Task ${N - 6}`)).toHaveLength(0);
    expect((screen.getByName("table-embed-more") as Gtk.Button).getLabel()).toBe("Show 5,995 more rows");
    expect(screen.queryAllByText(/17,997,000|17997000/).length).toBeGreaterThan(0);
    expect(screen.getByName("table-embed-caption")).toBeTruthy();
    expect([...store.held.values()][0]).not.toContain("secret");
  });

  it("is as tall as the table that takes its place", async () => {
    await render(inDocument(embed()));
    const box = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(box.getHeight()).toBeGreaterThan(100));
    const before = (screen.getByName("table-embed") as Gtk.Box).getHeight();
    await userEvent.click(screen.getAllByText(`Task ${N - 2}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect((screen.getByName("table-embed") as Gtk.Box).getHeight()).toBe(before));
  });

  // Shorter for a moment, the cell pressed looked out of sight, and was scrolled to: the header and the rows above it went.
  it.each(["v1&rows=6", "v1"])("is never shorter as the table takes its place (view=%s)", async (view) => {
    writeFileSync(rowsFile, `${readFileSync(rowsFile, "utf8").split("\n").slice(0, 40).join("\n")}\n`);
    await render(inDocument(embed({ address: `big.table#table=tasks&view=${view}&embed=1` })));
    const before = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(before.getHeight()).toBeGreaterThan(200));
    const tall = before.getHeight();
    const around = screen.getByName("table-embed") as Gtk.Box;
    const asked = new Set<number>();
    const watch = setInterval(() => void asked.add((around.getFirstChild() as Gtk.Box).getSizeRequest()[1]), 0);
    await userEvent.click(screen.getAllByText("Task 38")[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await screen.findByDisplayValue("Task 38");
    clearInterval(watch);
    expect([...asked]).toEqual([tall]);
  });

  it("lays its rows out where the table puts them, so nothing moves when it opens", async () => {
    await render(inDocument(embed()));
    await drawn();
    const at = (text: string) => {
      const widget = screen.getAllByText(text)[0]!;
      const [, b] = widget.computeBounds(screen.getByName("table-embed"));
      return { left: Math.round(b.getX()), top: Math.round(b.getY()), width: Math.round(b.getWidth()) };
    };
    const cells = [`Task ${N - 1}`, `Task ${N - 3}`, String(N - 2)];
    let before: ReturnType<typeof at>[] = [];
    await waitFor(() => {
      before = cells.map(at);
      expect(before[0]!.width).toBeGreaterThan(0);
    });
    await userEvent.click(screen.getAllByText(`Task ${N - 2}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(cells.map(at)).toEqual(before));
  });

  // The table's widths allow for its controls (the "+" for a new field takes a column's room), so a
  // preview without them would lay its columns out differently, and they'd move as it opened.
  it("draws the controls the table will have, and none when it's only to look at", async () => {
    const found = (root: Gtk.Widget): number => {
      let n = root.getTooltipText() === "Add Field" ? 1 : 0;
      for (let c = root.getFirstChild(); c; c = c.getNextSibling()) n += found(c);
      return n;
    };
    await render(inDocument(embed()));
    expect(found(await drawn())).toBe(1);
    await cleanup();
    await render(inDocument(embed({ readOnly: true })));
    expect(found(await drawn())).toBe(0);
  });

  it("opens the table when it's pressed, and shows the rest when that's asked for", async () => {
    await render(inDocument(embed()));
    await drawn();
    await userEvent.click(screen.getByName("table-embed-more"));
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 6}`).length).toBeGreaterThan(0));
    expect(screen.queryByName("table-embed-more")).toBeNull();
  });

  it("is read when the table is changed elsewhere, as what it last showed may have gone", async () => {
    let hear: (() => void) | undefined;
    const onChanges = (at: string, cb: (changes: []) => void) => {
      if (at === join(root, "big.table")) hear = () => cb([]);
      return () => {};
    };
    await render(inDocument(embed({ onChanges })));
    await drawn();
    writeFileSync(rowsFile, readFileSync(rowsFile, "utf8").split("\n").filter((l) => !l.includes(`"Task ${N - 1}"`)).join("\n"));
    await act(() => hear!());
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 6}`).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(`Task ${N - 1}`)).toHaveLength(0);
  });

  it("takes an edit once it's open, in the row it was made to", async () => {
    await render(inDocument(embed()));
    await drawn();
    // As a press on it does: the cell takes the keyboard.
    let cell: Gtk.Widget = screen.getAllByText(`Task ${N - 3}`)[0]!;
    while (!cell.getFocusable()) cell = cell.getParent()!;
    await act(async () => void cell.grabFocus());
    await waitFor(() => expect(preview()).toBeNull());
    const label = await waitFor(() => {
      const found = screen.getAllByText(`Task ${N - 3}`).filter((w) => w.getMapped());
      expect(found.length).toBeGreaterThan(0);
      return found[0]!;
    });
    // The cell chosen in the preview is the one chosen in the table.
    await waitFor(() => {
      const focused = (label.getRoot() as Gtk.Window).getFocus();
      expect(focused && (label === focused || label.isAncestor(focused)) && focused.isAncestor(screen.getByName("table-embed"))).toBe(true);
    });
    await userEvent.click(label);
    const entry = await screen.findByDisplayValue(`Task ${N - 3}`);
    await userEvent.clear(entry);
    await userEvent.type(entry, "Edited from a preview");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(() => {
      const lines = readFileSync(rowsFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; title: string });
      expect(lines).toHaveLength(N);
      expect(lines.filter((r) => r.title === "Edited from a preview").map((r) => r.id)).toEqual([`r${N - 3}`]);
    }, { timeout: 5000 });
  });

  // #914: the preview's cell has no editor of its own, so nothing typed in it is lost when the table takes its place.
  it("keeps what's typed on a pressed cell before the table takes its place, and the table's edit starts with it", async () => {
    await render(inDocument(embed()));
    await drawn();
    // The cell's own press (a test's click fires only the gestures of the widget it's given).
    let cell: Gtk.Widget = screen.getAllByText(`Task ${N - 3}`)[0]!;
    while (!cell.getFocusable()) cell = cell.getParent()!;
    await userEvent.click(cell);
    // Typed straight after the press, while it's still the preview: no editor opened in it.
    const shown = preview();
    expect(shown).not.toBeNull();
    expect(screen.queryByDisplayValue(`Task ${N - 3}`)).toBeNull();
    const focus = (shown!.getRoot() as Gtk.Window).getFocus();
    expect(focus && focus.isAncestor(shown!)).toBe(true);
    await userEvent.keyboard(focus!, "Zex{Backspace}d");
    await waitFor(() => expect(preview()).toBeNull());
    const entry = await screen.findByDisplayValue("Zed", { timeout: 5000 });
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(() => {
      const lines = readFileSync(rowsFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; title: string });
      expect(lines.filter((r) => r.title === "Zed").map((r) => r.id)).toEqual([`r${N - 3}`]);
    }, { timeout: 5000 });
  });

  // A preview has nothing to do what a menu says: Delete Row in one of its own did nothing.
  it("right-clicked, opens the table with the menu of the row or the header that was pressed", async () => {
    const all = (root: Gtk.Widget): Gtk.Widget[] => {
      const found = [root];
      for (let c = root.getFirstChild(); c; c = c.getNextSibling()) found.push(...all(c));
      return found;
    };
    const rightClick = async (text: string) => {
      const from = all(await drawn()).find((w) => {
        const controllers = w.observeControllers();
        const has = Array.from({ length: controllers.getNItems() }, (_, i) => controllers.getItem(i));
        return has.some((c) => c instanceof Gtk.GestureClick && c.getButton() === 3 && c.getPropagationPhase() === Gtk.PropagationPhase.CAPTURE);
      })!;
      let at = { x: 0, y: 0 };
      await waitFor(() => {
        const [, b] = screen.getAllByText(text)[0]!.computeBounds(from);
        expect(b.getWidth()).toBeGreaterThan(0);
        at = { x: b.getX() + b.getWidth() / 2, y: b.getY() + b.getHeight() / 2 };
      });
      await fireEvent(getController(from, Gtk.GestureClick)!, "pressed", 1, at.x, at.y);
    };
    const opened = async (name: string) => {
      let button: Gtk.MenuButton | undefined;
      await waitFor(
        () => {
          expect(preview()).toBeNull();
          button = all(screen.getByName("table-embed")).find((w): w is Gtk.MenuButton => w instanceof Gtk.MenuButton && w.getTooltipText() === name && w.getPopover()?.getVisible() === true);
          expect(button).toBeTruthy();
        },
        { timeout: 5000 },
      );
      return button!;
    };
    await render(inDocument(embed()));
    await rightClick(`Task ${N - 3}`);
    const row = await opened("Row Actions");
    // Its cell is chosen, and not opened to type in.
    expect(screen.queryByDisplayValue(`Task ${N - 3}`)).toBeNull();
    await act(() => void row.activateAction("row.delete", null));
    // It does something: the row that was pressed is deleted, and the table says so.
    expect(await screen.findByText(`Deleted “Task ${N - 3}”`, { timeout: 5000 })).toBeTruthy();

    await cleanup();
    await render(inDocument(embed()));
    await rightClick("title");
    await opened("Field Actions");

    // A card's, in a view that draws them.
    await cleanup();
    await render(inDocument(embed({ address: ADDRESS.replace("view=v1", "view=v2") })));
    await drawn();
    const card = all(preview()!).filter((w) => w instanceof Gtk.MenuButton && w.getTooltipText() === "Row Actions")[2]!.getParent()!;
    await fireEvent(getController(card, Gtk.GestureClick)!, "pressed", 1, 5, 5);
    await act(() => void opened("Row Actions").then((menu) => menu.activateAction("row.delete", null)));
    // The one before went at once, so the third is the next.
    expect(await screen.findByText(`Deleted “Task ${N - 4}”`, { timeout: 5000 })).toBeTruthy();
  });

  it("only to look at, takes no edit", async () => {
    await render(inDocument(embed({ readOnly: true })));
    await drawn();
    const before = readFileSync(rowsFile, "utf8");
    await userEvent.click(screen.getAllByText(`Task ${N - 3}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await userEvent.click((await screen.findAllByText(`Task ${N - 3}`)).filter((w) => w.getMapped())[0]!);
    expect(screen.queryByDisplayValue(`Task ${N - 3}`)).toBeNull();
    expect(readFileSync(rowsFile, "utf8")).toBe(before);
  });

  it("is made again once the file has changed", async () => {
    const first = await render(inDocument(embed()));
    await drawn();
    await first.unmount();
    writeFileSync(rowsFile, `${readFileSync(rowsFile, "utf8")}${JSON.stringify({ id: "new", title: "Newest", n: 99999 })}\n`);
    await render(inDocument(embed()));
    await drawn();
    expect(screen.queryAllByText("Newest").length).toBeGreaterThan(0);
  });

  it("gives way to the table when another view of the file changes it", async () => {
    await render(inDocument(embed()));
    await drawn();
    const read = await readEmbed({ address: ADDRESS, baseDir: root });
    if (read.kind !== "shown") throw new Error(read.text);
    tellHeld(join(root, "big.table"), "tasks", read.library.tables[read.key]!, {});
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
  });

  it("is a small table's as well, whole when it has no more rows", async () => {
    writeFileSync(rowsFile, `${JSON.stringify({ id: "a", title: "Only", n: 1 })}\n`);
    await render(inDocument(embed()));
    await drawn();
    expect(screen.queryAllByText("Only").length).toBeGreaterThan(0);
    expect(screen.queryByName("table-embed-more")).toBeNull();
  });

  it("draws a list", async () => {
    await render(inDocument(embed({ address: ADDRESS.replace("v1", "v2") })));
    await drawn();
    expect(screen.queryAllByText(`Task ${N - 5}`).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(`Task ${N - 6}`)).toHaveLength(0);
  });
});

describe("an embed that scrolls to the rest", () => {
  const SCROLLS = ADDRESS.replace("&rest=more", "");
  it("is drawn from its preview too, as tall as the table", async () => {
    await render(inDocument(embed({ address: SCROLLS })));
    const box = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(box.getHeight()).toBeGreaterThan(100));
    expect(screen.queryByName("table-embed-more")).toBeNull();
    const before = (screen.getByName("table-embed") as Gtk.Box).getHeight();
    await userEvent.click(screen.getAllByText(`Task ${N - 2}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect((screen.getByName("table-embed") as Gtk.Box).getHeight()).toBe(before));
  });

  it("holds only the rows it was asked for", async () => {
    await render(inDocument(embed({ address: SCROLLS })));
    await drawn();
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(`Task ${N - 6}`)).toHaveLength(0);
    expect((JSON.parse([...store.held.values()][0]!) as { rows: unknown[] }).rows).toHaveLength(5);
  });

  it("opens the table when it's scrolled", async () => {
    await render(inDocument(embed({ address: SCROLLS, caption: undefined })));
    const box = (await drawn()) as Gtk.Box;
    const controllers = box.observeControllers();
    let scroll: Gtk.EventControllerScroll | null = null;
    for (let i = 0; i < controllers.getNItems(); i++) {
      const c = controllers.getItem(i);
      if (c instanceof Gtk.EventControllerScroll) scroll = c;
    }
    expect(scroll).not.toBeNull();
    await act(async () => void scroll!.emit("scroll", 0, 1));
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
  });
});

describe("an embed that doesn't say how many rows", () => {
  const UNCOUNTED = ADDRESS.replace("&rows=5&rest=more", "");
  it("is drawn from its preview: as many rows as fit, as tall as the table, each where the table puts it", async () => {
    await render(inDocument(embed({ address: UNCOUNTED, caption: undefined })));
    const box = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(box.getHeight()).toBeGreaterThan(300));
    // As many rows as could show in its 480 px, at the shortest a row can be, and no more.
    expect(rowsFilling({}, EMBED_MAX_HEIGHT)).toBe(21);
    expect((JSON.parse([...store.held.values()][0]!) as { rows: unknown[] }).rows).toHaveLength(21);
    const at = (text: string) => {
      const widget = screen.getAllByText(text)[0]!;
      const [, b] = widget.computeBounds(screen.getByName("table-embed"));
      return { left: Math.round(b.getX()), top: Math.round(b.getY()), width: Math.round(b.getWidth()) };
    };
    // The last row on screen, at its foot, is drawn as well.
    const cells = [`Task ${N - 1}`, `Task ${N - 4}`, String(N - 2), `Task ${N - 10}`];
    let before: ReturnType<typeof at>[] = [];
    await waitFor(() => {
      before = cells.map(at);
      expect(before.every((b) => b.width > 0)).toBe(true);
      expect(before[3]!.top).toBeLessThan(EMBED_MAX_HEIGHT);
    });
    const height = (screen.getByName("table-embed") as Gtk.Box).getHeight();
    await userEvent.click(screen.getAllByText(`Task ${N - 2}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(cells.map(at)).toEqual(before));
    expect((screen.getByName("table-embed") as Gtk.Box).getHeight()).toBe(height);
  });

  it("opens the table when it's scrolled", async () => {
    await render(inDocument(embed({ address: UNCOUNTED, caption: undefined })));
    const box = (await drawn()) as Gtk.Box;
    const controllers = box.observeControllers();
    let scroll: Gtk.EventControllerScroll | null = null;
    for (let i = 0; i < controllers.getNItems(); i++) {
      const c = controllers.getItem(i);
      if (c instanceof Gtk.EventControllerScroll) scroll = c;
    }
    await act(async () => void scroll!.emit("scroll", 0, 1));
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
  });

  it("is a small table's whole, as tall as its rows and no taller, as the table is", async () => {
    writeFileSync(rowsFile, ["a", "b"].map((id, i) => `${JSON.stringify({ id, title: `Only ${id}`, n: i })}\n`).join(""));
    await render(inDocument(embed({ address: UNCOUNTED, caption: undefined })));
    const box = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(screen.queryAllByText("Only a").length).toBeGreaterThan(0));
    await waitFor(() => expect(box.getHeight()).toBeGreaterThan(0));
    const height = (screen.getByName("table-embed") as Gtk.Box).getHeight();
    expect(height).toBeLessThan(EMBED_MAX_HEIGHT);
    await userEvent.click(screen.getAllByText("Only b")[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect((screen.getByName("table-embed") as Gtk.Box).getHeight()).toBe(height));
  });
});

describe("an embed that shows a cell file's column", () => {
  const FILES = ADDRESS.replace("v1", "v5");
  it("is drawn from its preview, each cell where the table puts it and as it draws it", async () => {
    await render(inDocument(embed({ address: FILES })));
    await drawn();
    const at = (text: string) => {
      const widget = screen.getAllByText(text).filter((w) => w.getMapped())[0]!;
      const [, b] = widget.computeBounds(screen.getByName("table-embed"));
      return { left: Math.round(b.getX()), top: Math.round(b.getY()), width: Math.round(b.getWidth()) };
    };
    const cells = [`Task ${N - 1}`, `Task ${N - 2}`, `photo-${N - 2}.png`, String(N - 3)];
    let before: ReturnType<typeof at>[] = [];
    await waitFor(() => {
      before = cells.map(at);
      expect(before[0]!.width).toBeGreaterThan(0);
    });
    const height = (screen.getByName("table-embed") as Gtk.Box).getHeight();
    await userEvent.click(screen.getAllByText(`Task ${N - 3}`)[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(cells.map(at)).toEqual(before));
    expect((screen.getByName("table-embed") as Gtk.Box).getHeight()).toBe(height);
  });
});

describe("an embed of a grouped view", () => {
  const GROUPED = ADDRESS.replace("v1", "v3");
  it("is drawn from its preview: its first group's heading and rows, where the table puts them", async () => {
    await render(inDocument(embed({ address: GROUPED })));
    await drawn();
    // The highest n is 5999, a blue one (every third is red): blue comes first, with all 4,000 of its rows counted.
    await waitFor(() => expect(screen.queryAllByText("Team · blue").length).toBeGreaterThan(0));
    expect(screen.queryAllByText("4000").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Team · red")).toHaveLength(0);
    for (const n of [5999, 5998, 5996, 5995, 5993]) expect(screen.queryAllByText(`Task ${n}`).length, `Task ${n}`).toBeGreaterThan(0);
    expect(screen.queryAllByText("Task 5997")).toHaveLength(0);
    const at = (text: string) => {
      const widget = screen.getAllByText(text)[0]!;
      const [, b] = widget.computeBounds(screen.getByName("table-embed"));
      return { left: Math.round(b.getX()), top: Math.round(b.getY()), width: Math.round(b.getWidth()) };
    };
    const cells = ["Team · blue", "Task 5999", "Task 5993"];
    let before: ReturnType<typeof at>[] = [];
    await waitFor(() => {
      before = cells.map(at);
      expect(before[0]!.width).toBeGreaterThan(0);
    });
    await userEvent.click(screen.getAllByText("Task 5996")[0]!);
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(cells.map(at)).toEqual(before));
  });

  it("is read instead when it has more groups than a preview keeps", async () => {
    await render(inDocument(embed({ address: ADDRESS.replace("v1", "v4") })));
    await waitFor(() => expect(screen.queryAllByText("Task 0").length).toBeGreaterThan(0));
    expect(preview()).toBeNull();
    expect(store.held.size).toBe(0);
  });
});

describe("an embed of a single-file .table", () => {
  const ONE = ADDRESS.replace("big.table", "one/big.table").replace("&rest=more", "");
  const packed = async () => {
    mkdirSync(join(root, "one"));
    await packTableFileFrom(nodeFs, join(root, "big.table"), join(root, "one", "big.table"));
  };
  const inside = (w: Gtk.Widget, of: Gtk.Widget) => w === of || w.isAncestor(of);

  it("is drawn from its preview, read from the file where it is, and opens it when it's scrolled", async () => {
    await packed();
    await render(inDocument(embed({ address: ONE, caption: undefined })));
    const box = (await drawn()) as Gtk.Box;
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(`Task ${N - 6}`)).toHaveLength(0);
    expect((JSON.parse([...store.held.values()][0]!) as { rows: unknown[] }).rows).toHaveLength(5);
    expect(readdirSync(join(root, "one"))).toEqual(["big.table"]);
    const controllers = box.observeControllers();
    let scroll: Gtk.EventControllerScroll | null = null;
    for (let i = 0; i < controllers.getNItems(); i++) {
      const c = controllers.getItem(i);
      if (c instanceof Gtk.EventControllerScroll) scroll = c;
    }
    await act(async () => void scroll!.emit("scroll", 0, 1));
    await waitFor(() => expect(preview()).toBeNull());
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
  });

  it("gives way to the table when the file is edited in another view of it", async () => {
    await packed();
    await render(
      inDocument(
        <>
          {embed({ address: ONE.replace("&rows=5", ""), previews: undefined, caption: undefined })}
          {embed({ address: ONE, caption: undefined })}
        </>,
      ),
    );
    await drawn();
    const [whole] = screen.getAllByName("table-embed");
    const label = await waitFor(() => {
      const found = screen.getAllByText(`Task ${N - 3}`).filter((w) => w.getMapped() && inside(w, whole!));
      expect(found.length).toBeGreaterThan(0);
      return found[0]!;
    });
    await userEvent.click(label);
    const entry = await screen.findByDisplayValue(`Task ${N - 3}`);
    await userEvent.clear(entry);
    await userEvent.type(entry, "Edited beside it");
    await userEvent.keyboard(entry, "{Enter}");
    await waitFor(() => expect(preview()).toBeNull(), { timeout: 5000 });
    await waitFor(() => expect(screen.queryAllByText("Edited beside it").length).toBeGreaterThan(1));
  });
});

describe("an embed that is read instead", () => {
  const readNow = async (element: React.ReactNode) => {
    await render(inDocument(element));
    await waitFor(() => expect(screen.queryAllByText(`Task ${N - 1}`).length).toBeGreaterThan(0));
    expect(preview()).toBeNull();
  };

  it("is one with no store, or one a preview can't be sure of", async () => {
    await readNow(embed({ previews: undefined }));
    await cleanup();
    writeFileSync(rowsFile, `${readFileSync(rowsFile, "utf8")}not a row\n`);
    await readNow(embed());
    expect(store.held.size).toBe(0);
  });

  it("says why when it's outside the folder", async () => {
    await render(inDocument(embed({ within: join(root, "big.table") })));
    expect(await screen.findByName("table-embed-problem")).toBeTruthy();
  });
});
