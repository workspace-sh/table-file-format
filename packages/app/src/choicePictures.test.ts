import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { choicePicturePath } from "./choicePictures.ts";
import { choicePictureFiles } from "./node.ts";

test("a choice's picture is found from the folder the .table is in, and never out of where it may be", () => {
  const file = "/work/trips/trips.table";
  assert.equal(choicePicturePath(file, "pictures/lake.jpg"), "/work/trips/pictures/lake.jpg");
  assert.equal(choicePicturePath(`${file}/`, "./lake.jpg"), "/work/trips/lake.jpg");
  // Its own folder, unless it's told of a workspace around it.
  assert.equal(choicePicturePath(file, "../Pictures/lake.jpg"), undefined);
  assert.equal(choicePicturePath(file, "../Pictures/lake.jpg", "/work"), "/work/Pictures/lake.jpg");
  assert.equal(choicePicturePath(file, "../../lake.jpg", "/work"), undefined);
  assert.equal(choicePicturePath(file, "../../workshop/lake.jpg", "/work"), undefined, "a folder whose name starts the same");
  for (const not of ["https://example.org/lake.jpg", "/work/trips/lake.jpg", "../.workspace/lake.jpg", ""]) assert.equal(choicePicturePath(file, not, "/work"), undefined, not);
});

test("on disk, a link out of the workspace leads to no picture, nor does a folder or a file that isn't there", (t) => {
  const root = mkdtempSync(join(tmpdir(), "choice-pictures-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = join(root, "work");
  mkdirSync(join(work, "pictures.jpg"), { recursive: true });
  writeFileSync(join(work, "lake.jpg"), "");
  writeFileSync(join(root, "private.jpg"), "");
  symlinkSync(join(root, "private.jpg"), join(work, "out.jpg"));
  symlinkSync(join(work, "lake.jpg"), join(work, "in.jpg"));
  const find = choicePictureFiles(join(work, "trips.table"));
  assert.equal(find("lake.jpg"), join(work, "lake.jpg"));
  assert.equal(find("in.jpg"), join(work, "in.jpg"));
  for (const not of ["out.jpg", "pictures.jpg", "missing.jpg", "../private.jpg"]) assert.equal(find(not), undefined, not);
});
