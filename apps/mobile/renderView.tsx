// The views, by layout: the shared table-ui views with the callbacks the
// table screen gives them.

import type { Field, ParsedTable, Row, TableSchema, View, ViewRows } from "@workspace.sh/table-core";
import type { SheetGridShown } from "@workspace.sh/table-app";
import type { PlaceMeasure } from "@workspace.sh/table-ui/shared";
import { BoardView, CalendarView, ChartView, GalleryView, ListView, TableView } from "@workspace.sh/table-ui";

export interface ViewCallbacks {
  onUpdateRow: (rowId: string, fieldName: string, value: unknown) => void;
  onUpdateField: (fieldName: string, patch: Partial<Field>) => void;
  onRenameField?: (fieldName: string, to: string) => void;
  onAddEnumValue: (fieldName: string, value: string) => void;
  onRemoveEnumValue: (fieldName: string, value: string) => void;
  onDeleteField: (fieldName: string) => void;
  onMoveField: (fieldName: string, delta: -1 | 1) => void;
  onRestoreSchema?: (schema: TableSchema) => void;
  onAddField: (field: Field, place?: { name: string; side: "before" | "after" }) => void;
  /** Opens the table's new-field editor each time it changes: the More menu's New Field. */
  newFieldRequest?: number;
  onAddRow: () => string | void;
  onDeleteRow: (rowId: string) => void;
  onOpenBody: (rowId: string) => void;
  onUpdateView: (patch: Partial<View>) => void;
  relatedTables: Record<string, ParsedTable>;
  onOpenRelation: (address: string) => void;
  /** Every row of the table, for formulas that read another row (D34). */
  allRows: Row[];
  cells?: import("@workspace.sh/table-core").CellFormula[];
  onSetCellFormula?: (rowId: string, field: string, expr: string | null) => void;
  onSetIteration?: (iteration: { max: number; change: number } | null) => void;
  onAskMerge?: (rowId: string, field: string) => void;
  onUnmerge?: (rowId: string, field: string) => void;
  onAskCellNote?: (rowId: string, field: string, note?: string) => void;
  /** This table's key among `relatedTables`. */
  tableKey: string;
  sheet?: SheetGridShown;
  onInsertRow?: (anchor: string, where: "above" | "below") => void;
  /** Where you are in the table, for history (the cell selected), and putting it back. */
  onPlace?: (place: { rowId?: string; field?: string }) => void;
  restorePlace?: { place: { rowId?: string; field?: string }; n: number } | null;
  onPlaceMeasure?: (measure: PlaceMeasure | null) => void;
  /** The view's rows read through the index (a large table), or as its file has them while it's read. */
  source?: ViewRows;
}

/** What a table shown while it is still read is given: its rows, to look at, and nothing that changes it. */
export type ReadingCallbacks = Pick<ViewCallbacks, "relatedTables" | "onOpenRelation" | "allRows" | "tableKey"> & { source: ViewRows };

/** What "To review" (a table's held answers) is given: its rows added to the table or deleted, and nothing else changed. */
export type ReviewCallbacks = Pick<ViewCallbacks, "relatedTables" | "onOpenRelation" | "allRows" | "tableKey" | "onPlace" | "restorePlace" | "onPlaceMeasure"> & {
  onDeleteRow?: (rowId: string) => void;
  onUpdateView?: (patch: Partial<View>) => void;
  onAddToTable?: (rowIds: string[]) => void;
  onDeleteRows?: (rowIds: string[]) => void;
};

export function renderView(
  view: View,
  rows: Row[],
  schema: TableSchema,
  bodies: Record<string, string> | undefined,
  given: ViewCallbacks | ReadingCallbacks | ReviewCallbacks,
) {
  // A table being read is looked at, not worked in: it comes with no way to change it.
  const cb = given as Partial<ViewCallbacks> & ReadingCallbacks & Partial<ReviewCallbacks>;
  const common = {
    view,
    rows,
    schema,
    bodies,
    relatedTables: cb.relatedTables,
    onOpenRelation: cb.onOpenRelation,
  };
  switch (view.layout) {
    case "board":
      // BoardView handles its own horizontal scroll: snap-paging on touch
      // viewports, free scroll on wide ones.
      return <BoardView {...common} onAddRow={cb.onAddRow} onUpdateRow={cb.onUpdateRow} onOpenBody={cb.onOpenBody} onUpdateView={cb.onUpdateView} />;
    case "gallery":
      return <GalleryView {...common} onAddRow={cb.onAddRow} onOpenBody={cb.onOpenBody} />;
    case "list":
      return <ListView {...common} onAddRow={cb.onAddRow} onOpenBody={cb.onOpenBody} onUpdateView={cb.onUpdateView} />;
    case "calendar":
      return <CalendarView {...common} onAddRow={cb.onAddRow} onUpdateRow={cb.onUpdateRow} onOpenBody={cb.onOpenBody} />;
    case "chart":
      return <ChartView {...common} />;
    default:
      // TableView manages its own horizontal scroll: the pane to the right
      // of the frozen primary column.
      return (
        <TableView
          {...common}
          onUpdateView={cb.onUpdateView}
          onUpdateRow={cb.onUpdateRow}
          cells={cb.cells}
          onSetCellFormula={cb.onSetCellFormula}
          onSetIteration={cb.onSetIteration}
          onAskMerge={cb.onAskMerge}
          onUnmerge={cb.onUnmerge}
          onAskCellNote={cb.onAskCellNote}
          onUpdateField={cb.onUpdateField}
          onRenameField={cb.onRenameField}
          onAddEnumValue={cb.onAddEnumValue}
          onRemoveEnumValue={cb.onRemoveEnumValue}
          onDeleteField={cb.onDeleteField}
          onMoveField={cb.onMoveField}
          onRestoreSchema={cb.onRestoreSchema}
          onAddField={cb.onAddField}
          newFieldRequest={cb.newFieldRequest}
          onAddRow={cb.onAddRow}
          onDeleteRow={cb.onDeleteRow}
          onDeleteRows={cb.onDeleteRows}
          onAddToTable={cb.onAddToTable}
          onOpenBody={cb.onOpenBody}
          allRows={cb.allRows}
          tableKey={cb.tableKey}
          sheet={cb.sheet}
          onInsertRow={cb.onInsertRow}
          onPlace={cb.onPlace}
          restorePlace={cb.restorePlace}
          onPlaceMeasure={cb.onPlaceMeasure}
          source={cb.source}
        />
      );
  }
}
