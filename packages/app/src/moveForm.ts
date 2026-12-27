// Moving a form to another table of its file (#1057): where its answers go is changed, and nothing already answered
// moves. Its questions are the new table's columns: those it has already are used, and the rest are added.

import { newFieldId, renameField, type Field, type ParsedTable, type View } from "@workspace.sh/table-core";
import { FIRST_VIEW_NAME } from "@workspace.sh/table-ui/shared";

import { bumpSchemaVersion } from "./edits.ts";
import { bundleOf, bundleTables, tableNameOf } from "./bundles.ts";
import { newView } from "./creating.ts";
import type { AppAction, AppState } from "./appState.ts";

/** The columns a form needs: what it asks, and what it writes by itself or looks at to hold an answer. */
function needed(view: View): string[] {
  const form = view.form ?? {};
  const named = [...(view.fields ?? []), form.time_field, form.consent_field, ...(form.hold ?? []).flatMap((r) => (r.filter ?? []).map((f) => f.field))];
  return [...new Set(named.filter((n): n is string => typeof n === "string"))];
}

/** Whether an answer to `a` is one `b` holds as it is, chosen from the same choices. */
function sameKind(a: Field, b: Field): boolean {
  const kind = (f: Field) => JSON.stringify([f.type, f.format ?? null, f.categories ?? f.constraints?.enum ?? null, f.relation ?? null, f.attachment === true, f.computed ?? null, f.deprecated === true]);
  return kind(a) === kind(b);
}

/**
 * Form `viewId` of table `from` (named `name`), in table `to`: both as they are then, or null when there's no such form.
 *
 * - Rows stay where they are. The view keeps its id, so its links go on working.
 * - A column `to` has of the same name and kind is the form's. One of the same name and another kind isn't: the
 *   question's column gets a name of its own there.
 * - A column every row must fill in would find fault with the rows `to` has: the form requires it instead.
 * - A table left with no view has a plain one: a table always has one.
 */
export function formMoved(from: ParsedTable, name: string, to: ParsedTable, viewId: string): { from: ParsedTable; to: ParsedTable } | null {
  const form = from.views.find((v) => v.id === viewId && v.layout === "form");
  if (!form) return null;
  // The form alone, for a column's new name to be written everywhere the form says it.
  let alone: ParsedTable = { ...from, rows: [], cells: [], views: [form] };
  const taken = new Set([...to.schema.fields, ...from.schema.fields].map((f) => f.name));
  const added: Field[] = [];
  const required: string[] = [];
  for (const wanted of needed(form)) {
    const field = from.schema.fields.find((f) => f.name === wanted);
    if (!field) continue;
    const there = to.schema.fields.find((f) => f.name === wanted);
    if (there && sameKind(field, there)) continue;
    let as = wanted;
    if (there) {
      for (let n = 2; taken.has(as); n++) as = `${wanted}_${n}`;
      taken.add(as);
      alone = renameField({ [name]: alone }, name, wanted, as)[name]!;
    }
    const { required: must, ...constraints } = field.constraints ?? {};
    if (must) required.push(as);
    const { constraints: _, ...rest } = field;
    added.push({ ...rest, id: newFieldId(), name: as, ...(Object.keys(constraints).length > 0 ? { constraints } : {}) });
  }
  let view = alone.views[0]!;
  if (required.length > 0) {
    const questions = { ...view.form?.questions };
    for (const n of required) questions[n] = { ...questions[n], required: true };
    view = { ...view, form: { ...view.form, questions } };
  }
  const left = from.views.filter((v) => v.id !== viewId);
  return {
    from: { ...from, views: left.length > 0 ? left : [{ ...newView(), name: FIRST_VIEW_NAME }] },
    to: { ...to, ...(added.length > 0 ? { schema: bumpSchemaVersion({ ...to.schema, fields: [...to.schema.fields, ...added] }) } : {}), views: [...to.views, view] },
  };
}

/** Where the form on screen saves its answers, for its settings (`answersIn`). */
export function formTables(
  state: Pick<AppState, "tables" | "active">,
  dispatch: (action: AppAction) => void,
): { table: string; tables: { value: string; label: string }[]; move: (to: string) => void; moveToNew: () => void } | undefined {
  const bundle = bundleOf(state.active);
  if (!state.tables[state.active] || state.tables[state.active]!.indexed) return undefined;
  return {
    table: state.active,
    // One whose rows are in an index can't be given columns with another's in one step.
    tables: Object.entries(bundleTables(state.tables, bundle))
      .filter(([, t]) => !t.indexed && !t.loading)
      .map(([name, t]) => ({ value: `${bundle}/${name}`, label: t.meta.title ?? tableNameOf(`${bundle}/${name}`) })),
    move: (to) => dispatch({ type: "moveForm", to }),
    moveToNew: () => dispatch({ type: "moveForm", to: null }),
  };
}
