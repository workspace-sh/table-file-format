// iOS: a form view drawn as the system's own grouped form (SwiftUI's Form,
// from @expo/ui), the way Settings and Contacts ask for things. Each question
// is a section: its words above, its control in the row, and its help and
// what's wrong with it below. What's drawn and what each control does are
// formPicture's, which the Mac draws the same way; this only draws. Only
// system colours, so it follows Light and Dark and the reader's text size.

import type React from "react";
import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { Animated, Dimensions, Linking, PlatformColor, StyleSheet, View } from "react-native";
import { BottomSheet, Button, Circle, DatePicker, Form, Group, HStack, Host, Image, LabeledContent, NavigationStack, Picker, ProgressView, RNHostView, Section, Spacer, Text, TextField, Toggle, Toolbar, ToolbarItem, VStack, useNativeState } from "@expo/ui/swift-ui";
import type { TextFieldRef } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityLabel,
  autocorrectionDisabled,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  frame,
  listRowBackground,
  listRowInsets,
  keyboardType,
  labelStyle,
  navigationBarTitleDisplayMode,
  navigationTitle,
  presentationDetents,
  presentationDragIndicator,
  labelsHidden,
  lineLimit,
  onSubmit as whenReturned,
  pickerStyle,
  scrollContentBackground,
  scrollDismissesKeyboard,
  createModifier,
  id as scrollId,
  submitLabel,
  tag,
  textContentType,
  textInputAutocapitalization,
  monospacedDigit,
} from "@expo/ui/swift-ui/modifiers";

import { PageGutter } from "./pageGutter";
import { PageScrollContext } from "./pageScroll";
import { CONSENT, TOP } from "./formFill";
import { INFORMATION, rowWords, type InformationRow } from "./formInformation";
import { FORM_WORDS } from "./formWords";
import { choiceLook, hasMarks, type ChoiceLook } from "./choiceLook";
import { useChoicePictures } from "./useChoicePictures";
import { ChoiceMark, markSize, type MarkSize } from "./internal/ChoiceMark";
import { ChoiceMenuButton } from "./internal/ChoiceMenu.ios";
import { systemDot } from "./internal/systemDot.ios";
import { ICONS } from "./internal/icons";
import { useDark } from "./internal/useDark";
import { draftNow, useFormPicture, type FormPicture, type PictureAction, type PictureKeyboard, type PictureLink, type PictureRow, type PictureSection, type TableFormProps } from "./formPicture";

export type { FormAnswer, FormCheck, FormWords, TableFormProps } from "./formPicture";

type Act = (action: PictureAction) => void;
type Hold = (at: string, el: TextFieldRef | null) => void;

/** A contact or a link pressed: the system opens it. */
const openAway = (address: string) => void Linking.openURL(address).catch(() => {});

export function TableForm(props: TableFormProps) {
  const { picture, act } = useFormPicture({ onOpen: openAway, paged: true, ...props });

  // Text fields by question, for the picture's focus.
  const fields = useRef(new Map<string, TextFieldRef>());
  // A question asked to be focused before its field was made: focused the moment the field is made.
  const pendingFocus = useRef<string | null>(null);
  const hold: Hold = (at, el) => {
    if (!el) return void fields.current.delete(at);
    fields.current.set(at, el);
    if (pendingFocus.current === at) {
      pendingFocus.current = null;
      void el.focus();
    }
  };
  // The system's form only makes the rows near the screen, so a question
  // scrolled out of sight has no text field to focus until it has been
  // brought back into view: the form scrolls there (`tableScrollTo`, from
  // table-files), and the field is focused the moment it's made (no timer).
  const n = picture.focus?.n;
  useEffect(() => {
    const at = picture.focus?.at;
    if (at === undefined) return;
    // Focused now if its field is made; otherwise as soon as it is (`hold`), once the form has scrolled to it.
    const field = fields.current.get(at);
    if (field) void field.focus();
    else pendingFocus.current = at;
    // Asked for afresh each time its count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  const goTo = createModifier("tableScrollTo", { target: picture.focus ? SCROLL_ID(picture.focus.at) : "", n: n ?? 0 });

  // The system's form scrolls itself, so on a page that scrolls it takes the
  // room left below what's above it, and the page itself doesn't move.
  const page = useContext(PageScrollContext);
  // The form's own sections keep its margins: it runs to the page's edges.
  const gutter = useContext(PageGutter);
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    if (!page) return;
    // From where it starts on screen to the screen's foot, measured with the page at rest.
    const fit = () => {
      if (page.now().offset > 0) return;
      box.current?.measureInWindow((_x: number, y: number) => {
        if (Number.isFinite(y)) setRoom(Math.max(MIN_ROOM, Math.floor(Dimensions.get("window").height - y)));
      });
    };
    fit();
    return page.subscribe((what) => {
      if (what === "resize") fit();
    });
  }, [page]);

  return (
    <View ref={box} style={[page ? { height: room ?? MIN_ROOM } : styles.fill, { marginHorizontal: -gutter }]}>
      {picture.progress !== undefined ? <ProgressLine done={picture.progress} under={props.under ?? 0} /> : null}
      <Host style={styles.fill}>
        {/* A drag down the form puts the keyboard away, as Settings and Contacts do. */}
        <Form modifiers={[scrollContentBackground("hidden"), scrollDismissesKeyboard("interactively"), goTo]}>
          {picture.lead ? <Lead lead={picture.lead} act={act} /> : null}
          <Heading picture={picture} act={act} />
          <Body picture={picture} act={act} hold={hold} />
          {picture.tail ? (
            <Section modifiers={CARD}>
              {picture.tail.map((t, i) => (
                <Button key={t.label} label={t.label} {...(t.destructive ? { role: "destructive" as const } : {})} onPress={() => act({ type: "tail", n: i })} />
              ))}
            </Section>
          ) : null}
          {page ? (
            // Room to scroll the last of it clear of the screen's bottom bar.
            <Section>
              <Spacer modifiers={[frame({ height: BOTTOM_ROOM }), listRowBackground("clear")]} />
            </Section>
          ) : null}
        </Form>
      </Host>
      {picture.information ? <InformationSheet information={picture.information} act={act} /> : null}
    </View>
  );
}

/** Under the last section on a page: the screen's bottom bar and home indicator. */
const BOTTOM_ROOM = 72;

/** The least room a form is given on a page, so a short screen still shows some of it. */
const MIN_ROOM = 320;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { position: "absolute", width: 0, height: 0 },
  track: { height: 3 },
  done: { height: 3, backgroundColor: PlatformColor("link") },
});

// The system's own colour, not SwiftUI's "secondary": in a button that is a faint version of the tint, too dark to read on black.
const SECONDARY = foregroundStyle(PlatformColor("secondaryLabel") as unknown as string);

/**
 * The page shows through the form, so it meets the title above it with no
 * seam; its sections are the system's secondary background on it.
 */
// Expo UI reads a PlatformColor natively (expo-modules-core's Color convertible); its type leaves it out.
const CARD = [listRowBackground(PlatformColor("secondarySystemBackground") as unknown as string)];

/** The system's red and green, which follow dark and light, not the web's fixed ones. */
const RED = foregroundStyle(PlatformColor("systemRed") as unknown as string);
const GREEN = foregroundStyle(PlatformColor("systemGreen") as unknown as string);

/** What a question's section is known by to the form's scroll position. */
const SCROLL_ID = (at: string) => `question:${at}`;

/** Text takes the row's width before it wraps. */
const WIDE = frame({ maxWidth: 100_000, alignment: "leading" });

/** A row of the form's own above it, as a row that opens something is drawn. */
function Lead({ lead, act }: { lead: NonNullable<FormPicture["lead"]>; act: Act }) {
  return (
    <Section modifiers={CARD}>
      <Button onPress={() => act({ type: "lead" })} modifiers={[accessibilityLabel(`${lead.label}, ${lead.value}`), disabled(!lead.opens)]}>
        <HStack spacing={8}>
          <Text modifiers={[foregroundStyle("primary")]}>{lead.label}</Text>
          <Spacer />
          <Text modifiers={[SECONDARY]}>{lead.value}</Text>
          {lead.opens ? <Image systemName="chevron.right" size={13} modifiers={[accessibilityHidden(), SECONDARY]} /> : null}
        </HStack>
      </Button>
    </Section>
  );
}

function Heading({ picture, act }: { picture: FormPicture; act: Act }) {
  // In a sheet there's no heading: only, if it couldn't be added, why.
  if (!picture.title && !picture.preview && !picture.description) return picture.note ? <Section modifiers={CARD}><Wrong text={picture.note} /></Section> : null;
  return (
    <Section modifiers={[...CARD, scrollId(SCROLL_ID(TOP))]}
      footer={
        picture.preview || picture.note ? (
          <VStack alignment="leading" spacing={8}>
            {picture.preview ? <Text>{picture.preview}</Text> : null}
            {picture.note && !picture.sent && !picture.message ? <Text>{picture.note}</Text> : null}
          </VStack>
        ) : undefined
      }
    >
      <VStack alignment="leading" spacing={8}>
        <Text modifiers={[font({ textStyle: "title", weight: "bold" })]}>{picture.title}</Text>
        {picture.description ? <Paragraphs paragraphs={picture.description} quiet /> : null}
      </VStack>
      {picture.descriptionLinks ? <Within links={picture.descriptionLinks} from={TOP} act={act} /> : null}
      {picture.start?.lines.map((line, i) =>
        line.icon === "person" && picture.information ? (
          // Whoever is asking: pressed, how to reach them, and the rest of what's told.
          <Button key={i} onPress={() => act({ type: "within", to: INFORMATION, from: TOP })} modifiers={[accessibilityLabel(`${rowWords(line)}. ${picture.information.title}`)]}>
            <FactRow line={line} opens />
          </Button>
        ) : (
          <FactRow key={i} line={line} />
        ),
      )}
      {picture.start?.link && !picture.start.lines.some((line) => line.icon === "person") ? <Within links={[picture.start.link]} from={TOP} act={act} /> : null}
    </Section>
  );
}

/** A fact by the start, with its icon. `opens`: there's more of it in a sheet. */
function FactRow({ line, opens = false }: { line: InformationRow; opens?: boolean }) {
  return (
    <HStack spacing={12} alignment={opens ? "center" : "top"}>
      {line.icon ? <Image systemName={ICONS[line.icon].sf} size={16} modifiers={[accessibilityHidden(), SECONDARY, frame({ width: 22 })]} /> : null}
      <Text modifiers={[font({ textStyle: "subheadline", ...(opens ? { weight: "semibold" } : {}) }), foregroundStyle("primary"), WIDE]}>{opens ? rowWords(line) : line.text}</Text>
      {opens ? <Image systemName="info.circle" size={18} modifiers={[accessibilityHidden()]} /> : null}
    </HStack>
  );
}

function Body({ picture, act, hold }: { picture: FormPicture; act: Act; hold: Hold }) {
  if (picture.sent) {
    const { paragraphs, note, another } = picture.sent;
    return (
      <>
        <Section modifiers={CARD}>
          <HStack spacing={12} alignment="top">
            <Image systemName="checkmark.circle.fill" size={28} modifiers={[accessibilityHidden(), GREEN]} />
            <Paragraphs paragraphs={paragraphs} />
          </HStack>
          {note ? <Text modifiers={[font({ textStyle: "subheadline" }), SECONDARY, WIDE]}>{note}</Text> : null}
          {another ? <Button label={another} onPress={() => act({ type: "another" })} /> : null}
        </Section>
        <Information picture={picture} act={act} />
      </>
    );
  }
  if (picture.message) {
    return (
      <>
        <Section modifiers={CARD}>
          <Text modifiers={[SECONDARY]}>{picture.message}</Text>
        </Section>
        <Information picture={picture} act={act} />
      </>
    );
  }
  const { consent, send } = picture;
  // One question on its own step: its words are the step's heading.
  const alone = !!picture.step && picture.sections.length === 1 && !!picture.sections[0]!.header;
  return (
    <>
      {picture.step && !alone && (picture.step.count || picture.step.title) ? <StepHead step={picture.step} /> : null}
      {picture.sections.map((s) => (
        <Question key={s.id} section={s} act={act} hold={hold} {...(alone && picture.step?.count ? { count: picture.step.count } : {})} />
      ))}
      {consent ? (
        <Section modifiers={[...CARD, scrollId(SCROLL_ID(CONSENT))]} footer={consent.wrong ? <Wrong text={consent.wrong} /> : undefined}>
          <Toggle isOn={consent.on} onIsOnChange={(on) => act({ type: "consent", on })}>
            <Paragraphs paragraphs={consent.paragraphs} />
          </Toggle>
          {consent.links ? <Within links={consent.links} from={CONSENT} act={act} /> : null}
        </Section>
      ) : null}
      <Information picture={picture} act={act} />
      {picture.step || send ? (
        // The form's one action, filled, and the way back beside it: not rows in a card.
        <Section modifiers={[listRowBackground("clear")]} footer={send?.summary ? <Wrong text={send.summary} /> : send?.failure ? <Wrong text={send.failure} /> : send?.why ? <Text>{send.why}</Text> : undefined}>
          <HStack spacing={12} modifiers={[listRowInsets(EDGE)]}>
            {picture.step?.back ? (
              <Button onPress={() => act({ type: "previous" })} modifiers={[buttonStyle("glass"), controlSize("large"), disabled(!!send?.sending), accessibilityLabel(picture.step.back)]}>
                <Image systemName="chevron.backward" size={17} modifiers={[accessibilityHidden()]} />
              </Button>
            ) : null}
            {picture.step?.next ? <Main label={picture.step.next} onPress={() => act({ type: "next" })} /> : null}
            {send ? <Main label={send.label} busy={send.sending} off={!send.enabled} onPress={() => act({ type: "send" })} /> : null}
          </HStack>
        </Section>
      ) : null}
    </>
  );
}

const EDGE = { top: 0, leading: 0, bottom: 0, trailing: 0 };

/** What's done here: on to the next step, or Send. */
function Main({ label, busy = false, off = false, onPress }: { label: string; busy?: boolean; off?: boolean; onPress: () => void }) {
  return (
    <Button onPress={onPress} modifiers={[buttonStyle("glassProminent"), controlSize("large"), disabled(off), accessibilityLabel(label)]}>
      <HStack spacing={8} modifiers={[frame({ maxWidth: Infinity })]}>
        {busy ? <ProgressView /> : null}
        <Text modifiers={[font({ weight: "semibold" })]}>{label}</Text>
      </HStack>
    </Button>
  );
}

/** How far along a step is, or what the last one is for. */
function StepHead({ step }: { step: NonNullable<FormPicture["step"]> }) {
  return (
    <Section modifiers={[listRowBackground("clear")]}>
      {/* In from the row's edge, whose round corner cut the first letter; level with a question's own heading. */}
      <VStack alignment="leading" spacing={4} modifiers={[listRowInsets({ ...EDGE, leading: 16, trailing: 16 })]}>
        {step.count ? <Text modifiers={[font({ textStyle: "subheadline" }), monospacedDigit(), SECONDARY, WIDE]}>{step.count}</Text> : null}
        {step.title ? <Text modifiers={[font({ textStyle: "title2", weight: "bold" }), WIDE]}>{step.title}</Text> : null}
        {step.text ? <Text modifiers={[SECONDARY, WIDE]}>{step.text}</Text> : null}
      </VStack>
    </Section>
  );
}

/** The way to what the form says of itself, above Send and once it's sent. */
function Information({ picture, act }: { picture: FormPicture; act: Act }) {
  const { information } = picture;
  if (!information || information.away) return null;
  const { at, title, inside } = information;
  return (
    <Section modifiers={[...CARD, scrollId(SCROLL_ID(at))]}>
      <Button onPress={() => act({ type: "within", to: INFORMATION, from: at })} modifiers={[accessibilityLabel(`${title}. ${inside}`)]}>
        <HStack spacing={12}>
          <VStack alignment="leading" spacing={2}>
            <Text modifiers={[foregroundStyle("primary"), font({ weight: "semibold" })]}>{title}</Text>
            <Text modifiers={[font({ textStyle: "footnote" }), SECONDARY, WIDE]}>{inside}</Text>
          </VStack>
          <Spacer />
          <Image systemName="info.circle" size={20} modifiers={[accessibilityHidden()]} />
        </HStack>
      </Button>
    </Section>
  );
}

/**
 * Who is asking and what happens to the answers, in the system's sheet over the form, so nobody loses their place:
 * what they wrote, then what the app says, each under whose it is. Plain text throughout, never markdown: it's
 * someone else's.
 */
function InformationSheet({ information, act }: { information: NonNullable<FormPicture["information"]>; act: Act }) {
  const { title, open, groups } = information;
  const shut = () => act({ type: "fold", to: INFORMATION });
  return (
    <Host style={styles.sheet}>
      <BottomSheet
        isPresented={open}
        onIsPresentedChange={(on) => {
          if (!on && open) shut();
        }}
      >
        <Group modifiers={[presentationDetents(["medium", "large"]), presentationDragIndicator("visible")]}>
          <NavigationStack>
            <Toolbar>
              <Form modifiers={[navigationTitle(title), navigationBarTitleDisplayMode("inline")]}>
                {groups.map((group) => (
                  <Section key={group.title} header={<Text>{group.title}</Text>} {...(group.note ? { footer: <Text>{group.note}</Text> } : {})}>
                    {group.rows.map((row, i) => {
                      const words = (
                        <HStack spacing={12} alignment="top">
                          {row.icon ? <Image systemName={ICONS[row.icon].sf} size={16} modifiers={[accessibilityHidden(), SECONDARY, frame({ width: 22 })]} /> : null}
                          <VStack alignment="leading" spacing={2}>
                            {row.label ? <Text modifiers={[font({ textStyle: "footnote" }), SECONDARY, WIDE]}>{row.label}</Text> : null}
                            <Text modifiers={[WIDE]}>{row.text}</Text>
                            {row.goesTo && row.goesTo !== row.text ? <Text modifiers={[font({ textStyle: "footnote" }), SECONDARY, WIDE]}>{row.goesTo}</Text> : null}
                          </VStack>
                        </HStack>
                      );
                      const { opens } = row;
                      return opens ? (
                        <Button key={i} onPress={() => act({ type: "open", address: opens })}>
                          {words}
                        </Button>
                      ) : (
                        <Fragment key={i}>{words}</Fragment>
                      );
                    })}
                  </Section>
                ))}
              </Form>
              <Toolbar.Content>
                <ToolbarItem placement="confirmationAction">
                  <Button label={FORM_WORDS.close} systemImage="checkmark" modifiers={[labelStyle("iconOnly"), buttonStyle("glassProminent")]} onPress={shut} />
                </ToolbarItem>
              </Toolbar.Content>
            </Toolbar>
          </NavigationStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}

/** How far along the form is: a thin line across its top, under the screen's bar. Only what's done is drawn: an empty track would be a border that no other page has. */
function ProgressLine({ done, under }: { done: number; under: number }) {
  const width = useRef(new Animated.Value(done)).current;
  useEffect(() => {
    Animated.timing(width, { toValue: done, duration: 250, useNativeDriver: false }).start();
  }, [done, width]);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={FORM_WORDS.steps.progress} accessibilityValue={{ min: 0, max: 100, now: Math.round(done * 100) }} style={[styles.track, under > 0 ? { position: "absolute", top: under, left: 0, right: 0, zIndex: 1 } : null]}>
      <Animated.View style={[styles.done, { width: width.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
    </View>
  );
}

/** A folded piece's title, which opens and closes it. */
function Fold({ title, open, onPress }: { title: string; open: boolean; onPress: () => void }) {
  return (
    <Button onPress={onPress} modifiers={[accessibilityLabel(`${title}, ${open ? "open" : "closed"}`)]}>
      <HStack spacing={8}>
        <Text modifiers={[foregroundStyle("primary"), font({ weight: "semibold" })]}>{title}</Text>
        <Spacer />
        <Image systemName={open ? "chevron.down" : "chevron.forward"} size={13} modifiers={[accessibilityHidden(), SECONDARY]} />
      </HStack>
    </Button>
  );
}

/** The way back to where a link was followed from. */
function Back({ label, act }: { label: string; act: Act }) {
  return (
    <Button onPress={() => act({ type: "back" })} modifiers={[accessibilityLabel(label)]}>
      <HStack spacing={8}>
        <Image systemName="arrow.uturn.backward" size={13} modifiers={[accessibilityHidden()]} />
        <Text>{label}</Text>
      </HStack>
    </Button>
  );
}

/** The places words link to, each a row that goes there: SwiftUI's text has no link that stays in the form. */
function Within({ links, from, act }: { links: PictureLink[]; from: string; act: Act }) {
  return (
    <>
      {links.map((l) => (
        <Button key={l.to} onPress={() => act({ type: "within", to: l.to, from })} modifiers={[accessibilityLabel(l.label)]}>
          <HStack spacing={8}>
            <Text>{l.label}</Text>
            <Spacer />
            <Image systemName="arrow.turn.down.right" size={13} modifiers={[accessibilityHidden(), SECONDARY]} />
          </HStack>
        </Button>
      ))}
    </>
  );
}

/** Markdown, a paragraph at a time, with SwiftUI's own inline markdown (bold, italics, links). */
function Paragraphs({ paragraphs, quiet = false }: { paragraphs: string[]; quiet?: boolean }) {
  return (
    <VStack alignment="leading" spacing={8}>
      {paragraphs.map((p, i) => (
        <Text key={i} markdownEnabled modifiers={[...(quiet ? [SECONDARY] : []), WIDE]}>
          {p}
        </Text>
      ))}
    </VStack>
  );
}

function Wrong({ text }: { text: string }) {
  return (
    <HStack spacing={4} alignment="top">
      {/* The size of the footnote it sits in. */}
      <Image systemName="exclamationmark.circle.fill" size={13} modifiers={[accessibilityHidden(), RED]} />
      <Text modifiers={[RED]}>{text}</Text>
    </HStack>
  );
}

function Question({ section, act, hold, count }: { section: PictureSection; act: Act; hold: Hold; /** The only one on its step, and which that is. */ count?: string }) {
  const footer =
    section.help || section.room || section.sentAs || section.wrong ? (
      <VStack alignment="leading" spacing={4}>
        {section.help ? <Text>{section.help}</Text> : null}
        {section.room ? <Text modifiers={[accessibilityLabel(section.room.spoken), monospacedDigit(), ...(section.room.over ? [RED] : [])]}>{section.room.text}</Text> : null}
        {section.sentAs ? <Text>{section.sentAs}</Text> : null}
        {section.wrong ? <Wrong text={section.wrong} /> : null}
      </VStack>
    ) : undefined;
  const { fold } = section;
  return (
    // A folded section's title is its first row, so there's no header to say it twice.
    <Section modifiers={[...CARD, scrollId(SCROLL_ID(section.at))]} {...(section.header && !fold ? { header: count ? (
        <VStack alignment="leading" spacing={6}>
          <Text modifiers={[font({ textStyle: "subheadline" }), monospacedDigit(), SECONDARY, WIDE]}>{count}</Text>
          <Text modifiers={[font({ textStyle: "title2", weight: "bold" }), foregroundStyle("primary"), WIDE]}>{section.header}</Text>
        </VStack>
      ) : <Text>{section.header}</Text> } : {})} footer={footer}>
      {fold ? <Fold title={fold.title} open={fold.open} onPress={() => act({ type: "fold", to: section.at.slice(1) })} /> : null}
      {fold && !fold.open ? null : section.rows.map((row, i) => <Row key={i} row={row} at={section.at} act={act} hold={hold} />)}
      {section.back ? <Back label={section.back.label} act={act} /> : null}
    </Section>
  );
}

function Row({ row, at = "", act, hold }: { row: PictureRow; at?: string; act: Act; hold: Hold }) {
  const pictures = useChoicePictures("ios");
  switch (row.kind) {
    case "note":
      return row.own ? (
        <>
          <Text markdownEnabled modifiers={[WIDE]}>
            {row.markdown ?? row.text}
          </Text>
          {row.links ? <Within links={row.links} from={at} act={act} /> : null}
        </>
      ) : (
        <Text modifiers={[SECONDARY]}>{row.text}</Text>
      );
    case "toggle":
      return <Toggle label={row.label} isOn={row.on} onIsOnChange={(on) => act({ type: "toggle", at: row.at, on })} />;
    case "options": {
      const looks = row.options.map((o) => choiceLook(o, pictures));
      const marks = markSize(looks, true);
      return (
        <>
          {row.options.map((o, i) => (
            <Button key={o.value} onPress={() => act({ type: "choose", at: row.at, value: o.value })} modifiers={[accessibilityLabel(o.label), ...(o.on ? [accessibilityAddTraits(["isSelected"])] : [])]}>
              <HStack>
                <Mark look={looks[i]!} marks={marks} />
                <Text modifiers={[foregroundStyle("primary")]}>{o.label}</Text>
                <Spacer />
                {o.on ? <Image systemName="checkmark" modifiers={[accessibilityHidden(), font({ weight: "semibold" })]} /> : null}
              </HStack>
            </Button>
          ))}
          {row.clear ? <Button label={row.clear} onPress={() => act({ type: "clear", at: row.at })} /> : null}
        </>
      );
    }
    case "menu": {
      const options = row.options.map(({ value, label, ...o }) => ({ value, label, ...choiceLook(o, pictures) }));
      if (hasMarks(options)) {
        // In UIKit's menu, with the dot or the symbol of each (menuDots.ts).
        return (
          <LabeledContent label={row.label}>
            <RNHostView matchContents>
              <ChoiceMenuButton value={row.value} options={options} onChange={(v) => act({ type: "menu", at: row.at, value: v, ...(row.part ? { part: row.part } : {}) })} label={row.label} />
            </RNHostView>
          </LabeledContent>
        );
      }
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
    }
    case "date": {
      const when = dateOf(row.mode, row.draft);
      if (!when) return null;
      return (
        <>
          <DatePicker
            title={row.label}
            selection={when}
            displayedComponents={row.mode === "date" ? ["date"] : row.mode === "time" ? ["hourAndMinute"] : ["date", "hourAndMinute"]}
            onDateChange={(d) => act({ type: "date", at: row.at, draft: draftNow(row.mode, d) })}
          />
          <Button label={row.clear} onPress={() => act({ type: "clear", at: row.at })} />
        </>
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

/** A choice's picture, icon or colour, before its name; with none, its room, so the names start in line. Not read out: the name is. */
function Mark({ look, marks }: { look: ChoiceLook; marks: MarkSize }) {
  if (marks === "none") return null;
  if (marks === "dot") return <Dot color={look.color} />;
  return (
    <HStack modifiers={[frame({ width: 22, height: 22 }), accessibilityHidden()]}>
      <RNHostView matchContents>
        {/* The row takes the tap. */}
        <View pointerEvents="none">
          <ChoiceMark {...look} size={marks} />
        </View>
      </RNHostView>
    </HStack>
  );
}

/** A choice's colour, before its name; with none, a dot's room, so the names start in line. Not read out: the name is. */
function Dot({ color }: { color?: string | undefined }) {
  const dark = useDark();
  return <Circle modifiers={[foregroundStyle((color === undefined ? "transparent" : systemDot(color, dark)) as string), frame({ width: 12, height: 12 }), accessibilityHidden()]} />;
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
      autoFocus={row.autoFocus}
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

