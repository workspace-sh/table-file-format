# JSON Schema conformance cases

Cases for the JSON Schemas of a `.table`'s files ([`schema/`](../../schema/)) and of its rows (`rowJsonSchema()` in `@workspace.sh/table-core`). SPEC section 9, "JSON Schema", says what the schemas cover and what they leave to a validator.

| File | Checked against | What it holds |
| --- | --- | --- |
| `schema.json.cases.json` | `schema/schema.schema.json` | Field types, ids, constraints, choices, annotations, display, computed fields, keys |
| `views.json.cases.json` | `schema/views.schema.json` | Layouts, filters, sorts, grouping, widths and heights, Sheet views, colour rules, layout-specific fields |
| `meta.json.cases.json` | `schema/meta.schema.json` | A bundle's manifest and a table's own `meta.json`, `source`, `iteration`, Data Package's keys |
| `rows.cases.json` | the schema each table's `schema.json` makes | Each type's encoding, empty values, constraints, choices and multi-select, relations, computed fields |

Each case has a `description`, the `rule` of the spec that decides it (as `SPEC 2, Field constraints`), whether it is `valid`, and the document: `data`, or for rows, a `row` of the table whose `schema` the group gives. An implementation passes when it agrees with every case's `valid`.

`packages/core/src/jsonSchemas.test.ts` runs them with Ajv (strict, union types allowed), runs every example table against the schemas, and checks that the reference validator agrees with every rows case. The engine asks each value the same schema's keywords with its own code, and `edn/crates/table/src/values.rs` runs the rows cases there too: Ajv and the engine agree with every case.

The patterns' cases are read as ECMA-262 with the `u` flag, as Ajv and the engine read them: the character classes (`.`, `\d`, `\s`, `\w`, their negations, in a class and out of one), word boundaries, escapes, surrogate pairs and characters past U+FFFF, groups, alternatives and repeats, and lengths counted in characters. A pattern the engine can't read exactly so (a lookaround, a backreference, `\p{…}`) has no case here: the engine says its field's pattern isn't checked.
