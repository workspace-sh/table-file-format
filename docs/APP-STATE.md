# App state: one reducer for every demo app

The web demo, the macOS app and the Linux app each hold the same state and
wire it to table-app the same way: about 1,000 lines of `App.tsx` each,
most of it `useState` setters around pure table-app calls. This page is
the shape that state takes once, in table-app, so each app keeps only
what's its own: how it draws, where it stores things, and how it asks
questions.

All three apps are React (react-strict-dom on the web and the Mac, GTKX
on Linux), so a React binding can be shared too. But the core is a pure
reducer, testable without any renderer, as the rest of table-app is.

## What moves

**Into the reducer (`tableApp(state, action)`)**: the state every app
holds, and the rules that already live in table-app, applied in one place:

| State | Today | Rules applied |
|---|---|---|
| `tables`, `bundles` | three copies | `onTable`, the `with*` edits, `creating`, `openArchive`, `afterReset` |
| `active`, `viewIds` | three copies | `firstTableKey`, `firstViews`, `applyTarget`, `leaving` |
| `openPage` (row whose page is open) | three copies | `deleteRow`, `applyTarget.openBody` |
| `opened` (bundle → where it came from on disk) | Mac (`useFolders`), Linux (`paths`) | reset keeps these; the breadcrumb names them; attachments come from disk |
| `shownFile`, `openedDirs` (the Files side is `sidebar.files`) | three copies | `withFileUnfolded`, `withFileToggled` |
| `sidebar` (prefs) | three copies | `sidebarPrefs` |
| `history` | Mac, Linux | `visited`, `goBack`, `goForward` |
| `arrangements` | three copies | `arrange`, `reset`, `savingForEveryone`, `forViews` |
| `display` | three copies | `withDisplayChoice` |
| `search`, `settingsOpen` | three copies, with `leaving` | cleared or closed by `leaving` |
| `dirty` (bundles to write) | Linux (ref), web and Mac (effects) | every edit marks its bundle |
| `asking`, `telling` | three copies, each its own way | `deletingTable`, `resetPrompt`, `namePrompt`; `importSkippedText`, `openFailedText`, `exportFailedText` |

**Out of it**, staying in each app:
- **Drawing**: views, dialogs and the sidebar are table-ui and table-gtk.
- **Showing questions and messages**: the reducer holds the pending question (`asking`: a `Confirm` or a `NamePrompt`) and any one-way message (`telling`) as data. Each app shows them its own way (`window.confirm`, an `Alert`, an `AdwAlertDialog`) and dispatches `answer` or `told`.
- **Storing and writing**: where prefs, arrangements and display settings are kept (browser storage, the Mac's native store, `settings.json`), and how dirty bundles are written (the web's saved tables, the Mac's store and folders, Linux's `saveBundle`). `opened` locations are opaque to the reducer; the adapter uses them.
- **Choosing files**: file pickers, and reading or writing bytes on disk. What's read comes back as `opened`.
- **Window-size policy**: the narrow layout (the web's drawer, the Mac's collapse when narrow). `toggleSidebar` is the app's to route: a narrow Mac flips its own shown-while-narrow flag instead of dispatching it.

## Shape

```ts
// packages/app/src/appState.ts — pure, no React.
export interface AppState {
  tables: Record<string, ParsedTable>;
  bundles: Record<string, BundleMeta>;
  active: string;                     // table key on screen
  viewIds: Record<string, string>;    // each table's view
  openPage: string | null;            // row id, in `active`
  opened: Record<string, string>;     // bundle → its folder on disk; opaque here
  shownFile: ShownFile | null;        // the Files side is sidebar.files
  openedDirs: Record<string, boolean>;
  sidebar: SidebarPrefs;
  history: History;
  arrangements: Arrangements;
  display: DisplaySettings;
  search: string;
  settingsOpen: boolean;
  asking: Asking | null;              // a Confirm or NamePrompt, and what answering does
  telling: { heading: string; body?: string } | null;  // a message the app is to show
  dirty: string[];                    // bundle keys to write
  undo: Record<string, { past: UndoStep[]; future: UndoStep[] }>;  // per table: what it was before each edit
  editLog: EditLogState;                 // edits not yet written to each table's history.ndjson (only when the app writes history)
}

export type AppAction =
  // Where you are
  | { type: "showTable"; key: string }
  | { type: "showView"; key: string; viewId: string }
  | { type: "follow"; target: AddressTarget }           // relation, address
  | { type: "back" } | { type: "forward" }
  | { type: "openPage"; rowId: string | null }
  | { type: "search"; text: string } | { type: "settings"; open: boolean }
  // Edits: ViewProps' callbacks, one to one, as data (undo and sync can replay them)
  | { type: "updateRow"; rowId: string; field: string; value: unknown }
  | { type: "addRow"; id: string }                      // the adapter's newId
  | { type: "insertRow"; anchor: string; where: "above" | "below"; id: string }
  | { type: "deleteRow"; rowId: string }                // and its page closes
  | { type: "updateBody"; rowId: string; content: string }
  | { type: "updateField"; name: string; patch: Partial<Field> }
  | { type: "addField"; field: Field } | { type: "moveField"; name: string; delta: -1 | 1 }
  | { type: "addChoice"; name: string; value: string }
  | { type: "updateView"; patch: Partial<View> }        // says so when a sheet formulas read goes
  | { type: "addView" } | { type: "deleteView" }        // addView opens its settings; deleteView shows the next view
  | { type: "undo" } | { type: "redo" }                 // the table on screen, back a step and forward again
  // This viewer's own
  | { type: "arrange"; patch: Partial<View> } | { type: "saveForEveryone" } | { type: "resetArrangement" }
  | { type: "display"; choice: DisplayChoice }
  | { type: "setFilesSide"; files: boolean } | { type: "toggleFile"; bundle: string }
  | { type: "setSidebarCollapsed"; collapsed: boolean }
  | { type: "showFile"; file: ShownFile | null } | { type: "toggleDir"; id: string; open: boolean }
  // Files, and questions
  | { type: "create"; making: Making; name?: string }   // a table: made at once as "Table 3"; a file asks for its name
  | { type: "nameTable"; key: string; title: string; done?: true }  // typed over a new table's name
  | { type: "opened"; library: Library; skipped?: string[] }  // a folder or archive, read by the app
  | { type: "reset"; fresh: Library }                   // asks first; `fresh`: the examples, read by the app
  | { type: "answer"; response: string; text?: string } // a Confirm's response id, or a NamePrompt's text
  | { type: "tell"; message: { heading: string; body?: string } } | { type: "told" }
  | { type: "written"; bundles: string[] };             // dirty bundles saved

export function tableApp(state: AppState, action: AppAction): AppState;
export function initialAppState(input: { tables; bundles; opened?; stored: StoredPrefs; start?: Address }): AppState;
```

Pass `start` only for a link or address being followed (Linux's `--open`, the web's address on load), not to choose the default table. It lands as a followed link does, on the Tables side, so a bare launch that passes it loses a remembered Files side. The first table is `firstTableKey`'s, as it is with no `start`. The web passes its address on every load, since a reload keeps it, so it keeps the remembered side itself.

Five rules live in the reducer, not in the apps:
- **Leaving a view.** After every action, if `active` or its view changed (`leaving`), `search` clears and `settingsOpen` closes. That includes `reset` and `opened`, which change `active`, as the apps do today. `addView` is the one exception: it opens the new view's settings.
- **Recording history.** After every action, the view on screen is passed to `visited`, and `back` and `forward` skip dead entries (`addressLive`). The apps stop recording views themselves.
- **Unfolding the file on screen.** When `active` changes, its file unfolds (`withFileUnfolded`).
- **Questions.** An action that needs one first sets `asking`, and the actual change waits for `answer`: deleting a whole table, closing a file, resetting (`resetPrompt`, keeping `opened` bundles), and naming a new file (`namePrompt`, then `creating` with the answer's text). The rules each edit already has apply here too: `insertRow` only where `canInsertAt`, and every edit marks its bundle `dirty`.
- **Nothing asked where Undo brings it back (D76).** Deleting a row, a field, a view, a choice, a held answer or a page, and turning off a sheet that formulas read, happen at once. `deleted` holds what the toast says of the last one ("Deleted “Ada”", "1 formula now shows #REF!") while it is the last edit to the table on screen, and `undoToast(state)` gives an app the one toast to draw, this or the rows an edit took out of the view (`departed`): its words, how long it stays, and the action its Undo sends. `useUndoToast` runs its time.
- **A new table is named where it is.** `create` makes it at once under the next number (`nextTableName`), and `naming` is its key until it has something in it or is left: the apps draw `TableNaming` over the table meanwhile, a field whose text takes the name's place, with the keyboard in it already where that covers nothing (not on a phone). What's typed is the table's title; its key, which addresses and relations use, stays `table-3`.
- **Undo.** Every edit to a table's rows, pages, fields or views keeps the table as it was, per table, newest last: 100 steps, fewer for a long table (20 at 100,000 rows). `undo` puts the last one back on the table on screen and marks its bundle `dirty`; `redo` makes the edit again; a new edit empties what redo had. Where you are (the view, the selection, the search, the page open, this viewer's arrangement) isn't an edit and doesn't go back. Saves of one page while it's typed in are one step, ended when another page opens. `derive` gives `canUndo` and `canRedo`, and the `undo` and `redo` commands (Edit, ⌘Z and ⇧⌘Z) are enabled from them; both are false on the Files side. Each step has a name for what the edit was ("Edit Title" by the field's title, or by its key written as a name where it has none (`close_date` is "Close Date"), "Add Row", "Delete Row", "Edit Page", "Delete Page", "Add Field", "Rename Field", "Change Field", "Move Field", "Delete Field", "Add Choice", "Remove Choice", "Rename View", "Change View", "Add View", "Delete View", "Save View for Everyone"): `derive` gives `undoName` and `redoName`, and the commands' labels read "Undo Delete Row" and "Redo Delete Row", or plain "Undo" and "Redo" with nothing to act on. A text field with the keyboard keeps those keys for its own text. A table held in the index (LARGE-TABLES.md) has its rows there, so a step for one of its rows is the edit that undoes it, which the app hears from the index once the edit is made (`indexed`'s `back`) and undo queues as any edit is; until it's heard, undo waits. A row removed goes back where it was, with its page. An edit to its fields is a step too: the step keeps the fields and views as they were, not the rows, and undo or redo changes the index from one to the other where it is. Fields that an undo or redo brings back are named in the table's `indexed.restore`, so the index shows the values it kept hidden since they went, and the app writes them to the file again (#562). The next edit to the fields clears it. A change made elsewhere (`changesApplied`) is taken into the steps as they're used, so undoing what was done here keeps it; a step that changed other tables too is let go, with those before it. In a table held in the index a step for a row stands unless that row was changed elsewhere, and all of them go when its fields were. Steps aren't kept past the session, and go when the table is opened again, reset, or read again from disk.
- **Edit history.** For an app that writes `history.ndjson` (SPEC section 14; `AppStart.writesHistory`), `editLog.pending` holds each table's edits not yet written, oldest first, as table-core's edit-log says them: a `set` for a cell, an `insert` for a row added, a `delete` for one removed (with the whole row), a `page` for a row's page. `useTableApp` appends them through the app's `appendHistory` (a moment after the edit, as the bundles are written, and before the app closes with `flush`) and dispatches `editsWritten` with how many; an app that gives no `appendHistory` writes none. Undo and redo are edits too: each is a new event, never the earlier one taken away. A page being typed in is one event for the whole stretch, said when the page is closed, another opens, another table shows, or `pagesSettled` is dispatched (`useTableApp` does after a minute without typing, and `flush` does before the app closes); a stretch that ends as it began says nothing. A row deleted with a page says the row and the page. Not recorded: changes to fields and views, and what a field's change does to the rows (a field deleted, a choice removed), or its undo; files opened, read again or reset. Rows held in the index aren't in the state to compare, so their cell and row edits are said when the app has made them in the index (`indexed`), from each edit and the one that undoes it (`back`, which holds what the index had); an edit that changed nothing says nothing. Their pages are said as any table's. An app that doesn't write history keeps nothing.

**Selectors** (pure): `derive(state, { platform, locale })` returns (with the platform's locale for `viewerLocale`, the direction and `viewerOrder`) what the drawing needs: `table`, `view`, the shown view (`showView`, with this viewer's arrangement and search), `viewSummary`, `tableBreadcrumb`, the sidebar entries (`sidebarTree` flattened, or `filesTree`), `appCommands` with their enabled state, the mode (from `sidebar.files`), and a `ViewProps`-shaped set of callbacks for the view on screen, each dispatching its named action.

**React binding**: `@workspace.sh/table-app/react` exports `useTableApp(init, adapter, locale?)`. It wraps `useReducer` and runs the effects every app wrote. The adapter is `{ store, write(bundles, tables, metas), delayMs }`. The hook:
- saves `sidebar`, `arrangements` (of views that still exist) and `display` through `adapter.store`, a `KeyValueStore`;
- calls `adapter.write` with the dirty bundles `delayMs` after the last edit, then dispatches `written` with the tables written. A rejection leaves them dirty and shows as `saving`'s failure. `false` means the app held the write back (Linux's reset), and leaves them dirty too.
- returns `{ state, dispatch, display, saving }`, where `display` is the display settings with the direction the viewer's language reads.

Each app still calls `derive` itself, since its options (attachments, file names) depend on its own state. The write scheduling is `scheduleWrite`, a plain function tested without a renderer.

React becomes a peer dependency of that subpath only. The core stays renderer-free and React-free.

## How we get there

Each step lands on develop working, and the web stays pixel-identical at every step.

1. **The reducer and selectors, in table-app, with no app changes.** Tests go action by action, especially the four rules above.
2. **Linux adopts it.** Its `App.tsx` has the fewest special cases and the strictest tests (80, each mutation-checked), so it proves the reducer against a real app and shows whether GTKX needs anything different. The Linux tests must pass unchanged.
3. **The web adopts it, then the Mac.** Each app keeps its own drawing and question handling.
4. **`useTableApp`**, once three apps share the same effects, rather than guessing them up front.

**Not in scope**: the web's hash sync, the URL scheme, and multi-window. These can build on the reducer later.
