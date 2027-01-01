// Profiles and phone numbers in a form: what's typed, what's sent, and what's said, over the engine's own check.

import { test } from "node:test";
import assert from "node:assert/strict";

import { checkEntry, PROFILE_SERVICES, type FormDefinition, type FormField, type ProfileService } from "@workspace.sh/table-core";
import { EMPTY_FORM, entryValues, formControl, formInputHints, formReduce, formTroubles, profileDraft, profileParts, type FormContext, type FormEvent, type FormState } from "./formFill";
import { formPictureOf } from "./formPicture";
import { FORM_WORDS } from "./formWords";

const NSEC = "nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5";
const field = (name: string, more: Partial<FormField>): FormField => ({ id: name, name, type: "string", label: name, required: false, choices: [], constraints: { maxLength: 2048 }, ...more });
const at = (...profiles: ProfileService[]) => field("at", { format: "uri", profiles, personal: "profile" });
const phone = (country?: string) => field("phone", { format: "phone", constraints: { maxLength: 32 }, ...(country ? { country } : {}) });
const contextOf = (...fields: FormField[]): FormContext => {
  const form: FormDefinition = { id: "f", title: "F", fields };
  return { form, locale: "en-GB", check: (values, given) => checkEntry(form, values, given) };
};
const typed = (context: FormContext, name: string, draft: string): FormState =>
  ([{ type: "answer", at: name, draft }, { type: "leave", at: name }] satisfies FormEvent[]).reduce<FormState>((s, e) => formReduce(s, e, context), EMPTY_FORM);
const shown = (context: FormContext, state: FormState) => formPictureOf({ ...context, state, words: FORM_WORDS, canSubmit: true }).sections[0]!;
const sent = (context: FormContext, state: FormState) => entryValues(context.form, state.drafts, context.locale)[context.form.fields[0]!.name];

test("a name on the one service asked for is sent as its address, and shown as what's sent once it's left", () => {
  const context = contextOf(at("bluesky"));
  const state = typed(context, "at", " @Ada ");
  assert.equal(sent(context, state), "https://bsky.app/profile/ada.bsky.social");
  assert.equal(shown(context, state).sentAs, "Sent as https://bsky.app/profile/ada.bsky.social");
  assert.equal(shown(context, state).wrong, undefined);
  const typing = formReduce(EMPTY_FORM, { type: "answer", at: "at", draft: "ad" }, context);
  assert.equal(shown(context, typing).sentAs, undefined, "not under each letter");
  assert.equal(shown(context, typed(context, "at", "https://bsky.app/profile/ada.example")).sentAs, undefined, "it is what was typed");
});

test("with several services one is picked, unless what's typed says which", () => {
  const context = contextOf(at("bluesky", "x", "other"));
  assert.equal(formControl(context.form.fields[0]!), "profile");
  const unpicked = typed(context, "at", profileDraft("", "ada"));
  assert.equal(shown(context, unpicked).wrong, "Choose which service this is on");
  const picked = typed(context, "at", profileDraft("x", "ada"));
  assert.equal(sent(context, picked), "https://x.com/ada");
  const link = typed(context, "at", profileDraft("x", "ada.bsky.social"));
  assert.equal(sent(context, link), "https://bsky.app/profile/ada.bsky.social");
  const pair = shown(context, link).rows[0]!;
  assert.ok(pair.kind === "pair" && pair.parts[0].kind === "menu" && pair.parts[0].value === "bluesky", "the list says which it was read as");
  assert.deepEqual(profileParts(context.form.fields[0]!, profileDraft("other", "https://ada.example/me")), { service: "other", typed: "https://ada.example/me" });
  assert.deepEqual(formTroubles(EMPTY_FORM, context), []);
  assert.equal(sent(context, typed(context, "at", profileDraft("x", ""))), undefined, "a service alone is no answer");
});

test("what isn't asked for is turned away saying what it is, and what was asked", () => {
  const say = (services: ProfileService[], what: string) => shown(contextOf(at(...services)), typed(contextOf(at(...services)), "at", services.length > 1 ? profileDraft("", what) : what)).wrong;
  assert.equal(say(["bluesky"], "https://www.instagram.com/ada"), "That’s an Instagram link. This asks for Bluesky");
  assert.equal(say(["bluesky", "x", "nostr"], "@ada@social.example"), "That’s a Mastodon name. This asks for Bluesky, X or Nostr");
  assert.equal(say(["signal"], "ada.42"), "Signal usernames can’t be opened from here. In Signal, share your username link and paste that");
  assert.equal(say(["mastodon"], "ada"), "Enter your name and server, like @ada@social.example, or a link to your profile");
  assert.equal(say(["bluesky", "x"], "no one's"), "Enter a name or a link on Bluesky or X");
});

test("a secret key is refused firmly, and goes nowhere: not sent, not said back", () => {
  for (const services of [["nostr"], ["x", "nostr"]] as ProfileService[][]) {
    const context = contextOf(at(...services));
    const state = typed(context, "at", services.length > 1 ? profileDraft("nostr", NSEC) : NSEC);
    const wrong = shown(context, state).wrong!;
    assert.equal(wrong, "That’s a private key. Anyone who has it can post as you, so keep it to yourself. Your public key starts with npub1.");
    assert.ok(!JSON.stringify([entryValues(context.form, state.drafts, context.locale), formTroubles(state, context)]).includes(NSEC.slice(5, 20)));
  }
});

test("a phone number is whole when it's sent, of the question's country or the reader's", () => {
  for (const [country, what, want] of [[undefined, "020 7946 0000", "+442079460000"], ["US", "(202) 555-0143", "+12025550143"], ["US", "+44 20 7946 0000", "+442079460000"]] as const) {
    const context = contextOf(phone(country));
    assert.equal(sent(context, typed(context, "phone", what)), want);
  }
  const context = contextOf(phone());
  assert.equal(shown(context, typed(context, "phone", "020 7946 0000 x204")).sentAs, "Sent as +442079460000 ext. 204");
  assert.equal(shown(context, typed(context, "phone", "020 7946")).wrong, FORM_WORDS.contact(context.form.fields[0]!, { format: "phone", reason: "number" }));
  const nowhere = { ...context, locale: "en" };
  assert.equal(shown(nowhere, typed(nowhere, "phone", "020 7946 0000")).wrong, "Start with + and the country’s code, like +44 20 7946 0000", "no country is guessed from a language");
  assert.equal(formInputHints(phone()).kind, "phone");
  assert.equal(formInputHints(phone()).autocomplete, "tel");
});

test("every service has its words, and a name isn't corrected", () => {
  for (const s of PROFILE_SERVICES) {
    const f = at(s);
    for (const words of [FORM_WORDS.profileHint(f), FORM_WORDS.required(f), FORM_WORDS.contact(f, { format: "profile", reason: "written", service: s })]) assert.ok(words && !words.includes("undefined"), s);
    assert.deepEqual([formInputHints(f).autocapitalize, formInputHints(f).autocorrect, formInputHints(f).autocomplete], ["none", false, undefined], s);
  }
  assert.equal(formInputHints(at("whatsapp")).kind, "phone");
});
