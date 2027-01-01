// What somebody types as a profile or a phone number, as it's kept (SPEC
// section 2, "Phone numbers" and "Profiles"; D74). The engine reads them
// (edn/crates/table/src/profiles.rs and phones.rs), as it does again where a
// form's answer is received.

import { call } from "./engine.js";
import type { Field, ProfileService } from "./types.js";

/** Every service a field can ask for a profile on, in the order an app offers them. `other` is any other link. */
export const PROFILE_SERVICES: readonly ProfileService[] = ["x", "bluesky", "mastodon", "nostr", "instagram", "threads", "tiktok", "youtube", "linkedin", "github", "whatsapp", "signal", "telegram", "other"];

/**
 * Why what was typed isn't one: the `details` of a form's `value.format`. Never with what was typed,
 * which may be a secret key.
 */
export type ContactDetails =
  /** A secret key (`key`), or what may be one: 64 hexadecimal digits (`hex`), or the words one is made from (`words`). */
  | { format: "profile"; reason: "secret"; kind: "key" | "hex" | "words"; service?: undefined }
  /** A profile on a service that isn't asked for. */
  | { format: "profile"; reason: "service"; service: ProfileService }
  /** It could be on more than one of those asked for. */
  | { format: "profile"; reason: "pick"; service?: undefined }
  /** Not as a profile is written, on this service when it's known which. */
  | { format: "profile"; reason: "written"; service?: ProfileService }
  /** Nothing says which country the number is of, or it's no country's. */
  | { format: "phone"; reason: "country" | "number"; service?: undefined };

/** As it's kept, or why it can't be. */
export type ContactRead = { value: string; problem?: undefined } | { value?: undefined; problem: ContactDetails };

/**
 * A profile's address, from a name or a link, on one of `services`. `picked` is the one the person
 * chose, and what they typed can still say another. `country` is for a service that goes by number.
 */
export function readProfile(text: string, services: readonly ProfileService[], given: { picked?: ProfileService; country?: string } = {}): ContactRead {
  return call("profiles.read", { text: unicode(text), services, ...given });
}

/** A whole phone number (`+442079460000`, `;ext=204` after it), from one typed any way. `country` is of one typed without its own. */
export function readPhone(text: string, country?: string): ContactRead {
  return call("phones.read", { text: unicode(text), ...(country !== undefined ? { country } : {}) });
}

/** Every country a phone number can be of, by its two capital letters. */
export function phoneCountries(): string[] {
  return call("phones.countries", {});
}

/** The service a profile's address, as it's stored, is on; undefined for what isn't one. */
export function serviceOf(address: string, services: readonly ProfileService[] = PROFILE_SERVICES): ProfileService | undefined {
  return services.find((s) => readProfile(address, [s]).value === address);
}

/** The services a field takes a profile on, those known here; empty when it isn't a field of profiles. */
export function profilesOf(field: Pick<Field, "type" | "format" | "profiles"> | undefined): ProfileService[] {
  if (field?.type !== "string" || (field.format !== "uri" && field.format !== "url") || !Array.isArray(field.profiles)) return [];
  return [...new Set(field.profiles)].filter((s) => PROFILE_SERVICES.includes(s));
}

/** Half of a surrogate pair isn't text, and the engine takes only text. */
const unicode = (text: string) => text.replace(/[\uD800-\uDFFF]/gu, "\uFFFD");
