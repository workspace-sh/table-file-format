import { test } from "node:test";
import assert from "node:assert/strict";
import { isNearPage } from "./nearPage.ts";

const page = { offset: 5000, height: 800 };

test("what is on screen, or within a screen of it either way, is drawn", () => {
  assert.equal(isNearPage(5200, 200, page, false), true);
  assert.equal(isNearPage(6500, 200, page, false), true);
  assert.equal(isNearPage(4100, 200, page, false), true);
});
test("what is farther off isn't", () => {
  assert.equal(isNearPage(6700, 200, page, false), false);
  assert.equal(isNearPage(3900, 200, page, false), false);
});
test("one drawn already is kept a little longer, then let go", () => {
  assert.equal(isNearPage(6700, 200, page, true), true);
  assert.equal(isNearPage(7300, 200, page, true), false);
});
test("a page that hasn't said how tall it is changes nothing", () => {
  assert.equal(isNearPage(9000, 200, { offset: 0, height: 0 }, false), false);
  assert.equal(isNearPage(9000, 200, { offset: 0, height: 0 }, true), true);
});
test("of a hundred cards down a phone's page, about a dozen hold their picture", () => {
  const phone = { offset: 12_000, height: 850 };
  const drawn = Array.from({ length: 100 }, (_, i) => isNearPage(i * 280, 204, phone, true)).filter(Boolean).length;
  assert.ok(drawn >= 4 && drawn <= 15, String(drawn));
});
test("a card reaches farther than a picture, and is let go farther still", () => {
  const card = { ahead: 2, letGo: 2.75 };
  assert.equal(isNearPage(7300, 200, page, false, card), true);
  assert.equal(isNearPage(7500, 200, page, false, card), false);
  assert.equal(isNearPage(7500, 200, page, true, card), true);
  assert.equal(isNearPage(8100, 200, page, true, card), false);
});
