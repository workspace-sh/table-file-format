import * as Gtk from "@gtkx/gi/gtk";
import { cleanup, render, screen, waitFor } from "@gtkx/testing";
import type { Row, TableSchema, View } from "@workspace.sh/table-core";
import { LayoutView } from "@workspace.sh/table-gtk";
import { afterEach, expect, it } from "vitest";

const schema = { fields: [{ name: "stage", type: "string" }, { name: "value", type: "number" }] } as TableSchema;
const rows: Row[] = [
  { id: "1", stage: "lead", value: 3 },
  { id: "2", stage: "won", value: 4 },
  { id: "3", stage: "won", value: 5 },
];
const view = (more: Partial<View>): View => ({ id: "v", name: "C", layout: "chart", chart_x: "stage", chart_y: { field: "value", total: "sum" }, ...more });

afterEach(cleanup);

it("a chart says what it measures, and is described with its values", async () => {
  await render(<LayoutView layout="chart" view={view({})} rows={rows} schema={schema} />);
  expect(((await screen.findByName("chart-readout")) as Gtk.Label).getLabel()).toBe("Sum of value by stage");
  expect(await screen.findByRole(Gtk.AccessibleRole.IMG, { name: /lead: 3\. won: 9/ })).toBeTruthy();
});

it("a pie's slices are told apart by a key with each one's value", async () => {
  await render(<LayoutView layout="chart" view={view({ chart_type: "pie" })} rows={rows} schema={schema} />);
  await waitFor(() => expect(screen.getByText("won")).toBeTruthy());
  expect(screen.getByText("9")).toBeTruthy();
});

it("a chart with no field says how to choose one", async () => {
  await render(<LayoutView layout="chart" view={view({ chart_x: undefined })} rows={rows} schema={schema} />);
  expect(await screen.findByText(/Choose a field to chart/)).toBeTruthy();
});
