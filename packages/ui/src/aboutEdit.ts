// Writing what a form tells people before they send it (SPEC section 4,
// "Who's asking"), in its settings: what's asked of whoever makes the form, in
// plain words with an example of each, as the rows every platform's settings
// draw. Free of any renderer, as shared.ts.

import { addressOf, formDefinition, missingForPublic, wordingId, type FormDefinition, type PublicPart, type TableSchema, type View, type ViewFormAbout, type ViewFormLink, type ViewFormSection } from "@workspace.sh/table-core";

import type { SettingsRow, SettingsSection } from "./controlSlots";
import { personalDetails } from "./formInformation";
import { FORM_WORDS, formFormat } from "./formWords";
import { addTextPatch, plainWords, sectionPatch, withSaid } from "./viewEdit";

/** One thing whoever makes a form is asked for: its line of help and its example, and the most characters it's shown with. */
interface AboutField {
  key: "who" | "contact" | "why" | "law" | "must_answer" | "passed_on" | "complain";
  title: string;
  label: string;
  help: string;
  example: string;
  most: number;
  needed?: true;
}

export const ABOUT_FIELDS: readonly AboutField[] = [
  { key: "who", title: "Who’s Asking", label: "Name", help: "The person or organisation people will know you by.", example: "Example Studio", most: 80, needed: true },
  { key: "contact", title: "Contact", label: "Email, phone or web address", help: "How people can reach you without this form, to ask about their answers or have them erased.", example: "hello@example.org", most: 254, needed: true },
  { key: "why", title: "Why You’re Asking", label: "Why", help: "What you’ll use the answers for, in a line or two.", example: "To choose who to invite first, and to write to them.", most: 500, needed: true },
  { key: "law", title: "The Reason in Law", label: "Reason", help: "What lets you ask for this, in plain words. If you’re not sure, ask someone who knows the law where you are.", example: "You agree to it by sending this form, and you can change your mind.", most: 500 },
  { key: "must_answer", title: "Whether They Have to Answer", label: "Do they have to?", help: "Say if any answer is needed, and what happens without it.", example: "You don’t have to answer. Without an email address, we can’t write back.", most: 500 },
  { key: "passed_on", title: "Who Else Gets Answers", label: "Passed on to", help: "Anyone you pass answers to, and any other country they go to.", example: "Our printers, who are in another country, get your name and address.", most: 500 },
  { key: "complain", title: "Where to Complain", label: "Complain to", help: "Who people can go to if they’re unhappy with how you use their answers.", example: "The data protection office where you live.", most: 500 },
];

/** How long answers can be kept, as a form's settings offer it. */
const RETAIN_CHOICES = ["P30D", "P3M", "P6M", "P1Y", "P2Y", "P5Y", "until_deleted"] as const;

/**
 * What choosing how long means. In a workspace an answer is erased by itself after its last day; a table that isn't
 * in one has nobody but the person who keeps it to do that.
 */
export const RETAIN_NOTE = "People are told this. It’s counted from when each answer arrives, and in a workspace each is then erased for good, the next time one of your devices opens the app. In a table that isn’t in one, erase them yourself when their time is up.";

/** What a form still has to say before anyone can be given its link, as a list says it. */
export const MISSING_WORDS: Record<PublicPart, string> = { who: "who’s asking", contact: "a contact", why: "why", retain: "how long answers are kept" };

/** The form as people will be given it, for what it says and asks; null while its table can't make one. */
function definitionOf(view: View, schema: TableSchema): FormDefinition | null {
  try {
    return formDefinition(schema, view);
  } catch {
    return null;
  }
}

/** What the settings' row that opens all this says: whose form it is, or what's missing. */
export function aboutSummary(view: View, schema: TableSchema): string {
  const form = definitionOf(view, schema);
  const missing = form ? missingForPublic(form) : [];
  if (missing.length === 0) return form?.about?.who ?? "";
  return missing.length === 4 ? "Nothing yet" : `Missing: ${missing.map((m) => MISSING_WORDS[m]).join(", ")}`;
}

/** Said to whoever makes the form: the personal details it's known to ask for. */
export function personalNote(view: View, schema: TableSchema): string {
  const form = definitionOf(view, schema);
  const asked = form ? personalDetails(form).map((what) => FORM_WORDS.information.details[what]) : [];
  const which = asked.length > 1 ? `${asked.slice(0, -1).join(", ")} and ${asked.at(-1)}` : asked[0];
  return which ? `This form asks people for personal details: their ${which}. They’re told so.` : "";
}

/** One part of what a form says, kept as it's typed. */
export function aboutPatch(view: View, key: AboutField["key"] | "links", value: string | ViewFormLink[] | undefined): Partial<View> {
  const about = withSaid<ViewFormAbout>(view.form?.about, key, Array.isArray(value) && value.length === 0 ? undefined : value);
  return { form: withSaid(view.form, "about", about) };
}

export function retainPatch(view: View, value: string): Partial<View> {
  return { form: withSaid(view.form, "retain", value) };
}

/** The answers a form has already that keep a longer time than it gives new ones. */
export interface OlderAnswers {
  count: number;
  /** Give them the form's time too, once it's been asked about. Absent for whoever may not erase: it is erasing them, only later. */
  apply?: () => void;
}

function olderRows(older: OlderAnswers | undefined): SettingsRow[] {
  if (!older || older.count === 0) return [];
  const n = older.count === 1 ? "1 older answer" : `${older.count.toLocaleString("en")} older answers`;
  const said: SettingsRow = { kind: "info", id: "retain-older", label: `${n} ${older.count === 1 ? "keeps" : "keep"} the longer time`, value: older.apply ? "" : "A Manager can change that" };
  return older.apply ? [said, { kind: "action", id: "retain-older-apply", label: older.count === 1 ? "Shorten Its Time Too…" : "Shorten Their Time Too…", onPress: older.apply }] : [said];
}

/** What a form says of keeping one longer, for those who have to be able to. */
export const RETAIN_LONGER_NOTE = "Say when you may need to keep one for longer. People are told this too. Without it, no answer can be kept past its time.";
const RETAIN_LONGER_EXAMPLE = "If there’s a complaint about it, until that is settled.";

export function retainLongerPatch(view: View, value: string): Partial<View> {
  return { form: withSaid(view.form, "retain_longer", value) };
}

const retainWords = (value: string): string => (value === "until_deleted" ? "Until we delete them" : formFormat("en-GB").bound("duration", value));

/** Longer text begun: folded above Send, with a title to open it by. Its id is what its page is opened by. */
export function longerTextPatch(view: View): { patch: Partial<View>; id: string } {
  const added = addTextPatch(view, { title: "How we use your answers", text: "" })!;
  const id = added.form!.sections!.at(-1)!.id;
  return { patch: sectionPatch({ ...view, ...added }, id, { folded: true }), id };
}

/** Everything a form tells people, as its settings ask for it. `openText`: opens a piece of text's own page. */
export function aboutSections({ view, onChange, openText, older }: { view: View; onChange: (patch: Partial<View>) => void; openText?: (id: string) => void; older?: OlderAnswers | undefined }): SettingsSection[] {
  const about = view.form?.about ?? {};
  const links = Array.isArray(about.links) ? about.links : [];
  const field = (f: AboutField): SettingsSection => {
    const value = typeof about[f.key] === "string" ? about[f.key]! : "";
    const over = [...value.trim()].length - f.most;
    const wrong =
      over > 0
        ? `This is ${over} ${over === 1 ? "character" : "characters"} too long, so people don’t see it.`
        : f.key === "contact" && value.trim() && addressOf(value) === null
          ? "People can’t use this. Give an email address, a phone number or a web address."
          : undefined;
    return {
      id: `about-${f.key}`,
      title: f.needed ? f.title : `${f.title} (Optional)`,
      footer: wrong ?? `${f.help} For example, “${f.example}”`,
      rows: [{ kind: "text", id: `about-${f.key}`, label: f.label, value, placeholder: f.label, ...(f.most >= 500 ? { grows: true } : {}), onChange: (next) => onChange(aboutPatch(view, f.key, next)) }],
    };
  };
  const kept = view.form?.retain ?? "";
  const retain: SettingsSection = {
    id: "retain",
    title: "How Long You Keep Answers",
    footer: `${RETAIN_NOTE} For example, “1 year”`,
    rows: [
      {
        kind: "choice",
        id: "retain",
        label: "Keep for",
        value: kept,
        options: [{ value: "", label: "Choose…" }, ...[...new Set<string>([...RETAIN_CHOICES, ...(kept ? [kept] : [])])].map((value) => ({ value, label: retainWords(value) }))],
        onChange: (value) => onChange(retainPatch(view, value)),
      },
      ...olderRows(older),
    ],
  };
  // Only a length of time can be gone past.
  const keptLonger: SettingsSection[] = !kept.startsWith("P")
    ? []
    : [
        {
          id: "retain-longer",
          title: "When You May Keep One Longer (Optional)",
          footer: `${RETAIN_LONGER_NOTE} For example, “${RETAIN_LONGER_EXAMPLE}”`,
          rows: [{ kind: "text", id: "retain-longer", label: "Kept longer when", value: typeof view.form?.retain_longer === "string" ? view.form.retain_longer : "", placeholder: "Kept longer when", grows: true, onChange: (value) => onChange(retainLongerPatch(view, value)) }],
        },
      ];
  const setLink = (i: number, change: ViewFormLink) => onChange(aboutPatch(view, "links", links.map((l, j) => (j === i ? { ...l, ...change } : l))));
  const goesNowhere = links.some((l) => l.address?.trim() && !addressOf(l.address)?.startsWith("https://"));
  const unfinished = links.some((l) => !l.address?.trim() || !l.title?.trim());
  const pages: SettingsSection = {
    id: "about-links",
    title: "Links (Optional)",
    footer: goesNowhere
      ? "A link needs a whole web address, like https://example.org/privacy. Until then people don’t see it."
      : unfinished
        ? "A link needs its words and its address. Until then people don’t see it."
        : "A privacy policy, terms, or anything else worth reading. People see where a link goes, and it opens only when they press it. For example, “Privacy policy”, https://example.org/privacy",
    rows: [
      ...links.flatMap((l, i): SettingsRow[] => [
        { kind: "text", id: `about-link-${i}-title`, label: "Words", value: l.title ?? "", placeholder: "Privacy policy", follows: true, onChange: (title) => setLink(i, { title }) },
        { kind: "text", id: `about-link-${i}-address`, label: "Web address", value: l.address ?? "", placeholder: "https://", follows: true, onChange: (address) => setLink(i, { address: address.trim() }) },
        { kind: "action", id: `about-link-${i}-remove`, label: "Remove Link", role: "destructive", onPress: () => onChange(aboutPatch(view, "links", links.filter((_, j) => j !== i))) },
      ]),
      ...(links.length < 10 ? [{ kind: "action" as const, id: "about-link-add", label: "Add Link", role: "add" as const, onPress: () => onChange(aboutPatch(view, "links", [...links, { title: "", address: "" }])) }] : []),
    ],
  };
  const longer: SettingsSection[] = openText
    ? [
        {
          id: "about-text",
          title: "Longer Text (Optional)",
          footer: "A privacy notice, for example. It’s written in Markdown or copied from a file, and folded above Send until someone opens it.",
          rows: [
            {
              kind: "action",
              id: "about-text-add",
              label: "Add Longer Text",
              role: "add",
              onPress: () => {
                const { patch, id } = longerTextPatch(view);
                onChange(patch);
                openText(id);
              },
            },
          ],
        },
      ]
    : [];
  const [who, contact, why, ...optional] = ABOUT_FIELDS;
  return [field(who!), field(contact!), field(why!), retain, ...keptLonger, ...optional.map(field), pages, ...longer];
}

// ─── Text copied from a file ───

/** The Markdown files beside the table, for text to be copied from: their names, and one's words. The host's, which knows where the table is. */
export interface TextFiles {
  list(): Promise<string[]>;
  /** Null when it isn't there any more. */
  read(file: string): Promise<string | null>;
}

/** A piece of text set to a file's words, remembering which file and which words. */
export function copyPatch(view: View, id: string, file: string, text: string): Partial<View> {
  const written = text.trim();
  const sections = (view.form?.sections ?? []).map((s): ViewFormSection => (s.id === id ? { ...s, text: written, from: { file, id: wordingId(written) } } : s));
  return { form: { ...view.form, sections } };
}

/** Whether the file a piece of text was copied from says something else now. Only the file is compared: the text may have been changed here since, which is its maker's to do. */
export function fileChanged(section: ViewFormSection, now: string | null): boolean {
  return now !== null && now.trim() !== "" && section.from !== undefined && wordingId(now.trim()) !== section.from.id;
}

/** Where a piece of text is copied from a file, and copied again: rows for its page. */
export function copyRows({ section, files, changed, copy }: { section: ViewFormSection; files: readonly string[]; changed: boolean; copy: (file: string) => void }): SettingsRow[] {
  const from = section.from?.file;
  if (files.length === 0 && !changed) return [];
  return [
    ...(changed && from ? [{ kind: "info" as const, id: `text-changed-${section.id}`, label: `${from} has changed`, value: "since it was copied" }, { kind: "action" as const, id: `text-update-${section.id}`, label: "Copy It Again", onPress: () => copy(from) }] : []),
    ...(files.length > 0
      ? [
          {
            kind: "choice" as const,
            id: `text-from-${section.id}`,
            label: "Copy from a file",
            value: from && files.includes(from) ? from : "",
            options: [{ value: "", label: plainWords(section.text ?? "") ? "Written here" : "Choose…" }, ...files.map((file) => ({ value: file, label: file }))],
            onChange: (file: string) => file && copy(file),
          },
        ]
      : []),
  ];
}
