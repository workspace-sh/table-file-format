import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableForm } from "@workspace.sh/table-gtk/embed";
import { checkEntry, formDefinition, type Field, type View } from "@workspace.sh/table-core";
import { afterEach, expect, it } from "vitest";

// A form says who's asking at its start, with the rest in a box under the questions: the link at the start opens
// the box and shows it, not only its title.

const fields = Array.from({ length: 12 }, (_, i) => ({ id: `field${String(i).padStart(8, "0")}`, name: `q${i}`, type: "string", title: `Question ${i}` })) as Field[];
const view = {
  id: "viewformaaaaa",
  name: "Sign up",
  layout: "form",
  fields: fields.map((f) => f.name),
  form: { title: "Sign up", about: { who: "Research & Design <Studio>", contact: "hello@example.com", why: "To plan <it>" }, retain: "P1Y" },
} as unknown as View;

afterEach(cleanup);

it("shows what the box says when its link is pressed, and goes back to the start", async () => {
  const form = formDefinition({ fields }, view);
  await render(
    <AdwApplication>
      <AdwApplicationWindow defaultWidth={700} defaultHeight={500}>
        <TableForm form={form} check={(values, given) => checkEntry(form, values, given)} onSubmit={async () => ({ ok: true })} />
      </AdwApplicationWindow>
    </AdwApplication>,
    { container: rootElement },
  );
  await screen.findByText(/Research & Design <Studio>/);
  const link = (await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "About this form and your answers" })) as unknown as Gtk.Widget;
  let around: Gtk.Widget | null = link;
  while (around && !(around instanceof Gtk.ScrolledWindow)) around = around.getParent();
  const scroller = around as Gtk.ScrolledWindow;
  /** How far down what's seen a piece of text is. */
  const downTo = async (text: string) => {
    const [, bounds] = ((await screen.findByText(text)) as unknown as Gtk.Widget).computeBounds(scroller);
    return bounds.getY();
  };

  await userEvent.click(link);
  await waitFor(async () => {
    expect(scroller.getVadjustment().getValue()).toBeGreaterThan(0);
    expect(await downTo("Back to the start")).toBeLessThan(150);
    expect(await downTo("hello@example.com")).toBeLessThan(scroller.getHeight());
  });

  await userEvent.click((await screen.findByText("Back to the start")) as unknown as Gtk.Widget);
  await waitFor(() => expect(scroller.getVadjustment().getValue()).toBeLessThan(link.getHeight() * 5));
});
