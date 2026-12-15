// iOS: a form view drawn as the system's own grouped form (SwiftUI's Form,
// from @expo/ui), the way Settings and Contacts ask for things. Each question
// is a section: its words above, its control in the row, and its help and
// what's wrong with it below. What's drawn and what each control does are
// formPicture's, which the Mac draws the same way; this only draws. Only
// system colours, so it follows Light and Dark and the reader's text size.

import { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { Button, DatePicker, Form, HStack, Host, Image, Picker, Section, Spacer, Text, TextField, Toggle, VStack, useNativeState } from "@expo/ui/swift-ui";
import type { TextFieldRef } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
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

import { draftNow, useFormPicture, type FormPicture, type PictureAction, type PictureKeyboard, type PictureRow, type PictureSection, type TableFormProps } from "./formPicture";

export type { FormAnswer, FormCheck, FormWords, TableFormProps } from "./formPicture";

type Act = (action: PictureAction) => void;
type Hold = (at: string, el: TextFieldRef | null) => void;

export function TableForm(props: TableFormProps) {
  const { picture, act } = useFormPicture(props);

  // Text fields by question, for the picture's focus.
  const fields = useRef(new Map<string, TextFieldRef>());
  const hold: Hold = (at, el) => void (el ? fields.current.set(at, el) : fields.current.delete(at));
  const n = picture.focus?.n;
  useEffect(() => {
    if (picture.focus) void fields.current.get(picture.focus.at)?.focus();
    // Asked for afresh each time its count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  return (
    <Host style={styles.host}>
      <Form>
        <Heading picture={picture} />
        <Body picture={picture} act={act} hold={hold} />
      </Form>
    </Host>
  );
}

const styles = StyleSheet.create({ host: { flex: 1 } });

const SECONDARY = foregroundStyle({ type: "hierarchical", style: "secondary" });

function Heading({ picture }: { picture: FormPicture }) {
  return (
    <Section footer={picture.preview ? <Text>{picture.preview}</Text> : undefined}>
      <VStack alignment="leading" spacing={8}>
        <Text modifiers={[font({ textStyle: "title", weight: "bold" })]}>{picture.title}</Text>
        {picture.description ? <Paragraphs paragraphs={picture.description} quiet /> : null}
      </VStack>
    </Section>
  );
}

function Body({ picture, act, hold }: { picture: FormPicture; act: Act; hold: Hold }) {
  if (picture.sent) {
    const { paragraphs, another } = picture.sent;
    return (
      <Section>
        <HStack spacing={12} alignment="top">
          <Image systemName="checkmark.circle.fill" size={28} modifiers={[foregroundStyle("green")]} />
          <Paragraphs paragraphs={paragraphs} />
        </HStack>
        {another ? <Button label={another} onPress={() => act({ type: "another" })} /> : null}
      </Section>
    );
  }
  if (picture.message) {
    return (
      <Section>
        <Text modifiers={[SECONDARY]}>{picture.message}</Text>
      </Section>
    );
  }
  const { consent, send } = picture;
  return (
    <>
      {picture.note ? (
        <Section>
          <Text modifiers={[SECONDARY]}>{picture.note}</Text>
        </Section>
      ) : null}
      {picture.sections.map((s) => (
        <Question key={s.id} section={s} act={act} hold={hold} />
      ))}
      {consent ? (
        <Section footer={consent.wrong ? <Wrong text={consent.wrong} /> : undefined}>
          <Toggle isOn={consent.on} onIsOnChange={(on) => act({ type: "consent", on })}>
            <Paragraphs paragraphs={consent.paragraphs} />
          </Toggle>
        </Section>
      ) : null}
      {send ? (
        <Section footer={send.summary ? <Wrong text={send.summary} /> : send.failure ? <Wrong text={send.failure} /> : undefined}>
          <Button onPress={() => act({ type: "send" })} modifiers={[disabled(!send.enabled)]}>
            <Text modifiers={[font({ weight: "semibold" })]}>{send.label}</Text>
          </Button>
          {send.troubles.map((t) => (
            <Button key={t.at} label={t.label} onPress={() => act({ type: "goTo", at: t.at })} />
          ))}
        </Section>
      ) : null}
    </>
  );
}

/** Markdown, a paragraph at a time, with SwiftUI's own inline markdown (bold, italics, links). */
function Paragraphs({ paragraphs, quiet = false }: { paragraphs: string[]; quiet?: boolean }) {
  return (
    <VStack alignment="leading" spacing={8}>
      {paragraphs.map((p, i) => (
        <Text key={i} markdownEnabled modifiers={quiet ? [SECONDARY] : []}>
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

function Question({ section, act, hold }: { section: PictureSection; act: Act; hold: Hold }) {
  const footer =
    section.help || section.room || section.wrong ? (
      <VStack alignment="leading" spacing={4}>
        {section.help ? <Text>{section.help}</Text> : null}
        {section.room ? <Text modifiers={section.room.over ? [foregroundStyle("red")] : []}>{section.room.text}</Text> : null}
        {section.wrong ? <Wrong text={section.wrong} /> : null}
      </VStack>
    ) : undefined;
  return (
    <Section {...(section.header ? { header: <Text>{section.header}</Text> } : {})} footer={footer}>
      {section.rows.map((row, i) => (
        <Row key={i} row={row} act={act} hold={hold} />
      ))}
    </Section>
  );
}

function Row({ row, act, hold }: { row: PictureRow; act: Act; hold: Hold }) {
  switch (row.kind) {
    case "note":
      return <Text modifiers={[SECONDARY]}>{row.text}</Text>;
    case "toggle":
      return <Toggle label={row.label} isOn={row.on} onIsOnChange={(on) => act({ type: "toggle", at: row.at, on })} />;
    case "options":
      return (
        <>
          {row.options.map((o) => (
            <Button key={o.value} onPress={() => act({ type: "choose", at: row.at, value: o.value })} modifiers={[accessibilityLabel(o.label)]}>
              <HStack>
                <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "primary" })]}>{o.label}</Text>
                <Spacer />
                {o.on ? <Image systemName="checkmark" modifiers={[font({ weight: "semibold" })]} /> : null}
              </HStack>
            </Button>
          ))}
          {row.clear ? <Button label={row.clear} onPress={() => act({ type: "clear", at: row.at })} /> : null}
        </>
      );
    case "menu":
      return (
        <Picker
          label={row.label}
          selection={row.value}
          onSelectionChange={(v: string | number) => act({ type: "menu", at: row.at, value: String(v), ...(row.part ? { part: row.part } : {}) })}
          modifiers={[pickerStyle("menu"), ...(row.part ? [labelsHidden()] : [])]}
        >
          {row.options.map((o) => (
            <Text key={o.value} modifiers={[tag(o.value)]}>
              {o.label}
            </Text>
          ))}
        </Picker>
      );
    case "date": {
      const when = dateOf(row.mode, row.draft);
      if (!when) return null;
      return (
        <DatePicker
          title={row.label}
          selection={when}
          displayedComponents={row.mode === "date" ? ["date"] : row.mode === "time" ? ["hourAndMinute"] : ["date", "hourAndMinute"]}
          onDateChange={(d) => act({ type: "date", at: row.at, draft: draftNow(row.mode, d) })}
        />
      );
    }
    case "pair":
      return (
        <HStack spacing={12}>
          <Row row={row.parts[0]} act={act} hold={hold} />
          <Row row={row.parts[1]} act={act} hold={hold} />
        </HStack>
      );
    case "text":
      return <Typed key={row.key} row={row} act={act} hold={hold} />;
  }
}

/** A text field whose text is its own (native state), seeded once: the form hears each change. */
function Typed({ row, act, hold }: { row: Extract<PictureRow, { kind: "text" }>; act: Act; hold: Hold }) {
  const text = useNativeState(row.seed);
  // Part of a two-part answer (a year, an amount): its own kind of change.
  const part = row.label !== undefined;
  const { returns } = row;
  return (
    <TextField
      ref={(el: TextFieldRef | null) => hold(row.at, el)}
      text={text}
      placeholder={row.placeholder}
      axis={row.several ? "vertical" : "horizontal"}
      {...(row.maxLength !== undefined ? { maxLength: row.maxLength } : {})}
      onTextChange={(t) => act(part ? { type: "part", at: row.at, text: t } : { type: "text", at: row.at, text: t })}
      onFocusChange={(focused) => act({ type: "focus", at: row.at, focused })}
      modifiers={[
        keyboardType(KEYBOARD[row.keyboard]),
        textInputAutocapitalization(row.capitalize),
        autocorrectionDisabled(!row.autocorrect),
        ...(row.content ? [textContentType(row.content)] : []),
        ...(row.label ? [accessibilityLabel(row.label)] : []),
        ...(row.several ? [lineLimit(3, { reservesSpace: true })] : []),
        ...(returns ? [submitLabel(returns), whenReturned(() => act({ type: "return", at: row.at }))] : []),
      ]}
    />
  );
}

const KEYBOARD = {
  default: "default",
  email: "email-address",
  url: "url",
  phone: "phone-pad",
  integer: "numeric",
  decimal: "decimal-pad",
  signed: "numbers-and-punctuation",
} as const satisfies Record<PictureKeyboard, Parameters<typeof keyboardType>[0]>;

/** A date question's draft as the picker shows it, in local time. */
function dateOf(mode: "date" | "time" | "datetime", draft: string): Date | null {
  const m = /^(?:(\d{4,})-(\d\d)-(\d\d))?(?:T?(\d\d):(\d\d))?$/.exec(draft);
  if (!m) return null;
  const now = new Date();
  const d =
    mode === "time"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[4] ?? 0), Number(m[5] ?? 0))
      : new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

