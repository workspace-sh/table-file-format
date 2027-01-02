import { test } from "node:test";
import assert from "node:assert/strict";
import type { Field, ParsedTable, Row, TableSchema, View } from "@workspace.sh/table-core";

import { relationOptions } from "./cellEdit.ts";
import { colorField, hasPictures, linkedRows, pictureField, type PictureSources } from "./linkedRows.ts";

const link = { name: "place", type: "string", relation: { table: "places", field: "id" } } as Field;
const name: Field = { name: "name", type: "string" };
const photo = { name: "photo", type: "string", attachment: true } as Field;
const plan = { name: "plan", type: "string", attachment: true } as Field;
const site = { name: "site", type: "string", format: "uri" } as Field;
const kind = { name: "kind", type: "string", constraints: { enum: [{ value: "park", label: "Park", color: "green" }, { value: "pool", color: "blue" }, "hall"] } } as unknown as Field;
const state = { ...kind, name: "state" } as Field;

const places = (fields: Field[], rows: Omit<Row, "id">[], views: Partial<View>[] = []): ParsedTable =>
  ({ path: "places", schema: { fields: [name, ...fields] } as TableSchema, rows: rows.map((r, i) => ({ id: `r${i}`, name: `Place ${i}`, ...r })), views: views.map((v, i) => ({ id: `v${i}`, name: "V", ...v })), meta: {} }) as unknown as ParsedTable;
const board = (board_field?: string): Partial<View> => ({ layout: "board", ...(board_field ? { board_field } : {}) });
const gallery = (gallery_field: string): Partial<View> => ({ layout: "gallery", gallery_field });

const asked: string[] = [];
const sources: PictureSources = { attachment: (table, file) => (asked.push(file), `files/${table}/${file}`), mayLoad: (url) => url.startsWith("https://agreed.example/") };
/** Each row by what is before its name: where its picture is, its colour, or nothing. */
const shown = (table: ParsedTable, from = sources) => linkedRows(link, { places: table }, from).map((r) => r.picture?.url() ?? r.color ?? null);

test("a row shows its picture, else its choice's colour, else its name alone", () => {
  const rows = [{ photo: "a.jpg", kind: "park" }, { photo: "notes.pdf", kind: "pool" }, { kind: "hall" }, {}];
  assert.deepEqual(shown(places([photo, kind], rows, [board("kind")])), ["files/places/a.jpg", "blue", null, null]);
  // The same rows, in the same order, with the same names, as without any of it.
  const table = places([photo, kind], rows, [board("kind")]);
  assert.deepEqual(linkedRows(link, { places: table }, sources).map(({ value, label }) => ({ value, label })), relationOptions(link, { places: table }));
  assert.deepEqual(shown(places([], [{}])), [null]);
  assert.deepEqual([linkedRows(link, {}, sources), linkedRows(name, { places: table }, sources), linkedRows(undefined, undefined)], [[], [], []]);
});

test("the picture is the one the gallery leads with, else the first attached field that holds images", () => {
  const row = { plan: "plan.pdf", photo: "a.jpg", cover: "b.png" };
  const cover = { ...photo, name: "cover" } as Field;
  assert.equal(pictureField(places([plan, photo, cover], [row]))?.name, "photo");
  assert.equal(pictureField(places([plan, photo, cover], [row], [gallery("cover")]))?.name, "cover");
  // A gallery led by words has no picture of its own.
  assert.equal(pictureField(places([plan, photo], [row], [gallery("name")]))?.name, "photo");
  assert.equal(pictureField(places([{ ...photo, deprecated: true } as Field], [row])), undefined);
  assert.equal(pictureField(places([plan], [row])), undefined);
  // What the platform can draw: HEIC on Apple's.
  const heic = places([photo], [{ photo: "a.heic" }]);
  assert.deepEqual([pictureField(heic, "ios")?.name, pictureField(heic)?.name], ["photo", undefined]);
});

test("a picture on the web is shown only from a site agreed to; an address no gallery leads with is no picture", () => {
  const rows = [{ site: "https://agreed.example/a.jpg", kind: "park" }, { site: "https://other.example/b.jpg", kind: "park" }];
  const table = places([site, kind], rows, [gallery("site"), board("kind")]);
  assert.deepEqual(shown(table), ["https://agreed.example/a.jpg", "green"]);
  assert.deepEqual(shown(table, {}), ["green", "green"]);
  assert.deepEqual(shown(places([site], rows)), [null, null]);
});

test("the colour is the one field its boards are grouped by; without a board, or with two to choose from, none", () => {
  const of = (views: Partial<View>[], fields = [kind, state]) => colorField(places(fields, [], views))?.name;
  assert.equal(of([board("kind")]), "kind");
  assert.equal(of([board("kind"), board("kind"), { layout: "table" }]), "kind");
  assert.equal(of([board("kind"), board("state")]), undefined);
  assert.equal(of([{ layout: "table" }]), undefined);
  // `status` when a board names none, as the board itself does.
  assert.equal(of([board()]), undefined);
  assert.equal(of([board()], [{ ...kind, name: "status" } as Field]), "status");
  // Several choices at once, choices with no colours, and a field that's gone.
  assert.equal(of([board("kind")], [{ ...kind, type: "array" } as Field]), undefined);
  assert.equal(of([board("kind")], [{ ...kind, constraints: { enum: ["park"] } } as unknown as Field]), undefined);
  assert.equal(of([board("kind")], [{ ...kind, deprecated: true } as Field]), undefined);
});

test("no picture is asked for until it's wanted, and none where the host can't say where they are", () => {
  const table = places([photo, kind], [{ photo: "a.jpg", kind: "park" }], [board("kind")]);
  asked.length = 0;
  const [row] = linkedRows(link, { places: table }, sources);
  assert.deepEqual([asked, hasPictures([row!])], [[], true]);
  row!.picture!.url();
  assert.deepEqual(asked, ["a.jpg"]);
  assert.deepEqual(shown(table, { os: "ios" }), ["green"]);
});
