import { test } from "node:test";
import assert from "node:assert/strict";

import { ITEM_HEIGHT, MENU_MAX, MENU_PADDING, ROOMY_ITEM_HEIGHT, nearMenu, openedAt, placeMenu, revealedAt } from "./internal/selectMenu.ts";

const screen = { width: 1200, height: 800 };
const button = { top: 100, left: 200, width: 90, height: 28 };

test("opens just below its button, lined up with it", () => {
  const m = placeMenu(button, ["Table", "Board"], screen);
  assert.equal(m.top, 132);
  assert.equal(m.left, 200);
  assert.equal(m.height, 2 * ITEM_HEIGHT + 2 * MENU_PADDING);
});

test("is at least as wide as its button, and wide enough for its longest option", () => {
  assert.equal(placeMenu({ ...button, width: 400 }, ["A"], screen).width, 400);
  const long = placeMenu(button, ["Table", "Calendar (needs a date field)"], screen);
  assert.ok(long.width >= 29 * 7, `width ${long.width}`);
  assert.equal(placeMenu(button, ["A"], screen).width, 180);
});

test("moves up, not off the bottom, near the foot of the screen", () => {
  const m = placeMenu({ ...button, top: 760 }, ["A", "B", "C"], screen);
  assert.equal(m.top + m.height, screen.height - 8);
});

test("moves left, not off the right edge", () => {
  const m = placeMenu({ ...button, left: 1150 }, ["Somewhat long option"], screen);
  assert.equal(m.left + m.width, screen.width - 8);
});

test("a long list scrolls within a capped height, and never taller than the screen", () => {
  const codes = Array.from({ length: 160 }, (_, i) => `C${i}`);
  assert.equal(placeMenu(button, codes, screen).height, MENU_MAX);
  const short = placeMenu(button, codes, { width: 1200, height: 200 });
  assert.equal(short.height, 200 - 16);
  assert.equal(short.top, 8);
});

test("never wider than the screen", () => {
  const m = placeMenu(button, ["x".repeat(400)], { width: 300, height: 800 });
  assert.equal(m.width, 300 - 16);
  assert.equal(m.left, 8);
});

test("a list with dots has their room, and one pressed with a finger has taller rows", () => {
  const long = ["A choice with a long enough name"];
  assert.equal(placeMenu(button, long, screen, { mark: 12 }).width, placeMenu(button, long, screen).width + 18);
  assert.equal(placeMenu(button, ["A", "B"], screen, { itemHeight: ROOMY_ITEM_HEIGHT }).height, 2 * ROOMY_ITEM_HEIGHT + 2 * MENU_PADDING);
});

test("a list opened far down has only the lines there near it, and the first when it's opened at the top", () => {
  const near = (top: number) => Array.from({ length: 1000 }, (_, i) => i).filter((i) => nearMenu(i, ITEM_HEIGHT, top, MENU_MAX));
  const shown = MENU_MAX / ITEM_HEIGHT;
  const down = near(openedAt(500, ITEM_HEIGHT, MENU_MAX));
  assert.ok(down.includes(500) && down[0]! > 500 - 2 * shown && down.at(-1)! < 500 + 2 * shown, `${down[0]} to ${down.at(-1)}`);
  assert.equal(openedAt(0, ITEM_HEIGHT, MENU_MAX), 0);
  assert.equal(near(0)[0], 0);
  assert.ok(near(0).length < 3 * shown);
});

test("a list kept beside what it opens from goes where there's more room, never over it, and scrolls in what there is", () => {
  const many = Array.from({ length: 60 }, (_, i) => `Choice ${i}`);
  const at = (top: number, height: number, labels = many) => {
    const cell = { ...button, top };
    const m = placeMenu(cell, labels, { width: 1200, height }, { beside: true });
    return { ...m, side: m.top >= cell.top + cell.height ? "below" : m.top + m.height <= cell.top ? "above" : "over", inside: m.top >= 8 && m.top + m.height <= height - 8 };
  };
  const shown = ({ side, inside, height }: ReturnType<typeof at>) => [side, inside, height];
  // Room for a whole menu below; then only above; then for neither, where the taller side is filled.
  assert.deepEqual(shown(at(100, 800)), ["below", true, MENU_MAX]);
  assert.deepEqual(shown(at(700, 800)), ["above", true, MENU_MAX]);
  assert.deepEqual(shown(at(100, 360)), ["below", true, 360 - 8 - 132]);
  assert.deepEqual(shown(at(250, 360)), ["above", true, 250 - 4 - 8]);
  // A short one stays below while it fits, however much more there is above.
  assert.equal(at(700, 800, ["A"]).side, "below");
  // No room either side: still a line of it, in the window.
  const tiny = at(20, 60);
  assert.deepEqual([tiny.inside, tiny.height], [true, ITEM_HEIGHT + 2 * MENU_PADDING]);
});

test("the keyboard's line is brought whole into view, and a list that shows it already stays where it is", () => {
  const shown = 10 * ITEM_HEIGHT;
  const height = shown + 2 * MENU_PADDING;
  assert.deepEqual([0, 9].map((i) => revealedAt(i, ITEM_HEIGHT, 0, height)), [0, 0]);
  assert.equal(revealedAt(10, ITEM_HEIGHT, 0, height), ITEM_HEIGHT);
  assert.equal(revealedAt(4, ITEM_HEIGHT, 5 * ITEM_HEIGHT, height), 4 * ITEM_HEIGHT);
  assert.equal(revealedAt(59, ITEM_HEIGHT, 0, height), 60 * ITEM_HEIGHT - shown);
});
