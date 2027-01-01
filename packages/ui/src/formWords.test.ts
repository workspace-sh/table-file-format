import { test } from "node:test";
import assert from "node:assert/strict";

import type { EntryProblem, FormField } from "@workspace.sh/table-core";
import { FORM_WORDS, formFormat, formRuns, linksWithin, monthNames, plainParagraphs, troubleWords } from "./formWords";

const ask = (type: FormField["type"], more: Partial<FormField> = {}): FormField => ({ id: "a", name: "a", type, label: "A", required: true, choices: [], constraints: {}, ...more });
const en = formFormat("en-GB");
const say = (field: FormField, code: EntryProblem["code"] | "value.unfinished", details: EntryProblem["details"] = {}) => troubleWords({ code, details }, field, FORM_WORDS, en);

test("a problem says what to do", () => {
  assert.equal(say(ask("string", { format: "email" }), "value.format"), "Enter an email address, like name@example.com");
  assert.equal(say(ask("string", { format: "email" }), "value.required"), "Enter an email address, like name@example.com");
  assert.equal(say(ask("string"), "value.required"), "Enter an answer");
  assert.equal(say(ask("integer"), "value.type"), "Enter a whole number, like 12");
  assert.equal(say(ask("array", { choices: [{ value: "x", label: "X" }] }), "value.required"), "Choose at least one");
  assert.equal(say(ask("boolean"), "value.required"), "Choose yes or no");
  assert.equal(say(ask("date"), "value.unfinished"), "Finish the date, with a day, a month and a year");
  assert.equal(say(ask("string"), "value.max-length", { limit: 80, length: 1200 }), "Use 80 characters or fewer. This has 1,200");
  assert.equal(say(ask("string"), "value.min-length", { limit: 1 }), "Use at least 1 character");
  assert.equal(troubleWords({ code: "entry.consent", details: {} }, undefined, FORM_WORDS, en), FORM_WORDS.consent);
});

test("a bound is said with the other one, as the reader writes numbers and dates", () => {
  assert.equal(say(ask("integer", { constraints: { minimum: 1, maximum: 10000 } }), "value.maximum"), "Enter a whole number from 1 to 10,000");
  assert.equal(say(ask("number", { constraints: { exclusiveMinimum: 0 } }), "value.exclusive-minimum"), "Enter a number: more than 0");
  assert.equal(say(ask("number", { constraints: { exclusiveMinimum: 0, maximum: 5 } }), "value.maximum"), "Enter a number: more than 0, and 5 or less");
  assert.equal(say(ask("date", { constraints: { minimum: "2026-05-01" } }), "value.minimum"), "Enter a date: 1 May 2026 or later");
  assert.equal(say(ask("year", { constraints: { minimum: 1950, maximum: 2026 } }), "value.minimum"), "Enter a year from 1950 to 2026");
  assert.equal(say(ask("yearmonth", { constraints: { maximum: "2026-11" } }), "value.maximum"), "Enter a month and year: November 2026 or earlier");
  assert.equal(say(ask("duration", { constraints: { minimum: "P1DT2H" } }), "value.minimum"), "Enter a length of time: 1 day 2 hours or more");
});

test("no word shown is a rule's key, and none shouts", () => {
  const codes: (EntryProblem["code"] | "value.unfinished")[] = ["value.required", "value.type", "value.choice", "value.format", "value.unfinished", "value.minimum", "value.min-length", "value.max-length", "value.max-items", "value.pattern", "entry.consent", "entry.unsupported", "entry.closed", "value.unique", "key.primary", "key.unique", "entry.malformed", "entry.other-form"];
  for (const type of ["string", "integer", "number", "boolean", "date", "datetime", "time", "year", "yearmonth", "duration", "array"] as const) {
    for (const code of codes) {
      const said = say(ask(type), code, { limit: 3, length: 5 });
      assert.match(said, /^[A-Z][^!]{6,}$/, `${type} ${code}: ${said}`);
      assert.doesNotMatch(said, /undefined|NaN|value\.|entry\./, `${type} ${code}: ${said}`);
    }
  }
});

test("markdown with nothing to draw it is its words, in paragraphs", () => {
  assert.deepEqual(plainParagraphs("It takes **a week or two**.\nOr _more_.\n\n# Then\n\nSee [the site](https://example.com) and `this`."), [
    "It takes a week or two. Or more.",
    "Then",
    "See the site (https://example.com) and this.",
  ]);
  // Marks that shape nothing are the writer's own.
  assert.deepEqual(plainParagraphs("2 * 3 * 4 and snake_case_name"), ["2 * 3 * 4 and snake_case_name"]);
  assert.deepEqual(plainParagraphs("  "), []);
});

test("a list's items keep a line each, and bold is left for whoever draws it", () => {
  const written = "**It's fine to guess.**\n\nWe promise:\n- People in our workspace\n  can read them.\n* We _never_ sell them.\n\n1. One\n2. Two";
  assert.deepEqual(plainParagraphs(written), ["It's fine to guess.", "We promise:\n• People in our workspace can read them.\n• We never sell them.", "1. One\n2. Two"]);
  assert.deepEqual(plainParagraphs(written, { emphasis: true }), ["**It's fine to guess.**", "We promise:\n• People in our workspace can read them.\n• We _never_ sell them.", "1. One\n2. Two"]);
  // A minus sign at the start of a line that isn't a list's stays.
  assert.deepEqual(plainParagraphs("-5 degrees"), ["-5 degrees"]);
});

test("months are in the reader's language, January first", () => {
  assert.equal(monthNames("en")[0], "January");
  assert.equal(monthNames("fr")[11], "décembre");
  assert.equal(monthNames("en").length, 12);
});

test("a link within the form stays a link, and is never an address", () => {
  assert.deepEqual(formRuns("I agree to [how you use **my** answers](#privacy), and to [the rules](https://example.org/rules).\n\n## More\n\nSee [](#more)."), [
    [{ words: "I agree to " }, { words: "how you use my answers", to: "privacy" }, { words: ", and to the rules (https://example.org/rules)." }],
    [{ words: "More" }],
    [{ words: "See " }, { words: "more", to: "more" }, { words: "." }],
  ]);
  assert.equal(linksWithin("[a](#b)"), true);
  assert.equal(linksWithin("![a](#b) [c](https://example.org/#d)"), false);
});

test("a length of time is plural where it should be, though the device's own words aren't", (t) => {
  const Real = Intl.NumberFormat;
  // As an iPhone's Hermes says a unit: always in the singular.
  t.mock.method(Intl, "NumberFormat", function (locale?: string, options?: Intl.NumberFormatOptions) {
    const made = new Real(locale, options);
    return options?.style === "unit" ? { format: (n: number) => `${n} ${options.unit}`, resolvedOptions: () => made.resolvedOptions() } : made;
  } as never);
  const said = (time: string) => formFormat("en-GB").bound("duration", time);
  assert.deepEqual(["P3M", "P1M", "P1Y", "P2Y6M", "P1DT2H"].map(said), ["3 months", "1 month", "1 year", "2 years 6 months", "1 day 2 hours"]);
});

test("a length of time is counted in words, one or many", () => {
  const said = (iso: string, locale = "en-GB") => formFormat(locale).bound("duration", iso);
  assert.deepEqual(["P1Y", "P3M", "P1DT2H", "P0D"].map((iso) => said(iso)), ["1 year", "3 months", "1 day 2 hours", "0 days"]);
  assert.equal(said("P3M", "es"), "3 meses");
});
