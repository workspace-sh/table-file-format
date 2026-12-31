import type { Field, ParsedTable, Row } from "@workspace.sh/table-core";
import { rowTitle, useDisplaySettings } from "@workspace.sh/table-ui/shared";

/** What a view calls its rows (table-ui's `rowTitle`), as their cells show it: `titled(row, name)`. */
export function useRowTitles(fieldMap: Map<string, Field>, relatedTables: Record<string, ParsedTable> | undefined): (row: Row, name: string | undefined) => string {
  const display = useDisplaySettings();
  return (row, name) => rowTitle(row, name, { field: name === undefined ? undefined : fieldMap.get(name), display, relatedTables });
}
