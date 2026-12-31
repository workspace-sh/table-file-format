// What a table keeps of each answer a form took (SPEC section 4, "What is kept
// of an answer"): which form it came through, when, and its last day. In
// `answers.ndjson`, beside the rows, as none of it is the sender's own words.

import { agreedWordings } from "./agreed.js";
import type { BundleChange } from "./changes.js";
import type { Answer, ParsedTable, ValidationError } from "./types.js";
import { wordingId } from "./forms.js";

/** The file, in its table's folder. */
export const ANSWERS_FILE = "answers.ndjson";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A line as an answer: null when it isn't one. */
export function answerOf(v: unknown): Answer | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { id, form, received, until, longer, information } = v as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || typeof form !== "string" || typeof received !== "string" || !DAY.test(received)) return null;
  if (until !== undefined && (typeof until !== "string" || !DAY.test(until))) return null;
  if (longer !== undefined && (typeof longer !== "string" || !DAY.test(longer))) return null;
  if (information !== undefined && typeof information !== "string") return null;
  return { id, form, received, ...(until !== undefined ? { until } : {}), ...(longer !== undefined ? { longer } : {}), ...(information !== undefined ? { information } : {}) };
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

/** Each answer once, by `id`: the first line for it, with the earliest last day any of its lines gives, and the last one's word on keeping it longer. */
export function answers(table: Pick<ParsedTable, "answers">): Answer[] {
  const byId = new Map<string, Answer>();
  for (const a of table.answers ?? []) {
    const had = byId.get(a.id);
    const until = had ? sooner(had.until, a.until) : a.until;
    byId.set(a.id, had ? { ...had, ...(until !== undefined ? { until } : {}), ...(a.longer !== undefined ? { longer: a.longer } : {}) } : a);
  }
  return [...byId.values()];
}

/** The file's text for a table: every answer once, then the lines that couldn't be read. Null when there's nothing to keep: the file goes. */
export function answersText(table: Pick<ParsedTable, "answers" | "unreadAnswers">): string | null {
  const lines = [
    ...answers(table).map(({ id, form, received, until, longer, information }) => JSON.stringify({ id, form, received, ...(until !== undefined ? { until } : {}), ...(longer !== undefined ? { longer } : {}), ...(information !== undefined ? { information } : {}) })),
    ...(table.unreadAnswers ?? []),
  ];
  return lines.length === 0 ? null : lines.join("\n") + "\n";
}

/** Keep what's known of an answer (SPEC section 4, "What is kept of an answer"). */
export const answerChange = (table: string, answer: Answer): BundleChange => ({ op: "answer", table, id: answer.id, to: answer });

// -- How long an answer is kept ------------------------------------------------

/** A day, as `until` says one, in UTC as `received` is. */
export const dayOfTime = (at: number): string => new Date(at).toISOString().slice(0, 10);

/**
 * When an answer may be kept longer than its last day, in the words its sender
 * was shown: undefined where they weren't told that it might be, or it isn't
 * known what they were told, and then it never is.
 */
export function longerWords(table: Pick<ParsedTable, "agreed">, answer: Pick<Answer, "information">): string | undefined {
  if (answer.information === undefined) return undefined;
  const text = agreedWordings(table).find((w) => w.id === answer.information)?.text;
  if (text === undefined || wordingId(text) !== answer.information) return undefined;
  try {
    const said = (JSON.parse(text) as { retain_longer?: unknown }).retain_longer;
    return typeof said === "string" && said !== "" ? said : undefined;
  } catch {
    return undefined;
  }
}

/** An answer's last day: the one its sender was promised, or the later one someone has kept it to where the sender was told of that. */
export function lastDayOf(table: Pick<ParsedTable, "agreed">, answer: Answer): string | undefined {
  const { until, longer } = answer;
  if (until === undefined || longer === undefined || longer <= until) return until;
  return longerWords(table, answer) === undefined ? until : longer;
}

/** An answer with a last day, in the table it is in. */
export interface AnswerDue {
  id: string;
  form: string;
  last: string;
  /** When it may be kept longer, as its sender was told; absent where it may not. */
  longer?: string;
}

/** The answers whose last day is before `day`, soonest first: past it, they're to be erased (SPEC section 15, `expired`). */
export function answersBefore(table: Pick<ParsedTable, "answers" | "agreed">, day: string): AnswerDue[] {
  const out: AnswerDue[] = [];
  // Thousands were told the same, and it's looked up once.
  const told = new Map<string | undefined, string | undefined>();
  const words = (a: Answer) => {
    if (!told.has(a.information)) told.set(a.information, longerWords(table, a));
    return told.get(a.information);
  };
  for (const a of answers(table)) {
    if (a.until === undefined || a.until >= day) continue;
    const longer = words(a);
    const last = longer !== undefined && a.longer !== undefined && a.longer > a.until ? a.longer : a.until;
    if (last >= day) continue;
    out.push({ id: a.id, form: a.form, last, ...(longer === undefined ? {} : { longer }) });
  }
  return out.sort((a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : 0));
}

/** Keep an answer until `day`: null where its sender wasn't told that it might be, or that is no later than they were told. */
export function keptLonger(table: Pick<ParsedTable, "answers" | "agreed">, id: string, day: string): Answer | null {
  const answer = answers(table).find((a) => a.id === id);
  if (answer?.until === undefined || !DAY.test(day) || day < answer.until || longerWords(table, answer) === undefined) return null;
  return { ...answer, longer: day };
}

/**
 * The answers a form has taken already that would have an earlier last day if
 * they're kept for `retain`. A longer time, or until they're deleted, changes
 * none: they were promised the shorter one.
 */
export function shortened(table: Pick<ParsedTable, "answers">, form: string, retain: unknown): Answer[] {
  if (typeof retain !== "string") return [];
  return answers(table).flatMap((a) => {
    const until = a.form === form ? sooner(a.until, lastDay(a.received, retain)) : a.until;
    return until === a.until ? [] : [{ ...a, until: until! }];
  });
}

/** A table with those of its answers as `now` has them. */
export function withAnswers(table: ParsedTable, now: readonly Answer[]): ParsedTable {
  if (now.length === 0) return table;
  const by = new Map(now.map((a) => [a.id, a]));
  return { ...table, answers: answers(table).map((a) => by.get(a.id) ?? a) };
}
