// A form as a platform draws it with its own grouped form (SwiftUI's on the
// iPhone and the Mac): what's on screen, as plain data, and what can be done
// in it, as actions. Everything about filling it in is here once, so each
// platform's drawing (TableForm.ios.tsx, and the Mac's TableFormView.swift
// through table-mac-controls) only draws: what each question is answered
// with and when what's wrong is said are formFill's, the words are
// formWords', whether an answer is right is `check`'s, and where an entry
// goes is the host's `onSubmit`. The web's TableForm.tsx draws with the
// browser's own controls and keeps its own.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormDefinition, FormField, ProfileService } from "@workspace.sh/table-core";

import { useDisplaySettings } from "./DisplaySettings";
import {
  CONSENT,
  DURATION_UNITS,
  EMPTY_FORM,
  cannotSend,
  draftsChanged,
  durationDraft,
  durationParts,
  entryValues,
  firstTyped,
  initialDrafts,
  formControl,
  formInputHints,
  formReduce,
  askedForm,
  formStops,
  formTroubles,
  monthDraft,
  monthParts,
  namedServices,
  nextStop,
  profileDraft,
  profileParts,
  requiredNote,
  roomLeft,
  roomSaid,
  sentAs,
  tidyAddress,
  troublesSaid,
  type FormAnswer,
  type FormCheck,
  type FormDraft,
  type FormEvent,
  type FormState,
  formPieces,
  TOP,
} from "./formFill";
import { formProgress, formSteps, LAST_STEP, START_STEP, stepAt, stepCount, stepOf, stepStops, stepTroubles } from "./formSteps";
import { formInformation, INFORMATION, type AnswerFactsOf, type InformationRow } from "./formInformation";
import { FORM_WORDS, formFormat, formRuns, monthNames, plainParagraphs, sendLabel, troubleWords, type DurationUnit, type FormRun, type FormWords } from "./formWords";

export type { FormAnswer, FormCheck, FormWords };

/** What a form view is given, on every platform (TableForm.tsx's props). */
export interface TableFormProps {
  form: FormDefinition;
  /** Everything wrong with an entry: table-core's `checkEntry`, over this form. Asked as it's filled in, and before it's sent. */
  check: FormCheck;
  /** Send an entry `check` found nothing wrong with. Absent only in a preview that can't send. */
  onSubmit?: (values: Record<string, unknown>, given: { consent: boolean }) => Promise<FormAnswer>;
  /** The web's: draws the form's markdown. A native form draws it with the system's own inline markdown, a paragraph at a time. */
  renderMarkdown?: (markdown: string) => unknown;
  closed?: boolean;
  alreadySent?: boolean;
  /** Shown to someone with the table open, said to be the form and not the table. */
  preview?: boolean;
  words?: Partial<FormWords>;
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
  /** A row of its own above the form, in the form's style: its answers, which it opens. */
  lead?: FormLead;
  /** How much of its top is behind the page's own see-through bar, which the line across it goes under. iOS. */
  under?: number;
  /** What else can be done, under the questions: each a row that does it. */
  tail?: FormAction[];
  /** Where the answers go and what the person can do about them, as the host knows it (formInformation.ts). Absent: nothing is claimed. */
  facts?: AnswerFactsOf;
  /** Opens an address the person pressed (https, mailto or tel): the platform's own way, given by its drawing. */
  onOpen?: (address: string) => void;
}

/** One thing to do, under a form's questions. */
export interface FormAction {
  label: string;
  destructive?: boolean;
  onPress: () => void;
}

/** A row above a form: a name, a value, and what opening it does. Without `onPress` it only says. */
export interface FormLead {
  label: string;
  value: string;
  onPress?: () => void;
}

/** What a sheet around a form asks of it. */
export interface FormHandle {
  send: () => void;
  /** What's filled in now, sent or not: as sending it would say it, unchecked. */
  values: () => Record<string, unknown>;
}

/** The keyboard a text answer asks for, by the names SwiftUI's UIKit and AppKit share. */
/** `signed`: a number that may be negative, so the keyboard has a minus. */
export type PictureKeyboard = "default" | "email" | "url" | "phone" | "integer" | "decimal" | "signed";

/** What iOS and macOS call the content a text field holds, for autofill (never a password, a code or a card). */
export type PictureContent =
  | "name"
  | "givenName"
  | "middleName"
  | "familyName"
  | "nickname"
  | "namePrefix"
  | "nameSuffix"
  | "organizationName"
  | "jobTitle"
  | "fullStreetAddress"
  | "streetAddressLine1"
  | "streetAddressLine2"
  | "addressCity"
  | "addressState"
  | "postalCode"
  | "countryName"
  | "emailAddress"
  | "telephoneNumber"
  | "URL"
  | "username"
  | "birthdate";

export type PictureRow =
  /** Typed: one line, several, a number, or one item a line. `seed` is its text when it's first drawn; after that the field holds its own. */
  | {
      kind: "text";
      at: string;
      /** Changes when the field starts again (another entry): a new field, seeded afresh. */
      key: string;
      seed: string;
      placeholder: string;
      keyboard: PictureKeyboard;
      capitalize: "never" | "sentences" | "words";
      autocorrect: boolean;
      content?: PictureContent;
      several: boolean;
      maxLength?: number;
      /** What Return does: on to the next question, or send. Absent where Return is a new line. */
      returns?: "next" | "send";
      /** Where typing starts as the form opens. */
      autoFocus?: boolean;
      /** The part of a two-part answer it is (a month's year, a duration's amount): said to assistive technology. */
      label?: string;
    }
  /** On or off: a yes/no box, or the switch that gives a date. */
  | { kind: "toggle"; at: string; label: string; on: boolean; role: "answer" | "giveDate" }
  /** Every option a row of its own, the chosen ones ticked: one of them, or several. */
  | { kind: "options"; at: string; many: boolean; options: { value: string; label: string; on: boolean; /** What it looks like, as the form has it: choiceLook reads it. */ color?: string; icon?: string; image?: string }[]; clear?: string }
  /** One choice from a menu. `part` says which of a two-part answer it is. */
  | { kind: "menu"; at: string; label: string; value: string; options: { value: string; label: string; color?: string; icon?: string; image?: string }[]; part?: "month" | "unit" | "service" }
  /** The system's date picker, over a draft as the web's inputs write it (`2027-03-04`, `2027-03-04T19:30`, `19:30`). */
  | { kind: "date"; at: string; label: string; mode: "date" | "time" | "datetime"; draft: string; clear: string }
  /** Two controls side by side that make one answer (a month and its year, an amount and its unit, a service and the name on it). */
  | { kind: "pair"; at: string; parts: [PictureRow, PictureRow] }
  /**
   * Words in place of a control: a kind of answer that can't be given here; or, with `own`, a piece of the
   * form's own text, its paragraphs a blank line apart, with the places in the form its words link to.
   * `markdown` is the same with bold and italic, for a drawing that shows them.
   */
  | { kind: "note"; text: string; own?: true; markdown?: string; links?: PictureLink[] };

/** A place in the form that words link to, and what a control that goes there is called. */
export interface PictureLink {
  to: string;
  label: string;
}

export interface PictureSection {
  id: string;
  /** The question it asks: what `focus.at` and a problem name. */
  at: string;
  /** The question's words, with "(optional)" where it is. */
  header?: string;
  rows: PictureRow[];
  /** Under it: the question's help, how much room is left, and what's wrong with the answer. */
  help?: string;
  room?: { text: string; spoken: string; over: boolean };
  wrong?: string;
  /** What's typed, as it will be sent, where that isn't the same: a profile's address, a whole phone number. */
  sentAs?: string;
  /** Where a link brought the reader from, while this is what it brought them to. */
  back?: { label: string };
  /** A folded piece of text: only its title until it's opened. A drawing with no way to fold shows it all, under `header`. */
  fold?: { title: string; open: boolean };
}

export interface FormPicture {
  /** A row above everything else; it opens when `opens`. */
  lead?: { label: string; value: string; opens: boolean };
  /** Rows under the questions, each something to do. */
  tail?: { label: string; destructive: boolean }[];
  title: string;
  /** The description, a paragraph each, as markdown. Absent once sent, closed or already answered. */
  description?: string[];
  descriptionLinks?: PictureLink[];
  /** Under the description, plain text: who is asking, why, and which personal details it asks for; and the way to the rest (`information`). */
  start?: { lines: InformationRow[]; link?: PictureLink };
  /** In a preview: what it is and what sending does. */
  preview?: string;
  /** Said in place of the questions: closed, already answered, nothing to ask. */
  message?: string;
  /** Said above the questions: what's required, or why it can't be sent. */
  note?: string;
  sections: PictureSection[];
  consent?: { paragraphs: string[]; on: boolean; wrong?: string; links?: PictureLink[] };
  /** What someone is told of who is asking and of their answers, folded, just above Send. Plain text, never markdown: it's someone else's. */
  information?: {
    at: string;
    title: string;
    /** What's inside, under its title. */
    inside: string;
    /** Its own row isn't on this step: only what opens it from the start is. */
    away?: true;
    open: boolean; groups: { title: string; note?: string; rows: InformationRow[] }[]; back?: { label: string } };
  send?: {
    label: string;
    sending: boolean;
    enabled: boolean;
    /** How many answers are wrong, after Send was tried. Each says so itself, and Send goes to the first. */
    summary?: string;
    /** Why it wasn't sent. */
    failure?: string;
    /** Why it can't be sent from here at all (the table can only be viewed here). */
    why?: string;
  };
  /** Once sent: the form's confirmation, and sending another if one may. */
  sent?: { paragraphs: string[]; note?: string; another?: string };
  /** How far along it is, from 0 to 1, while it's being filled in. */
  progress?: number;
  /**
   * Where this is one step of a form shown a step at a time (formSteps.ts): the picture is of that step alone. Only
   * for a drawing that asks for steps (`useFormPicture`'s `paged`); any other is given the whole form.
   */
  step?: {
    /** Changes with the step: what's drawn is new, from its top. */
    id: string;
    /** "Question 4 of 9", on a page of questions. */
    count?: string;
    /** The last step's own heading. */
    title?: string;
    text?: string;
    /** The way on, absent on the last step, which has Send. */
    next?: string;
    back?: string;
  };
  /** A question to put the cursor in, asked for afresh each time `focus.n` changes. */
  focus?: { at: string; n: number };
}

/** What's done in a native form, from its drawing. */
export type PictureAction =
  | { type: "text"; at: string; text: string }
  /** A month's year, a duration's amount or a profile's name, typed. */
  | { type: "part"; at: string; text: string }
  | { type: "toggle"; at: string; on: boolean }
  | { type: "choose"; at: string; value: string }
  | { type: "menu"; at: string; value: string; part?: "month" | "unit" | "service" }
  | { type: "date"; at: string; draft: string }
  | { type: "clear"; at: string }
  | { type: "focus"; at: string; focused: boolean }
  | { type: "return"; at: string }
  | { type: "consent"; on: boolean }
  | { type: "send" }
  /** On to the next step, or back to the one before. */
  | { type: "next" }
  | { type: "previous" }
  | { type: "goTo"; at: string }
  /** A link within the form: its section is opened and brought into view. */
  | { type: "within"; to: string; from: string }
  /** Back to where the last link followed was. */
  | { type: "back" }
  /** A folded section's title pressed. */
  | { type: "fold"; to: string }
  /** A contact or a link pressed, by its address. */
  | { type: "open"; address: string }
  | { type: "another" }
  | { type: "lead" }
  /** The `n`th row of the tail pressed. */
  | { type: "tail"; n: number };

/** As on the web: what's wrong with a question is said a moment after it's left, so a press that follows lands where it was aimed. */
const LEAVE_MS = 200;

/** A choice's look as the form has it, for each platform to read (choiceLook). */
const looksOf = ({ color, icon, image }: FormField["choices"][number]) => ({ ...(color ? { color } : {}), ...(icon ? { icon } : {}), ...(image ? { image } : {}) });

const two = (n: number) => String(n).padStart(2, "0");

/** Now, as a draft of a date question, in local time. */
export function draftNow(mode: "date" | "time" | "datetime", d: Date = new Date()): string {
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return mode === "date" ? day : mode === "time" ? time : `${day}T${time}`;
}

/** What a form being filled in says now (FormHandle.values). */
export const valuesNow = ({ state, context }: { state: FormState; context: { form: FormDefinition; locale?: string } }): Record<string, unknown> =>
  entryValues(askedForm(context.form, state.drafts, context.locale), state.drafts, context.locale);

/** A form, filled in on a native platform: its picture and what to do with an action. */
export function useFormPicture({ form, check, onSubmit, closed = false, alreadySent = false, preview = false, words: given, locale: asked, initial, bare = false, autoFocus = false, handle, onTyped, lead, tail, facts, onOpen, paged: draws = false }: TableFormProps & { /** It draws a form a step at a time, where the form says so, and what the form says of itself in a sheet over it. */ paged?: boolean }): { picture: FormPicture; act: (action: PictureAction) => void } {
  const words = useMemo(() => ({ ...FORM_WORDS, ...given }), [given]);
  const settings = useDisplaySettings().locale;
  const locale = asked ?? settings;
  const context = { form, check, ...(locale ? { locale } : {}) };

  const [start] = useState(() => initialDrafts(form, initial));
  const [state, setState] = useState<FormState>(() => ({ ...EMPTY_FORM, drafts: start }));
  // Native text fields hold their own text, seeded once: another entry is a new set of them.
  const [round, setRound] = useState(0);
  const [focus, setFocus] = useState<{ at: string; n: number } | undefined>(() => {
    const at = autoFocus ? firstTyped(form) : undefined;
    return at === undefined ? undefined : { at, n: 1 };
  });
  const [tries, setTries] = useState(0);
  // The folded sections that have been opened.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  // The links followed and not yet gone back from, the last one last.
  const [trail, setTrail] = useState<readonly { from: string; to: string }[]>([]);
  const latest = useRef({ state, context, onSubmit });
  latest.current.context = context;
  latest.current.onSubmit = closed ? undefined : onSubmit;

  const typedRef = useRef(onTyped);
  typedRef.current = onTyped;
  const tell = useCallback((event: FormEvent): FormState => {
    const next = formReduce(latest.current.state, event, latest.current.context);
    latest.current.state = next;
    setState(next);
    if (event.type === "answer") typedRef.current?.(draftsChanged(start, next.drafts));
    return next;
  }, [start]);
  // ---- Steps (formSteps.ts) ----
  const paged = draws && !bare;
  const [step, setStep] = useState({ id: START_STEP, at: 0 });
  const stepNow = useRef(step);
  const stepsNow = useCallback(() => {
    const { state: now, context: c } = latest.current;
    return paged ? formSteps(c.form, formPieces(c.form, askedForm(c.form, now.drafts, c.locale), now.drafts, c.locale)) : null;
  }, [paged]);
  const showStep = useCallback(
    (id: string) => {
      const all = stepsNow();
      if (!all) return;
      const at = stepAt(all, id, stepNow.current.at);
      stepNow.current = { id: all[at]!.id, at };
      setStep(stepNow.current);
    },
    [stepsNow],
  );
  const goTo = useCallback(
    (at: string) => {
      const all = stepsNow();
      if (all && stepOf(all, at) !== stepNow.current.id) showStep(stepOf(all, at));
      setFocus((was) => ({ at, n: (was?.n ?? 0) + 1 }));
    },
    [stepsNow, showStep],
  );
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
    // The one thing typed on it has the keyboard, as it had on the step before.
    const asks = on.pieces.flatMap((p) => (p.kind === "question" ? [p.field] : []));
    if (asks.length === 1 && ["line", "lines", "number"].includes(formControl(asks[0]!))) goTo(asks[0]!.name);
  }, [stepsNow, showStep, tell, goTo]);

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
        tell({ type: "leave", at });
      }, LEAVE_MS),
    );
  };
  useEffect(() => {
    const timers = leaving.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  const send = useCallback(() => {
    const { context: now, onSubmit: submit } = latest.current;
    if (!submit || latest.current.state.phase !== "filling" || latest.current.state.failed?.code === "entry.closed") return;
    leaving.current.forEach(clearTimeout);
    leaving.current.clear();
    setTries((n) => n + 1);
    for (const at of formStops(askedForm(now.form, latest.current.state.drafts, now.locale))) if (latest.current.state.unfinished[at]) tell({ type: "leave", at });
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

  const trailRef = useRef(trail);
  trailRef.current = trail;
  const leadRef = useRef(lead);
  leadRef.current = lead;
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const tailRef = useRef(tail);
  tailRef.current = tail;

  const act = useCallback(
    (a: PictureAction) => {
      const field = () => latest.current.context.form.fields.find((f) => f.name === ("at" in a ? a.at : ""));
      const draft = () => ("at" in a ? latest.current.state.drafts[a.at] : undefined);
      const answer = (at: string, value: FormDraft | undefined) => tell({ type: "answer", at, draft: value });
      switch (a.type) {
        case "text":
          return void answer(a.at, a.text);
        case "part": {
          const f = field();
          if (!f) return;
          if (formControl(f) === "duration") answer(a.at, durationDraft(a.text, durationParts(f, draft()).unit));
          else if (formControl(f) === "profile") answer(a.at, profileDraft(profileParts(f, draft()).service, a.text));
          else answer(a.at, monthDraft(a.text, monthParts(draft()).month));
          return;
        }
        case "menu": {
          const f = field();
          if (!f) return;
          if (a.part === "unit") answer(a.at, durationDraft(durationParts(f, draft()).amount, a.value as DurationUnit));
          else if (a.part === "service") answer(a.at, profileDraft(a.value as ProfileService | "", profileParts(f, draft()).typed));
          else if (a.part === "month") answer(a.at, monthDraft(monthParts(draft()).year, a.value));
          else answer(a.at, a.value === "" ? undefined : a.value);
          return;
        }
        case "toggle": {
          const f = field();
          if (!f) return;
          const kind = formControl(f);
          if (kind === "date" || kind === "time" || kind === "datetime") answer(a.at, a.on ? draftNow(kind) : undefined);
          else answer(a.at, a.on);
          return;
        }
        case "choose": {
          const f = field();
          if (!f) return;
          if (formControl(f) === "many") {
            const was = Array.isArray(draft()) ? (draft() as readonly string[]) : [];
            answer(a.at, was.includes(a.value) ? was.filter((v) => v !== a.value) : [...was, a.value]);
          } else answer(a.at, a.value);
          return;
        }
        case "date":
          return void answer(a.at, a.draft);
        case "clear":
          return void answer(a.at, undefined);
        case "focus":
          return a.focused ? stay(a.at) : leave(a.at);
        case "return": {
          const asked = askedForm(latest.current.context.form, latest.current.state.drafts, latest.current.context.locale);
          const all = stepsNow();
          const now = all?.[stepAt(all, stepNow.current.id, stepNow.current.at)];
          const stops = now && stepStops(asked, now);
          const after = stops ? (stops[stops.indexOf(a.at) + 1] ?? null) : nextStop(asked, a.at);
          if (after !== null) goTo(after);
          else if (now && now.id !== LAST_STEP) next();
          else if (!cannotSend(latest.current.context.form)) send();
          return;
        }
        case "consent":
          return void tell({ type: "consent", agreed: a.on });
        case "send":
          return send();
        case "next":
          return next();
        case "previous": {
          const all = stepsNow();
          const to = all?.[stepAt(all, stepNow.current.id, stepNow.current.at) - 1];
          if (!to) return;
          setFocus(undefined);
          showStep(to.id);
          return;
        }
        case "goTo":
          return goTo(a.at);
        case "within":
          if (paged && a.to === INFORMATION) return setOpened((was) => new Set(was).add(INFORMATION));
          setOpened((was) => new Set(was).add(a.to));
          setTrail((was) => [...was, { from: a.from, to: a.to }]);
          return goTo(`#${a.to}`);
        case "back": {
          const last = trailRef.current.at(-1);
          if (!last) return;
          setTrail((was) => was.slice(0, -1));
          return goTo(last.from);
        }
        case "fold":
          return setOpened((was) => {
            const next = new Set(was);
            if (!next.delete(a.to)) next.add(a.to);
            return next;
          });
        case "open":
          return openRef.current?.(a.address);
        case "lead":
          return leadRef.current?.onPress?.();
        case "tail":
          return tailRef.current?.[a.n]?.onPress();
        case "another":
          tell({ type: "another" });
          setRound((n) => n + 1);
          setTries(0);
          showStep(START_STEP);
          return;
      }
    },
    // stay and leave only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tell, goTo, send, next, showStep, stepsNow, paged],
  );

  const picture = formPictureOf({ form, state, check, words, locale, round, tries, closed, alreadySent, preview, bare, opened, trail, canSubmit: onSubmit !== undefined, facts, ...(paged ? { step } : {}), ...(focus ? { focus } : {}) });
  if (autoFocus) markFocus(picture, firstTyped(form));
  // A field on a step just gone to takes the keyboard as it's made: it isn't there yet to be given it.
  if (paged && focus) markFocus(picture, focus.at);
  if (tail?.length) picture.tail = tail.map((t) => ({ label: t.label, destructive: t.destructive === true }));
  if (lead) picture.lead = { label: lead.label, value: lead.value, opens: !!lead.onPress };
  return { picture: bare ? questionsOnly(picture) : picture, act };
}

/** A form's questions alone: a sheet around it has the title and the buttons. */
export function questionsOnly(picture: FormPicture): FormPicture {
  const { description: _d, descriptionLinks: _l, start: _s, information: _i, preview: _p, note: _n, send, ...rest } = picture;
  // Why it couldn't be added is still said.
  const why = send?.summary ?? send?.failure;
  return { ...rest, title: "", ...(why ? { note: why } : {}) };
}

/** The text field a form opens in, marked so its drawing gives it the keyboard as it's made. */
function markFocus(picture: FormPicture, at: string | undefined): void {
  const row = picture.sections.find((s) => s.at === at)?.rows[0];
  if (row?.kind === "text") row.autoFocus = true;
}

/** What a form shows, given how far it's been filled in: the picture a platform draws. */
export function formPictureOf({
  form,
  state,
  check,
  words: given,
  locale,
  round = 0,
  tries = 0,
  closed = false,
  alreadySent = false,
  preview = false,
  bare = false,
  opened = new Set(),
  trail = [],
  canSubmit,
  facts,
  focus,
  step: at,
}: {
  form: FormDefinition;
  state: FormState;
  check: FormCheck;
  words: FormWords;
  locale?: string | undefined;
  /** How many entries have been started here: each a new set of text fields. */
  round?: number;
  /** How many times Send was pressed: what's wrong is listed once it has been. */
  tries?: number;
  closed?: boolean;
  alreadySent?: boolean;
  preview?: boolean;
  /** A sheet for adding a row: required questions are marked, not optional ones. */
  bare?: boolean;
  /** The folded sections that are open. */
  opened?: ReadonlySet<string>;
  /** The links followed and not yet gone back from. */
  trail?: readonly { from: string; to: string }[];
  /** There's somewhere to send it (a preview may have nowhere). */
  canSubmit: boolean;
  facts?: AnswerFactsOf | undefined;
  focus?: { at: string; n: number };
  /** The step it's at, for a drawing that shows a form a step at a time. */
  step?: { id: string; at: number };
}): FormPicture {
  // Agreeing is a switch on the platforms that draw this picture.
  const words = { ...given, consent: given.consentSwitch };
  const context = { form, check, ...(locale ? { locale } : {}) };
  const format = formFormat(locale);
  const blocked = cannotSend(form);
  const onSubmit = canSubmit ? true : undefined;
  const fieldOf = (at: string) => form.fields.find((f) => f.name === at);
  const said = troublesSaid(state, formTroubles(state, context));
  const wordsFor = (at: string): string | undefined => {
    const trouble = said.find((t) => t.at === at);
    return trouble && troubleWords(trouble, fieldOf(at), words, format);
  };
  const sending = state.phase === "sending";
  const closedSince = closed || state.failed?.code === "entry.closed";
  const failure = closedSince ? words.closedSince : state.failed ? (state.failed.message ?? words.notSent) : null;
  // What's drawn: questions come and go as the answers they depend on change.
  const shown = askedForm(form, state.drafts, locale);
  const note = requiredNote(shown);
  const begun = Object.keys(state.drafts).length > 0;
  const canSend = onSubmit !== undefined && !closedSince;

  const picture: FormPicture = { title: form.title, sections: [], ...(focus ? { focus } : {}) };
  if (preview) picture.preview = `${words.preview}. ${onSubmit ? words.previewAdds : words.previewLooks}`;
  // The questions and, but for a sheet of questions alone, the text among them.
  const pieces = formPieces(form, shown, state.drafts, locale).filter((p) => !bare || p.kind === "question");
  const steps = at && !bare ? formSteps(form, pieces) : null;
  const stepIndex = steps ? stepAt(steps, at!.id, at!.at) : 0;
  const here = steps?.[stepIndex];
  const onStart = !here || here.id === START_STEP;
  const onLast = !here || here.id === LAST_STEP;
  const places = new Map(pieces.flatMap((p) => (p.kind === "section" ? [[p.section.id, p.section.title] as const] : [])));
  /** The places `paragraphs` link to that are there to go to, each once. */
  const linksIn = (paragraphs: FormRun[][]): { links?: PictureLink[] } => {
    const found = new Map<string, PictureLink>();
    for (const run of paragraphs.flat()) if (run.to !== undefined && places.has(run.to) && !found.has(run.to)) found.set(run.to, { to: run.to, label: places.get(run.to) || run.words });
    return found.size > 0 ? { links: [...found.values()] } : {};
  };
  const worded = (runs: FormRun[]) => runs.map((run) => run.words).join("");
  /** What the way back says: `from` is the heading, the box agreed to, or a section. */
  const backTo = (from: string) => {
    if (from === TOP) return words.backToStart;
    if (from === CONSENT) return words.backToConsent;
    const title = places.get(from.slice(1));
    return title ? words.backTo(title) : words.back;
  };
  if (state.phase !== "sent" && !(closed && !begun) && !alreadySent && onStart && form.description) {
    const paragraphs = formRuns(form.description);
    picture.description = paragraphs.map(worded);
    const { links } = linksIn(paragraphs);
    if (links) picture.descriptionLinks = links;
  }
  const told = formInformation(form, { words, format, facts, preview });
  if (told.groups.length > 0) {
    const came = trail.at(-1);
    const row = onLast || state.phase === "sent" || (closed && !begun) || alreadySent;
    picture.information = { ...(row ? {} : { away: true }), inside: told.inside, at: `#${INFORMATION}`, title: told.title, open: opened.has(INFORMATION), groups: told.groups, ...(came?.to === INFORMATION ? { back: { label: backTo(came.from) } } : {}) };
  }
  if (state.phase !== "sent" && !(closed && !begun) && !alreadySent && onStart && (told.start.length > 0 || told.groups.length > 0)) {
    picture.start = { lines: told.start, ...(told.groups.length > 0 ? { link: { to: INFORMATION, label: told.more } } : {}) };
  }

  if (state.phase === "sent") {
    picture.sent = { paragraphs: plainParagraphs(form.confirmation?.trim() ? form.confirmation : words.confirmation), ...(state.sentNote ? { note: state.sentNote } : {}) };
    if (form.max_per_person !== 1 && !alreadySent && !closed) picture.sent.another = words.sendAnother;
  } else if ((closed && !begun) || alreadySent || form.fields.length === 0) {
    picture.message = closed && !begun ? words.closed : alreadySent ? words.alreadySent : words.noFields;
  } else {
    if (here && steps) {
      const count = stepCount(steps, stepIndex);
      if (!onStart) picture.title = "";
      picture.step = {
        id: here.id,
        ...(count ? { count: words.steps[form.pages === "sections" ? "section" : "question"](count.n, count.of) } : {}),
        ...(onLast ? { title: words.steps.last, text: words.steps.lastNote } : { next: onStart ? words.steps.start : words.steps.next }),
        ...(onStart ? {} : { back: words.steps.back }),
      };
    }
    if (blocked && onStart) picture.note = words.cannotSend;
    else if (onStart && note) picture.note = note === "all" ? words.answerAll : words.skipOptional;
    if (steps || shown.fields.length > 2) picture.progress = formProgress(shown, state.drafts, steps, stepIndex);
    const stops = here ? stepStops(shown, here) : null;
    picture.sections = (here ? here.pieces : pieces).map((piece) => {
      if (piece.kind === "question") return question(piece.field, state.drafts[piece.field.name], wordsFor(piece.field.name), words, locale, round, state.typing[piece.field.name] === true, here ? onLast && stops!.at(-1) === piece.field.name : nextStop(shown, piece.field.name) === null, bare);
      const { id, title, text, folded } = piece.section;
      // The whole of it is one block: its paragraphs a blank line apart, and the places it links to after it.
      const paragraphs = formRuns(text ?? "");
      const marked = formRuns(text ?? "", { emphasis: true }).map(worded).join("\n\n");
      const plain = paragraphs.map(worded).join("\n\n");
      const rows: PictureRow[] = plain ? [{ kind: "note", text: plain, own: true, ...(marked !== plain ? { markdown: marked } : {}), ...linksIn(paragraphs) }] : [];
      // Where a link brought the reader here from, to go back to.
      const came = trail.at(-1);
      const back = came?.to === id ? { back: { label: backTo(came.from) } } : {};
      // Without a title there is nothing to open it by.
      const fold = folded === true && title ? { fold: { title, open: opened.has(id) } } : {};
      return { id: `#${id}`, at: `#${id}`, ...(title ? { header: title } : {}), rows, ...fold, ...back };
    });
    // Beside the box, the consent's own words: what they link to is read in the form. A sheet of questions
    // alone draws no text, so it has the whole of it.
    const consent = bare ? form.consent : (form.consent_words ?? form.consent);
    if (consent && onLast) {
      const wrong = wordsFor(CONSENT);
      const paragraphs = formRuns(consent);
      picture.consent = { paragraphs: paragraphs.map(worded), on: state.consent, ...(wrong ? { wrong } : {}), ...linksIn(paragraphs) };
    }
    if (!blocked && onLast) {
      const summary = said.length > 0 && tries > 0 ? words.summary(said.length) : undefined;
      picture.send = {
        label: sending ? words.sending : sendLabel(form, words),
        sending,
        enabled: canSend && !sending,
        ...(summary ? { summary } : {}),
        ...(!summary && failure ? { failure } : {}),
        ...(onSubmit === undefined && !closedSince ? { why: words.viewOnly } : {}),
      };
    }
  }
  return picture;
}

function question(field: FormField, draft: FormDraft | undefined, trouble: string | undefined, words: FormWords, locale: string | undefined, round: number, typing: boolean, last: boolean, bare: boolean): PictureSection {
  const at = field.name;
  const kind = formControl(field);
  const typed = typeof draft === "string" ? draft : "";
  const hint = kind === "datetime" ? words.localTime : kind === "list" ? words.onePerLine : field.profiles && !field.help ? words.profileHint(field) : undefined;
  const room = kind === "line" || kind === "lines" ? roomLeft(field, draft) : null;
  const help = [field.help, hint].filter(Boolean).join(" ");
  const section: PictureSection = {
    id: field.id || at,
    at,
    header: questionHeading(field, words, bare),
    rows: [],
    ...(help ? { help } : {}),
    ...(room !== null ? { room: roomSaid(field, room, words) } : {}),
    ...(trouble ? { wrong: trouble } : {}),
  };
  // Not while it's typed, when it would change under each letter.
  const sent = typing || trouble ? null : sentAs(field, draft, locale);
  if (sent !== null) section.sentAs = words.sentAs(sent);
  const key = `${round}:${field.id || at}`;
  const returns = last ? ("send" as const) : ("next" as const);

  if (kind === "unsupported") {
    section.rows.push({ kind: "note", text: `${words.unsupported[field.unsupported ?? "type"]}${field.required ? "" : ` ${words.withoutIt}`}` });
  } else if (kind === "checkbox") {
    // The switch says what it is: no heading over it saying it again.
    delete section.header;
    section.rows.push({ kind: "toggle", at, label: field.label, on: draft === true, role: "answer" });
  } else if (kind === "one" || kind === "yesNo" || kind === "many") {
    const many = kind === "many";
    const options: FormField["choices"] = kind === "yesNo" ? [{ value: "yes", label: words.yes }, { value: "no", label: words.no }] : field.choices;
    const chosen: readonly string[] = many ? (Array.isArray(draft) ? (draft as readonly string[]) : []) : typed === "" ? [] : [typed];
    section.rows.push({
      kind: "options",
      at,
      many,
      options: options.map((o) => ({ value: o.value, label: o.label, on: chosen.includes(o.value), ...looksOf(o) })),
      ...(!many && !field.required && chosen.length > 0 ? { clear: words.clearAnswer } : {}),
    });
  } else if (kind === "pick") {
    section.rows.push({ kind: "menu", at, label: field.label, value: typed, options: [{ value: "", label: words.chooseOne }, ...field.choices.map((o) => ({ value: o.value, label: o.label, ...looksOf(o) }))] });
  } else if (kind === "date" || kind === "time" || kind === "datetime") {
    // Nothing yet: a switch that gives one. Filled in: the date itself, and a way to take it away.
    if (typed === "") section.rows.push({ kind: "toggle", at, label: words.giveDate[kind], on: false, role: "giveDate" });
    else section.rows.push({ kind: "date", at, label: field.label, mode: kind, draft: typed, clear: words.clearDate });
  } else if (kind === "month" || kind === "duration") {
    const amount: PictureRow = {
      kind: "text",
      at,
      key,
      seed: kind === "duration" ? durationParts(field, draft).amount : monthParts(draft).year,
      placeholder: kind === "duration" ? words.amount : words.year,
      label: kind === "duration" ? words.amount : words.year,
      keyboard: kind === "duration" ? "decimal" : "integer",
      capitalize: "never",
      autocorrect: false,
      several: false,
      returns,
    };
    const list: PictureRow =
      kind === "duration"
        ? { kind: "menu", at, part: "unit", label: words.unit, value: durationParts(field, draft).unit, options: DURATION_UNITS.map((u) => ({ value: u, label: words.units[u] })) }
        : { kind: "menu", at, part: "month", label: words.month, value: monthParts(draft).month, options: [{ value: "", label: words.month }, ...monthNames(locale).map((label, i) => ({ value: two(i + 1), label }))] };
    section.rows.push({ kind: "pair", at, parts: kind === "duration" ? [amount, list] : [list, amount] });
  } else if (kind === "profile") {
    const { service, typed: name } = profileParts(field, draft);
    const services = [...namedServices(field), ...(field.profiles!.includes("other") ? (["other"] as const) : [])];
    section.rows.push({
      kind: "pair",
      at,
      parts: [
        { kind: "menu", at, part: "service", label: words.service, value: service, options: [{ value: "", label: words.chooseService }, ...services.map((s) => ({ value: s, label: words.services[s] }))] },
        { kind: "text", at, key, seed: name, placeholder: field.label, label: field.label, keyboard: "default", capitalize: "never", autocorrect: false, several: false, returns },
      ],
    });
  } else {
    const hints = formInputHints(field);
    const several = kind === "lines" || kind === "list";
    const content = contentOf(hints.autocomplete);
    section.rows.push({
      kind: "text",
      at,
      key,
      seed: typed,
      placeholder: field.label,
      keyboard: keyboardOf(hints.autocomplete, hints.kind),
      capitalize: hints.autocapitalize === "none" ? "never" : hints.autocapitalize,
      autocorrect: hints.autocorrect,
      several,
      ...(content ? { content } : {}),
      ...(field.constraints.maxLength !== undefined && field.format !== "phone" && !field.profiles ? { maxLength: field.constraints.maxLength } : {}),
      ...(several ? {} : { returns }),
    });
  }
  return section;
}

/** A question's words, saying which kind it is where that's the less usual one. */
function questionHeading(field: FormField, words: FormWords, bare: boolean): string {
  if (bare) return field.required ? `${field.label} ${words.needed}` : field.label;
  return field.required ? field.label : `${field.label} ${words.optional}`;
}

function keyboardOf(autocomplete: string | undefined, kind: string): PictureKeyboard {
  if (autocomplete === "email") return "email";
  if (autocomplete === "url") return "url";
  if (autocomplete !== undefined && /^tel/.test(autocomplete)) return "phone";
  if (kind === "integer") return "integer";
  if (kind === "decimal") return "decimal";
  if (kind === "signed-decimal") return "signed";
  if (kind === "phone") return "phone";
  if (kind === "email") return "email";
  if (kind === "url") return "url";
  return "default";
}

/** HTML's autofill names as Apple's content types, for the ones a form may ask (never a password, a code or a card). */
const CONTENT: Record<string, PictureContent> = {
  name: "name",
  "given-name": "givenName",
  "additional-name": "middleName",
  "family-name": "familyName",
  nickname: "nickname",
  "honorific-prefix": "namePrefix",
  "honorific-suffix": "nameSuffix",
  organization: "organizationName",
  "organization-title": "jobTitle",
  "street-address": "fullStreetAddress",
  "address-line1": "streetAddressLine1",
  "address-line2": "streetAddressLine2",
  "address-level2": "addressCity",
  "address-level1": "addressState",
  "postal-code": "postalCode",
  "country-name": "countryName",
  email: "emailAddress",
  tel: "telephoneNumber",
  url: "URL",
  username: "username",
  bday: "birthdate",
};

function contentOf(autocomplete: string | undefined): PictureContent | undefined {
  return autocomplete === undefined ? undefined : CONTENT[autocomplete];
}
