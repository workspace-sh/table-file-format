import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox, GtkScrolledWindow } from "@gtkx/jsx/gtk";
import { cleanup, render, screen, waitFor } from "@gtkx/testing";
import type { Field, Row, TableSchema, View } from "@workspace.sh/table-core";
import { BoardView, CalendarView, CellValue, DisplaySettingsProvider, GalleryView, ListView } from "@workspace.sh/table-gtk";
import { afterEach, describe, expect, it } from "vitest";

// A choice is shown by its label: in its cell, in a badge that keeps to it, and where it's what the row is called.

const LONG = "A small group, like a club, friends or a cause";
const forWhom: Field = { name: "for", type: "array", constraints: { enum: [{ value: "me", label: "Just me" }, { value: "group", label: LONG }] } } as Field;
const schema = { fields: [forWhom, { name: "on", type: "date" }] } as unknown as TableSchema;
const rows = [{ id: "r1", for: ["me", "group"], on: "2026-11-23" }] as unknown as Row[];

afterEach(cleanup);

describe("a row led by a list of choices", () => {
  const views = { list: ListView, board: BoardView, gallery: GalleryView, calendar: CalendarView };
  for (const [layout, Shown] of Object.entries(views)) {
    it(`is called by their labels (${layout})`, async () => {
      const view = { id: `v-${layout}`, name: "Mine", layout, ...(layout === "calendar" ? { calendar_field: "on" } : {}), ...(layout === "board" ? { group: { field: "on" } } : {}) } as unknown as View;
      await render(
        <DisplaySettingsProvider value={{ locale: "en-GB" }}>
          <Shown view={view} rows={rows} schema={schema} />
        </DisplaySettingsProvider>,
      );
      await screen.findAllByText(`Just me, ${LONG}`);
      expect(screen.queryByText("me, group")).toBeNull();
    });
  }
});

describe("a choice longer than its cell", () => {
  const badges = async (value: string[]) => {
    await render(
      <GtkBox halign={Gtk.Align.START} valign={Gtk.Align.START}>
        <GtkScrolledWindow widthRequest={160} hscrollbarPolicy={Gtk.PolicyType.EXTERNAL} vscrollbarPolicy={Gtk.PolicyType.NEVER} propagateNaturalHeight>
          <CellValue field={forWhom} value={value} />
        </GtkScrolledWindow>
      </GtkBox>,
    );
    const [long] = (await screen.findAllByText(LONG)) as unknown as Gtk.Label[];
    await waitFor(() => expect(long!.getWidth()).toBeGreaterThan(0));
    return long!;
  };

  it("ends in an ellipsis inside it, one line high", async () => {
    const long = await badges(["group"]);
    expect(long.getLayout().isEllipsized()).toBe(true);
    expect(long.getLayout().getLineCount()).toBe(1);
    expect(long.getWidth()).toBeLessThanOrEqual(160);
    expect(long.getTooltipText()).toBe(LONG);
  });

  it("leaves a short one beside it whole", async () => {
    const long = await badges(["me", "group"]);
    const [short] = (await screen.findAllByText("Just me")) as unknown as Gtk.Label[];
    expect(short!.getLayout().isEllipsized()).toBe(false);
    expect(long.getLayout().isEllipsized()).toBe(true);
  });
});
