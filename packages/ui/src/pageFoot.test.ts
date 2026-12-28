import assert from "node:assert/strict";
import { test } from "node:test";

import { footSettlesAt, isAtFoot, pageFootStore, type FootLine } from "./pageFoot.ts";

const line = (name: string): FootLine => ({ end: { current: null }, labelAt: () => name, add: () => {}, away: false, settles: true });

test("the line is at the foot only while its own place ends below it", () => {
  const page = { offset: 0, height: 800 };
  assert.equal(isAtFoot(2000, page, 100), true);
  assert.equal(isAtFoot(701, page, 100), true);
  assert.equal(isAtFoot(700, page, 100), false);
  // A short table: never.
  assert.equal(isAtFoot(300, page, 100), false);
});

test("it reaches its place exactly as the foot does, so there is one line, and no jump", () => {
  const at = footSettlesAt(2000, 800, 100);
  assert.equal(at, 1300);
  assert.equal(isAtFoot(2000, { offset: at - 1, height: 800 }, 100), true);
  assert.equal(isAtFoot(2000, { offset: at, height: 800 }, 100), false);
});

test("a view that leaves after the next has come doesn't take the next one's line with it", () => {
  const foot = pageFootStore();
  let told = 0;
  const stop = foot.subscribe(() => told++);
  foot.set("a", line("a"));
  foot.set("b", line("b"));
  foot.set("a", null);
  assert.equal(foot.get()?.labelAt(0), "b");
  foot.set("b", null);
  assert.equal(foot.get(), null);
  assert.equal(told, 3);
  stop();
});
