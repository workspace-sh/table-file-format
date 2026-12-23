import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleToArchive } from "./tableFiles.ts";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { packTableFileFrom, unpackPlan, readZipRaw } from "@workspace.sh/table-core";
import { readBundle } from "@workspace.sh/table-core/io";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { attachmentPlace, leftInFile, stillInFile, takeAttachment, unpackTableFile } from "./singleFile.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

test("a picture taken out of a single file isn't taken out again, and a save still holds every one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "table-left-"));
  try {
    // A single file with two pictures.
    const made = join(dir, "made", "projects.table");
    await unpackTableFile(nodeFs, await bundleToArchive("projects", await readBundle(nodeFs, join(fixtures, "projects.table"))), made, "1");
    const [a, b] = [attachmentPlace("tasks", "a.jpg"), attachmentPlace("tasks", "b.jpg")];
    await nodeFs.mkdir(join(made, "tables", "tasks", "attachments"));
    writeFileSync(join(made, a), "picture a");
    writeFileSync(join(made, b), "picture b");
    const file = join(dir, "projects.table");
    await packTableFileFrom(nodeFs, made, file);

    const bytes = new Uint8Array(readFileSync(file));
    const work = join(dir, "work", "projects.table");
    await unpackTableFile(nodeFs, bytes, work, "2", { attachmentsLater: true });
    assert.deepEqual([...(await stillInFile(nodeFs, work))].sort(), [a, b]);
    assert.equal(existsSync(join(work, a)), false);

    await takeAttachment(nodeFs, bytes, work, a);
    assert.deepEqual([...(await stillInFile(nodeFs, work))], [b], "only what isn't in the folder");
    assert.equal((await leftInFile(nodeFs, work)).size, 2, "what packing carries is as it was");

    await packTableFileFrom(nodeFs, work, file, await leftInFile(nodeFs, work));
    const inside = unpackPlan(readZipRaw(new Uint8Array(readFileSync(file))).map((e) => e.name)).map(([, i]) => i);
    assert.equal(inside.filter((i) => i === a).length, 1);
    assert.equal(inside.filter((i) => i === b).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
