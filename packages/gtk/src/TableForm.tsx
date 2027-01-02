// A form view drawn as libadwaita draws a form: each question a group of
// boxed rows, its words above and its help and what's wrong with it below,
// as GNOME's own settings ask for things. What's drawn and what each control
// does are table-ui's formPicture, which iOS and the Mac draw the same way;
// this only draws. libadwaita's own colours and type throughout, so it
// follows the system's light and dark.

import * as Gtk from "@gtkx/gi/gtk";
import * as Pango from "@gtkx/gi/pango";
import type * as Adw from "@gtkx/gi/adw";
import { AdwActionRow, AdwButtonRow, AdwClamp, AdwComboRow, AdwDialog, AdwEntryRow, AdwHeaderBar, AdwPreferencesGroup, AdwSwitchRow, AdwToolbarView } from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkEventControllerFocus, GtkImage, GtkLabel, GtkListBoxRow, GtkProgressBar, GtkScrolledWindow, GtkTextBuffer, GtkTextView } from "@gtkx/jsx/gtk";
import { choiceLook, FORM_WORDS, hasIcons, hasMarks, hasPictures, useChoicePictures, INFORMATION, rowWords, TOP, useFormPicture, type FormPicture, type PictureAction, type PictureRow, type PictureSection, type TableFormProps } from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { choiceFactory } from "./choiceFactory.js";
import { ChoiceMark } from "./ChoiceMark.js";
import { startAt } from "./startAt.js";
import { StringList } from "./StringList.js";
import { growWithText } from "./textHeight.js";
import { useDark } from "./theme.js";
import { useSelected } from "./useSelected.js";

type Act = (action: PictureAction) => void;
/** Where each question's first control is, for the picture's focus. */
type Hold = (at: string, widget: Gtk.Widget | null) => void;

/** A contact or a link pressed: the system opens it. */
const openAway = (address: string) => void Gtk.UriLauncher.new(address).launch(null).catch(() => undefined);

/** `foot`: what the app has under the form, for whoever can edit it. */
export function TableForm({ foot, ...props }: TableFormProps & { foot?: ReactNode }) {
  const { picture, act } = useFormPicture({ onOpen: openAway, paged: true, ...props });

  const widgets = useRef(new Map<string, Gtk.Widget>());
  const hold: Hold = (at, widget) => {
    if (widget) {
      if (!widgets.current.has(at)) widgets.current.set(at, widget);
    } else widgets.current.delete(at);
  };
  const scroller = useRef<Gtk.ScrolledWindow | null>(null);
  const page = useRef<Gtk.Box | null>(null);
  const n = picture.focus?.n;
  useEffect(() => {
    const { focus } = picture;
    const widget = focus && widgets.current.get(focus.at);
    if (!widget) return;
    // The scrolled window brings the focused row into view: a question is that row, but a piece of text is all under it.
    widget.grabFocus();
    // And the start is its title and all, not only its link.
    const whole = focus.at === TOP ? page.current?.getFirstChild() : focus.at.startsWith("#") ? widget : null;
    if (whole && scroller.current && page.current) return showFromTop(scroller.current, page.current, whole);
    // Asked for afresh each time its count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  // Each step from its top.
  const step = picture.step?.id;
  useEffect(() => {
    if (step !== undefined) scroller.current?.getVadjustment().setValue(0);
  }, [step]);

  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL}>
      {/* Both classes: this takes the place of the bar's own, and it has no height without "horizontal". */}
      {picture.progress !== undefined ? <GtkProgressBar fraction={picture.progress} accessibleLabel={FORM_WORDS.steps.progress} cssClasses={["osd", "horizontal"]} /> : null}
      <GtkScrolledWindow ref={scroller} vexpand hexpand hscrollbarPolicy={Gtk.PolicyType.NEVER}>
        <AdwClamp maximumSize={640} tighteningThreshold={480}>
          <GtkBox ref={page} orientation={Gtk.Orientation.VERTICAL} spacing={24} marginTop={24} marginBottom={32} marginStart={12} marginEnd={12}>
            {props.bare ? null : <Heading picture={picture} act={act} hold={hold} />}
            <Body picture={picture} act={act} hold={hold} />
            {foot}
          </GtkBox>
        </AdwClamp>
      </GtkScrolledWindow>
      {picture.information?.open ? <InformationDialog information={picture.information} act={act} /> : null}
    </GtkBox>
  );
}

/**
 * Scroll so that `widget` is at the top of what's seen, and keep it there while what it has just opened gets its place,
 * which takes more than one layout. It ends once anything else scrolls the form.
 */
function showFromTop(scroller: Gtk.ScrolledWindow, page: Gtk.Widget, widget: Gtk.Widget): () => void {
  const down = scroller.getVadjustment();
  let put: number | null = null;
  let soon: ReturnType<typeof setTimeout> | null = null;
  const end = () => {
    if (soon) clearTimeout(soon);
    down.off("changed", changed);
  };
  const place = () => {
    soon = null;
    if (put !== null && Math.abs(down.getValue() - put) > 1) return end();
    const [known, bounds] = widget.computeBounds(page);
    if (!known) return;
    down.setValue(page.getMarginTop() + bounds.getY() - ABOVE);
    put = down.getValue();
  };
  // Said in the middle of a layout, when the widgets are still where they were: so after it.
  const changed = () => {
    soon ??= setTimeout(place, 0);
  };
  down.on("changed", changed);
  changed();
  return end;
}
/** The room left above it. */
const ABOVE = 12;

function Heading({ picture, act, hold }: { picture: FormPicture; act: Act; hold: Hold }) {
  const { start, information } = picture;
  const note = picture.note && !picture.sent && !picture.message ? picture.note : undefined;
  // A step after the first has a heading of its own (StepHead, or its one question's).
  if (!picture.title && !picture.preview && !note) return null;
  const about = () => act({ type: "within", to: INFORMATION, from: TOP });
  // Whoever is asking: pressed, how to reach them, and the rest of what's told.
  const asker = information ? start?.lines.find((line) => line.icon === "person") : undefined;
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      {picture.title ? <GtkLabel label={picture.title} xalign={0} wrap cssClasses={["title-1"]} /> : null}
      {picture.description?.map((p, i) => <GtkLabel key={i} label={p} xalign={0} wrap cssClasses={["dim-label"]} />)}
      {asker && information ? (
        <AdwPreferencesGroup marginTop={4} marginBottom={4}>
          <InformationRowButton at={TOP} title={rowWords(asker)} press={about} hold={hold} spoken={`${rowWords(asker)}. ${information.title}`} icon="avatar-default-symbolic" />
        </AdwPreferencesGroup>
      ) : null}
      {start?.lines.map((line, i) => (line === asker ? null : <GtkLabel key={`start-${i}`} label={rowWords(line)} xalign={0} wrap />))}
      {start?.link && !asker ? <GtkButton ref={(w: Gtk.Button | null) => hold(TOP, w)} label={start.link.label} halign={Gtk.Align.START} cssClasses={["flat", "accent"]} onClicked={about} /> : null}
      {picture.preview ? <GtkLabel label={picture.preview} xalign={0} wrap cssClasses={["caption", "dim-label"]} /> : null}
      {note ? <GtkLabel label={note} xalign={0} wrap cssClasses={["caption", "dim-label"]} /> : null}
    </GtkBox>
  );
}

function Body({ picture, act, hold }: { picture: FormPicture; act: Act; hold: Hold }) {
  if (picture.sent) {
    const { paragraphs, note, another } = picture.sent;
    return (
      <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={12}>
        <GtkBox spacing={12}>
          <GtkImage iconName="object-select-symbolic" pixelSize={24} valign={Gtk.Align.START} cssClasses={["success"]} />
          <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={8} hexpand>
            {paragraphs.map((p, i) => (
              <GtkLabel key={i} label={p} xalign={0} wrap />
            ))}
            {note ? <GtkLabel label={note} xalign={0} wrap cssClasses={["dim-label"]} /> : null}
          </GtkBox>
        </GtkBox>
        {another ? <GtkButton label={another} halign={Gtk.Align.START} onClicked={() => act({ type: "another" })} /> : null}
        <Information picture={picture} act={act} hold={hold} />
      </GtkBox>
    );
  }
  if (picture.message)
    return (
      <>
        <GtkLabel label={picture.message} xalign={0} wrap cssClasses={["dim-label"]} />
        <Information picture={picture} act={act} hold={hold} />
      </>
    );
  const { consent, send, step } = picture;
  // One question on its own step: its words are the step's heading.
  const alone = !!step && picture.sections.length === 1 && !!picture.sections[0]!.header;
  return (
    <>
      {step && !alone && (step.count || step.title) ? <StepHead step={step} /> : null}
      {picture.sections.map((s) => (
        <Question key={s.id} section={s} act={act} hold={hold} {...(alone ? { alone: { count: step.count } } : {})} />
      ))}
      {consent ? (
        <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={6}>
          <AdwPreferencesGroup>
            <AdwSwitchRow useMarkup={false} title={consent.paragraphs.join("\n\n")} titleLines={0} active={consent.on} onNotifyActive={(on) => on !== consent.on && act({ type: "consent", on: !!on })} />
          </AdwPreferencesGroup>
          {consent.wrong ? <Wrong text={consent.wrong} /> : null}
        </GtkBox>
      ) : null}
      <Information picture={picture} act={act} hold={hold} />
      {step || send ? (
        <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={12}>
          {/* What's done here, and the way back before it. Next stays the same button from step to step, so the keyboard stays on it. */}
          <GtkBox spacing={12} halign={Gtk.Align.CENTER}>
            {step?.back ? <GtkButton key="back" label={step.back} sensitive={!send?.sending} cssClasses={["pill"]} onClicked={() => act({ type: "previous" })} /> : null}
            {step?.next ? <GtkButton key="next" label={step.next} cssClasses={["suggested-action", "pill"]} onClicked={() => act({ type: "next" })} /> : null}
            {send ? <GtkButton key="send" label={send.label} sensitive={send.enabled} cssClasses={["suggested-action", "pill"]} onClicked={() => act({ type: "send" })} /> : null}
          </GtkBox>
          {/* One line: how many need another look. Each says so itself, and Send went to the first. */}
          {send?.summary ? <Wrong text={send.summary} center /> : send?.failure ? <Wrong text={send.failure} center /> : send?.why ? <GtkLabel label={send.why} wrap justify={Gtk.Justification.CENTER} cssClasses={["caption", "dim-label"]} /> : null}
        </GtkBox>
      ) : null}
    </>
  );
}

/** A folded piece's title, which opens and closes it. */
function Fold({ title, open, toggle }: { title: string; open: boolean; toggle: () => void }) {
  return <AdwActionRow useMarkup={false} title={title} titleLines={0} activatable onActivated={toggle} suffix={<GtkImage iconName={open ? "pan-down-symbolic" : "pan-end-symbolic"} />} />;
}

/** How far along a step is, or what the last one is for. */
function StepHead({ step }: { step: NonNullable<FormPicture["step"]> }) {
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={4}>
      {step.count ? <GtkLabel label={step.count} xalign={0} cssClasses={COUNT} /> : null}
      {step.title ? <GtkLabel label={step.title} xalign={0} wrap cssClasses={["title-2"]} /> : null}
      {step.text ? <GtkLabel label={step.text} xalign={0} wrap cssClasses={["dim-label"]} /> : null}
    </GtkBox>
  );
}
const COUNT = ["caption", "dim-label", "numeric"];

/** A row that opens what the form says of itself. */
function InformationRowButton({ at, title, inside, spoken, icon, press, hold }: { at: string; title: string; inside?: string; spoken: string; icon?: string; press: () => void; hold: Hold }) {
  return (
    <AdwActionRow
      ref={(w: Adw.ActionRow | null) => hold(at, w)}
      useMarkup={false}
      title={title}
      titleLines={0}
      subtitleLines={0}
      accessibleLabel={spoken}
      {...(inside ? { subtitle: inside } : {})}
      {...(icon ? { prefix: <GtkImage iconName={icon} /> } : {})}
      activatable
      onActivated={press}
      suffix={<GtkImage iconName="help-about-symbolic" />}
    />
  );
}

/** The way to what the form says of itself, above Send and once it's sent. */
function Information({ picture, act, hold }: { picture: FormPicture; act: Act; hold: Hold }) {
  const { information } = picture;
  if (!information || information.away) return null;
  const { at, title, inside } = information;
  return (
    <AdwPreferencesGroup>
      <InformationRowButton at={at} title={title} inside={inside} spoken={`${title}. ${inside}`} press={() => act({ type: "within", to: INFORMATION, from: at })} hold={hold} />
    </AdwPreferencesGroup>
  );
}

/**
 * Who is asking and what happens to the answers, in a dialog over the form, so nobody loses their place: what they
 * wrote, then what the app says, each under whose it is. Plain text throughout, never markup: it's someone else's.
 */
function InformationDialog({ information, act }: { information: NonNullable<FormPicture["information"]>; act: Act }) {
  const { title, groups } = information;
  return (
    <AdwDialog title={title} contentWidth={480} contentHeight={560} onClosed={() => act({ type: "fold", to: INFORMATION })}>
      <AdwToolbarView topBar={<AdwHeaderBar />}>
        <GtkScrolledWindow vexpand hscrollbarPolicy={Gtk.PolicyType.NEVER}>
          <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={24} marginTop={12} marginBottom={24} marginStart={12} marginEnd={12}>
            {groups.map((group) => (
              <GtkBox key={group.title} orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                {/* Labels of its own: a preferences group reads its title as markup, and these have someone else's words in them. */}
                <GtkLabel label={group.title} xalign={0} wrap cssClasses={["heading"]} />
                <AdwPreferencesGroup>
                  {group.rows.map((row, i) => {
                    const { opens } = row;
                    const under = opens ? row.goesTo : undefined;
                    return (
                      <AdwActionRow
                        key={i}
                        useMarkup={false}
                        title={row.label ?? row.text}
                        titleLines={0}
                        subtitleLines={0}
                        {...(row.label ? { subtitle: row.text, cssClasses: ["property"] } : under && under !== row.text ? { subtitle: under } : {})}
                        {...(opens ? { activatable: true, onActivated: () => act({ type: "open", address: opens }), suffix: <GtkImage iconName="go-next-symbolic" /> } : {})}
                      />
                    );
                  })}
                </AdwPreferencesGroup>
                {group.note ? <GtkLabel label={group.note} xalign={0} wrap cssClasses={["caption", "dim-label"]} /> : null}
              </GtkBox>
            ))}
          </GtkBox>
        </GtkScrolledWindow>
      </AdwToolbarView>
    </AdwDialog>
  );
}

/** What's wrong, in the system's error colour. */
function Wrong({ text, center = false }: { text: string; center?: boolean }) {
  return (
    <GtkBox spacing={6} halign={center ? Gtk.Align.CENTER : Gtk.Align.FILL}>
      <GtkImage iconName="dialog-error-symbolic" valign={Gtk.Align.START} cssClasses={["error"]} />
      <GtkLabel label={text} xalign={0} wrap hexpand={!center} cssClasses={["error", "caption"]} />
    </GtkBox>
  );
}

/** `alone`: the only one on its step, whose words are the step's heading, and which that is. */
function Question({ section, act, hold, alone }: { section: PictureSection; act: Act; hold: Hold; alone?: { count: string | undefined } }) {
  const wrong = section.wrong !== undefined;
  const { fold } = section;
  const text = !fold && section.rows.every((row) => row.kind === "note" && row.own);
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={6}>
      {/* A folded section's title is its first row, so there's no heading to say it twice. */}
      {alone?.count ? <GtkLabel label={alone.count} xalign={0} cssClasses={COUNT} /> : null}
      {section.header && !fold ? <GtkLabel label={section.header} xalign={0} wrap cssClasses={[alone ? "title-2" : "heading"]} /> : null}
      {text ? (
        // Words of the form's own, on the page: in a box they look like an answer not given yet.
        section.rows.map((row, i) => (row.kind === "note" ? <GtkLabel key={i} label={row.text} xalign={0} wrap /> : null))
      ) : (
        <AdwPreferencesGroup>
          {fold ? <Fold title={fold.title} open={fold.open} toggle={() => act({ type: "fold", to: section.at.slice(1) })} /> : null}
          {(fold && !fold.open ? [] : section.rows).map((row, i) => (
            <Row key={i} row={row} wrong={wrong} act={act} hold={hold} />
          ))}
        </AdwPreferencesGroup>
      )}
      {section.help ? <GtkLabel label={section.help} xalign={0} wrap cssClasses={["caption", "dim-label"]} /> : null}
      {section.sentAs ? <GtkLabel label={section.sentAs} xalign={0} wrap wrapMode={Pango.WrapMode.WORD_CHAR} selectable cssClasses={["caption", "dim-label"]} /> : null}
      {section.room ? <GtkLabel label={section.room.text} accessibleLabel={section.room.spoken} xalign={0} wrap cssClasses={["caption", section.room.over ? "error" : "dim-label"]} /> : null}
      {section.wrong ? <Wrong text={section.wrong} /> : null}
    </GtkBox>
  );
}

/** Focus coming and going, for when what's wrong with a question is said. */
function focusOf(at: string, act: Act) {
  return <GtkEventControllerFocus onEnter={() => act({ type: "focus", at, focused: true })} onLeave={() => act({ type: "focus", at, focused: false })} />;
}

function Row({ row, wrong, act, hold }: { row: PictureRow; wrong: boolean; act: Act; hold: Hold }) {
  const pictures = useChoicePictures();
  const dark = useDark();
  switch (row.kind) {
    case "note":
      return <AdwActionRow useMarkup={false} title={row.text} titleLines={0} cssClasses={["dim-label"]} />;
    case "toggle":
      return (
        <AdwSwitchRow
          ref={(w: Adw.SwitchRow | null) => hold(row.at, w)}
          useMarkup={false}
          title={row.label}
          titleLines={0}
          active={row.on}
          onNotifyActive={(on) => !!on !== row.on && act({ type: "toggle", at: row.at, on: !!on })}
        />
      );
    case "options": {
      const looks = row.options.map((o) => choiceLook(o, pictures));
      return (
        <>
          {row.options.map((o, i) => (
            <AdwActionRow
              key={o.value}
              ref={i === 0 ? (w: Adw.ActionRow | null) => hold(row.at, w) : undefined}
              useMarkup={false}
              title={o.label}
              titleLines={0}
              {...(hasMarks(looks) ? { prefix: <ChoiceMark {...looks[i]!} marked={hasIcons(looks) || hasPictures(looks)} dark={dark} /> } : {})}
              activatable
              onActivated={() => act({ type: "choose", at: row.at, value: o.value })}
              suffix={<GtkImage iconName="object-select-symbolic" opacity={o.on ? 1 : 0} />}
            />
          ))}
          {row.clear ? <AdwButtonRow useMarkup={false} title={row.clear} onActivated={() => act({ type: "clear", at: row.at })} /> : null}
        </>
      );
    }
    case "menu":
      return <Menu row={row} act={act} hold={hold} />;
    case "date":
      // Typed as the picture keeps it (2027-03-04, 19:30): libadwaita has no date row.
      return <Typed key={`${row.at}:${row.mode}`} row={{ kind: "text", at: row.at, key: row.at, seed: row.draft, placeholder: row.label, keyboard: row.mode === "time" ? "integer" : "default", capitalize: "never", autocorrect: false, several: false }} wrong={wrong} act={(a) => act(a.type === "text" ? { type: "date", at: a.at, draft: a.text } : a)} hold={hold} />;
    case "pair":
      return (
        <>
          <Row row={row.parts[0]} wrong={wrong} act={act} hold={hold} />
          <Row row={row.parts[1]} wrong={wrong} act={act} hold={hold} />
        </>
      );
    case "text":
      return row.several ? <Lines key={row.key} row={row} act={act} hold={hold} /> : <Typed key={row.key} row={row} wrong={wrong} act={act} hold={hold} />;
  }
}

function Menu({ row, act, hold }: { row: Extract<PictureRow, { kind: "menu" }>; act: Act; hold: Hold }) {
  const at = Math.max(0, row.options.findIndex((o) => o.value === row.value));
  const labels = row.options.map((o) => o.label);
  const dark = useDark();
  const pictures = useChoicePictures();
  const ref = useSelected<Adw.ComboRow>(at, labels.join("\u0000"));
  return (
    <AdwComboRow
      ref={(w: Adw.ComboRow | null) => {
        ref.current = w;
        hold(row.at, w);
      }}
      useMarkup={false}
      title={row.label}
      {...choiceFactory(row.options.map(({ value, label, ...o }) => ({ value, label, ...choiceLook(o, pictures) })), dark)}
      model={<StringList strings={labels} />}
      selected={at}
      onNotifySelected={(index) => {
        if (index === null || index === at || !row.options[index]) return;
        act({ type: "menu", at: row.at, value: row.options[index].value, ...(row.part ? { part: row.part } : {}) });
      }}
    />
  );
}

/** One line typed: its text is the row's own once seeded, and the form hears each change. */
function Typed({ row, wrong, act, hold }: { row: Extract<PictureRow, { kind: "text" }>; wrong: boolean; act: Act; hold: Hold }) {
  const [seed] = useState(row.seed);
  // Part of a two-part answer (a year, an amount): its own kind of change.
  const part = row.label !== undefined;
  const { returns } = row;
  // The question to start at: the dialog's own choice would be its first button.
  // As it's first shown: before that, the form isn't in its dialog yet.
  const started = useRef(false);
  const start = (w: Adw.EntryRow) => {
    if (started.current || !row.autoFocus) return;
    started.current = true;
    startAt(w);
  };
  return (
    <AdwEntryRow
      ref={(w: Adw.EntryRow | null) => hold(row.at, w)}
      onMap={start}
      useMarkup={false}
      title={row.placeholder}
      text={seed}
      inputPurpose={PURPOSE[row.keyboard] ?? Gtk.InputPurpose.FREE_FORM}
      inputHints={hintsOf(row)}
      {...(row.maxLength !== undefined ? { maxLength: row.maxLength } : {})}
      cssClasses={wrong ? ["error"] : []}
      onChanged={(w) => {
        const text = w.getText();
        act(part ? { type: "part", at: row.at, text } : { type: "text", at: row.at, text });
      }}
      onEntryActivated={returns ? () => act({ type: "return", at: row.at }) : undefined}
      controllers={focusOf(row.at, act)}
    />
  );
}

/** Several lines typed (or one item a line): a text view in the group's box. */
function Lines({ row, act, hold }: { row: Extract<PictureRow, { kind: "text" }>; act: Act; hold: Hold }) {
  const [seed] = useState(row.seed);
  const view = useRef<Gtk.TextView | null>(null);
  useEffect(() => growWithText(view.current), []);
  return (
    <GtkListBoxRow activatable={false} selectable={false}>
      <GtkTextView
        ref={(w: Gtk.TextView | null) => {
          view.current = w;
          hold(row.at, w);
        }}
        wrapMode={Gtk.WrapMode.WORD_CHAR}
        acceptsTab={false}
        topMargin={12}
        bottomMargin={12}
        leftMargin={12}
        rightMargin={12}
        heightRequest={96}
        inputHints={hintsOf(row)}
        cssClasses={["inline"]}
        tooltipText={row.placeholder}
        controllers={focusOf(row.at, act)}
      >
        <GtkTextBuffer text={seed} onChanged={(buffer) => act({ type: "text", at: row.at, text: buffer.text })} />
      </GtkTextView>
    </GtkListBoxRow>
  );
}

const PURPOSE: Record<Extract<PictureRow, { kind: "text" }>["keyboard"], Gtk.InputPurpose> = {
  default: Gtk.InputPurpose.FREE_FORM,
  email: Gtk.InputPurpose.EMAIL,
  url: Gtk.InputPurpose.URL,
  phone: Gtk.InputPurpose.PHONE,
  integer: Gtk.InputPurpose.DIGITS,
  decimal: Gtk.InputPurpose.NUMBER,
  signed: Gtk.InputPurpose.NUMBER,
};

function hintsOf(row: Extract<PictureRow, { kind: "text" }>): Gtk.InputHints {
  let flags = row.autocorrect ? Gtk.InputHints.SPELLCHECK | Gtk.InputHints.WORD_COMPLETION : Gtk.InputHints.NO_SPELLCHECK;
  if (row.capitalize === "sentences") flags |= Gtk.InputHints.UPPERCASE_SENTENCES;
  if (row.capitalize === "words") flags |= Gtk.InputHints.UPPERCASE_WORDS;
  return flags as Gtk.InputHints;
}
