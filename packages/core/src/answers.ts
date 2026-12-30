// What a table keeps of each answer a form took (SPEC section 4, "What is kept
// of an answer"): which form it came through, when, and its last day. In
// `answers.ndjson`, beside the rows, as none of it is the sender's own words.

import type { BundleChange } from "./changes.js";
import type { Answer, ParsedTable, ValidationError } from "./types.js";

/** The file, in its table's folder. */
export const ANSWERS_FILE = "answers.ndjson";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A line as an answer: null when it isn't one. */
export function answerOf(v: unknown): Answer | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { id, form, received, until, information } = v as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || typeof form !== "string" || typeof received !== "string" || !DAY.test(received)) return null;
  if (until !== undefined && (typeof until !== "string" || !DAY.test(until))) return null;
  if (information !== undefined && typeof information !== "string") return null;
  return { id, form, received, ...(until !== undefined ? { until } : {}), ...(information !== undefined ? { information } : {}) };
}

/** `answers.ndjson`'s lines, skip-and-collect as rows are: a line that isn't an answer's is kept in `unread`, as it was, and said. */
export function parseAnswersText(raw: string, diagnostics: ValidationError[], unread: string[]): Answer[] {
  const out: Answer[] = [];
  raw.split("\n").forEach((line, i) => {
    if (line.trim().length === 0) return;
    let answer: Answer | null = null;
    try {
      answer = answerOf(JSON.parse(line));
    } catch {
      answer = null;
    }
    if (answer) return void out.push(answer);
    diagnostics.push({ rowIndex: i, code: "answers.line-unreadable", file: ANSWERS_FILE, text: line, message: `${ANSWERS_FILE}: line ${i + 1} doesn't say when an answer came, and is kept as it is: ${line.slice(0, 60)}` });
    unread.push(line);
  });
  return out;
}

const DURATION = /^P(?=.)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?=.)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?)?$/;

/**
 * The last day something received on `day` is kept for `duration` (ISO 8601, a form's `retain`):
 * undefined when it isn't a duration, or goes past the last year a date has. A year or a month on
 * is the same day of that month, or its last. Hours count as the day they end on.
 */
export function lastDay(day: string, duration: string): string | undefined {
  const parts = DAY.test(day) ? DURATION.exec(duration) : null;
  if (!parts) return undefined;
  const [years, months, weeks, days, hours, minutes, seconds] = parts.slice(1).map((n) => Number(n ?? 0)) as [number, number, number, number, number, number, number];
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const month = y * 12 + (m - 1) + years * 12 + months;
  const longest = new Date(Date.UTC(2000, 0, 1));
  longest.setUTCFullYear(Math.floor(month / 12), (month % 12) + 1, 0);
  const at = new Date(longest);
  at.setUTCDate(Math.min(d, longest.getUTCDate()));
  at.setUTCDate(at.getUTCDate() + weeks * 7 + days + Math.ceil((hours * 3600 + minutes * 60 + seconds) / 86_400));
  const year = at.getUTCFullYear();
  return Number.isNaN(year) || year > 9999 ? undefined : at.toISOString().slice(0, 10);
}

/** The first of two last days: none is no last day, and the earliest always wins, so a promise already made is kept. */
export const sooner = (a: string | undefined, b: string | undefined): string | undefined => (a === undefined ? b : b === undefined || a < b ? a : b);

/** Each answer once, by `id`: the first line for it, with the earliest last day any of its lines gives. */
export function answers(table: Pick<ParsedTable, "answers">): Answer[] {
  const byId = new Map<string, Answer>();
  for (const a of table.answers ?? []) {
    const had = byId.get(a.id);
    const until = had ? sooner(had.until, a.until) : a.until;
    byId.set(a.id, had ? { ...had, ...(until !== undefined ? { until } : {}) } : a);
  }
  return [...byId.values()];
}

/** The file's text for a table: every answer once, then the lines that couldn't be read. Null when there's nothing to keep: the file goes. */
export function answersText(table: Pick<ParsedTable, "answers" | "unreadAnswers">): string | null {
  const lines = [
    ...answers(table).map(({ id, form, received, until, information }) => JSON.stringify({ id, form, received, ...(until !== undefined ? { until } : {}), ...(information !== undefined ? { information } : {}) })),
    ...(table.unreadAnswers ?? []),
  ];
  return lines.length === 0 ? null : lines.join("\n") + "\n";
}

/** Keep what's known of an answer (SPEC section 4, "What is kept of an answer"). */
export const answerChange = (table: string, answer: Answer): BundleChange => ({ op: "answer", table, id: answer.id, to: answer });
