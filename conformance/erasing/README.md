# Erasing cases

Cases for erasing from a `.table`. SPEC section 15, "Erasing", decides them. Anything that opens, saves, merges or syncs a `.table` can run them, and passes when it agrees with every one.

`cases.json` holds:

| Key | What it is |
| --- | --- |
| `schema` | The table's `schema.json`, for every case |
| `erase` | A table's `files`, by path in its folder, and what to `erase`: a `row`, or one `field` of it by name. Afterwards a reader gives `rows`, no file's name or content holds any text in `gone`, every text in `kept` is still in one, and `erased.ndjson` has a line for each. The same holds for the table as a single file |
| `read` | A table's `files` as another app or a merge left them, `erased.ndjson` among them, and the `rows` a reader gives |
| `changes` | A table's `rows` and `changes` to them (docs/INTEGRATION.md, "Keeping a table in more than one place"), and the `result`: the rows after them, in any order of the rows |

**Every order.** A `changes` case passes only when its result is the same for every order the changes could be applied in: each after those it names in `saw`, and after those `needs` lists for it by name.

All names and values are made up. `packages/core/src/erase.test.ts` runs them.
