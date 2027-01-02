import type * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwWindow } from "@gtkx/jsx/adw";
import { act, render, screen, userEvent, waitFor } from "@gtkx/testing";
import type { Row, TableSchema, View } from "@workspace.sh/table-core";
import { LayoutView, ViewSettings } from "@workspace.sh/table-gtk";
import { describe, expect, it, vi } from "vitest";

// Adding is offered where the new thing will go, in every view (#1077): under each group, at the foot of a
// long table, after the last card, and in a view with nothing in it.

const schema: TableSchema = {
  fields: [
    { name: "name", type: "string", title: "Name" },
    { name: "city", type: "string", title: "City" },
    { name: "on", type: "date", title: "On" },
  ],
};
const row = (i: number, city: string): Row => ({ id: `r${i}`, name: `Row ${i}`, city });
const long = Array.from({ length: 200 }, (_, i) => row(i, i < 100 ? "Leeds" : "York"));
const table: View = { id: "v", name: "V", layout: "table" } as View;

const draw = (view: View, rows: Row[], onAddRow?: (values?: Record<string, unknown>) => string | void, more: object = {}) =>
  // An Adwaita window, as the app's: dialogs open inside it.
  render(
    <AdwWindow defaultWidth={900} defaultHeight={600}>
      <LayoutView layout={view.layout} view={view} rows={rows} allRows={rows} schema={schema} {...(onAddRow ? { onAddRow } : {})} {...more} />
    </AdwWindow>,
  );
const foot = async () => (await screen.findAllByName("add-row-foot"))[0] as Gtk.Box;
const words = (widget: Gtk.Widget): string => (widget instanceof Gtk.Label ? widget.getLabel() : words(widget.getFirstChild()!));
const buttonOf = (widget: Gtk.Widget) => {
  let at: Gtk.Widget | null = widget;
  while (at && !(at instanceof Gtk.Button)) at = at.getFirstChild();
  return at as Gtk.Button;
};
const scroller = (from: Gtk.Widget) => {
  let at: Gtk.Widget | null = from;
  while (at && !(at instanceof Gtk.ScrolledWindow)) at = at.getParent();
  return at as Gtk.ScrolledWindow;
};

describe("adding, where the new thing will go", () => {
  it("under each group's last row, into that group", async () => {
    const add = vi.fn(() => undefined);
    await draw({ ...table, group: { field: "city" } }, [row(1, "Leeds"), row(2, "Leeds"), row(3, "York")], add);
    await waitFor(async () => expect(await screen.findAllByName("group-add-row")).toHaveLength(2));
    // Each is part of its group: not one more at the table's end.
    expect(await screen.findAllByText("+ New row")).toHaveLength(2);
    await userEvent.click(buttonOf((await screen.findAllByName("group-add-row"))[1]!));
    expect(add).toHaveBeenLastCalledWith({ city: "York" });
    await userEvent.click(buttonOf((await screen.findAllByName("group-add-row"))[0]!));
    expect(add).toHaveBeenLastCalledWith({ city: "Leeds" });
  });

  it("the rows are where the layout says, with a line under each group", async () => {
    await draw({ ...table, group: { field: "city" } }, [row(1, "Leeds"), row(2, "York"), row(3, "York")], () => undefined);
    await waitFor(async () => {
      const lines = await screen.findAllByName("group-add-row");
      expect(lines).toHaveLength(2);
      for (const line of lines) expect(line.getHeight()).toBe(37);
    });
  });

  it("at the foot of a long table, until its own place is in view", async () => {
    const add = vi.fn(() => undefined);
    await draw(table, long, add);
    await waitFor(async () => expect((await foot()).getVisible()).toBe(true));
    expect(words(await foot())).toBe("+ New row");
    await userEvent.click(buttonOf(await foot()));
    expect(add).toHaveBeenCalledTimes(1);
    const down = scroller((await screen.findAllByText("Row 1"))[0]!).getVadjustment();
    await act(() => down.setValue(down.getUpper()));
    await waitFor(() => expect(screen.queryAllByName("add-row-foot")).toHaveLength(0));
    // One line: its own, in the same spot.
    expect((await screen.findAllByText("+ New row")).filter((w) => w.getMapped())).toHaveLength(1);
    await act(() => down.setValue(0));
    await waitFor(async () => expect((await foot()).getVisible()).toBe(true));
  });

  it("names the group at the foot, and adds to it", async () => {
    const add = vi.fn(() => undefined);
    await draw({ ...table, group: { field: "city" } }, long, add);
    await waitFor(async () => expect(words(await foot())).toBe("+ New row in Leeds"));
    const down = scroller((await screen.findAllByText("Row 1"))[0]!).getVadjustment();
    await act(() => down.setValue(down.getUpper() * 0.7));
    await waitFor(async () => expect(words(await foot())).toBe("+ New row in York"));
    await userEvent.click(buttonOf(await foot()));
    expect(add).toHaveBeenLastCalledWith({ city: "York" });
  });

  it("not where nothing can be added", async () => {
    await draw({ ...table, group: { field: "city" } }, long);
    await screen.findByText("Row 1");
    expect(screen.queryAllByName("group-add-row")).toHaveLength(0);
    expect(screen.queryAllByName("add-row-foot")).toHaveLength(0);
  });

  it("a board's column takes a card with the column's value, asked for first", async () => {
    const add = vi.fn(() => "new");
    await draw({ id: "b", name: "B", layout: "board", board_field: "city" } as View, [row(1, "Leeds"), row(2, "York")], add);
    const entries = await screen.findAllByName("add-entry");
    expect(entries).toHaveLength(2);
    await userEvent.click(entries[1]!);
    await screen.findByText("New Card");
    // The cursor is in the first question, so a space typed is a space and not a press of Cancel.
    const holds = (w: Gtk.Widget | null): boolean => !!w && (w instanceof Gtk.Text || holds(w.getParent()));
    await waitFor(() => expect(holds((entries[1]!.getRoot() as Gtk.Window).getFocus())).toBe(true));
    expect(add).not.toHaveBeenCalled();
    await userEvent.click((await screen.findAllByName("add-row-confirm"))[0]!);
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ city: "York" })));
    await waitFor(() => expect(screen.queryByText("New Card")).toBeNull());
  });

  it("adds a row with nothing in it", async () => {
    const add = vi.fn(() => "new");
    await draw({ id: "l", name: "L", layout: "list" } as View, [row(1, "Leeds")], add);
    await userEvent.click(await screen.findByText("+ New"));
    const confirm = (await screen.findAllByName("add-row-confirm"))[0] as Gtk.Button;
    expect(confirm.getSensitive()).toBe(true);
    await userEvent.click(confirm);
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryAllByName("add-row-confirm")).toHaveLength(0));
  });

  it("asks before dropping what was typed, and adds nothing", async () => {
    const add = vi.fn(() => "new");
    await draw({ id: "l", name: "L", layout: "list" } as View, [row(1, "Leeds")], add);
    await userEvent.click(await screen.findByText("+ New"));
    const name = (await screen.findAllByRole(Gtk.AccessibleRole.TEXT_BOX)).find((w) => w.getMapped())!;
    await userEvent.type(name, "Half a na");
    await userEvent.click(await screen.findByText("Cancel"));
    await screen.findByText("Discard what you typed?");
    await userEvent.click(await screen.findByText("Discard"));
    await waitFor(() => expect(screen.queryAllByName("add-row-confirm")).toHaveLength(0));
    expect(add).not.toHaveBeenCalled();
  });

  for (const layout of ["table", "board", "gallery", "list", "chart"] as const)
    it(`a ${layout} with nothing in it still offers the first`, async () => {
      await draw({ id: "e", name: "E", layout } as View, [], () => "new");
      await waitFor(async () => {
        const offered = (await screen.findAllByRole(Gtk.AccessibleRole.LABEL)).filter((w) => w instanceof Gtk.Label && w.getMapped() && w.getLabel().startsWith("+ New"));
        expect(offered.length).toBeGreaterThan(0);
      });
    });

  it("a form offers a question to whoever can edit it", async () => {
    const ask = vi.fn();
    await draw({ id: "f", name: "F", layout: "form", fields: ["name"] } as View, [], () => "new", { onAddQuestion: ask });
    await userEvent.click(await screen.findByText("+ Add Question"));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("its settings open at a new question, with every question named", async () => {
    const onAddField = vi.fn();
    await render(
      <AdwWindow defaultWidth={900} defaultHeight={600}>
        <ViewSettings view={{ id: "f", name: "F", layout: "form", fields: ["name", "city"] } as View} schema={schema} onChange={vi.fn()} onAddField={onAddField} onClose={vi.fn()} askQuestion={1} />
      </AdwWindow>,
    );
    for (const asked of ["Name", "City"]) expect((await screen.findAllByText(asked)).some((w) => w.getMapped())).toBe(true);
    const question = (await screen.findAllByName("new-question"))[0] as Adw.EntryRow;
    await waitFor(() => expect((question.getRoot() as Gtk.Window).getFocus()).toBe(question.getDelegate()));
  });
});
