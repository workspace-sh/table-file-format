// A `.table` drawn inside something else: a document that links to it
// (`[Tasks](projects.table#table=tasks&view=v2&embed=1 "Caption")`). It is
// the table itself, not a picture of it: the same views an app of its own
// shows, over the same state (table-app's reducer), so a cell edited here
// is written to the file, goes to its history, and can be undone. It is as
// tall as what it holds up to a limit, with the link's caption beneath.
// What can't be drawn says why, in the table's place.

import { css } from "@gtkx/css";
import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwToastOverlay } from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkCenterBox, GtkEventControllerFocus, GtkEventControllerKey, GtkEventControllerScroll, GtkGestureClick, GtkLabel } from "@gtkx/jsx/gtk";
import { bundleOf, derive, embedCount, embedFileAddress, embedLeftOut, embedMoreText, embedPath, heardFrom, heldFile, linkedRowAddress, previewLinkAddress, previewLinked, previewRows, viewerLocale, withViewerLocale, type EmbeddedTableFiles, type EmbedPreviewed, type EmbedRead, type EmbedShown, type PreviewStore } from "@workspace.sh/table-app";
import { choicePictureFiles, embedFiles, readEmbed, readPreview, type EmbedTarget, type IndexHost } from "@workspace.sh/table-app/node";
import { useEmbeddedTable } from "@workspace.sh/table-app/react";
import { ChoicePicturesProvider, DisplaySettingsProvider, type ViewProps } from "@workspace.sh/table-ui/shared";
import { basename } from "node:path";
import { useEffect, useMemo, useRef, useState } from "react";

import { useFileChanges, useLinkedChanges, type OnChanges } from "./elsewhere.js";
import { EmbeddedContext } from "./embedded.js";
import { frontOfWindow } from "./frontOfWindow.js";
import { LayoutView } from "./LayoutView.js";
import type { GtkTableViewProps } from "./TableView.js";
import { TableDialogs } from "./TableDialogs.js";
import { useShowsSingleFiles } from "./useShowsSingleFiles.js";
import { useUndoToast } from "./useUndoToast.js";
import { openWorkerIndexHost } from "./indexed/indexClient.js";
import { IndexedView } from "./indexed/IndexedView.js";
import { sharedIndexHosts } from "./indexed/sharedHosts.js";
import { useIndexedTables } from "./indexed/useIndexedTables.js";
import { formatAddress, formQuestionList, textDirection, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { styles } from "./theme.js";

const overs = new Map<number, string>();
/** The view's frame, wider than the page's text by its margin on each side: what scrolls sideways in it reaches the window's edges. */
function overMargins(gutter: number): string {
  let over = overs.get(gutter);
  if (!over) {
    // (No narrower than its two margins, or it would ask for less than no width.)
    over = css({ marginLeft: `-${gutter}px`, marginRight: `-${gutter}px`, minWidth: `${2 * gutter}px` });
    overs.set(gutter, over);
  }
  return over;
}

/** The tallest an embedded view is before it scrolls within itself. */
export const EMBED_MAX_HEIGHT = 480;

export interface TableEmbedProps extends EmbedTarget {
  /** Shown beneath: the link's title. */
  caption?: string;
  /** The tallest the view is, in pixels; past it, it scrolls within itself. */
  maxHeight?: number;
  /** The reader's locale, for dates, numbers and which way it reads. The system's, when not given. */
  locale?: string;
  /**
   * The side margin of the page the embed sits in. A view that scrolls sideways then runs over it to
   * the window's edges: resting in line with the page's text, passing under the margin as it is
   * scrolled, and stopping on the far margin at its end. The caption and the lines beneath stay in
   * line with the text. Absent: it is kept to the width it is given.
   */
  gutter?: number;
  /** The table is to look at: nothing in it can be changed, and nothing is written. For a reader who can't write where it is. */
  readOnly?: boolean;
  /**
   * A linked row was clicked: its address as the file's (the `.table`'s path as
   * it was read, the table and the row: `/notes/projects.table#table=projects&row=p2`),
   * for the app to open there. Absent: a linked row is its name, and goes nowhere.
   */
  onOpenLink?: (address: string) => void;
  /**
   * The table opened as a document of its own: the file's address at the table and view drawn
   * (`/notes/projects.table#table=tasks&view=v2`), for the app to open there. Given, the embed offers
   * it beside its caption (Open). Absent: it offers nothing.
   */
  onOpen?: (address: string) => void;
  /**
   * Where this reader's previews are kept, in the app's own cache. A table or a list is
   * drawn from its preview (the rows the link asks for, else as many as fit in `maxHeight`),
   * and read when it's pressed or scrolled. Absent: it's read.
   */
  previews?: PreviewStore;
  /** Changes made to a file elsewhere, by its path, to apply where the table stands (elsewhere.ts). */
  onChanges?: OnChanges;
  /** A bundle's index, for a table too large to hold in memory: in a worker of its own unless given (a test's, in this thread). */
  openIndex?: (bundleDir: string) => IndexHost;
}

/**
 * What holds the table (a document's text) gives it the least height it asks for, and a
 * scroller asks for almost none: so the height it would like (its rows, up to the limit)
 * is asked for outright, and again whenever what it holds grows or shrinks. `view`: what
 * tells one scroller from the next, as a view of another layout is another. `start`: how
 * tall it is before it's measured.
 */
function useFittedHeight(view: string, start = -1) {
  const frame = useRef<Gtk.Box | null>(null);
  const [height, setHeight] = useState(start);
  const fit = () => {
    const scroller = frame.current?.getFirstChild();
    if (!scroller) return;
    const [, natural] = scroller.measure(Gtk.Orientation.VERTICAL, scroller.getWidth() > 0 ? scroller.getWidth() : -1);
    // (No taller than the limit, or than the rows or cards the link asked for: the scroller's own.)
    setHeight(natural);
  };
  useEffect(fit);
  useEffect(() => {
    const scroller = frame.current?.getFirstChild();
    const down = scroller instanceof Gtk.ScrolledWindow ? scroller.getVadjustment() : null;
    if (!down) return;
    const changed = () => fit();
    down.on("changed", changed);
    return () => {
      down.off("changed", changed);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  return { frame, height };
}

/** Where the reader was in a preview when the table behind it was opened: the cell chosen, and whether they asked for the rest. */
interface OpenedAt {
  place: { current: { rowId?: string; field?: string } | null };
  /** Pressed, rather than come to with the keyboard: the cell opens to type in. */
  pressed: { current: boolean };
  /** What was typed on the preview's chosen cell before the table took its place: the table's edit starts with it. */
  typed: { current: string };
  /** Right-clicked: the menu asked for opens on the table. */
  menu: { current: boolean };
  more: boolean;
  /** How tall the preview was. The table starts so: any shorter, the cell chosen could look out of sight, and be scrolled to. */
  tall: { current: number };
}

/**
 * A table drawn from its preview: to look at until it's pressed, or the
 * keyboard comes to it, when the table behind it is opened (`onOpen`) and
 * takes its place.
 */
function Preview({
  previewed: { preview, path, tableName, size },
  maxHeight,
  locale,
  gutter,
  onOpenLink,
  readOnly,
  onOpen,
  onPlace,
  onMenuAsked,
  onTypeAhead,
  tall,
}: {
  readOnly: boolean;
  previewed: EmbedPreviewed;
  /** Where its height is kept, for the table that takes its place. */
  tall: OpenedAt["tall"];
  maxHeight: number;
  locale: string | undefined;
  gutter: number;
  onOpenLink: ((address: string) => void) | undefined;
  onOpen: (how: { more?: boolean; pressed?: boolean }) => void;
  /** The cell chosen. It may be said after `onOpen`, as choosing it is what opens the table. */
  onPlace: ViewProps["onPlace"];
  /** A cell or a header right-clicked, for the table that takes its place to open the menu of. */
  onMenuAsked: NonNullable<GtkTableViewProps["onMenuAsked"]>;
  /** A key typed on the chosen cell, for the table that takes its place. */
  onTypeAhead: NonNullable<ViewProps["onTypeAhead"]>;
}) {
  const source = useMemo(() => previewRows(preview), [preview]);
  const related = useMemo(() => previewLinked(preview), [preview]);
  const bodies = useMemo(() => Object.fromEntries(preview.pages.map((id) => [id, ""])), [preview]);
  const display = useMemo(() => ({ ...withViewerLocale({}, locale), direction: textDirection(viewerLocale({}, locale)) }), [locale]);
  const embedded = useMemo(() => ({ maxHeight, gutter, rows: size.rows, cut: size.rest === "more" }), [maxHeight, gutter, size]);
  const { frame, height } = useFittedHeight(`${preview.view.layout} ${maxHeight}`);
  useEffect(() => void (tall.current = height));
  const follow = (address: string) => {
    const link = previewLinkAddress(path, address);
    if (link) onOpenLink?.(link);
  };
  const left = preview.count - preview.rows.length;
  // Drawn as the table that takes its place is, with what it offers: none of it does anything here but open the table.
  // Its cells have no editors: a press chooses one, and what's typed on it is kept (#914).
  const offered: Partial<ViewProps> = readOnly ? {} : { onTypeAhead, onAddField: nothing, onUpdateField: nothing, onMoveField: nothing, onUpdateView: nothing, onDeleteRow: nothing, onOpenBody: nothing, ...(size.rest === "more" && left > 0 ? {} : { onAddRow: nothing }) };
  return (
    <DisplaySettingsProvider value={display}>
      <EmbeddedContext.Provider value={embedded}>
        <GtkBox
          ref={frame}
          name="table-embed-preview"
          heightRequest={height}
          cssClasses={gutter > 0 ? [overMargins(gutter)] : []}
          controllers={
            <>
              <GtkGestureClick propagationPhase={Gtk.PropagationPhase.CAPTURE} onReleased={() => onOpen({ pressed: true })} />
              {/* Scrolled for the rows past its count, where it has them. */}
              {size.rest === "more" ? null : <GtkEventControllerScroll flags={Gtk.EventControllerScrollFlags.VERTICAL} onScroll={() => (onOpen({}), false)} />}
              <GtkEventControllerFocus onEnter={() => onOpen({})} />
            </>
          }
        >
          <LayoutView
            layout={preview.view.layout}
            view={preview.view}
            {...(preview.view.layout === "table" ? { rows: NO_ROWS, source } : { rows: preview.rows })}
            schema={preview.schema}
            bodies={bodies}
            relatedTables={related}
            tableKey={tableName}
            {...offered}
            onPlace={onPlace}
            onMenuAsked={onMenuAsked}
            onOpenRelation={onOpenLink ? follow : undefined}
          />
        </GtkBox>
      </EmbeddedContext.Provider>
      {left > 0 && size.rest === "more" ? <GtkButton name="table-embed-more" label={embedMoreText(left, preview.view.layout)} halign={Gtk.Align.START} cssClasses={["flat"]} onClicked={() => onOpen({ more: true })} /> : null}
    </DisplaySettingsProvider>
  );
}

const NO_ROWS: Row[] = [];
const nothing = () => {};

/** The table, held and edited as an app of its own holds it (table-app's useEmbeddedTable), and written where it was read from. */
function Shown({
  shown,
  maxHeight,
  locale,
  readOnly,
  gutter,
  openIndex,
  onOpenLink,
  onChanges,
  openedAt,
}: {
  shown: EmbedShown;
  onChanges: TableEmbedProps["onChanges"];
  /** Where the reader was in its preview, when it was drawn from one. */
  openedAt: OpenedAt | null;
  gutter: number;
  openIndex: (bundleDir: string) => IndexHost;
  maxHeight: number;
  locale: string | undefined;
  readOnly: boolean;
  onOpenLink: ((address: string) => void) | undefined;
}) {
  // A large table's rows are in its bundle's index: written back after the rest of the bundle is.
  const saveIndexed = useRef<(bundles: string[], tables: Record<string, ParsedTable>) => Promise<void>>(async () => {});
  const files: EmbeddedTableFiles = {
    ...embedFiles,
    write: async (library, tables, metas, bundle) => {
      await embedFiles.write(library, tables, metas, bundle);
      await saveIndexed.current([bundle], tables);
    },
  };
  const { state, dispatch, front, derived: drawn, display, tableName, related, callbacks } = useEmbeddedTable(shown, files, locale);
  useShowsSingleFiles(shown.library);
  useLinkedChanges(shown, onChanges, dispatch);
  // One index per folder, shared with every other view of this file (the file opened as a document, another embed).
  const sharedOpen = useMemo(() => sharedIndexHosts(openIndex), [openIndex]);
  const indexed = useIndexedTables({
    state,
    dispatch,
    view: drawn.shown.view,
    pathOf: (bundle) => shown.library.paths[bundle],
    openIndex: sharedOpen,
    tell: (heading, body) => dispatch({ type: "tell", message: { heading, ...(body ? { body } : {}) } }),
  });
  saveIndexed.current = indexed.save;
  const derived = indexed.source ? derive(state, { locale, newTableIn: "none", indexedShown: { count: indexed.source.count, inView: indexed.source.inView } }) : drawn;
  const { table } = derived;
  // How much to show at once: the link's own count of rows or cards, else the limit. Cut to
  // that count (`rest=more`), the rest isn't drawn until the line beneath is pressed; from
  // then on it is the whole view at its usual height.
  const { rows, cards, rest } = shown.size;
  const [opened, setOpened] = useState(openedAt?.more === true);
  const cut = rest === "more" && !opened;
  const embedded = useMemo(() => (opened ? { maxHeight, gutter } : { maxHeight, gutter, rows, cards, cut }), [maxHeight, gutter, rows, cards, cut, opened]);
  // Read through the index, a table or a list leaves out what is past the count of all its rows; a board isn't cut there.
  const counted = embedCount(shown.size, derived.view.layout);
  const leftOut = !cut
    ? 0
    : table.indexed
      ? indexed.source && counted !== undefined && derived.view.layout !== "board"
        ? Math.max(0, indexed.source.count - counted)
        : 0
      : embedLeftOut(shown.size, derived.shown.view, derived.shown.rows, table.schema);
  // The cell chosen in the preview is chosen here, once.
  const restorePlace = useMemo(
    () => (openedAt?.place.current ? { place: openedAt.place.current, n: 1, edit: openedAt.pressed.current && !openedAt.menu.current, menu: openedAt.menu.current, ...(openedAt.typed.current ? { text: openedAt.typed.current } : {}) } : null),
    // The table is read once, so what was typed is all there is by the time it's drawn.
    [openedAt],
  );
  const { frame, height } = useFittedHeight(`${derived.view.layout} ${maxHeight} ${table.indexed && !!indexed.source}`, openedAt?.tall.current);
  /** A linked row, said as the file's address, for the app to open there. */
  const followLink = (address: string) => {
    const link = linkedRowAddress(address, shown.library, state, bundleOf(state.active));
    if (link) onOpenLink?.(link);
  };
  const toastOverlay = useUndoToast(state, dispatch);
  const undoKeys = (keyval: number, mods: Gdk.ModifierType): boolean => {
    if (readOnly || !(mods & Gdk.ModifierType.CONTROL_MASK)) return false;
    const key = Gdk.keyvalToLower(keyval);
    const shift = !!(mods & Gdk.ModifierType.SHIFT_MASK);
    if (key === Gdk.KEY_z && !shift && derived.canUndo) dispatch({ type: "undo" });
    else if (((key === Gdk.KEY_z && shift) || key === Gdk.KEY_y) && derived.canRedo) dispatch({ type: "redo" });
    else return false;
    return true;
  };

  return (
    <DisplaySettingsProvider value={display}>
      <EmbeddedContext.Provider value={embedded}>
        {/* As wide and as tall as what it's over: it draws nothing past its own edges. */}
        <AdwToastOverlay ref={toastOverlay} heightRequest={height} cssClasses={gutter > 0 ? [overMargins(gutter)] : []}>
        {/* Undo and redo here are the table's own: the keys don't reach the document around it. */}
        <GtkBox ref={frame} onStateFlagsChanged={(was, self) => frontOfWindow(was, self, front)} controllers={<GtkEventControllerKey onKeyPressed={(keyval, _code, mods) => undoKeys(keyval, mods)} />}>
          {table.indexed ? (
            // A table this large is read through its bundle's index, shared with the file opened as a document.
            <IndexedView
              indexed={indexed}
              view={derived.shown.view}
              table={table}
              tableName={tableName}
              related={related}
              sheet={derived.shown.sheet}
              viewKey={derived.view.id}
              edits={readOnly ? {} : leftOut > 0 ? { ...callbacks, onAddRow: undefined } : callbacks}
              onOpenRelation={onOpenLink ? followLink : undefined}
              restorePlace={restorePlace}
            />
          ) : (
            <LayoutView
              key={derived.view.id}
              layout={derived.view.layout}
              view={derived.shown.view}
              rows={derived.shown.rows}
              schema={table.schema}
              bodies={table.bodies}
              relatedTables={related}
              allRows={table.rows}
              formQuestions={formQuestionList(table.views)}
              tableKey={tableName}
              sheet={derived.shown.sheet}
              grid={derived.shown.grid}
              restorePlace={restorePlace}
              {...(readOnly ? {} : callbacks)}
              // A row just added stays last until another is chosen (table-app's `fresh`).
              onFocusCell={(cell) => cell && dispatch({ type: "atRow", rowId: cell.rowId })}
              // With rows left out there is nowhere to add one: it would go after rows that aren't shown.
              {...(leftOut > 0 ? { onAddRow: undefined } : {})}
              // A linked row, said as the file's address, for the app to open there.
              onOpenRelation={
                onOpenLink
                  ? (address) => {
                      const link = linkedRowAddress(address, shown.library, state, bundleOf(state.active));
                      if (link) onOpenLink(link);
                    }
                  : undefined
              }
            />
          )}
        </GtkBox>
        </AdwToastOverlay>
      </EmbeddedContext.Provider>
      {leftOut > 0 ? (
        <GtkButton name="table-embed-more" label={embedMoreText(leftOut, derived.view.layout)} halign={Gtk.Align.START} cssClasses={["flat"]} onClicked={() => setOpened(true)} />
      ) : null}
      <TableDialogs state={state} dispatch={dispatch} table={table} />
    </DisplaySettingsProvider>
  );
}

const noPicture = () => undefined;

export function TableEmbed({ address, baseDir, within, caption, maxHeight = EMBED_MAX_HEIGHT, locale, readOnly = false, gutter = 0, onOpenLink, onOpen, previews, onChanges, openIndex = openWorkerIndexHost }: TableEmbedProps) {
  // What's changed elsewhere in the file it names, from before it's read.
  const file = embedPath({ address, baseDir });
  const changes = useFileChanges(file, onChanges);
  const [read, setRead] = useState<EmbedRead | null>(null);
  // Drawn from its preview: until the table is read, which is when it's opened.
  const [previewed, setPreviewed] = useState<EmbedPreviewed | null>(null);
  const [openedAt, setOpenedAt] = useState<OpenedAt | null>(null);
  const place = useRef<{ rowId?: string; field?: string } | null>(null);
  const pressed = useRef(false);
  const typed = useRef("");
  const menu = useRef(false);
  const tall = useRef(-1);
  const open = (how: { more?: boolean; pressed?: boolean } = {}) => {
    pressed.current ||= how.pressed === true;
    setOpenedAt((before) => before ?? { place, pressed, typed, menu, tall, more: how.more === true });
  };
  const typeAhead = (key: string) => {
    typed.current = key === "Backspace" ? [...typed.current].slice(0, -1).join("") : typed.current + key;
    // Typing is what a press would have opened it for.
    open({ pressed: true });
  };
  const menuAsked: NonNullable<GtkTableViewProps["onMenuAsked"]> = (at) => {
    place.current = at;
    menu.current = true;
    open();
  };
  useEffect(() => {
    let current = true;
    const target = { address, baseDir, within };
    const readIt = () => {
      const from = changes.now();
      return readEmbed(target).then((result) => {
        if (current) setRead(file === null ? result : heardFrom(result, changes, from, file));
      });
    };
    let stop = () => {};
    void (async () => {
      // A preview is only a quicker way to draw it: what goes wrong with one is for the read to say.
      const from = changes.now();
      const found = previews && !openedAt ? await readPreview(target, previews, maxHeight).catch(() => null) : null;
      if (!current) return;
      if (!found) return readIt();
      setPreviewed(found);
      // It's a drawing of the file as it was: changed elsewhere, the table is read, or what went from it would stay here.
      if (file !== null) stop = changes.hear(file, from, () => open());
    })();
    return () => {
      current = false;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, baseDir, within, openedAt, maxHeight]);
  // Changed by another view of the file while it's drawn from its preview: read, as the change is.
  const path = read === null ? previewed?.path : undefined;
  useEffect(() => (path === undefined ? undefined : heldFile(path, () => open())), [path]);
  // Another link in this one's place starts again.
  const [link, setLink] = useState(address);
  if (link !== address) {
    setLink(address);
    setRead(null);
    setPreviewed(null);
    setOpenedAt(null);
    place.current = null;
    pressed.current = false;
    typed.current = "";
    menu.current = false;
    tall.current = -1;
  }

  // Where Open goes: the file at the table and view drawn. Nothing for a file without a path, or a host that opens none.
  const openAt = onOpen ? (read?.kind === "shown" ? embedFileAddress(read) : previewed ? formatAddress({ tablePath: previewed.path, tableName: previewed.tableName, viewId: previewed.preview.view.id }) : null) : null;
  const drawn = read ?? previewed;
  const choicePictures = useMemo(() => (file === null ? undefined : choicePictureFiles(file, within)), [file, within]);
  return (
    <ChoicePicturesProvider value={choicePictures ?? noPicture}>
    <GtkBox name="table-embed" orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand>
      {read === null && previewed ? <Preview tall={tall} readOnly={readOnly} previewed={previewed} maxHeight={maxHeight} locale={locale} gutter={gutter} onOpenLink={onOpenLink} onOpen={open} onPlace={(at) => (place.current = at)} onMenuAsked={menuAsked} onTypeAhead={typeAhead} /> : null}
      {read?.kind === "shown" ? <Shown openedAt={openedAt} key={`${read.library.paths[bundleOf(read.key)]}\u0000${read.key}\u0000${read.viewId}`} shown={read} maxHeight={maxHeight} locale={locale} readOnly={readOnly} gutter={gutter} openIndex={openIndex} onOpenLink={onOpenLink} onChanges={onChanges} /> : null}
      {read?.kind === "problem" ? (
        <GtkBox name="table-embed-problem" cssClasses={[styles.embedProblem]}>
          <GtkLabel label={read.text} xalign={0} wrap hexpand cssClasses={["dim-label"]} />
        </GtkBox>
      ) : null}
      {(caption && drawn) || openAt ? (
        // The caption, centred under the table; and Open, at its end, for the table as a document.
        <GtkCenterBox
          name="table-embed-foot"
          centerWidget={caption && drawn ? <GtkLabel name="table-embed-caption" label={caption} wrap justify={Gtk.Justification.CENTER} cssClasses={["caption", "dim-label"]} /> : undefined}
          endWidget={
            openAt ? (
              <GtkButton
                name="table-embed-open"
                iconName="view-fullscreen-symbolic"
                tooltipText={`Open ${basename(read?.kind === "shown" ? (read.library.paths[bundleOf(read.key)] ?? "") : (previewed?.path ?? ""))}`}
                cssClasses={["flat", "circular"]}
                valign={Gtk.Align.CENTER}
                onClicked={() => onOpen!(openAt)}
              />
            ) : undefined
          }
        />
      ) : null}
    </GtkBox>
    </ChoicePicturesProvider>
  );
}
