// "+ New" within reach in a long view. Each view draws it where the new thing
// will go: after its last row, card or item. While that place is further down
// than the page shows, the page's own foot has the line instead (PageFoot),
// and scrolling to the end puts it back in its place. The page is whatever
// scrolls the view: the screen, or an embed's frame in a document.

import { useContext, useEffect, useId, useRef } from "react";

import type { FootLine } from "./pageFoot";
import { PageScrollContext } from "./pageScroll";

/** Offer the page's foot this view's "+ New". `line` null: it adds nothing. `of`: which part of the view it's for (a board's column). The answer goes on a view at the end of the line's own place. */
export function usePinnedAdd(line: Omit<FootLine, "end"> | null, of = ""): { current: unknown } {
  const page = useContext(PageScrollContext);
  const id = useId();
  const end = useRef<unknown>(null);
  const latest = useRef(line);
  latest.current = line;
  const foot = page?.foot;
  const on = line !== null;
  useEffect(() => {
    if (!foot || !on) return;
    foot.set(id, {
      end,
      labelAt: (y) => latest.current?.labelAt(y) ?? null,
      add: (y) => latest.current?.add(y),
      away: line.away,
      settles: line.settles,
    });
    return () => foot.set(id, null);
    // The rest is asked for as it's needed, so a view drawn again (every selection) offers the same line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foot, id, on, of, line?.away, line?.settles]);
  return end;
}
