# Contact cases

Cases for what somebody types as a profile or a phone number, and what it's kept as. SPEC section 2, "Phone numbers" and "Profiles", decides them. Anything that takes either can run them, and passes when it agrees with every one.

`cases.json` holds:

| Key | What it is |
| --- | --- |
| `profiles` | `text` as typed, the `services` asked for, the one `picked` and the `country`, when there are any, and the `value` it's kept as, or the `problem` |
| `phones` | `text` as typed, the `country` of a number that doesn't say, when it's known, and the `value` or the `problem` |

A `problem` is the `details` of a form's `value.format` (`conformance/forms`):

- A profile's `reason` is `secret` (its `kind`: `key`, `hex` or `words`), `service` (another `service`'s), `pick` (it could be on more than one of those asked for) or `written` (not as a profile is, on the `service` when it's known which). It never has what was typed.
- A number's is `country` (nothing says which it's of) or `number` (no country's).

The names and numbers are invented. The Nostr keys are the ones its own specification (NIP-19) prints as examples.

`packages/core/src/contacts.test.ts` runs them through the engine (`edn/`), as WebAssembly and natively.
