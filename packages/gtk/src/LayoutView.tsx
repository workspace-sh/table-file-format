// The view for a layout: what an app draws for a view once it knows which
// one, as the web demo's `renderView` picks the table-ui one.

import type { View } from "@workspace.sh/table-core";
import type { ViewProps } from "@workspace.sh/table-ui/shared";

import { BoardView, GalleryView, ListView } from "./cards.js";
import { CalendarView } from "./calendar.js";
import { ChartView } from "./chart.js";
import { FormView } from "./FormView.js";
import { TableView, type GtkTableViewProps } from "./TableView.js";

/** The table's own extras (its problem marks, the cell the keyboard is on) reach only a table; a menu asked for reaches cards too. */
type TableOnly = Pick<GtkTableViewProps, "problemCells" | "onFocusCell" | "onMenuAsked" | "restorePlace">;

export function LayoutView({ layout, problemCells, onFocusCell, onMenuAsked, ...props }: ViewProps & { layout: View["layout"] } & TableOnly) {
  switch (layout) {
    case "board":
      return <BoardView {...props} onMenuAsked={onMenuAsked} />;
    case "gallery":
      return <GalleryView {...props} onMenuAsked={onMenuAsked} />;
    case "list":
      return <ListView {...props} onMenuAsked={onMenuAsked} />;
    case "calendar":
      return <CalendarView {...props} onMenuAsked={onMenuAsked} />;
    case "chart":
      return <ChartView {...props} />;
    case "form":
      return <FormView {...props} />;
    default:
      return <TableView {...props} problemCells={problemCells} onFocusCell={onFocusCell} onMenuAsked={onMenuAsked} />;
  }
}
