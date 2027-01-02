# Form cases

Cases for a `.table`'s forms: what a form asks for, what's wrong with an answer, and what an entry comes to. SPEC section 4, "Forms", decides them. Anything that draws a form, receives entries or adds them to a table can run them, and passes when it agrees with every one.

`cases.json` holds:

| Key | What it is |
| --- | --- |
| `schema` | The table's `schema.json`, for every case |
| `forms` | Form views of it, by `name`: the `view` as `views.json` has it, the `definition` given to whoever fills it in, the `problems` that keep it from working, and what's `missing` of what one open to anyone ought to say ("Who's asking") |
| `checks` | `values` given to a `form`'s definition (with `consent` as a yes or no, and the time `now`, when they're asked), and the `problems` they have, in order |
| `entries` | An `entry` as received, its JSON or (a string) its text, for a `form` of a table with `rows` and `held` entries (SPEC section 4, "Held entries"), received at `receivedAt` (by a receiver that has taken more than `many` in the last minute, when it's there), and the `answer`: `row`, `already-there`, `held` with its problems, or `refused` |

A problem is its `code`, its `field` when it's about one, and its `details`. Words aren't part of a case. A row's keys are in the order its line is written in.

Nothing in a `definition` is there by accident: a key it has that a case doesn't is something given away.

`packages/core/src/forms.test.ts` runs them through the engine (`edn/`), as WebAssembly and natively.
