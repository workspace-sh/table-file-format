import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { memoryFs, writeTableTo } from "./io.js";
import { nodeFs } from "./node-fs.js";

test("files moved together: each over its own, in order, read by whoever read the one before", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "node-fs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const names = Array.from({ length: 150 }, (_, i) => `${i}.md`);
  for (const name of names) await writeFile(join(dir, name), "before");
  await chmod(join(dir, "7.md"), 0o640);
  for (const name of names) await writeFile(join(dir, `${name}.tmp`), `after ${name}`);
  await nodeFs.renameAll!(dir, names.map((name) => ({ from: join(dir, `${name}.tmp`), to: join(dir, name) })));
  assert.deepEqual((await readdir(dir)).sort(), [...names].sort());
  for (const name of names) assert.equal(await readFile(join(dir, name), "utf8"), `after ${name}`);
  assert.equal((await stat(join(dir, "7.md"))).mode & 0o777, 0o640);
  // One that isn't there is said before any is moved.
  await writeFile(join(dir, "0.md.tmp"), "again");
  await assert.rejects(nodeFs.renameAll!(dir, [{ from: join(dir, "0.md.tmp"), to: join(dir, "0.md") }, { from: join(dir, "none"), to: join(dir, "1.md") }]), { code: "ENOENT" });
  assert.equal(await readFile(join(dir, "0.md"), "utf8"), "after 0.md");
});

test("a table's staged files are moved together where that's offered, and one by one where it isn't", async () => {
  const input = { schema: { fields: [{ id: "f", name: "name", type: "string" }] }, rows: [{ id: "a", name: "Ada" }], views: [], meta: {} } as never;
  const alone = memoryFs();
  await writeTableTo(alone, "/t", input);
  const fs = memoryFs();
  const asked: string[] = [];
  await writeTableTo({ ...fs, renameAll: async (dir, moves) => { asked.push(dir); for (const m of moves) await fs.rename(m.from, m.to); } }, "/t", input);
  assert.deepEqual(asked, ["/t"]);
  assert.deepEqual([...fs.files], [...alone.files]);
});
