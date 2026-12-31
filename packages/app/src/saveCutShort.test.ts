// An app ended in the middle of a save (SPEC section 14, "A save cut short"): stopped before each of its writes, in a
// folder and in a single file, its rows and its history agree once the table is next opened, and nothing erased
// meanwhile is in either.
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseEditLog, readHistory, readTableDocument, writeTableFileTo, type EditEvent } from "@workspace.sh/table-core";
import { readTable } from "@workspace.sh/table-core/io";

import { embedFilesWith } from "./embed.ts";
import { openLibrary } from "./library.ts";
import { restampTableFile, singleFilePacker, unpackTableFile } from "./singleFile.ts";
import { agree, asLeft, erase, holds, makeFolder, memory, NAME, nothingErased, PHONE, used as usedBy, type Memory, type Place } from "./testing/cutShort.ts";

let turn = 0;
async function folder(): Promise<Place> {
  const fs = memory();
  const dir = `/t${++turn}/x.table`;
  await makeFolder(fs, dir);
  return { fs, dir };
}
const stampOf = (fs: Memory) => async (file: string) => {
  const bytes = (await fs.readBytes(file))!;
  return `${bytes.length}:${bytes.reduce((h, b) => (h * 31 + b) >>> 0, 7)}`;
};
async function singleFile(): Promise<Place> {
  const { fs, dir: made } = await folder();
  const file = `/docs${turn}/x.table`;
  await fs.mkdir(`/docs${turn}`);
  await writeTableFileTo(fs, file, (await readTableDocument(fs, made)).bundle);
  await fs.remove(made);
  const dir = `/work${turn}/x.table`;
  await unpackTableFile(fs, (await fs.readBytes(file))!, dir, await stampOf(fs)(file));
  return { fs, dir, file };
}

/** A host's files over a file system: a folder where it is, a single file packed after each write. */
const used = (place: Place, at: number, first: "rows" | "history", during?: { at: number; run: () => Promise<void> }) =>
  usedBy(
    place,
    at,
    first,
    async (fs) => {
      const pack = singleFilePacker(fs, stampOf(place.fs));
      return { library: await openLibrary(fs, [place.dir]), files: { ...embedFilesWith(fs), written: async () => void (place.file && (await pack(place.dir, place.file))) } };
    },
    during,
  );

for (const first of ["rows", "history"] as const) {
  test(`a folder, its ${first} first: ended before any of its writes, both have an edit or neither has`, async () => {
    const seen = new Set<string>();
    for (let at = 1; ; at++) {
      const place = await folder();
      const { ended } = await used(place, at, first);
      for (const erased of [false, true]) {
        const what = `ended before change ${at}${erased ? ", and erased from since" : ""}`;
        const left = asLeft(place.fs, [[place.dir, `/again${++turn}/x.table`]]);
        const dir = `/again${turn}/x.table`;
        if (erased) {
          await erase(left, dir);
          // Gone as it's erased, whatever was half saved: no app has to open it first.
          for (const text of [NAME, PHONE]) assert.deepEqual(holds(left, text), [], what);
        }
        await openLibrary(left, [dir]);
        if (erased) await nothingErased(left, dir, what);
        else seen.add(String((await agree(left, dir, what)).events.length));
        // Opened again, there's nothing left to do.
        const files = JSON.stringify([...left.files]);
        assert.equal((await openLibrary(left, [dir])).finished, undefined, what);
        assert.equal(JSON.stringify([...left.files]), files, what);
      }
      if (!ended) {
        assert.ok(at > 12, `it was ended before each of ${at - 1} changes`);
        break;
      }
    }
    // None, the first go's (its page among them), or all.
    assert.ok(seen.has("0") && seen.size >= 3, [...seen].join());
  });

  test(`a single file, its ${first} first: the same, opened where it was edited, and by someone who only has the file`, async () => {
    for (let at = 1; ; at++) {
      const place = await singleFile();
      const { ended } = await used(place, at, first);
      for (const erased of [false, true]) {
        const what = `ended before change ${at}${erased ? ", and erased from since" : ""}`;
        const n = ++turn;
        // Here: the working folder is kept where it's the file's own, as an app opens one.
        const here = asLeft(place.fs, [[place.dir, `/again${n}/x.table`]]);
        const dir = `/again${n}/x.table`;
        const stamp = await stampOf(here)(place.file!);
        await unpackTableFile(here, (await here.readBytes(place.file!))!, dir, stamp);
        if (erased) await erase(here, dir);
        const { finished } = await openLibrary(here, [dir]);
        if (finished || erased) {
          await singleFilePacker(here, stampOf(here))(dir, place.file!);
          await restampTableFile(here, dir, await stampOf(here)(place.file!));
        }
        await (erased ? nothingErased(here, dir, what) : agree(here, dir, what));
        // Elsewhere: from the file alone.
        const there = memory();
        const other = `/other${n}/x.table`;
        await unpackTableFile(there, (await (erased ? here : place.fs).readBytes(place.file!))!, other, "as it came");
        await openLibrary(there, [other]);
        await (erased ? nothingErased(there, other, `${what}, elsewhere`) : agree(there, other, `${what}, elsewhere`));
      }
      if (!ended) {
        assert.ok(at > 12);
        break;
      }
    }
  });

  test(`erased from while it's saving, its ${first} first, ended after or not: nothing of it is anywhere`, async () => {
    const { changes } = await used(await folder(), Infinity, first);
    for (let at = 1; at <= changes; at++) {
      for (const end of [at, at + 1, at + 3, Infinity]) {
        const place = await folder();
        await used(place, end, first, { at, run: async () => void (await erase(place.fs, place.dir)) });
        const what = `erased before change ${at}, ended before ${end}`;
        const left = asLeft(place.fs, [[place.dir, `/again${++turn}/x.table`]]);
        await openLibrary(left, [`/again${turn}/x.table`]);
        await nothingErased(left, `/again${turn}/x.table`, what);
      }
    }
  });
}

test("a value changed by something else since stays, and the history says it was found so, by nobody it names", async () => {
  const place = await folder();
  const { changes } = await used(place, Infinity, "rows");
  assert.ok(changes > 0);
  const told: EditEvent[] = [
    { id: "e1", at: "2027-01-01T10:00:00Z", by: "someone", op: "set", row: "b", field: "name", from: "Bo", to: "Bodil" },
    { id: "e2", at: "2027-01-01T10:00:01Z", by: "someone", op: "set", row: "c", field: "name", from: "Cy", to: "Cyrus" },
  ];
  const at = `${place.dir}/tables/t`;
  await place.fs.writeText(`${at}/saving.ndjson`, told.map((e) => `${JSON.stringify(e)}\n`).join(""));
  // Neither what the edit found nor what it left: another app wrote it.
  await place.fs.writeText(`${at}/rows/0001.ndjson`, (await place.fs.readText(`${at}/rows/0001.ndjson`))!.replace('"Bo"', '"Bob"'));
  for (const _ of [1, 2]) await openLibrary(place.fs, [place.dir]);
  const table = await readTable(place.fs, at);
  assert.deepEqual(["b", "c"].map((id) => table.rows.find((r) => r.id === id)!["name"]), ["Bob", "Cyrus"]);
  const { events } = parseEditLog((await readHistory(place.fs, at))!);
  const last = events.slice(-3);
  assert.deepEqual(last.slice(0, 2), told);
  const { at: when, ...found } = last[2]!;
  assert.deepEqual(found, { id: "e1-found", found: true, op: "set", row: "b", field: "name", from: "Bodil", to: "Bob" });
  assert.ok(Date.now() - Date.parse(when) < 60_000);
});
