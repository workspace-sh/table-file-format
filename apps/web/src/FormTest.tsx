// Development only (`#form-test`): TableForm as a page of its own, as someone
// sent a link to a form sees it, over forms made to be hard to draw: every
// kind of question, long words, 25 questions, one, none, right to left,
// closed, already answered, and a send that fails. `#form-test/<case>` opens
// one, with nothing else on the page. Not in a production build.

import { useEffect, useState } from "react";
import { css, html } from "react-strict-dom";
import { checkEntry, type FormDefinition, type FormField } from "@workspace.sh/table-core";
import { DisplaySettingsProvider } from "@workspace.sh/table-ui";
import { TableForm, type FormAnswer, type TableFormProps } from "@workspace.sh/table-ui/form";

const ask = (name: string, label: string, type: FormField["type"], more: Partial<FormField> = {}): FormField => ({ id: `q${name.replace(/\W/g, "")}`, name, type, label, required: false, choices: [], constraints: {}, ...more });
const choices = (...labels: string[]) => labels.map((label) => ({ value: label.toLowerCase(), label }));
const form = (title: string, fields: FormField[], more: Partial<FormDefinition> = {}): FormDefinition => ({ id: title, title, fields, ...more });

const signups = form(
  "Join the alpha",
  [
    ask("name", "Your name", "string", { required: true, constraints: { maxLength: 80 }, autocomplete: "name" }),
    ask("email", "Email", "string", { required: true, format: "email", help: "We'll only use this to write to you about the alpha." }),
    ask("platforms", "Where would you use it?", "array", { required: true, help: "Choose as many as you like.", choices: choices("Mac", "iPhone", "Android", "Linux", "Web") }),
    ask("team_size", "How many of you are there?", "integer", { constraints: { minimum: 1, maximum: 10000 } }),
    ask("uses_today", "What do you use today to share files?", "string", { constraints: { maxLength: 500 } }),
    ask("newsletter", "Send me news now and then", "boolean"),
  ],
  {
    description: "We'll write when there's a place for you. It usually takes **a week or two**.",
    max_per_person: 1,
    consent: "I agree to be written to about the alpha.",
    confirmation: "Thank you. You're on the list.",
  },
);

const every = form("Every kind of question", [
  ask("name", "Full name", "string", { required: true }),
  ask("about", "Tell us about the work", "string", { constraints: { maxLength: 300 }, help: "A few lines is plenty." }),
  ask("site", "Website", "string", { format: "uri" }),
  ask("budget", "Budget", "number", { constraints: { minimum: 0 } }),
  ask("born", "Year you started", "year", { constraints: { minimum: 1950, maximum: 2026 } }),
  ask("start", "Start date", "date", { required: true, constraints: { minimum: "2026-05-01" } }),
  ask("call", "When can we call?", "datetime"),
  ask("lunch", "Lunch time", "time"),
  ask("paid", "Last paid month", "yearmonth", { required: true }),
  ask("length", "How long will it take?", "duration", { constraints: { minimum: "P1D" } }),
  ask("again", "Have you worked with us before?", "boolean", { required: true }),
  ask("size", "Team size", "string", { choices: choices("Just me", "2 to 10", "More than 10") }),
  ask("tags", "Skills", "array", { help: "Whatever you'd like to be known for." }),
  ask("country", "Country", "string", { required: true, choices: choices("Argentina", "Australia", "Brazil", "Canada", "Chile", "Denmark", "Egypt", "Finland", "France", "Germany", "Ghana", "India", "Ireland", "Italy", "Japan", "Kenya", "Mexico", "Norway", "Spain", "Wales") }),
  ask("cv", "Your CV", "string", { unsupported: "attachment" }),
]);

const reach = form("Where can we find you?", [
  ask("bluesky", "Your Bluesky", "string", { required: true, format: "uri", profiles: ["bluesky"], personal: "profile" }),
  ask("anywhere", "Anywhere else?", "string", { format: "uri", profiles: ["x", "mastodon", "nostr", "signal", "whatsapp", "other"], personal: "profile" }),
  ask("phone", "Phone number", "string", { format: "phone", country: "GB", personal: "phone", constraints: { maxLength: 32 } }),
]);

const branching = form("Which devices?", [
  ask("devices", "What do you use?", "array", { required: true, choices: choices("Laptop", "Phone", "Tablet") }),
  ask("phone", "Which phone?", "string", { when: [{ field: "devices", operator: "contains", value: "phone" }], required_when_asked: true, choices: choices("iPhone", "Android", "Other") }),
  ask("other", "What is it called?", "string", { when: [{ field: "phone", operator: "eq", value: "other" }], required_when_asked: true }),
  ask("notes", "Anything else?", "string"),
]);

const words = "I agree to [how you use my answers](#privacy).";
const sections = form(
  "Join the alpha",
  [ask("name", "Your name", "string", { required: true }), ask("email", "Email", "string", { required: true, format: "email" })],
  {
    description: "Read [what the alpha is](#about) before you sign up.",
    consent_words: words,
    consent: `${words}\n\n## How we use your answers\n\nKept until the alpha ends. See [who we are](#about).`,
    sections: [
      { id: "about", title: "About the alpha", text: "An early version for a few people. It will break, and we'd like to hear when it does.", before: "email" },
      { id: "privacy", title: "How we use your answers", text: "Kept until the alpha ends. See [who we are](#about).", folded: true },
    ],
  },
);

const CASES: Record<string, { form: FormDefinition } & Partial<TableFormProps> & { dir?: "rtl"; answer?: () => FormAnswer }> = {
  signups: { form: signups },
  reach: { form: reach },
  branching: { form: branching },
  sections: { form: sections },
  "cannot-reach": { form: signups, answer: () => ({ ok: false }) },
  refused: { form: signups, answer: () => ({ ok: false, problems: [{ field: "email", code: "value.unique", details: {}, message: "" }] }) },
  "closed-since": { form: signups, answer: () => ({ ok: false, problems: [{ code: "entry.closed", details: {}, message: "" }] }) },
  "many-times": { form: { ...signups, max_per_person: 3 } },
  // A host that says where answers go, for a form that doesn't say who's asking, and one that does.
  "asked-by-nobody": { form: { ...signups, fields: signups.fields.map((f) => (f.name === "email" ? { ...f, personal: "email" as const } : f)) }, facts: () => ({ where: "To the device of whoever made this form.", can: "Whoever they share the table with can read them." }) },
  "asked-by-someone": { form: { ...signups, about: { who: "Example Studio", contact: "hello@example.org", why: "To plan who to let in first." } }, facts: ({ who }) => ({ where: `To ${who}’s device.`, can: `${who} and whoever they share the table with can read them.` }) },
  closed: { form: signups, closed: true },
  "already-sent": { form: signups, alreadySent: true },
  preview: { form: signups, preview: true },
  "preview-read-only": { form: signups, preview: true, onSubmit: undefined },
  every: { form: every },
  one: { form: form("What should we call the meeting room?", [ask("room", "Your suggestion", "string", { required: true })]) },
  none: { form: form("Feedback", []) },
  twenty: {
    form: form("Workshops", [ask("which", "Which would you come to?", "array", { required: true, choices: choices(...Array.from({ length: 20 }, (_, i) => `Workshop ${i + 1}`)) })]),
  },
  twentyfive: {
    form: form("Staff survey", Array.from({ length: 25 }, (_, i) => ask(`q${i}`, `Question ${i + 1}`, i % 5 === 3 ? "integer" : "string", { required: i % 3 === 0, choices: i % 5 === 1 ? choices("Agree", "Neither", "Disagree") : [] }))),
  },
  long: {
    form: form("Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft membership renewal", [
      ask("long", "If you have been a member before, under this name or another one, which year did you first join, and which branch did you belong to at that time?", "string", { required: true, help: "It’s on the back of your card, after the word Mitgliedschaftsbescheinigungsnummernverzeichnis." }),
      ask("choice", "Pneumonoultramicroscopicsilicovolcanoconiosisresearch", "string", { choices: choices("Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz", "A choice with quite a lot to say for itself, so much that it can’t be said on one line on any phone") }),
    ]),
  },
  // Choices with colours: as rows, ticked and not, and in a list, where one has none.
  colours: {
    bare: true,
    form: form("Order", [
      ask("size", "Which colour?", "string", { choices: ["Red", "Yellow", "Green"].map((label) => ({ value: label, label, color: label.toLowerCase() })) }),
      ask("extras", "Any others?", "array", { choices: [{ value: "none", label: "Undyed" }, { value: "b", label: "Blue", color: "blue" }] }),
      ask("lining", "And its lining", "string", { choices: ["Plain", "Brown", "Red", "Orange", "Yellow", "Lime", "Green", "Mint", "Teal", "Cyan", "Blue", "Purple", "Pink"].map((label) => ({ value: label, label, ...(label === "Plain" ? {} : { color: label.toLowerCase() }) })) }),
    ]),
  },
  blocked: { form: form("Apply", [ask("name", "Your name", "string", { required: true }), ask("cv", "Your CV", "string", { required: true, unsupported: "attachment" })]) },
  rtl: {
    dir: "rtl",
    locale: "ar",
    form: form(
      "انضم إلى النسخة التجريبية",
      [
        ask("name", "اسمك", "string", { required: true }),
        ask("email", "البريد الإلكتروني", "string", { required: true, format: "email", help: "نحن فقط من يقرأ هذا." }),
        ask("platforms", "أين ستستخدمه؟", "array", { choices: choices("Mac", "iPhone", "Linux") }),
        ask("month", "الشهر", "yearmonth", {}),
        ask("news", "أرسلوا لي الأخبار", "boolean"),
      ],
      { description: "سنكتب إليك عندما يتوفر مكان.", consent: "أوافق على أن تراسلوني." },
    ),
  },
};

const PREFIX = "#form-test/";

export function FormTest() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const changed = () => setHash(location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const name = hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : "";
  const shown = CASES[name];
  useEffect(() => {
    document.documentElement.dir = shown?.dir ?? "ltr";
  }, [shown]);
  if (!shown) {
    return (
      <html.ul style={styles.list}>
        {Object.keys(CASES).map((c) => (
          <html.li key={c}>
            <html.a href={`${PREFIX}${c}`}>{c}</html.a>
          </html.li>
        ))}
      </html.ul>
    );
  }
  const { answer, dir, ...props } = shown;
  return (
    <DisplaySettingsProvider value={dir ? { direction: dir } : {}}>
      <TableForm
        key={name}
        check={(values, given) => checkEntry(shown.form, values, given)}
        onSubmit={async (values, { consent }) => {
          console.info("entry", JSON.stringify({ values, consent }));
          await new Promise((done) => setTimeout(done, 1200));
          return answer?.() ?? { ok: true };
        }}
        {...props}
      />
    </DisplaySettingsProvider>
  );
}

const styles = css.create({
  list: { display: "flex", flexDirection: "column", gap: 12, padding: 24 },
});
