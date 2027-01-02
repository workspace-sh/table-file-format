/**
 * Where a drawn menu's list goes (`MenuList.tsx`). Kept apart from
 * the component so it can be tested without a renderer.
 *
 * The menu opens below its button, as wide as its longest option but at
 * least as wide as the button, and is moved up or left only as far as it
 * takes to stay on screen. One kept `beside` what it opens from goes above
 * it instead, when it doesn't fit below and there's more room there. A list
 * too long for the screen scrolls.
 */

/** One menu line: 13px text plus 6px above and below. */
export const ITEM_HEIGHT = 28;
/** One where it's pressed with a finger. */
export const ROOMY_ITEM_HEIGHT = 44;
/** Above the first line and below the last: 4 of padding, and the 1 of its border. */
export const MENU_PADDING = 5;
export const MENU_MAX = 320;
const GAP = 4;
const EDGE = 8;
/** Roughly one character of 13px system text. Only used to size the menu. */
const CHAR_WIDTH = 7;
/** The tick column and the padding either side. */
const CHROME_WIDTH = 44;
/** The space after what's before each name: a dot, or a picture. */
const MARK_GAP = 6;
const MIN_WIDTH = 180;

export interface MenuPlacement {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function placeMenu(
  anchor: { top: number; left: number; width: number; height: number },
  labels: readonly string[],
  viewport: { width: number; height: number },
  { itemHeight = ITEM_HEIGHT, mark = 0, beside = false }: { itemHeight?: number; mark?: number; beside?: boolean } = {},
): MenuPlacement {
  const whole = Math.min(labels.length * itemHeight + MENU_PADDING * 2, MENU_MAX, viewport.height - EDGE * 2);
  const longest = labels.reduce((n, l) => Math.max(n, l.length), 0);
  const width = Math.min(
    Math.max(anchor.width, MIN_WIDTH, longest * CHAR_WIDTH * (itemHeight === ROOMY_ITEM_HEIGHT ? 1.25 : 1) + CHROME_WIDTH + (mark > 0 ? mark + MARK_GAP : 0)),
    viewport.width - EDGE * 2,
  );
  const below = anchor.top + anchor.height + GAP;
  const roomBelow = viewport.height - EDGE - below;
  const roomAbove = anchor.top - GAP - EDGE;
  const above = beside && whole > roomBelow && roomAbove > roomBelow;
  // At least a line, where a window has no room either side: then over what it opens from.
  const height = beside ? Math.min(whole, Math.max(above ? roomAbove : roomBelow, itemHeight + MENU_PADDING * 2)) : whole;
  return {
    top: Math.max(EDGE, Math.min(above ? anchor.top - GAP - height : below, viewport.height - height - EDGE)),
    left: Math.max(EDGE, Math.min(anchor.left, viewport.width - width - EDGE)),
    width,
    height,
  };
}

/** How far down a list opens: its chosen line near the middle, when it's longer than the menu. */
export function openedAt(chosen: number, itemHeight: number, height: number): number {
  return Math.max(0, chosen * itemHeight - height / 2 + itemHeight);
}

/** How far down a list scrolled to `top` goes for line `at` to be whole in view: no further than it takes. */
export function revealedAt(at: number, itemHeight: number, top: number, height: number): number {
  const shown = height - MENU_PADDING * 2;
  return Math.max(0, Math.min(at * itemHeight, Math.max(top, (at + 1) * itemHeight - shown)));
}

/** Whether line `at` is on screen, or a menu's height from it, in a list scrolled `top` down. */
export function nearMenu(at: number, itemHeight: number, top: number, height: number): boolean {
  return (at + 1) * itemHeight >= top - height && at * itemHeight <= top + 2 * height;
}
