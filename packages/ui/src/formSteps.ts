// A form shown a step at a time (SPEC section 4, `pages`): which step each
// question and each piece of text is on, what comes next, and how far along
// it is. Only how a form is shown: what's asked, checked and sent is the same
// as on one page. Free of any renderer, as formFill.

import type { FormDefinition, FormSection } from "@workspace.sh/table-core";

import { CONSENT, formControl, formStops, TOP, type FormDraft, type FormDrafts, type FormPiece, type FormTrouble } from "./formFill";
import { INFORMATION } from "./formInformation";

/** The step a form opens on: its title and introduction, and who's asking. */
export const START_STEP = "start";
/** The step it's sent from: what's agreed to, what's said of the answers, and Send. */
export const LAST_STEP = "last";

export interface FormStep {
  /** `start`, `last`, or a page of questions, known by the first thing that can be on it: it stays the same as questions come and go. */
  id: string;
  /** The questions and text on it. */
  pieces: FormPiece[];
}

/** A section that starts a page of its own: one with a title that isn't folded away. */
const startsPage = (section: FormSection) => !!section.title && section.folded !== true;

/**
 * A form's steps, in order: the start, its pages, the last. Null for a form
 * shown on one page, which is any that says nothing else, and one a section at
 * a time with no sections to go by. `pieces` is `formPieces`.
 *
 * A question at a time, text goes with the question under it. Text after the
 * last question is on the last step. A page with no question that's asked
 * isn't there: whoever answers passes over it.
 */
export function formSteps(form: Pick<FormDefinition, "pages" | "fields">, pieces: readonly FormPiece[]): FormStep[] | null {
  if (form.pages !== "sections" && form.pages !== "questions") return null;
  const lastQuestion = pieces.reduce((at, p, i) => (p.kind === "question" ? i : at), -1);
  if (lastQuestion < 0) return null;
  const pages: FormStep[] = [];
  let page: FormPiece[] = [];
  const close = () => {
    const first = page.find((p) => p.kind === "question");
    if (first?.kind === "question") {
      const heads = page[0]!;
      const id = form.pages === "sections" && heads.kind === "section" ? `#${heads.section.id}` : first.field.name;
      pages.push({ id: `page:${id}`, pieces: page });
      page = [];
    }
  };
  for (const piece of pieces.slice(0, lastQuestion + 1)) {
    // Text over a page nobody is asked anything on goes with it, not onto the next.
    if (form.pages === "sections" && piece.kind === "section" && startsPage(piece.section)) {
      close();
      page = [];
    }
    page.push(piece);
    if (form.pages === "questions" && piece.kind === "question") close();
  }
  close();
  if (form.pages === "sections" && !pieces.some((p, i) => i <= lastQuestion && p.kind === "section" && startsPage(p.section))) return null;
  return [{ id: START_STEP, pieces: [] }, ...pages, { id: LAST_STEP, pieces: pieces.slice(lastQuestion + 1) }];
}

/** Where a step is among them; the nearest before where it was, if it has gone. */
export function stepAt(steps: readonly FormStep[], id: string, was = 0): number {
  const at = steps.findIndex((s) => s.id === id);
  return at >= 0 ? at : Math.max(0, Math.min(was, steps.length - 1));
}

/** The step a place in the form is on: a question, the box to agree, `#section`, the heading, or what's said of the form. */
export function stepOf(steps: readonly FormStep[], place: string): string {
  if (place === TOP) return START_STEP;
  if (place === CONSENT || place === `#${INFORMATION}`) return LAST_STEP;
  return steps.find((s) => s.pieces.some((p) => (p.kind === "question" ? p.field.name === place : `#${p.section.id}` === place)))?.id ?? LAST_STEP;
}

/** How far along a page is, counting the pages of questions alone. Null on the start and the last. */
export function stepCount(steps: readonly FormStep[], at: number): { n: number; of: number } | null {
  return at <= 0 || at >= steps.length - 1 ? null : { n: at, of: steps.length - 2 };
}

/** The questions on a step that can be answered, in order. */
export function stepStops(form: FormDefinition, step: FormStep): string[] {
  const here = new Set(step.pieces.flatMap((p) => (p.kind === "question" ? [p.field.name] : [])));
  return formStops(form).filter((at) => here.has(at) || (at === CONSENT && step.id === LAST_STEP));
}

/** What keeps someone on a step: only what's wrong on it. */
export function stepTroubles(form: FormDefinition, step: FormStep, troubles: readonly FormTrouble[]): FormTrouble[] {
  const here = new Set(stepStops(form, step));
  return troubles.filter((t) => here.has(t.at));
}

/**
 * How far along someone is, from 0 to 1. A step at a time: the pages gone
 * past. On one page: as far down as the last question answered, so one that's
 * passed over on the way counts, and an optional one left at the end doesn't
 * keep it from looking done. `asked` is `askedForm` over `drafts`.
 */
export function formProgress(asked: FormDefinition, drafts: FormDrafts, steps: readonly FormStep[] | null, at: number): number {
  if (steps) return steps.length < 2 ? 0 : at / (steps.length - 1);
  const stops = asked.fields.filter((f) => formControl(f) !== "unsupported");
  if (stops.length === 0) return 0;
  const last = stops.reduce((far, f, i) => (answered(drafts[f.name]) ? i + 1 : far), 0);
  return last / stops.length;
}

const answered = (draft: FormDraft | undefined): boolean => draft !== undefined && draft !== "" && draft !== false && !(Array.isArray(draft) && draft.length === 0);
