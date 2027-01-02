// A form view as whoever fills it in sees it (SPEC section 4, "Forms"; D69).
// It draws and nothing more: what each question is answered with, what's
// said and when are formFill's, every word is formWords', whether an answer
// is right is `check`'s, and where an entry goes is the host's `onSubmit`.
//
// Its own entry point, `@workspace.sh/table-ui/form`, rather than one of the
// views': a public page that shows a form loads this and none of them, and
// the platforms that don't draw forms yet don't load it at all.
//
// On the web for now. React Native needs its own of three things used here
// (radio buttons and checkboxes, date inputs, and focusing an answer).

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { css, html } from "react-strict-dom";
import type { FormDefinition, FormField, FormSection, ProfileService } from "@workspace.sh/table-core";

import { useDisplaySettings } from "./DisplaySettings";
import { focusInput } from "./focusInput";
import {
  CONSENT,
  DURATION_UNITS,
  EMPTY_FORM,
  cannotSend,
  durationDraft,
  durationParts,
  entryValues,
  formControl,
  formInputHints,
  formPieces,
  TOP,
  formReduce,
  askedForm,
  formStops,
  formTroubles,
  monthDraft,
  monthParts,
  namedServices,
  profileDraft,
  profileParts,
  sentAs,
  nextStop,
  requiredNote,
  roomLeft,
  roomSaid,
  tidyAddress,
  troublesSaid,
  type FormAnswer,
  type FormCheck,
  type FormDraft,
  type FormEvent,
  type FormState,
  draftsChanged,
  firstTyped,
  initialDrafts,
} from "./formFill";
import { valuesNow, type FormAction, type FormHandle, type FormLead } from "./formPicture";
import { formProgress, formSteps, LAST_STEP, START_STEP, stepAt, stepCount, stepOf, stepStops, stepTroubles } from "./formSteps";
import { formInformation, nameInWords, type AnswerFactsOf, type FormInformation, type InformationRow } from "./formInformation";
import { FORM_WORDS, formFormat, formRuns, linksWithin, monthNames, sendLabel, troubleWords, type DurationUnit, type FormWords } from "./formWords";
import { choiceLook, hasMarks } from "./choiceLook";
import { useChoicePictures } from "./useChoicePictures";
import { Away } from "./internal/Away";
import { ChoiceMark, markSize } from "./internal/ChoiceMark";
import { DrawnSelect } from "./internal/DrawnSelect";
import { OpensMark, ProblemMark, SendingMark, SentMark } from "./internal/FormMarks";
import { Icon } from "./internal/Icon";
import { InfoDialog } from "./internal/InfoDialog";
import { ProgressLine } from "./internal/ProgressLine";
import { StepFrame, useKeyboardRoom } from "./internal/StepFrame";
import { useStepHistory } from "./internal/stepHistory";

export type { FormAnswer, FormCheck, FormWords };

export interface TableFormProps {
  form: FormDefinition;
  /** Everything wrong with an entry: table-core's `checkEntry`, over this form. Asked as it's filled in, and before it's sent. */
  check: FormCheck;
  /**
   * Send an entry that `check` found nothing wrong with. A refusal, or a
   * rejection, keeps everything typed: `problems` are said at the questions
   * they're about, and `message` (the host's, in the reader's language) in
   * place of the form's own words. Absent only in a preview that can't send.
   */
  onSubmit?: (values: Record<string, unknown>, given: { consent: boolean }) => Promise<FormAnswer>;
  /**
   * Draws the form's markdown: its description, its sections, the consent and what's said once it's sent. Absent:
   * their words, in paragraphs. A link to `#…` is within the form: it's drawn as what `within` gives for it, never
   * as an address.
   */
  renderMarkdown?: (markdown: string, within: (to: string, words: ReactNode) => ReactNode) => ReactNode;
  /** It takes no more entries, as whoever receives them says: their clock decides, not this one's. */
  closed?: boolean;
  /** This person has sent as many entries as they may (`max_per_person`), as whoever receives them knows. */
  alreadySent?: boolean;
  /** Shown to someone with the table open, framed and said to be the form and not the table. */
  preview?: boolean;
  /** The form's own words in another language, or some of them. Absent: English. */
  words?: Partial<FormWords>;
  /** How numbers, months and dates are written and read. Absent: the display settings', else the browser's. */
  locale?: string;
  /** What's known of the entry already, by field name: filled in, and theirs to change. */
  initial?: Record<string, unknown>;
  /** Only the questions, for a sheet that has its own title and buttons: no heading, preview note or Send. */
  bare?: boolean;
  /** Starts in the first question that's typed into, the keyboard up. */
  autoFocus?: boolean;
  /** Given the form's Send, for a button outside it. */
  handle?: { current: FormHandle | null };
  /** Told whether anything has been typed or chosen since it opened. */
  onTyped?: (typed: boolean) => void;
  /** A row of its own above the form: its answers, which it opens. */
  lead?: FormLead;
  /** What else can be done, under the questions: each a row that does it. */
  tail?: FormAction[];
  /** Where the answers go and what the person can do about them, as the host knows it (formInformation.ts). Absent: nothing is claimed. */
  facts?: AnswerFactsOf;
  /** The host's own, between the introduction and the first question, while it can be filled in. On the web only. */
  underIntro?: ReactNode;
  /** The host's own, just above Send, while it can be filled in. On the web only. */
  aboveSend?: ReactNode;
  /** How much of its top is behind the page's own see-through bar. iOS alone draws under one. */
  under?: number;
  /** The form is the whole page: where it's shown a step at a time, the browser's Back goes back a step. */
  wholePage?: boolean;
  /** Told which step is shown, by a form shown a step at a time; null for one on one page. */
  onStep?: (at: "start" | "page" | "last" | null) => void;
}

/**
 * How long after focus leaves a question what's wrong with it is said. Said
 * at once, the line it adds moved the page between a press and its release,
 * and the press landed on nothing: what was pressed has to have been first.
 */
const LEAVE_MS = 200;

/* eslint-disable @typescript-eslint/no-explicit-any -- React Strict DOM types its events and refs as any. */

export function TableForm({ form, check, onSubmit, renderMarkdown, closed = false, alreadySent = false, preview = false, words: given, locale: asked, initial, bare = false, autoFocus = false, handle, onTyped, lead, tail, facts, underIntro, aboveSend, wholePage = false, onStep }: TableFormProps) {
  const words = useMemo(() => ({ ...FORM_WORDS, ...given }), [given]);
  const settings = useDisplaySettings().locale;
  const locale = asked ?? settings;
  const format = useMemo(() => formFormat(locale), [locale]);
  const context = { form, check, ...(locale ? { locale } : {}) };

  // Every event goes through the one state, read at once: a press on Send sees what was typed just before it.
  const [start] = useState(() => initialDrafts(form, initial));
  const [state, setState] = useState<FormState>(() => ({ ...EMPTY_FORM, drafts: start }));
  const typedRef = useRef(onTyped);
  typedRef.current = onTyped;
  const latest = useRef({ state, context, onSubmit });
  latest.current.context = context;
  latest.current.onSubmit = closed ? undefined : onSubmit;
  const tell = useCallback((event: FormEvent): FormState => {
    const next = formReduce(latest.current.state, event, latest.current.context);
    latest.current.state = next;
    setState(next);
    if (event.type === "answer") typedRef.current?.(draftsChanged(start, next.drafts));
    return next;
  }, [start]);

  // ---- Focus ----
  const controls = useRef(new Map<string, any>());
  const places = useRef(new Map<string, any>());
  const hold = (map: typeof controls, at: string) => (el: any) => void (el ? map.current.set(at, el) : map.current.delete(at));
  // ---- Steps (formSteps.ts) ----
  const [step, setStep] = useState<{ id: string; at: number; back: boolean }>({ id: START_STEP, at: 0, back: false });
  const stepNow = useRef(step);
  /** What the next step drawn is to put focus on; absent: what it asks. */
  const landing = useRef<string | null>(null);
  const paged = !bare;
  const stepsNow = useCallback(() => {
    const { state: now, context: c } = latest.current;
    return paged ? formSteps(c.form, formPieces(c.form, askedForm(c.form, now.drafts, c.locale), now.drafts, c.locale)) : null;
  }, [paged]);
  const showStep = useCallback(
    (id: string) => {
      const all = stepsNow();
      if (!all) return;
      const at = stepAt(all, id, stepNow.current.at);
      stepNow.current = { id: all[at]!.id, at, back: at < stepNow.current.at };
      setStep(stepNow.current);
    },
    [stepsNow],
  );
  const visited = useStepHistory(paged && wholePage && form.pages !== undefined, START_STEP, showStep);
  /** To the step a place is on, if it isn't this one. */
  const toStepOf = useCallback(
    (place: string): boolean => {
      const all = stepsNow();
      const id = all && stepOf(all, place);
      if (!id || id === stepNow.current.id) return false;
      landing.current = place;
      showStep(id);
      visited.went(id);
      return true;
    },
    [stepsNow, showStep, visited],
  );
  const goTo = useCallback((at: string) => {
    if (toStepOf(at)) return;
    focusInput(controls.current.get(at));
    // The question as well as what it's answered with.
    places.current.get(at)?.scrollIntoView?.({ block: "nearest" });
  }, [toStepOf]);
  /** On to the next step, unless something on this one isn't right. */
  const next = useCallback(() => {
    const all = stepsNow();
    if (!all || latest.current.state.phase !== "filling") return;
    const at = stepAt(all, stepNow.current.id, stepNow.current.at);
    const { context: now } = latest.current;
    const asked = askedForm(now.form, latest.current.state.drafts, now.locale);
    const stops = stepStops(asked, all[at]!);
    for (const s of stops) {
      clearTimeout(leaving.current.get(s));
      leaving.current.delete(s);
      const partial = isPartial(controls.current.get(s));
      if (partial || latest.current.state.unfinished[s]) tell({ type: "leave", at: s, unfinished: partial });
    }
    const first = stepTroubles(asked, all[at]!, formTroubles(latest.current.state, now))[0];
    if (first) {
      tell({ type: "tried", only: stops });
      goTo(first.at);
      return;
    }
    const on = all[at + 1];
    if (!on) return;
    showStep(on.id);
    visited.went(on.id);
  }, [stepsNow, showStep, visited, tell, goTo]);
  const previous = () => {
    const all = stepsNow();
    const to = all?.[stepAt(all, stepNow.current.id, stepNow.current.at) - 1];
    if (!to || visited.back(to.id)) return;
    showStep(to.id);
    visited.went(to.id);
  };

  const leaving = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const stay = (at: string) => {
    clearTimeout(leaving.current.get(at));
    leaving.current.delete(at);
  };
  const leave = (at: string) => {
    stay(at);
    leaving.current.set(
      at,
      setTimeout(() => {
        leaving.current.delete(at);
        const field = latest.current.context.form.fields.find((f) => f.name === at);
        const draft = latest.current.state.drafts[at];
        if (field?.format === "uri" && !field.profiles && typeof draft === "string" && tidyAddress(draft) !== draft) tell({ type: "answer", at, draft: tidyAddress(draft) });
        tell({ type: "leave", at, unfinished: isPartial(controls.current.get(at)) });
      }, LEAVE_MS),
    );
  };
  useEffect(() => {
    const timers = leaving.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  // ---- Sending ----
  // How many times it's been tried: said again each time, though the words may be the same.
  const [tries, setTries] = useState(0);
  const blocked = cannotSend(form);
  const send = useCallback(() => {
    const { context: now, onSubmit: submit } = latest.current;
    if (!submit || latest.current.state.phase !== "filling" || latest.current.state.failed?.code === "entry.closed") return;
    leaving.current.forEach(clearTimeout);
    leaving.current.clear();
    setTries((n) => n + 1);
    for (const at of formStops(askedForm(now.form, latest.current.state.drafts, now.locale))) {
      const partial = isPartial(controls.current.get(at));
      if (partial || latest.current.state.unfinished[at]) tell({ type: "leave", at, unfinished: partial });
    }
    const first = formTroubles(latest.current.state, now)[0];
    if (first) {
      tell({ type: "tried" });
      goTo(first.at);
      return;
    }
    const entry = latest.current.state;
    tell({ type: "sending" });
    // Started in a promise, so a host that throws is a failure to send like any other.
    Promise.resolve()
      // Read as the questions were drawn: a follow-up that must be answered is read as one.
      .then(() => submit(entryValues(askedForm(now.form, entry.drafts, now.locale), entry.drafts, now.locale), { consent: entry.consent }))
      .catch((): FormAnswer => ({ ok: false }))
      .then((answer) => {
        const after = tell({ type: "answered", answer });
        const at = formStops(askedForm(latest.current.context.form, after.drafts, latest.current.context.locale)).find((s) => after.said[s]);
        if (at) goTo(at);
      });
  }, [tell, goTo]);

  useEffect(() => {
    if (handle) handle.current = { send, values: () => valuesNow(latest.current) };
  }, [handle, send]);
  // Once, as it opens: the first field takes the keyboard.
  useEffect(() => {
    const at = autoFocus ? firstTyped(form) : undefined;
    if (at !== undefined) goTo(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The page's own form events, which React Strict DOM has no props for: sent by a press on the button,
  // and never by the browser, which would check it in its own words and load the page again.
  const formNow = useRef<any>(null);
  const formElement = useCallback(
    (el: any) => {
      if (!el?.addEventListener) return;
      el.noValidate = true;
      formNow.current = el;
      const submit = (e: Event) => {
        e.preventDefault();
        if (stepsNow() && stepNow.current.id !== LAST_STEP) next();
        else send();
      };
      el.addEventListener("submit", submit);
      return () => el.removeEventListener("submit", submit);
    },
    [send, next, stepsNow],
  );

  const sentElement = useRef<any>(null);
  const was = useRef(state.phase);
  useEffect(() => {
    if (state.phase === "sent") {
      visited.done();
      sentElement.current?.focus?.({ preventScroll: true });
      sentElement.current?.scrollIntoView?.({ block: "nearest" });
    } else if (was.current === "sent") {
      if (stepsNow()) showStep(START_STEP);
      else {
        const first = formStops(askedForm(form, latest.current.state.drafts, locale))[0];
        if (first) goTo(first);
      }
    }
    was.current = state.phase;
  }, [state.phase, form, goTo, showStep, stepsNow, visited]);

  // ---- Text in the form ----
  // The folded sections that have been opened, and the one a link last asked for.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  /** What the form says of itself is open, over it. */
  const [telling, setTelling] = useState(false);
  const [wanted, setWanted] = useState<{ id: string; n: number } | null>(null);
  // The links followed and not yet gone back from, the last one last.
  const [trail, setTrail] = useState<readonly { from: string; to: string }[]>([]);
  const show = (place: string) => void (toStepOf(place) || setWanted((was) => ({ id: place, n: (was?.n ?? 0) + 1 })));
  const goToSection = (to: string, from: string) => {
    setOpened((was) => new Set(was).add(to));
    setTrail((was) => [...was, { from, to }]);
    show(`#${to}`);
  };
  const goBack = () => {
    const last = trail.at(-1);
    if (!last) return;
    setTrail((was) => was.slice(0, -1));
    show(last.from);
  };
  // A step just arrived at: what it was gone to for, else the one thing typed on it, else what it's called.
  const arrived = useRef(step);
  useEffect(() => {
    if (arrived.current === step) return;
    arrived.current = step;
    const to = landing.current;
    landing.current = null;
    if (to !== null) {
      if (controls.current.has(to)) focusInput(controls.current.get(to));
      else places.current.get(to)?.focus?.({ preventScroll: true });
      places.current.get(to)?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    const all = stepsNow();
    const now = all?.find((s) => s.id === step.id);
    const asks = now?.pieces.flatMap((p) => (p.kind === "question" ? [p.field] : [])) ?? [];
    const typed = asks.length === 1 && ["line", "lines", "number"].includes(formControl(asks[0]!));
    const head = step.id === START_STEP ? TOP : step.id === LAST_STEP ? LAST_STEP : now?.pieces[0]?.kind === "section" ? `#${now.pieces[0].section.id}` : asks[0]?.name;
    const place = places.current.get(head ?? "");
    if (typed && !step.back) focusInput(controls.current.get(asks[0]!.name));
    else place?.focus?.({ preventScroll: true });
    if (wholePage) formNow.current?.ownerDocument?.defaultView?.scrollTo?.(0, 0);
    else place?.scrollIntoView?.({ block: "nearest" });
    // Once for each step gone to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);
  const keyboard = useKeyboardRoom(paged && form.pages !== undefined);
  // Once it's drawn open.
  useEffect(() => {
    if (!wanted) return;
    const el = places.current.get(wanted.id);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.({ preventScroll: true });
  }, [wanted]);

  // ---- Drawing ----
  const id = useId();
  const fieldOf = (at: string) => form.fields.find((f) => f.name === at);
  const idOf = (at: string, part = "") => `${id}${at === CONSENT ? "consent" : (fieldOf(at)?.id ?? "")}${part}`;
  // What's drawn and gone through: questions and sections come and go as the answers they depend on change.
  const shown = askedForm(form, state.drafts, locale);
  // A sheet for adding a row has the questions alone.
  const pieces = formPieces(form, shown, state.drafts, locale).filter((p) => !bare || p.kind === "question");
  const begun = Object.keys(state.drafts).length > 0;
  // Shown a step at a time: this one's own pieces. A page can go as the answers it hangs on change.
  const steps = paged ? formSteps(form, pieces) : null;
  const stepIndex = steps ? stepAt(steps, step.id, step.at) : 0;
  const here = steps?.[stepIndex];
  const onStart = here?.id === START_STEP;
  const onLast = !here || here.id === LAST_STEP;
  const count = steps ? stepCount(steps, stepIndex) : null;
  const countWords = count ? words.steps[form.pages === "sections" ? "section" : "question"](count.n, count.of) : "";
  const filling = state.phase !== "sent" && !(closed && !begun) && !alreadySent && form.fields.length > 0;
  const stepKind = !here ? null : onStart ? "start" : onLast ? "last" : "page";
  const stepTold = useRef(onStep);
  stepTold.current = onStep;
  useEffect(() => stepTold.current?.(stepKind), [stepKind]);
  const drawn = here ? here.pieces : pieces;
  const sections = new Set(state.phase === "sent" ? [] : pieces.flatMap((p) => (p.kind === "section" ? [p.section.id] : [])));
  /** A link within the form: a control that goes there, keeping what's typed; its words alone when there's no such section shown. */
  const withinFrom = (from: string) => (to: string, linked: ReactNode): ReactNode => {
    const section = to.replace(/^#/, "");
    return sections.has(section) ? (
      <html.button type="button" onClick={() => goToSection(section, from)} style={styles.within}>
        {linked}
      </html.button>
    ) : (
      linked
    );
  };
  /** `from`: where it's drawn, to go back to from whatever a link in it leads to. */
  const markdown = (source: string, style?: any, from: string = TOP) => {
    const within = withinFrom(from);
    return renderMarkdown ? (
      <html.div dir="auto" style={style}>
        {renderMarkdown(source, within)}
      </html.div>
    ) : (
      <html.div style={[styles.paragraphs, style]}>
        {formRuns(source).map((runs, i) => (
          <html.p key={i} dir="auto">
            {runs.map((run, j) => (
              <Fragment key={j}>{run.to === undefined ? run.words : within(run.to, run.words)}</Fragment>
            ))}
          </html.p>
        ))}
      </html.div>
    );
  };
  /** What the way back says, where a link brought the reader to this section. */
  const backFrom = (id: string): string | undefined => {
    const came = trail.at(-1);
    if (came?.to !== id) return undefined;
    if (came.from === TOP) return words.backToStart;
    if (came.from === CONSENT) return words.backToConsent;
    const title = form.sections?.find((s) => `#${s.id}` === came.from)?.title;
    return title ? words.backTo(title) : words.back;
  };
  const told = useMemo(() => formInformation(form, { words, format, facts, preview }), [form, words, format, facts, preview]);
  // Beside the box, the consent's own words: what they link to is in the form, to be read there.
  const consent = bare ? form.consent : (form.consent_words ?? form.consent);

  const troubles = formTroubles(state, context);
  const said = troublesSaid(state, troubles);
  const wordsFor = (at: string): string | undefined => {
    const trouble = said.find((t) => t.at === at);
    return trouble && troubleWords(trouble, fieldOf(at), words, format);
  };
  const sending = state.phase === "sending";
  const failure = closed || state.failed?.code === "entry.closed" ? words.closedSince : state.failed ? (state.failed.message ?? words.notSent) : null;
  const note = requiredNote(shown);

  /** The question after this one on the same step. */
  const nextOn = (at: string): string | null => {
    const stops = here ? stepStops(shown, here) : [];
    return stops[stops.indexOf(at) + 1] ?? null;
  };
  const control = {
    words,
    big: here !== undefined && form.pages === "questions",
    bare,
    locale,
    idOf,
    tell,
    leave,
    stay,
    sending,
    hold: (at: string) => hold(controls, at),
    /** Return goes to the next question, and from the last one sends: an answer half filled in isn't sent by accident. */
    enter: (at: string) => (e: any) => {
      if (e.key !== "Enter" || e.isComposing || e.nativeEvent?.isComposing || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      const after = here ? nextOn(at) : nextStop(shown, at);
      if (after !== null) goTo(after);
      else if (!onLast) next();
      else if (!blocked) send();
    },
    enterHint: (at: string): "next" | "send" => ((here ? nextOn(at) !== null || !onLast : nextStop(shown, at) !== null) ? "next" : "send"),
  };

  // Closed while it was being filled in: what's typed stays, to be copied, and only the sending goes.
  const closedSince = closed || state.failed?.code === "entry.closed";
  const canSend = onSubmit !== undefined && !closedSince;

  const heading = (
    <html.div ref={hold(places, TOP)} tabIndex={-1} style={styles.heading}>
      {preview ? (
        <html.h2 dir="auto" style={styles.title}>
          {form.title}
        </html.h2>
      ) : (
        <html.h1 dir="auto" style={styles.title}>
          {form.title}
        </html.h1>
      )}
      {state.phase !== "sent" && !(closed && !begun) && !alreadySent && form.description ? markdown(form.description, styles.description) : null}
      {state.phase !== "sent" && !(closed && !begun) && !alreadySent && !bare && (told.start.length > 0 || told.groups.length > 0) ? (
        <html.div style={[styles.panel, styles.start]}>
          {told.start.map((row, i) => (
            row.icon === "person" && told.groups.length > 0 ? (
              // Whoever is asking: pressed, how to reach them, and the rest of what's told.
              <html.button key={i} type="button" aria-haspopup="dialog" onClick={() => setTelling(true)} style={[styles.fact, styles.asker]}>
                <Fact row={row}>
                  <html.span style={styles.askedBy}>{words.information.askedBy(nameInWords(row.text))}</html.span>
                </Fact>
                <html.span style={styles.askerMark}>
                  <Icon name="info" size={20} tint="link" />
                </html.span>
              </html.button>
            ) : (
              <html.div key={i} style={styles.fact}>
                <Fact row={row}>
                  {row.label ? <html.span style={styles.unseen}>{row.label}: </html.span> : null}
                  <html.bdi>{row.text}</html.bdi>
                </Fact>
              </html.div>
            )
          ))}
          {told.groups.length > 0 && !told.start.some((row) => row.icon === "person") ? (
            <html.button type="button" aria-haspopup="dialog" onClick={() => setTelling(true)} style={[styles.toInformation, told.start.length > 0 && styles.toInformationRule]}>
              <html.span>{told.more}</html.span>
              <Icon name="info" size={20} tint="link" />
            </html.button>
          ) : null}
        </html.div>
      ) : null}
    </html.div>
  );

  // Just above Send, and still there once it's sent: that's when someone may want the contact.
  const information =
    bare || told.groups.length === 0 ? null : (
      <html.button type="button" aria-haspopup="dialog" onClick={() => setTelling(true)} style={[styles.panel, styles.information]}>
        <html.span style={styles.informationHead}>
          <html.span>{told.title}</html.span>
          <html.span style={styles.informationHint}>{told.inside}</html.span>
        </html.span>
        <html.span style={styles.sectionMark}>
          <Icon name="info" size={22} tint="link" />
        </html.span>
      </html.button>
    );

  let body: ReactNode;
  if (state.phase === "sent") {
    body = (
      <html.div ref={sentElement} tabIndex={-1} style={styles.sent}>
        <html.div style={styles.sentMark}>
          <SentMark />
        </html.div>
        {markdown(form.confirmation?.trim() ? form.confirmation : words.confirmation, styles.sentText)}
        {state.sentNote ? <html.p style={styles.lastNote}>{state.sentNote}</html.p> : null}
        {/* How many each person may add is kept by whoever receives them, who says so if there's one too many. */}
        {form.max_per_person !== 1 && !alreadySent && !closed ? (
          <html.button onClick={() => tell({ type: "another" })} style={[styles.button, styles.quietButton]}>
            {words.sendAnother}
          </html.button>
        ) : null}
      </html.div>
    );
  } else if (closed && !begun) body = <html.p style={styles.plain}>{words.closed}</html.p>;
  else if (alreadySent) body = <html.p style={styles.plain}>{words.alreadySent}</html.p>;
  else if (form.fields.length === 0) body = <html.p style={styles.plain}>{words.noFields}</html.p>;
  else {
    const consentTrouble = wordsFor(CONSENT);
    body = (
      <html.form ref={formElement} aria-busy={sending} style={[styles.form, here && styles.stepForm]}>
        <Stepped key={here ? here.id : "all"} on={here !== undefined} back={step.back}>
        {count ? (
          <html.p aria-hidden={true} style={styles.stepCount}>
            {countWords}
          </html.p>
        ) : null}
        {here && onLast ? (
          <html.div ref={hold(places, LAST_STEP)} tabIndex={-1} style={styles.lastHead}>
            <html.h2 style={styles.lastTitle}>{words.steps.last}</html.h2>
            <html.p style={styles.lastNote}>{words.steps.lastNote}</html.p>
          </html.div>
        ) : null}
        {here ? null : underIntro}
        {blocked && (!here || onStart) ? <html.p style={[styles.notice, styles.noticeQuiet]}>{words.cannotSend}</html.p> : null}
        {note && !bare && (!here || onStart) ? <html.p style={[styles.note, onStart && styles.startNote]}>{note === "all" ? words.answerAll : words.skipOptional}</html.p> : null}
        {drawn.map((piece) =>
          piece.kind === "question" ? (
            <html.div key={piece.field.id || piece.field.name} ref={hold(places, piece.field.name)} {...(here ? { tabIndex: -1 } : {})} style={[styles.question, here && styles.quietFocus]}>
              <Question field={piece.field} draft={state.drafts[piece.field.name]} trouble={wordsFor(piece.field.name)} typing={state.typing[piece.field.name] === true} {...control} />
            </html.div>
          ) : (
            <html.div key={`#${piece.section.id}`} ref={hold(places, `#${piece.section.id}`)} tabIndex={-1} style={styles.question}>
              <Section
                section={piece.section}
                open={opened.has(piece.section.id)}
                toggle={() =>
                  setOpened((was) => {
                    const next = new Set(was);
                    if (!next.delete(piece.section.id)) next.add(piece.section.id);
                    return next;
                  })
                }
                markdown={(source, style) => markdown(source, style, `#${piece.section.id}`)}
              />
              {backFrom(piece.section.id) ? (
                <html.button type="button" onClick={goBack} style={[styles.back, styles.withIcon]}>
                  <Icon name="return" size={15} tint="link" />
                  <html.span>{backFrom(piece.section.id)}</html.span>
                </html.button>
              ) : null}
            </html.div>
          ),
        )}
        {consent && onLast ? (
          <html.div ref={hold(places, CONSENT)} style={styles.question}>
            {/* A label can't hold a control of its own, so words with a link name the box from beside it. */}
            {(() => {
              const linked = linksWithin(consent);
              const box = (
                <html.input
                  id={idOf(CONSENT)}
                  ref={control.hold(CONSENT)}
                  type="checkbox"
                  checked={state.consent}
                  onChange={(e: any) => tell({ type: "consent", agreed: e.target.checked })}
                  onKeyDown={control.enter(CONSENT)}
                  aria-required={true}
                  aria-invalid={consentTrouble ? true : undefined}
                  aria-labelledby={linked ? idOf(CONSENT, "w") : undefined}
                  aria-describedby={consentTrouble ? idOf(CONSENT, "t") : undefined}
                  style={[styles.box, styles.tickBox, state.consent && styles.boxOn, state.consent && styles.tickOn, !!consentTrouble && styles.boxWrong]}
                />
              );
              return linked ? (
                <html.div style={styles.boxRow}>
                  {box}
                  <html.div id={idOf(CONSENT, "w")} style={styles.boxText}>
                    {markdown(consent, undefined, CONSENT)}
                  </html.div>
                </html.div>
              ) : (
                <html.label for={idOf(CONSENT)} style={styles.boxRow}>
                  {box}
                  {markdown(consent, styles.boxText, CONSENT)}
                </html.label>
              );
            })()}
            <Trouble id={idOf(CONSENT, "t")} text={consentTrouble} />
          </html.div>
        ) : null}
        {onLast ? information : null}
        {onLast && said.length > 0 && tries > 0 ? (
          <html.div style={[styles.notice, styles.noticeWrong]}>
            <html.p style={styles.noticeTitle}>{words.summary(said.length)}</html.p>
            <html.ul style={styles.troubleList}>
              {said.map((t) => (
                <html.li key={t.at}>
                  <html.button onClick={() => goTo(t.at)} style={styles.troubleLink}>
                    <html.span dir="auto">{t.at === CONSENT ? formRuns(consent ?? "")[0]?.map((run) => run.words).join("") : fieldOf(t.at)?.label}</html.span>
                  </html.button>
                </html.li>
              ))}
            </html.ul>
          </html.div>
        ) : failure && (onLast || closedSince) ? (
          <html.p dir="auto" style={[styles.notice, styles.noticeWrong]}>
            {failure}
          </html.p>
        ) : null}
        {/* What the host asks before anything is sent goes by Send, where there are steps. */}
        {here ? (onLast ? (aboveSend ?? underIntro) : null) : aboveSend}
        </Stepped>
        <Bar on={here !== undefined} room={keyboard} back={here && !onStart ? { label: words.steps.back, press: previous, off: sending } : null}>
        {!onLast ? (
          <html.button type="submit" onMouseDown={(e: any) => e.preventDefault?.()} style={[styles.button, styles.sendButton, styles.barButton]}>
            <html.span>{onStart ? words.steps.start : words.steps.next}</html.span>
          </html.button>
        ) : blocked || bare ? null : (
          <html.button
            type="submit"
            // Not `disabled`, which would drop focus as it's pressed.
            aria-disabled={sending || !canSend ? true : undefined}
            // Focus stays where it is until the press has been one (LEAVE_MS).
            onMouseDown={(e: any) => e.preventDefault?.()}
            style={[styles.button, styles.sendButton, here && styles.barButton, !canSend && styles.sendOff]}
          >
            {/* The words keep their place while it's sending, so the button keeps its size. */}
            <html.span style={sending ? styles.sendingText : undefined}>{sendLabel(form, words)}</html.span>
            {sending ? (
              <html.span style={styles.sendingMark}>
                <SendingMark />
              </html.span>
            ) : null}
          </html.button>
        )}
        </Bar>
        {blocked || canSend || closedSince || !onLast ? null : (
          <html.p dir="auto" style={styles.notice}>
            {words.viewOnly}
          </html.p>
        )}
      </html.form>
    );
  }

  const status = sending ? words.sending : state.phase === "filling" && count ? countWords : state.phase !== "filling" || tries === 0 ? "" : said.length > 0 ? words.summary(said.length) : (failure ?? "");
  return (
    <html.div style={[styles.page, preview && styles.previewPage, bare && styles.barePage]}>
      {preview ? (
        <html.div style={styles.previewNote}>
          <html.span style={styles.previewName}>{words.preview}</html.span>
          <html.span>{onSubmit ? words.previewAdds : words.previewLooks}</html.span>
        </html.div>
      ) : null}
      {wholePage && filling && (steps || shown.fields.length > 2) ? <ProgressLine done={formProgress(shown, state.drafts, steps, stepIndex)} words={words.steps.progress} /> : null}
      <html.div style={[styles.column, preview && styles.previewColumn, bare && styles.bareColumn, here && filling && styles.stepColumn]}>
        {lead ? (
          <html.button style={styles.lead} disabled={!lead.onPress} onClick={lead.onPress}>
            <html.span>{lead.label}</html.span>
            <html.span style={[styles.leadValue, styles.withIcon]}>
              <html.span>{lead.value}</html.span>
              {lead.onPress ? <Icon name="next" /> : null}
            </html.span>
          </html.button>
        ) : null}
        {bare || (here && !onStart && state.phase !== "sent") ? null : heading}
        {body}
        {state.phase === "sent" || (closed && !begun) || alreadySent ? information : null}
        {tail?.map((t) => (
          <html.button key={t.label} type="button" style={[styles.lead, styles.tail, t.destructive && styles.tailDestructive]} onClick={t.onPress}>
            <html.span>{t.label}</html.span>
          </html.button>
        ))}
      </html.div>
      {telling ? (
        <InfoDialog title={told.title} close={words.close} onClose={() => setTelling(false)}>
          <Information told={told} />
        </InfoDialog>
      ) : null}
      <html.div role="status" style={styles.unseen}>
        {/* The same words again are said again only if they differ. */}
        {status && tries % 2 === 0 ? `${status} ` : status}
      </html.div>
    </html.div>
  );
}

/** What's on one step, sliding in as it's gone to; a form on one page as it is. */
function Stepped({ on, back, children }: { on: boolean; back: boolean; children: ReactNode }) {
  return on ? <StepFrame back={back}>{children}</StepFrame> : <>{children}</>;
}

/** Back, and on: always in the same place at the window's foot, above the keyboard. */
function Bar({ on, room, back, children }: { on: boolean; room: number; back: { label: string; press: () => void; off: boolean } | null; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <html.div style={[styles.bar, styles.barAt(room)]}>
      {back ? (
        <html.button type="button" aria-label={back.label} aria-disabled={back.off ? true : undefined} onClick={back.press} style={[styles.button, styles.quietButton, styles.barBack]}>
          <Icon name="back" size={22} />
        </html.button>
      ) : null}
      {children}
    </html.div>
  );
}

/** A piece of the form's own text: its title and words, or only its title until it's opened. */
function Section({ section, open, toggle, markdown }: { section: FormSection; open: boolean; toggle: () => void; markdown: (source: string, style?: any) => ReactNode }) {
  // Without a title there is nothing to open it by.
  const folds = section.folded === true && !!section.title;
  return (
    <>
      {section.title ? (
        folds ? (
          <html.button type="button" aria-expanded={open} onClick={toggle} style={styles.sectionFold}>
            <html.span dir="auto">{section.title}</html.span>
            <html.span style={styles.sectionMark}>
              <Icon name={open ? "closes" : "opens"} size={20} />
            </html.span>
          </html.button>
        ) : (
          <html.h3 dir="auto" style={styles.sectionTitle}>
            {section.title}
          </html.h3>
        )
      ) : null}
      {section.text && (!folds || open) ? markdown(section.text, styles.sectionText) : null}
    </>
  );
}

/** A fact's icon, and what's said beside it. */
function Fact({ row, children }: { row: InformationRow; children: ReactNode }) {
  return (
    <>
      {row.icon ? (
        <html.span style={styles.factMark}>
          <Icon name={row.icon} size={18} />
        </html.span>
      ) : null}
      <html.div style={styles.factText}>{children}</html.div>
    </>
  );
}

/** Who's asking and what happens to the answers: what they wrote, then what the app says, each said to be whose it is. */
function Information({ told }: { told: FormInformation }) {
  return (
    <>
      {told.groups.map((group, i) => (
        <html.div key={group.title} style={[styles.informationGroup, i === 0 && styles.informationFirst]}>
          <html.h3 dir="auto" style={styles.informationTitle}>
            {group.title}
          </html.h3>
          {group.note ? <html.p style={styles.informationNote}>{group.note}</html.p> : null}
          <html.ul style={styles.informationRows}>
            {group.rows.map((row, j) => (
              <InformationItem key={j} row={row} />
            ))}
          </html.ul>
        </html.div>
      ))}
    </>
  );
}

function InformationItem({ row }: { row: InformationRow }) {
  return (
    <html.li style={styles.fact}>
      {row.icon ? (
        <html.span style={styles.factMark}>
          <Icon name={row.icon} size={18} />
        </html.span>
      ) : null}
      <html.div style={styles.factText}>
      {row.label ? <html.div style={styles.informationLabel}>{row.label}</html.div> : null}
      {row.opens ? (
        <Away to={row.opens} style={styles.away}>
          <html.span dir="auto">{row.text}</html.span>
          {/* Where it goes, said before it's pressed. */}
          {row.goesTo && row.goesTo !== row.text ? <html.span style={styles.goesTo}> {row.goesTo}</html.span> : null}
        </Away>
      ) : (
        <html.div style={styles.informationText}>
          {row.text.split("\n").map((line, i) => (
            <html.p key={i} dir="auto">
              {line}
            </html.p>
          ))}
        </html.div>
      )}
      </html.div>
    </html.li>
  );
}

/** A date control holding part of a date, which it gives as nothing at all. */
function isPartial(el: any): boolean {
  return el?.validity?.badInput === true;
}

function Trouble({ id, text }: { id: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <html.div id={id} style={styles.trouble}>
      <html.span style={styles.troubleMark}>
        <ProblemMark />
      </html.span>
      <html.span>{text}</html.span>
    </html.div>
  );
}

interface QuestionProps {
  field: FormField;
  draft: FormDraft | undefined;
  trouble: string | undefined;
  /** It's being typed in. */
  typing: boolean;
  words: FormWords;
  /** The only one on screen. */
  big: boolean;
  /** In a sheet for adding a row. */
  bare: boolean;
  locale: string | undefined;
  sending: boolean;
  idOf: (at: string, part?: string) => string;
  tell: (event: FormEvent) => unknown;
  leave: (at: string) => void;
  stay: (at: string) => void;
  hold: (at: string) => (el: any) => void;
  enter: (at: string) => (e: any) => void;
  enterHint: (at: string) => "next" | "send";
}

function Question({ field, draft, trouble, typing, words, big, bare, locale, sending, idOf, tell, leave, stay, hold, enter, enterHint }: QuestionProps) {
  const pictures = useChoicePictures();
  const at = field.name;
  const kind = formControl(field);
  const id = idOf(at);
  const typed = typeof draft === "string" ? draft : "";
  const answer = (next: FormDraft | undefined) => tell({ type: "answer", at, draft: next });
  const hint = kind === "datetime" ? words.localTime : kind === "list" ? words.onePerLine : field.profiles && !field.help ? words.profileHint(field) : undefined;
  const room = kind === "line" || kind === "lines" ? roomLeft(field, draft) : null;
  // A count goes in the box it's of; words, and what's too long, go under it.
  const saidRoom = room === null ? null : roomSaid(field, room, words);
  const inside = saidRoom !== null && saidRoom.text !== saidRoom.spoken ? saidRoom : null;
  // What it will be sent as, to look over: not while it's typed, when it would change under each letter.
  const read = typing || trouble ? null : sentAs(field, draft, locale);
  const describedBy = [read !== null && idOf(at, "s"), (field.help || hint) && idOf(at, "h"), room !== null && idOf(at, "r"), trouble && idOf(at, "t")].filter(Boolean).join(" ") || undefined;

  const name = (
    <>
      <html.span dir="auto">{field.label}</html.span>
      {/* Which are marked: those that can be skipped, or, in a sheet for adding a row, those that can't. */}
      {bare ? (field.required ? <html.span style={styles.optional}> {words.needed}</html.span> : null) : field.required ? null : <html.span style={styles.optional}> {words.optional}</html.span>}
    </>
  );
  const help =
    field.help || hint ? (
      <html.div id={idOf(at, "h")} style={[styles.help, kind === "checkbox" && styles.helpBesideBox]}>
        {field.help ? <html.span dir="auto">{field.help}</html.span> : null}
        {field.help && hint ? " " : null}
        {hint ? <html.span>{hint}</html.span> : null}
      </html.div>
    ) : null;
  const wrong = (
    <>
      {read !== null ? (
        <html.div id={idOf(at, "s")} dir="auto" style={[styles.room, styles.sentAs]}>
          {words.sentAs(read)}
        </html.div>
      ) : null}
      <Trouble id={idOf(at, "t")} text={trouble} />
    </>
  );
  const moves = { onFocus: () => stay(at), onBlur: () => leave(at) };
  const said = {
    "aria-required": field.required ? true : undefined,
    "aria-invalid": trouble ? true : undefined,
    "aria-describedby": describedBy,
  };

  if (kind === "unsupported") {
    return (
      <>
        <html.div style={[styles.label, big && styles.bigLabel]}>{name}</html.div>
        {help}
        <html.p style={styles.unsupported}>
          {words.unsupported[field.unsupported ?? "type"]}
          {field.required ? "" : ` ${words.withoutIt}`}
        </html.p>
      </>
    );
  }

  if (kind === "checkbox") {
    const on = draft === true;
    return (
      <>
        <html.label for={id} style={styles.boxRow}>
          <html.input
            id={id}
            ref={hold(at)}
            type="checkbox"
            checked={on}
            onChange={(e: any) => answer(e.target.checked)}
            onKeyDown={enter(at)}
            {...moves}
            {...said}
            style={[styles.box, styles.tickBox, on && styles.boxOn, on && styles.tickOn, !!trouble && styles.boxWrong]}
          />
          <html.span style={styles.boxText}>{name}</html.span>
        </html.label>
        {help}
        {wrong}
      </>
    );
  }

  if (kind === "one" || kind === "yesNo" || kind === "many") {
    const many = kind === "many";
    const options: FormField["choices"] = kind === "yesNo" ? [{ value: "yes", label: words.yes }, { value: "no", label: words.no }] : field.choices;
    const looks = options.map((o) => choiceLook(o, pictures));
    const marks = markSize(looks, true);
    const chosen: readonly string[] = many ? (Array.isArray(draft) ? (draft as readonly string[]) : []) : typed === "" ? [] : [typed];
    return (
      // A fieldset takes its name from a legend, which React Strict DOM hasn't got: from the question's words instead.
      <html.fieldset
        role={many ? "group" : "radiogroup"}
        aria-labelledby={idOf(at, "l")}
        aria-describedby={describedBy}
        {...(many ? {} : { "aria-required": said["aria-required"], "aria-invalid": said["aria-invalid"] })}
        {...moves}
        style={styles.group}
      >
        <html.div id={idOf(at, "l")} style={[styles.label, big && styles.bigLabel]}>
          {name}
        </html.div>
        {help}
        <html.div style={[styles.choices, !!trouble && styles.fieldWrong]}>
          {options.map((o, i) => {
            const on = chosen.includes(o.value);
            return (
              <html.label key={o.value} for={`${id}o${i}`} style={[styles.choice, i > 0 && styles.choiceNext, on && styles.choiceOn]}>
                <html.input
                  id={`${id}o${i}`}
                  // Focus goes to the one chosen, as the Tab key's does.
                  ref={(many ? i === 0 : on || (chosen.length === 0 && i === 0)) ? hold(at) : undefined}
                  type={many ? "checkbox" : "radio"}
                  {...(many ? {} : { name: id })}
                  checked={on}
                  onChange={() => answer(many ? (on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value]) : o.value)}
                  onKeyDown={enter(at)}
                  aria-invalid={many && trouble ? true : undefined}
                  style={[styles.box, many ? styles.tickBox : styles.dotBox, on && (many ? styles.boxOn : styles.dotOn), on && many && styles.tickOn, !!trouble && styles.boxWrong]}
                />
                {marks === "none" ? null : (
                  <html.div style={[styles.choiceDot, marks === "large" && styles.choiceLarge]}>
                    <ChoiceMark {...looks[i]} size={marks} />
                  </html.div>
                )}
                <html.span style={styles.choiceText}>
                  <html.span dir="auto">{o.label}</html.span>
                </html.span>
              </html.label>
            );
          })}
        </html.div>
        {!many && !field.required && chosen.length > 0 ? (
          // A radio button can't be let go of, and this one needn't have been chosen.
          <html.button onClick={() => answer(undefined)} style={styles.clear}>
            {words.clearAnswer}
          </html.button>
        ) : null}
        {wrong}
      </html.fieldset>
    );
  }

  const text = { onKeyDown: enter(at), readOnly: sending, ...moves };
  const shape = [styles.input, !!trouble && styles.fieldWrong] as const;

  if (kind === "month" || kind === "duration") {
    const month = monthParts(draft);
    const duration = durationParts(field, draft);
    const amount = (
      <html.input
        id={id}
        ref={kind === "duration" ? hold(at) : undefined}
        type="text"
        inputMode={kind === "duration" ? "decimal" : "numeric"}
        enterKeyHint={enterHint(at)}
        aria-label={kind === "duration" ? words.amount : words.year}
        placeholder={kind === "duration" ? undefined : words.year}
        value={kind === "duration" ? duration.amount : month.year}
        onChange={(e: any) => answer(kind === "duration" ? durationDraft(e.target.value, duration.unit) : monthDraft(e.target.value, month.month))}
        {...text}
        aria-required={said["aria-required"]}
        aria-invalid={said["aria-invalid"]}
        style={[shape, styles.half]}
      />
    );
    const list = (
      <Choose
        label={kind === "duration" ? words.unit : words.month}
        value={kind === "duration" ? duration.unit : month.month}
        options={kind === "duration" ? DURATION_UNITS.map((u) => ({ value: u, label: words.units[u] })) : monthNames(locale).map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }))}
        empty={kind === "duration" ? undefined : words.month}
        onChange={(v) => answer(kind === "duration" ? durationDraft(duration.amount, v as DurationUnit) : monthDraft(month.year, v))}
        hold={kind === "month" ? hold(at) : undefined}
        wrong={!!trouble}
        half
      />
    );
    return (
      <html.fieldset role="group" aria-labelledby={idOf(at, "l")} aria-describedby={describedBy} {...moves} style={styles.group}>
        <html.div id={idOf(at, "l")} style={[styles.label, big && styles.bigLabel]}>
          {name}
        </html.div>
        {help}
        <html.div style={styles.halves}>
          {kind === "duration" ? (
            <>
              {amount}
              {list}
            </>
          ) : (
            <>
              {list}
              {amount}
            </>
          )}
        </html.div>
        {wrong}
      </html.fieldset>
    );
  }

  const hints = formInputHints(field);
  if (kind === "profile") {
    const { service, typed: who } = profileParts(field, draft);
    const services = [...namedServices(field), ...(field.profiles!.includes("other") ? (["other"] as const) : [])];
    return (
      <html.fieldset role="group" aria-labelledby={idOf(at, "l")} aria-describedby={describedBy} {...moves} style={styles.group}>
        <html.div id={idOf(at, "l")} style={[styles.label, big && styles.bigLabel]}>
          {name}
        </html.div>
        {help}
        <html.div style={styles.halves}>
          <Choose
            label={words.service}
            value={service}
            options={services.map((s) => ({ value: s, label: words.services[s] }))}
            empty={words.chooseService}
            onChange={(v) => answer(profileDraft(v as ProfileService | "", who))}
            hold={undefined}
            wrong={!!trouble}
            half
          />
          <html.input
            id={id}
            ref={hold(at)}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint={enterHint(at)}
            aria-label={field.label}
            value={who}
            onChange={(e: any) => answer(profileDraft(service, e.target.value))}
            {...text}
            aria-required={said["aria-required"]}
            aria-invalid={said["aria-invalid"]}
            style={[shape, styles.half, styles.wide]}
          />
        </html.div>
        {wrong}
      </html.fieldset>
    );
  }
  return (
    <>
      <html.label for={id} style={[styles.label, big && styles.bigLabel]}>
        {name}
      </html.label>
      {help}
      {kind === "pick" ? (
        <Choose id={id} name={field.label} value={typed} options={field.choices} empty={words.chooseOne} onChange={(v) => answer(v === "" ? undefined : v)} hold={hold(at)} wrong={!!trouble} {...moves} {...said} />
      ) : kind === "lines" || kind === "list" ? (
        <html.div style={styles.linesBox}>
          <html.textarea
            id={id}
            ref={hold(at)}
            rows={3}
            value={typed}
            onChange={(e: any) => answer(e.target.value)}
            autoCapitalize={hints.autocapitalize}
            spellCheck={hints.autocorrect}
            readOnly={sending}
            {...moves}
            {...said}
            style={[shape, styles.lines, inside && styles.linesCounted]}
          />
          {/* In the box, under what's written, as it's about the box and not the question. */}
          {inside ? (
            <html.div style={styles.counted} aria-hidden>
              {inside.text}
            </html.div>
          ) : null}
        </html.div>
      ) : kind === "line" || kind === "number" ? (
        <html.input
          id={id}
          ref={hold(at)}
          // A number is typed as text: a number input gives nothing at all for what it can't read, and so loses it.
          type={field.format === "email" ? "email" : field.format === "phone" ? "tel" : field.format === "uri" && !field.profiles ? "url" : "text"}
          inputMode={hints.mode}
          autoComplete={(field.profiles ? "off" : hints.autocomplete) as any}
          autoCapitalize={hints.autocapitalize}
          spellCheck={hints.autocorrect}
          enterKeyHint={enterHint(at)}
          value={typed}
          onChange={(e: any) => answer(e.target.value)}
          {...text}
          {...said}
          style={shape}
        />
      ) : (
        <html.input
          id={id}
          ref={hold(at)}
          type={kind === "datetime" ? "datetime-local" : kind === "time" ? "time" : "date"}
          enterKeyHint={enterHint(at)}
          value={typed}
          onChange={(e: any) => tell({ type: "answer", at, draft: e.target.value, unfinished: isPartial(e.target) })}
          {...text}
          {...said}
          style={[shape, styles.dated]}
        />
      )}
      {room !== null ? (
        <html.div id={idOf(at, "r")} style={[styles.room, room < 0 && styles.roomOver, inside && styles.unseen]}>
          {roomSaid(field, room, words)[inside ? "spoken" : "text"]}
        </html.div>
      ) : null}
      {wrong}
    </>
  );
}

/** The browser's own list that opens, with this form's outline; or, as its options hold only text, the library's for choices with a colour, an icon or a picture. */
function Choose({
  name,
  label,
  value,
  options,
  empty,
  onChange,
  hold,
  wrong,
  half = false,
  ...rest
}: {
  id?: string;
  /** The question, which a label beside it says too. */
  name?: string;
  label?: string;
  value: string;
  options: readonly { value: string; label: string; color?: string; icon?: string; image?: string }[];
  /** What it says with nothing chosen. Absent: something always is. */
  empty: string | undefined;
  onChange: (value: string) => void;
  hold: ((el: any) => void) | undefined;
  wrong: boolean;
  half?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  "aria-required"?: boolean | undefined;
  "aria-invalid"?: boolean | undefined;
  "aria-describedby"?: string | undefined;
}) {
  const look = [styles.input, styles.select, empty !== undefined && value === "" && styles.selectEmpty, wrong && styles.fieldWrong];
  const pictures = useChoicePictures();
  const shown = options.map(({ value: v, label: l, ...o }) => ({ value: v, label: l, ...choiceLook(o, pictures) }));
  if (hasMarks(shown)) {
    return (
      <html.div style={[styles.pick, half && styles.half]}>
        <DrawnSelect {...rest} button={hold} label={label ?? name} value={value} options={[...(empty !== undefined ? [{ value: "", label: empty }] : []), ...shown]} onChange={onChange} roomy mark={false} style={look} />
        <html.span style={styles.opens}>
          <OpensMark />
        </html.span>
      </html.div>
    );
  }
  return (
    <html.div style={[styles.pick, half && styles.half]}>
      <html.select
        {...rest}
        ref={hold}
        aria-label={label}
        value={value}
        onChange={(e: any) => onChange(e.target.value)}
        style={look}
      >
        {empty !== undefined ? <html.option value="">{empty}</html.option> : null}
        {options.map((o) => (
          <html.option key={o.value} value={o.value}>
            {o.label}
          </html.option>
        ))}
      </html.select>
      <html.span style={styles.opens}>
        <OpensMark />
      </html.span>
    </html.div>
  );
}

// Type and the space around it are in rem, so a reader's own text size scales them; lines and corners aren't.
// Outlines of what can be typed in are 3:1 against the page, and every text 4.5:1, in both looks.
const styles = css.create({
  page: {
    colorScheme: "light dark",
    boxSizing: "border-box",
    width: "100%",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    fontSize: "1.0625rem",
    lineHeight: 1.45,
    overflowWrap: "anywhere",
  },
  column: {
    boxSizing: "border-box",
    width: "100%",
    maxWidth: "38rem",
    marginInline: "auto",
    // A page with a bar of its own over the form sets these, so the form starts where its other pages do.
    paddingTop: { default: "var(--form-top, calc(2rem + env(safe-area-inset-top, 0px)))", "@media (min-width: 700px)": "var(--form-top, calc(4rem + env(safe-area-inset-top, 0px)))" },
    paddingBottom: "calc(3rem + env(safe-area-inset-bottom, 0px))",
    paddingLeft: "max(var(--form-margin, 20px), env(safe-area-inset-left, 0px))",
    paddingRight: "max(var(--form-margin, 20px), env(safe-area-inset-right, 0px))",
  },

  // In a sheet: the card around it has the space.
  barePage: { paddingBlock: 12, minHeight: 0 },
  previewPage: {
    maxWidth: "46rem",
    marginInline: "auto",
    marginBottom: 24,
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 14,
    overflow: "hidden",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
  },
  previewNote: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 2,
    paddingInline: 20,
    paddingBlock: 10,
    fontSize: "0.8125rem",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262b" },
    backgroundColor: { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#17171a" },
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  previewName: {
    fontWeight: "600",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  // In a sheet, under its bar.
  bareColumn: {
    paddingTop: "0.75rem",
    paddingBottom: "1rem",
  },
  // A row of the form's own above it, as a question's choices are boxed.
  lead: {
    display: "flex",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    minHeight: 44,
    marginBottom: "1.5rem",
    paddingInline: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#48484a" },
    backgroundColor: "transparent",
    color: "inherit",
    fontSize: "1.0625rem",
    cursor: "pointer",
  },
  leadValue: { color: "#8e8e93" },
  tail: { marginBottom: 8 },
  tailDestructive: { color: { default: "#d70015", "@media (prefers-color-scheme: dark)": "#ff6961" } },
  previewColumn: {
    paddingTop: "2rem",
    paddingBottom: "2.5rem",
  },

  heading: {
    display: "flex",
    flexDirection: "column",
    rowGap: "0.625rem",
    marginBottom: "2rem",
  },
  title: {
    fontSize: { default: "1.75rem", "@media (min-width: 700px)": "2.125rem" },
    lineHeight: 1.2,
    letterSpacing: "-0.015em",
    fontWeight: "700",
    textWrap: "balance",
  },
  description: {
    color: { default: "#55555c", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  // What a form says of itself: filled, where a question's box is outlined, so neither passes for the other.
  panel: {
    borderRadius: 14,
    paddingInline: 16,
    backgroundColor: { default: "#f2f2f7", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
  },
  start: {
    display: "flex",
    flexDirection: "column",
    rowGap: "0.75rem",
    marginTop: "0.75rem",
    paddingBlock: 14,
    fontSize: "0.9375rem",
    lineHeight: 1.4,
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  askedBy: { fontWeight: "600" },
  /** An icon, and what it's of beside it. */
  fact: { display: "flex", flexDirection: "row", alignItems: "flex-start", columnGap: 12 },
  factMark: { flexShrink: 0, marginTop: 2, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  factText: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  toInformation: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 46,
    marginBottom: -14,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "0.9375rem",
    textAlign: "start",
    color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },
  toInformationRule: { borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: { default: "#dcdce1", "@media (prefers-color-scheme: dark)": "#38383c" } },
  // Set apart from the form's own text, so nothing written there passes for it.
  information: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    width: "100%",
    paddingBlock: 6,
    borderWidth: 0,
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "1.0625rem",
    fontWeight: "600",
    textAlign: "start",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  informationFirst: { borderTopWidth: 0, paddingTop: "0.25rem" },
  // Its words line up with the facts under it, and a finger has room.
  asker: {
    minHeight: 44,
    marginBlock: -11,
    paddingInline: 0,
    alignItems: "center",
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "inherit",
    textAlign: "start",
    color: "inherit",
  },
  askerMark: { flexShrink: 0, color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" } },
  informationGroup: {
    paddingTop: "1rem",
    paddingBottom: "1.125rem",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: { default: "#dcdce1", "@media (prefers-color-scheme: dark)": "#38383c" },
  },
  informationTitle: { fontSize: "1.0625rem", lineHeight: 1.3, fontWeight: "600" },
  informationNote: { fontSize: "0.875rem", marginTop: 2, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  informationRows: {
    display: "flex",
    flexDirection: "column",
    rowGap: "1.125rem",
    marginTop: "1rem",
    marginBottom: 0,
    paddingInlineStart: 0,
    listStyleType: "none",
  },
  informationText: { display: "flex", flexDirection: "column", rowGap: "0.5rem", lineHeight: 1.45 },
  informationLabel: { fontSize: "0.875rem", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  away: {
    display: "inline-block",
    minHeight: 28,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "inherit",
    textAlign: "start",
    textDecorationLine: "underline",
    color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },
  goesTo: { fontSize: "0.875rem", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  paragraphs: {
    display: "flex",
    flexDirection: "column",
    rowGap: "0.75em",
    // A list's items keep a line each.
    whiteSpace: "pre-line",
  },
  plain: {
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  sectionTitle: {
    fontSize: "1.25rem",
    lineHeight: 1.3,
    fontWeight: "600",
    marginBottom: "0.5rem",
  },
  sectionFold: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    minHeight: 44,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "1.0625rem",
    fontWeight: "600",
    textAlign: "start",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  sectionMark: {
    flexShrink: 0,
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  /** An icon beside its words. */
  withIcon: { display: "flex", flexDirection: "row", alignItems: "center", columnGap: 6 },
  // Its title, and under it what's inside while it's folded.
  informationHead: { display: "flex", flexDirection: "column", rowGap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0, paddingBlock: 8 },
  informationHint: { fontSize: "0.875rem", fontWeight: "400", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  sectionText: {
    color: { default: "#3a3a3f", "@media (prefers-color-scheme: dark)": "#d1d1d6" },
  },
  back: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "0.9375rem",
    color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },
  within: {
    display: "inline",
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "inherit",
    textAlign: "start",
    textDecorationLine: "underline",
    color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },

  form: {
    display: "flex",
    flexDirection: "column",
    rowGap: "1.75rem",
  },
  note: {
    fontSize: "0.9375rem",
    marginTop: "-0.75rem",
    marginBottom: "-0.25rem",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  // A step fills the window, so what goes on is at its foot whatever is asked.
  stepColumn: { display: "flex", flexDirection: "column", minHeight: "var(--form-step, 80dvh)", paddingBottom: 0 },
  stepForm: { flexGrow: 1 },
  stepCount: { fontSize: "0.9375rem", fontVariantNumeric: "tabular-nums", marginBottom: "-0.75rem", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  startNote: { marginTop: 0 },
  quietFocus: { outlineStyle: "none" },
  lastHead: { outlineStyle: "none", display: "flex", flexDirection: "column", rowGap: "0.375rem" },
  lastTitle: { fontSize: { default: "1.5rem", "@media (min-width: 700px)": "1.75rem" }, lineHeight: 1.25, letterSpacing: "-0.01em", fontWeight: "600" },
  lastNote: { color: { default: "#55555c", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  bar: {
    position: "sticky",
    zIndex: 1,
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    columnGap: 12,
    marginTop: "auto",
    paddingTop: 12,
    paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
    backgroundColor: { default: "var(--form-ground, #ffffff)", "@media (prefers-color-scheme: dark)": "var(--form-ground, #0e0e10)" },
  },
  barAt: (room: number) => ({ bottom: room }),
  barButton: { flexGrow: 1, flexShrink: 1, width: "auto", alignSelf: "stretch" },
  barBack: { flexShrink: 0, width: 50, minWidth: 50, paddingInline: 0 },
  question: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    minWidth: 0,
    // Brought into view with room around it, not hard against the window's edge.
    scrollMarginBlock: 24,
  },
  group: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    minWidth: 0,
    borderWidth: 0,
  },
  bigLabel: {
    fontSize: { default: "1.5rem", "@media (min-width: 700px)": "1.75rem" },
    lineHeight: 1.25,
    letterSpacing: "-0.01em",
    marginBottom: "0.875rem",
    textWrap: "balance",
  },
  label: {
    display: "block",
    fontWeight: "600",
    marginBottom: "0.5rem",
  },
  optional: {
    fontWeight: "400",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  help: {
    marginTop: "-0.25rem",
    marginBottom: "0.5rem",
    fontSize: "0.9375rem",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  helpBesideBox: {
    marginTop: 2,
    marginBottom: 0,
    paddingInlineStart: "2.125rem",
  },
  unsupported: {
    paddingInline: 14,
    paddingBlock: 12,
    borderRadius: 10,
    fontSize: "0.9375rem",
    backgroundColor: { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },

  input: {
    boxSizing: "border-box",
    display: "block",
    width: "100%",
    minWidth: 0,
    minHeight: 48,
    paddingInline: 14,
    paddingBlock: 11,
    fontFamily: "inherit",
    fontSize: "1.0625rem",
    lineHeight: 1.4,
    textAlign: "start",
    appearance: "none",
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 10,
    outlineStyle: "none",
    borderColor: {
      default: "#8e8e93",
      "@media (prefers-color-scheme: dark)": "#6e6e73",
      ":focus": { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
    },
    boxShadow: {
      default: "none",
      ":focus": { default: "0 0 0 1px #0a66d8, 0 0 0 4px rgba(10, 102, 216, 0.25)", "@media (prefers-color-scheme: dark)": "0 0 0 1px #4c9bff, 0 0 0 4px rgba(76, 155, 255, 0.35)" },
    },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  fieldWrong: {
    borderColor: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
    // Its edge stays red, so the ring alone says where the keyboard is.
    boxShadow: {
      default: "none",
      ":focus": { default: "0 0 0 1px #ffffff, 0 0 0 3px #0a66d8", "@media (prefers-color-scheme: dark)": "0 0 0 1px #0e0e10, 0 0 0 3px #4c9bff" },
    },
  },
  lines: {
    minHeight: "6.5rem",
    resize: "vertical",
    // As tall as what's written, where a browser can, up to most of a phone's screen.
    fieldSizing: "content",
    maxHeight: "24rem",
  },
  linesBox: { position: "relative", display: "flex", flexDirection: "column" },
  linesCounted: { paddingBottom: "2.25rem" },
  // Over the foot of the box, in its colour, so that lines scrolled under it don't show through.
  counted: {
    position: "absolute",
    bottom: 2,
    insetInlineStart: 2,
    insetInlineEnd: 22,
    paddingInlineStart: "0.8125rem",
    paddingTop: "0.25rem",
    paddingBottom: "0.5rem",
    borderEndStartRadius: 9,
    fontSize: "0.8125rem",
    lineHeight: 1.3,
    fontVariantNumeric: "tabular-nums",
    pointerEvents: "none",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
  },
  dated: {
    // An empty date on a phone has no text to give it a height.
    height: "auto",
  },
  halves: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  half: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "7.5rem",
    width: "auto",
  },
  /** Beside a list: what's typed has more of the width, and a line of its own on a phone. */
  wide: {
    flexGrow: 2,
    flexBasis: "14rem",
  },
  sentAs: {
    overflowWrap: "anywhere",
  },
  pick: {
    position: "relative",
    minWidth: 0,
  },
  select: {
    cursor: "pointer",
    // The form draws its own mark. Important, as these styles are in a layer and a page's own stylesheet isn't.
    backgroundImage: "none !important",
    paddingInlineEnd: 42,
    textOverflow: "ellipsis",
  },
  selectEmpty: {
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  opens: {
    position: "absolute",
    insetInlineEnd: 13,
    top: 0,
    bottom: 0,
    display: "flex",
    alignItems: "center",
    pointerEvents: "none",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  room: {
    marginTop: "0.375rem",
    fontSize: "0.9375rem",
    fontVariantNumeric: "tabular-nums",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  roomOver: {
    color: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
  },

  choices: {
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 10,
    overflow: "hidden",
    borderColor: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
  },
  choice: {
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 12,
    minHeight: 48,
    paddingInline: 14,
    paddingBlock: 11,
    cursor: "pointer",
    backgroundColor: {
      default: "transparent",
      ":hover": { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#1c1c1f", "@media (hover: none)": "transparent" },
    },
  },
  choiceNext: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262b" },
  },
  choiceOn: {
    backgroundColor: { default: "#eef4fd", "@media (prefers-color-scheme: dark)": "#15233a" },
  },
  // On its name's first line, and nearer it than the box is.
  choiceDot: { flexShrink: 0, marginTop: "0.4rem", marginInlineEnd: -3 },
  // An icon or a picture is a line of text tall, so it starts where the line does.
  choiceLarge: { marginTop: "0.1rem" },
  choiceText: {
    flex: 1,
    minWidth: 0,
  },
  clear: {
    alignSelf: "flex-start",
    minHeight: 44,
    marginBottom: -10,
    paddingInline: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "0.9375rem",
    color: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
  },

  // Drawn rather than the browser's, so it's the size and colour of the rest; the browser's own where colours are forced.
  box: {
    appearance: { default: "none", "@media (forced-colors: active)": "auto" },
    boxSizing: "border-box",
    flexShrink: 0,
    width: "1.375rem",
    height: "1.375rem",
    marginTop: "0.07rem",
    borderWidth: 1.5,
    borderStyle: "solid",
    cursor: "pointer",
    outlineStyle: "none",
    borderColor: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#8a8a93" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
    boxShadow: {
      default: "none",
      ":focus-visible": { default: "0 0 0 2px #ffffff, 0 0 0 4px #0a66d8", "@media (prefers-color-scheme: dark)": "0 0 0 2px #0e0e10, 0 0 0 4px #4c9bff" },
    },
  },
  boxWrong: {
    borderColor: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
  },
  boxOn: {
    borderColor: "#0a66d8",
    backgroundColor: "#0a66d8",
  },
  tickBox: {
    borderRadius: 6,
  },
  tickOn: {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5l3 3 6-7'/%3E%3C/svg%3E\")",
    backgroundSize: "86%",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  },
  dotBox: {
    borderRadius: "50%",
  },
  dotOn: {
    borderWidth: "0.4rem",
    borderColor: "#0a66d8",
    backgroundColor: "#ffffff",
  },
  boxRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 12,
    minHeight: 44,
    boxSizing: "border-box",
    // Room to press that the space around it already has, so it isn't left twice.
    paddingBlock: 9,
    marginBlock: -8,
    cursor: "pointer",
  },
  boxText: {
    flex: 1,
    minWidth: 0,
  },

  trouble: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    columnGap: 7,
    marginTop: "0.5rem",
    fontSize: "0.9375rem",
    fontWeight: "500",
    color: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
  },
  troubleMark: {
    flexShrink: 0,
    marginTop: "0.14em",
  },
  notice: {
    paddingInline: 16,
    paddingBlock: 14,
    borderRadius: 10,
  },
  noticeQuiet: {
    backgroundColor: { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
  },
  noticeWrong: {
    backgroundColor: { default: "#fdf1f0", "@media (prefers-color-scheme: dark)": "#2d1718" },
  },
  noticeTitle: {
    fontWeight: "600",
  },
  troubleList: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    marginBottom: -8,
  },
  troubleLink: {
    minHeight: 44,
    paddingInline: 0,
    paddingBlock: 6,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "1rem",
    textAlign: "start",
    textDecorationLine: "underline",
    textUnderlineOffset: "0.2em",
    textDecorationThickness: 1,
    color: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
  },

  button: {
    boxSizing: "border-box",
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
    width: { default: "100%", "@media (min-width: 700px)": "auto" },
    minWidth: { default: 0, "@media (min-width: 700px)": "11rem" },
    alignSelf: "flex-start",
    paddingInline: 24,
    paddingBlock: 12,
    borderWidth: 0,
    // Important, over the ring and corners a page gives every focused button.
    borderRadius: "12px !important",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "1.0625rem",
    fontWeight: "600",
    lineHeight: 1.3,
    outlineWidth: "0 !important",
    boxShadow: {
      default: "none",
      ":focus-visible": {
        default: "0 0 0 2px #ffffff, 0 0 0 4px #0a66d8",
        "@media (prefers-color-scheme: dark)": "0 0 0 2px #0e0e10, 0 0 0 4px #4c9bff",
      },
    },
  },
  sendButton: {
    color: "#ffffff",
    backgroundColor: { default: "#0a66d8", ":hover": "#0959bd", ":active": "#084da3" },
  },
  sendOff: {
    opacity: 0.45,
    cursor: "default",
  },
  sendingText: {
    opacity: 0,
  },
  sendingMark: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  quietButton: {
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    backgroundColor: {
      default: "#ececf0",
      "@media (prefers-color-scheme: dark)": "#26262b",
      ":hover": { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#2c2c31" },
    },
  },

  sent: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    rowGap: "1.25rem",
    outlineStyle: "none",
  },
  sentMark: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "3rem",
    height: "3rem",
    borderRadius: "50%",
    backgroundColor: { default: "#dcf5e3", "@media (prefers-color-scheme: dark)": "#16341f" },
    color: { default: "#1f7a2c", "@media (prefers-color-scheme: dark)": "#7ee08a" },
  },
  sentText: {
    fontSize: "1.1875rem",
  },

  unseen: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  },
});
