// What someone is told before they send a form (SPEC section 4, "Who's
// asking"): who is asking and why by the start, and the rest folded, one press
// away and again just above Send. Every platform draws this one description.
//
// It has two authors, and never lets one pass for the other. What whoever is
// asking wrote is theirs, each piece behind a label of the app's. What becomes
// of the answers is the app's to say, from what is true and never from the
// form, in a part of its own that says so. Free of any renderer, as shared.ts.

import { addressOf, oneLine, type FormDefinition, type PersonalDetail } from "@workspace.sh/table-core";

import type { FormFormat, FormWords } from "./formWords";

/** What the host knows of the answers: where they go and who can read them, and what the person can do about them. Its own words, in the reader's language. */
export interface AnswerFacts {
  where: string;
  can: string;
}
/** Who is asking, as the host may say it in a sentence: their name, and a contact that can be used. Either may not be known. */
export interface Asker {
  who?: string;
  contact?: string;
}
export type AnswerFactsOf = (asker: Asker) => AnswerFacts;

export interface InformationRow {
  label?: string;
  text: string;
  /** Where it goes, once pressed: an address of the web, email or a phone. Shown whole in `goesTo` where the text isn't it. */
  opens?: string;
  goesTo?: string;
}

export interface FormInformation {
  /** By the start: who, why, and which personal details it asks for. */
  start: InformationRow[];
  title: string;
  /** What's inside, said under its title while it's folded. */
  inside: string;
  /** Nothing in it: there's only the start. */
  groups: { title: string; note?: string; rows: InformationRow[] }[];
}

/** What the information is known by among a form's places: not an id a section can have, so no link in a form's text goes there. */
export const INFORMATION = "_about";

const DETAILS: readonly PersonalDetail[] = ["name", "email", "phone", "address", "birthday"];

/** The personal details a form is known to ask for, each once, in one order. */
export function personalDetails(form: Pick<FormDefinition, "fields">): PersonalDetail[] {
  return DETAILS.filter((what) => form.fields.some((f) => f.personal === what));
}

/**
 * A name as part of one of the app's sentences. It's someone else's words, so one that could be read as a
 * sentence of its own is in quotation marks.
 */
export function nameInWords(who: string): string {
  return /[.!?:;…。！？،؛]|\s[-–—]\s/.test(who) || who.split(" ").length > 6 ? `“${who.replace(/[“”"]/g, "")}”` : who;
}

/** A web address as people read one. */
const shown = (address: string) => address.replace(/^https:\/\//i, "").replace(/\/$/, "");

export function formInformation(form: FormDefinition, { words, format, facts, preview = false }: { words: FormWords; format: FormFormat; facts?: AnswerFactsOf | undefined; preview?: boolean }): FormInformation {
  const w = words.information;
  // Cleaned here too: what's drawn may have come from anyone, and not through this library.
  const said = (text: string | undefined, most = 500) => (text === undefined ? "" : oneLine(text, most));
  const about = form.about ?? {};
  const who = said(about.who, 80);
  const contact = said(about.contact, 254);
  const why = said(about.why);
  const reached = addressOf(contact);
  const name = who ? nameInWords(who) : "";

  const row = (label: string, text: string): InformationRow[] => (text ? [{ label, text }] : []);
  const personal = personalDetails(form).map((what) => w.details[what]);
  const asks: InformationRow[] = personal.length > 0 ? [{ text: w.asksFor(personal) }] : [];

  const theirs: InformationRow[] = [
    ...row(w.who, who),
    ...(contact ? [{ label: w.contact, text: contact, ...(reached ? { opens: reached } : {}) }] : []),
    ...row(w.why, why),
    ...row(w.kept, !form.retain ? "" : form.retain === "until_deleted" ? w.untilDeleted : w.keptFor(format.bound("duration", form.retain))),
    ...row(w.law, said(about.law)),
    ...row(w.mustAnswer, said(about.must_answer)),
    ...row(w.passedOn, said(about.passed_on)),
    ...row(w.complain, said(about.complain)),
    ...(about.links ?? []).slice(0, 10).flatMap((l): InformationRow[] => {
      const to = addressOf(l.address);
      return to?.toLowerCase().startsWith("https://") ? [{ text: said(l.title, 80) || shown(to), opens: to, goesTo: shown(to) }] : [];
    }),
  ];
  const known = facts?.({ ...(who ? { who: name } : {}), ...(reached ? { contact } : {}) });
  const ours: InformationRow[] = known ? [{ label: w.where, text: known.where }, { label: w.can, text: known.can }] : preview ? [{ text: w.addedWhenShared }] : [];

  const groups = [
    ...(theirs.length > 0 ? [{ title: name ? w.saysWho(name) : w.saysMaker, rows: theirs }] : []),
    ...(ours.length > 0 ? [{ title: w.answers, ...(known ? { note: name ? w.notWrittenBy(name) : w.notWrittenByMaker } : {}), rows: [...ours, ...(known ? asks.map((r) => ({ ...r, label: w.personal })) : [])] }] : []),
  ];
  return { start: [...row(w.who, who), ...row(w.why, why), ...asks], title: w.title, inside: who || why ? w.inside : w.insideAnswers, groups };
}

/** A row on one line, for a drawing with one kind of text. */
export const rowWords = (row: InformationRow): string => (row.label ? `${row.label}: ${row.text}` : row.text);
