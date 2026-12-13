import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, waitFor } from "@gtkx/testing";
import { chartPatch, type ChartSettings, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { LayoutView } from "@workspace.sh/table-gtk";
import { afterEach, expect, it } from "vitest";

const schema = { fields: [{ name: "stage", type: "string" }, { name: "value", type: "number" }] } as TableSchema;
const rows: Row[] = [
  { id: "1", stage: "lead", value: 3 },
  { id: "2", stage: "won", value: 4 },
  { id: "3", stage: "won", value: 5 },
];
const blank: View = { id: "v", name: "C", layout: "chart" };
// A chart view as stored, in Vega-Lite's words.
const view = (more: Partial<ChartSettings>): View => ({ ...blank, ...chartPatch(blank, { x: "stage", y: { field: "value", total: "sum" }, ...more }, schema) });

afterEach(cleanup);

it("a chart says what it measures, and is described with its values", async () => {
  await render(<LayoutView layout="chart" view={view({})} rows={rows} schema={schema} />);
  expect(((await screen.findByName("chart-readout")) as Gtk.Label).getLabel()).toBe("Sum of value by stage");
  expect(await screen.findByRole(Gtk.AccessibleRole.IMG, { name: /lead: 3\. won: 9/ })).toBeTruthy();
});

it("a pie's slices are told apart by a key with each one's value", async () => {
  await render(<LayoutView layout="chart" view={view({ type: "pie" })} rows={rows} schema={schema} />);
  await waitFor(() => expect(screen.getByText("won")).toBeTruthy());
  expect(screen.getByText("9")).toBeTruthy();
});

it("a chart with no field says how to choose one", async () => {
  await render(<LayoutView layout="chart" view={view({ x: undefined })} rows={rows} schema={schema} />);
  expect(await screen.findByText(/Choose a field to chart/)).toBeTruthy();
});
