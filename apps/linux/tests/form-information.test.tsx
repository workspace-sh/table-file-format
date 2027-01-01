import type * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { TableForm } from "@workspace.sh/table-gtk/embed";
import { checkEntry, formDefinition, type Field, type View } from "@workspace.sh/table-core";
import { afterEach, expect, it } from "vitest";

// A form says who's asking at its start, and the rest in a dialog over it, opened from there and from a row above Send.
// One that asks a question or a section at a time is shown so.

const fields = Array.from({ length: 12 }, (_, i) => ({ id: `field${String(i).padStart(8, "0")}`, name: `q${i}`, type: "string", title: `Question ${i}` })) as Field[];
const view = {
  id: "viewformaaaaa",
  name: "Sign up",
  layout: "form",
  fields: fields.map((f) => f.name),
  form: { title: "Sign up", about: { who: "Research & Design <Studio>", contact: "hello@example.com", why: "To plan <it>" }, retain: "P1Y" },
} as unknown as View;

afterEach(cleanup);

const show = async (form: ReturnType<typeof formDefinition>, onSubmit = async (_values: Record<string, unknown>) => ({ ok: true }) as const) => {
  await render(
    <AdwApplication>
      <AdwApplicationWindow defaultWidth={700} defaultHeight={500}>
        <TableForm form={form} check={(values, given) => checkEntry(form, values, given)} onSubmit={onSubmit} />
      </AdwApplicationWindow>
    </AdwApplication>,
    { container: rootElement },
  );
};
const button = (name: string) => screen.findByRole(Gtk.AccessibleRole.BUTTON, { name }) as unknown as Promise<Gtk.Widget>;
const dialog = () => screen.queryByRole(Gtk.AccessibleRole.DIALOG) as unknown as Adw.Dialog | null;

it("says who's asking and what happens to the answers in a dialog, from the start and from above Send", async () => {
  await show(formDefinition({ fields }, view));
  // Not on the page itself.
  expect(screen.queryByText("hello@example.com")).toBeNull();
  for (const row of [/^Who’s asking: Research & Design <Studio>/, /^About this form$/]) {
    await userEvent.click((await screen.findByText(row)) as unknown as Gtk.Widget);
    // Someone else's words, as they wrote them.
    await screen.findByText("hello@example.com");
    dialog()!.close();
    await waitFor(() => expect(dialog()).toBeNull());
  }
});

it("asks a question at a time, and keeps someone on one that isn't answered", async () => {
  const three = fields.slice(0, 3).map((f, i) => (i === 1 ? { ...f, constraints: { required: true } } : f)) as Field[];
  const sent: Record<string, unknown>[] = [];
  await show(formDefinition({ fields: three }, { ...view, fields: three.map((f) => f.name), form: { ...(view as unknown as { form: object }).form, pages: "questions" } } as unknown as View), async (values) => {
    sent.push(values);
    return { ok: true } as const;
  });
  const along = () => (screen.getByRole(Gtk.AccessibleRole.PROGRESS_BAR) as unknown as Gtk.ProgressBar).getFraction();
  await screen.findByText("Sign up");
  expect(screen.queryByText("Question 0", { exact: false })).toBeNull();
  expect(along()).toBe(0);

  await userEvent.click(await button("Start"));
  await screen.findByText("Question 1 of 3");
  expect(screen.queryByText("Sign up")).toBeNull();
  await userEvent.click(await button("Next"));
  await screen.findByText("Question 2 of 3");
  expect(along()).toBeCloseTo(0.5);
  // A line that's seen: one with no height is still there to be asked how full it is.
  expect((screen.getByRole(Gtk.AccessibleRole.PROGRESS_BAR) as unknown as Gtk.Widget).getFirstChild()!.getHeight()).toBeGreaterThan(0);

  // This one has to be answered.
  await userEvent.click(await button("Next"));
  await screen.findByText("Enter an answer");
  await screen.findByText("Question 2 of 3");
  const box = (await screen.findByRole(Gtk.AccessibleRole.TEXT_BOX)) as unknown as Gtk.Widget;
  await userEvent.type(box, "here");
  await userEvent.click(await button("Next"));
  await screen.findByText("Question 3 of 3");
  await userEvent.click(await button("Back"));
  await screen.findByText("Question 2 of 3");
  await userEvent.click(await button("Next"));
  await userEvent.click(await button("Next"));

  // The last: what's said of the form, and Send.
  await screen.findByText("That’s everything");
  await screen.findByText("About this form");
  await userEvent.click(await button("Send"));
  await waitFor(() => expect(sent).toEqual([{ q1: "here" }]));
});

it("puts a section's words on the page, and says what else there is to say of an answer that was sent", async () => {
  const named = fields.slice(0, 1);
  const about = { ...view, fields: ["q0"], form: { title: "Sign up", sections: [{ id: "aaaaaaaaaaaa1", title: "About you", text: "Who you are.", before: "q0" }] } } as unknown as View;
  await show(formDefinition({ fields: named }, about), async () => ({ ok: true, note: "It’s waiting on this device." }) as const);
  let around = (await screen.findByText("Who you are.")) as unknown as Gtk.Widget | null;
  // Not in a row, which looks like an answer not given yet.
  for (; around; around = around.getParent()) expect(around).not.toBeInstanceOf(Gtk.ListBoxRow);
  await userEvent.click(await button("Send"));
  await screen.findByText("It’s waiting on this device.");
});
