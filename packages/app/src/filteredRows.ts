// The rows a view's filter hides: what to say of them, and the way past the
// filter and back, in the same words wherever a table is drawn.

import type { AppAction, AppState, Derived } from "./appState.ts";

export interface FilteredRows {
  /** "5 of 17 rows · Filtered by Status", or "All 17 rows". */
  text: string;
  /** What `toggle` does: "Show All", or "Filter Again". */
  action: string;
  showingAll: boolean;
  toggle: () => void;
}

/**
 * While the view on screen has a filter that hides rows. This viewer's own, until they put it back: the view is as
 * it was for everyone. Absent while searching, and where nothing is hidden.
 */
export function filteredRows(state: Pick<AppState, "search">, derived: Derived, dispatch: (action: AppAction) => void): FilteredRows | undefined {
  if ((derived.view.filter?.length ?? 0) === 0 || state.search.trim()) return undefined;
  const { shown, total, count } = derived.summary;
  if (derived.arrangement?.filter === null) {
    return { text: `All ${total.toLocaleString(derived.locale)} rows`, action: "Filter Again", showingAll: true, toggle: () => dispatch({ type: "showAllRows", on: false }) };
  }
  return shown < total ? { text: count, action: "Show All", showingAll: false, toggle: () => dispatch({ type: "showAllRows", on: true }) } : undefined;
}
