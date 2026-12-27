// What an edit to a whole row changes: the row's columns asked as a form asks them (EditRow), against the row as it is.

import type { EntryProblem, Row } from "@workspace.sh/table-core";

const isEmpty = (v: unknown): boolean => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown): boolean => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);

/** The columns among `asked` whose value is another now, with it: `undefined` for one emptied. */
export function rowChanges(row: Row, asked: readonly string[], values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of asked) if (!same(row[name], values[name])) out[name] = isEmpty(values[name]) ? undefined : values[name];
  return out;
}

/**
 * What's wrong with the row as edited, of what was changed: a value it had already, wrong or missing, is no reason to
 * refuse the correction of another.
 */
export function changedProblems(row: Row, values: Record<string, unknown>, problems: readonly EntryProblem[]): EntryProblem[] {
  return problems.filter((p) => p.field === undefined || !same(row[p.field], values[p.field]));
}
