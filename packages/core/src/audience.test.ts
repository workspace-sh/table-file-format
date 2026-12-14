import { test } from "node:test";
import assert from "node:assert/strict";
import { audienceOf, viewsOffered, type View } from "./index.js";

const view = (over: Record<string, unknown>) => ({ id: "v", name: "V", layout: "table", ...over }) as View;

test("a view with no audience is for members, as every view was before there were any", () => {
  assert.equal(audienceOf(view({})), "members");
});

test("an audience this version doesn't know is read as the fewest people", () => {
  for (const said of ["everyone", "", null, 3]) assert.equal(audienceOf(view({ audience: said })), "owners", String(said));
});

test("only a form is offered by link", () => {
  assert.equal(audienceOf(view({ audience: "link", layout: "form" })), "link");
  assert.equal(audienceOf(view({ audience: "link" })), "members");
});

test("an owner is offered every view, and anyone else all but the owners'", () => {
  const views = [view({ id: "a", audience: "owners" }), view({ id: "b" }), view({ id: "c", audience: "link", layout: "form" }), view({ id: "d", audience: "someone" })];
  assert.deepEqual(viewsOffered(views, true).map((v) => v.id), ["a", "b", "c", "d"]);
  assert.deepEqual(viewsOffered(views, false).map((v) => v.id), ["b", "c"]);
});
