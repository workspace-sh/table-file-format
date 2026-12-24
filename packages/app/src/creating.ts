// Making things: a new view, a new table in a bundle (as a new sheet goes
// into a workbook, D37), a new `.table` file. What each app does after the
// name is asked for; how it asks is the app's own.

import { newBundle, newTable, newViewId } from "@workspace.sh/table-core";
import { columnToAdd, FIRST_VIEW_NAME, LAYOUT_LABELS, layoutPatch } from "@workspace.sh/table-ui/shared";
import type { BundleMeta, ParsedTable, View, ViewLayout } from "@workspace.sh/table-core";

import { bundleTables, fromBundle } from "./bundles.ts";
import { tableKeyFor } from "./tableKey.ts";

/** The app's tables and manifests with something made, and where to show it. */
export interface Made {
  tables: Record<string, ParsedTable>;
  bundles: Record<string, BundleMeta>;
  /** The new table's `bundle/table` key. */
  key: string;
  /** Its first view. */
  viewId: string;
}

/** A new view: a plain table of everything, for its settings to make into what's wanted. `id`: the app's, else a new one. */
export function newView(id: string = newViewId()): View {
  return { id, name: NEW_VIEW_NAME, layout: "table" };
}

/** What a view is called until someone names it. */
export const NEW_VIEW_NAME = "New view";

/**
 * A view's changes, with a name for one nobody has named as it becomes something
 * else. A form takes the table's, being the heading its answerers read; a new
 * table's one view made a calendar or a board, say, takes the layout's, not "All".
 */
export function namedForLayout(view: View, table: ParsedTable, tableName: string, patch: Partial<View>): Partial<View> {
  if (patch.layout === undefined || patch.layout === view.layout || patch.name !== undefined) return patch;
  // A new table's one view, still called what it was made with, is as unnamed as a new view.
  const first = view.name === FIRST_VIEW_NAME && table.views.length === 1;
  if (patch.layout === "form") return first || view.name === NEW_VIEW_NAME ? { ...patch, name: table.meta?.title ?? tableName } : patch;
  if (first) return { ...patch, name: LAYOUT_LABELS[patch.layout] };
  return patch;
}

/** A new table titled `title` in `bundle`, named from the title, last in the bundle's order. */
export function withNewTable(
  tables: Record<string, ParsedTable>,
  bundles: Record<string, BundleMeta>,
  bundle: string,
  title: string,
  now?: Date,
): Made {
  const name = tableKeyFor(title, Object.keys(bundleTables(tables, bundle)));
  const made = newTable(title, `${bundle}.table/tables/${name}`, now);
  const meta = bundles[bundle] ?? {};
  const order = meta.tables ?? Object.keys(bundleTables(tables, bundle));
  return {
    tables: { ...tables, [`${bundle}/${name}`]: made },
    bundles: { ...bundles, [bundle]: { ...meta, tables: [...order, name] } },
    key: `${bundle}/${name}`,
    viewId: made.views[0]!.id,
  };
}

/** A new `.table` file titled `title`: a bundle holding one new table of the same name. */
export function withNewFile(
  tables: Record<string, ParsedTable>,
  bundles: Record<string, BundleMeta>,
  title: string,
  now?: Date,
  /** Names already used where it will be kept (folders on disk the app doesn't hold): its key is unlike these too. */
  taken: readonly string[] = [],
): Made {
  const key = tableKeyFor(title, [...Object.keys(bundles), ...taken]);
  const name = tableKeyFor(title, []);
  const made = newBundle(title, `${key}.table`, name, now);
  return {
    tables: { ...tables, ...fromBundle(key, made) },
    bundles: { ...bundles, [key]: made.meta },
    key: `${key}/${name}`,
    viewId: made.tables[name]!.views[0]!.id,
  };
}

/** What's being made: a table in a bundle, or a `.table` file. */
export type Making =
  | { kind: "table"; bundle: string }
  /** `taken`: names already used where the file will be kept, which the app doesn't hold (other `.table` folders on disk). */
  | { kind: "file"; taken?: string[] };

/** Asking for the new thing's name: each app shows it its own way. */
export interface NamePrompt {
  heading: string;
  /** The button that makes it. */
  action: string;
  /** The name field's placeholder. */
  placeholder: string;
  /** What's in the field to start with: the note being edited (D57). Absent: empty. */
  value?: string;
}

export function namePrompt(making: Making, bundles: Record<string, BundleMeta>): NamePrompt {
  return {
    heading:
      making.kind === "table" ? `New table in ${bundles[making.bundle]?.title ?? making.bundle}` : "New .table file",
    action: "Create",
    placeholder: "Name",
  };
}

/**
 * Making it with the name given: trimmed, and nothing made when it's empty
 * or the prompt was cancelled (null). What's made shows at once, its first
 * view, with the search cleared and no page open.
 */
export function creating(
  tables: Record<string, ParsedTable>,
  bundles: Record<string, BundleMeta>,
  making: Making,
  name: string | null | undefined,
  now?: Date,
): (Made & { search: ""; openBody: null }) | null {
  const title = name?.trim();
  if (!title) return null;
  const made =
    making.kind === "table" ? withNewTable(tables, bundles, making.bundle, title, now) : withNewFile(tables, bundles, title, now, making.taken);
  return { ...made, search: "", openBody: null };
}

/**
 * A new, empty table as a layout has it: its one title column, the column the
 * layout needs, and its one view. Made from the title column each time, so
 * trying a calendar and then a board leaves no Date behind.
 */
export function startedAs(layout: ViewLayout, table: ParsedTable, tableName: string): ParsedTable {
  const schema = { ...table.schema, fields: table.schema.fields.slice(0, 1) };
  const view: View = { id: table.views[0]!.id, name: FIRST_VIEW_NAME, layout: "table" };
  if (layout === "table") return { ...table, schema, views: [view] };
  const adds = columnToAdd(layout, view, schema);
  const patch = namedForLayout(view, { ...table, schema, views: [view] }, tableName, layoutPatch(view, schema, layout));
  return { ...table, schema: adds ? { ...schema, fields: [...schema.fields, adds] } : schema, views: [{ ...view, ...patch }] };
}

/** The layout a table was started as, while nothing else has been done with it; null once something has. */
export function startOf(table: ParsedTable, tableName: string): ViewLayout | null {
  const [view] = table.views;
  const [first] = table.schema.fields;
  if (!view || table.views.length !== 1 || table.rows.length > 0 || table.indexed || first?.name !== "title") return null;
  // A column's id is its own; everything else is as starting made it.
  const said = (t: ParsedTable) => JSON.stringify([t.schema.fields.map(({ id: _id, ...f }) => f), Object.entries(t.views[0]!).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))]);
  return said(startedAs(view.layout, table, tableName)) === said(table) ? view.layout : null;
}
