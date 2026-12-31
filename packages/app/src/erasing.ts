// Erasing a row, or one field of it, from the tables an app holds (SPEC
// section 15): from the table, and from everything the app could bring it
// back from. No undo, redo, toast or half-made edit has it afterwards.

import { Erased, erasures, withoutErased, type Erasure, type ParsedTable } from "@workspace.sh/table-core";

import type { AppState, UndoStep } from "./appState.ts";
import { withoutErasedEdits } from "./editLog.ts";
import type { IndexEdit } from "./indexed.ts";

/** Whether a table is as another was, but for objects made again: nothing between them to undo. */
function sameTable(a: ParsedTable, b: ParsedTable): boolean {
  const list = (x: readonly unknown[] | undefined, y: readonly unknown[] | undefined) => (x?.length ?? 0) === (y?.length ?? 0) && (x ?? []).every((v, i) => v === y![i]);
  const pages = Object.keys(a.bodies ?? {});
  return (
    a.schema === b.schema &&
    a.meta === b.meta &&
    a.views === b.views &&
    list(a.rows, b.rows) &&
    list(a.cells, b.cells) &&
    list(a.heldEntries, b.heldEntries) &&
    list(a.agreed, b.agreed) &&
    list(a.answers, b.answers) &&
    pages.length === Object.keys(b.bodies ?? {}).length &&
    pages.every((id) => a.bodies![id] === b.bodies?.[id])
  );
}

/** An edit to a row kept in the index, without what was erased; null when nothing of it is left. */
export function indexEditWithout(erased: Erased, edit: IndexEdit): IndexEdit | null {
  if (!erased.has(edit.rowId)) return edit;
  if (erased.rows.has(edit.rowId)) return null;
  if (edit.kind === "cell" || edit.kind === "formula" || edit.kind === "note") return erased.stands(edit.rowId, edit.field, undefined) ? edit : null;
  if (edit.kind !== "restore") return edit;
  const cells = edit.cells?.filter((c) => erased.cell(c) !== null);
  const { cells: _, ...rest } = edit;
  return { ...rest, row: erased.row(edit.row)!, ...(cells && cells.length > 0 ? { cells } : {}) };
}

/** A step to undo or redo, without what was erased from table `key`; null when there's nothing left of it. `on`: the table the step is kept for. */
function stepWithout(step: UndoStep, on: string, key: string, erased: Erased, all: readonly Erasure[]): UndoStep | null {
  if ("rows" in step) {
    if (on !== key) return step;
    const { back, forth, page } = step.rows;
    const forthLeft = indexEditWithout(erased, forth);
    const backLeft = back && indexEditWithout(erased, back);
    if (!forthLeft || (back && !backLeft)) return null;
    return { ...step, rows: { ...step.rows, forth: forthLeft, back: backLeft, ...(page !== undefined ? { page } : {}) } };
  }
  const table = on === key ? withoutErased(step.table, all) : step.table;
  const others = step.others?.[key] ? { ...step.others, [key]: withoutErased(step.others[key]!, all) } : step.others;
  return table === step.table && others === step.others ? step : { ...step, table, ...(others ? { others } : {}) };
}

/** Steps without what was erased. One that would change nothing any more goes: `now` is the table as the first of them finds it. */
function stepsWithout(steps: readonly UndoStep[], on: string, key: string, erased: Erased, all: readonly Erasure[], now: ParsedTable | undefined): UndoStep[] {
  const out: UndoStep[] = [];
  // Newest first: each is what the table was before the one after it.
  let after = now;
  for (const was of [...steps].reverse()) {
    const step = stepWithout(was, on, key, erased, all);
    if (!step) continue;
    if (!("rows" in step)) {
      if (on === key && after && !step.others && !step.gone && !after.indexed && sameTable(step.table, after)) continue;
      after = step.table;
    }
    out.push(step);
  }
  return out.reverse();
}

/**
 * The app without what `more` says was erased from table `key`, which it then
 * says too, to be written: writing it takes it out of the table's files.
 * `indexTold`: its index is told of it some other way (AppState.indexNews).
 */
export function withErased(state: AppState, key: string, more: readonly Erasure[], indexTold = false): AppState {
  const was = state.tables[key];
  if (!was || was.loading) return state;
  const all = erasures(was.erased, more);
  const erased = new Erased(all, was.schema);
  const table = withoutErased(was, all);
  const undo: AppState["undo"] = {};
  for (const [on, stack] of Object.entries(state.undo)) {
    const now = on === key ? table : state.tables[on];
    undo[on] = { past: stepsWithout(stack.past, on, key, erased, all, now), future: stepsWithout(stack.future, on, key, erased, all, now) };
  }
  // What the index holds of it goes as an edit does, with nothing kept to undo it.
  const waiting = state.indexWork.flatMap((w) => {
    const left = w.key === key ? indexEditWithout(erased, w) : w;
    return left ? [{ ...w, ...left }] : [];
  });
  const byId = new Map(was.schema.fields.map((f) => [f.id, f.name]));
  const fromIndex: IndexEdit[] = !was.indexed || indexTold
    ? []
    : more.flatMap((e): IndexEdit[] => {
        if (e.field === undefined) return [{ kind: "remove", rowId: e.row }];
        const field = byId.get(e.field);
        return field === undefined ? [] : [{ kind: "formula", rowId: e.row, field, expr: null }, { kind: "note", rowId: e.row, field, note: "" }, { kind: "cell", rowId: e.row, field, value: undefined }];
      });
  let n = state.indexWork.at(-1)?.n ?? 0;
  const gone = (row: string | undefined, field?: string) => row !== undefined && (erased.rows.has(row) || (field !== undefined && !erased.stands(row, field, undefined)));
  const departed = state.departed?.key === key ? { ...state.departed, rows: state.departed.rows.filter((r) => !gone(r.rowId, r.field)) } : state.departed;
  const asksOfIt = state.asking && "key" in state.asking.on && state.asking.on.key === key && "rowId" in state.asking.on && gone(state.asking.on.rowId, "field" in state.asking.on ? state.asking.on.field : undefined);
  const bundle = key.slice(0, key.indexOf("/"));
  return {
    ...state,
    tables: { ...state.tables, [key]: table },
    ...(state.onDisk[key] ? { onDisk: { ...state.onDisk, [key]: withoutErased(state.onDisk[key]!, all) } } : {}),
    undo,
    indexWork: [...waiting, ...fromIndex.map((edit) => ({ ...edit, n: ++n, key }))],
    editLog: withoutErasedEdits(state.editLog, key, table),
    departed: departed && departed.rows.length === 0 ? null : departed,
    ...(asksOfIt ? { asking: null } : {}),
    ...(state.fresh?.key === key && gone(state.fresh.rowId) ? { fresh: undefined } : {}),
    ...(state.active === key && gone(state.place.rowId) ? { place: {} } : {}),
    dirty: state.dirty.includes(bundle) ? state.dirty : [...state.dirty, bundle],
  };
}
