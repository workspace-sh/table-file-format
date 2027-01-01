// Profiles and phone numbers: the shared cases (conformance/contacts), through the engine as WebAssembly and natively.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadEdn } from "../../../edn/js/src/index.js";
import { PROFILE_SERVICES, phoneCountries, profilesOf, readPhone, readProfile, serviceOf, type ContactDetails } from "./contacts.js";
import { formulaEngine, setFormulaEngine } from "./engine.js";
import { makeEntry, type FormDefinition } from "./forms.js";
import type { ProfileService } from "./types.js";

type Case = { description: string; text: string; country?: string; value?: string; problem?: ContactDetails };
const { profiles, phones } = JSON.parse(readFileSync(new URL("../../../conformance/contacts/cases.json", import.meta.url), "utf8")) as {
  profiles: (Case & { services: ProfileService[]; picked?: ProfileService })[];
  phones: Case[];
};
const want = (c: Case) => (c.value !== undefined ? { value: c.value } : { problem: c.problem });

const engine = formulaEngine()!;
for (const binding of ["wasm", "native"] as const) {
  const loaded = await loadEdn({ binding }).catch((why: unknown) => {
    if (binding === "native") return null;
    throw why;
  });
  test(`conformance/contacts (${binding})`, { skip: loaded ? false : "no native engine is built for this machine (edn/js/build-native.sh)" }, () => {
    setFormulaEngine(loaded as never);
    try {
      for (const c of profiles) {
        const given = { ...(c.picked ? { picked: c.picked } : {}), ...(c.country ? { country: c.country } : {}) };
        assert.deepEqual(readProfile(c.text, c.services, given), want(c), c.description);
        if (c.value === undefined) continue;
        assert.deepEqual(readProfile(c.value, c.services), { value: c.value }, `${c.description}: read again`);
        assert.ok(serviceOf(c.value), c.description);
      }
      for (const c of phones) {
        assert.deepEqual(readPhone(c.text, c.country), want(c), c.description);
        if (c.value !== undefined) assert.deepEqual(readPhone(c.value), { value: c.value }, `${c.description}: read again`);
      }
      const read = new Set(profiles.filter((c) => c.value !== undefined).flatMap((c) => c.services));
      assert.deepEqual(PROFILE_SERVICES.filter((s) => !read.has(s)), [], "every service has a case");
    } finally {
      setFormulaEngine(engine);
    }
  });
}

test("an answer that holds a secret key is never made an entry, and the error doesn't say it", () => {
  const key = profiles.find((c) => c.problem?.reason === "secret")!.text;
  const form: FormDefinition = { id: "v1", title: "", fields: [{ id: "kq3ufmy8b9xpe", name: "at", type: "string", format: "uri", profiles: ["nostr"], label: "At", required: false, choices: [], constraints: { maxLength: 2048 } }] };
  assert.throws(() => makeEntry(form, { at: key }), (e: Error) => /secret key/.test(e.message) && !e.message.includes(key));
});

test("an address says which service it's on, and a country has two letters", () => {
  assert.equal(serviceOf("https://social.example/@ada"), "mastodon");
  assert.equal(serviceOf("https://ada.example/about"), "other");
  assert.equal(serviceOf("ada"), undefined);
  assert.ok(phoneCountries().includes("GB") && phoneCountries().every((c) => /^[A-Z]{2}$/.test(c)));
});

test("a field's services are those known, for a string that is an address", () => {
  const later = ["x", "later", "x", "nostr"] as ProfileService[];
  assert.deepEqual(profilesOf({ type: "string", format: "uri", profiles: later }), ["x", "nostr"]);
  assert.deepEqual(profilesOf({ type: "string", profiles: later }), []);
  assert.deepEqual(profilesOf({ type: "string", format: "uri" }), []);
});
