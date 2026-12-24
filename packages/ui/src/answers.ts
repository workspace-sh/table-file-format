// Finding one of a form's answers: whether any of what it says has the words typed.

import type { Row } from "@workspace.sh/table-core";

export function answerMatches(row: Row, fields: readonly string[], query: string): boolean {
  const words = query.trim().toLocaleLowerCase();
  if (words === "") return true;
  return fields.some((name) => {
    const value = row[name];
    return value !== undefined && value !== null && String(value).toLocaleLowerCase().includes(words);
  });
}
