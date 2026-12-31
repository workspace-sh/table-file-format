// A `.table` drawn inside something else, over table-ui's views (the web,
// iOS, Android and macOS): a document that links to it
// (`[Tasks](projects.table#table=tasks&view=v2&embed=1 "Caption")`). It is
// the table itself, not a picture of it: the same views an app of its own
// shows, over the same state (useEmbeddedTable), so a cell edited here is
// written to the file, goes to its history, and can be undone. It is as tall
// as what it holds up to a limit, then scrolls within itself, with the link's
// title above it. What can't be drawn says why, in the table's place.
// table-gtk's TableEmbed is the same for GTK. Each platform's frame (what
// scrolls it) and dialogs are in embedView.tsx and embedView.web.tsx.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { css, html } from "react-strict-dom";
import { formQuestionList, textDirection, type BundleChange, type ParsedTable, type View } from "@workspace.sh/table-core";
import { AskedOfViewContext, BodyEditor, DisplaySettingsProvider, KeyboardOnShow } from "@workspace.sh/table-ui";

import { keptOf } from "./answerKept.ts";
import { bundleOf } from "./bundles.ts";
import { isGone } from "./library.ts";
import type { Confirm } from "./confirm.ts";
import { EMBED_MAX_HEIGHT, EMBED_ROW_HEIGHT, embedCount, embedLeftOut, embedMoreText, embedRoom, linkedRowAddress, type EmbeddedTableFiles, type EmbedRead, type EmbedShown } from "./embed.ts";
import { useEmbeddedTable, useUntilErased, type SaveState } from "./react.ts";
import { derive } from "./appState.ts";
import type { Row } from "@workspace.sh/table-core";
import { useIndexedTables, type IndexedTablesDatabase } from "./useIndexedTables.ts";
import { LayoutView } from "./layoutView.tsx";
import { rowTitleFor } from "./edits.ts";
import { askName } from "./askName";
import { useFront } from "./useFront";
import { viewerLocale, withViewerLocale } from "./displaySettings.ts";
import { previewLinkAddress, previewLinked, previewRows, type EmbedPreviewed } from "./embedPreviewRead.ts";
import { usePreviewHandover, type Place } from "./embedHandover.ts";

export { EMBED_MAX_HEIGHT };

import type { ViewProps } from "@workspace.sh/table-ui/shared";
const ROW_HEIGHT = EMBED_ROW_HEIGHT;


export interface TableEmbedProps {
  /** What the link names, read by the host over its own files (readEmbedWith); null while it's read. */
  read: EmbedRead | null;
  /** How the host writes the file back and adds to its history (embedFilesWith over its files). */
  files: EmbeddedTableFiles;
  /** Shown above it, as its title: the link's title. */
  caption?: string;
  /**
   * The tallest the view is, in points; past it, it scrolls within itself. `Infinity` on the
   * web: no box of its own, it scrolls with the page.
   */
  maxHeight?: number;
  /** The reader's locale, for dates, numbers and which way it reads. The system's, when not given. */
  locale?: string;
  /** The table is to look at: nothing in it can be changed, and nothing is written. */
  readOnly?: boolean;
  /**
   * A linked row was chosen: its address as the file's (the `.table`'s path as it was read, the
   * table and the row: `/notes/projects.table#table=projects&row=p2`), for the host to open there.
   * Absent: a linked row goes nowhere.
   */
  onOpenLink?: (address: string) => void;
  /**
   * Changes made to the file elsewhere (another device, another view, another
   * app), applied where the table stands: nothing is drawn again, and the
   * reader's place, scroll and any cell being typed in stay. A new `n` for
   * each set, applied once. As the table view's own `incoming`.
   */
  incoming?: { changes: BundleChange[]; n: number };
  /**
   * Whether its edits are written, each time that changes: saving, saved,
   * or failed. A failed edit stays on screen and is kept, to write again:
   * `retry` tries now. The host says so, in its own way: an edit shown as
   * made that was never saved is never left unsaid.
   */
  onSaving?: (saving: SaveState, retry: () => void) => void;
  /**
   * The table opened as a document of its own: the file's address at the table and view drawn
   * (`/notes/projects.table#table=tasks&view=v2`), for the host to open there. Given, the embed
   * offers it from its title, and the ↗ beside it. Absent, or for a file read from a
   * single-file `.table` (no path), it offers nothing.
   */
  onOpen?: (address: string) => void;
  /** Ask a question (deleting a row, say) in the host's own way; `answer` gets the response's id. Each platform has a default. */
  ask?: (confirm: Confirm, answer: (response: string) => void) => void;
  /**
   * The link as written. While it's read, the embed keeps the room it will
   * take (the link's `rows=`, else the limit), so the document around it
   * doesn't move when the table arrives. Absent: no room is kept.
   */
  address?: string;
  /**
   * The host's index, for a large table (SPEC section 8): its rows are read
   * from it, never all into memory, as TableFileView reads them. The host's
   * reader then passes `readsIndex`. Absent: a large table says it can't be shown.
   */
  index?: EmbedIndex;
  /**
   * What it last drew (readEmbedPreview, useEmbedPreview), drawn while `read`
   * is null: to look at, without the rest of its table. Touched, scrolled or
   * pressed, it asks the host for the table (`onWanted`), which takes its
   * place once it has drawn, with the cell chosen in the preview chosen in it.
   */
  preview?: EmbedPreviewed | null;
  /** The table behind the preview is wanted: the host reads it and gives it as `read`. */
  onWanted?: () => void;
  /** Pictures on the web, a gallery's: the host's consent to load from a site, and its way to ask (ViewProps). */
  remoteImages?: ViewProps["remoteImages"];
}

/** How an embed reads a large table: through the host's index (TableFileView's index, or the web's worker). */
export interface EmbedIndex {
  /** A bundle's index on this device, or one on its way (the web's worker). */
  openIndexDatabase: (bundle: string) => IndexedTablesDatabase | Promise<IndexedTablesDatabase>;
  /** Its large tables' first rows by `bundle/table` key, shown while the rest is read. */
  first?: Record<string, Row[]>;
}

const noIndex = (): IndexedTablesDatabase => {
  throw new Error("this embed's host reads no index");
};

export interface EmbedFrameProps {
  limit: number;
  children: ReactNode;
  /** Touched, clicked or scrolled: for a preview, which gives way to its table. */
  onTouched?: () => void;
  /** What it holds has drawn and stopped changing size. */
  onSettled?: () => void;
}

/** What scrolls an embedded view, as tall as what it holds up to `limit`. */
export type EmbedFrame = (props: EmbedFrameProps) => ReactNode;

const NO_ROWS: Row[] = [];
const nothing = () => {};

/**
 * A table drawn from its preview: to look at until it's touched, when the
 * table behind it is asked for (`onWanted`) and takes its place. Drawn as the
 * table is, with what it offers; none of it does anything here but that.
 */
function Preview({
  previewed: { preview, path, tableName, size },
  maxHeight,
  locale,
  readOnly,
  onOpenLink,
  Frame,
  onWanted,
  onPlace,
  onTypeAhead,
  onWidest,
}: {
  previewed: EmbedPreviewed;
  maxHeight: number;
  locale: string | undefined;
  readOnly: boolean;
  onOpenLink: ((address: string) => void) | undefined;
  Frame: EmbedFrame;
  onWanted: (how?: { more?: boolean; add?: boolean }) => void;
  onPlace: (place: Place) => void;
  /** A key typed on its chosen cell: its cells have no editors, so what's typed is kept for the table (#914). */
  onTypeAhead: (key: string) => void;
  onWidest: (width: number | null) => void;
}) {
  const source = useMemo(() => previewRows(preview), [preview]);
  const related = useMemo(() => previewLinked(preview), [preview]);
  const bodies = useMemo(() => Object.fromEntries(preview.pages.map((id) => [id, ""])), [preview]);
  const display = useMemo(() => ({ ...withViewerLocale({}, locale), direction: textDirection(viewerLocale({}, locale)) }), [locale]);
  const { view } = preview;
  // As the table that takes its place is drawn (Shown): cut to the link's count, or as tall as its rows.
  const count = embedCount(size, view.layout);
  const cut = size.rest === "more" && count !== undefined;
  const left = cut ? Math.max(0, preview.count - count) : 0;
  const limit =
    !cut && size.rows !== undefined && (view.layout === "table" || view.layout === "list") ? Math.min(maxHeight, ROW_HEIGHT + size.rows * (view.rowHeight ?? ROW_HEIGHT)) : maxHeight;
  const offered = readOnly
    ? {}
    : { onTypeAhead, onAddField: nothing, onUpdateField: nothing, onAddEnumValue: nothing, onMoveField: nothing, onUpdateView: nothing, onDeleteRow: nothing, onOpenBody: nothing, ...(left > 0 ? {} : { onAddRow: () => onWanted({ add: true }) }) };
  const follow = (address: string) => {
    const link = previewLinkAddress(path, address);
    if (link) onOpenLink?.(link);
  };
  return (
    <DisplaySettingsProvider value={display}>
      <KeyboardOnShow.Provider value={false}>
        <Frame limit={limit} onTouched={onWanted}>
          <LayoutView
            layout={view.layout}
            view={view}
            // A table's rows are as many as the view shows, of which the preview holds the first.
            {...(view.layout === "table" ? { rows: NO_ROWS, source } : { rows: preview.rows })}
            {...(cut ? { cut: count } : {})}
            {...(size.width === "full" ? { fillWidth: true } : {})}
            {...(view.layout === "table" || view.layout === "board" ? { onWidest } : {})}
            schema={preview.schema}
            bodies={bodies}
            relatedTables={related}
            allRows={preview.rows}
            tableKey={tableName}
            {...offered}
            onPlace={onPlace}
            {...(onOpenLink ? { onOpenRelation: follow } : {})}
          />
        </Frame>
      </KeyboardOnShow.Provider>
      {left > 0 ? (
        <html.button style={styles.more} onClick={() => onWanted({ more: true })}>
          <html.span style={styles.moreText}>{embedMoreText(left, view.layout)}</html.span>
        </html.button>
      ) : null}
    </DisplaySettingsProvider>
  );
}


function Shown({
  shown,
  files,
  maxHeight,
  locale,
  readOnly,
  onOpenLink,
  ask,
  Frame,
  onWidest,
  index,
  more = false,
  restorePlace = null,
  add = false,
  onAdded,
  onSettled,
  remoteImages,
  incoming,
  onSaving,
}: {
  remoteImages: ViewProps["remoteImages"];
  incoming: TableEmbedProps["incoming"];
  onSaving: TableEmbedProps["onSaving"];
  index: EmbedIndex | undefined;
  /** Opened past its count from the start: its preview's "more" was pressed. */
  more?: boolean;
  /** The cell chosen in its preview, chosen here. */
  restorePlace?: { place: Place; n: number; edit?: boolean; text?: string } | null;
  /** A row was asked for in the preview this took the place of: asked of the view, once, and said (`onAdded`). */
  add?: boolean;
  onAdded?: () => void;
  onSettled?: () => void;
  shown: EmbedShown;
  files: EmbeddedTableFiles;
  maxHeight: number;
  locale: string | undefined;
  readOnly: boolean;
  onOpenLink: ((address: string) => void) | undefined;
  ask: NonNullable<TableEmbedProps["ask"]>;
  Frame: EmbedFrame;
  onWidest: (width: number | null) => void;
}) {
  // A large table's rows are in its bundle's index: written back after the rest of the bundle is.
  const saveIndexed = useRef<((tables: Record<string, ParsedTable>) => Promise<boolean>) | null>(null);
  const writing = useMemo(
    () =>
      index || files.written
        ? {
            ...files,
            write: async (...args: Parameters<EmbeddedTableFiles["write"]>) => {
              await files.write(...args);
              await saveIndexed.current?.(args[1]);
              await files.written?.(args[0], args[3]);
            },
          }
        : files,
    [files, index],
  );
  const { state, dispatch, saving, flush, front, derived: drawn, display, tableName, related, callbacks } = useEmbeddedTable(shown, writing, locale);
  useFront(front);
  // Each change of whether its edits are written, told to the host.
  const told = useRef(onSaving);
  told.current = onSaving;
  useEffect(() => {
    told.current?.(saving, () => void flush());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving]);
  const indexed = useIndexedTables({
    state,
    dispatch,
    view: drawn.shown.view,
    tell: (heading, body) => dispatch({ type: "tell", message: { heading, ...(body ? { body } : {}) } }),
    openIndexDatabase: index?.openIndexDatabase ?? noIndex,
    isGone: (bundle) => isGone(shown.library, bundle),
  });
  saveIndexed.current = indexed.save;
  // Changes made elsewhere, each set once, as it arrives: applied where the table stands.
  const appliedIncoming = useRef(incoming?.n);
  useEffect(() => {
    if (!incoming || incoming.n === appliedIncoming.current) return;
    appliedIncoming.current = incoming.n;
    dispatch({ type: "changesApplied", bundle: bundleOf(state.active), changes: incoming.changes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming?.n]);
  useEffect(() => {
    if (index?.first) indexed.hold(index.first);
    // Once: what reading the file gave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Read through the index, counts and totals are of every row in it.
  const derived = indexed.source ? derive(state, { locale, newTableIn: "none", indexedShown: { count: indexed.source.count, inView: indexed.source.inView } }) : drawn;
  // How long an answer is kept is said here too; keeping one longer is asked for in the table itself.
  const kept = useMemo(() => keptOf(derived.stored, (rowId) => dispatch({ type: "answerKept", rowId, may: false, ...(locale ? { locale } : {}) }), locale ? { locale } : {}), [derived.stored, locale, dispatch]);
  const { table, view } = derived;
  const rowsSource = indexed.source ?? indexed.reading;
  // How much to show at once: the link's own count of rows, else the limit. Cut to the
  // count (`rest=more`), only the counted rows or cards are drawn, each column's first on a
  // board, until the line beneath is pressed; from then on it is the whole view.
  const count = embedCount(shown.size, view.layout);
  const [opened, setOpened] = useState(more);
  const cut = shown.size.rest === "more" && count !== undefined && !opened;
  const allShown = derived.shown.rows;
  // Read through the index, a table or a list leaves out what is past the count of all its rows; a board isn't cut there.
  const leftOut = !cut
    ? 0
    : table.indexed
      ? indexed.source && count !== undefined && view.layout !== "board"
        ? Math.max(0, indexed.source.count - count)
        : 0
      : embedLeftOut(shown.size, derived.shown.view, allShown, table.schema);
  const rows = shown.size.rows;
  const limit =
    !cut && rows !== undefined && (view.layout === "table" || view.layout === "list") ? Math.min(maxHeight, ROW_HEIGHT + rows * (view.rowHeight ?? ROW_HEIGHT)) : maxHeight;
  // A question (deleting a row, say) or a message, in the host's own dialog, once each.
  const asking = state.asking;
  useEffect(() => {
    if (asking?.kind === "confirm") ask(asking.confirm, (response) => dispatch({ type: "answer", response }));
    // A name to type (a cell's note, a range of cells to merge): the system's own text prompt.
    else if (asking?.kind === "name")
      askName(asking.prompt, (text) => dispatch({ type: "answer", response: "create", text }), () => dispatch({ type: "answer", response: "cancel" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);
  const telling = state.telling;
  useEffect(() => {
    if (telling) ask({ heading: telling.heading, body: telling.body ?? "", responses: [{ id: "ok", label: "OK" }] }, () => dispatch({ type: "told" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telling]);
  const [asked, setAsked] = useState({ add: 0, answers: 0 });
  useEffect(() => {
    if (!add) return;
    setAsked((was) => ({ ...was, add: was.add + 1 }));
    onAdded?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add]);
  return (
    <DisplaySettingsProvider value={display}>
      {/* In a document, a table comes into view as the page scrolls: it doesn't take the keyboard until it's clicked. */}
      <KeyboardOnShow.Provider value={false}>
      <Frame limit={limit} {...(onSettled ? { onSettled } : {})}>
        <AskedOfViewContext.Provider value={asked}>
        <LayoutView
          key={view.id}
          {...(restorePlace ? { restorePlace } : {})}
          onPlace={({ rowId }) => dispatch({ type: "atRow", ...(rowId !== undefined ? { rowId } : {}) })}
          layout={view.layout}
          view={derived.shown.view}
          rows={allShown}
          // Cut, the view draws only its first rows or cards; what it counts is still the whole view's.
          {...(cut ? { cut: count } : {})}
          {...(shown.size.width === "full" ? { fillWidth: true } : {})}
          {...(view.layout === "table" || view.layout === "board" ? { onWidest } : {})}
          schema={table.schema}
          bodies={table.bodies}
          relatedTables={related}
          allRows={table.rows}
          formQuestions={formQuestionList(table.views)}
          {...(remoteImages ? { remoteImages } : {})}
          tableKey={tableName}
          sheet={derived.shown.sheet}
          grid={derived.shown.grid}
          // A large table's rows: from its index, or as many as are read so far while it's made.
          {...(rowsSource ? { source: rowsSource } : {})}
          {...(readOnly ? {} : callbacks)}
          kept={kept}
          // With rows left out there is nowhere to add one: it would go after rows that aren't shown.
          {...(leftOut > 0 ? { onAddRow: undefined } : {})}
          // A linked row, said as the file's address, for the app to open there.
          {...(onOpenLink
            ? {
                onOpenRelation: (address: string) => {
                  const link = linkedRowAddress(address, shown.library, state, bundleOf(state.active));
                  if (link) onOpenLink(link);
                },
              }
            : {})}
        />
        </AskedOfViewContext.Provider>
      </Frame>
      </KeyboardOnShow.Provider>
      {leftOut > 0 ? (
        <html.button style={styles.more} onClick={() => setOpened(true)}>
          <html.span style={styles.moreText}>{embedMoreText(leftOut, view.layout)}</html.span>
        </html.button>
      ) : null}
      {state.openPage !== null ? (
        <BodyEditor
          key={`${state.active}/${state.openPage}`}
          rowId={state.openPage}
          rowTitle={rowTitleFor(table, state.openPage)}
          content={table.bodies?.[state.openPage] ?? ""}
          onSave={(content) => dispatch({ type: "updateBody", rowId: state.openPage!, content, table: state.active })}
          onClose={() => dispatch({ type: "openPage", rowId: null })}
        />
      ) : null}
    </DisplaySettingsProvider>
  );
}

/** The drop-in, given a platform's frame and its default dialog. */
export function TableEmbedWith(
  { read: given, files, caption, maxHeight = EMBED_MAX_HEIGHT, locale, readOnly = false, onOpenLink, onOpen, ask, address, index, preview = null, onWanted, remoteImages, incoming, onSaving }: TableEmbedProps,
  Frame: EmbedFrame,
  defaultAsk: NonNullable<TableEmbedProps["ask"]>,
) {
  const read = useUntilErased(given, preview);
  // Drawn from its preview until the table is wanted, read and settled under it (embedHandover.ts).
  const { previewing, openAt: drawnAt, want, onPlace, typeAhead, more, add, added, restore, onSettled } = usePreviewHandover(read, preview, onWanted);
  const room = read === null && preview === null ? embedRoom(address, maxHeight, ROW_HEIGHT) : null;
  // Where Open goes: the file at the table and view drawn. Nothing for a file without a path, or a host that opens none.
  const openAt = onOpen ? drawnAt : null;
  const captioned = caption && (read || preview || room !== null);
  // As wide as the table grows, the title line ends where it does, not the page's.
  const [widest, setWidest] = useState<number | null>(null);
  // The title: the embed's own name, above it, and nothing else, as other
  // documents' embedded tables have it. The table opens from it, and from
  // the ↗ beside it. Where it comes from (its file and table) isn't shown
  // here (#704): the host says that when the embed itself is selected.
  const head =
    captioned || openAt ? (
      <html.div style={[styles.head, widest !== null && (read?.kind === "shown" || previewing) && styles.headMost(widest)]}>
        {captioned ? (
          openAt ? (
            <html.button aria-label={`${caption}, open as a document`} style={styles.titleButton} onClick={() => onOpen?.(openAt)}>
              <html.span style={styles.title}>{caption}</html.span>
            </html.button>
          ) : (
            <html.span style={styles.title}>{caption}</html.span>
          )
        ) : null}
        {openAt ? (
          <html.button aria-label="Open as a document" style={styles.open} onClick={() => onOpen?.(openAt)}>
            <html.span style={styles.openMark}>↗</html.span>
          </html.button>
        ) : null}
      </html.div>
    ) : null;
  return (
    <html.div style={styles.embed}>
      {head}
      {room !== null ? <html.div aria-hidden={true} style={styles.room(room)} /> : null}
      <html.div style={styles.body}>
      {previewing && preview ? (
        <Preview
          previewed={preview}
          maxHeight={maxHeight}
          locale={locale}
          readOnly={readOnly}
          onOpenLink={onOpenLink}
          Frame={Frame}
          onWanted={want}
          onPlace={onPlace}
          onTypeAhead={typeAhead}
          onWidest={setWidest}
        />
      ) : null}
      {read?.kind === "shown" ? (
        // Over the preview, until it has drawn.
        <html.div style={previewing ? styles.over : styles.under}>
        <Shown
          key={`${read.library.paths[bundleOf(read.key)]}\u0000${read.key}\u0000${read.viewId}`}
          shown={read}
          incoming={incoming}
          onSaving={onSaving}
          files={files}
          maxHeight={maxHeight}
          locale={locale}
          readOnly={readOnly}
          onOpenLink={onOpenLink}
          ask={ask ?? defaultAsk}
          Frame={Frame}
          onWidest={setWidest}
          index={index}
          more={more}
          restorePlace={restore}
          add={add}
          onAdded={added}
          {...(onSettled ? { onSettled } : {})}
          remoteImages={remoteImages}
        />
        </html.div>
      ) : null}
      </html.div>
      {read?.kind === "problem" ? (
        <html.div style={styles.problem}>
          <html.span style={styles.problemText}>{read.text}</html.span>
          {read.action ? (
            <html.button style={styles.problemAction} onClick={read.action.onPress}>
              <html.span style={styles.moreText}>{read.action.label}</html.span>
            </html.button>
          ) : null}
        </html.div>
      ) : null}
    </html.div>
  );
}

const dim = { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" };

const styles = css.create({
  embed: { display: "flex", flexDirection: "column", gap: 6, alignSelf: "stretch", position: "relative" },
  // The table, drawn over its preview while it settles; then in its place.
  body: { display: "flex", flexDirection: "column", gap: 6, position: "relative" },
  over: { position: "absolute", top: 0, insetInline: 0 },
  under: { display: "flex", flexDirection: "column", gap: 6 },
  problem: {
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 8,
  },
  problemText: { fontSize: 14, color: dim },
  problemAction: { padding: 0, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  head: { display: "flex", flexDirection: "row", alignItems: "center", gap: 2 },
  headMost: (width: number) => ({ maxWidth: width }),
  titleButton: { flexShrink: 1, padding: 0, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  title: { fontSize: 15, fontWeight: "600", color: { default: "#1d1d1f", "@media (prefers-color-scheme: dark)": "#f2f2f4" } },
  open: { paddingBlock: 2, paddingInline: 6, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  openMark: { fontSize: 15, color: dim },
  room: (height: number) => ({ height }),
  more: { alignSelf: "flex-start", paddingBlock: 4, paddingInline: 6, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  moreText: { fontSize: 14, color: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" } },
});
