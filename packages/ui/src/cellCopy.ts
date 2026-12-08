// What a selection of cells puts on the clipboard (#917): the cells as
// shown, not as stored ("€1,920.00", not 1920; a choice's label, not its
// value), as tab-separated rows, as spreadsheets copy them, so a paste into
// Numbers, Sheets or Excel lands in cells, and into Notes or Mail as text.

import type { CellShow } from "./display";

/** A cell's text as it's shown in the table. */
export function shownText(show: CellShow): string {
  switch (show.kind) {
    case "text":
    case "link":
      return show.text;
    case "error":
      return show.text;
    case "pills":
      return show.pills.map((p) => p.label).join(", ");
    case "relations":
      return show.links.map((l) => l.label ?? l.id).join(", ");
    case "attachment":
      return show.fileName;
  }
}

/**
 * Rows of cells as tab-separated text, a line each. A cell holding a tab,
 * a line break or a double quote is quoted, its quotes doubled, as the
 * spreadsheets read it back; others go as they are.
 */
export function tabSeparated(rows: readonly (readonly string[])[]): string {
  const cell = (text: string) => (/[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return rows.map((row) => row.map(cell).join("\t")).join("\n");
}
