import { test } from "node:test";
import assert from "node:assert/strict";

import { formDefinition, missingForPublic, type TableSchema, type View } from "@workspace.sh/table-core";
import { ABOUT_FIELDS, aboutPatch, aboutSections, aboutSummary, copyPatch, copyRows, fileChanged, longerTextPatch, personalNote, retainPatch } from "./aboutEdit";
import type { SettingsRow } from "./controlSlots";

const schema: TableSchema = { fields: [{ id: "a", name: "email", type: "string", format: "email" }, { id: "b", name: "name", type: "string" }, { id: "c", name: "tea", type: "string" }] };
const blank: View = { id: "v", name: "Sign up", layout: "form", fields: ["email", "name", "tea"] };
const after = (view: View, patch: Partial<View>): View => ({ ...view, ...patch });
/** The rows as they're drawn, and doing something in one. */
const rows = (view: View, onChange: (v: View) => void = () => {}) => aboutSections({ view, onChange: (p) => onChange(after(view, p)), openText: () => {} }).flatMap((s) => s.rows);
const row = <K extends SettingsRow["kind"]>(view: View, kind: K, id: string, onChange?: (v: View) => void) => rows(view, onChange).find((r) => r.id === id && r.kind === kind) as Extract<SettingsRow, { kind: K }>;

test("filled in from its rows, a form says all that one open to anyone has to", () => {
  let view = blank;
  const set = (v: View) => void (view = v);
  assert.equal(aboutSummary(view, schema), "Nothing yet");
  row(view, "text", "about-who", set).onChange("Example Studio");
  assert.equal(aboutSummary(view, schema), "Missing: a contact, why, how long answers are kept");
  row(view, "text", "about-contact", set).onChange("hello@example.org");
  row(view, "text", "about-why", set).onChange("To write to you.");
  row(view, "choice", "retain", set).onChange("P1Y");
  assert.deepEqual(missingForPublic(formDefinition(schema, view)), []);
  assert.equal(aboutSummary(view, schema), "Example Studio");
  // Emptied again, nothing's left of it.
  for (const f of ["who", "contact", "why"] as const) view = after(view, aboutPatch(view, f, ""));
  assert.equal(after(view, retainPatch(view, "")).form, undefined);
});

test("each thing asked for has a line of help and an example, and what's needed comes first", () => {
  const sections = aboutSections({ view: blank, onChange: () => {}, openText: () => {} });
  for (const s of sections.slice(0, -1)) assert.match(s.footer!, /For example, “/, s.id);
  assert.deepEqual(sections.map((s) => /\(Optional\)$/.test(s.title!)), [false, false, false, false, true, true, true, true, true, true]);
  assert.equal(ABOUT_FIELDS.filter((f) => f.needed).length, 3);
});

test("what people wouldn't see is said where it's written: a contact nobody can use, too many words, a link that goes nowhere", () => {
  const footer = (form: View["form"], id: string) => aboutSections({ view: { ...blank, form }, onChange: () => {} }).find((s) => s.id === id)!.footer!;
  assert.match(footer({ about: { contact: "ask at the desk" } }, "about-contact"), /People can’t use this/);
  assert.match(footer({ about: { who: "x".repeat(82) } }, "about-who"), /2 characters too long/);
  assert.match(footer({ about: { links: [{ title: "Terms", address: "http://example.org" }] } }, "about-links"), /whole web address/);
  assert.match(footer({ about: { links: [{ title: "", address: "https://example.org" }] } }, "about-links"), /its words and its address/);
});

test("links are added, written and taken out", () => {
  let view = blank;
  const set = (v: View) => void (view = v);
  row(view, "action", "about-link-add", set).onPress();
  row(view, "text", "about-link-0-title", set).onChange("Terms");
  row(view, "text", "about-link-0-address", set).onChange(" https://example.org/terms ");
  assert.deepEqual(formDefinition(schema, view).about, { links: [{ title: "Terms", address: "https://example.org/terms" }] });
  row(view, "action", "about-link-0-remove", set).onPress();
  assert.equal(view.form, undefined);
});

test("whoever makes a form is told which personal details it asks for", () => {
  assert.equal(personalNote(blank, schema), "This form asks people for personal details: their name and email address. They’re told so.");
  assert.equal(personalNote({ ...blank, fields: ["tea"] }, schema), "");
});

test("longer text is folded, copied once from a file, and offered again only when that file has changed", () => {
  const { patch, id } = longerTextPatch(blank);
  let view = after(blank, patch);
  assert.equal(view.form!.sections![0]!.folded, true);
  view = after(view, copyPatch(view, id, "privacy.md", "# Privacy\n\nOurs.\n"));
  const section = view.form!.sections![0]!;
  assert.equal(section.text, "# Privacy\n\nOurs.");
  assert.equal(fileChanged(section, "# Privacy\n\nOurs.\n"), false);
  // Changed here since: that isn't the file's change.
  assert.equal(fileChanged({ ...section, text: "Ours, mended." }, "# Privacy\n\nOurs."), false);
  assert.equal(fileChanged(section, "# Privacy\n\nNew."), true);
  assert.equal(fileChanged(section, null), false);
  const ids = (changed: boolean) => copyRows({ section, files: ["privacy.md"], changed, copy: () => {} }).map((r) => r.id.replace(`-${id}`, ""));
  assert.deepEqual(ids(false), ["text-from"]);
  assert.deepEqual(ids(true), ["text-changed", "text-update", "text-from"]);
  // Which file it came from stays the maker's.
  assert.ok(!JSON.stringify(formDefinition(schema, view)).includes("privacy.md"));
});

test("answers already in that keep a longer time are said, and offered to be shortened only to whoever may", () => {
  const view: View = { ...blank, form: { retain: "P30D" } };
  const drawn = (older?: { count: number; apply?: () => void }) => aboutSections({ view, onChange: () => {}, older }).find((s) => s.id === "retain")!.rows.map((r) => [r.kind, "label" in r ? r.label : "", "value" in r ? r.value : undefined]);
  assert.equal(drawn().length, 1);
  assert.deepEqual(drawn({ count: 12 }).slice(1), [["info", "12 older answers keep the longer time", "A Manager can change that"]]);
  assert.deepEqual(drawn({ count: 1, apply: () => {} }).slice(1).map((r) => r[1]), ["1 older answer keeps the longer time", "Shorten Its Time Too…"]);
});
