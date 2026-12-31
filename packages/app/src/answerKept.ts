// How long an answer in a table is kept (SPEC section 4, "What is kept of an
// answer"), as it's said wherever the answer is shown, and keeping one for
// longer where its sender was told that it might be. Free of any renderer.

import { answers, dayOfTime, keptLonger, lastDay, lastDayOf, longerWords, shortened, withAnswers, type Answer, type ParsedTable, type View } from "@workspace.sh/table-core";
import { formFormat, type AnswerKept } from "@workspace.sh/table-ui/shared";

import { CANCEL, type Confirm } from "./confirm.ts";

/** What someone who may can add to an answer's time, at once: twice is for two times. */
const LONGER = ["P3M", "P1Y"] as const;

const dayWords = (day: string, locale?: string) => formFormat(locale).bound("date", day);
const byId = new WeakMap<readonly Answer[], Map<string, Answer>>();
function answerFor(table: ParsedTable, id: string): Answer | undefined {
  if (!table.answers?.length) return undefined;
  let mine = byId.get(table.answers);
  if (!mine) byId.set(table.answers, (mine = new Map(answers(table).map((a) => [a.id, a]))));
  return mine.get(id);
}

/** What to say of a row that is an answer with a last day: undefined for any other. */
export function answerKept(table: ParsedTable, id: string, given: { locale?: string; now?: number } = {}): AnswerKept | undefined {
  const answer = answerFor(table, id);
  const last = answer && lastDayOf(table, answer);
  if (last === undefined) return undefined;
  const past = last < dayOfTime(given.now ?? Date.now());
  const day = dayWords(last, given.locale);
  return { past, label: past ? `Past Its Last Day, ${day}` : `Kept Until ${day}` };
}

/** What says more of it, and offers to keep it longer to whoever `may`, where its sender was told of that. */
export function keptPrompt(table: ParsedTable, id: string, given: { may: boolean; locale?: string; now?: number }): Confirm | null {
  const answer = answerFor(table, id);
  const last = answer && lastDayOf(table, answer);
  if (!answer || last === undefined) return null;
  const { locale } = given;
  const today = dayOfTime(given.now ?? Date.now());
  const told = `Whoever sent it was told it’s kept until ${dayWords(answer.until!, locale)}`;
  const words = longerWords(table, answer);
  const now = last === answer.until ? "" : ` It has been kept longer, until ${dayWords(last, locale)}.`;
  const then = " After its last day it’s erased for good.";
  const heading = last < today ? "This answer is past its last day." : `This answer is kept until ${dayWords(last, locale)}.`;
  if (words === undefined) return { heading, body: `${told}, and not that it might be kept longer.${now}${then}`, responses: [{ id: CANCEL.id, label: "OK" }] };
  const body = `${told}, and that one may be kept longer: “${words}”${/[.!?]$/.test(words) ? "" : "."}${now}${then}`;
  if (!given.may) return { heading, body, responses: [{ id: CANCEL.id, label: "OK" }] };
  return { heading, body: `${body} Keep it longer only if that is so.`, responses: [CANCEL, ...LONGER.map((time) => ({ id: time, label: `${formFormat(locale).bound("duration", time)} Longer`.replace(/\b\p{Ll}/gu, (c) => c.toUpperCase()) }))] };
}

/** A table with an answer kept that much longer: counted from its last day, or from today where that has gone. */
export function withKeptLonger(table: ParsedTable, id: string, time: string, now = Date.now()): ParsedTable {
  const answer = answerFor(table, id);
  const last = answer && lastDayOf(table, answer);
  if (!answer || last === undefined) return table;
  const today = dayOfTime(now);
  const until = lastDay(last > today ? last : today, time);
  const kept = until === undefined ? null : keptLonger(table, id, until);
  return kept === null ? table : { ...table, answers: answers(table).map((a) => (a.id === id ? kept : a)) };
}

/** What a form's settings say how long is, when `patch` changes it: undefined when it doesn't. */
export function newRetain(view: View | undefined, patch: Partial<View>): string | undefined {
  const to = patch.form?.retain;
  return !view || !("form" in patch) || typeof to !== "string" || to === view.form?.retain ? undefined : to;
}

/** How many of the answers a form has taken were promised longer than it keeps them for now. */
export function keptForLonger(table: ParsedTable, view: View): number {
  return view.layout !== "form" || !table.answers?.length ? 0 : shortened(table, view.id, view.form?.retain).length;
}

/** The answers a form has already, given the shorter time it keeps them for now: a sooner last day for each. */
export function withShorterTime(table: ParsedTable, viewId: string): ParsedTable {
  return withAnswers(table, shortened(table, viewId, table.views.find((v) => v.id === viewId)?.form?.retain));
}

/**
 * What to ask as a form's shorter time is set by someone who may erase: whether
 * it's for the answers it has already, too, as that is erasing them, only
 * later. Null when it would take days off none. For anybody else nothing is
 * asked: it is for answers from then on.
 */
export function shorterPrompt(table: ParsedTable, view: View, patch: Partial<View>, now = Date.now()): Confirm | null {
  const retain = newRetain(view, patch);
  return retain === undefined ? null : shorterAsked(table, view, retain, true, now);
}

/** The same of a time the form has already, for its older answers alone. */
export const olderPrompt = (table: ParsedTable, view: View): Confirm | null => (typeof view.form?.retain === "string" ? shorterAsked(table, view, view.form.retain, false) : null);

function shorterAsked(table: ParsedTable, view: View, retain: string, setting: boolean, now = Date.now()): Confirm | null {
  const sooner = shortened(table, view.id, retain);
  if (sooner.length === 0) return null;
  const today = dayOfTime(now);
  const over = sooner.filter((a) => lastDayOf(table, a)! < today).length;
  const n = sooner.length;
  return {
    heading: `Keep ${setting ? "" : "older "}answers for ${formFormat().bound("duration", retain)}${setting ? "" : " too"}?`,
    body:
      `${n === 1 ? "The answer" : `${n} answers`} already here ${n === 1 ? "was" : "were"} to be kept longer. ${n === 1 ? "It" : "They"} would go sooner, and can’t be given a longer time again.` +
      (over === 0 ? "" : over === n ? ` ${n === 1 ? "It’s" : "All are"} past that already, and will be erased for good.` : ` ${over} of them ${over === 1 ? "is" : "are"} past that already, and will be erased for good.`),
    responses: [CANCEL, ...(setting ? [{ id: "new", label: "New Answers Only" }] : []), { id: "shorten", label: "Older Ones Too", destructive: true }],
  };
}

/** What a view is given to say it of any row (ViewProps' `kept`): of the table as it is stored, whose answers a view's own rows don't carry. */
export function keptOf(stored: ParsedTable, press: (rowId: string) => void, given: { locale?: string; now?: number } = {}): { of: (rowId: string) => AnswerKept | undefined; open: (rowId: string) => void } {
  return { of: (rowId) => answerKept(stored, rowId, given), open: press };
}
