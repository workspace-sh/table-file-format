import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwApplication, AdwApplicationWindow } from "@gtkx/jsx/adw";
import { rootElement } from "@gtkx/react";
import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import { FieldEditor, ViewSettings } from "@workspace.sh/table-gtk";
import { TableForm } from "@workspace.sh/table-gtk/embed";
import { checkEntry, formDefinition, type Field, type TableSchema, type View } from "@workspace.sh/table-core";
import { useState, type ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";

// A form asks for a profile or a phone number, and whoever makes it says which services and which country.

const bluesky = { id: "fieldaaaaaaa", name: "bluesky", type: "string", title: "Bluesky", format: "uri", profiles: ["bluesky"] } as Field;
const anywhere = { id: "fieldbbbbbbb", name: "anywhere", type: "string", title: "Anywhere else", format: "uri", profiles: ["x", "nostr"] } as Field;
const phone = { id: "fieldccccccc", name: "phone", type: "string", title: "Phone", display: "phone" } as Field;
const formOf = (fields: Field[], more: object = {}) => ({ id: "viewformaaaaa", name: "Find you", layout: "form", fields: fields.map((f) => f.name), form: { title: "Where are you?", ...more } }) as unknown as View;

afterEach(cleanup);

const inWindow = (what: ReactElement) =>
  render(
    <AdwApplication>
      <AdwApplicationWindow defaultWidth={700} defaultHeight={800}>
        {what}
      </AdwApplicationWindow>
    </AdwApplication>,
    { container: rootElement },
  );

/** The rows of a kind, in order, once there are `count`: a list's items, or its drop-downs. */
async function rows<T extends Gtk.Widget>(kind: abstract new (...args: never[]) => T, count: number): Promise<T[]> {
  let found: T[] = [];
  await waitFor(async () => {
    const all = [...screen.queryAllByRole(Gtk.AccessibleRole.LIST_ITEM), ...screen.queryAllByRole(Gtk.AccessibleRole.COMBO_BOX)];
    found = all.filter((w) => w instanceof kind) as unknown as T[];
    expect(found).toHaveLength(count);
  });
  return found;
}

/** A service's switch. */
async function service(title: string): Promise<Adw.SwitchRow> {
  let found: Adw.SwitchRow | undefined;
  await waitFor(async () => {
    found = (await screen.findAllByRole(Gtk.AccessibleRole.SWITCH)).find((w) => w instanceof Adw.SwitchRow && w.getTitle() === title) as Adw.SwitchRow | undefined;
    expect(found, title).toBeDefined();
  });
  return found!;
}

it("takes a bare name on the service asked for, and a name on the service picked", async () => {
  const sent: Record<string, unknown>[] = [];
  const form = formDefinition({ fields: [bluesky, anywhere, phone] }, formOf([bluesky, anywhere, phone], { questions: { phone: { country: "GB" } } }));
  await inWindow(<TableForm form={form} check={(values, given) => checkEntry(form, values, given)} onSubmit={async (values) => { sent.push(values); return { ok: true } as const; }} />);
  const [one, other, number] = await rows(Adw.EntryRow, 3);
  const [on] = await rows(Adw.ComboRow, 1);

  await userEvent.type(one!, "@ada");
  await userEvent.type(other!, "ada");
  await userEvent.type(number!, "020 7946 0000");
  const send = (await screen.findByRole(Gtk.AccessibleRole.BUTTON, { name: "Send" })) as unknown as Gtk.Widget;
  await userEvent.click(send);
  await screen.findByText(/Choose which service this is on/);
  expect(sent).toEqual([]);

  // The first is "Choose".
  on!.setSelected(2);
  await screen.findByText("Sent as https://bsky.app/profile/ada.bsky.social");
  await userEvent.click(send);
  await screen.findByText(/public key|npub/);
  on!.setSelected(1);
  await userEvent.click(send);
  await waitFor(() => expect(sent).toEqual([{ bluesky: "https://bsky.app/profile/ada.bsky.social", anywhere: "https://x.com/ada", phone: "+442079460000" }]));
});

it("a new question says which services it takes, and a phone number's country", async () => {
  const onAddField = vi.fn();
  const seen: View[] = [];
  function Settings() {
    const [view, setView] = useState(formOf([phone]));
    seen.push(view);
    return <ViewSettings view={view} schema={{ fields: [phone] } as TableSchema} onChange={(patch) => setView((v) => ({ ...v, ...patch }))} onAddField={onAddField} onClose={vi.fn()} askQuestion={1} />;
  }
  await inWindow(<Settings />);
  const combos = (await screen.findAllByRole(Gtk.AccessibleRole.COMBO_BOX)).filter((w) => w instanceof Adw.ComboRow) as unknown as Adw.ComboRow[];
  const pick = (row: Adw.ComboRow, label: string) => {
    const model = row.getModel() as unknown as Gtk.StringList;
    const at = Array.from({ length: model.getNItems() }, (_, i) => model.getString(i)).indexOf(label);
    expect(at, label).toBeGreaterThanOrEqual(0);
    row.setSelected(at);
  };
  const withChoice = (label: string) =>
    combos.find((row) => {
      const model = row.getModel() as unknown as Gtk.StringList;
      return Array.from({ length: model.getNItems() }, (_, i) => model.getString(i)).includes(label);
    })!;

  pick(withChoice("The person’s own"), "France");
  await waitFor(() => expect(seen.at(-1)!.form?.questions?.phone?.country).toBe("FR"));

  await userEvent.type((await screen.findAllByName("new-question"))[0]!, "Where are you?");
  pick(withChoice("Phone Number"), "Profile");
  const add = (await screen.findAllByName("add-question"))[0] as unknown as Gtk.Button;
  const nostr = await service("Nostr");
  expect(add.getSensitive()).toBe(false);
  nostr.setActive(true);
  await waitFor(() => expect(add.getSensitive()).toBe(true));
  await userEvent.click(add);
  expect(onAddField).toHaveBeenCalledWith({ name: "where_are_you", title: "Where are you?", type: "string", format: "uri", profiles: ["nostr"] });
});

it("a field of profiles takes another service, and always keeps one", async () => {
  const onUpdate = vi.fn();
  await inWindow(<FieldEditor field={bluesky} fieldIndex={0} totalFields={1} fields={[bluesky]} onUpdate={onUpdate} onAddChoice={vi.fn()} onMove={vi.fn()} onClose={vi.fn()} />);
  expect((await service("Bluesky")).getSensitive()).toBe(false);
  (await service("Nostr")).setActive(true);
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ profiles: ["bluesky", "nostr"] }));
});
