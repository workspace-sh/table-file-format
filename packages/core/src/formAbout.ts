// What a form says of whoever is asking (SPEC section 4, "Who's asking"): what
// one open to anyone ought to say, and where its contact and links go. Its words come from whoever made the form, so nothing here is trusted:
// an address is one of three kinds, or it's only words.

import type { FormDefinition } from "./forms.js";

/** What a form open to anyone ought to say, by its name in the form. */
export type PublicPart = "who" | "contact" | "why" | "retain";

/**
 * What a form open to anyone ought to say and doesn't: nothing when it says it all. For whoever makes the form
 * to be reminded of, never a reason to refuse it a link. A contact that isn't an email address, a phone number
 * or a web address counts as none, since nobody could use it. A form filled in privately needs none of this.
 */
export function missingForPublic(form: Pick<FormDefinition, "about" | "retain">): PublicPart[] {
  const { who, contact, why } = form.about ?? {};
  const said: Record<PublicPart, boolean> = { who: !!who, contact: !!contact && addressOf(contact) !== null, why: !!why, retain: !!form.retain };
  return (Object.keys(said) as PublicPart[]).filter((part) => !said[part]);
}

const EMAIL = /^[^\s@?&<>",;:\\]+@[^\s@?&<>",;:\\/]+\.[^\s@?&<>",;:\\/]+$/;
/** A host with a dot in it and nobody's name before it, so it goes where it seems to. Letters of one alphabet, so none passes for another. */
const WEB = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#][!-[\]-~]*)?$/i;
const PHONE = /^\+?[\d\s().\-/]+$/;

/** Where a contact or a link goes, to be opened when someone asks: mailto, tel or https. Null for anything else, which is only shown. */
export function addressOf(text: string): string | null {
  const said = text.trim();
  if (EMAIL.test(said)) return `mailto:${said}`;
  if (PHONE.test(said) && said.replace(/\D/g, "").length >= 5) return `tel:${said.replace(/[^\d+]/g, "")}`;
  if (WEB.test(said)) return said;
  // As people write one.
  return !said.includes(":") && WEB.test(`https://${said}`) ? `https://${said}` : null;
}

/** Someone else's words as one line: nothing in them that breaks it, hides, or turns round what's drawn beside it; cut past `most` characters. */
export function oneLine(text: string, most: number): string {
  const line = text
    .replace(/[\u202a-\u202e\u2066-\u2069\u200b\ufeff]/g, "")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim();
  const characters = [...line];
  return characters.length <= most ? line : `${characters.slice(0, most - 1).join("").trimEnd()}…`;
}
