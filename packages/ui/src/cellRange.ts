// A selection of cells in a table layout, from the selected cell to another
// (the range), and how merged blocks (D58) shape it and the keys: a block is
// one cell, so a range takes in every block it reaches, and an arrow key
// leaves a block from the edge it points at. Places are a cell's row and
// column as shown; a block is one of core's `mergedBlocks`.

export interface Place {
  row: number;
  col: number;
}

/** A rectangle of cells: its first row and column as shown, and how many of each. */
export interface Span {
  row: number;
  col: number;
  rows: number;
  cols: number;
}

interface Block {
  row: number;
  column: number;
  rows: number;
  columns: number;
}

const spanOf = (b: Block): Span => ({ row: b.row, col: b.column, rows: b.rows, cols: b.columns });

const inside = (p: Place, s: Span) => p.row >= s.row && p.row < s.row + s.rows && p.col >= s.col && p.col < s.col + s.cols;

const overlaps = (a: Span, b: Span) => a.row < b.row + b.rows && b.row < a.row + a.rows && a.col < b.col + b.cols && b.col < a.col + a.cols;

/** The block a cell is in, if any. */
export function blockAt<B extends Block>(blocks: readonly B[], at: Place): B | undefined {
  return blocks.find((b) => inside(at, spanOf(b)));
}

/** Where a cell is selected: the top-left of the block it's in, or itself. */
export function snapToBlock(blocks: readonly Block[], at: Place): Place {
  const b = blockAt(blocks, at);
  return b ? { row: b.row, col: b.column } : at;
}

/**
 * The cells from one corner to the other, grown to take in whole every
 * block it reaches into, as a spreadsheet's selection does.
 */
export function rangeSpan(a: Place, b: Place, blocks: readonly Block[]): Span {
  let span: Span = {
    row: Math.min(a.row, b.row),
    col: Math.min(a.col, b.col),
    rows: Math.abs(a.row - b.row) + 1,
    cols: Math.abs(a.col - b.col) + 1,
  };
  // A block taken in can reach another: grow until none sticks out.
  for (let grown = true; grown; ) {
    grown = false;
    for (const block of blocks) {
      const s = spanOf(block);
      if (!overlaps(span, s)) continue;
      const row = Math.min(span.row, s.row);
      const col = Math.min(span.col, s.col);
      const end = { row: Math.max(span.row + span.rows, s.row + s.rows), col: Math.max(span.col + span.cols, s.col + s.cols) };
      const next = { row, col, rows: end.row - row, cols: end.col - col };
      if (next.row !== span.row || next.col !== span.col || next.rows !== span.rows || next.cols !== span.cols) {
        span = next;
        grown = true;
      }
    }
  }
  return span;
}

/** Whether a range is a single cell, or exactly one block: nothing to merge. */
export function isOneCell(span: Span, blocks: readonly Block[]): boolean {
  if (span.rows === 1 && span.cols === 1) return true;
  return blocks.some((b) => b.row === span.row && b.column === span.col && b.rows === span.rows && b.columns === span.cols);
}

/**
 * Where an arrow key moves from, out of a block: the edge it points at, so
 * Right from a two-column block goes past both columns, as in Numbers.
 */
export function arrowFrom(blocks: readonly Block[], at: Place, key: string): Place {
  const b = blockAt(blocks, at);
  if (!b) return at;
  if (key === "ArrowRight") return { row: b.row, col: b.column + b.columns - 1 };
  if (key === "ArrowDown") return { row: b.row + b.rows - 1, col: b.column };
  return { row: b.row, col: b.column };
}
