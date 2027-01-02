// The views that show rows as cards, on GTK: board, gallery and list
// (the calendar is calendar.tsx). Which card goes where comes from table-ui's shared `cards`
// module, the same code the web views run; only the drawing is here.

import * as Gtk from "@gtkx/gi/gtk";
import * as Pango from "@gtkx/gi/pango";
import { AdwClamp } from "@gtkx/jsx/adw";
import { GtkAdjustment, GtkBox, GtkButton, GtkEventControllerKey, GtkGestureClick, GtkImage, GtkLabel, GtkScrolledWindow } from "@gtkx/jsx/gtk";
import type { Field, ParsedTable, Row } from "@workspace.sh/table-core";
import {
  BOARD_GAP,
  boardColumns,
  columnOf,
  columnValue,
  orderAfterDrop,
  orderMovedTo,
  bodyExcerpt,
  cardFields,
  fieldsByName,
  GALLERY_GAP,
  galleryLayout,
  groupedRows,
  pillFor,
  visibleFields,
  type ViewProps,
  columnLabel,
  boardCardMove,
  moveInColumns,
  moveInGrid,
  nudge,
  orderSwapped,
} from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AddEntry, AddRow, type Adding } from "./AddRow.js";
import { gridKeyOf } from "./gridKeys.js";
import { AttachmentPicture, isWebPicture, useAttachmentPaintable, useWebPicture } from "./AttachmentImage.js";
import { CellValue } from "./CellValue.js";
import { dragRow, dropRow } from "./drag.js";
import { HeadMark } from "./ChoiceMark.js";
import { styles, tintClass, useDark } from "./theme.js";
import { useRowColors } from "./rowColors.js";
import { useRowTitles } from "./rowTitles.js";
import { useLongStack } from "./longStack.js";
import { CardMenu, useCardMenus, type CardViewProps } from "./RowMenu.js";
import { bottomIn, childAt, drawnOf, useEmbedded, useEmbeddedScroller, viewMargins } from "./embedded.js";

/** A board column's width: the web board's. */
const BOARD_COLUMN_WIDTH = 268;
/** Between one card and the next down a board's column. */
const BOARD_CARD_GAP = 8;

/** A title that ends in "…" rather than widening what holds it. */
function Title({ text, classes = [] }: { text: string; classes?: string[] }) {
  return <GtkLabel label={text} xalign={0} hexpand ellipsize={Pango.EllipsizeMode.END} maxWidthChars={1} cssClasses={classes} tooltipText={text} />;
}

interface CardProps {
  row: Row;
  fields: string[];
  fieldMap: Map<string, Field>;
  relatedTables?: Record<string, ParsedTable>;
  onOpenRelation?: (address: string) => void;
  /** The first field is the card's title (board, list); a gallery's hero stands in for it instead. */
  titled?: boolean;
  hasBody?: boolean;
}

/** A card's fields, each as its title over its value (the web card's two columns, stacked to fit GTK's type). */
function CardFields({ row, fields, fieldMap, relatedTables, onOpenRelation }: CardProps) {
  return (
    <>
      {fields.map((name) => (
        <GtkBox key={name} spacing={8}>
          <GtkLabel
            label={(fieldMap.get(name)?.title ?? name).toUpperCase()}
            xalign={0}
            widthRequest={96}
            ellipsize={Pango.EllipsizeMode.END}
            maxWidthChars={1}
            cssClasses={[styles.cardFieldLabel]}
          />
          <GtkBox hexpand>
            <CellValue field={fieldMap.get(name)} value={row[name]} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={1} />
          </GtkBox>
        </GtkBox>
      ))}
    </>
  );
}

function Card({ row, fields, fieldMap, relatedTables, onOpenRelation, titled = true, hasBody }: CardProps) {
  const [titleField, ...rest] = fields;
  const titleOf = useRowTitles(fieldMap, relatedTables);
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={4}>
      {titled && titleField ? (
        <GtkBox spacing={6}>
          {/* The badge follows the title, as on the web's card: the title takes only the room its words need, up to the card's. */}
          <GtkLabel label={titleOf(row, titleField)} xalign={0} ellipsize={Pango.EllipsizeMode.END} cssClasses={[styles.cardTitle]} tooltipText={titleOf(row, titleField)} />
          {hasBody ? <GtkLabel label="Page" cssClasses={[styles.bodyBadge]} valign={Gtk.Align.CENTER} /> : null}
        </GtkBox>
      ) : null}
      <CardFields row={row} fields={titled ? rest : fields} fieldMap={fieldMap} relatedTables={relatedTables} onOpenRelation={onOpenRelation} />
    </GtkBox>
  );
}

/**
 * A card as a flat button: the card's own frame, and activating it opens
 * the row's page when the app has one. A card with nothing to open is
 * still focusable, so the keyboard walks every card.
 */
function CardButton({
  onActivate,
  width,
  children,
  controllers,
  cardRef,
  onKey,
  plain,
  fills,
  tint = [],
}: {
  onActivate?: () => void;
  width?: number;
  children: ReactNode;
  /** Its drag source and drop target, when the view can be rearranged. */
  controllers?: ReactNode;
  /** Where the view keeps it, to move the keyboard to it. */
  cardRef?: (widget: Gtk.Button | null) => void;
  /** A key pressed on it: true when the view used it (see useCardKeys). */
  onKey?: (key: string, alt: boolean) => boolean;
  /** A list's row: a line of the list with a rule under it, not a card with a frame of its own. */
  plain?: boolean;
  /** As tall as its place, in a long view, which gives every one the same. */
  fills?: boolean;
  /** The row's colour from the view's colour rules (D53), as a class. */
  tint?: string[];
}) {
  return (
    <GtkButton
      ref={cardRef}
      cssClasses={[...(plain ? ["flat", styles.listRow] : ["card", styles.card]), ...tint]}
      widthRequest={width}
      hexpand={width === undefined}
      vexpand={fills}
      onClicked={() => onActivate?.()}
      controllers={
        <>
          {controllers}
          {onKey ? (
            <GtkEventControllerKey
              onKeyPressed={(keyval, _code, state) => {
                const k = gridKeyOf(keyval, state);
                return !!k && onKey(k.key, !!k.alt);
              }}
            />
          ) : null}
        </>
      }
    >
      {children}
    </GtkButton>
  );
}

/**
 * The keyboard on cards, as the web's views have it: arrows move between
 * cards by `move` (table-ui/shared's moveInColumns or moveInGrid, not
 * GTK's own nearest-widget order), and Option/Alt+arrows go to `onAltKey`,
 * which moves the card itself. The card keeps the keyboard as it moves.
 */
function useCardKeys({
  move,
  onAltKey,
  reveal,
}: {
  move: (id: string, key: string) => string;
  onAltKey?: (id: string, key: string) => boolean;
  /** Bring a card that isn't made (a long list's, far from the screen) into view: the keyboard goes to it once it's there. */
  reveal?: (id: string) => boolean;
}) {
  const cards = useRef(new Map<string, Gtk.Button>());
  // The card the keyboard goes to next: `from`, whose key asked for one that isn't made yet (none for a card that has
  // moved), and how many times it was looked for and not there.
  const focusNext = useRef<{ id: string; from?: string; misses: number } | null>(null);
  // A moved card is drawn again in its new place: the keyboard follows it there.
  useEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    const card = cards.current.get(next.id);
    if (!card) {
      // Not made: brought into view, and waited for, unless the keyboard has gone elsewhere meanwhile.
      const left = next.from !== undefined && !cards.current.get(next.from)?.isFocus();
      if (left || ++next.misses > 3 || !reveal || (next.misses === 1 && next.from === undefined && !reveal(next.id))) focusNext.current = null;
      return;
    }
    focusNext.current = null;
    // One just made has no place yet, and the scroller would go to where it isn't: whoever made it has scrolled.
    const viewport = card.getHeight() > 0 ? null : card.getAncestor(Gtk.Viewport);
    if (viewport instanceof Gtk.Viewport) viewport.setScrollToFocus(false);
    card.grabFocus();
    if (viewport instanceof Gtk.Viewport) viewport.setScrollToFocus(true);
  });
  return {
    /** The card that has the keyboard. */
    focused: () => [...cards.current].find(([, card]) => card.isFocus())?.[0],
    cardRef: (id: string) => (widget: Gtk.Button | null) => {
      if (widget) cards.current.set(id, widget);
      else cards.current.delete(id);
    },
    onKey: (id: string) => (key: string, alt: boolean) => {
      if (!/^(Arrow|Home$|End$)/.test(key)) return false;
      if (alt) {
        if (!onAltKey?.(id, key)) return false;
        focusNext.current = { id, misses: 0 };
        return true;
      }
      focusNext.current = null;
      const next = move(id, key);
      if (next === id) return true;
      const card = cards.current.get(next);
      if (card) card.grabFocus();
      else if (reveal) {
        focusNext.current = { id: next, from: id, misses: 0 };
        if (!reveal(next)) focusNext.current = null;
      }
      return true;
    },
  };
}

export function BoardView(props: CardViewProps) {
  const { view, rows, allRows, schema, bodies, onOpenBody, onUpdateRow, onUpdateView, onAddRow, relatedTables, onOpenRelation } = props;
  const menus = useCardMenus(props);
  const dark = useDark();
  const colorsOf = useRowColors(view, schema);
  const embedded = useEmbedded();
  const board = boardColumns(view, rows, schema);
  // A card dropped into a column takes its value; where it lands in the
  // column sets the view's order, as on the web (orderAfterDrop).
  const drop = (column: string, rowId: string, slot: { id: string; after: boolean } | null) => {
    const row = rows.find((r) => r.id === rowId);
    if (!row || (slot && slot.id === rowId)) return;
    if (columnOf(row, board.field) !== column) onUpdateRow?.(rowId, board.field, columnValue(column));
    onUpdateView?.({ order: orderAfterDrop(rows, board, rowId, column, slot) });
  };
  const draggable = !!onUpdateRow;
  const fields = cardFields(view, schema, board.field);
  const fieldMap = fieldsByName(schema);
  const groupField = fieldMap.get(board.field);
  // The cards drawn in a column: all of them, or the first few when the board is embedded and cut to a count.
  const drawn = (key: string) => {
    const members = board.groups[key] ?? [];
    return members.slice(0, drawnOf(embedded, embedded?.cards, members.length));
  };
  const columns = board.keys.map((key) => drawn(key).map((r) => r.id));
  // A column ends with "+ New card", which gives the card the column's value; not where that value is worked out.
  const [adding, setAdding] = useState<Adding | null>(null);
  const canAdd = !!onAddRow && !groupField?.computed;
  const addCard = (key?: string) => {
    const value = key === undefined ? undefined : columnValue(key);
    setAdding({ title: "New Card", initial: value === null || value === undefined ? {} : { [board.field]: value } });
  };
  const placeOf = (id: string) => columns.reduce((at, column) => (at >= 0 ? at : column.indexOf(id)), -1);
  const keys = useCardKeys({
    reveal: (id) => long.reveal(placeOf(id)),
    move: (id, key) => moveInColumns(columns, id, key),
    // Option/Alt+← → to the next column, ↑ ↓ within it: what dragging does.
    onAltKey: (id, key) => {
      const moved = onUpdateRow ? boardCardMove(columns, board.keys, id, key) : null;
      if (moved?.kind === "column") onUpdateRow!(id, board.field, columnValue(moved.column));
      else if (moved?.kind === "swap" && onUpdateView) onUpdateView({ order: orderSwapped(rows, id, moved.with) });
      else return false;
      return true;
    },
  });

  // Embedded and asked for so many cards: as tall as the column that reaches furthest by its
  // nth card, when some column has more. (A column's first child is its heading.)
  const columnsBox = useRef<Gtk.Box | null>(null);
  const cards = embedded?.cards;
  const scroller = useEmbeddedScroller(
    embedded,
    cards === undefined
      ? null
      : () => {
          const box = columnsBox.current;
          if (!box) return undefined;
          // Not every card of a long board is made: it knows where each ends.
          if (long.endOf) {
            const longest = Math.max(...board.keys.map((key) => board.groups[key]?.length ?? 0));
            const last = longest > cards ? long.endOf(cards - 1) : null;
            return typeof last === "number" ? last + BOARD_CARD_GAP / 2 : last;
          }
          let more = false;
          let end = 0;
          for (let column = box.getFirstChild(); column; column = column.getNextSibling()) {
            const last = childAt(column, cards);
            if (last?.getNextSibling()) more = true;
            const shown = last ?? column.getLastChild();
            const bottom = shown ? bottomIn(shown, box) : undefined;
            if (bottom === undefined) return undefined;
            end = Math.max(end, bottom);
          }
          return more ? end + BOARD_CARD_GAP / 2 : null;
        },
  );

  const long = useLongStack({
    rows: columns.reduce((n, column) => n + column.length, 0),
    count: Math.max(0, ...columns.map((column) => column.length)),
    gap: BOARD_CARD_GAP,
    guess: 40 + 24 * Math.max(0, fields.length - 1),
    drawnAs: fields.join("\n"),
    scroller: scroller.ref,
    focused: () => {
      const id = keys.focused();
      return id === undefined ? null : placeOf(id);
    },
  });

  return (
    <GtkScrolledWindow hexpand {...scroller} vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}>
      <GtkBox ref={columnsBox} spacing={BOARD_GAP} {...viewMargins(embedded)} valign={Gtk.Align.START}>
        {board.keys.map((key) => {
          const members = board.groups[key] ?? [];
          const shown = drawn(key);
          const pill = key === "(empty)" ? { value: key, label: columnLabel(groupField, key) } : pillFor(groupField, key);
          return (
            <GtkBox
              key={key}
              orientation={Gtk.Orientation.VERTICAL}
              spacing={BOARD_CARD_GAP}
              widthRequest={BOARD_COLUMN_WIDTH}
              cssClasses={[styles.boardColumn]}
              valign={Gtk.Align.START}
              // Dropped on the column itself: after its last card.
              controllers={draggable ? dropRow((id) => drop(key, id, null)) : undefined}
            >
              <GtkBox spacing={8} marginStart={4}>
                {/* The column's name in small capitals and how many cards it has, as every platform's board says it. */}
                <HeadMark pill={pill} dark={dark} />
                <GtkLabel label={pill.label} cssClasses={[styles.groupLabel]} />
                <GtkLabel label={String(members.length)} cssClasses={[styles.groupCount]} />
              </GtkBox>
              {long.stack(shown.length).map(({ place, room }, at) => {
                if (place === undefined) return <GtkBox key={at === 0 ? "above" : `room ${at}`} heightRequest={room} />;
                const row = shown[place]!;
                return (
                  <GtkBox key={row.id} ref={long.boxRef(place, row.id)} orientation={Gtk.Orientation.VERTICAL} heightRequest={long.height(place) ?? -1}>
                    <CardMenu {...menus.of(row.id)}>
                      <CardButton
                        fills={long.height(place) !== undefined}
                        tint={tintClass(colorsOf(row).row, dark)}
                        onActivate={onOpenBody ? () => onOpenBody(row.id) : undefined}
                        cardRef={keys.cardRef(row.id)}
                        onKey={keys.onKey(row.id)}
                        controllers={
                          draggable ? (
                            <>
                              {dragRow(row.id)}
                              {/* Dropped on a card: before it, or after it in its lower half. */}
                              {dropRow((id, lower) => drop(key, id, { id: row.id, after: lower }))}
                            </>
                          ) : undefined
                        }
                      >
                        <Card
                          row={row}
                          fields={fields}
                          fieldMap={fieldMap}
                          relatedTables={relatedTables}
                          onOpenRelation={onOpenRelation}
                          hasBody={bodies?.[row.id] !== undefined}
                        />
                      </CardButton>
                    </CardMenu>
                  </GtkBox>
                );
              })}
              {members.length > drawn(key).length ? (
                <GtkLabel name="board-column-more" label={`+${members.length - drawn(key).length} more`} xalign={0} marginStart={4} cssClasses={["caption", "dim-label"]} />
              ) : null}
              {canAdd ? <AddEntry label="+ New card" what={key === "(empty)" ? "New card" : `New card in ${pill.label}`} onPress={() => addCard(key)} /> : null}
            </GtkBox>
          );
        })}
        {/* With no column to add to (nothing to group by yet), the board itself offers the first card. */}
        {canAdd && board.keys.length === 0 ? <AddEntry label="+ New card" onPress={() => addCard()} /> : null}
      </GtkBox>
      {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </GtkScrolledWindow>
  );
}

/**
 * A gallery card's lead: the image itself when the hero field is an
 * attachment the app can find, as the web's GalleryHero does, or a picture
 * on the web the reader has agreed to load; else its value as text.
 */
function GalleryHero({ field, value, text, name, remoteImages, all }: { field: Field | undefined; value: unknown; text: string; name: string; remoteImages: ViewProps["remoteImages"]; all: string[] }) {
  if (isWebPicture(value)) return <WebHero url={value.trim()} name={name} remoteImages={remoteImages} all={all} />;
  return <AttachmentHero field={field} value={value} text={text} />;
}

function AttachmentHero({ field, value, text }: { field: Field | undefined; value: unknown; text: string }) {
  const fileName = field?.attachment && typeof value === "string" ? value : "";
  const paintable = useAttachmentPaintable(fileName, 200);
  if (!paintable) return <Title text={text} classes={[styles.galleryHero]} />;
  return (
    <GtkBox halign={Gtk.Align.FILL} heightRequest={120} cssClasses={[styles.galleryImage]}>
      <AttachmentPicture paintable={paintable} fileName={fileName} width={200} height={120} />
    </GtkBox>
  );
}

/** Where a widget is in its window: what a host points a popover at. */
function placeInWindow(widget: Gtk.Widget | null | undefined) {
  const window = widget?.getRoot();
  if (!widget || !(window instanceof Gtk.Widget)) return undefined;
  const [ok, at] = widget.computeBounds(window);
  return ok ? { top: at.getY(), left: at.getX(), width: at.getWidth(), height: at.getHeight() } : undefined;
}

/**
 * A picture on the web leading a card, drawn as the other platforms draw it (table-ui's gallery).
 * Fetched only once the reader has agreed to its site; until then its place offers to load it, a
 * quiet chip saying what a press does, and asks through the app. With no way to ask, its place is
 * kept and stays empty: never its address as text. One that can't be fetched says so.
 */
function WebHero({ url, name, remoteImages, all }: { url: string; name: string; remoteImages: ViewProps["remoteImages"]; all: string[] }) {
  const [, setAsked] = useState(0);
  const press = useRef<Gtk.GestureClick | null>(null);
  const allowed = remoteImages?.mayLoad(url) ?? false;
  const texture = useWebPicture(url, allowed);
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // Not an address after all: named as it is.
  }
  if (allowed && texture) {
    return (
      <GtkBox halign={Gtk.Align.FILL} heightRequest={120} cssClasses={[styles.galleryImage]}>
        <AttachmentPicture paintable={texture} fileName={url} width={200} height={120} />
      </GtkBox>
    );
  }
  // The picture's place, kept whatever is in it.
  const place = (children: ReactNode, more: { tooltipText?: string; controllers?: ReactNode } = {}) => (
    <GtkBox halign={Gtk.Align.FILL} heightRequest={120} cssClasses={[styles.galleryImage]} {...more}>
      {children}
    </GtkBox>
  );
  const mark = (label: string, classes: string[]) => (
    <GtkBox spacing={6} hexpand halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER} cssClasses={classes}>
      <GtkImage iconName="image-x-generic-symbolic" />
      <GtkLabel label={label} ellipsize={Pango.EllipsizeMode.END} />
    </GtkBox>
  );
  // Asked for and not drawn: the site is gone, or what came back isn't a picture.
  if (allowed) return place(texture === null ? mark("Picture Unavailable", ["dim-label"]) : null);
  const ask = remoteImages?.ask;
  if (!ask) return place(null);
  // The card is a button of its own, and a press on a button inside it goes to the card (its row's
  // page), so the place takes its press first, as it's captured, and keeps it.
  return place(mark(`Load ${name || "Picture"}`, [styles.galleryLoadChip]), {
    tooltipText: `Load the picture from ${host}`,
    controllers: (
      <GtkGestureClick
        ref={press}
        propagationPhase={Gtk.PropagationPhase.CAPTURE}
        onPressed={() => press.current?.setState(Gtk.EventSequenceState.CLAIMED)}
        onReleased={() => {
          void ask(url, placeInWindow(press.current?.getWidget()), all).then((yes) => {
            if (yes) setAsked((n) => n + 1);
          });
        }}
      />
    ),
  });
}

export function GalleryView(props: CardViewProps) {
  const { view, rows, allRows, schema, bodies, onOpenBody, onAddRow, relatedTables, onOpenRelation, remoteImages } = props;
  const menus = useCardMenus(props);
  const dark = useDark();
  const colorsOf = useRowColors(view, schema);
  const embedded = useEmbedded();
  const heroField = view.gallery_field;
  const fields = cardFields(view, schema, heroField);
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);
  // Every picture on the web the cards lead with, so one question can cover them all.
  const webPictures = heroField ? rows.flatMap((r) => (isWebPicture(r[heroField]) ? [(r[heroField] as string).trim()] : [])) : [];
  // The gallery's width, less its margins, from the scroller's own page.
  const [width, setWidth] = useState(0);
  const { perRow } = galleryLayout(Math.max(0, width - (embedded ? 2 * (embedded.gutter ?? 0) : 24)));
  // Embedded and cut to a count, only the first cards are drawn.
  const drawn = rows.slice(0, drawnOf(embedded, embedded?.cards, rows.length));
  const lines: Row[][] = [];
  for (let i = 0; i < drawn.length; i += perRow) lines.push(drawn.slice(i, i + perRow));
  // The next card's place, after the last: a line of its own when that one is full.
  const [adding, setAdding] = useState<Adding | null>(null);
  const canAdd = !!onAddRow && drawn.length === rows.length;
  if (canAdd && drawn.length % perRow === 0) lines.push([]);
  const nextCard = <AddEntry key="add" card label="+ New" onPress={() => setAdding({ title: "New", initial: {} })} />;
  const ids = drawn.map((r) => r.id);
  const lineOf = (id: string) => Math.floor(ids.indexOf(id) / perRow);
  const keys = useCardKeys({ reveal: (id) => long.reveal(lineOf(id)), move: (id, key) => moveInGrid(ids, perRow, id, key) });

  // Embedded and asked for so many cards: as tall as the lines that hold them, when there are more.
  const linesBox = useRef<Gtk.Box | null>(null);
  const cards = embedded?.cards;
  const scroller = useEmbeddedScroller(
    embedded,
    cards === undefined
      ? null
      : () => {
          // Not every line of a long gallery is made: it knows where each ends.
          if (long.endOf) {
            const line = Math.ceil(cards / perRow) - 1;
            const end = line < lines.length - 1 ? long.endOf(line) : null;
            return typeof end === "number" ? end + GALLERY_GAP / 2 : end;
          }
          const box = linesBox.current;
          const last = box ? childAt(box, Math.ceil(cards / perRow) - 1) : null;
          if (!box || !last) return box && box.getFirstChild() ? null : undefined;
          if (!last.getNextSibling()) return null;
          const bottom = bottomIn(last, box);
          return bottom === undefined ? undefined : bottom + GALLERY_GAP / 2;
        },
  );

  const long = useLongStack({
    rows: drawn.length,
    count: lines.length,
    gap: GALLERY_GAP,
    guess: (heroField ? 150 : 40) + 24 * Math.max(0, fields.length - 1),
    drawnAs: [perRow, heroField, ...fields].join("\n"),
    scroller: scroller.ref,
    focused: () => {
      const id = keys.focused();
      return id === undefined ? null : lineOf(id);
    },
  });

  return (
    <GtkScrolledWindow
      hexpand
      {...scroller}
      hscrollbarPolicy={Gtk.PolicyType.NEVER}
      hadjustment={<GtkAdjustment onNotifyPageSize={(size) => setWidth(Math.floor(size ?? 0))} />}
    >
      <GtkBox ref={linesBox} orientation={Gtk.Orientation.VERTICAL} spacing={GALLERY_GAP} {...viewMargins(embedded)}>
        {long.stack(lines.length).map(({ place: at, room }, i) => {
          if (at === undefined) return <GtkBox key={i === 0 ? "above" : `room ${i}`} heightRequest={room} />;
          const line = lines[at]!;
          const id = line[0]?.id ?? "add";
          return (
            <GtkBox key={id} ref={long.boxRef(at, id)} orientation={Gtk.Orientation.VERTICAL} heightRequest={long.height(at) ?? -1}>
              {/* Homogeneous, and a short last line padded with empty slots, so
                 every card is the same width and lines up with the one above. */}
              <GtkBox spacing={GALLERY_GAP} homogeneous vexpand={long.height(at) !== undefined}>
                {line.map((row) => {
                  const excerpt = bodyExcerpt(bodies?.[row.id], fields[0] ? titled(row, fields[0]) : undefined);
                  return (
                    <CardMenu key={row.id} {...menus.of(row.id)}>
                      <CardButton tint={tintClass(colorsOf(row).row, dark)} onActivate={onOpenBody ? () => onOpenBody(row.id) : undefined} cardRef={keys.cardRef(row.id)} onKey={keys.onKey(row.id)}>
                        <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                          {heroField ? <GalleryHero field={fieldMap.get(heroField)} value={row[heroField]} text={titled(row, heroField)} name={fields[0] ? titled(row, fields[0]) : ""} remoteImages={remoteImages} all={webPictures} /> : null}
                          <Card
                            row={row}
                            fields={fields}
                            fieldMap={fieldMap}
                            relatedTables={relatedTables}
                            onOpenRelation={onOpenRelation}
                            titled={!heroField}
                          />
                          {excerpt ? (
                            <GtkLabel
                              label={excerpt}
                              xalign={0}
                              wrap
                              lines={3}
                              ellipsize={Pango.EllipsizeMode.END}
                              maxWidthChars={1}
                              hexpand
                              cssClasses={[styles.excerpt]}
                            />
                          ) : null}
                        </GtkBox>
                      </CardButton>
                    </CardMenu>
                  );
                })}
                {canAdd && at === lines.length - 1 ? nextCard : null}
                {Array.from({ length: perRow - line.length - (canAdd && at === lines.length - 1 ? 1 : 0) }, (_, i) => (
                  <GtkBox key={`pad${i}`} />
                ))}
              </GtkBox>
            </GtkBox>
          );
        })}
      </GtkBox>
      {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </GtkScrolledWindow>
  );
}

/** Each field after a list's title has a place this wide, LIST_GAP from the one before, and the title is left at least LIST_TITLE. */
const LIST_FIELD = 140;
const LIST_GAP = 16;
const LIST_TITLE = 200;
/** A row's own, at its two sides (theme's listRow). */
const LIST_PADDING = 16;

export function ListView(props: CardViewProps) {
  const { view, rows, allRows, schema, bodies, onOpenBody, onUpdateView, onAddRow, relatedTables, onOpenRelation } = props;
  const menus = useCardMenus(props);
  const dark = useDark();
  const colorsOf = useRowColors(view, schema);
  const embedded = useEmbedded();
  // A row dropped on another takes its place in the view's order (orderMovedTo).
  const reorderable = !!onUpdateView;
  const fields = visibleFields(view, schema);
  const [titleField, ...rest] = fields;
  // As many as fit beside the title, from the first: the rest are on the row's page. None until the width is known.
  const [fitting, setFitting] = useState(0);
  const secondary = rest.slice(0, fitting);
  const fitInto = (width: number) => {
    const inside = width - (embedded ? 2 * (embedded.gutter ?? 0) : 24) - LIST_PADDING;
    setFitting(Math.max(0, Math.floor((inside - LIST_TITLE) / (LIST_FIELD + LIST_GAP))));
  };
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);
  const everyRow = groupedRows(view, rows, schema);
  // Embedded and cut to a count, only the first rows are drawn.
  const listed = everyRow.slice(0, drawnOf(embedded, embedded?.rows, everyRow.length));
  const [adding, setAdding] = useState<Adding | null>(null);
  const groupTitle = view.group ? (fieldMap.get(view.group.field)?.title ?? view.group.field) : "";
  const keys = useCardKeys({
    reveal: (id) => long.reveal(listed.findIndex((d) => d.row.id === id)),
    move: (id, key) => moveInColumns([listed.map((d) => d.row.id)], id, key),
    // Option/Alt+↑ ↓ moves the row, as dragging it does.
    onAltKey: (id, key) => {
      if (!onUpdateView || (key !== "ArrowUp" && key !== "ArrowDown")) return false;
      onUpdateView({ order: nudge(rows.map((r) => r.id), id, key === "ArrowUp" ? -1 : 1) });
      return true;
    },
  });

  // Embedded and asked for so many rows: as tall as they are (a group's heading with its first row), when there are more.
  const rowsBox = useRef<Gtk.Box | null>(null);
  const shownRows = embedded?.rows;
  const scroller = useEmbeddedScroller(
    embedded,
    shownRows === undefined
      ? null
      : () => {
          // Not every row of a long list is made: it knows where each is.
          if (long.endOf) return shownRows <= listed.length ? long.endOf(shownRows - 1) : null;
          const box = rowsBox.current;
          const last = box ? childAt(box, shownRows - 1) : null;
          if (!box || !last) return box && box.getFirstChild() ? null : undefined;
          if (!last.getNextSibling()) return null;
          return bottomIn(last, box);
        },
  );

  const long = useLongStack({
    rows: listed.length,
    count: listed.length,
    guess: 37,
    starts: listed.flatMap((d, i) => (d.starts ? [i] : [])),
    drawnAs: [titleField, ...secondary].join("\n"),
    scroller: scroller.ref,
    focused: () => {
      const id = keys.focused();
      const at = id === undefined ? -1 : listed.findIndex((d) => d.row.id === id);
      return at < 0 ? null : at;
    },
  });

  return (
    // EXTERNAL, not NEVER: the rows' least width isn't the window's, so it can be made narrower, and then they show fewer fields.
    <GtkScrolledWindow
      hexpand
      {...scroller}
      hscrollbarPolicy={Gtk.PolicyType.EXTERNAL}
      hadjustment={<GtkAdjustment onNotifyPageSize={(size) => fitInto(Math.floor(size ?? 0))} />}
    >
      <GtkBox ref={rowsBox} orientation={Gtk.Orientation.VERTICAL} {...viewMargins(embedded)}>
        {long.stack(listed.length).map(({ place, room }, at) => {
          // A box, as a margin can't be more than 32,767.
          if (place === undefined) return <GtkBox key={at === 0 ? "above" : `room ${at}`} heightRequest={room} />;
          const { row, starts } = listed[place]!;
          return (
            <GtkBox key={row.id} ref={long.boxRef(place, row.id)} orientation={Gtk.Orientation.VERTICAL} heightRequest={long.height(place) ?? -1}>
              {starts ? (
                <GtkLabel label={`${groupTitle} · ${starts.label}`} xalign={0} marginTop={14} marginBottom={6} marginStart={4} cssClasses={[styles.groupLabel]} />
              ) : null}
              <CardMenu {...menus.of(row.id)}>
                <CardButton
                  plain
                  fills={long.height(place) !== undefined}
                  tint={tintClass(colorsOf(row).row, dark)}
                  onActivate={() => onOpenBody?.(row.id)}
                  cardRef={keys.cardRef(row.id)}
                  onKey={keys.onKey(row.id)}
                  controllers={
                    reorderable ? (
                      <>
                        {dragRow(row.id)}
                        {dropRow((id) => id !== row.id && onUpdateView?.({ order: orderMovedTo(rows, id, row.id) }))}
                      </>
                    ) : undefined
                  }
                >
                  {/* The title at the start, with its page's badge; what else the list shows at the end, quieter. */}
                  <GtkBox spacing={LIST_GAP}>
                    <GtkBox spacing={6} hexpand>
                      <GtkLabel label={titled(row, titleField)} xalign={0} ellipsize={Pango.EllipsizeMode.END} cssClasses={[styles.listTitle]} tooltipText={titled(row, titleField)} />
                      {bodies?.[row.id] !== undefined ? <GtkLabel label="Page" cssClasses={[styles.bodyBadge]} valign={Gtk.Align.CENTER} /> : null}
                    </GtkBox>
                    {secondary.map((name) => (
                      // That wide whatever it holds: a long value would take the next one's place, and the title's. The value fills it, and
                      // what's left of the row is the title's, though a text asks to grow.
                      <AdwClamp key={name} hexpand={false} maximumSize={LIST_FIELD} tighteningThreshold={LIST_FIELD} widthRequest={LIST_FIELD} cssClasses={[styles.listSecondary]}>
                        <GtkBox>
                          <CellValue field={fieldMap.get(name)} value={row[name]} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={1} xalign={1} />
                        </GtkBox>
                      </AdwClamp>
                    ))}
                  </GtkBox>
                </CardButton>
              </CardMenu>
            </GtkBox>
          );
        })}
        {onAddRow ? <AddEntry label="+ New" onPress={() => setAdding({ title: "New", initial: {} })} /> : null}
      </GtkBox>
      {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </GtkScrolledWindow>
  );
}
