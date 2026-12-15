# Permissions

Who can read or write a `.table`, and what the format carries for it.

The `.table` format names no host app and carries no access list. A reader
of a table either has a value or it doesn't. An app that shares tables
between people decides who gets which values, and enforces it.

Workspace is one such app. Its rules are specified in the
[Workspace Protocol](https://github.com/workspace-sh/workspace-protocol):

- [`roles-and-sharing.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md):
  roles, levels, tables, members, groups and embeds.
- [`permissions-model.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/permissions-model.md):
  keys, how they are delivered, and how access is taken back.
- [`join-by-link.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/join-by-link.md):
  how a person joins.

This document says what those rules mean for a table, and which keys a
table's files carry for them. How the rules are enforced is the protocol's,
and it is not repeated here. Where the two differ, the protocol is right and
this document is out of date.

## Status

| | Specified | Built |
|---|---|---|
| Roles on a whole workspace | Yes | Yes, in Workspace |
| Sharing a folder or a file with a person | Yes | See the protocol |
| Column tiers (`x-tier`) | Yes | No |
| Row audiences | Yes | No |
| Cell keys (row audience and column tier together) | Yes | No |
| Who edits a column, narrower than who reads it | Yes | No |
| Person fields (`"x-workspace": "member"`) and "Me" | Yes | No |
| Groups | Yes | No |
| Form answers sealed to their readers | Yes | No |
| Embeds that show only what the reader can see | Yes | No |
| A view's `audience` (SPEC section 4) | Yes | Yes. Presentation only, not a permission |

Today a person who can read a table in Workspace can read all of it.

---

## Roles

Workspace's roles follow Google Drive's shared drives. Its Manager, Content
manager and Viewer are Manager, Collaborator and Viewer here.

| Role | In apps | With a table they hold |
|---|---|---|
| **Owner** | Owner | Reads and edits every row and column. One per workspace. |
| **Admin** | Admin | Reads and edits every row and column. Manages everyone but the Owner. |
| **Manager** | Manager | Edits what it is given, shares it and makes links for it. Also manages people and settings. Holds only the keys it is given. |
| **Collaborator** (code name `editor`) | Can edit | Edits what it is given, shares it with existing members and makes links for it. |
| **Viewer** (code name `viewer`) | Can view | Reads what it is given. |

- A role can be given on the whole workspace, a folder, or one file. A `.table`
  folder is one file. A role on a folder covers everything in it.
- A grant only adds. A person's access to a table is the highest role any of
  their grants gives on it or on a folder above it.
- A person shares only what they hold, at their role or below.
- Inside a table, rows and columns narrow what a role reaches (below). They
  never widen it.

These replace the per-file `read`, `edit` and `admin` roles an earlier version
of this document described. The full rules are in
[`roles-and-sharing.md` § Roles](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md#roles)
and § Levels.

Roles live in the workspace, not in the table. A table's files say nothing
about who holds it.

---

## Rows and columns

Whether a person can see a cell is whether they can see its row and its
column. This follows Airtable and Coda.

### Columns: tiers

A field can name a tier with the `x-tier` extension key in `schema.json`:

```json
{
  "fields": [
    { "name": "name",   "type": "string" },
    { "name": "team",   "type": "string" },
    { "name": "notes",  "type": "string", "x-tier": 1, "format": "markdown" },
    { "name": "salary", "type": "number", "x-tier": 2 }
  ]
}
```

- A field without `x-tier` is readable by everyone who can read the table.
- A field with one is sealed with that tier's key. Only people given the
  tier can read it.
- Everyone who can read a column sees the same values in it. A tier limits
  who has access. It is not a per-person view of the data (see
  [PRIOR-ART](PRIOR-ART.md), "no private layer").
- `schema.json` itself is not sealed, so every reader knows which columns
  exist. A column whose name is itself sensitive can be hidden too: the
  protocol's hidden schema entries (`x-hiddenFields`), in
  [`workspace-format.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/format/workspace-format.md#hidden-schema-entries--protecting-field-names).

### Rows: audiences

Each row has an audience:

- **Everyone** who can read the table. This is the default.
- **The people in a person field** of the row, such as "Owner" or
  "Assignee" (see [Person fields](#person-fields)).
- **A group** (see [Groups](#groups)).

A row's values are sealed with its audience's key.

A table can let someone add rows while seeing only the rows they added, or
their group's. The new row's audience is the adder's group, plus whoever the
table names as its own readers. They edit only the rows they can see.

The format key a table uses to name its rows' audience is not specified yet.
It will be an `x-` extension key, like the others here.

### Cells

A cell whose row and column are both restricted is sealed with a key derived
from both: its row audience's key and its column tier's key. It opens only
for someone who holds both.

Keys are made per audience and per tier, never per row or per cell. A table
of 10,000 rows with three audiences has three row keys.

### Editing

- A person edits a row and a column they can see, at Collaborator or above
  on the table.
- Who edits a column can be narrower than who reads it. A column can be
  editable only by the row's own person, or only by Admins.
- The format key that names a column's editors is not specified yet.

### What a person can't see is not drawn

- Rows and columns a person can't open are left out of the grid, its counts,
  its totals and its sorting.
- There are no placeholders for them. An employee who opens `Employees.table`
  sees a table of one row, in the columns they can read.
- Only a relation into another table shows a restricted link (see
  [Tables that reference tables](#tables-that-reference-tables)).

### A view is not a permission

- **A view's filter is not a permission.** A filter hides rows from a view
  and protects nothing. Only a row audience or a column tier does. Apps must
  not present a filter as access control.
- **A view's `audience` is not a permission either.** It says who an app
  offers the view to (SPEC section 4, "Audience"; DECISIONS D69). It is not a
  row audience, and it hides nothing from someone who holds the rows.
- **A view's `fields` hide nothing.** A column left out of a view is still in
  the reader's copy.

### Example: an employee directory

```
Operations/
  Employees.table   rows: the employee named in the row, and Admins
                    givenName, familyName, dateOfBirth: read by the row, edited by Admins
                    address, telephone: read and edited by the row
                    salary: Admins only (a tier)
```

```json
{
  "fields": [
    { "name": "employee",    "type": "string", "x-workspace": "member" },
    { "name": "givenName",   "type": "string" },
    { "name": "familyName",  "type": "string" },
    { "name": "dateOfBirth", "type": "date" },
    { "name": "address",     "type": "string" },
    { "name": "telephone",   "type": "string" },
    { "name": "salary",      "type": "number", "x-tier": 2 }
  ]
}
```

An Admin sees every row and column. Each employee sees one row, their own,
without the salary column. They can change their address and telephone, and
can read but not change their name and date of birth. The schema doesn't
show the row audience (`employee`) or the columns' editors, because their
keys are not specified yet.

### Bodies and attachments

- A row's body (`bodies/`, SPEC section 7) belongs to its row. It is sealed
  with the row's audience key.
- An attachment (`attachments/`, SPEC section 6) is a cell's value. It is
  sealed as its cell is.

### Tables that reference tables

Tables linked by relations (SPEC: `relation` fields and `related` formulas)
each keep their own rules.

- A relation shows a related row only as far as the reader can see that row
  and that column in its own table.
- A related row the reader can't see shows as a restricted link. It never
  shows its values, and it is never drawn as missing, so nobody mistakes it
  for a broken link.
- A `related` value or a rollup is worked out on each reader's device, over
  the rows and columns they can see. A rollup can't reveal what it
  summarises, so two people can see different totals.
- A total that must include rows some readers can't see is stored as a
  value by someone who can see them, sealed for the people it is meant for.
  How such a value is kept current is an open question.

---

## Person fields

A person field is a `string` field marked as holding members, with an
extension key:

```json
{ "name": "employee", "type": "string", "x-workspace": "member" }
```

- Its values are person IDs: the `did:key` a person's devices are bound to.
  A row keeps pointing at the same person across their devices, renames and
  role changes.
- Workspace shows each value as the member's name, from the workspace's list
  of members, and offers members to pick from.
- **"Me"** is the member whose ID is the reader's own. A view's filter can say
  "is me" (an employee's own row, "My actions"). A row audience can be "the
  people in this person field".
- **People invited but not yet joined** are listed by their invite, so a
  table can name someone before they accept. When they join, every value
  naming the invite is read as naming them.
- **People who leave** stay listed, so rows that name them still say who they
  were.
- **Outside Workspace** the values are plain text. Another tool sees
  `did:key:…` in an ordinary column, and keeps it.

The list of members comes from the workspace, not from the table
([`roles-and-sharing.md` § Members](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md#members)).

---

## Groups

A group is a named set of members, such as a team or an agency. It is kept in
the workspace, not in the table.

- A group can be a row audience, or be given a role on a workspace, folder or
  file, as a person can.
- A Manager or above changes a group. Changing a group needs reach over every
  role it holds: a group given Admin is changed only by Admins and the Owner.
- Each group has a key, delivered to its members. The key is replaced
  lazily: when someone leaves, the next member to write for the group makes a
  new key for those who remain. Nothing is written under the old key after a
  removal.

See [`roles-and-sharing.md` § Groups](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md#groups).

---

## Form answers

A form is a view (SPEC section 4, "Forms"). Its answers are rows of its
table.

- **Who reads them:** the Owner, the Admins, and any group given the table.
- **Each answer is sealed on its own**, per block, to those readers. It is
  not sealed under a shared tier key, so a person who can add an answer holds
  no key that opens another.
- **The person answering** needs only `/workspace/files/edit/add` on the
  table, which a form link gives. They can add an answer, and can't read it
  back or read any other row.
- **The member who made the form** reads its answers only through one of the
  roles above, not because they made it.

A form's `audience: "link"` says who the app offers the form to. It grants
nothing. How an entry is sealed is reserved in the SPEC and not written into
the format yet. The protocol specifies it in
[`roles-and-sharing.md` § Content keys](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md#content-keys)
("Entries sealed to their readers").

---

## Embeds

A table can be drawn inside a document (SPEC section 10, "A view drawn in
place"). An embed never gives more access than the embedded file.

- Each reader sees the embedded table as their own access to it allows: all
  of it, only the rows and columns they can see, or a placeholder that names
  the file and offers **Request access**.
- When a document is shared with people who can't see a table it embeds, the
  app says so and offers to share the table with them too.
- Publishing a snapshot of an embed to the document's readers is not in the
  first version.

---

## What the format carries

| Key | Where | What it means |
|---|---|---|
| `x-tier` | A field in `schema.json` | The column's tier. Absent: everyone who can read the table. |
| `x-hiddenFields` | `schema.json` | Columns whose names are sealed (the protocol's hidden schema entries). |
| `"x-workspace": "member"` | A `string` field | A person field. Its values are person IDs. |
| A row's audience | Not specified yet | Everyone, a person field, or a group. |
| A column's editors | Not specified yet | Who may change a column, when narrower than who reads it. |
| `audience` | A view in `views.json` | Who an app offers the view to. Not a permission. |

Every Workspace key here uses the format's extension mechanism (SPEC
section 2): its name starts with `x-`. Readers outside Workspace ignore these
keys, and writers keep them on round-trip. The format gives them no meaning
of its own.

A copy of a table holds only what its holder was given. In a workspace, the
values a person can't read are never written to their disk in plain text
([`workspace-format.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/format/workspace-format.md),
"Tier-gated content lives only in the encrypted store"). A reader must
therefore accept a schema that names a field no row has a value for.

---

## How it is enforced

Briefly, and only to say where to look:

- **Reading** is enforced by encryption. Without a key there is no
  plaintext.
- **Writing** is checked by every device when it applies the workspace's log.
  A change from someone without the role is refused everywhere.
- **Every check is local.** Nothing asks a server what a person can see.
- **Taking access back is forward-only.** What reached a device before stays
  there. Nothing new is written under a key the removed person holds.

The design is in
[`roles-and-sharing.md` § How each rule is enforced](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/roles-and-sharing.md#how-each-rule-is-enforced)
and
[`permissions-model.md`](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/permissions/permissions-model.md).

---

## Open questions

- **Format keys for a row's audience and a column's editors.** Specified in
  the protocol, not yet named in the format.
- **Bodies.** Whether a row's body can be tiered like a column. A body's file
  name carries its row's title (SPEC section 7), so how that name is written
  when the title's column is tiered is open too.
- **Published totals.** Who keeps a stored total current when the rows under
  it change, and how a reader can tell how recent it is.
- **Replication by scope.** Today a member's device receives all of a
  workspace's sealed data, so it can count rows it can't open. Sending each
  device only what it was given is needed before outside parties, such as
  agencies, are invited.
- **Merging concurrent edits to the rows files.** The protocol has decided
  last writer wins per row and per column
  ([ADR 0002](https://github.com/workspace-sh/workspace-protocol/blob/develop/docs/adr/0002-autobase-merge-strategy.md)).
  The format still leaves merging to the app (D14).
- **History.** `history.ndjson` (SPEC section 14) records cell values as
  they change. An event can't be readable by more people than the cell it
  names, and how its events are sealed is not specified yet.
