# EDN for Workspace

One EDN reader and one canonical printer, in Rust, shared by `.table`
formulas and Workspace actions (table-file-format#626, decided 21 Oct
2026). Built natively wherever a platform has a native runtime, and as
WebAssembly only where it doesn't.

```
edn/
  crates/
    core/   the value model, reading (clojure-reader, within our limits),
            the canonical printer, errors with line and column; formulas,
            the workbook, and the value encodings (encoding.rs)
    table/  the .table engine as one call (`call`), the way every binding
            reaches it (table-file-format#867)
    wasm/   the WebAssembly binding: web, and Node (Linux's app)
    node/   the native Node binding (N-API): Linux's app
    ffi/    the C binding: the Apple and Android apps, through JSI
  js/       @workspace.sh/edn: one TypeScript API over the WebAssembly
  corpus/   cases.json: input → canonical form, or the error expected.
            Every binding runs it.
```

## Where it runs

| Platform | Binding | Status |
| --- | --- | --- |
| Web | WebAssembly (`js/`) | Works out the web app's formulas once loaded (Firefox checked) |
| Linux (Node, GTKX) | Native (N-API, `js/native/`) | Works out the Linux app's formulas |
| macOS, iOS (Hermes) | C interface (`crates/ffi`) → JSI (`js/apple`, `@workspace.sh/edn/jsi`) | Works out the Mac app's formulas, and Workspace's Mac Release build links it as the dynamic framework `WorkspaceEdnCore` (#638, #712); on iOS, checked in the Simulator (iOS 26) but not yet on a device |
| Android (Hermes) | C interface → JSI (`js/android`, `@workspace.sh/edn/jsi`) | Built for its four ABIs; runs on a Galaxy A15 (Android 15), formulas recomputing on edit |
| Bare | native addon over the C interface | To do |

## The canonical form

EDN defines none, so this does. The same value always prints to the same
bytes:

- one space between items, none inside brackets, no commas;
- map entries and set members in the byte order of their printed form;
- integers in decimal (`N` past 64 bits); floats in the shortest form that
  reads back the same, always with a `.` or an exponent (`1.0`); decimals
  with `M`; `##NaN`, `##Inf`, `##-Inf`;
- strings with `\"`, `\\`, `\n`, `\t` and `\r` escaped, other control
  characters as `\uXXXX`;
- characters by name where EDN has one (`\newline`, `\space`, `\tab`,
  `\return`).

Refused: ratios (`1/2`, Clojure's, not EDN), duplicate map keys and set
members, more than one value, nesting past 256, texts past 16 MB.

## The .table engine: one call

The `.table` engine is moving from TypeScript to Rust a module at a time
(table-file-format#867). What has moved is reached through one call, in the
shape of workspace-protocol's actions engine: an operation's name and its
input as JSON text in, `{"value": …}` or `{"error": "…"}` out, never a
throw. `crates/table/src/lib.rs` lists the operations (`OPS`), each named
after the TypeScript module and export it serves (`encoding.isDate`).

| | Every operation | Per-cell checks and numbers |
| --- | --- | --- |
| Rust | `workspace_table::call(op, input)` | `check(op, text)`, `number(op, text)` |
| WebAssembly, Node, JSI | `call(op, input)` | `callCheck(op, text)`, `callNumber(op, text)` |
| C | `edn_call` (freed with `edn_call_free`) | `edn_call_check`, `edn_call_number` |

The second column is the one exception: an operation asked once per cell
or row that takes one text and gives a yes or no, or a number, crosses with
no JSON at all, several times faster (#867 has the timings). Each of those
can be asked through `call` too. `computeWorkbook`, with its typed-array
columns, stays as it is for the same reason. table-core reaches all of it
through `packages/core/src/engine.ts`; it never imports a binding.

### A table's rows, held by the engine

`crates/table/src/rows.rs` holds a table's rows as their files were read:
every row a span of its file, every cell a span of its row with its JSON
kind, decoded only when asked for. Nothing is rewritten, so a row nobody
edits can be written back byte for byte. `crates/table/src/held.rs` keeps
tables by handle, and two more shapes reach them:

| | A file's bytes in | Rows out |
| --- | --- | --- |
| Rust | `call_bytes(op, input, bytes)` | `window(op, input)` |
| WebAssembly, Node, JSI | `callBytes(op, input, bytes)` | `callWindow(op, input)` |
| C | `edn_call_bytes` | `edn_call_window` (freed with `edn_window_free`) |

- `rows.new {fields}` gives a handle.
- `rows.read {handle, file, stripBom, method?, size?, crc?}` with a rows
  file's bytes reads them in: as a zip entry holds them when `method` is
  given (the engine inflates and checks them), else as text.
- `rows.window {handle, from, to}` gives rows as typed arrays, each row's
  keys in the order its line writes them (`held::Window`).
- `rows.lines` gives the lines that weren't rows, `rows.count`, `rows.bytes`,
  and `rows.free` ends the handle.
- `rows.query {handle, fields, query, bodies?}` works out a view
  (`crates/table/src/view.rs`), or answers null when it can't promise what
  memory gives, as the SQLite index does. `rows.window`, `rows.ids` and
  `rows.place` then read it by `view`. table-core's `heldViewRows`
  (`packages/core/src/engineViews.ts`) is its ViewRows.
- `rows.problems {handle, schema, bodies, attachments, targets, from, to}`
  finds a held table's problems (`crates/table/src/problems.rs`): how many
  of each kind, and the window `from` up to `to` as table-core's `Found`s,
  which `heldProblems` says in words with their fixes.
- `check.new {schema, bodies, attachments?, window}` begins a check of a
  table's rows (step 2c): `check.begin {handle, file}` names the rows read,
  `check.piece` (with `callBytes`) gives them a piece at a time, `check.file`
  ends them, and `check.finish` gives the counts, the first `window`
  problems and their rows' lines, and ends the handle (`check.free` ends one
  left part-way), with `at`: where each row those problems name is among
  the table's rows. Whole lines are checked a few megabytes at a time and let
  go. `check.rules` is the version of what a check finds. table-core's
  `indexCheck` (`packages/core/src/indexer.ts`) runs it over an index's rows
  once it's built, a step at a time, through `startCheck`
  (`packages/core/src/engineCheck.ts`).

- `values.check {field, value}` is what's wrong with a value of a field, by
  its type and constraints (`crates/table/src/values.rs`): each keyword of
  the JSON Schema `rowJsonSchema` makes for the field asked of the value, a
  `pattern` read as ECMA-262 with the `u` flag and written out for the
  linear-time `regex-lite` (`crates/table/src/pattern.rs`, compiled once a
  pattern), and what JSON Schema can't say (a date's real day, bounds on
  dates and times) beside them. `values.columns {schema, columns}` does it for many rows at
  once, a column at a time, and `values.kinds {schema}` says, of each field
  that asks nothing of a value but its JSON kind, which kinds it takes, so a
  caller sends only the values of other kinds,
  `values.unchecked {schema}` names the fields whose `pattern` it can't read
  as JavaScript does (a lookaround, a backreference, `\p{…}`), and so
  doesn't check. table-core's `valueProblems` asks it.

- `rowFiles.appendedRow {files, schema, row, limit?}` is where a row added at
  the end of a table goes and the bytes it adds there, from the sizes of its
  rows files alone (`crates/table/src/save.rs`): the files writing the whole
  table would give, for a folder, an object store or a database that adds rows one by one.

Forms (SPEC section 4, "Forms") are `forms.problems`, `forms.definition`,
`forms.check`, `forms.entry` and `forms.accept` (`crates/table/src/forms.rs`,
which says what each takes): what a form asks for, whether an entry answers
it, and the entry as a row. table-core's are in `packages/core/src/forms.ts`.
An entry comes from a stranger: it's given as its text, its size is bounded
before it's read (by what its form's questions can hold, each of which has a
limit), and a value is written only to a field the form asks for. [`conformance/forms`](../conformance/forms) has the
cases.

A file can come from anyone, so nothing it says is allocated before it's
checked: a size its bytes can't be is corrupt, and memory is asked for
(`try_reserve`), never assumed. A file the engine can't hold is an error, and
the table is left as it was before it (`rows::Limits`). A row nested past 128
levels is kept as a line that isn't a row, rather than risk the stack.

table-core reads rows this way when `setRowsThroughEngine(true)` is set
(`packages/core/src/engineRows.ts`). It's off by default until a table can
be shown through the handle without its rows rebuilt as objects (#867).
`bench/engine-rows.mts` times it against the TypeScript reader.

## Building and testing

```sh
cargo test -p workspace-edn                 # the core and the corpus
(cd js && sh build-native.sh)               # the native binding for this machine;
                                            # the Linux app's build runs it
(cd js && sh build-native.sh --linux-x64)   # the committed linux-x64 one, from any
                                            # machine (cargo-zigbuild and zig)
(cd js && sh build-wasm.sh)                 # needs the wasm32 target,
                                            # wasm-bindgen 0.2.121, wasm-opt
node --import tsx --test js/src/*.test.ts   # the corpus through WebAssembly
(cd js && sh build-apple.sh)                # on a Mac: the C binding for iOS and the Mac,
                                            # into js/apple/WorkspaceEdn.xcframework
(cd js && bash build-android.sh)            # with an NDK and the four Android targets:
                                            # one .so per ABI into js/android/src/main/jniLibs
cargo run --release -p workspace-edn --example big   # timing, 100,000 maps
python3 bench/formulas.py /tmp && cargo run --release -p workspace-edn --example many -- /tmp/formulas-250k.json
```

The engines in the iOS, Mac and Android apps aren't committed, so build them
again after pulling a change to the Rust. Each is stamped too
(`js/apple/engine.source`, `js/android/engine.source`), and an app's build
stops with the command to run when its engine is older than the sources
(`js/check-engine.sh`).

The built WebAssembly is committed in `js/wasm/`, so the web app doesn't
need Rust to build. Each build writes a stamp of the Rust sources beside
what it built (`js/wasm/edn.source`, `js/native/edn.linux-x64.node.source`,
from `js/source-stamp.sh`), and CI fails a change to the Rust that doesn't
rebuild and commit both. The Linux app's build compiles the native binding for
the machine it runs on, so it needs Rust (cargo), and every chip it's built
on gets its engine. The x64 Linux binding in `js/native/` is committed so a
checkout runs and tests without building it first.

## Measured (21 Oct 2026, the rig)

The north star is a table of 1,000,000 rows where up to a quarter of them
have a formula of their own: 250,000 distinct formulas. Read once each
(`examples/many.rs`, and the same list through the TypeScript reader
`.table` uses today):

| | 250,000 formulas | Against today |
| --- | --- | --- |
| Today: `table-expr-v1` TypeScript reader (Node) | 1.25 s | — |
| This core, native | 0.49 s | 2.5× faster |
| This core, WebAssembly, canonical text out | 1.37 s | about the same |
| This core, WebAssembly, tree into JavaScript | 2.24 s | 1.8× slower |

### Formulas computed inside the core

Whole bundles go in once (row ids, stored columns, formulas, relations,
Sheet views) and every formula column comes out once. It is `.table`'s
only evaluator (#710): table-core's `computeRows` and `sheetGrid` hand it
the tables (`setFormulaEngine`), and every package's tests run with it
(`--import ../../edn/js/src/node-engine.ts`). Until #710 there was also a
TypeScript evaluator, and the two were compared value for value and message
for message; what it gave is kept in `js/src/expected.json.gz`, which
`js/src/evaluate.test.ts` checks the core against: every fixture bundle,
deliberately awkward values, relations gone wrong, objects and GeoJSON,
and Sheet places down 3,000-row grids. On the 11,293 OpenFormula
conformance cases the two answered alike, every one.

What the core works out: fields' formulas, cells' own (D52, with the type
check a typed value gets), loops by iteration (D60), the clock and chance
(D55: the app gives the moment and a seed), and Sheet places (D41: `at`,
`range`, `row`, `rows`, a long running total worked down its grid rather
than by recursion), and objects and GeoJSON (passed on, compared, read
as text as JavaScript reads them, and checked as a typed value is). A
binding is always given the moment (`@workspace.sh/edn` gives the time
it's asked), so nothing is left to anyone else.

100,000 deals pointing at 2,000 companies (a row formula, a lookup through
the relation, two rollups back), everything included (columns in, results
out):

| | Today (`computeRows`) | This core |
| --- | --- | --- |
| Native (N-API, Linux) | 295 ms | 215 ms |
| WebAssembly (Node) | 273 ms | 214 ms |

Inside the core it's about 80 ms natively; the rest is getting columns in
and results out.

### Reading formulas

- **Native** (Linux, macOS, iOS and Android) is faster
  than today. Not yet measured on a phone's ARM chip.
- **WebAssembly** is at parity for text, slower when whole trees cross into
  JavaScript. Evaluating inside the core (text in, results out) is meant to
  remove that crossing; until then the web keeps today's reader.
- **Size:** WebAssembly 539 KB, 198 KB gzipped (speed build, 25 Oct 2026,
  with the workbook and Sheet places; 268 KB and 99 KB when it only read
  EDN). The arbitrary-precision numbers are about 68 KB of it, and
  recoverable.
- **Large single inputs** (9.7 MB, 100,000 maps): natively under a second,
  through WebAssembly about 3.8 s. Not profiled yet.
