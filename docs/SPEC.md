# `.table/` format specification

> **Frozen at `formatVersion: 1`** (2026-07-20, DECISIONS D26).
> Changes from here are **additive only** — new optional fields,
> annotations, and files that existing readers safely ignore.
> Breaking changes require a major bump of `formatVersion`. The
> reference library's *API* may still evolve; the on-disk format is
> stable. One exception, made before anyone used the format: D37
> moved every table under `tables/<name>/` so a `.table` can hold
> several. There were no users, so there is no version bump and no
> migration.

A `.table/` is a directory that IS a file. The extension is `.table`.
It holds **one or more tables**, the way a spreadsheet holds sheets or
an Airtable base holds linked tables. The directory contains
plain-text files designed for line-diffable storage in git, plus an
optional rebuildable SQLite cache.

**Two forms, one document (D49).** A `.table` is either that
directory (the **folder form**) or a single file holding it (the
**file form**: a zip of the directory, section 13). Both carry the
same name and extension and are the same document; converting one
to the other loses nothing but the cache. Sections 1 to 12 and 14
describe the directory, which is what a file-form `.table` holds.

**Written by tools, readable by people.** The files are text so that
version control can diff, review and merge them, not so that people
can edit them. A `.table/` is written by software — an app, a CLI, a
library — the same way a JSON file is. Where two branches merge, the
consuming tool resolves the result per field, as sync does
(docs/STORAGE-AND-SYNC.md section 3), rather than leaving it to a
person.

## 1. Directory layout

```
crm.table/
├── meta.json                 OPTIONAL: the bundle's manifest (section 5)
├── tables/                   REQUIRED: one directory per table
│   ├── companies/
│   │   ├── schema.json       REQUIRED
│   │   ├── rows/             REQUIRED: the rows, in one or more files (section 3)
│   │   │   ├── 0001.ndjson
│   │   │   └── …
│   │   ├── cells/            OPTIONAL: cells' own formulas (section 3)
│   │   ├── views.json        OPTIONAL
│   │   ├── meta.json         OPTIONAL: the table's own title and description
│   │   ├── history/          OPTIONAL: the table's edit history, in one or more files (section 14)
│   │   ├── answers.ndjson    OPTIONAL: when each form answer came, and its last day (section 4, "What is kept of an answer")
│   │   ├── erased.ndjson     OPTIONAL: what was erased (section 15)
│   │   ├── saving.ndjson     only during a save, or after one cut short (section 14)
│   │   ├── held.ndjson       OPTIONAL: form entries held for review (section 4, "Held entries")
│   │   ├── agreed.ndjson     OPTIONAL: what forms' consents said (section 4, "Text in a form")
│   │   ├── attachments/      OPTIONAL
│   │   └── bodies/           OPTIONAL
│   │       └── {title}--{row.id}.md
│   └── deals/
│       └── …
└── index.sqlite              OPTIONAL: gitignored rebuildable cache for the bundle
```

A `.table` is a **bundle** of one or more tables. Every table lives in
its own directory under `tables/`, **even when it is the only one**, so
readers and writers have a single layout (D37). A bundle with no
tables is valid and empty.

**Table names.** The directory name is the table's **name**. Relations
(section 2), addresses (section 10) and the manifest's `tables` list
(section 5) all use it. A name MUST be non-empty, MUST NOT contain
`/` or `\`, and MUST NOT start with `.`. Names SHOULD be lowercase
words joined by `-` or `_` (`companies`, `household-budget`). A
table's display name is its own `meta.json` `title`, which can change
freely; the name stays, as a field's `name` does (section 2, "Schema
evolution").

Sections 2 to 7 describe the files of **one table**, and their paths
are relative to that table's directory, `tables/<name>/`.

Readers MUST tolerate any of the optional members being absent. Readers
MUST ignore unknown files at the bundle root and in each table's
directory. A directory under `tables/` without both `schema.json` and
`rows/` (or, from `formatVersion` 1, `rows.ndjson`) is not a table: readers SHOULD report it and otherwise
ignore it. Writers SHOULD preserve unknown files on round-trip (treat
them as the user's domain).

One of the optional members isn't optional to understand: a reader that
finds `erased.ndjson` MUST NOT give back what it says was erased, and a
writer MUST NOT write any of it (section 15).

### Writer atomicity

Writers MUST NOT expose partially-written files to readers. The
reference discipline (DECISIONS D24, mirrored from the
`index.sqlite` rule in section 8): **stage** every file's full
content to a `<name>.tmp` sibling first, then **commit** each via
`rename()` — atomic per file within a directory — and only then
**trim** stale files (body deletions last, so a crash can never
leave bodies deleted-but-not-rewritten). A failure before the commit
phase leaves the previous table byte-for-byte intact; stray `*.tmp`
files are inert because readers ignore unknown files (above) and
body readers match `*.md` only.

Where a file can't be replaced this way, a writer MAY write it in
place, and SHOULD first keep its old content somewhere it can be put
back from: in a folder that takes no new files, or for a file reached
by a symbolic link or with other names (hard links), which a rename
would lose. A writer MUST NOT replace a file it isn't allowed to
write.

This is atomicity against concurrent readers and crashes, not
power-loss durability — writers MAY additionally fsync when their
platform demands it.

## 2. `schema.json`

Defines the fields of every row, their types, and any constraints.

```json
{
  "fields": [
    {
      "id": "kq3ufmy8b9xpe",
      "name": "title",
      "type": "string",
      "constraints": { "required": true }
    },
    {
      "id": "7n1wsgc4hedra",
      "name": "status",
      "type": "string",
      "categories": ["planning", "active", "done"]
    },
    {
      "id": "za5jto9mx6cbi",
      "name": "summary",
      "type": "string",
      "display": "markdown"
    }
  ],
  "primaryKey": ["title"],
  "schema-version": 1
}
```

### A field's id

Every field has an `id`: 13 characters of z-base-32 (the alphabet
`ybndrfg8ejkmcpqxot1uwisza345h769`, 65 bits), minted when the field is
made, never shown, never changed, and unique among its table's fields
(D62). It is the field's identity, whatever it is called: links and
merges hold on to it. A field's `name` is the key its values have in
every row and the word formulas use; its `title` is what people see.

Writers MUST write an `id` on every field. A reader that finds a field
without one gives it the id its name derives (reference:
`derivedFieldId` in `@workspace.sh/table-core`: FNV-1a of the name,
mixed by MurmurHash3's finaliser, as 13 z-base-32 characters), so a
file from another tool opens, and the same file gets the same ids on
every device. Two fields with one id are invalid (section 9); a writer
gives the second the id its name derives.

### Field types

`string`, `number`, `integer`, `boolean`, `date`, `datetime`, `time`,
`year`, `yearmonth`, `array`, `object`, `duration`, `geopoint`, `geojson`, `any`.

Field type names follow standard conventions used across text-first
data formats. `.table/` is not aligned with any specific format —
borrowing the names is for readability, not compatibility.

#### Value encodings

Each type has exactly one JSON encoding in the rows files. Two readers
given the same file MUST see the same values, so the encoding is part
of the format, not a reader's choice (DECISIONS D30).

| Type | JSON encoding | Example |
| --- | --- | --- |
| `string` | string | `"Workspace v1"` |
| `number` | number | `4200.5` |
| `integer` | number with no fractional part, within ±(2⁵³−1) | `42` |
| `boolean` | `true` / `false` only | `true` |
| `date` | string, RFC 3339 `full-date` (`YYYY-MM-DD`) | `"2026-04-01"` |
| `datetime` | string, RFC 3339 `date-time`; offset RECOMMENDED | `"2026-04-01T09:30:00Z"` |
| `time` | string, RFC 3339 `partial-time` (`HH:MM:SS`, optional fraction); no offset | `"09:30:00"` |
| `year` | integer | `2026` |
| `yearmonth` | string, `YYYY-MM` | `"2026-11"` |
| `duration` | string, ISO 8601 duration | `"PT1H30M"`, `"P3D"` |
| `array` | array of any JSON values | `["a", 1]` |
| `object` | object | `{"k": "v"}` |
| `geopoint` | array `[longitude, latitude]` of two numbers, WGS 84 | `[-0.1276, 51.5072]` |
| `geojson` | a GeoJSON object (RFC 7946) | `{"type": "Point", "coordinates": [-0.1276, 51.5072]}` |
| `any` | any JSON value, each row its own kind (D56) | `42`, `"n/a"`, `true`, `[1, 2]` |

Notes:

- **Dates run from 0000-01-01 to 9999-12-31** (DECISIONS D42), as
  RFC 3339 allows, so a `.table` can hold a historical listing. Years
  before 1583 are counted in the Gregorian calendar extended backwards
  (ISO 8601's convention), whatever calendar was in use at the time.
  Dates before the Common Era aren't `date` values; hold them as text
  or a `year`. Calculating with dates is the formula standard's
  concern (OpenFormula section 4.3.3), not a limit on what a file holds.
- **`datetime` offsets.** A value with an offset (`Z` or `±HH:MM`)
  names an instant, and writers SHOULD write instants in UTC (`Z`) —
  one spelling per instant keeps equal values byte-identical (section 3,
  "Canonical write order"). A value **without** an offset is a
  *floating* wall-clock time (iCalendar's term): "09:30 wherever the
  reader is". Both are valid. Readers MUST compare `datetime` values
  chronologically, not as strings — `"10:00+02:00"` is earlier than
  `"09:00Z"`; a floating value compares as if it were UTC.
- **Seconds are always written.** HTML `time` and `datetime-local`
  inputs return `"09:30"` / `"2026-04-01T09:30"`; a writer completes
  them to `"09:30:00"` before storing (reference: `completeSeconds()`).
- **`geopoint` order** is longitude first, matching GeoJSON (RFC 7946)
  and the array form of Frictionless `geopoint`: longitude −180…180,
  latitude −90…90. The label `"lat, lon"` a UI shows is a display
  concern; the stored order is fixed.
- **`any`** (D56) holds what a spreadsheet's column does: a number in
  one row, text in the next. Each value keeps its own JSON kind; a
  reader never coerces it. Sorted kind by kind (numbers, then text,
  then `true`/`false`, then lists and objects by their JSON), each kind
  in its own order. A filter compares like with like: `gt 5` matches
  numbers above 5 and nothing else.
- **`geojson`** earlier reference readers accepted only a string
  holding the GeoJSON text. Readers SHOULD still accept that form and
  parse it; writers MUST write the object.
- **`duration`** vs `display: "duration:seconds"`: the `duration` type is
  a calendar-aware ISO 8601 string (`P1M` is a month, not 30 days). A
  plain count of seconds is a `number` or `integer` field with
  `display: "duration:seconds"`.

#### Empty values

An absent key, `null`, and `""` are the same thing: an **empty**
value. Validation, filtering (`empty` / `not_empty`), sorting (empties
last) and grouping (the `"(empty)"` bucket) treat all three alike.
Writers SHOULD omit the key rather than write `null` or `""`, so a
sparse table stays small and there is one spelling of "nothing here".
A `required` field rejects all three.

#### Numbers

`number` values are IEEE 754 double-precision, which is also what
spreadsheet applications use: about 15–17 significant digits, and
decimal fractions are approximate (`0.1 + 0.2` is not exactly `0.3`).
Consequences a writer MUST respect:

- `integer` and `year` values MUST lie within ±(2⁵³−1)
  (±9,007,199,254,740,991). Beyond that, JSON parsers in common
  languages silently round. An identifier that can exceed it (a
  64-bit database key, a card number, a phone number) is a `string`.
- JSON has no `NaN` or `Infinity`; neither can be stored.
- `display: "decimal:N"` and `display: "currency:…"` round **for
  display only**; the stored value is unchanged.

Exact decimal arithmetic (money that must reconcile to the cent) is
not yet provided by the format. Until it is, store amounts as an
`integer` count of the smallest unit (cents) where exactness matters.

### Field constraints

`required`, `unique`, `enum`, `minimum`, `maximum`, `exclusiveMinimum`,
`exclusiveMaximum`, `minLength`, `maxLength`, `pattern`.

`minimum` and `maximum` include the bound; `exclusiveMinimum` and
`exclusiveMaximum` don't (`"exclusiveMinimum": 0` is "more than 0").
All four apply to numbers, dates, times, durations, years and
year-months. These are Table Schema's constraints, under its names
(D67).

`unique`: no two rows hold the same value in the field. Empty values
(absent, `null`, `""`) don't count, so a field that isn't `required`
can be empty in any number of rows. Values compare as their JSON.

`minLength` and `maxLength` count characters (Unicode code points), as
JSON Schema does: an emoji is one, though JavaScript's `length` says 2.
They, and `pattern`, hold any value written as text.

`pattern` is an ECMA-262 regular expression, read as JSON Schema reads
one: with the `u` flag, and found anywhere in the text unless `^` and
`$` anchor it (`\d` is `0`–`9` only, `\w` ASCII letters, digits and `_`,
`\b` a boundary between those and anything else, `\s` ECMA-262's white
space and line breaks, and `.` one character, never a line break). A
checker that can't read a pattern exactly so says the field's pattern
isn't checked, and checks nothing against it rather than guessing. The
reference engine matches in time linear in the text, so no pattern can
stall a check, and says that of a pattern with a lookaround, a
backreference or a Unicode property (`\p{…}`), a repeat too large for it,
or one that isn't a regular expression with the `u` flag at all.

#### Choices: `categories`

A field that offers a list of choices lists them in `categories`, as
Table Schema does (D68). Each entry is **either** a bare value **or**
an object carrying how it is shown:

```json
{
  "categories": [
    { "value": "planning", "color": "gray",   "label": "Planning" },
    { "value": "active",   "color": "green",  "label": "Active"   },
    "done"
  ]
}
```

- `value` (required) — the stored data value. This is the only part
  that participates in validation and choice-ordered sort/group.
- `color` (optional): a symbolic name, one of: `gray`, `brown`, `red`,
  `orange`, `yellow`, `lime`, `green`, `mint`, `teal`, `cyan`, `blue`,
  `indigo`, `purple`, `pink`. Consumers map the name onto their own
  light/dark theme; the format never stores hex. A reader MUST show a
  name it doesn't know (or no colour) as `gray`, and MUST show the
  choice's label whatever its colour, since colour is never the only
  carrier of meaning. The reference light and dark pairs, and the
  contrast rule they meet, are in DECISIONS D43. `color` is this
  format's own key; Table Schema readers skip it.
- `label` (optional) — display-only text; defaults to `value`.

Bare values and objects may be mixed in one array. Readers MUST
coerce a bare value `"x"` into `{ "value": "x" }` (reference:
`enumOptions()` in `@workspace.sh/table-core`). Writers MAY emit
either form — objects when color/label is set, values otherwise. A
value outside the choices is invalid.

`constraints.enum` keeps Table Schema's meaning: a plain list of the
values allowed, with no labels. A field with `enum` and no
`categories` is read as offering those values as its choices. Files
written before D68 kept their choices, objects included, in
`constraints.enum`; readers MUST read them as `categories`, and
writers write `categories`.

#### Multi-select

`categories` on an `array` field constrain each item: the value is a
list of choices, as a Notion or Airtable multi-select is (DECISIONS
D35). `["emea", "priority"]` is valid when both are choices; an empty
array is valid, and `required` still rejects it as empty. Colours and
labels apply to each item.

### Field annotations

- `title: "<text>"` — the column's display name. Defaults to `name`.
  It MAY change freely, and changing it changes nothing else. `name` is
  the stored key that rows, views, relations and computed-field
  expressions refer to: changing it is renaming the field (below).
- `align: "start" | "center" | "end"` — column alignment in grid
  layouts, relative to the reading direction: `start` is the left in a
  left-to-right layout and the right in a right-to-left one (D40).
  Defaults by type: `end` for `number`, `integer` and `year`; `center`
  for `boolean`; `start` otherwise (reference: `effectiveAlign()`).
  Display-only.
- `format: "<token>"` — how the stored value is written, as Table
  Schema means it (D68): for a `string`, `email`, `uri`, `uuid` or
  `binary`; otherwise `default`. Absent is `default`.
- `display: "<token>"` — how the value is shown, from a closed
  vocabulary (see "Field display" below). Renderer hint; no validator
  effect. Stored values stay raw.
- `icon: "<emoji-or-name>"` — an emoji (`"💰"`) or symbolic name
  (`"calendar"`) shown beside the field title. Display-only;
  consumers MAY ignore.
- `example: <value>` — a typical value, shown as a placeholder where a
  value is typed. Display-only, round-trips (D67).
- `rdfType: "<URI>"` — what the values are, as a class in a shared
  vocabulary (`"https://schema.org/telephone"`,
  `"https://schema.org/Person"`), for tools and agents that understand
  that vocabulary. Display-only, round-trips (D67).
- `description: "<text>"` — hover-help / accessibility text.
  Display-only, round-trips.
- `attachment: true` — the value is a filename inside `attachments/`.
- `relation: { table: "<name>", field: "id", cardinality?: "one" | "many" }`
  — the value points at a row (or, for `"many"`, an array of rows) in
  the table named `<name>`, by that table's system `id`.
  `cardinality` defaults to `"one"`; `"many"` means the row value is
  an array of ids. The name resolves **within the same bundle first**
  (section 1). A name the bundle doesn't contain names **another
  `.table` beside it**: `<name>.table` in the same folder as this
  bundle. Its rows are that file's table named `<name>`, or, when the
  file holds exactly one table, that table. When there is no such file,
  or it holds neither, the relation is dangling: its values are kept,
  and shown as unresolved, never dropped. An app MAY look further (a
  workspace's other folders) only after this. Only the file beside it
  is read for this: that file's own relations to further files are
  resolved from that file, when it is open in its own right (D3, D47).
- `deprecated: true` — the field is kept for backwards compatibility
  but should not be shown in new UIs.
- `computed: { expr, dialect }` — a formula; see "Computed fields".

### Field display

`display` declares how a value is shown, from a closed vocabulary — a
portable list, not an arbitrary printf string. Stored values remain
raw (ISO dates, decimal numbers, plain text); locale-aware rendering
is the consumer's job (`Intl.NumberFormat` / `Intl.DateTimeFormat`).
Reference renderer: `formatValue()` in `@workspace.sh/table-core`.
Unknown tokens fall back to plain text.

**Number** (`number`, `integer`, `year`): `integer`, `decimal:N`
(N fraction digits), `percent`, `currency:<ISO-4217>` (e.g.
`currency:USD`), `duration:seconds`, `scientific:N` (N fraction
digits: `scientific:2` shows 12345 as `1.23E+04`), `fraction` (`1.25`
as `1 1/4`, to the nearest fraction with a denominator below 100).
`decimal:N` and `currency:<ISO-4217>` MAY end `:parens`, which shows a
negative number in brackets without its sign (`currency:USD:parens`
shows −1200 as `($1,200.00)`). D53.

**Currency is a unit** (DECISIONS D33). `currency:<ISO-4217>` names
what the stored number is in, not only how it looks, so changing it
relabels every value and converts none. A `.table/` holds no exchange
rates and a reader never fetches one. A computed field with no
`display` of its own is shown in the currency of the fields it reads
when they all share one, so a formula over dollars is shown in
dollars; when they are in different currencies it is shown as a plain
number. Converting is a formula over a rate kept as data:
`(* budget usd_to_eur)`.

**Date** (`date`, `datetime`): `iso` (default), `short`, `long`,
`weekday`, `relative`.

**String** (`string`): `plain` (default), `markdown` (already
honoured by the body editor), `phone`. A link is a string whose
`format` is `uri`, and an address one whose `format` is `email`: both
are shown as links, with no `display` needed. `phone` is a link too;
the stored value is the raw target.

**Before D68** a file kept the display token in `format` (`"format":
"currency:USD"`, `"format": "long"`), and wrote a link as `"format":
"url"`. Readers MUST read such a `format` as the field's `display`
(and `url` as `format: "uri"`); writers write the form above.

**Phone numbers** (`display: "phone"`). A writer SHOULD store a number in
international form, `+` and digits only (E.164: `+442079460000`), with
an extension after `;ext=` as a `tel:` URI writes it (RFC 3966:
`+442079460000;ext=204`). An app helps the person typing rather than
asking them to know this: it formats the number as they type, for the
region they're in; adds that region's country code to a number typed
without one; and accepts digits, spaces, `+`, `(`, `)`, `-` and an
extension (`ext.`, `x`, `#`), but not letters. It shows a stored
number spaced for the reader's region (`+44 20 7946 0000 ext. 204`)
and calls it as `tel:+442079460000;ext=204`. A number that can't be
made international, such as a short code (`999`, `111`), is stored as
typed, digits only. A value written by another tool that doesn't fit
is shown as it is, as plain text, and kept.

### Computed fields

A field MAY carry a `computed` declaration for a formula whose result
is derived, never stored:

```json
{
  "name": "per_month",
  "title": "Budget / month",
  "type": "number",
  "computed": { "expr": "(round (/ budget 12) 0)", "dialect": "table-expr-v1" }
}
```

The expression lives in the schema (one definition for every row);
the result is **never persisted** — recomputed on read, so there is
no "stored 100 but recomputes to 110" staleness class. Writers drop
computed fields from the rows files, and validation skips them. The
optional `index.sqlite` cache MAY materialise results for query speed.

`expr` holds only the canonical `table-expr-v1` form (DECISIONS D29):
a formula typed in another syntax (`=price * quantity`) is compiled
before it is saved, and one that cannot be compiled is refused at
authoring time — never stored as raw text. A reader given an `expr`
it cannot parse, or a `dialect` it doesn't know, renders the field
empty and reports it.

**`table-expr-v1`** (standard library: DECISIONS D32):

- `(function arg …)`; numbers and strings as in JSON; `true`, `false`.
- A bare word is a field of the same row; `(field "unit price")`
  reaches a field whose name isn't a bare word. Another computed field
  may be used; a loop between computed fields is `#REF!`.
- `(field "q1" "income")` is the field `q1` of the row whose system
  `id` is `"income"`: a reference to another row (DECISIONS D34). It is
  how a coordinate typed in a column's header editor (`=B7`), or pinned
  with `$` in a cell (`=$B$7`), is stored, so sorting or filtering never
  changes what it reads.
- `(at "q1" -1 "by-date")` reads by place: the field `q1` of whatever row
  is one above this one in the Sheet view `by-date` (see "References by
  place" below, and DECISIONS D41).
- Function names are case-insensitive and stored lowercase; field
  names are case-sensitive.
- `.table`'s own forms never take an OpenFormula function's name
  (DECISIONS D38, D48). Three were renamed on 14 October 2026:
  `column` is now `values`, `lookup` is `related`, and `concat` is
  `concatenate`. A reader MUST read the former names as the new ones;
  a writer MUST store the new ones.
- A formula reads its own row, any other row it names by `id`, and any
  row it names by its place in a Sheet view.
- Reading across rows and tables (DECISIONS D36):
  - `(values "q1")` is every row's `q1`, as a list, in file order.
  - `(related "company" "industry")` follows this row's relation field
    `company` to its row and reads `industry` there (a list for a
    relation of cardinality `many`).
  - `(linked "deals" "company" "value")` is the `value` of every row in
    `deals` whose `company` field points at this row, as a list: a
    rollup's input.
  - Any of the three MUST read `id` as the row's system `id` (section 3),
    though it isn't a field: `(count (linked "deals" "company" "id"))`
    is how many deals point at this row. An `id` is never empty, so it
    counts rows where any other field counts only those that fill it.
  - A list is not a cell value on its own terms: `sum`, `min`, `max`,
    `average` and `count` take lists, as spreadsheet functions take
    ranges; arithmetic on a list is `#VALUE!`. A formula whose result is
    a list shows it as its items.
  - Which table a name like `"deals"` means is resolved as relations are
    (section 10): the app supplies the tables. A reader without them
    shows `#REF!` rather than guessing.

**OpenFormula in the stored form.** Formula meaning is OpenFormula's
(ODF 1.4 Part 4, DECISIONS D38). Its expressions are written as
follows; the public conformance suite in `conformance/openformula/`
uses exactly this form, with one addition of its own: `(ref "A1")`
reads a cell of the test's sheet, and is not part of the stored form.

- A function call `ROUND(2.348;2)` is `(round 2.348 2)`: lowercase,
  arguments in order.
- An operator is a call named by its OpenFormula symbol: `(+ a b)`,
  `(- a b)`, `(* a b)`, `(/ a b)`, `(& a b)`, `(= a b)`, `(<> a b)`,
  `(< a b)`, `(<= a b)`, `(> a b)`, `(>= a b)`. Prefix `-a` is
  `(- a)`, prefix `+a` is `(+ a)`, and postfix `a%` is `(% a)`.
- `a^b` is `(power a b)`. `^` isn't a legal EDN symbol, and OpenFormula
  defines `^` as `POWER(a; b)` (6.4.6).
- `TRUE()` and `FALSE()` are the literals `true` and `false`.
- An inline array `{1;2|3;4}` is a vector of rows, `[[1 2] [3 4]]`.
- An omitted argument, as in `ROUND(2.5;)`, is `nil`.
- Precedence needs no rules here: the brackets say it. A client's
  typed syntax follows OpenFormula's Table 1 (5.5) when it compiles.

**The stored form stays this small.** A formula, a field's or a cell's
(section 3), is written only with lists `(f a b)`, bare words, numbers,
strings, `true`, `false`, `nil` and vectors of rows for arrays.

- A **bare word** is what EDN calls a symbol: it starts with a letter
  or one of `* + ! - _ ? < > = & %` (not `+` or `-` followed by a
  digit), and goes on with letters, digits and those characters, `.`
  and `/`; `/` alone, division, is one too. At the head of a list it names a function; anywhere else, a
  field of this row. A field whose name isn't a bare word, or is
  `true`, `false` or `nil`, is reached with `(field "name")`.
- EDN's other forms (keywords, maps, sets, tags, `N` and `M` numbers,
  quoting, `#_`) are not formulas. A writer never stores them, and a
  reader given one treats the formula as one it can't parse (above).
- A function or form joins the stored form only if it is one of
  `.table`'s own forms above, or a published standard defines it (D38:
  OpenFormula first). A standard's formula converts to the stored form
  and back: from the stored form to the standard's text and back gives
  the same stored form, and from text to the stored form and back gives
  text with the same meaning (spacing, case and brackets may differ).
  No one application's formula language decides what a `.table` can
  say.

The reference evaluator doesn't read arrays or `nil` yet, and covers
only the functions below; the engine that replaces it covers
OpenFormula (#124). `conformance/openformula/REPORT.md` measures both.

**Conformance tests and where they come from.** An implementation
checks its formulas against the public cases in
`conformance/openformula/`, each written in the stored form above and
naming the file and cell it came from. They come from one source:

| Source | Expected answers written by | Licence | Cases |
| --- | --- | --- | --- |
| LibreOffice's function tests, [`sc/qa/unit/data/functions`](https://github.com/LibreOffice/core/tree/master/sc/qa/unit/data/functions) at commit `a8b4e7c` | LibreOffice's test authors (11,062 typed values) and LibreOffice (995 calculated when the file was saved). LibreOffice's own test run passes them. | MPL-2.0 (LibreOffice's licence; the files state none of their own) | 11,293 |

No case is taken from Excel. Other candidate sources (IronCalc's test
workbooks, ECMA-376's worked examples, Formula.js's tests) are listed in
`conformance/openformula/README.md` with what is and isn't known about
each; none is used until it's verified and listed here. OpenFormula
itself contains no test cases.

| Functions | Behaviour |
| --- | --- |
| `+` `*` | any number of arguments |
| `-` | one argument negates; two subtract |
| `/` | two arguments; dividing by zero is `#DIV/0!` |
| `sum` `min` `max` | any number of arguments, lists included; empty values are skipped |
| `average` | the mean of its arguments, lists included; empty values are skipped |
| `count` | how many non-empty values its arguments hold, lists included |
| `values` `related` `linked` | read across rows and tables (above); each gives a list, or one value for a `related` of cardinality `one` |
| `round` | `(round x)` or `(round x digits)`; halves round away from zero |
| `abs` | absolute value |
| `=` `<>` | equality; two empties are equal |
| `<` `<=` `>` `>=` | two numbers or two strings |
| `and` `or` `not` | `true` / `false` only |
| `if` | `(if test then)` or `(if test then else)`; only the chosen branch is evaluated; an empty test takes `else` |
| `isblank` | `true` when the value is empty |
| `concatenate` | joins its arguments as text; empties add nothing (`&` in the typed form) |
| `upper` `lower` `len` | text; `len` counts characters |
| `today` `now` `rand` | no arguments: the reader's date (`YYYY-MM-DD`), the instant in UTC (`…T12:00:05Z`), a number from 0 up to 1. One moment for every cell worked out together; never stored, never remembered, so a table that uses them is worked out whenever it's read (D55) |

**Empty values** (see "Empty values"): an empty argument makes
arithmetic, comparison with `<`/`>`, and text functions empty; `sum`,
`min`, `max` skip it.

**Errors** are values, shown as their code, and pass through anything
that uses them: `#DIV/0!` (division by zero), `#VALUE!` (wrong kind of
argument, or wrong number of arguments), `#NAME?` (unknown function
or field), `#REF!` (a computed field that depends on itself, directly or through
other rows, or a reference to a row or table that isn't there), `#NUM!`
(a result too large to represent). A loop is `#REF!` unless the table
asks for iteration (D60): its own `meta.json`'s
`iteration: { "max": <passes>, "change": <smallest change> }` works its
formulas out in whole passes, a loop reading what the pass before gave
(0 on the first), up to `max` passes, until no number changes by more
than `change`, as a spreadsheet's iterative calculation does.

How an app shows an error is its own choice: the code is the value, and
what anything that uses it sees. Workspace's apps show a few plain words
and a mark for the kind of problem, with the code in the hover (D61).

**Worked examples** (illustrative). Each row of this table is checked
against the reference evaluator by `packages/core/src/spec-examples.test.ts`,
so an example here can't drift from what the evaluator does. `→` is the
result; `empty` means the cell shows nothing.

<!-- worked-examples:start -->
| Row | `expr` | → |
| --- | --- | --- |
| `{"price": 2.5, "quantity": 4}` | `(* price quantity)` | `10` |
| `{"price": 2.5}` | `(* price quantity)` | empty |
| `{"price": 2.5}` | `(sum price quantity)` | `2.5` |
| `{}` | `(sum price quantity)` | empty |
| `{"budget": 50000}` | `(round (/ budget 12) 0)` | `4167` |
| `{}` | `(round 2.5)` | `3` |
| `{}` | `(round -2.5)` | `-3` |
| `{}` | `(round 3.14159 2)` | `3.14` |
| `{"budget": 7000, "status": "done"}` | `(if (= status "done") budget 0)` | `7000` |
| `{"budget": 7000}` | `(if (= status "done") budget 0)` | `0` |
| `{"price": 1, "quantity": 0}` | `(if (= quantity 0) 0 (/ price quantity))` | `0` |
| `{"price": 1, "quantity": 0}` | `(/ price quantity)` | `#DIV/0!` |
| `{"price": 1}` | `(* price "x")` | `#VALUE!` |
| `{"price": 1}` | `(* Price 2)` | `#NAME?` |
| `{"price": 1}` | `(SUM price 1)` | `2` |
| `{"unit price": 3, "quantity": 2}` | `(* (field "unit price") quantity)` | `6` |
| `{"status": "active", "price": 5}` | `(concatenate status ": " price)` | `"active: 5"` |
| `{}` | `(if (isblank status) "none" status)` | `"none"` |
| `{"status": "done"}` | `(upper status)` | `"DONE"` |
| `{}` | `(* 1e308 10)` | `#NUM!` |
<!-- worked-examples:end -->

**References to another row.** Checked the same way, over this table,
whose `share` field is `(/ q1 (field "q1" "income"))`:

```
{"id": "rent",   "item": "Rent",   "q1": 3000}
{"id": "food",   "item": "Food",   "q1": 1200}
{"id": "income", "item": "Income", "q1": 12000}
```

<!-- other-row-examples:start -->
| Row | `expr` | → |
| --- | --- | --- |
| `rent` | `(/ q1 (field "q1" "income"))` | `0.25` |
| `food` | `(/ q1 (field "q1" "income"))` | `0.1` |
| `income` | `(/ q1 (field "q1" "income"))` | `1` |
| `rent` | `(- q1 (field "q1" "food"))` | `1800` |
| `rent` | `(field "q1" "gone")` | `#REF!` |
| `rent` | `(field "q1" "income" "extra")` | `#VALUE!` |
| `rent` | `(sum (values "q1"))` | `16200` |
| `rent` | `(count (values "q1"))` | `3` |
| `rent` | `(/ q1 (max (values "q1")))` | `0.25` |
<!-- other-row-examples:end -->

**References by place** (DECISIONS D41). A Sheet view (section 4)
numbers its rows, and a formula may read a row by that number rather
than by its `id`. Such a reference always names the Sheet view it
counts in, by the view's `id`, so its answer is the same for every
reader and doesn't depend on anyone's screen.

- `(at "field" <offset> "<view>")`: the field of the row `<offset>` rows
  from this one in that Sheet view: `-1` is the row above, `0` this row.
- `(range "field" <from> "field" <to> "<view>")`: a block of cells, as a
  spreadsheet range. Each corner's row is an integer (an offset from this
  row), a string (a row `id`, pinned), or `nil` (an open end: `C:C`).
  The corners may come either way round. An open end runs to the edge
  of the grid on its side, so `(range "c" nil "c" -1 "v")` is every row
  above this one, and no rows in row 1. The fields between the two
  corners are the Sheet view's columns between them.
- A reference into another table's Sheet view adds the table's name
  last: `(range "value" nil "value" nil "pipeline" "deals")`. There, a
  single cell is always pinned by `id`.
- `(row x)` and `(rows x)` take an `at` or `range` and give its position
  or its number of rows in the grid, never its value.
- A place above the first row or past the last reads as an empty cell;
  `row` of such a place is `#REF!`.
- A reference to a Sheet view that doesn't exist, or is no longer a
  Sheet view, is `#REF!`.
- A Sheet view whose saved sort or grouping depends on a place in that
  same view is a loop: every reference by place into it is `#REF!`,
  and it numbers its rows in file order.
- How these are typed and shown: in a Sheet view's cell, `=C6` typed in
  row 7 is "the row above" (`at`); `=$C$6` pins that row by `id`. Another
  Sheet view is shown as `'By date'!C6`, another table's as
  `'Deals: Pipeline'!C6`.

Reference: `computeRows()` / `parseExpr()` in `@workspace.sh/table-core`;
`applyView()` computes before filtering and sorting, so views can use
computed fields. The Excel-style authoring surface D29 describes is
`compileFormula()` (typed → stored, refusing what can't compile) and
`printFormula()` (stored → shown), in the same package.

### Schema evolution

A field MAY be added, removed or renamed.

- **Removed:** its values go from every row, and its uses from every
  view. A formula that read it shows its error until it's changed. To
  retire a field and keep its values, mark it `deprecated: true`.
- **Renamed** (DECISIONS D63): its `name` is rewritten everywhere the
  `.table` uses it, in one save. That is the rows' keys, `primaryKey`,
  every view key that names a field, `cells/` lines, every formula that
  reads it (in its table or another), and every relation whose `field`
  is it. Its `id` stays, so a link that names it by `id` still finds
  it. A writer MUST NOT save a rename with some uses rewritten and
  others not. The history isn't rewritten: what it recorded
  before the rename names the field as it was then.
- To show a field under another name and change nothing else, change
  its `title` (above).

Reordering enum values changes sort/group semantics and SHOULD bump
`schema-version`.

### Manifest declaration

Schema files MAY include third-party extension keys with the `x-`
prefix. Readers MUST ignore unknown keys; writers MUST preserve them
on round-trip.

## 3. Rows (`rows/`)

A table's rows are NDJSON files in its `rows/` folder: one JSON object
per line. Each row is independently parseable. Blank lines are
skipped. Each file ends with a trailing `\n` (POSIX-correct).

```ndjson
{"id":"p1","title":"Workspace v1","status":"active","priority":1}
{"id":"p2","title":"Table file format spike","status":"done","priority":2}
```

### The rows files (DECISIONS D51)

The rows are split across files so that no file grows too large for
version control without a large-file extension: GitHub warns at 50 MB
and refuses 100 MB. Every table has the folder, however small; a small
table's is one file, `rows/0001.ndjson`.

- **Order.** The table's rows are the files' lines read in the files'
  name order, as UTF-8 bytes compare: that is the table's file order.
- **Size.** A writer starts a new file when the one it's writing has
  passed **about 25 MB** (25,000,000 bytes): no file nears the 50 MB
  warning, and the limit costs nothing to keep, since a writer counts
  the bytes it writes. A single row larger than that has a file to
  itself. Files are never rebalanced or merged, so their sizes vary:
  where the files split depends on how the table was edited, and isn't
  part of the canonical serialisation (below). A file emptied of rows
  is removed.
- **Names.** A file's name is a number of four digits, then any
  lowercase letters, then `.ndjson`. New rows at the end go in the last
  file, and a new file there takes the next number (`0002` after
  `0001`, `10000` after `9999`). A file that passes the limit in the
  middle of the table (rows inserted there) splits: its second half
  goes to a new file whose name sorts between its own and the next,
  made by adding letters (`0002m` between `0002` and `0003`; then
  `0002g` before it, `0002t` after it, `0002am` between `0002a` and
  `0002b`). Digits for files added at the end and letters for splits
  sort the same as bytes compare and as file browsers sort numbers by
  value, so the folder lists in file order everywhere. No file but the
  new one is renamed.
- **Before this** (`formatVersion` 1), a table's rows were one file,
  `rows.ndjson`. A reader reads it as the table's only rows file; a
  writer writes `rows/` and removes `rows.ndjson`.

```
tables/deals/rows/
├── 0001.ndjson        ~25 MB
├── 0002.ndjson
├── 0002m.ndjson       the second half of 0002, after rows were inserted there
└── 0003.ndjson        new rows go here, at the end
```

### A cell's own formula (`cells/`)

A cell MAY have its own formula, kept beside the rows
in the table's `cells/` folder, so the rows files hold only values
(DECISIONS D52):

```ndjson
{"id":"r7","field":"total","expr":"(* price qty)"}
```

One line is one cell: the row's `id`, the field's `name`, and:

- **`expr`**: the cell's formula, in the stored form of section 2
  ("Computed fields"), with the same meaning: a bare word is a field
  of this row.
- **`dialect`** (optional): as a computed field's; absent means
  `table-expr-v1`.
- **`note`** (optional): a note on the cell, as a spreadsheet's cell
  note: text, shown beside the cell and never in its value (D57). A
  line may have a note and no `expr`: the cell then keeps its value.
  Threaded discussion is the app's, not the file's.

A line has an `expr`, a `note`, or both. What the formula does:

- **In a stored field**, the cell shows the formula's result. The
  result is never stored: a writer leaves the field out of that row in
  the rows files. A row that has a value there as well was written by
  an app that doesn't know `cells/`, after the formula was set: the
  value wins, and a writer removes the formula's line.
- **In a computed field**, the cell's formula is used instead of the
  field's, for this row only. An app MAY mark such a cell, as a
  spreadsheet marks a formula unlike its neighbours'.
- **Any field but `id`** may have one (`id` isn't a field, section 3,
  "System `id`").
- **Its result is a value like any other.** Views sort, filter, group
  and total by it; `values`, `related` and `linked` read it; another
  formula may use it. It is checked against the field's type as a
  typed value is, and one the field can't hold is `#VALUE!`. A loop,
  through any mix of fields' and cells' formulas, is `#REF!` in every
  cell on it.
- **Validation** (section 9) treats the cell as a computed field's:
  its result isn't checked against the field's constraints, and it
  counts as filled for `required`.
- **A formula that can't be read** (an `expr` that doesn't parse, a
  `dialect` the reader doesn't know) makes the cell empty, and the
  reader reports it, as for a computed field.

Rules:

- **Files.** NDJSON, named and split as the rows files are (section 3,
  "The rows files"); a small table's is `cells/0001.ndjson`. The order
  of lines carries no meaning.
- **One line per cell.** Two lines for one cell (after a merge, say)
  are read as a row's repeated `id` is (section 3, "A repeated `id`"):
  the first is used, a later one the same exactly is left out, and one
  that differs is kept as it is, and said, until that cell's formula is
  next set, which replaces them.
- **Lines are never lost by accident.** A line whose row or field the
  reader can't find (a row that comes back in a merge, a field hidden
  by an index, section 8) is ignored but kept, as is a line the reader
  can't parse (section 3, "Reader error contract"). A writer removes a
  cell's line only when that cell's formula is removed, its row is
  deleted, or its field is removed from the schema.
- **Other keys.** A reader ignores keys it doesn't know; a writer
  keeps them.
- **Canonical form.** Lines in the rows' file order, then the schema's
  field order; keys in the order `id`, `field`, `expr`, `dialect`, `note`.
- **A version bump.** A reader that doesn't know `cells/` ignores it
  (section 1, unknown files) and shows such cells empty or with their
  field's formula, so `cells/` came with `formatVersion` 3 (section 12).

### System `id`

Every row MUST have an `id` field at the top level. The `id` is
**system-level**: it is minted by the writer, never edited by the
user, and never declared in `schema.json` (it is implicit on every
row).

**Validity** is deliberately loose: any non-empty string, unique
within the table. Readable ids (`p1`, `budget-2026`) are legal — a
`.table/` written by another tool, or by an agent outside a managed
workspace, should not need opaque identifiers.

**Writer-minted ids** SHOULD be 26 characters of z-base-32, the
alphabet `ybndrfg8ejkmcpqxot1uwisza345h769` (130 bits; reference:
`newId()` in `@workspace.sh/table-core`), as a history entry's is.
A view's id, like a field's, is 13 characters (65 bits; `newViewId()`):
it only has to be unique among one table's views, and it travels in
links. The length follows how many there can be: rows and history
entries run to millions, minted on many devices and merged; a table
has a handful of views and fields. The alphabet is deliberately **case-safe**: ids are used verbatim in filenames (`bodies/{title}--{id}.md`),
and on case-insensitive filesystems (default APFS, NTFS) two ids
differing only in letter case would resolve to the same path and
silently overwrite each other. For the same reason, all ids — minted
or readable — MUST be filename-safe and SHOULD avoid case-only
distinctions from other ids in the table. (DECISIONS D23.)

`id` is what cross-table `relation` references resolve against.
`primaryKey` (if present) is a separate domain-level uniqueness
constraint over user-facing fields, not row identity.

`uniqueKeys` (optional, in `schema.json`) lists combinations of fields
that no two rows may share, as `primaryKey` does for one combination:
`"uniqueKeys": [["person", "week"]]` is one timesheet row per person
per week. Unlike `primaryKey`, a row with any of those fields empty is
not checked (D67).

`missingValues` (optional, in `schema.json`) lists the strings that
mean "empty" when values are read from text, as a CSV is imported:
`"missingValues": ["", "n/a", "-"]`. Absent, only `""` does. It never
changes stored values, which are already JSON (D67).

### Row ordering

Row order across the rows files (in their name order, then line
order) is the table's **file order**. It means
something: `(values "x")` reads in it, and a Sheet view with no saved
sort numbers its rows in it (DECISIONS D41). How rows are shown is
still each view's business (`sort`, `group`, `order`). Appending a new
row to the end MUST be a valid edit, and so is inserting one at a
position.

### A repeated `id`

Two lines with one `id` (both sides of a merge, say) are one row
(DECISIONS D54). The **first**, in the files' name order and then line
order, is the row. (Neither is, once that `id` is erased: section 15.) A later line that is the same row exactly (the same
keys and values) is left out, and the reader says so. A later line that
differs is a line the reader can't read (below): kept as it is, put
back where it was, and said when the table is opened. Nothing either
side wrote is lost, and the table is valid again once it's saved.

### Keeping a table in git

Not part of the format; a way to keep a table in git without conflicts.
New rows go at the end of the last rows file, so two branches that each
add rows change the same lines, and git calls it a conflict. A
`.gitattributes` at the top of the repository merges these files by
keeping both sides' lines, wherever a `.table` folder is in it:

```
**/*.table/tables/*/rows/*.ndjson   merge=union
**/*.table/tables/*/cells/*.ndjson  merge=union
**/*.table/tables/*/history/*.ndjson merge=union
**/*.table/tables/*/agreed.ndjson   merge=union
**/*.table/tables/*/answers.ndjson  merge=union
**/*.table/tables/*/erased.ndjson   merge=union
```

- Rows added on both branches all come through, ours then theirs: a
  file order like any other.
- A row changed on both branches comes through twice, and is read as
  "A repeated `id`" says. So can a row neither changed, near one that
  was: that copy is the same exactly, and is left out.
- A history file only ever has lines added, but to erase (section 14), so
  a union is what merging it means.
- A union can bring back a line that was erased on one side. The line in
  `erased.ndjson`, which it keeps as well, is what takes it out again
  (section 15). Git's own history still has it.

### Reader error contract

Readers SHOULD be **skip-and-collect**, not fail-fast (DECISIONS
D25): a malformed NDJSON line, a row without a system `id`, or a
malformed *optional* file (views.json, meta.json) degrades to a
per-item diagnostic while every valid row still loads. The format is
line-oriented text that passes through version control, transports
and other people's tools — one damaged line or a merge-conflict marker
must not make the whole table unreadable.

A writer MUST NOT lose a line it couldn't read, but for one that names
something erased (section 15). Writing the table
back, it puts each such line where it was, after the row it followed
(at the end when that row has gone), exactly as it was: a typo or a
conflict marker stays in the file for a person or a tool to fix,
rather than being deleted by the next save. An app SHOULD say, when
it opens the file, which lines it couldn't read. (The reference
reader keeps them as `unread` on the parsed table; an index that
writes the rows back out doesn't hold a table with such lines.)

The one fatal case: `schema.json` missing or malformed. A `.table/`
without a readable schema is not a table; there is nothing sound to
degrade to.

Reference shape: `parseTable` returns `diagnostics` (same structure
as validation errors; `rowIndex` is the zero-based line number in its
rows file, which the message names, or −1 for file-level problems). Strict consumers MAY
treat any diagnostic as an error — the contract is that the *reader*
does not have to.

### Canonical write order

Writers MUST keep file order: a row stays on its line unless someone
moves it, and a new row goes where it was inserted (at the end, unless
placed). Writers SHOULD produce a **canonical serialisation**: within
each row, keys in schema declaration order with `id` first.

Why this matters: two independent writers materialising the same
logical state should produce **byte-identical** files. Without a
canonical form, equal states produce unequal bytes — git sees phantom
diffs, content-addressed storage can't deduplicate, and a sync engine
can't answer "have these replicas converged?" with a hash comparison.
Deterministic output is what lets git and log-based replication (see
docs/STORAGE-AND-SYNC.md) compose instead of compete.

This is a SHOULD, not a MUST: a `.table/` from a writer that shuffles
keys is still valid. Canonical order is a property of well-behaved
writers, not a validity rule.

## 4. `views.json`

A list of saved views. Views are **shared/team views only** — personal
view state (last opened, scroll position, etc.) lives in app-local
storage outside the `.table/` directory.

```json
[
  {
    "id": "v1",
    "name": "Active by priority",
    "layout": "table",
    "fields": ["title", "status", "priority"],
    "filter": [{ "field": "status", "operator": "neq", "value": "done" }],
    "sort": [{ "field": "priority", "direction": "asc" }]
  }
]
```

### Layouts

`table`, `board`, `gallery`, `list`, `calendar`, `chart`, `form`. The
`layout` field is a fixed enum — apps render based on this value. A reader
shows a view with a layout it doesn't know as a table, and keeps its keys.

The `name` field is **free-form** and user-facing — it's what shows up
in view switchers and lists. Apps must not parse it; it can be in any
language and contain any Unicode text. The pair `(layout, name)` lets
the same layout type appear multiple times with different names (e.g.
two `"table"` views named "Active" and "Done").

### Filter operators

`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `not_contains`,
`starts_with`, `ends_with`, `empty`, `not_empty`, `in`, `not_in`.

On an `array` value, `contains` and `not_contains` ask whether it has
the given item, and `in` / `not_in` whether any of its items is in the
given list. An empty cell satisfies none of `gt`, `gte`, `lt` or `lte`.
On a `datetime` field those four compare the instants the values name,
as sorting does, so values with different offsets compare rightly; a
value that isn't a datetime compares as text.

### Sort behaviour

- For enum fields, sort by the enum's **declared order** (not
  alphabetical).
- `date`, `datetime` and `time` values sort chronologically, per
  "Value encodings" (section 2) — not by string comparison, which
  misorders `datetime` values carrying different offsets.
- Null/undefined values sort **last regardless of direction**
  (asc and desc).
- Text sorts by Unicode code point, ignoring case (Unicode's default
  lower case, never a particular language's); when two values differ
  only in case, capitals come first. So `A, a, B, b`, and `é` after `z`.
  The order is the same on every device, whatever language a reader
  uses, because a saved sort's order is shared (reference:
  `compareText`).
- In a field holding different kinds of value, numbers come first, then
  text, then `true`/`false`.
- Rows that tie keep file order.
- An app MAY sort by its reader's language for a sort it doesn't save,
  one that changes only that reader's screen.

### Group behaviour

- Returns rows bucketed by the group field value.
- Keys are ordered by the field's enum declaration when an enum
  constraint is present; otherwise by row arrival.
- Rows with null/undefined/empty group value go into the literal
  `"(empty)"` bucket, which always sorts last.

### Grouping, manual order and column widths

- `group: { "field": "<name>" }` — bucket rows by that field's value
  (see "Group behaviour" above).
- `order: ["<row id>", …]` — a manual row order, set by drag-and-drop
  reordering. When present and non-empty it takes precedence over
  `sort` for the rows it lists; rows it does not list follow, in file
  order. Ids that match no row are ignored.
- `columnWidths: { "<field name>": <pixels> }` — column widths set by
  resizing in table layouts. Columns not listed use the app's default.
  Display-only.
- `rowHeight: <pixels>` — the default height of body rows in a table
  layout, for rows without their own in `rowHeights`. Each row shows
  as many lines of text as fit and clips the rest; absent means one
  line. Display-only.
- `frozen: { columns?: <n>, rows?: <n> }` — the first `columns`
  columns and the first `rows` rows of a table layout stay where they
  are while the rest scroll (D58). Absent: the app's own choice (the
  reference apps keep the first column). Display-only.
- `hidden: ["<row id>", …]` — rows this view leaves out without a
  filter, as a spreadsheet hides rows (D58). A Sheet view keeps their
  numbers, as it does for filtered rows; formulas read them as ever.
  Ids that match no row are ignored. A view's `fields` already hides
  columns.
- `merged: [{ "from": { "field": "<f>", "row": "<id>" }, "to": { … } }]`
  — in a table layout, a block of cells shown as one, with the value of
  its top-left cell (D58). The other cells keep their values, which are
  shown again when the merge goes. A block whose rows aren't next to
  each other in the grid (after a sort, say) isn't drawn merged.
  Display-only.
- `rowHeights: { "<row id>": <pixels> }` — the heights of single rows
  in a table layout, set by resizing a selected row. Rows not listed
  use `rowHeight`; ids that match no row are ignored. A row has one
  height across all its cells, which keeps it aligned across a frozen
  first column. Display-only.
- `totals: { "<field>": "sum" | "average" | "min" | "max" | "count" |
  "count_empty" }`: a footer under a table layout, one calculation per
  column, over the rows the view shows (after its filters). `sum`,
  `average`, `min` and `max` read the numbers and skip anything else;
  `count` counts values and `count_empty` blanks. A sum is exact: what
  the numbers add up to, rounded once to the nearest double, so it is the
  same whatever order the rows are in; an average is that sum over how
  many numbers there were. Display-only: only the
  choice is stored, never a result (reference: `viewTotal()`).
- `coordinates: true`: this table layout is a **Sheet view** (below).

### Sheet views

A Sheet view (`coordinates: true`, table layout) shows its columns
lettered `A, B, C…` and its rows numbered `1, 2, 3…`: a grid, which
formulas can read by place (section 2, "References by place";
DECISIONS D41). A table may have several Sheet views, each its own grid.

- **Its rows, in order:** its saved `group` (rows numbered group by
  group, in "Group behaviour" order; group header lines aren't
  numbered), within that its manual `order` if it has one, otherwise
  its saved `sort` (section "Sort behaviour"), with rows that tie in
  file order. With no sort or order, file order.
- **Its columns, in order:** its `fields`, or the schema's fields when it
  has none.
- **Filters hide rows without renumbering them:** the grid keeps every
  row, so a filtered Sheet view may show `7, 9, 12`.
- Only what is saved in `views.json` makes the grid. An app MAY let a
  reader sort, group or filter a view for themselves without saving it
  (DECISIONS D4); that changes only their screen, never a grid or a
  formula's answer, and a Sheet view shown that way keeps its grid's
  numbers.

### Colour rules

A view MAY colour rows or cells by their values (DECISIONS D53).
`colors` is a list of rules:

```json
"colors": [
  { "filter": [{ "field": "status", "operator": "eq", "value": "blocked" }], "color": "red" },
  { "filter": [{ "field": "budget", "operator": "gt", "value": 10000 }], "color": "orange", "field": "budget" }
]
```

- `filter`: the conditions, written as a view's `filter` is ("Filter
  operators" above): a rule matches a row that meets all of them.
- `color`: one of the choice colours (section 2, "Enum entries"):
  `gray`, `brown`, `red`, `orange`, `yellow`, `lime`, `green`, `mint`,
  `teal`, `cyan`, `blue`, `indigo`, `purple`, `pink`. Shown with the
  reader's own light or dark pair; a name it doesn't know is `gray`.
- `field` (optional): the cell to colour. Absent, the whole row.
- **The first rule that matches wins**, for a row and for each cell; a
  cell's own rule is shown over its row's.
- Rules read what the row shows, results of formulas included, and
  colour every layout that shows the row or the field (a card, a
  calendar entry). They colour; they never hide, sort or change a
  value, and the value is always still shown, since colour is never
  the only carrier of meaning.

### Charts

A chart view shows what its rows come to, not the rows. Its settings are
a Vega-Lite unit specification with the data left out: the data is the
view's rows, after its filters (D70).

```json
{ "id": "v7", "name": "Value by stage", "layout": "chart",
  "mark": "bar",
  "encoding": {
    "x": { "field": "stage", "type": "nominal" },
    "y": { "field": "value", "aggregate": "sum", "type": "quantitative" },
    "color": { "field": "owner", "type": "nominal" } } }
```

The subset a reader draws:

- `mark`: `bar`, `line`, `area`, or `arc` for a pie. Absent, or a word a
  reader doesn't know: `bar`.
- `encoding.x.field`: the field whose values are the categories. A pie
  puts its categories on `encoding.color` instead, and has no `x`.
- `timeUnit` on the categories' channel: the periods the dates of a
  `date` or `datetime` field are put in, in Vega-Lite's words:
  `yearmonthdate` (day), `yearweek` (week), `yearmonth` (month),
  `yearquarter` (quarter) or `year`. A `date` takes the `utc` form
  (`utcyearmonth`), because Vega reads a date as midnight UTC and a date
  falls on the day written; a `datetime` with an offset takes the plain
  form, and falls on its reader's day, as in a calendar. Absent: month.
- `encoding.y` (`encoding.theta` for a pie): the `field` measured and its
  `aggregate`, each total (`totals`, above) under Vega-Lite's name:

  | total | `aggregate` |
  |---|---|
  | `sum` | `sum` |
  | `average` | `mean` |
  | `min` | `min` |
  | `max` | `max` |
  | `count` | `valid` |
  | `count_empty` | `missing` |

  With no `field`, or `aggregate: "count"`: how many rows there are. An
  aggregate outside this table is read as `sum`.
- `encoding.color` on a bar, line or area: a field whose values each make
  a series.
- Each channel's `type` is written (`nominal`, `ordinal` for numbers and
  periods, `quantitative` for the measure) and is not read.

A reader keeps everything else as written: other channels, a channel's
other keys (a `title`, a `format`), anything Vega-Lite allows. Only the
choices are stored, never a result, and nothing that comes from the rows
or the schema.

What is drawn:

- **The rows** are those the view shows, after its filters. Each category
  holds what `totals` would give over its rows, so a chart and a footer
  agree.
- **Categories** are the groups of "Group behaviour", `(empty)` last.
  Numbers run in order. Dates run in order of time, and a period between
  the first and the last with no rows is still shown: as nothing for a
  sum or a count, and as a break for anything else.
- **A week starts on Monday**, as ISO 8601 has it.
- **Series:** where totals add up (a sum, a count), bars and areas of
  different series are stacked; otherwise bars stand side by side.
- **Colours** are the choices' own where the field has choices with
  colours, and the reader's otherwise.
- A reader MAY draw only the largest of many categories or series, with
  the rest together as one it names as such.
- A pie can't show an amount below zero, and says so.
- Every value a chart draws MUST also be reachable as text, and colour is
  never the only thing that tells two series apart.

**Where Vega-Lite draws it differently.** Given the view's rows as its
data, the stored specification is valid by Vega-Lite's JSON Schema and
Vega-Lite compiles it. Four rules above are this format's, not
Vega-Lite's, and a Vega-Lite tool reading only the stored specification
won't follow them: its weeks start on Sunday; it draws only the periods
that have rows; it sorts categories by name and colours them its own
way; and it doesn't fold many categories into one. The reference
library's `chartVegaLite(view, rows, schema)` adds what those rules need
(the rows, a Monday week and each period's key as calculations, the
totals with the empty periods filled, the choices' order and colours as
`sort` and `scale`), and Vega-Lite draws the numbers the apps draw
(`packages/conformance/src/vegaLite.test.ts`).

**Older files.** Chart views written before D70 hold `chart_type`,
`chart_x`, `chart_bucket`, `chart_y` and `chart_series`. Readers take
them, with the same meanings, and the next write puts the view in the
form above.

### Audience

A view MAY say who it is for (DECISIONS D69):

```json
{ "id": "v1", "name": "All entries", "layout": "table", "audience": "owners" }
```

| `audience` | Who an app offers the view to |
| --- | --- |
| `owners` | the people who own or administer the table |
| `members` | everyone the table is shared with |
| `link` | anyone who has a link to it: a form (below). Any other layout is read as `members` |

A view without one is for `members`, so a view written before this means
what it did. A value a reader doesn't know is read as `owners`, the fewest
people. An app with no notion of owners offers every view to its reader.

**An audience is presentation, never access control.** Whoever has the
table's files has every row in them, whatever its views say: leaving a
view, or a column, out of someone's list hides nothing from them. What a
person can read is decided by what their copy holds and which keys they
have (docs/PERMISSIONS.md), and what they can change by what they have been
granted. An app MUST NOT offer an audience, or a view's `fields`, as a way
to keep something private, and MUST NOT rely on one to.

### Forms

A form view asks for a new row, and shows none:

```json
{
  "id": "v2",
  "name": "Sign up",
  "layout": "form",
  "audience": "link",
  "fields": ["email", "uses_today"],
  "form": {
    "title": "Join the alpha",
    "description": "We'll write when there's a place for you.",
    "questions": {
      "email": { "help": "We'll only use this to write to you about the alpha.", "autocomplete": "email" },
      "uses_today": { "label": "What do you use today to share files?", "required": true }
    },
    "max_per_person": 1,
    "closes": "2027-01-31T23:59:59Z",
    "consent": "I agree to be written to about the alpha.",
    "confirmation": "Thank you. You're on the list.",
    "send_label": "Join the waitlist",
    "about": {
      "who": "Example Studio",
      "contact": "hello@example.org",
      "why": "To choose who to invite first, and to write to them.",
      "links": [{ "title": "Privacy policy", "address": "https://example.org/privacy" }]
    },
    "retain": "P1Y",
    "time_field": "signed_up_at",
    "hold": [{ "filter": [{ "field": "uses_today", "operator": "contains", "value": "://" }] }]
  }
}
```

**What it asks for**

- `fields`, the fields to fill in, in order. A form view MUST have it: a
  field added to the table later is never asked for until someone adds it
  to the form. With none, or none the table has, a form asks for nothing,
  and an app says so.
- A field can be asked for when a person can give it a value: not one that
  is `computed` or `deprecated`, nor `form.time_field`. An app that can't
  take a kind of value yet (a file for an `attachment`, a row of another
  table for a `relation`) says so where the field would be, and never
  leaves it out silently.
- The rest of the view (`filter`, `sort`, `group` and so on) means nothing
  to a form.
- **A field a form fills holds values only.** Every field in a form
  view's `fields`, and its `form.time_field`, takes only values of its
  type, never a formula of its own in `cells/`: an editor treats `=`
  typed there as text, a form entry can never make one, and a
  `cells/` line with an `expr` for such a field is a problem
  (`cell.form-question`, a warning whose fix removes the formula).
  Nothing is stored to say so; it follows from the field being asked.
  Fields no form asks keep a cell's own formula as described in
  section 3. A field whose type is `any` is asked as text.

**`form`**, each member optional:

- `title`: the form's heading. Absent: the view's `name`.
- `description`, `consent`, `confirmation`: markdown. `description` is
  shown above the fields, and `confirmation` once an entry is sent.
- `questions`: how this form asks for a field, by the field's name. What it
  says nothing about is asked for as the schema has it; it neither adds a
  field to the form nor orders them, which `fields` does. Each has any of:
  - `label`: what the field is called in this form. Absent: its `title`, or
    its name. A name written the way a program writes one is shown as words,
    so `launched_at` and `launchedAt` read "Launched at"; one with a space or
    a capital of its own is shown as it is. What's stored doesn't change.
  - `help`: a line shown with it. A field's own `description` isn't shown:
    it was written for people who can see the table.
  - `required`: `true` when an entry must fill it in. It only adds: a field
    the schema requires is required here too, whatever this says.
  - `autocomplete`: what it asks of the person themselves, as one of HTML's
    autofill field names (`name`, `email`, `organization`, `country-name`),
    so their device can offer to fill it in. An app ignores a name it
    doesn't know, and MUST ignore those for passwords, one-time codes and
    payment cards, which a form is no place for.
- `max_per_person`: how many entries each person may add, a whole number
  from 1. Absent: any number.
- `anonymous`: `true` when an entry must not say who sent it. A member of the
  table's workspace answering it sends the way anyone with the form's link
  does, as a visitor with a key made for that one entry, never as
  themselves, so nothing in the entry names them or their device. An app
  MUST NOT keep `max_per_person` with it: who sent what can't be told, so it
  can't be counted, and an app that turns `anonymous` on turns
  `max_per_person` off. Absent or `false`: entries are sent as they would be
  otherwise.
- `max_answers`: the most entries taken through the form's links in all, a
  whole number from 1 to 1,000,000. Only entries that came through a link
  count: rows already in the table, and rows added any other way, never do.
  Past it, the link answers as if the form had closed. Absent: an app's own
  default (500 in Workspace), so a link shared publicly can't fill every
  member's device without end. An app counts in a way every device taking
  entries agrees on (Workspace marks each such change in its log). It guards
  against a flood rather than counting exactly: devices taking entries at
  the same time, before each other's have reached them, can take a few more
  than the number.
- `extra_check`: `true` when an entry through the form's links has to come
  with an app's stronger check against spam, on top of whatever check every
  entry has. What either check is, is the app's; the one it asks more of is
  whoever sends the entry, who may be asked to tick a box and wait a moment.
  An app that has only one check takes entries as it would otherwise.
  Absent or `false`: no more than usual.
- `closes`: a `datetime` with an offset, after which the form takes no
  entries.
- `pages`: how the form is shown. `"sections"`: a section at a time, a page
  starting at each section with a `title` that isn't `folded`, and one for
  any questions before the first. `"questions"`: one question at a time, with
  any text over it. Absent, or anything else: on one page, as is a form a
  section at a time with no sections to go by. It says only how a form is
  shown. What's asked, required, checked and sent is the same whichever it
  is, and a reader that can't show one a step at a time shows it on one page.
  What a person is told before they send (the consent, who is asking) MUST be
  shown before Send, whether or not they've been to every page.
- `consent`: what a person agrees to by sending an entry. When it's there,
  an entry isn't sent until they say they do.
- `send_label`: the send button's words, plain text of at most 40
  characters, as "Join the waitlist" or "Submit idea". Absent: the app's own
  ("Send"), in the reader's language, which a form written in one language
  can't give. Spaces around it don't count, and empty (or only spaces) is
  absent, as with the form's other texts. Longer than 40, or not text, is
  as if absent too, and an app says the form has a problem, a warning that
  never stops the form being shared or filled in.
- `time_field`: the `datetime` field given the time an entry was made.
- `about`: who is asking, and what people are told before they send
  ("Who's asking", below).
- `retain`: how long an entry is kept, counted from when it was received: an
  ISO 8601 `duration` longer than nothing, or `until_deleted` for one kept
  until someone deletes it. It needs no field of the table's: an app that
  carries it out knows when an entry came from its own record of it ("What is
  kept of an answer", below).
- `retain_longer` (with a `retain` that is a duration): plain text, at most
  500 characters, that says when an entry may be kept longer than that. It's
  told to people beside `retain`. Longer than 500, or not text, is as if
  absent. Without it no entry the form takes can be kept past its last day.
- `hold`: what holds an entry back for an owner to look at, as a list of
  rules, each with a `filter` written as a colour rule's is ("Colour rules"
  above): an entry that meets every condition of one rule is held. A rule
  that can't be worked out (an operator the reader doesn't know, text where
  a number is compared, no conditions) holds every entry. An app MUST leave
  `hold` out of what it gives anyone filling in the form.

**A question asked only sometimes.** A question may have `when`, a list of
conditions on earlier answers, written as a view filter's are:

```json
"questions": {
  "phone_model": {
    "required": true,
    "when": [{ "field": "devices", "operator": "contains", "value": "Phone" }]
  }
}
```

- It is asked only when **every** condition is met ("any of these values" is
  `in`). Conditions are worked out in the order of `fields`, on the answers
  as they are; a question that isn't asked counts as unanswered, for later
  conditions and for `hold`.
- A condition may name only a field asked **earlier** in `fields`, so there
  are no cycles and one pass decides everything.
- One that isn't asked is not required, and an answer to it is not kept. The
  reader adding an entry works this out again from what was sent.
- `required` counts while the question is asked. A reader that doesn't know
  `when` asks the question of everyone, and MUST NOT require it of anyone: a
  definition gives such a question `required: false`, with
  `required_when_asked` beside its `when`.
- A `when` that can't be worked out (an operator not known, a field not asked
  earlier, no conditions, no value where the operator compares with one) is as if absent, except that its question is never
  required: hiding by mistake would lose answers, and insisting would block
  them. A field the schema requires is always asked. Both are problems of
  the view's.

**Text in a form.** `sections` is an ordered list of text the form shows
among its questions:

```json
"sections": [
  { "id": "about-you", "title": "About you", "before": "email" },
  { "id": "privacy", "title": "How we use your answers", "text": "Kept until the alpha ends.", "folded": true }
],
"consent": "I agree to [how you use my answers](#privacy)."
```

- `id` is what a link within the form names: lower-case letters, digits and
  hyphens, unique in the form.
- `title` (plain text) and `text` (markdown): at least one of them.
- `before`: the question it's shown above. Absent, or naming a question the
  form doesn't ask: after the last question and above the consent. Several in
  one place keep their order.
- `folded`: only the title shows until it's opened, which a link to it does.
  Without a title it isn't folded.
- `when`, as a question has, but on any question the form asks.
- `[words](#id)`, written inline, in any of the form's markdown goes to that
  section. It is never drawn as a link with that address, which would change
  the page's: it's a control that goes there, keeping what's been typed. An
  `#id` with no section shown is drawn as plain text.
- A section that can't be shown, a `before` naming no question asked and a
  link to no section are problems of the view's.

**What is agreed to** when the consent links to sections is the consent's
words followed by each section they link to, directly or through another, its
title as a heading, in the form's order. A definition gives that whole wording
as `consent`, and the words alone as `consent_words`; an entry says `consent`
back. So a change to a linked section is a change to the consent, and a reader
that doesn't know sections shows the whole wording. A section agreed to is
always shown, whatever `when` it has.

**What a row keeps** of that is its `consent_field`'s, when the form names
one: a text field of the table that the form doesn't ask for. Whoever adds an
entry that agreed writes the wording's id there: the first 130 bits of the
SHA-256 of the wording, written as a row's id is.

The wording itself is kept once in the table's `agreed.ndjson`, so the id a
row holds can be read as words after the form has changed:

```json
{"id":"…","text":"I agree to [how you use my answers](#privacy).\n\n## How we use your answers\n\nKept until the alpha ends.","since":"2026-12-24T19:05:00Z"}
```

- One wording a line: its `id`, its `text` (the whole of what was agreed
  to), and `since`, when it was first agreed to.
- Only the form's own wording is written, when an entry that agreed to it is
  added or held.
- Nothing changes a line: new words are another id. A writer keeps one line
  for each id, the earliest, oldest first and then by id. Lines a merge
  repeats are the same wording. A line that isn't one is kept as it is.
- As a change, `{"op": "agreed", "table": …, "id": …, "to": {…}}` keeps a
  wording, and the same without `to` takes it out.
- A reader that doesn't know it ignores the file and keeps it, as any it
  doesn't know.

**Text copied from a file.** A section's `text` may have been copied from a
Markdown file in the same folder as the `.table`. `from` then says which:
`{"file": "privacy.md", "id": "…"}`, the file's name, and the id of its words
as they were copied, made as a wording's is ("What a row keeps", above).

- The text in the form is the text: nothing reads the file to show the form,
  and a form is whole without it.
- An app may offer to copy it again when the file's words have another id. It
  never does by itself, and it reads only a file of that folder, whatever
  `file` says. `from` isn't given to whoever fills in the form.

**Who's asking.** `about` says who is asking, for someone deciding whether
to answer. Each member is optional and is plain text on one line, written by
whoever makes the form:

| Member | What it says | At most |
|---|---|---|
| `who` | The person or organisation asking | 80 characters |
| `contact` | How to reach them without the form: an email address, a phone number or a web address | 254 |
| `why` | Why they're asking | 500 |
| `law` | The reason in law they may ask | 500 |
| `must_answer` | Whether an answer has to be given, and what happens if it isn't | 500 |
| `passed_on` | Whether answers are passed on, or leave the country | 500 |
| `complain` | Who can be complained to | 500 |
| `links` | Pages to read: a list of at most 10, each with a `title` (80 characters) and an `address` that starts `https://` | |

- Anything longer than that is a section's, folded.
- A member that's too long or isn't text, and a link with no words or no such
  address (one with a name before its host, `https://example.org@example.net`,
  among them), is left out of the definition, and is a problem of the view's
  that stops nothing.
- **A form open to anyone needs four**: `who`, a `contact` that is one of the
  three kinds, `why`, and `retain`. An app MUST NOT give a form a link until
  it has them, and says which are missing. On any other form it offers them.
- An app shows `who` and `why` by the start of the form, and all of it folded
  just above the send button. It travels in the definition, so a person has
  both the questions and this, or neither.
- **An entry says which version it saw** ("What is kept of an answer",
  below), so whoever is asked later can say what was told.
- **It's a stranger's text.** An app draws it as text and never as markdown,
  behind labels of its own, and opens an address only when the person presses
  it, having shown where it goes.
- **What becomes of an answer is the app's to say**, from what is so: where
  it goes, who can read it, and what the person can do about it. Nothing in
  the file says it, since whoever makes the form could write anything there.
  An app says it apart from `about`, and that it's the app that says it.

**Personal details.** A definition says of a question which personal detail
it asks for, as `personal`: `name`, `email`, `phone`, `address` or
`birthday`. It's worked out: from the field (`format: email`, `display:
phone`), from the question's `autocomplete`, or from words that can only mean
one ("Your name", "Date of birth"), in English for now. An app tells whoever
fills the form in, and whoever makes it. A question without one may still
ask for something personal, and an app never says that a form asks for
nothing personal.

A definition is at most 64 KiB; a longer one is a problem of the view's.

**What an entry has to be**

- Each value is checked against its field's type, constraints and choices,
  as a row's is (section 9), and against what the form requires. A form adds
  no other rules about values but two: a value in a field whose `format` is
  `email`, `uri` or `uuid` has to be written as one, and every question has
  a limit (below).
- A value that's empty (absent, `null`, `""`, or a list with nothing in it)
  is no answer: an entry leaves it out, and a field that has to be filled in
  isn't. `false` is an answer. A control with two states gives `false` while
  it's unticked, so a `boolean` that has to be filled in has to be answered,
  not ticked; what has to be agreed to is `consent`.
- It is checked before it's sent, for the person filling it in, and again
  by whoever adds it to the table, who MUST NOT take the sender's word for
  it. An entry that passes becomes a row; one that doesn't, or that
  `hold` holds back, is **held**: kept apart from the rows until someone
  who can edit the table adds or deletes it ("Held entries", below).
- `unique`, `primaryKey` and `uniqueKeys` compare rows the person filling
  in the form can't see, so only the second check asks them.

**Every question has a limit**, sized to what it asks, so a form of short
or multiple-choice questions can never take a large entry:

| Question | At most, unless the form's creator says |
|---|---|
| A name (`autocomplete` `name`, `given-name`, `family-name`, `additional-name`, `honorific-prefix`, `honorific-suffix`, `nickname`) | 70 characters |
| An email address (`format: email`) | 254 characters |
| A web address (`format: uri`) | 2,048 characters |
| A phone number (`display: phone`, or an `autocomplete` from `tel`) | 32 characters |
| Any other one-line answer | 255 characters |
| A long answer (`display: markdown`) | 4,000 characters |
| A choice | One of its options |
| Several choices | As many as there are options |
| A date, year-month, time, datetime, duration | 10, 7, 18, 35 and 64 characters |
| A number or yes or no | Its type |

- The schema's `maxLength` is the form's creator's: lower or higher than
  the question's own, but never past **20,000 characters** for any one
  answer (under the 32,767 a spreadsheet cell holds, so exports keep it
  whole).
- A form's definition gives them as `maxLength`, and `maxItems` for several
  choices, so the person filling it in is shown them; they're checked as the
  field's other constraints are, before an entry is sent and again by
  whoever receives it.
- **An entry is no larger than its questions can hold**: the most each
  answer can be as JSON, added up in bytes with each field's name (a choice
  as its longest option, a character of text as the six bytes JSON writes
  at most for one), and what the entry says of itself (`asked`, `consent`
  and the rest), never more than 256 KiB. One larger is refused unread.
  Fifty multiple-choice questions with options up to 100 characters come
  to under 8 KiB.

**What a form can promise**

- **`anonymous` holds for what the entry says, not for the network.** The
  entry names no one, but whoever serves the link sees a connection arrive
  through the relay when it's sent.
- **`max_per_person` needs to know who is sending.** It holds where
  entries are signed or the sender is signed in. Anywhere else an app can
  only ask the same browser not to send again, and it MUST say so to the
  owner who sets it.
- **`closes` is kept by whoever receives entries, by their own clock.** The
  time an entry says it was made is its sender's word. An entry that
  arrives after the form closed, saying it was made before, is held.
- **`retain` is a promise of whoever is asking**, and an app says it as
  theirs. An app that carries it out erases from the table, its history
  included (section 15), and reaches no copy made before: a backup, an
  export, another person's device. One that doesn't tells the people who can
  edit the table that it's theirs to do. Neither tells the person filling in
  a form that more than that happens. A device's clock can be wrong, so an app
  that erases by itself MUST be sure of the day from more than that.

**An entry**, as it travels from the person who made it to the table, is:

```json
{
  "id": "yhdiq49pj16qtqm6tf344rtkxd",
  "form": "v2",
  "at": "2026-12-13T19:04:11Z",
  "schema-version": 1,
  "asked": { "email": "kq3ufmy8b9xpe", "uses_today": "7n1wsgc4hedra" },
  "values": { "email": "ada@example.org" },
  "consent": "I agree to be written to about the alpha."
}
```

- `id` is minted by the sender as a row's is (section 3), and becomes the
  row's. An entry's MUST be 26 characters of that alphabet: it comes from a
  stranger, and an id is used in file names. An entry whose `id` is already
  a row's adds nothing: it is the same entry delivered twice, or one made to
  replace a row it may not. An app that keeps a log of the table's changes
  MUST NOT add an entry whose `id` that log has had, as a row or held, and
  since deleted, nor any app one that `erased.ndjson` names (section 15):
  whoever sent it, sending it again doesn't undo the
  deletion. The `id` is all it needs to keep to know it by, and the sender
  is told what one delivered twice is told.
- `form` is the form view's `id`. `at` is when its sender says it was made,
  in UTC, ending in `Z`. It is the sender's word and nothing more: the row's
  `time_field` is given the time the entry was received, by the receiver's
  clock, whoever sent it (a member or anyone with the link). Nothing about
  when or by whom an entry was made comes from the sender.
- `asked` is every field the form asked for: the name it had, and its `id`
  (section 2, "A field's id"). Values go into the fields with those ids,
  so a field renamed since is still found.
- `values` holds what was filled in, by the names in `asked`. Any other name
  in it is dropped: an entry never writes a field it wasn't asked for.
- **`asked` is the sender's word too.** A value goes only into a field the
  form asks for as it is when the entry is added. An id that is any other
  field's of the table writes nothing there, whether the form asked for it
  once or never did: a sender can name the owners' own fields, and a reader
  can't tell the two apart. Its value is kept with the entry, which is held.
  An entry in which two names have one id is refused.
- `consent` is the text agreed to, as it was shown. When the form has a
  `consent` that isn't the same text, or the entry has none, it is held.
- `information` and `retain` (optional) are what whoever filled it in was
  shown beside the questions: the version of the form's information, by its
  id, and the form's `retain` then ("What is kept of an answer", below).
- `schema-version` is a hint (section 12). `asked` is what says which fields
  an entry was made against: one the table no longer has, or whose type the
  value no longer fits, keeps its value with the entry, which is held, and is
  shown as from an earlier version of the form.
- What isn't written as an entry is refused, not held. So is one larger than
  its form's questions can hold ("Every question has a limit", above) or than
  a reader takes, which says how large that is (reference: 256 KiB of JSON
  at most, 1,000 fields asked for).

**Held entries** (DECISIONS D71). An entry that is held waits in the
table's `held.ndjson` until someone who can edit the table adds it, when
it becomes a row, or deletes it. It is not a row: it isn't in any view's
rows, a count, a formula, a check of the table (section 9), the index
(section 8), an export or an address, and only rows count towards
`max_answers`. An app shows held entries only to people who can edit the
table.

```json
{"id":"yhdiq49pj16qtqm6tf344rtkxd","form":"v2","received":"2026-12-13T19:05:00Z","at":"2026-12-13T19:04:11Z","reasons":[{"code":"email.repeated","field":"email","details":{"other":"b1c5n7qkz3m8r4ty6wexh9oadf"}}],"row":{"id":"yhdiq49pj16qtqm6tf344rtkxd","email":"ada@example.org","uses_today":"Dropbox","signed_up_at":"2026-12-13T19:05:00Z"}}
```

- One held entry a line, in the order they were held, its keys in this
  order:
  - `id`: the entry's, which its row will have.
  - `form`: the form view's `id`.
  - `received`: when it was received, by the receiver's clock: a datetime
    with an offset. `retain` counts from it.
  - `at`: when its sender says it was made (optional).
  - `reasons`: why it's held, at least one, each with a `code`, the `field`
    it's about when it's about one, and `details`, as an entry's problems
    are given.
  - `row`: the row it becomes, `id` first, with the values its fields can
    hold and the form's `time_field`.
  - `earlier`: the values it was asked for that no field takes now, each
    with the `name` and `id` it was asked by (optional; absent when there
    are none). Between `row` and `earlier`, nothing the entry was asked for
    is lost.
- A line that isn't one (not JSON, no `id`, no `row` with that `id`, no
  `reasons`) is kept as it was by a writer, after the held entries, as
  section 3 keeps a rows line it can't read, and said
  (`held.line-unreadable`). A second line with an `id` already held is
  kept and not used, as a repeated row is (D54). A held entry whose `id`
  is a row's is not used: the row was added, and a writer leaves it out.
- **Adding it** writes its `row`, as it is, after the table's last row,
  and takes it out of `held.ndjson`. **Deleting it** takes it out. Both
  are edits, by someone who can edit the table. Neither is checked as an
  entry again: whoever adds one has looked at it. An app MAY let them change
  the `row` first, and add it as changed.
- **Deleting one is deleting an answer**, as deleting the row of one is. It
  isn't erased yet: an app may put it back (Undo, or its history), and
  nothing else does, a second copy of it least of all. It's erased (section
  15) when a deleted answer is.

**Why an entry is held.** Each reason is one of these codes. An app may
hold for reasons of its own, as long as a reason a reader doesn't know
is shown as one it can't name, never as no reason.

| `code` | It's held because |
|---|---|
| `entry.held-by-rule` | one of the form's `hold` rules holds it (`details.rule`) |
| `value.unique`, `key.primary`, `key.unique` | a row has its value already (`details.other`) |
| `email.repeated` | an answer written as an email address (`format: email`) is a row's, or another held entry's, in the same field, compared with its letters' case ignored (`details.other`). Not said of a field that is `unique`, which `value.unique` covers |
| `entry.many` | more entries came through the form's links in a minute than the receiver takes at once (`details.most`; 20 in Workspace) |
| any other problem of an entry's | the entry doesn't answer the form as it is now ("What an entry has to be", above) |

**What its sender is told.** Whoever sent an entry over a link is told it
was received whether it's added or held, in the same words, so nothing
they're told says what's in the table. A problem its sender made and can
be told of (a value that doesn't fit its question, a consent that isn't
the form's, a form that has closed or changed) may be refused instead, and
said, as it is before an entry is sent. So a form's `hold` rules and
`unique` fields don't stop it having a link.

Where a sender has been told already that their entry was sent, and can't be
told anything more (a workspace's member, whose entry waits for a device that
edits the table), an app MUST hold an entry it can't add, whatever the reason
and however many wait, and say why to the people who can edit the table. One
that isn't an entry for the form at all is the only kind that isn't kept.

**How many can wait.** An app keeps a ceiling on the entries held for each
table (5,000 in Workspace). With that many waiting, a form's link answers
as if the form had closed, until some are added or deleted.

**As changes** (for anything that keeps one `.table` in more than one
place, docs/STORAGE-AND-SYNC.md), one operation, `held`, names a held entry
by `table` and `id`:

```json
{ "op": "held", "table": "people", "id": "yhdiq49pj16qtqm6tf344rtkxd", "to": { "id": "yhdiq49pj16qtqm6tf344rtkxd", "form": "v2", "…": "as the line above" } }
```

- **Hold**: `held` with `to`, the line. Nothing happens when that `id` is
  held or is a row's already, so two devices given one entry hold it once.
- **Delete**: `held` without `to`, with a `change`.
- **Add**: `held` without `to`, then an `insert` of its `row` after the
  table's last row, in that order, its `saw` naming the first's `change`. An `insert` of a row whose `id` is held
  takes the held entry out too.
- A reader that doesn't know `held` changes skips them. It still applies
  the `insert` that adds one, so a held entry that someone added reaches
  it as the row it became.

A held entry deleted or added is taken out with a `change` of its own, and
adding it names that in the `insert`'s `saw`, so its row isn't read as
another copy of something deleted (docs/INTEGRATION.md, "Keeping a table in
more than one place").

**Shown as a view.** A view with `held: true` shows the table's held
entries in place of its rows, each as the row it would become, with the
view's layout, filter, sort and group as any view's. It is for people who
can edit the table: its `audience` is `owners`, whatever it says. Besides
the table's fields it has four of the entries' own, which only such a view
has, and which a field of the table with the same name gives way to there:

| Field | Type | What it is |
|---|---|---|
| `held.reason` | `string` | its first reason's `code`, to group by |
| `held.reasons` | `array` | every reason's `code` |
| `held.received` | `datetime` | `received` |
| `held.form` | `string` | `form`, the form view's `id` |

Adding and deleting are done to its rows, one or many at a time, as rows
are deleted anywhere else. A reader that meets a view with `held: true`
and can't show held entries says so, and doesn't show the table's rows as
if they were.

**A reader that doesn't know held entries** ignores `held.ndjson`, as it
ignores any file it doesn't know (section 1), so it shows none of them and
never one as a row; a writer keeps the file, as it keeps any it doesn't
know. One that doesn't keep it loses entries nobody had added yet, never a
row. Nothing about held entries changes `formatVersion`.

**What is kept of an answer.** Beside its row, or its held entry, a table
keeps one line for each answer its forms took, in `answers.ndjson`:

```json
{"id":"yhdiq49pj16qtqm6tf344rtkxd","form":"v2","received":"2026-12-13","until":"2027-12-13","information":"…"}
```

- `id`: the entry's, which its row or held entry has.
- `form`: the form view's `id`.
- `received`: the day it was received, by the receiver's clock. The day, and
  no closer.
- `until` (optional): the last day it's kept: `received` and the form's
  `retain`, as the form said it to whoever sent the entry. It's fixed when
  the entry is received, so changing the form can't lengthen it. Where the
  entry and the form say different times, the shorter counts;
  `until_deleted` is no last day. A year or a
  month on is the same day of that month, or its last. After that
  day the answer is erased (section 15, `expired`). A form given a shorter
  `retain` keeps the answers it has already as long as they were promised,
  until someone who may erase them says that it is for them too: that is
  erasing them, only later. Each then has an earlier `until`, counted the
  same way, once whoever says so has been told how many. One given a longer
  `retain`, or `until_deleted`, changes none.
- `longer` (optional): a later last day, for an answer somebody has kept
  longer. It counts only where its sender was told that it might be: the
  text under its `information` id, whose id it is, has a `retain_longer`.
  Anywhere else a reader MUST ignore it, and a writer MUST NOT write one.
  Taken back, it's `until` again. An app offers it to few: a workspace, to
  those who manage it.
- `information` (optional): which version of what the form tells people its
  sender was shown, by the id of its text, made as a consent's wording's is.
  The text is JSON with no spaces: `about` (its members in the table's order
  above), `retain`, `retain_longer`, and `sections`, each its `title` and `text`; a member the
  form hasn't is left out. A form with neither `about` nor `retain` has none.
  While the form still says it, whoever takes the entry keeps the text in
  `agreed.ndjson`, once, so it can be read after the form has changed.
- Nothing in it is what the sender wrote, nor which questions they answered.
- Where there are two lines for an `id` (a merge), the first is the answer's,
  with the **earliest** `until` either gives: a shorter promise already made
  is kept. The last line that has a `longer` gives it.
- A line whose `id` is neither a row's nor held is an answer that was
  deleted. It's kept: the answer may be put back, and until it's erased the
  line is how an app knows never to take another copy of it. Erasing the
  answer takes its line out, and `erased.ndjson` says so from then on.
- A line that isn't one is kept as it was, and said
  (`answers.line-unreadable`).
- As a change, `{"op": "answer", "table": …, "id": …, "to": {…}}` keeps one.

**Reserved, and not written yet.** How an entry is sealed so that only the people who read the table's
answers can open it (docs/PERMISSIONS.md, "Form answers"); and a receipt,
with which its sender can change or delete it.

### Layout-specific fields

- `board_field` — column field for board layouts.
- `gallery_field` — hero/lead field for gallery cards.
- `calendar_field` — date field for calendar layouts.
- `calendar_end_field` — optional `date` or `datetime` field an entry
  ends on, for entries spanning several days. A `date` end is inclusive.
  A `datetime` end is a moment, so one at exactly midnight has ended the
  day before. Without it, with an empty value, or with an end before the
  start, an entry is one day. Apps that don't recognise it show each
  entry on its start day.
- `mark`, `encoding`: a chart's, in Vega-Lite's words. See "Charts"
  above.
- `form` — see "Forms" above.
- `calendar_range` — optional `{start, end}` (YYYY-MM-DD) bound for
  `layout: "calendar"` views. When present, calendar navigation is
  locked to this window: prev / next disable at the bounds and the
  initial cursor snaps inside the range. Useful for project calendars
  (locked to project duration), sprint cycles, event-specific
  calendars. Apps that don't recognise the field should still render
  the calendar correctly — they'll just allow free navigation.

## 5. `meta.json`

There are two, at two levels, and both are OPTIONAL (implicit empty if
missing).

**The bundle's `meta.json`**, at the root, is the manifest. It
identifies the directory as a `.table/`, orders its tables, and
carries descriptive metadata for the whole:

```json
{
  "format": "table",
  "formatVersion": 1,
  "title": "CRM",
  "description": "Companies, the people there, and deals",
  "tables": ["companies", "contacts", "deals"],
  "created_at": "2026-04-01T00:00:00Z",
  "modified_at": "2026-04-27T00:00:00Z",
  "generator": "table-file-format spike fixture"
}
```

`format` and `formatVersion` are stamped on every write. Readers MAY
use them to validate that a directory is a `.table/`.

`tables` is the order tables are shown in, like a spreadsheet's sheet
tabs. Tables not listed follow the listed ones, in name order. A name
listed with no directory under `tables/` is ignored by readers and
dropped by writers.

The bundle's `meta.json` MAY also say who made it and how it may be
used, with Data Package's names for these (D67): `licenses` (a list of
`{ "name", "path", "title" }`, `name` an SPDX identifier such as
`"CC-BY-4.0"`), `contributors` (a list of `{ "title", "email", "path",
"roles" }`), `keywords` (a list of strings) and `version` (a string).

**Each table's `meta.json`**, in `tables/<name>/`, carries that
table's own `title`, `description`, `created_at` and `modified_at`.
It does not repeat `format` or `formatVersion`: those describe the
bundle.

### Where a table came from: `source`

Either `meta.json` MAY say where its content came from, when it was made
from something else: a CSV someone imported, a spreadsheet, a file at a
web address.

```json
"source": {
  "uri": "https://example.org/exports/sales.csv",
  "format": "text/csv",
  "retrieved_at": "2026-10-27T10:00:00Z"
}
```

- `uri`: where it came from, as an absolute URI (`https:`, `file:`, or
  any other scheme).
- `format`: what it was, as a media type (`text/csv`,
  `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`).
- `retrieved_at`: when it was read, as `created_at` is written.

Every member is optional, and an object with none says nothing. In the
bundle's `meta.json` it is the whole bundle's source; in a table's, that
table's (one table of a bundle imported from a CSV, say).

[`schema/meta.schema.json`](../schema/meta.schema.json) is the JSON
Schema for both `meta.json` files, `source` included (section 9, "JSON
Schema").

It is a record of origin and nothing more (DECISIONS D66). A reader MUST
NOT read or compute anything differently because of it, and nothing
follows the address. Writers keep it as it was read; one that makes a
table from something else SHOULD write it. A `source` that is not an
object, or a member that is not a string, is ignored, as an unknown key
is.

`modified_at` SHOULD be stamped only on **user-initiated** writes —
not on mechanical re-materialisations (sync engines applying remote
ops, cache rebuilds, format migrations). A sync engine that touches
`modified_at` on every apply turns the field into a permanent
conflict generator: every replica's materialisation differs by
timestamp alone, defeating the canonical-write-order guarantee (section 3).

## 6. `attachments/`

Files referenced by row values whose field declares
`attachment: true`. The row stores the **filename only** (e.g.
`"avatar": "headshot.png"`); resolution against `attachments/` is the
**consuming app's concern** (like relation resolution — see section 2).
The reference core deliberately does not load attachment contents:
`parseTable` reads `bodies/` into memory (small, text, per-row) but
only ever treats `attachments/` as an opaque directory (arbitrary
size, binary). The asymmetry is intentional.

To avoid filename collisions across rows, the recommended write
convention is `{nanoid}-{original-name}.ext`, but the format does
not enforce a specific naming scheme — readers MUST resolve the
filename verbatim against `attachments/`.

Orphan-attachment cleanup is an app concern, but for the files of what was
erased (section 15). The format does not
specify size limits.

## 7. `bodies/`

Optional long-form markdown bodies, one file per row. Its name is the
row's title, `--`, then the row's stable system `id`, and `.md`, so a
person browsing the folder sees which row each page is (D64):

```
bodies/
├── atlas-freight--p1.md
└── p2.md
```

- **The id is the page's row.** A reader takes the row id from what
  follows the name's first `--`, or the whole name before `.md` when it
  has none. It MUST NOT use the title part: it is a reading aid, and a
  page renamed by hand is still its row's.
- **The title** is the row's first `string` field with a value, in
  schema order, written lowercase, with its letters and digits (in any
  script) kept, accents removed, everything else a single `-`, and cut
  at 40 characters. It never holds `--`. A row with no title has
  `{id}.md`; an id holding `--` itself is always written after one
  (`--a--b.md`), so it reads back whole.
- **Writers name each page for its row as it is now**, so a row given a
  new title has its page renamed at the next save. A writer that doesn't
  have the row to hand (it is held in the index) keeps the name the page
  has.

Each body is a standalone, readable markdown file. Bodies are intended
for the **canonical long-form content** of a row — the Notion
*every-row-is-also-a-page* pattern.

For shorter inline markdown content (a description, a one-paragraph
summary), use a string field with `display: "markdown"` instead.

Rules:
- A body file MUST have a corresponding row in the table. A body
  file without one (an orphaned page) makes the table invalid
  (section 9, rule 4); a writer keeps it until a person resolves it.
- A row WITHOUT a body file is valid; bodies are optional per row.
- Writers wholesale-replace `bodies/` on `writeTable`: bodies not
  present in the input are removed from disk, as is a page under its
  row's old title once it has been written under the new. Partial-update APIs
  belong elsewhere (`writeBody(dir, id, content)` is intended but not
  yet implemented).

## 8. `index.sqlite`

OPTIONAL rebuildable cache for filtered queries and full-text search.
Never the source of truth. There is one per bundle, at its root,
covering every table in it, so relations between those tables are
joins inside one database. Where this section says `schema.json` and
the rows files, read every table's.

- Excluded from git via `.gitignore`.
- When present and fresh, readers SHOULD use it for fast queries.
- When absent or stale, readers MUST fall back to scanning the rows
  files.
- Apps decide their own caching strategy; the format prescribes only
  the fallback rule.

The interface (`buildIndex`, `queryIndex`, `isIndexStale`, `dropIndex`,
`putRows`, `removeRows`, `storedRows`, `setIndexKey`) lives in
`@workspace.sh/table-core`. It is one
implementation, written against a small `SqlDriver` (`exec`, `run`,
`all`, optionally `batch`) that each platform fills with its SQLite:
`node:sqlite` on Node, op-sqlite or expo-sqlite on React Native,
SQLite WASM on the web — or no cache at all; the in-memory query path
is always sufficient.

### When to index

The text is the table. A reader that parses the rows files and holds its
rows in memory is a complete reader, and for a small table it is the
fast one: nothing to build, and every read immediate. An index earns
its place when a table is large enough that holding and re-reading
every row costs more than building it.

- An implementation SHOULD read a table through the index once it is
  large enough that a view, a search or an edit is no longer immediate
  from memory, and SHOULD NOT build one for a table that is. Where that
  line falls is the implementation's to measure. The reference apps
  start at 50,000 rows (`INDEXED_FROM`) and move it by measurement.
- An implementation MUST keep the in-memory path: it is the fallback
  when there is no SQLite, no space for the file, or a question the
  index can't promise an answer to.
- An index is never required to read, write or exchange a `.table`. A
  folder with no `index.sqlite`, or with one deleted a moment ago, is
  whole.

### Ways to open a table (guidance, not a requirement)

How a reader gets from the files to rows on screen is its own choice.
None of these changes what is on disk, and a `.table` written by one is
read by any other. Three that work, from least to most machinery:

1. **Hold it in memory.** Parse the rows files, keep the rows, and
   filter, sort and search them in place (`applyView`, `searchRows`).
   Nothing to build and nothing beside the files. This is the whole of a
   correct reader, and the right one for small tables, scripts,
   converters and anything that reads a table once. Its limit is that
   every row is held and every edit passes over them: fine into the tens
   of thousands of rows, not at a million.

2. **Index first, then show.** Build `index.sqlite` from the files
   (`buildIndex`, streaming the rows so memory stays flat), and read
   everything through it (`queryIndex`). Simple to reason about: one
   path once the table is open. Its cost is the wait before anything
   shows, which grows with the table (tens of seconds at a million rows
   on a modest laptop), so it suits a tool that opens a table to work in
   it at length, or builds the index ahead of time.

3. **Show at once, index behind.** What the reference apps do for a
   table past their line (see "When to index"):
   - show the first rows straight from the head of the first rows file, in
     file order, while the index is built off the thread that draws,
     with how far it has got;
   - make the table usable as soon as its rows are in the index, and
     build the full-text table after, a step at a time
     (`search: "later"`, then `buildSearchIndex`); a search is right
     meanwhile, only slower;
   - read a window of rows at a time, drawing an empty row of the right
     height for one that hasn't arrived;
   - make edits in the index (`putRows`, `removeRows`), write them back
     to the rows files (`storedRows`), and stamp the index fresh
     (`setIndexKey`);
   - open from memory instead when the index can't be made, and say so.

   On reopening, a fresh index means none of the build is repeated.

A reader may mix them: memory below a line it has measured and the
index above it is what "When to index" recommends. Whichever it
chooses, the same question gets the same rows in the same order: that
is what the index's "never guesses" rule, below, is for. Measurements
from the reference apps, and what each choice cost them, are in
`docs/LARGE-TABLES.md`.

### Query interface — structured, not raw SQL

`queryIndex` accepts the **view query AST** — the `filter` / `sort`
structures defined for `views.json` (section 4), the view's manual
`order`, and an optional free-text `search` string — and compiles to
SQL internally. It returns the number of rows that match and a way to
read any window of them (`rows(start, end)`), so a screen never needs
the whole result. With the view's `group` field and its `totals`, it
also answers the view's groups (each one's first place and row count,
in the order `applyGroup` gives them), its totals, a row by id and the
place of a row: everything a view reads of its rows (`ViewRows`).

Consumers MUST NOT be handed raw SQL access. Rationale:

- The cache's internal layout (column naming, encodings, FTS
  configuration) is an implementation detail; raw SQL would freeze it
  into a public contract.
- The indexed path and the in-memory fallback (`applyFilters` /
  `applySort` / `searchRows`) answer the same query with the same
  rows in the same order, and the test suite compares them on
  randomised tables (empties, mixed kinds, Unicode, enums, datetimes,
  arrays) so they cannot diverge by accident.
- User-supplied search text never reaches an SQL string.

**An index never guesses.** `queryIndex` returns nothing (null) when it
cannot promise the rows the in-memory path would give, and the caller
computes the view in memory. It does so when there is no index, the
index was built for another schema, a filtered or sorted field holds
values its type does not (a string in a number field), a computed field
reads other rows, a filter's value is one JavaScript would coerce, or
the caller wants text sorted in the viewer's own order (D41) rather
than the saved one.

### Storage mapping

One database per bundle holds every table. Each table gets its rows as
JSON (what `applyView` returns, computed fields included) beside typed
columns for querying: numbers and booleans as numbers, text as text
with its lower-cased form, datetimes with their instant, arrays and
objects as JSON. `""` is kept apart from an absent value, since
filters tell them apart. A sort's index is made the first time that
sort is asked for. A full-text table (trigram) over the id, the
string, date and datetime fields and the page narrows a search; an
exact substring test over the same text answers it. A build may leave the
full-text table for after (`search: "later"`, then `buildSearchIndex` a
step at a time): until it is whole, the exact test alone answers a
search, with the same rows.

### Staleness contract

The index stores the table's schema signature and an opaque `key` the
caller chooses when it builds (a content hash of `schema.json` +
the rows files + `cells/` + bodies is the natural one). `isIndexStale(db, name,
key)` compares it. A key from another content version, a missing
index and an index of another format all read as stale.

Hashing — not mtime comparison — because git does not preserve
mtimes: checkouts and pulls rewrite them even when content is
unchanged, which makes an mtime-based check rebuild after every git
operation. Content hashing is correct across git, file copies, and
clock skew, and costs ~50ms on a multi-MB NDJSON.

### Rebuild and in-place edits

A build replaces the table's index in one transaction, so a concurrent
reader sees the old index or the new one, never half. A build MAY
instead commit in steps (`commitEvery`), for a device where one long
commit stalls it: the table then has no key from the first step to the
last, so a reader sees no index and falls back, and a build that fails
part-way leaves none. Rows can be
streamed in, so memory stays flat at a million rows (about 30 s in
Node, once per content version; reopening a saved index is
instant). Deleting `index.sqlite` at any moment MUST be safe (it is,
by the fallback rule).

An edit does not need a rebuild: `putRows` adds or replaces rows and
their pages, and `removeRows` removes them, each a few statements (about
a millisecond at a million rows), and both move the key. Rows added
this way sit at the end of the file order. Tables with formulas that
read other rows (a change to one row changes others), in a field or in
a cell, refuse in-place edits and are rebuilt; so is a table whose rows
were inserted mid-file. Setting or removing a cell's formula is an
edit like a value's, and moves the key.

A change of fields does not need a rebuild either. `alterIndex` changes
the index from the old schema to the new one where it is: a field
added, removed, moved, retyped or given another formula. It renames
columns to their fields' new places, adds empty ones for new fields,
and hides a gone field: its values stay in each row's stored JSON, and
its cells' formulas in the index, and every row read or saved leaves
them out, so the files lose the field.
The index answers for the new schema at once. An undo that brings the
field back (`restore`) shows its values and its cells' formulas again; a new field that only
reuses the name has them taken out, and starts empty. A build forgets
what was hidden. What must be worked out again (a formula's results, a
retyped, new or restored field's columns, the search text) is filled in
afterwards, a batch at a time (`fillIndex`), behind whatever else is
asked. Until a field is filled, the index
doesn't promise it: a view sorted, filtered, grouped or totalled by it,
or a search while the search text is filled, is computed in memory, and
a formula's values, a field's or a cell's, are worked out as rows are
read. Once filled, it
answers what a build of the same rows with the new schema answers. A
schema with formulas that read other rows, before or after the change,
is rebuilt instead.

### Forgetting

A row deleted from a SQLite database leaves its text in the database's
file, and in its full-text table, until something is written over it. So an
index MUST be made again once something was erased from its table (section
15): the old one dropped, and the database's file written afresh (`VACUUM`
and an emptied log, or the file deleted), not only the row removed.
Reference: `forgetInIndex(db, name, said)`, where `said` is
`erased.ndjson`'s text, so an index hears of an erasure the next time its
table is made ready, whoever made it.

### A table held in the index

An app MAY hold a large table's rows in the index alone, not in memory,
reading the rows files only to build it. They stay the truth:
after edits the app writes the rows back out of the index in file order
(`storedRows`), and the cells' formulas with them, replaces each rows
or cells file it writes in one rename, and stamps the
index with the new content's key (`setIndexKey`), so it is fresh for
what was written. An index whose edits were never written is stale on
the next open and is rebuilt from the file. The index file's journal
(`index.sqlite-wal`, `-shm`) sits beside it and is ignored with it
(`index.sqlite*`).

### Full-text search includes bodies

The cache indexes an FTS5 virtual table over all string-typed fields
**and** the contents of `bodies/{title}--{id}.md`, keyed by row id. The
in-memory `searchRows` already searches bodies; an index that omitted
them would silently return fewer hits than the fallback — the worst
kind of divergence, invisible until a missing result is noticed.

### Field-type → SQLite storage class mapping

The cache materialises rows into a SQLite table typed per-column.
Mapping:

| Field type | SQLite class | Notes |
| --- | --- | --- |
| `string` / `date` / `datetime` / `time` / `geojson` | TEXT | dates as ISO-8601 |
| `number` | REAL | |
| `integer` / `year` | INTEGER | |
| `boolean` | INTEGER | 0/1 |
| `array` / `object` | TEXT | JSON-encoded |
| `geopoint` | TEXT or two REAL columns | JSON `[lon, lat]`, or split into two columns |
| (any when missing) | NULL | |

## 9. Validation

A `.table/` is **valid** when:

1. Every row has a non-empty system `id`, and ids are unique.
2. Every row's field values match the declared types and constraints.
   A cell with its own formula is checked as a computed field's is
   (section 3, "A cell's own formula").
3. If `primaryKey` is declared, no two rows share the same composite
   key; for each of `uniqueKeys`, no two rows with none of its fields
   empty share it.
4. Every body file in `bodies/` has a matching row.
   (A repeated `id` read as section 3 says is one row; its later lines
   are lines the reader couldn't read, which don't make a table
   invalid.)
5. Every line in `cells/` names a row and a field the table has. A
   writer keeps one that doesn't (section 3), but the table isn't valid
   until it's resolved.
6. No two fields share an `id` (section 2, "A field's id"). A field
   without one isn't invalid: readers give it the id its name derives.

Validators MAY surface warnings for: orphaned attachments, dangling
relations (cross-table reference to a missing id), unused enum values, a
field whose `pattern` they can't check (section 2, "Field constraints"), and
a form that can't work as it's written (section 4, "Forms"): it asks for a
field the table hasn't or that nobody can fill in, it has a question about
one it doesn't ask for, it leaves out one the schema requires, its
`time_field` can't hold a time, its `closes` or `retain` can't be read, part
of its `about` can't be shown, or a rule of its `hold` can't be worked
out. None of these block validity. The cases in
[`conformance/forms/`](../conformance/forms/) say what a form asks for, what
is wrong with an answer, and what an entry comes to.

### JSON Schema

Each JSON file of a `.table` has a JSON Schema (2020-12) in
[`schema/`](../schema/): `schema.schema.json` for `schema.json`,
`views.schema.json` for `views.json`, and `meta.schema.json` for both
`meta.json` files. A table's rows have one made from its `schema.json`
(reference: `rowJsonSchema()` in `@workspace.sh/table-core`), which checks
each value against its field's type and constraints (rule 2). The reference
engine asks each value that schema's keywords, and what JSON Schema can't
say (the list below), with its own code; the rows' cases run through it and
through Ajv, and both agree with each. The cases in
[`conformance/json-schema/`](../conformance/json-schema/) say, for each
file, what is valid and what isn't, and which rule decides it; every
example table passes.

This spec is the authority, and the schemas follow it. They allow keys they
don't name, `x-` keys included, as readers do (section 2, "Manifest
declaration"). They check what a writer writes, so a closed vocabulary
(`display`, a choice's `color`) is closed there, although a reader shows a
token it doesn't know as plain text or `gray`. They accept the forms a
reader MUST read from files written before D68 (choices in
`constraints.enum`, a display token in `format`).

A file can pass them and still be invalid. JSON Schema checks one document
at a time, and one value against fixed rules, so these are for a validator
to check:

- Row ids unique within the table (rule 1); view ids unique among its views.
- `unique`, `primaryKey` and `uniqueKeys`, which compare rows (rule 3).
- `bodies/` and `cells/` against the rows and fields (rules 4 and 5); a
  cell with its own formula is checked by its result, not its stored value.
- No two fields sharing an `id` (rule 6).
- Names that must name something: a field in `primaryKey`, `uniqueKeys` or a
  view (a form's `fields`, `required`, `labels`, `help`, `time_field` and
  `filters` included), a row id in a view's `order`, `hidden`, `rowHeights` or `merged`,
  and a relation's table (dangling is a warning, above).
- Bounds on dates, datetimes, times, year-months and durations, which compare
  values of those types (a datetime as the instant it names), and a date
  being a real day (`2026-02-30` matches the pattern).
- A `geojson` value kept as text being GeoJSON.

### Showing a table's problems (guidance)

How an application tells a person what is wrong with a table, and
helps them mend it. Not a validity rule: a table is valid or not by the
list above, however it's shown. (Reference: `tableProblems()` in
`@workspace.sh/table-core` returns each problem with a stable code, its
place, its severity and the fixes that apply, as data.)

- **The table stays open.** A table with problems is read and shown as
  well as it can be, and stays editable. Only an unreadable
  `schema.json` (section 3) has no table to show; the application says
  so plainly, names the file and why it couldn't be read, and changes
  nothing.
- **Each problem has a severity.** An *error* is a rule above that the
  table breaks, or a line the reader kept and couldn't use (section 3),
  which a person has to resolve. A *warning* is one of the optional
  warnings above: nothing is invalid or lost, but something points
  nowhere. A *notice* is something the reader did and lost nothing by,
  such as leaving out a line that repeats a row exactly. A table is
  called valid only when it has no errors.
- **Plain words, at the place.** A problem is said in the reader's
  language and in the terms they see (a column's title, a row's name),
  not as a rule's key or a file's path, and it leads to the row, cell
  or line it is about.
- **Fixes in order.** Safe fixes come first: those that change one
  value and lose nothing, such as making "12" the number 12. Next come
  decisions, where the right answer can't be known: both sides of a
  merge conflict, or two rows with one key, shown in full for a person
  to choose between. Changes to the schema come last, such as adding a
  choice or lowering a minimum, because they apply to every row. A
  fix that changes the schema says so.
- **Nothing changes until a person chooses.** No fix is applied on
  opening, on saving or in the background. Each one is a single edit
  that can be undone, and it is saved and synced like any other.
- **A value can be right and its rule wrong.** Where it could be
  either, both kinds of fix are offered: correct the value, or widen
  the rule.

## 10. Addressing

Stable addressing for rows, views, and tables — used by:

- Cross-table relations (per-field `relation` references one row in
  another table, in the same bundle or another)
- Cross-format references (a markdown body inside `bodies/{title}--{id}.md`
  linking to a row elsewhere, an external markdown file linking into
  a `.table/`, etc.)
- Application-level deep links (URL hashes, share links)

These addresses are the format's own, and work without Workspace.
Inside a Workspace, its `workspace://` links address a document and a
place in it; a table's rows are addressed there by their system `id`
(the Workspace Protocol's
[URI scheme](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/format/uri-scheme.md),
"Tables").

### Address grammar

An address is a path to a `.table/` bundle followed by an optional URL
fragment:

```
<path>[#<key>=<value>[&<key>=<value>]*]
```

- `<path>` — a file-system path to a `.table/` directory. Relative
  or absolute, app-resolved. Format files SHOULD use relative paths
  (typically against the containing workspace root) so the address
  survives directory moves.
- `<key>=<value>` — a key-value pair. Keys defined by this spec:
  - `table=<name>`: the table in the bundle with this name (section 1).
    It MAY be omitted when the bundle holds exactly one table.
  - `row=<id>` — the row with this system `id`
  - `view=<id or name>` — the view with this `id`, or failing that the
    first view (in `views.json` order) whose `name` matches it, ignoring
    case. Ids are opaque (D23); a name is what a person writes by hand. A
    link an app writes uses the id, which survives a rename
  - `field=<id or name>` — a specific field on the row, by its `id`
    (section 2, "A field's id") or, failing that, its `name` (cell-level
    addressing for future affordances; reserved)
  - `rows=<n>`, `cards=<n>`, `rest=more`, `width=full`: how much of a
    view to show at once, and how wide, where the address is drawn in
    place (see "A view drawn in place" below). They say nothing about
    which rows the view has.

Multiple pairs join with `&` (the same convention as URL query
strings). Keys and values are percent-encoded (as `encodeURIComponent`
does), since an `id` may be any string: a row `a&b` is `row=a%26b`.
Readers decode them, and read one that isn't valid percent-encoding as
it stands. Order is not significant. Unknown keys MUST be tolerated
by readers — apps MAY define additional keys (e.g. `query=`,
`highlight=`) but consumers that don't recognise them should
silently ignore.

### Examples

```
docs/crm.table                                   # the whole bundle
docs/crm.table#table=deals                       # one table in it
docs/crm.table#table=deals&row=dl-1              # a row in that table
docs/crm.table#table=deals&view=pipeline         # a view of that table, by its name
docs/projects.table#row=p1                       # a one-table bundle may omit table=
../suppliers.table#table=suppliers&row=ACME_CORP # another bundle
```

### A view drawn in place

An address may be drawn where it is written: a table's view inside a
document that links to it (how a document marks such a link is the
document format's own; in Markdown it is `embed=1` beside these keys).
The address names the table and the view; with no `view=`, the table's
first view.

Two keys say how tall it is. Each is a whole number from 1; the view
shows that many, and scrolls within itself for the rest:

| Key | Layout | What is counted |
|---|---|---|
| `rows=<n>` | `table`, `list` | Rows. A table's header, and the headings of the groups those rows are in, are shown as well. |
| `cards=<n>` | `board` | Cards down each column: the height is that of the column that reaches furthest by its nth card. |
| `cards=<n>` | `gallery` | Cards: the lines that hold the first n. |

A view with no more rows or cards than the number is shown whole. A
key that doesn't count what the view's layout shows (`cards=` on a
table, either on a `calendar`) is ignored, as is a value that isn't a
whole number from 1; the app then uses a height of its own. An app MAY
cap the number (the reference apps stop at 500). The keys limit height
only: the view has the same rows, in the same order, as anywhere else.

`rest=` says what becomes of the rows or cards past the count:

| Value | The rest |
|---|---|
| absent, or `scroll` | The view scrolls within itself to them. |
| `more` | They are not drawn, and nothing scrolls. Beneath the view a line says how many there are ("Show 12 more rows") and, when chosen, shows them: the view is then as it would be with no count. |

With `rest=more` the view draws the first n in its own order: rows of a
table or a list, cards of a gallery, and the first n cards of each
column of a board, where a column that has more says how many
("+2 more"). What is counted from the whole view stays whole: a
table's totals, a group's count, a board column's count. Where rows are left
out the view offers no place to add one, since a new row would go
after rows that aren't shown; it is offered again once the rest is
shown. `rest=more` without a
count that the layout shows does nothing; any other value is read as
`scroll`.

`width=` says how wide a `table` layout is drawn:

| Value | Width |
|---|---|
| absent | The app's own. The reference apps stop each column at a natural width for what it holds (the title wider, a checkbox narrower), so a table of a few columns is narrower than the document. |
| `full` | Its columns share the whole width the document gives it, however few there are. |

Any other value is read as absent. Other layouts already take the
width they are given, and ignore it. A column resized in the view
(`columnWidths`) keeps its width either way.

```
docs/projects.table#table=tasks&view=All%20tasks%20by%20priority&rows=5            # five rows of a table view, then it scrolls
docs/projects.table#table=tasks&view=Board%20by%20status&cards=3                    # a board, three cards down each column
docs/projects.table#table=tasks&view=All%20tasks%20by%20priority&rows=5&rest=more   # only the first five rows, and "Show 3 more rows"
docs/projects.table#table=tasks&view=juycicwios88m&width=full          # the same view by its id, the whole width of the document
```

### Resolution

Resolution is the app's concern. The format does not prescribe how a
path resolves to a `.table/` directory — apps choose (filesystem
scan, in-memory map, fetch over HTTP, etc.). Reference helpers in
`@workspace.sh/table-core` (`parseAddress`, `formatAddress`,
`resolveRow`) implement the grammar but accept a caller-supplied
lookup function.

`row=` MUST resolve against the system `id` field. If a target row's
`id` is not found, the address is **dangling** — apps SHOULD surface
this visibly rather than silently rendering nothing.

### Relation interop

Per-field `relation` (section 2) references a row by `id` but does NOT use
the address grammar literally — relations are structured as
`{table, field}` on the field declaration plus the bare `id` value
on the row, so apps can resolve them efficiently without parsing a
string. Conceptually, a relation `{table: "tasks", field: "id"}` with
row value `"t_42"` corresponds to the address
`<path-to-the-bundle>.table#table=tasks&row=t_42`. The grammar is the
serialisation; the relation declaration is the structured form.

### Reverse direction (markdown → row)

A markdown body inside `bodies/{title}--{id}.md` MAY contain links that use
the address grammar:

```markdown
See [the active sprint](../sprints.table#row=sp_current) for the
plan.
```

How those links are rendered, opened, or scrolled is the consuming
app's concern. The format only standardises the grammar.

## 11. Interop

`.table/` belongs to an open coalition of text-first data interchange
formats (CSVW, Frictionless Data, Obsidian Bases, etc.) — none gets
top billing.

CSV is the **only** format-specific converter that lives in core, via
`fromCSV` / `toCSV` in `@workspace.sh/table-core`:

- `fromCSV(csv, schema?)` — parses RFC 4180 (quoted fields, embedded
  commas / newlines / escaped `""`, optional BOM, LF or CRLF). With a
  schema, cells are coerced to declared types (the lossless-with-schema
  path); without one, per-column types are inferred. Rows lacking an
  `id` column get a freshly minted nanoid. Tabs, semicolons and pipes
  are read as separators too, whichever the file uses.
- `tableFromCSV(csv, { keyOf? })` — a spreadsheet someone already has,
  as a new table: each heading becomes a field (the heading kept as its
  `title`, a key made for its `name`), each other line a row. Types are
  inferred conservatively: a column of ISO dates is `date`, digits that
  aren't a quantity (leading zeros, a `+`, more digits than a number
  keeps) stay text, and anything ambiguous (`03/04/2025`, `£1,200`)
  stays text for the person who knows what it means. With `{ header:
  false }` (D59), the first line is a row like the others, and the
  fields are named for their columns, `A`, `B`, `C`…
- `toCSV(table, { fields? })` — RFC 4180-correct quoting. **Lossy by
  definition**: relations serialise to raw id(s), attachments to their
  filename, bodies aren't represented. `csvExportWarnings(table)`
  returns the human-readable list of what a given export will drop, so
  the loss is surfaced rather than silent.

**Profiles** (an idea, not specified). Data Package lets a community
publish a profile: the tables, fields, choices and links a kind of
data must have (Camtrap DP, for camera-trap data, is one). A `.table`
could declare a profile it follows, so an app can create one in that
shape, check one against it, and offer its newer versions.

Other format converters (Frictionless, CSVW, Grist, Obsidian Bases)
belong in separate optional packages (`@workspace.sh/table-frictionless`,
`@workspace.sh/table-csvw`, etc.) if and when there's demand.

## 12. Versioning

The spec covers two version axes only — the spec itself, and the
schema. Data versioning (edit history, undo, audit, real-time
collaboration) is **explicitly the consuming app's concern** (see
docs/DECISIONS.md D14).

### Spec version — `formatVersion`

The spec itself is versioned by `formatVersion` in the bundle's
`meta.json` (section 5). The
current value is `3` (D52: cells' own formulas in `cells/`; `2` had
no `cells/`, and `1` had one `rows.ndjson` in place of `rows/`). Breaking changes bump the major; additive
changes do not. Readers SHOULD warn on `formatVersion` higher than
they recognise but MAY still attempt to read.

### Schema version — `schema-version`

The schema is independently versioned via the `schema-version` field
on `schema.json`, which the app increments when it changes the schema
in ways the app considers significant (typically: reordering enums,
changing constraints).

**Single-writer scope.** `schema-version` is a monotonic counter and
is meaningful only in the absence of concurrent writers (one device,
or git with human-resolved merges). Under multi-writer sync, two
offline peers can both bump 1 → 2 with *different* schemas — so there
the counter is **advisory only**, and the sync layer's linearisation
order (see docs/STORAGE-AND-SYNC.md) is authoritative for which schema
state supersedes which. Consumers MUST NOT use `schema-version`
equality as proof of schema equality across replicas; compare the
field set itself. (DECISIONS D22.)

### Data versioning (NOT in the format)

The format does **not** specify a per-row history, edit log,
concurrency semantics, or conflict-resolution model. Every NDJSON-row
design choice (line-diffability, per-row bodies in separate files,
append-friendly ordering) exists so **git is the version-control
substrate** — any consumer that uses git gets full history, diffing,
merging, branching, and authorship for free.

Apps that need versioning beyond what git provides (in-app undo,
real-time collaboration) implement it themselves. A table that should
carry its own edit history in the format, so that "what did this row
or page look like yesterday" works without git, uses the optional
`history/` (section 14).

## 13. The file form (a `.table` that is a single file)

A `.table` can be kept as a single file: the **file form**, an archive
in the canonical layout below holding the whole bundle. It is how a
`.table` travels where a folder can't (email, upload, chat
drag-and-drop), and how it's kept by anyone who wants one file. It has
the same name and extension as the folder form; there is no other
name for it (D50). The bundle inside is unchanged and `formatVersion`
is unaffected (additive, per DECISIONS D26, D49, D50).

### The file form

A `.table` that is a regular file, not a directory, is an archive in
the canonical layout below holding the whole bundle (D49). It is the
same document as the folder it unzips to.

- **Telling the forms apart.** Readers MUST decide by what is on
  disk: a directory is the folder form, a regular file the file form.
  They MUST NOT rely on a type looked up from the name alone (an
  extension lookup, a search index's metadata), which can report one
  form's type for the other.
- **One name.** Both forms are `<name>.table`. A file-form `.table`
  renamed to end `.zip` unzips anywhere to its folder form, and a
  folder form zipped in this layout and named `.table` is a file form;
  but `.table.zip` is not a name either form has, and apps don't
  offer or write it (D50).
- **Saving.** Writers save a document in the form it was opened in.
  A new document is written in the folder form unless the user
  chooses the file form.
- **What a file-form save carries.** Everything the folder would
  hold: every table's files, `attachments/`, `bodies/`,
  `history/`, `erased.ndjson`, and unknown files (section 1's round-trip rule).
  A writer MUST NOT omit attachments, and MUST NOT include
  `index.sqlite`.
- **Atomic replace.** A writer writes the whole new archive to a
  sibling file (`<name>.table.tmp`), then renames it over the
  document, so a reader sees the old file or the new one, never part
  of either. Where that can't be done, section 1's "Writer atomicity"
  says what it may do instead.
- **The index lives outside.** An app that indexes a file-form
  document (section 8) keeps the index in its own storage, keyed to
  that document. It is a cache like any `index.sqlite`: rebuildable
  from the archive, never part of it.
- **Size.** Rows compress well: the 1,000,000-row example's 165 MB
  of rows is a 19.6 MB archive. A writer for a large table
  SHOULD stream rows into the archive rather than build it in memory,
  and a reader SHOULD inflate a large rows file as a stream. The
  archive has no zip64 (below), so no file in it, and not the archive
  itself, can pass 4 GiB, and it can't hold more than 65,535 files
  (each row page is one): a document that would is kept in the folder
  form, and a writer asked to save it as a file says so rather than
  writing a broken one. The decompression-bomb cap (below, "Security")
  is for archives that arrive from elsewhere; opening a document the
  person chose, a reader MAY raise it, up to the 4 GiB limit.

### Platform types

On Apple platforms the two forms are two exported types sharing the
extension `table` and the description "Table", as Numbers declares
its package and single-file documents:

| Form | Identifier | Conforms to |
|---|---|---|
| Folder | `sh.workspace.table` | `com.apple.package`, `public.composite-content` |
| File | `sh.workspace.table.file` | `public.data`, `public.composite-content` |

The file form conforms to `public.data`, not `public.zip-archive`, so
the system treats it as a document and never offers to expand it.
An app that opens `.table` declares both as document types it opens.

On systems without packages (Linux, Windows) the folder form shows as
a folder: a directory has no type of its own there, so an app tells it
by its name. The file form is matched by its name, `*.table`. On Linux
an app that opens it declares it in shared-mime-info as
`application/vnd.workspace-sh.table`, with the glob `*.table`, the
comment "Table", and no `sub-class-of` a zip type, for the reason the
Apple file type isn't one: a file manager would offer to extract it.
Its icon is `application-vnd.workspace-sh.table`, the name
shared-mime-info gives that type. The folder form can't be matched
(Linux's file managers type every directory `inode/directory`), so an
app that opens it MAY offer itself for directories without becoming
their default: a file manager's Open With.
On the web a file input accepts `.table` (the file form); the folder
form needs a directory picker.

### Canonical layout

A file-form `<name>.table` contains exactly **one** root-level
directory, `<name>.table/`, holding the whole bundle: every table
travels together, so relations between them still resolve.

```
crm.table              (a single file)
└── crm.table/
    ├── meta.json
    └── tables/
        ├── companies/
        │   ├── schema.json
        │   ├── rows/0001.ndjson
        │   ├── cells/0001.ndjson
        │   ├── views.json
        │   ├── meta.json
        │   └── bodies/…
        └── deals/…
```

Nested — not files-at-root — because both Finder and CLI `unzip`
(given the file renamed to end `.zip`) then produce the `.table/`
directory directly, nothing scatters loose files into the extraction
directory, and the table keeps its name even if the file is renamed.

Readers MUST ignore archiver junk (`__MACOSX/`, `.DS_Store`,
`Thumbs.db`) and unknown entries (same tolerance as section 1).
Writers MUST omit `index.sqlite` (rebuildable) and MUST NOT omit
`attachments/` (above). A table's `history/` (section 14), when it has
one, travels with it: a writer copies its lines as they are, but for what
was erased. So does `erased.ndjson` (section 15), always: a file without
it could bring back what it names.

### Security — extraction rules

An archive is untrusted input. Implementations MUST reject entries
whose resolved path escapes the extraction root (zip-slip): any
`..` segment, absolute path, backslash, or drive prefix. Readers
SHOULD cap total declared uncompressed size (reference: 1 GiB) to
bound decompression-bomb exposure, and SHOULD verify per-entry CRC
and size declarations. A file-form document the person opens is
input they chose, and its cap MAY be raised ("The file form", Size).

### Reference implementation

`@workspace.sh/table-core/archive`, also re-exported from the
barrel — **portable**: Node, browsers, and React Native (Hermes)
alike, because a shared archive arrives on every platform. The
container logic is bespoke (~200 lines); only the raw-deflate codec
comes from `fflate` (pure JS; DECISIONS D28). Callers pass archive
BYTES — obtaining them from a path, fetch, or document picker is the
platform's one line:

- `readTableArchive(source: Uint8Array): Promise<ParsedBundle>`
  — same shape and skip-and-collect diagnostics contract as
  `parseTable` (section 3); missing/malformed `schema.json` is
  fatal. Reads entirely **in memory** — nothing is extracted to
  disk, so the zip-slip class cannot arise there (hostile names are
  rejected anyway). What it doesn't parse (attachments, each table's
  history is parsed; anything else) comes back as bytes in
  the bundle's `files`, by path inside the bundle, never the index.
- `writeTableArchive(name, input): Promise<Uint8Array>` —
  byte-deterministic for identical input (fixed timestamps, fixed
  entry order, canonical serialisation shared with `writeTable`),
  per section 3's canonical-write-order rule, then the bundle's
  `files` by path.
- Over a `TableFs` (a platform's files, given `readBytes` and
  `writeBytes`): `tableFormOf(fs, path)` says which form is on disk;
  `readTableDocument(fs, path)` reads either; `filesOfFolder(fs, dir)`
  reads what a folder holds besides its tables' text, for saving it as
  a single file; and `writeTableFileTo(fs, path, bundle)` saves a
  single file whole (written to `<path>.tmp` and renamed over it, or by
  the `TableFs`'s own `replace`).

Constraints: methods stored/deflate only; UTF-8 names; no
encryption, no multi-volume, no zip64 (readers MAY reject archives
beyond 4 GiB).


## 14. History (`history/`)

An optional, append-only log of a table's edits, so a plain `.table`
carries its own history without git (DECISIONS D44). It is **purely
additive**: the rows files, `bodies/` and the rest stay canonical, and a
reader that ignores it loses nothing it needs to read the table.

```
tables/tasks/history/0001.ndjson
```

Its files are named, ordered and split as the rows files are (section 3,
"The rows files"): events are added to the last, and a new one is started
once that has passed about 25 MB. So erasing something writes again only
the files that hold it.

One JSON object per line, in the order written. Every event has:

- `id` (string): unique within the file.
- `at` (string): RFC 3339 UTC timestamp.
- `by` (string, optional): who wrote it, a name or a `did:key`. Opaque to the format.
- `found` (`true`, optional): nobody recorded this as they did it. A writer
  found the table so, and `at` is when. Who did it isn't known.
- `op` (string): what happened, below.
- `row` (string): the row's `id`.

Ops:

```json
{"id":"e1","at":"2026-10-01T15:00:00Z","by":"leslie","op":"set","row":"p1","field":"status","from":"todo","to":"doing"}
{"id":"e2","at":"2026-10-01T15:02:00Z","by":"leslie","op":"insert","row":"p9","values":{"id":"p9","title":"New"}}
{"id":"e3","at":"2026-10-01T15:03:00Z","by":"leslie","op":"delete","row":"p9","values":{"id":"p9","title":"New"}}
{"id":"e4","at":"2026-10-01T15:05:00Z","by":"leslie","op":"page","row":"p1","from":"Old text","to":"New text"}
{"id":"e5","at":"2026-10-01T15:06:00Z","by":"leslie","op":"formula","row":"p1","field":"total","to":"(* price qty)"}
```

- `set`: one cell changed. `field` is the field key; `from` and `to`
  are the stored values. Only stored values are recorded: a formula,
  lookup or rollup's result isn't in the rows files, so it isn't here. As in the rows files, an absent value means
  empty (section 3), so `from` is absent for a cell that was empty and
  `to` is absent for one that was cleared.
- `insert`: a row was added. `values` is the row as written, and
  `cells` (when it has any) its cells' own formulas: each cell's line
  without `id` and `field`, by the field's name,
  `{"total": {"expr": "(* price qty)"}}`.
- `delete`: a row was removed. `values` is the whole row as it was, and
  `cells` its cells' own formulas, so it can be restored.
- `page`: a row's page (`bodies/{title}--{id}.md`, section 7) changed. `from`
  and `to` are the **complete** text before and after; `from` is absent
  for a new page and `to` is absent for a cleared one.
- `note`: a cell's note (section 3, D57) was set, changed or removed.
  `field` is the field key; `from` and `to` are the note before and
  after, absent when it had none.
- `formula`: a cell's own formula (section 3) was set, changed or
  removed. `field` is the field key; `from` and `to` are the `expr`
  before and after, absent when the cell had none. Setting a formula on
  a stored field also clears its value, recorded as a `set` with no
  `to`.

Rules:

- **Append only.** A writer only adds lines, except to erase (section 15). Undoing or restoring a
  change is a new event (a `set` back to the old value), never an edit
  or removal of an earlier one.
- **Whole values, not diffs.** Each event stands alone, so a reader can
  restore any revision from its line without replaying the ones before.
- **Coalescing.** A writer SHOULD record a page's burst of edits as one
  `page` event, when the editor closes or after about 60 seconds with
  no typing, rather than one per autosave. Readers MUST NOT depend on
  it.
- **Order.** Lines are in the order written. Two merged copies interleave, so a reader that needs time order sorts by `at` and doesn't assume it only increases.
- **Tolerant readers.** A reader MUST accept a missing file, MUST skip
  a line it can't parse and an event whose `op` it doesn't know, and
  MUST NOT fail the table over either. Event `id`s let a merge of two
  copies drop duplicates.
- **Leave it alone.** A writer that doesn't record history MUST NOT
  delete or change an existing file, except to erase. So history is not proof that no
  other edit happened: a writer that ignores it leaves a gap.
- **Not an access log.** Reads aren't recorded.
- **It keeps old values.** `from` and `delete`'s `values` hold data
  that has since been changed or removed, so removing a row or page
  does not remove it from history. Erasing does (section 15).
- **A save cut short is ended.** The rows and the history are separate
  files, and an app can be ended between them. A writer that keeps both
  SHOULD first write the events it is about to save to `saving.ndjson`,
  beside them, whole (written under another name, then renamed), and remove it
  once both have them. A `page` event there MAY have `saved`: the text the
  page's file has from an earlier save of the same burst, which is no part of
  the event. A reader that finds one, and may write, SHOULD end
  that save: add to the history the events it lacks, as they are, and make
  each edit in the table where the table is still as it was before it. A value
  that is neither what an edit found nor what it left was changed by something
  else since: it stays, and the history is given an event that says so, with
  `"found": true` and no `by`, as nothing tells who did it or just when. What
  was erased is taken out of this file as out of the history, and never put
  back. The file is no part of the table: a reader MAY ignore it.
- **Something erased is one line, in `erased.ndjson`.** An app that shows
  history shows that line where the events were: what was erased, the day
  and why, and nothing it said.

Not specified, left to apps: compacting a large log, and which edits
(schema changes, view changes) a writer chooses to record.

## 15. Erasing (`erased.ndjson`)

Deleting a row takes it out of the table: its history still has it, and it
can be put back. **Erasing** is for good: the row, or one field of it, is
in none of the table's files, and nothing that turns up later brings it
back. What is kept is that something was erased:

```ndjson
{"id":"x1pdnkf4…","row":"yhdiq49pj16qtqm6tf344rtkxd","on":"2027-01-04","reason":"asked"}
{"id":"r8wq3bmz…","row":"b1c5n7qkz3m8r4ty6wexh9oadf","field":"aorkh5w1gdd37","on":"2027-01-04","reason":"chosen"}
```

One erasure a line, in the table's `erased.ndjson`, its keys in this order:

- `id`: the erasure's own, random, as a row's is (section 3, "System `id`").
- `row`: the row's `id`, or the held entry's. Row ids SHOULD be random, so
  that this says nothing about whom the row was about.
- `field` (optional): the `id` of the field erased (section 2, "A field's
  id"), which a rename doesn't change. Without it, the whole row was erased.
- `on`: the day. The day, and no closer.
- `reason`: `asked` (by whoever sent the answer), `expired` (its last day
  passed: section 4, "What is kept of an answer") or `chosen` (by someone who
  may). A reader MUST honour an erasure whose reason it doesn't know.

A writer never removes a line, and writes them oldest first and then by
`id`, each once. A line it can't read is kept as it was, and said
(`erased.line-unreadable`): something may come back that shouldn't.

What was in it, which fields were filled in, how long it was, and a hash or
any other mark of it MUST NOT be kept, there or anywhere else in the
`.table`.

### What an erasure ends

- **A whole row, for good.** Its `id` is dead. Nothing that names it counts,
  written before, at the same time or after: a line in `rows/`, `cells/`,
  `held.ndjson`, `answers.ndjson` or `history/`, or a page. No row is ever
  given that `id` again.
- **One field, up to then.** What was written there by anyone who hadn't seen
  the erasure is gone: the cell's value, its formula and its note, and what
  history says they were. The field can hold a new value, which counts only
  if it **names the erasure it comes after** (below). Later in a file, or
  later in time, isn't enough: an old copy merged in comes later too.

An edit made while something was being erased goes with it. That is the
opposite of the rule for deleting, on purpose.

**A value written after its field was erased** names every erasure of that
field, in the key `erased.after`, a list of their `id`s: on the row, for its
values; on a `cells/` line; and on a `set`, `formula` or `note` event.

```ndjson
{"id":"b1c5n7qkz3m8r4ty6wexh9oadf","name":"Otto Brask","email":"new@example.org","erased.after":["r8wq3bmz…"]}
```

It is the format's own, as `id` is: no field has that name, and an app
doesn't show it. An app MUST write it whenever it writes a value to a field
that was erased from that row, or the value reads as the old one and goes.

**A field renamed or removed since.** History isn't rewritten by a rename
(section 2, "Schema evolution"), so the erased field's older values may be
under a name the table no longer has. In a row with an erased field, a value
under any name that isn't one of the table's fields goes as well.

### Erasing from the files

In this order:

1. **Add the line to `erased.ndjson`**, written whole and renamed into place
   (section 1, "Writer atomicity"). From here on it's erased, whatever stops
   the rest; anyone who opens the table can finish it.
2. **Take it out of every file that can hold it**, writing again only those
   that do:
   - `rows/` (and a `rows.ndjson` from `formatVersion` 1) and `cells/`;
   - `held.ndjson`: the entry, or its field's value, with its `earlier` values
     and its reasons' `details`, which can quote one;
   - `answers.ndjson`: the line of an erased row;
   - `saving.ndjson`: as `history/`;
   - `history/`: every event of an erased row; for a field, its `set`,
     `formula` and `note` events, and its value in an `insert`'s or a
     `delete`'s `values` and `cells`. An event of a kind the writer doesn't
     know goes when it names the row;
   - `bodies/`: an erased row's page, its file's name included. A page is
     named after its row's title (section 7), so when the title is what was
     erased the page takes the name its row now gives it;
   - **a line that can't be read and names the row's `id`**, in any of them,
     whole or as a part of the line that stands by itself (`p1` isn't named by
     `p10`). This is the one exception to keeping a line a writer can't read
     (section 3);
   - `*.tmp` files left by a save that was cut short;
   - `attachments/`: a file that only what was erased pointed at. One that a
     row, a page or an event still there points at stays.
3. **Forget it in the index** (section 8, "Forgetting").

A file-form `.table` is written again whole, `erased.ndjson` in it, and
renamed over the old one.

**What stays**, and people should be told: that something was erased, the day
and why; the row's random `id`, wherever another row's relation, a view's
`order` or a merged block names it; and the table's and the form's names.

**What erasing can't find.** A line that can't be read and doesn't name the
row (a line cut in two by a bad copy); a value someone typed somewhere else (another
row, a page, a view's filter, a form's `hold` rule, a field's or a file's
name); and every copy outside the table: an export, a backup, git's own
history. An app that offers to erase SHOULD look for the value in the rest of
the table first, and show what it finds: afterwards it no longer knows it.

### Reading, saving and merging

- **A reader** gives back nothing that was erased, whatever the files hold,
  and doesn't say what it left out as a line it couldn't read.
- **A writer** reads the folder's (or the file's) `erased.ndjson` before it
  saves over it, keeps every line there, and writes nothing they name: the
  table it holds may have been read before the erasure. One it adds is erased
  from the files the save doesn't otherwise write (`history/`,
  `attachments/`) as well.
- **After a merge or a sync service** has changed a folder, an app takes out
  again whatever came back.
- **Undo** is a copy too. An app takes what was erased out of every step it
  could undo or redo, in every table that holds one, and out of anything else
  it could put it back from (a page being typed in, a toast's "put back").
- **An address** (section 10) to an erased row says it was erased, not that
  there's no such row.

**As changes** (docs/INTEGRATION.md, "Keeping a table in more than one
place"), `{"op": "erase", "table": …, "erasure": {…}}` carries the line.
Wherever in the order it comes, everything above holds for the whole list.

Cases for every app to pass are in
[`conformance/erasing/`](../conformance/erasing/).

Reference: `eraseRows` (a table held in memory), `eraseInDocument` (a folder
or a file nothing has open), `forgetErased` (after a merge), `rowWith` (a
value set, naming the erasures it comes after), in `@workspace.sh/table-core`.

Not part of the format: who may erase, when (how long a deleted answer waits
before it's erased, and what may hold an erasure back), and telling other
devices. What is here happens once an erasure is made.
