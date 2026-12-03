import { test } from "node:test";
import assert from "node:assert/strict";

import { arrowFrom, blockAt, isOneCell, rangeSpan, snapToBlock } from "./cellRange.ts";

// A block over rows 1–2 and columns 1–2 (B2:C3).
const block = { row: 1, column: 1, rows: 2, columns: 2 };

test("a cell in a block is selected as the block's top-left; one outside is itself", () => {
  assert.deepEqual(snapToBlock([block], { row: 2, col: 2 }), { row: 1, col: 1 });
  assert.deepEqual(snapToBlock([block], { row: 0, col: 2 }), { row: 0, col: 2 });
  assert.equal(blockAt([block], { row: 3, col: 1 }), undefined);
});

test("a range runs from corner to corner, either way round, and takes in whole any block it reaches", () => {
  assert.deepEqual(rangeSpan({ row: 3, col: 3 }, { row: 0, col: 0 }, []), { row: 0, col: 0, rows: 4, cols: 4 });
  // From A1 to B2: the block reaches to C3.
  assert.deepEqual(rangeSpan({ row: 0, col: 0 }, { row: 1, col: 1 }, [block]), { row: 0, col: 0, rows: 3, cols: 3 });
  // A block taken in reaches another.
  const below = { row: 3, column: 2, rows: 2, columns: 2 };
  assert.deepEqual(rangeSpan({ row: 2, col: 0 }, { row: 3, col: 2 }, [block, below]), { row: 1, col: 0, rows: 4, cols: 4 });
});

test("a single cell or exactly one block is nothing to merge", () => {
  assert.equal(isOneCell({ row: 0, col: 0, rows: 1, cols: 1 }, []), true);
  assert.equal(isOneCell({ row: 1, col: 1, rows: 2, cols: 2 }, [block]), true);
  assert.equal(isOneCell({ row: 1, col: 0, rows: 2, cols: 3 }, [block]), false);
});

test("an arrow leaves a block from the edge it points at", () => {
  assert.deepEqual(arrowFrom([block], { row: 1, col: 1 }, "ArrowRight"), { row: 1, col: 2 });
  assert.deepEqual(arrowFrom([block], { row: 1, col: 1 }, "ArrowDown"), { row: 2, col: 1 });
  assert.deepEqual(arrowFrom([block], { row: 1, col: 1 }, "ArrowLeft"), { row: 1, col: 1 });
  assert.deepEqual(arrowFrom([], { row: 5, col: 5 }, "ArrowDown"), { row: 5, col: 5 });
});
