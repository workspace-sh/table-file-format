// A form's answers as a list says them: what heads each, the line under it, and
// whether any of what it says has the words searched for.

import type { Field, Row } from "@workspace.sh/table-core";

import { enumOptions } from "@workspace.sh/table-core";

export function answerMatches(row: Row, fields: readonly string[], query: string): boolean {
  const words = query.trim().toLocaleLowerCase();
  if (words === "") return true;
  return fields.some((name) => {
    const value = row[name];
    return value !== undefined && value !== null && String(value).toLocaleLowerCase().includes(words);
  });
}

const said = (value: unknown): boolean => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);

/** An answer to a question, in words: a choice by its label, yes or no, several in a line. Empty when there's none. */
export function answerText(field: Field, value: unknown): string {
  if (!said(value)) return "";
  const label = (v: unknown) => enumOptions(field).find((c) => c.value === v)?.label ?? String(v);
  if (Array.isArray(value)) return value.map(label).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "object" ? JSON.stringify(value) : label(value);
}

/** When an answer was sent, as a list writes it: nothing where it holds no time. */
export function sentAt(value: unknown, locale?: string): string | undefined {
  const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at) ? undefined : new Date(at).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * An answer in a list: headed by the first question it answers, then, on a line,
 * when it was sent (where the table keeps that) and the rest of what it says.
 */
export function answerSummary(row: Row, asked: readonly Field[], sentField?: string, locale?: string): { heading: string; line: string } {
  const answers = asked.map((f) => answerText(f, row[f.name])).filter((t) => t !== "");
  const [heading = "Nothing answered", ...rest] = answers;
  const when = sentField ? sentAt(row[sentField], locale) : undefined;
  return { heading, line: [...(when ? [when] : []), ...rest].join(" · ") };
}
