// iOS: a form view drawn as the system's own grouped form (SwiftUI's Form,
// from @expo/ui), the way Settings and Contacts ask for things. Each question
// is a section: its words above, its control in the row, its help and what's
// wrong with it below. Everything else is the web's (TableForm.tsx): what
// each question is answered with and when what's wrong is said (formFill),
// the words (formWords), whether an answer is right (`check`) and where an
// entry goes (`onSubmit`). Only system colours are used, so it follows Light
// and Dark and the reader's text size by itself.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { Button, DatePicker, Form, HStack, Host, Image, Picker, Section, Spacer, Text, TextField, Toggle, VStack, useNativeState } from "@expo/ui/swift-ui";
import type { TextFieldRef } from "@expo/ui/swift-ui";
import {
  autocorrectionDisabled,
  disabled,
  font,
  foregroundStyle,
  keyboardType,
  labelsHidden,
  lineLimit,
  onSubmit as whenReturned,
  pickerStyle,
  submitLabel,
  tag,
  textContentType,
  textInputAutocapitalization,
} from "@expo/ui/swift-ui/modifiers";
import type { FormDefinition, FormField } from "@workspace.sh/table-core";

import { useDisplaySettings } from "./DisplaySettings";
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
  formReduce,
  formStops,
  formTroubles,
  monthDraft,
  monthParts,
  nextStop,
  requiredNote,
  roomLeft,
  tidyAddress,
  troublesSaid,
  type FormAnswer,
  type FormCheck,
  type FormDraft,
  type FormEvent,
  type FormInputHints,
  type FormState,
} from "./formFill";
import { FORM_WORDS, formFormat, monthNames, plainParagraphs, troubleWords, type DurationUnit, type FormWords } from "./formWords";

export type { FormAnswer, FormCheck, FormWords };

export interface TableFormProps {
  form: FormDefinition;
  check: FormCheck;
  onSubmit?: (values: Record<string, unknown>, given: { consent: boolean }) => Promise<FormAnswer>;
  /** Not used here: the form's markdown is drawn as SwiftUI's Text draws it, a paragraph at a time. */
  renderMarkdown?: (markdown: string) => ReactNode;
  closed?: boolean;
  alreadySent?: boolean;
  preview?: boolean;
  words?: Partial<FormWords>;
  locale?: string;
}

/** As on the web: what's wrong with a question is said a moment after it's left, so a press that follows lands where it was aimed. */
const LEAVE_MS = 200;

export function TableForm({ form, check, onSubmit, closed = false, alreadySent = false, preview = false, words: given, locale: asked }: TableFormProps) {
  const words = useMemo(() => ({ ...FORM_WORDS, ...given }), [given]);
  const settings = useDisplaySettings().locale;
  const locale = asked ?? settings;
  const format = useMemo(() => formFormat(locale), [locale]);
  const context = { form, check, ...(locale ? { locale } : {}) };

  const [state, setState] = useState<FormState>(EMPTY_FORM);
  // Native text fields hold their own text, seeded once: a new round (another entry) is a new set of them.
  const [round, setRound] = useState(0);
  const latest = useRef({ state, context, onSubmit });
  latest.current.context = context;
  latest.current.onSubmit = closed ? undefined : onSubmit;
  const tell = useCallback((event: FormEvent): FormState => {
    const next = formReduce(latest.current.state, event, latest.current.context);
    latest.current.state = next;
    setState(next);
    if (event.type === "another") setRound((n) => n + 1);
    return next;
  }, []);

  // ---- Focus ----
  const fields = useRef(new Map<string, TextFieldRef>());
  const goTo = useCallback((at: string) => void fields.current.get(at)?.focus(), []);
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
        if (field?.format === "uri" && typeof draft === "string" && tidyAddress(draft) !== draft) tell({ type: "answer", at, draft: tidyAddress(draft) });
        tell({ type: "leave", at });
      }, LEAVE_MS),
    );
  };
  useEffect(() => {
    const timers = leaving.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  // ---- Sending ----
  const [tries, setTries] = useState(0);
  const blocked = cannotSend(form);
  const send = useCallback(() => {
    const { context: now, onSubmit: submit } = latest.current;
    if (!submit || latest.current.state.phase !== "filling" || latest.current.state.failed?.code === "entry.closed") return;
    leaving.current.forEach(clearTimeout);
    leaving.current.clear();
    setTries((n) => n + 1);
    for (const at of formStops(now.form)) if (latest.current.state.unfinished[at]) tell({ type: "leave", at });
    const first = formTroubles(latest.current.state, now)[0];
    if (first) {
      tell({ type: "tried" });
      goTo(first.at);
      return;
    }
    const entry = latest.current.state;
    tell({ type: "sending" });
    Promise.resolve()
      .then(() => submit(entryValues(now.form, entry.drafts, now.locale), { consent: entry.consent }))
      .catch((): FormAnswer => ({ ok: false }))
      .then((answer) => {
        const after = tell({ type: "answered", answer });
        const at = formStops(latest.current.context.form).find((s) => after.said[s]);
        if (at) goTo(at);
      });
  }, [tell, goTo]);

  // ---- Drawing ----
  const fieldOf = (at: string) => form.fields.find((f) => f.name === at);
  const troubles = formTroubles(state, context);
  const said = troublesSaid(state, troubles);
  const wordsFor = (at: string): string | undefined => {
    const trouble = said.find((t) => t.at === at);
    return trouble && troubleWords(trouble, fieldOf(at), words, format);
  };
  const sending = state.phase === "sending";
  const closedSince = closed || state.failed?.code === "entry.closed";
  const failure = closedSince ? words.closedSince : state.failed ? (state.failed.message ?? words.notSent) : null;
  const note = requiredNote(form);
  const begun = Object.keys(state.drafts).length > 0;
  const canSend = onSubmit !== undefined && !closedSince;

  const heading = (
    <Section footer={preview ? <Text>{onSubmit ? words.previewAdds : words.previewLooks}</Text> : undefined}>
      <VStack alignment="leading" spacing={8}>
        <Text modifiers={[font({ textStyle: "title", weight: "bold" })]}>{form.title}</Text>
        {state.phase !== "sent" && !(closed && !begun) && !alreadySent && form.description ? <Paragraphs markdown={form.description} quiet /> : null}
      </VStack>
    </Section>
  );

  let body: ReactNode;
  if (state.phase === "sent") {
    body = (
      <Section>
        <HStack spacing={12} alignment="top">
          <Image systemName="checkmark.circle.fill" size={28} modifiers={[foregroundStyle("green")]} />
          <Paragraphs markdown={form.confirmation?.trim() ? form.confirmation : words.confirmation} />
        </HStack>
        {form.max_per_person !== 1 && !alreadySent && !closed ? <Button label={words.sendAnother} onPress={() => tell({ type: "another" })} /> : null}
      </Section>
    );
  } else if ((closed && !begun) || alreadySent || form.fields.length === 0) {
    body = (
      <Section>
        <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{closed && !begun ? words.closed : alreadySent ? words.alreadySent : words.noFields}</Text>
      </Section>
    );
  } else {
    const consentTrouble = wordsFor(CONSENT);
    const summary = said.length > 0 && tries > 0 ? words.summary(said.length) : null;
    body = (
      <>
        {blocked || note ? (
          <Section>
            <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{blocked ? words.cannotSend : note === "all" ? words.answerAll : words.skipOptional}</Text>
          </Section>
        ) : null}
        {form.fields.map((field) => (
          <Question
            key={`${round}:${field.id || field.name}`}
            field={field}
            draft={state.drafts[field.name]}
            trouble={wordsFor(field.name)}
            words={words}
            locale={locale}
            sending={sending}
            tell={tell}
            stay={stay}
            leave={leave}
            hold={(el) => (el ? fields.current.set(field.name, el) : fields.current.delete(field.name))}
            next={() => {
              const after = nextStop(form, field.name);
              if (after !== null) goTo(after);
              else if (!blocked) send();
            }}
            last={nextStop(form, field.name) === null}
          />
        ))}
        {form.consent ? (
          <Section footer={consentTrouble ? <Wrong text={consentTrouble} /> : undefined}>
            <Toggle isOn={state.consent} onIsOnChange={(agreed) => tell({ type: "consent", agreed })}>
              <Paragraphs markdown={form.consent} />
            </Toggle>
          </Section>
        ) : null}
        {blocked ? null : (
          <Section footer={summary ? <Wrong text={summary} /> : failure ? <Wrong text={failure} /> : undefined}>
            <Button onPress={send} modifiers={[disabled(sending || !canSend)]}>
              <HStack>
                <Text modifiers={[font({ weight: "semibold" })]}>{sending ? words.sending : words.send}</Text>
              </HStack>
            </Button>
            {summary
              ? said.map((t) => (
                  <Button key={t.at} label={t.at === CONSENT ? (plainParagraphs(form.consent ?? "")[0] ?? "") : (fieldOf(t.at)?.label ?? "")} onPress={() => goTo(t.at)} />
                ))
              : null}
          </Section>
        )}
      </>
    );
  }

  return (
    <Host style={styles.host}>
      <Form>
        {heading}
        {body}
      </Form>
    </Host>
  );
}

const styles = StyleSheet.create({ host: { flex: 1 } });

/** Markdown, a paragraph at a time, with SwiftUI's own inline markdown (bold, italics, links). */
function Paragraphs({ markdown, quiet = false }: { markdown: string; quiet?: boolean }) {
  return (
    <VStack alignment="leading" spacing={8}>
      {plainParagraphs(markdown).map((p, i) => (
        <Text key={i} markdownEnabled modifiers={quiet ? [foregroundStyle({ type: "hierarchical", style: "secondary" })] : []}>
          {p}
        </Text>
      ))}
    </VStack>
  );
}

function Wrong({ text }: { text: string }) {
  return (
    <HStack spacing={4} alignment="top">
      <Image systemName="exclamationmark.circle.fill" modifiers={[foregroundStyle("red")]} />
      <Text modifiers={[foregroundStyle("red")]}>{text}</Text>
    </HStack>
  );
}

interface QuestionProps {
  field: FormField;
  draft: FormDraft | undefined;
  trouble: string | undefined;
  words: FormWords;
  locale: string | undefined;
  sending: boolean;
  tell: (event: FormEvent) => unknown;
  stay: (at: string) => void;
  leave: (at: string) => void;
  hold: (el: TextFieldRef | null) => void;
  /** Return: on to the next question, or from the last one, send. */
  next: () => void;
  last: boolean;
}

function Question({ field, draft, trouble, words, locale, sending, tell, stay, leave, hold, next, last }: QuestionProps) {
  const at = field.name;
  const kind = formControl(field);
  const typed = typeof draft === "string" ? draft : "";
  const answer = (value: FormDraft | undefined) => tell({ type: "answer", at, draft: value });
  const hint = kind === "datetime" ? words.localTime : kind === "list" ? words.onePerLine : undefined;
  const room = kind === "line" || kind === "lines" ? roomLeft(field, draft) : null;
  const header = field.required ? field.label : `${field.label} ${words.optional}`;
  const notes = [field.help, hint].filter(Boolean).join(" ");
  const footer =
    notes || room !== null || trouble ? (
      <VStack alignment="leading" spacing={4}>
        {notes ? <Text>{notes}</Text> : null}
        {room !== null ? <Text modifiers={room < 0 ? [foregroundStyle("red")] : []}>{room < 0 ? words.charactersOver(-room) : words.charactersLeft(room)}</Text> : null}
        {trouble ? <Wrong text={trouble} /> : null}
      </VStack>
    ) : undefined;
  const moves = (focused: boolean) => (focused ? stay(at) : leave(at));
  const ask = (children: ReactNode) => (
    <Section header={<Text>{header}</Text>} footer={footer}>
      {children}
    </Section>
  );

  if (kind === "unsupported") {
    return ask(
      <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]}>
        {words.unsupported[field.unsupported ?? "type"]}
        {field.required ? "" : ` ${words.withoutIt}`}
      </Text>,
    );
  }

  if (kind === "checkbox") return ask(<Toggle label={field.label} isOn={draft === true} onIsOnChange={(on) => answer(on)} />);

  if (kind === "one" || kind === "yesNo" || kind === "many") {
    const many = kind === "many";
    const options = kind === "yesNo" ? [{ value: "yes", label: words.yes }, { value: "no", label: words.no }] : field.choices;
    const chosen: readonly string[] = many ? (Array.isArray(draft) ? (draft as readonly string[]) : []) : typed === "" ? [] : [typed];
    return ask(
      <>
        {options.map((o) => {
          const on = chosen.includes(o.value);
          return (
            <Button key={o.value} onPress={() => answer(many ? (on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value]) : o.value)}>
              <HStack>
                <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "primary" })]}>{o.label}</Text>
                <Spacer />
                {on ? <Image systemName="checkmark" modifiers={[font({ weight: "semibold" })]} /> : null}
              </HStack>
            </Button>
          );
        })}
        {!many && !field.required && chosen.length > 0 ? <Button label={words.clearAnswer} onPress={() => answer(undefined)} /> : null}
      </>,
    );
  }

  if (kind === "pick") {
    return ask(
      <Picker label={field.label} selection={typed} onSelectionChange={(v: string | number) => answer(String(v) === "" ? undefined : String(v))} modifiers={[pickerStyle("menu")]}>
        <Text modifiers={[tag("")]}>{words.chooseOne}</Text>
        {field.choices.map((o) => (
          <Text key={o.value} modifiers={[tag(o.value)]}>
            {o.label}
          </Text>
        ))}
      </Picker>,
    );
  }

  if (kind === "date" || kind === "datetime" || kind === "time") {
    const when = typed === "" ? null : dateOf(kind, typed);
    return ask(
      <>
        <Toggle label={words.giveDate[kind]} isOn={when !== null} onIsOnChange={(on) => answer(on ? draftOf(kind, new Date()) : undefined)} />
        {when !== null ? (
          <DatePicker
            title={field.label}
            selection={when}
            displayedComponents={kind === "date" ? ["date"] : kind === "time" ? ["hourAndMinute"] : ["date", "hourAndMinute"]}
            onDateChange={(d) => answer(draftOf(kind, d))}
          />
        ) : null}
      </>,
    );
  }

  if (kind === "month" || kind === "duration") {
    const month = monthParts(draft);
    const duration = durationParts(field, draft);
    const list =
      kind === "duration" ? (
        <Picker label={words.unit} selection={duration.unit} onSelectionChange={(v: string | number) => answer(durationDraft(duration.amount, String(v) as DurationUnit))} modifiers={[pickerStyle("menu"), labelsHidden()]}>
          {DURATION_UNITS.map((u) => (
            <Text key={u} modifiers={[tag(u)]}>
              {words.units[u]}
            </Text>
          ))}
        </Picker>
      ) : (
        <Picker label={words.month} selection={month.month} onSelectionChange={(v: string | number) => answer(monthDraft(month.year, String(v)))} modifiers={[pickerStyle("menu"), labelsHidden()]}>
          <Text modifiers={[tag("")]}>{words.month}</Text>
          {monthNames(locale).map((label, i) => (
            <Text key={i} modifiers={[tag(String(i + 1).padStart(2, "0"))]}>
              {label}
            </Text>
          ))}
        </Picker>
      );
    const amount = (
      <Typed
        hold={hold}
        seed={kind === "duration" ? duration.amount : month.year}
        placeholder={kind === "duration" ? words.amount : words.year}
        keyboard={kind === "duration" ? "decimal-pad" : "numeric"}
        onText={(t) => answer(kind === "duration" ? durationDraft(t, duration.unit) : monthDraft(t, month.month))}
        onFocus={moves}
        onReturn={next}
        last={last}
        sending={sending}
      />
    );
    return ask(
      <HStack spacing={12}>
        {kind === "duration" ? amount : list}
        {kind === "duration" ? list : amount}
      </HStack>,
    );
  }

  // One line, several, a number, or a list.
  const hints = formInputHints(field);
  const several = kind === "lines" || kind === "list";
  return ask(
    <Typed
      hold={hold}
      seed={typed}
      placeholder={field.label}
      hints={hints}
      several={several}
      maxLength={field.constraints.maxLength}
      onText={(t) => answer(t)}
      onFocus={moves}
      onReturn={several ? undefined : next}
      last={last}
      sending={sending}
    />,
  );
}

/** A text field whose text is its own (native state), seeded once: the form hears each change. */
function Typed({
  hold,
  seed,
  placeholder,
  hints,
  keyboard,
  several = false,
  maxLength,
  onText,
  onFocus,
  onReturn,
  last,
  sending,
}: {
  hold: (el: TextFieldRef | null) => void;
  seed: string;
  placeholder: string;
  hints?: FormInputHints;
  keyboard?: "numeric" | "decimal-pad";
  several?: boolean;
  maxLength?: number | undefined;
  onText: (text: string) => void;
  onFocus: (focused: boolean) => void;
  onReturn: (() => void) | undefined;
  last: boolean;
  sending: boolean;
}) {
  const text = useNativeState(seed);
  const modifiers = [
    keyboardType(keyboard ?? keyboardOf(hints)),
    textInputAutocapitalization(hints ? (hints.autocapitalize === "none" ? "never" : hints.autocapitalize) : "never"),
    autocorrectionDisabled(!(hints?.autocorrect ?? false)),
    ...(contentTypeOf(hints?.autocomplete) ? [textContentType(contentTypeOf(hints?.autocomplete)!)] : []),
    ...(several ? [lineLimit(3, { reservesSpace: true })] : [submitLabel(last ? "send" : "next")]),
    ...(onReturn ? [whenReturned(onReturn)] : []),
    disabled(sending),
  ];
  return (
    <TextField
      ref={hold}
      text={text}
      placeholder={placeholder}
      axis={several ? "vertical" : "horizontal"}
      {...(maxLength !== undefined ? { maxLength } : {})}
      onTextChange={onText}
      onFocusChange={onFocus}
      modifiers={modifiers}
    />
  );
}

function keyboardOf(hints: FormInputHints | undefined) {
  if (!hints) return "default" as const;
  if (hints.autocomplete === "email") return "email-address" as const;
  if (hints.autocomplete === "url") return "url" as const;
  if (hints.autocomplete !== undefined && /^tel/.test(hints.autocomplete)) return "phone-pad" as const;
  switch (hints.mode) {
    case "numeric":
      return "numeric" as const;
    case "decimal":
      return "decimal-pad" as const;
    case "tel":
      return "phone-pad" as const;
    case "email":
      return "email-address" as const;
    case "url":
      return "url" as const;
    default:
      return "default" as const;
  }
}

/** HTML's autofill names as iOS's content types, for the ones a form may ask (never a password, a code or a card). */
function contentTypeOf(autocomplete: string | undefined) {
  const of: Record<string, Parameters<typeof textContentType>[0]> = {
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
  return autocomplete === undefined ? undefined : of[autocomplete];
}

const two = (n: number) => String(n).padStart(2, "0");

/** A draft as the web's date inputs write it, in local time: `2027-03-04`, `2027-03-04T19:30`, `19:30`. */
function draftOf(kind: "date" | "datetime" | "time", d: Date): string {
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return kind === "date" ? day : kind === "time" ? time : `${day}T${time}`;
}

function dateOf(kind: "date" | "datetime" | "time", draft: string): Date | null {
  const m = /^(?:(\d{4,})-(\d\d)-(\d\d))?(?:T?(\d\d):(\d\d))?/.exec(draft);
  if (!m) return null;
  const now = new Date();
  const d =
    kind === "time"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[4] ?? 0), Number(m[5] ?? 0))
      : new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d;
}
