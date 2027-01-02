import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox } from "@gtkx/jsx/gtk";
import { act, cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import type { Field } from "@workspace.sh/table-core";
import { EditableCell } from "@workspace.sh/table-gtk";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

// A list of choices too long to show opens at the one chosen, or the first one ticked, and stays put as choices are ticked.

afterEach(cleanup);

const field = { name: "where", type: "array", constraints: { enum: Array.from({ length: 60 }, (_, i) => `Place ${i + 1}`) } } as Field;

function Cell({ ticked }: { ticked: string[] }) {
  const [value, setValue] = useState<unknown>(ticked);
  return (
    <GtkBox valign={Gtk.Align.START} halign={Gtk.Align.START} widthRequest={200}>
      <EditableCell field={field} value={value} onCommit={setValue} />
    </GtkBox>
  );
}

const box = async (name: string) => (await screen.findByRole(Gtk.AccessibleRole.CHECKBOX, { name })) as unknown as Gtk.CheckButton;
const scrollerOf = (w: Gtk.Widget): Gtk.ScrolledWindow => {
  let at: Gtk.Widget | null = w;
  while (at && !(at instanceof Gtk.ScrolledWindow)) at = at.getParent();
  return at!;
};
/** Where a choice's middle is in the part of the list on show, from 0 at its top to 1 at its foot. */
const middle = (w: Gtk.Widget) => {
  const scroller = scrollerOf(w);
  const [, b] = w.computeBounds(scroller);
  return (b.getY() + b.getHeight() / 2) / scroller.getHeight();
};
const open = async () => {
  const button = (await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Choose where" })) as unknown as Gtk.MenuButton;
  await act(() => button.popup());
  return button;
};

it("opens with the first ticked one in the middle, each time, and ticking moves nothing", async () => {
  await render(<Cell ticked={["Place 41", "Place 30"]} />);
  const button = await open();
  const thirty = await box("Place 30");
  await waitFor(() => expect(Math.abs(middle(thirty) - 0.5)).toBeLessThan(0.1));
  expect(thirty.hasFocus()).toBe(true);

  const down = scrollerOf(thirty).getVadjustment();
  const at = down.getValue();
  await userEvent.click(await box("Place 28"));
  expect(down.getValue()).toBe(at);

  await act(() => button.popdown());
  await waitFor(() => expect(thirty.getMapped()).toBe(false));
  down.setValue(0);
  await act(() => button.popup());
  await waitFor(() => expect(Math.abs(middle(screen.getByRole(Gtk.AccessibleRole.CHECKBOX, { name: "Place 28" }) as unknown as Gtk.Widget) - 0.5)).toBeLessThan(0.1));
});

it("opens at its top with none ticked", async () => {
  await render(<Cell ticked={[]} />);
  await open();
  const first = await box("Place 1");
  await waitFor(() => expect(scrollerOf(first).getHeight()).toBeGreaterThan(100));
  expect(scrollerOf(first).getVadjustment().getValue()).toBe(0);
});

it("a drop-down of one choice opens with it in view", async () => {
  await render(
    <GtkBox valign={Gtk.Align.START} halign={Gtk.Align.START} widthRequest={200}>
      <EditableCell field={{ ...field, type: "string" }} value="Place 45" onCommit={() => {}} autoEdit />
    </GtkBox>,
  );
  const shown = (await screen.findAllByText("Place 45"))[0]! as unknown as Gtk.Widget;
  let drop: Gtk.Widget = shown;
  while (!(drop instanceof Gtk.DropDown)) drop = drop.getParent()!;
  const inList = () => (screen.queryAllByText("Place 45") as unknown as Gtk.Widget[]).find((w) => w !== shown);
  await act(() => void drop.activate());
  await waitFor(() => {
    const at = middle(inList()!);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(1);
  });
});
