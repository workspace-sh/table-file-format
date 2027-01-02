// Every word a form says by itself, in one place: what isn't here is the
// form's own (its labels, help and markdown) and is shown as written. An app
// in another language hands TableForm a FormWords of its own; whatever draws
// the form says the same things. Sentence case, no exclamation marks, and a
// problem says what to do, never which rule was broken. Free of any renderer,
// as shared.ts.

import type { ContactDetails, FormDefinition, FormField, PersonalDetail, ProfileService } from "@workspace.sh/table-core";

import { formControl, namedServices, type FormTrouble } from "./formFill";

export type DurationUnit = "minutes" | "hours" | "days" | "weeks" | "months" | "years";

/** How values are written in words: numbers and dates as the reader writes them. */
export interface FormFormat {
  number(n: number): string;
  /** A bound as stored ("2026-05-01", "09:30:00") in words, for the field's type. */
  bound(type: FormField["type"], limit: string | number): string;
}

export interface FormWords {
  /** Beside a question that can be left empty. */
  optional: string;
  /** Beside a question that has to be answered, where only those are marked: a sheet for adding a row. */
  needed: string;
  /** Takes a filled-in date or time away again. */
  clearDate: string;
  /** Above the questions: which have to be answered. */
  skipOptional: string;
  /** Where a link within the form was followed from, to go back to: a section by its title, or one without. */
  backTo(title: string): string;
  back: string;
  backToStart: string;
  backToConsent: string;
  answerAll: string;

  send: string;
  sending: string;
  sendAnother: string;
  /** In place of the form once sent, when it has no `confirmation` of its own. */
  confirmation: string;
  alreadySent: string;
  closed: string;
  /** It closed between opening it and sending. */
  closedSince: string;
  noFields: string;
  notSent: string;
  /** It asks for something nobody can answer here, so it can't be sent. */
  cannotSend: string;
  unsupported: Record<NonNullable<FormField["unsupported"]>, string>;
  /** After `unsupported`, on a question that can be left empty. */
  withoutIt: string;

  preview: string;
  previewAdds: string;
  previewLooks: string;
  /** Under Send, where this form can't be sent: its answers can be looked at here, not added to. */
  viewOnly: string;
  /** In a preview: one of the form's `hold` rules kept the entry out of the table. */
  previewHeld: string;

  chooseOne: string;
  clearAnswer: string;
  yes: string;
  no: string;
  month: string;
  year: string;
  amount: string;
  unit: string;
  units: Record<DurationUnit, string>;
  /** Beside a profile's name or link: which service it's on. */
  service: string;
  chooseService: string;
  services: Record<ProfileService, string>;
  /** Under a question that asks for a profile: what to write. */
  profileHint(field: FormField): string;
  /** What's typed, as it will be sent. */
  sentAs(value: string): string;
  /** What to do about a profile or a phone number that can't be read as one. */
  contact(field: FormField, why: ContactDetails): string;
  localTime: string;
  onePerLine: string;
  /** Where a date is picked with the platform's own control, which always shows one: the switch that says one is given. */
  giveDate: Record<"date" | "time" | "datetime", string>;
  charactersLeft(left: number): string;
  /** The same where there's only room for the count: "740/1,000". It's spoken as `charactersLeft`. */
  charactersOf(left: number, most: number): string;
  charactersOver(over: number): string;

  /** What someone is told before they send (formInformation.ts). A name or a detail in these is already written as it goes in a sentence. */
  information: {
    /** Its title while it's folded, and the link to it by the start. */
    title: string;
    /** What's inside, under its title while it's folded. */
    inside: string;
    /** The same, where the form doesn't say who's asking. */
    insideAnswers: string;
    /** Who's asking, as one short line by the start; and in its place, for a form that doesn't say. */
    askedBy(who: string): string;
    askedByNobody: string;
    who: string;
    why: string;
    contact: string;
    kept: string;
    /** "1 year after you send them", from the length in words. */
    keptFor(length: string): string;
    untilDeleted: string;
    law: string;
    mustAnswer: string;
    passedOn: string;
    complain: string;
    /** Over what whoever is asking wrote, with their name, and without one. */
    saysWho(who: string): string;
    saysMaker: string;
    /** Over what the app says of the answers, and that it's the app that says it. */
    answers: string;
    notWrittenBy(who: string): string;
    notWrittenByMaker: string;
    where: string;
    can: string;
    personal: string;
    details: Record<PersonalDetail, string>;
    asksFor(details: readonly string[]): string;
    /** The same, where every one of them can be left out. */
    mayGive(details: readonly string[]): string;
    /** The way to all of it, from the start. */
    more: string;
    /** In a preview, where the app doesn't know yet who will be asked. */
    addedWhenShared: string;
  };

  /** The way out of what's opened over the form. */
  close: string;

  /** A form shown a step at a time. */
  steps: {
    start: string;
    next: string;
    back: string;
    /** "Question 4 of 9": the pages there are now, which change as follow-ups come and go. */
    question(n: number, of: number): string;
    section(n: number, of: number): string;
    /** What the line across the top is, read out. */
    progress: string;
    /** Over the last step, and under it. */
    last: string;
    lastNote: string;
  };

  /** Above the send button: how many answers have a problem, with each listed under it. */
  summary(count: number): string;
  /** What to do about a question with no answer. */
  required(field: FormField): string;
  /** What to do about an answer that isn't the kind asked for. */
  wrongKind(field: FormField): string;
  unfinished(field: FormField): string;
  consent: string;
  /** The same, where agreeing is a switch (the iPhone's and the Mac's own forms). */
  consentSwitch: string;
  /** "Enter a number from 1 to 10": both ends when there are both. */
  bounds(field: FormField, format: FormFormat): string;
  tooShort(least: number, format: FormFormat): string;
  tooLong(most: number, has: number, format: FormFormat): string;
  /** More of the choices chosen than a question takes. */
  tooMany(most: number, format: FormFormat): string;
  pattern: string;
  choice: string;
  /** Someone else's entry has this value, and no two can. */
  taken: string;
  /** Anything else. */
  other: string;
}

const answers = (n: number) => (n === 1 ? "1 answer needs" : `${n} answers need`);
const characters = (n: string) => (n === "1" ? "1 character" : `${n} characters`);

/** The send button's words: the form's own `send_label` where it has one, else the app's, in the reader's language. */
export function sendLabel(form: Pick<FormDefinition, "send_label">, words: Pick<FormWords, "send">): string {
  return form.send_label?.trim() || words.send;
}

/** "name, phone number and email address". */
const listed = (words: readonly string[], and: string) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} ${and} ${words.at(-1)}` : (words[0] ?? ""));

const SERVICES: Record<ProfileService, string> = {
  x: "X",
  bluesky: "Bluesky",
  nostr: "Nostr",
  mastodon: "Mastodon",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  threads: "Threads",
  tiktok: "TikTok",
  youtube: "YouTube",
  github: "GitHub",
  signal: "Signal",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  other: "Another link",
};

/** What somebody writes for each, with an example. */
const WRITES: Record<ProfileService, string> = {
  x: "your name on X, like @ada, or a link to your profile",
  bluesky: "your handle, like ada.bsky.social, or a link to your profile",
  nostr: "your public key, which starts with npub1",
  mastodon: "your name and server, like @ada@social.example, or a link to your profile",
  instagram: "your name on Instagram, like @ada, or a link to your profile",
  linkedin: "a link to your LinkedIn profile, like linkedin.com/in/ada",
  threads: "your name on Threads, like @ada, or a link to your profile",
  tiktok: "your name on TikTok, like @ada, or a link to your profile",
  youtube: "your handle, like @ada, or a link to your channel",
  github: "your name on GitHub, like ada, or a link to your profile",
  signal: "your username link, shared from Signal, or your phone number with its country’s code",
  telegram: "your username, like @ada_l, or a link to your profile",
  whatsapp: "your WhatsApp number with its country’s code, like +44 20 7946 0000",
  other: "the whole link, like https://example.com",
};

/** What was given in place of what's asked for. */
const IS_A: Record<ProfileService, string> = {
  x: "an X link",
  bluesky: "a Bluesky handle",
  nostr: "a Nostr key",
  mastodon: "a Mastodon name",
  instagram: "an Instagram link",
  linkedin: "a LinkedIn link",
  threads: "a Threads link",
  tiktok: "a TikTok link",
  youtube: "a YouTube link",
  github: "a GitHub link",
  signal: "a Signal link",
  telegram: "a Telegram link",
  whatsapp: "a WhatsApp link",
  other: "a link to another page",
};

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

export const FORM_WORDS: FormWords = {
  optional: "(optional)",
  needed: "(required)",
  clearDate: "Clear",
  skipOptional: "You can skip any question marked optional.",
  backTo: (title) => `Back to ${title}`,
  back: "Back",
  backToStart: "Back to the start",
  backToConsent: "Back to what you agree to",
  answerAll: "Every question needs an answer.",

  send: "Send",
  sending: "Sending",
  sendAnother: "Send another answer",
  confirmation: "Thank you. Your answers were sent.",
  alreadySent: "You’ve already answered this form. It isn’t taking any more answers from you.",
  closed: "This form is closed. It isn’t taking any more answers.",
  closedSince: "This form closed before your answers were sent. They’re still here if you want to copy them.",
  noFields: "This form doesn’t ask for anything yet.",
  notSent: "Your answers weren’t sent. They’re still here, so you can try again.",
  cannotSend: "This form can’t be sent yet. It needs an answer that can’t be given here.",
  unsupported: {
    attachment: "Files can’t be added here yet.",
    relation: "This can’t be chosen here yet.",
    type: "This can’t be filled in here yet.",
  },
  withoutIt: "You can send the form without it.",

  preview: "Form preview",
  previewAdds: "This is what people see. What you send here is added to the table.",
  previewHeld: "One of this form’s rules holds an answer like this one back for you to look at, so it wasn’t added to the table.",
  previewLooks: "This is what people see. Nothing can be sent from here.",
  viewOnly: "This form can’t be sent from here.",

  chooseOne: "Choose one",
  clearAnswer: "Clear answer",
  yes: "Yes",
  no: "No",
  month: "Month",
  year: "Year",
  amount: "How long",
  unit: "Unit",
  service: "Service",
  chooseService: "Choose a service",
  services: SERVICES,
  profileHint: (field) => {
    const services = namedServices(field);
    const link = field.profiles?.includes("other") ? "a link to any page of yours" : "a link to your profile";
    if (services.length === 0) return `Paste ${link}.`;
    if (services.length > 1) return `Your name there, or ${link}.`;
    return `${sentence(WRITES[services[0]!])}${field.profiles?.includes("other") ? `, or ${link}` : ""}.`;
  },
  sentAs: (value) => `Sent as ${value.replace(/;ext=/, " ext. ")}`,
  contact: (field, why) => {
    const asked = listed((field.profiles ?? []).map((s) => SERVICES[s]), "or");
    switch (why.reason) {
      case "secret": {
        const instead = field.profiles?.includes("nostr") ? " Your public key starts with npub1." : "";
        if (why.kind === "hex") return `This may be a private key, so it can’t be sent.${instead}`;
        if (why.kind === "words") return `These look like the words that make a private key. Keep them to yourself.${instead}`;
        return `That’s a private key. Anyone who has it can post as you, so keep it to yourself.${instead}`;
      }
      case "service":
        return `That’s ${IS_A[why.service]}. This asks for ${asked}`;
      case "pick":
        return "Choose which service this is on";
      case "country":
        return "Start with + and the country’s code, like +44 20 7946 0000";
      case "number":
        return "Check this phone number. If it’s from another country, start with + and that country’s code.";
      case "written": {
        const service = why.service ?? ((field.profiles?.length ?? 0) === 1 ? field.profiles![0] : undefined);
        if (service === "signal") return "Signal usernames can’t be opened from here. In Signal, share your username link and paste that";
        if (service === "nostr") return "Check this key. A public key starts with npub1, and every letter of it counts";
        return service ? `Enter ${WRITES[service]}` : `Enter a name or a link on ${asked}`;
      }
    }
  },
  units: { minutes: "minutes", hours: "hours", days: "days", weeks: "weeks", months: "months", years: "years" },
  localTime: "In your local time.",
  onePerLine: "Put each one on its own line.",
  giveDate: { date: "Choose a date", time: "Choose a time", datetime: "Choose a date and time" },
  charactersOf: (left, most) => `${left.toLocaleString("en")}/${most.toLocaleString("en")}`,
  charactersLeft: (n) => (n === 1 ? "1 character left" : `${n.toLocaleString("en")} characters left`),
  charactersOver: (n) => (n === 1 ? "1 character too many" : `${n.toLocaleString("en")} characters too many`),

  information: {
    title: "About this form",
    inside: "Who’s asking, and where your answers go",
    insideAnswers: "Where your answers go",
    askedBy: (who) => `Asked by ${who}`,
    askedByNobody: "This form doesn’t say who’s asking.",
    who: "Who’s asking",
    why: "Why",
    contact: "Contact",
    kept: "How long answers are kept",
    keptFor: (length) => `${length} after you send them`,
    untilDeleted: "Until they’re deleted",
    law: "The reason in law",
    mustAnswer: "Do you have to answer?",
    passedOn: "Who else gets your answers",
    complain: "If you want to complain",
    saysWho: (who) => `What ${who} says`,
    saysMaker: "What whoever made this form says",
    answers: "What happens to your answers",
    notWrittenBy: (who) => `Added to every form automatically, not written by ${who}.`,
    notWrittenByMaker: "Added to every form automatically, not written by whoever made it.",
    where: "Where they go",
    can: "What you can do",
    personal: "Personal details",
    details: { name: "name", email: "email address", phone: "phone number", profile: "online profile", address: "address", birthday: "date of birth" },
    asksFor: (details) => `This form asks for your ${listed(details, "and")}.`,
    mayGive: (details) => `Your ${listed(details, "and")} ${details.length > 1 ? "are" : "is"} asked for, but you can leave ${details.length > 1 ? "them" : "it"} out.`,
    more: "More about this form",
    addedWhenShared: "When this form is shared, people are also told here where their answers go and what they can do about them.",
  },

  close: "Close",

  steps: {
    start: "Start",
    next: "Next",
    back: "Back",
    question: (n, of) => `Question ${n} of ${of}`,
    section: (n, of) => `Section ${n} of ${of}`,
    progress: "How far along you are",
    last: "That’s everything",
    lastNote: "Send your answers, or go back to change them.",
  },

  summary: (n) => `${answers(n)} another look`,
  required: (field) => {
    switch (formControl(field)) {
      case "checkbox":
      case "yesNo":
        return "Choose yes or no";
      case "one":
      case "pick":
        return "Choose one";
      case "many":
        return "Choose at least one";
      case "line":
      case "lines":
      case "list":
        return field.format === "email" || field.format === "uri" || field.format === "phone" ? kind(field) : "Enter an answer";
      case "profile":
        return kind(field);
      default:
        return kind(field);
    }
  },
  wrongKind: (field) => kind(field),
  unfinished: (field) => {
    switch (field.type) {
      case "date":
        return "Finish the date, with a day, a month and a year";
      case "datetime":
        return "Finish the date and the time";
      case "time":
        return "Finish the time, with hours and minutes";
      default:
        return "Choose a month and enter a year, like 2026";
    }
  },
  consent: "Select the box to agree before you send this",
  consentSwitch: "Turn this on to agree before you send this",
  bounds: (field, format) => {
    const c = field.constraints;
    const say = (limit: string | number) => format.bound(field.type, limit);
    const what = THING[field.type] ?? "an answer";
    if (c.minimum !== undefined && c.maximum !== undefined) return `Enter ${what} from ${say(c.minimum)} to ${say(c.maximum)}`;
    const dated = typeof (c.minimum ?? c.maximum ?? c.exclusiveMinimum ?? c.exclusiveMaximum) === "string" && field.type !== "duration";
    const least = c.minimum !== undefined ? (dated ? `${say(c.minimum)} or later` : `${say(c.minimum)} or more`) : c.exclusiveMinimum !== undefined ? `${dated ? "after" : "more than"} ${say(c.exclusiveMinimum)}` : "";
    const most = c.maximum !== undefined ? (dated ? `${say(c.maximum)} or earlier` : `${say(c.maximum)} or less`) : c.exclusiveMaximum !== undefined ? `${dated ? "before" : "less than"} ${say(c.exclusiveMaximum)}` : "";
    return `Enter ${what}: ${[least, most].filter(Boolean).join(", and ")}`;
  },
  tooShort: (least, format) => `Use at least ${characters(format.number(least))}`,
  tooLong: (most, has, format) => `Use ${characters(format.number(most))} or fewer. This has ${format.number(has)}`,
  tooMany: (most, format) => `Choose ${format.number(most)} or fewer`,
  pattern: "Check how this is written. It isn’t in the form that’s expected",
  choice: "Choose one of the answers listed",
  taken: "This has already been used. Enter a different one",
  other: "Check this answer",
};

const THING: Partial<Record<FormField["type"], string>> = {
  integer: "a whole number",
  number: "a number",
  year: "a year",
  date: "a date",
  datetime: "a date and time",
  time: "a time",
  yearmonth: "a month and year",
  duration: "a length of time",
};

/** What to enter, with an example, for a field whose answer is missing or of another kind. */
function kind(field: FormField): string {
  if (field.format === "email") return "Enter an email address, like name@example.com";
  if (field.format === "phone") return "Enter a phone number, like +44 20 7946 0000";
  const services = field.profiles ?? [];
  if (services.length > 0) return services.length === 1 ? `Enter ${WRITES[services[0]!]}` : `Enter a name or a link on ${listed(services.map((s) => SERVICES[s]), "or")}`;
  if (field.format === "uri") return "Enter a web address, like https://example.com";
  if (field.format === "uuid") return "Enter the whole code, like 123e4567-e89b-12d3-a456-426614174000";
  switch (field.type) {
    case "integer":
      return "Enter a whole number, like 12";
    case "number":
      return "Enter a number, like 12.5";
    case "year":
      return "Enter a year, like 2026";
    case "date":
      return "Enter a date";
    case "datetime":
      return "Enter a date and a time";
    case "time":
      return "Enter a time";
    case "yearmonth":
      return "Choose a month and enter a year, like 2026";
    case "duration":
      return "Enter how long as a number, like 2";
    case "boolean":
      return "Choose yes or no";
    case "array":
      return "Choose from the answers listed";
    default:
      return "Enter an answer";
  }
}

/**
 * A problem in words: what to do about it. A host's own words, or an engine's
 * English `message`, are never shown: the code says which of these it is.
 */
export function troubleWords(trouble: Pick<FormTrouble, "code" | "details">, field: FormField | undefined, words: FormWords, format: FormFormat): string {
  const { code, details } = trouble;
  if (code === "entry.consent") return words.consent;
  if (code === "entry.closed") return words.closedSince;
  if (!field) return words.notSent;
  const limit = Number(details["limit"]);
  switch (code) {
    case "value.required":
      return words.required(field);
    case "value.unfinished":
      return words.unfinished(field);
    case "value.type":
    case "value.format":
      if (details["reason"] !== undefined && (details["format"] === "profile" || details["format"] === "phone")) return words.contact(field, details as unknown as ContactDetails);
      return words.wrongKind(field);
    case "value.minimum":
    case "value.maximum":
    case "value.exclusive-minimum":
    case "value.exclusive-maximum":
      return words.bounds(field, format);
    case "value.min-length":
      return words.tooShort(limit, format);
    case "value.max-length":
      return words.tooLong(limit, Number(details["length"] ?? limit), format);
    case "value.max-items":
      return words.tooMany(limit, format);
    case "value.pattern":
      return words.pattern;
    case "value.choice":
      return words.choice;
    case "value.unique":
    case "key.primary":
    case "key.unique":
      return words.taken;
    case "entry.unsupported":
      return words.unsupported[field.unsupported ?? "type"];
    default:
      return words.other;
  }
}

/** Numbers and dates as the reader's language writes them. */
export function formFormat(locale?: string): FormFormat {
  const number = (n: number) => {
    try {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }).format(n);
    } catch {
      return String(n);
    }
  };
  // A day is the same day wherever it's read: formatted as UTC, from UTC. A moment is the reader's.
  const dated = (text: string, options: Intl.DateTimeFormatOptions) => {
    const t = Date.parse(text);
    if (Number.isNaN(t)) return null;
    try {
      return new Intl.DateTimeFormat(locale, options).format(t);
    } catch {
      return null;
    }
  };
  return {
    number,
    bound(type, limit) {
      if (typeof limit === "number") return type === "year" ? String(limit) : number(limit);
      if (type === "duration") return lengthWords(limit, locale) ?? limit;
      const said =
        type === "date"
          ? dated(`${limit}T00:00:00Z`, { dateStyle: "long", timeZone: "UTC" })
          : type === "yearmonth"
            ? dated(`${limit}-01T00:00:00Z`, { month: "long", year: "numeric", timeZone: "UTC" })
            : type === "datetime"
              ? dated(limit, { dateStyle: "long", timeStyle: "short" })
              : type === "time"
                ? dated(`2000-01-01T${limit}Z`, { timeStyle: "short", timeZone: "UTC" })
                : null;
      return said ?? limit;
    },
  };
}

/** "P1DT2H" as "1 day 2 hours", in the reader's language; null for what isn't a duration. */
function lengthWords(iso: string, locale?: string): string | null {
  const parts = /^P(?:([\d.,]+)Y)?(?:([\d.,]+)M)?(?:([\d.,]+)W)?(?:([\d.,]+)D)?(?:T(?:([\d.,]+)H)?(?:([\d.,]+)M)?(?:([\d.,]+)S)?)?$/.exec(iso);
  if (!parts) return null;
  try {
    // English in its own words: iOS's engine writes "3 month".
    const english = /^en\b/i.test(new Intl.NumberFormat(locale).resolvedOptions().locale);
    const count = (n: number, unit: string) => (english ? `${new Intl.NumberFormat(locale).format(n)} ${unit}${n === 1 ? "" : "s"}` : new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(n));
    const said = (["year", "month", "week", "day", "hour", "minute", "second"] as const).flatMap((unit, i) => {
      const n = parts[i + 1];
      return n === undefined ? [] : [count(Number(n.replace(",", ".")), unit)];
    });
    return said.length > 0 ? said.join(" ") : null;
  } catch {
    return null;
  }
}

/** The months as a list to choose from, January first, in the reader's language. */
export function monthNames(locale?: string): string[] {
  return Array.from({ length: 12 }, (_, m) => {
    try {
      return new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, m, 1));
    } catch {
      return String(m + 1);
    }
  });
}

/** A line that begins an item of a list: its mark, and what follows. */
const ITEM = /^[ \t]*([-*+]|\d{1,9}[.)])[ \t]+(?=\S)/;

/** A paragraph's lines run together, but for a list's items: each on a line of its own, behind a bullet or its number. */
function lines(block: string): string {
  return block
    .split(/\r?\n/)
    .reduce<string[]>((out, line) => {
      const item = ITEM.exec(line);
      if (item) out.push(`${/\d/.test(item[1]!) ? item[1] : "•"} ${line.slice(item[0].length).trim()}`);
      else if (out.length) out[out.length - 1] = `${out[out.length - 1]} ${line.trim()}`;
      else out.push(line.trim());
      return out;
    }, [])
    .join("\n")
    .trim();
}

/**
 * A form's markdown where the host draws none: its words, a paragraph each,
 * without the marks that would have shaped them. A list's items keep a line
 * each. A link keeps its address. With `emphasis`, bold and italic are left
 * as written, for a host that draws them.
 */
export function plainParagraphs(markdown: string, { emphasis = false }: { emphasis?: boolean } = {}): string[] {
  return markdown
    .split(/\r?\n[ \t]*\r?\n/)
    .map((block) => {
      const linked = block
        .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
        .replace(/!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, text: string, to: string) => (text === "" || text === to ? to : `${text} (${to})`));
      const worded = emphasis
        ? linked
        : linked.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2").replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*\S)[*_](?![\w*])/g, "$1$2");
      return lines(worded.replace(/`([^`]+)`/g, "$1"));
    })
    .filter((block) => block !== "");
}


/** A stretch of a form's text: words, and the section they go to when they're a link within the form. */
export interface FormRun {
  words: string;
  to?: string;
}

/** A link within the form, `[words](#id)`: never an address. */
const WITHIN = /(?<!!)\[([^\]]*)\]\(#([a-z0-9-]+)\)/g;

/** Whether a form's markdown links within the form. */
export const linksWithin = (markdown: string): boolean => new RegExp(WITHIN.source).test(markdown);

/** `plainParagraphs`, with the links within the form kept as what they are. */
export function formRuns(markdown: string, how: { emphasis?: boolean } = {}): FormRun[][] {
  const links: FormRun[] = [];
  // Held aside by a mark no markdown rule reads, while the rest is made plain.
  const held = markdown.replace(WITHIN, (_, words: string, to: string) => `\u0001${links.push({ words: plainParagraphs(words).join(" ") || to, to }) - 1}\u0001`);
  return plainParagraphs(held, how).map((paragraph) =>
    paragraph
      .split("\u0001")
      .map((part, i): FormRun => (i % 2 ? links[Number(part)]! : { words: part }))
      .filter((run) => run.words !== ""),
  );
}
