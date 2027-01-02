import { categoriesPatch, displayOf, rawChoices } from "@workspace.sh/table-core";
import { Fragment, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { focusInput } from "./focusInput";
import { KeyboardOnShow } from "./keyboardOnShow";
import type { ComponentProps, ReactNode } from "react";
import { html, css } from "react-strict-dom";
import { Tooltip } from "./internal/Tooltip";
import { Portal } from "./internal/Portal";
import {
  bodyExcerpt,
  describeCell,
  formulaErrorShow,
  fieldsByName,
  fittedRowHeight,
  heightForLines,
  linesNeeded,
  formatValue,
  DEFAULT_ROW_HEIGHT,
  groupLabel,
  groupedRows,
  shownTotal,
  pillFor,
  pillMarked,
  MARK_EXTRA_WIDTH,
  type Pill,
  type RelationLink,
  linesFor,
  columnWidths,
  COLUMN_HAPTIC_POINTS,
  FIT_READ_ROWS,
  fittedColumnWidth,
  longestOf,
  shownLength,
  spreadPlaces,
  resizedColumnWidth,
  rowHeightOf,
  snappedRowHeight,
  ADD_FIELD_WIDTH,
  MIN_RESIZED_COLUMN_WIDTH,
  rowNumberWidth,
  SQUEEZED_CELL_WIDTH,
  squeezedWidthOf,
  roomiestWidthOf,
  MAX_ROW_HEIGHT,
  MIN_ROW_HEIGHT,
  TOTAL_LABELS,
  TOTAL_NAMES,
  totalKindsFor,
  totalFor,
  visibleFields,
  pillColors,
  EMPTY_TEXT,
} from "./display";
import type { ViewProps } from "./viewProps";
import { choiceDot } from "./choiceDots";
import { choiceLook, choiceOptions } from "./choiceLook";
import { useChoicePictures } from "./useChoicePictures";
import type { LinkedRow } from "./linkedRows";
import { useLinkedRows } from "./useLinkedRows";
import { ChoiceMark, MARK_WIDTH, markSize } from "./internal/ChoiceMark";
import { MenuList, type MenuKeyEvent } from "./internal/MenuList";
import { cellFormulaText, commitDraft, storedAsTyped, currencySymbolOf, FORMULA_PREFIX, draftOf, ownFormula, ownNote, type CellFormulaEntry, editorKind, inputKind, listFromText, listItems, listText, listToggled, relatesMany, relationOptions, relationToggled, type Commit } from "./cellEdit";
import { useTyped } from "./typing";
import { isBlankValue } from "./fieldEdit";
import { explainFormula, FORMULA_DIALECT, formulaDraftOf, formulaInputCells, viewGrid } from "./formulaCell";
import { useCellEditor, type CellEditSession } from "./cellEditor";
import {
  BOARD_GAP,
  boardColumns,
  boardCardMove,
  calendarBounds,
  calendarDate,
  cardFields,
  columnOf,
  columnValue,
  dateKey,
  GALLERY_GAP,
  galleryLayout,
  initialMonth,
  localDay,
  monthGrid,
  monthGridWeeks,
  orderAfterDrop,
  orderMovedTo,
  orderSwapped,
  rowTitle,
  columnLabel,
  slotNear,
} from "./cards";
import {
  agendaDays,
  calendarEntries,
  dayTimeline,
  daysBetween,
  entriesOn,
  hiddenOnDay,
  hourWindow,
  isTimed,
  moveEntry,
  resizeEntry,
  retimeEntry,
  stepRange,
  monthAtPosition,
  monthPosition,
  monthsAround,
  MONTHS_EITHER_SIDE,
  monthStart,
  pickerYears,
  weekDays,
  weekSegments,
  type CalendarEntry,
  type CalendarRange,
  type WeekSegment,
} from "./calendar";
import { CalendarJump } from "./internal/CalendarJump";
import { monthNames } from "./formWords";
import { CalendarRangeInBar, setCalendarRange, useAskedOfView, useCalendarRange } from "./viewMemory";
import type { CellCheck } from "./cellCheck";
import { useDirection, useDisplaySettings } from "./DisplaySettings";
import { useHaptics } from "./Haptics";
import { fieldHint, fieldHintText } from "./fieldHintFacts";
import { FieldHint, Hinted } from "./FieldHint";
import { ErrorMark } from "./internal/ErrorMark";
import { NearCard } from "./internal/NearCard";
import { NearPage } from "./internal/NearPage";
import { PictureMark } from "./internal/PictureMark";
import { isImageFile, useAttachmentUrl } from "./Attachments";
import { AttachmentImage } from "./internal/AttachmentImage";
import {
  applyGroup,
  completeSeconds,
  effectiveAlign,
  enumOptions,
  columnLetter,
  computeRows,
  coordinateOf,
  formatValue as formatCellValue,
  FormulaError,
  hasColorRules,
  memoryViewRows,
  mergedBlocks,
  rowColors,
} from "@workspace.sh/table-core";
import { rowLayout, type RowMark } from "./rowLayout";
import { useViewFacts, useViewWindow } from "./useViewRows";
import type {
  EnumColor,
  RowColors,
  SheetRef,
  ViewTotal,
  Field,
  FieldAlignment,
  ParsedTable,
  Row,
  TableSchema,
  View,
} from "@workspace.sh/table-core";
import {
  AddFieldButton,
  FormulaCellPanel,
  SchemaFieldEditor,
} from "./SchemaEditor";
import { measureAnchor, type AnchorRect } from "./internal/measureAnchor";

/** No place yet: for field settings shown apart from the header, which don't point at it. */
const NO_ANCHOR: AnchorRect = { top: 0, left: 0, width: 0, height: 0 };
/** Whether a cell of this field can hold a formula of its own (D52): a typed value, not a date, a choice or a link. */
const takesCellFormula = (field: Field | undefined): boolean => {
  if (!field || field.computed) return false;
  const kind = inputHints(field).kind;
  return editorKind(field) === "text" && kind !== "date" && kind !== "time" && kind !== "datetime";
};
/** How a formula is typed: plain text, no capitals or corrections. */
const FORMULA_INPUT: InputHints = { kind: "text", autocapitalize: "none", autocorrect: false, enter: "done" };
import { useContainerWidth } from "./internal/useContainerWidth";
import { useDropTargets } from "./internal/useDropTargets";
import { DragHandle, dragsBySystem, type DragEvent } from "./internal/DragHandle";
import { edgeSpeed } from "./internal/edgeSpeed";
import { HScroll } from "./internal/HScroll";
import { FollowsMonth, MonthPager } from "./internal/MonthPager";
import { SnapHScroll, type CarouselPager } from "./internal/SnapHScroll";
import { PageScrollContext } from "./pageScroll";
import { usePinnedAdd } from "./pinnedAdd";
import { animateNextLayout } from "./internal/animateNextLayout";
import { HOVERS, RESIZE_BY_LINES } from "./internal/hovers";
import { GridKeys, type GridKeysHandle } from "./internal/GridKeys";
import { Bleed, GutterSpacer } from "./internal/Bleed";
import { PageGutter } from "./pageGutter";
import { onWindowResize } from "./internal/onWindowResize";
import { useCompactSide, useCompactViewport, useViewportWidth } from "./internal/useViewportWidth";
import { PLATFORM_OS } from "./internal/platformOS";
import { shownText, tabSeparated } from "./cellCopy";

// iOS and the Mac: each cell has its own menu, about what was pressed (the cell, or the selection
// it's in), and a header's or a row number's menu is about its column or row (#917). Elsewhere a
// row's menu is still the row's, until those platforms have whole-row and column selection.
import { passThrough } from "./internal/passThrough";
import { PageReveal } from "./pageReveal";
import { Select, Toggle } from "./PlatformControls";

import { moveInColumns, moveInGrid, nudge } from "./cardNav";
import { afterEdit, cellPicks, gridKey, mirroredKey } from "./gridNav";
import { arrowFrom, blockAt, isOneCell, rangeSpan, snapToBlock, type Place, type Span } from "./cellRange";
import { BottomSheet } from "./internal/BottomSheet";
import {
  firstDayOfWeek,
  monthNameLong,
  rotateWeekdays,
  weekdayNamesShort,
} from "./internal/calendarLocale";
import { rowNumber } from "./sheets";
import { adoptSystemColors } from "./internal/systemColors";
import { CellLink } from "./internal/CellLink";
import { inputHints, type InputHintKind, type InputHints } from "./inputHints";
import { applyKeyboard, cellInputFit, inputAttributes } from "./internal/inputAttributes";
import { usePlatformControls } from "./PlatformControls";
import { cardActions, cellActions, columnActions, columnsActions, groupActions, rangeActions, rowActions, rowsActions, type SelectOption } from "./controlSlots";
import { AddRow, type Adding } from "./AddRow";
import { frozenColumnsOf, hiddenPatch } from "./viewEdit";
import { SPAN_GAP } from "./internal/spanGap";
import { RowList, type RowListHandle } from "./internal/RowList";
import { Icon } from "./internal/Icon";

/** A read-only control's change: none comes, and one that did would change nothing. */
const IGNORED = (): void => {};

/**
 * Minimum readable column width. On narrow viewports (mobile portrait)
 * every cell renders at this exact width and the table extends past the
 * viewport → horizontal scroll. On wide viewports (macOS / web) we
 * compute `Math.max(MIN_CELL_WIDTH, viewport / ncols)` so columns fill
 * the available width Airtable-style instead of leaving empty space.
 */
const MIN_CELL_WIDTH = 180; // MIN_CELL_WIDTH in display.ts, restated for StyleX

/**
 * Viewport breakpoint for touch-first UX. Below this width:
 *   - Board view becomes a column carousel (one column per viewport
 *     with a peek of the next).
 *   - DragHandle requires a long-press to activate (so a casual swipe
 *     navigates columns instead of triggering a drag).
 * Picked at 720pt to capture phone-portrait + phone-landscape and
 * tablet-portrait. Above this, the mouse / wide-screen UX takes over.
 */
const TOUCH_VIEWPORT_MAX = 720;
// A board's carousel while a card is dragged: within this far of the
// screen's edge the card pages it that way, first after a moment held
// there (so passing through doesn't), then again at a steady pace.
const CAROUSEL_EDGE = 44;
const CAROUSEL_PAGE_FIRST_MS = 450;
const CAROUSEL_PAGE_AGAIN_MS = 800;
// How long a page's animated scroll takes to settle before measuring again.
const CAROUSEL_SETTLE_MS = 350;
// How long measuring the columns and cards again takes to come back.
const CAROUSEL_MEASURED_MS = 60;
// After a page turn, a column whose cards end above this far into what's on
// screen is scrolled into view; an empty one, so this much of it shows.
const CAROUSEL_IN_VIEW = 48;
const CAROUSEL_EMPTY_COLUMN_SHOWN = 120;
// A dragged card or row's floating copy.
const GHOST_WIDTH = 240;
const TOUCH_DRAG_LONGPRESS_MS = 300;
// A dragged card scrolls the page within this far of its top (under the
// navigation bar) or bottom (under the toolbar), this far each frame, and
// the cards are measured again every so many frames.
const PAGE_EDGE_TOP = 150;
const PAGE_EDGE_BOTTOM = 130;
const PAGE_EDGE_STEP = 5;
const PAGE_EDGE_MEASURE_EVERY = 8;
// A card held at an edge on a Mac: how often it scrolls, and how many of those between measuring.
const EDGE_HOLD_MS = 16;
const EDGE_HOLD_MEASURE_EVERY = 4;

// CELL_LINE_HEIGHT in display.ts, which linesFor divides by. Restated here
// because StyleX compiles css.create from values in this file only.
const CELL_LINE_HEIGHT = 20;

/**
 * Whether the browser's window size can be read, to keep a popover on
 * screen. React Native has a `window` (its global) without innerWidth, so
 * a popover there keeps its unclamped position rather than NaN.
 */
function hasWindowSize(): boolean {
  return typeof window !== "undefined" && typeof window.innerWidth === "number";
}

/** "+ New row" and its like: a place something could go, quieter than what's in the file and still read (4.5:1). */
const ADD_COLOR = { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8e8e93" };
/** A group's heading band, above its first row (the row list adds it, with its border, to that row's height). */
const GROUP_ROW_HEIGHT = 32;
/** How soon a row just added is drawn, to open for typing: one drawn again later than that isn't new. */
const OPENS_WITHIN_MS = 1500;
/** How long after a new row is drawn its first cell opens, on native: the page is on its way to it. */
const OPENS_AFTER_MS = 120;
/** "+ New row": the band under the last row, and under a group's last, where it's part of that row's item in the list. */
const NEW_ROW_HEIGHT = 44;
/** The line under each row (tableRow's borderBottomWidth). */
const ROW_BORDER = 1;
/** The colour of a row's rule and a column's line (tableRow, tableCellSeparator), for what's drawn outside StyleX. */
const RULE = { light: "#e5e5ea", dark: "#26262b" };
/** The line at the frozen column's end (frozenEdge's borderInlineEndWidth). */
const FROZEN_EDGE = 1;

/** A board column's width: one width, whatever the board's, so a scroll comes to rest on one (with BOARD_GAP between). */
const BOARD_COLUMN_WIDTH = 280;

const CELL_MENUS = PLATFORM_OS === "ios" || PLATFORM_OS === "macos";

/** From a row's bottom to the column grip's middle, at least: half the grip (14), the end dot's half with its rim (8), and a gap (6). */
const COLUMN_GRIP_CLEAR = 28;

const styles = css.create({
  // Table
  tableWithAdd: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 4,
    // The selected cell shows where the keyboard is; no ring round it all.
    outlineStyle: "none",
  },
  /** A card with the keyboard: the same blue as a selected cell. */
  cardFocused: {
    borderRadius: 10,
    boxShadow: "0 0 0 2px #0a84ff",
  },
  /** A list row with the keyboard: inset, as rows sit edge to edge. */
  listItemFocused: {
    boxShadow: "inset 0 0 0 2px #0a84ff",
  },
  /** The selected cell: an inset ring, inside the cell's own borders. */
  cellSelected: {
    boxShadow: "inset 0 0 0 2px #0a84ff",
  },
  // A cell a fix just changed: the system's green, bright, fading out in steps (FLASH_STEPS).
  cellFlash0: { backgroundColor: "rgba(48, 209, 88, 0.62)" },
  cellFlash1: { backgroundColor: "rgba(48, 209, 88, 0.46)" },
  cellFlash2: { backgroundColor: "rgba(48, 209, 88, 0.3)" },
  cellFlash3: { backgroundColor: "rgba(48, 209, 88, 0.16)" },
  tableGrow: {
    flex: 1,
    minWidth: 0,
  },
  // Edge to edge: the frame is as wide as its columns, inside the
  // sideways scroller, rather than the scroller inside the frame.
  tableFit: {
    flexShrink: 0,
  },
  // Edge to edge, the panes are as wide and tall as their rows: flex: 1
  // would start them from nothing inside a scroller sized by its content.
  tablePaneFit: {
    display: "flex",
    flexDirection: "column",
  },
  // Edge to edge, filling the width: grown to what's around it.
  fitGrow: {
    flexGrow: 1,
  },
  bleedRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
  },
  // What the columns share when the frame scrolls: the page's width.
  // Measured on a line with no height.
  measureRow: {
    height: 0,
    overflow: "hidden",
  },
  // Where a column's fit is measured: laid out, never seen or touched.
  fitClip: {
    position: "absolute",
    width: 0,
    height: 0,
    overflow: "hidden",
    opacity: 0,
    pointerEvents: "none",
  },
  fitRoom: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    flexShrink: 0,
    width: 4000,
  },
  fitColumn: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
  },
  /** "+ Field" under an edge-to-edge grid. */
  // "+ New" under a calendar's day, a board's column, a gallery and a list.
  addEntry: {
    minHeight: 44,
    fontWeight: "500",
    alignSelf: "stretch",
    paddingInline: 12,
    borderRadius: 8,
    borderWidth: 0,
    backgroundColor: { default: "transparent", ":hover": "rgba(128, 128, 128, 0.12)" },
    color: ADD_COLOR,
    fontSize: 14,
    textAlign: "start",
    cursor: "pointer",
  },
  // A gallery's: the next card's place, outlined, never filled as a card is.
  addCard: {
    minHeight: 64,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3c" },
    borderRadius: 12,
    paddingBlock: 22,
    textAlign: "center",
  },
  addFieldBelow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 8,
  },
  /**
   * The "+" for a new field: a narrow header cell of its own after the
   * last column, part of the table's width as any column is, with nothing
   * under it. It takes its width from the columns (`ADD_FIELD_WIDTH`), so
   * it sits on no column's title or resize edge, and the table still ends
   * where its frame does.
   */
  headerAddCell: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  table: {
    display: "flex",
    flexDirection: "column",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    borderRadius: 8,
    overflow: "hidden",
  },
  // Two-pane layout: frozen primary column on the left, horizontally
  // scrollable rest on the right. Lets phones (and wide tables on
  // desktop) keep the primary field visible while panning through
  // other columns — Airtable / Numbers / Sheets pattern.
  tablePanes: {
    display: "flex",
    flexDirection: "row",
  },
  tableFrozenColumn: {
    display: "flex",
    flexDirection: "column",
  },
  // The line between the frozen column and the scrolling pane. On the
  // frozen pane's rows, not the pane, so it stops at the last row: the
  // "+ New row" band under it is open space, not another row.
  // The column lines' strips (columnLines): a row over the pane laid out as
  // its rows are, a slot for each column that clicks pass through, each
  // strip a zero-width line at its slot's end, its handle on the end edge as
  // a header's is. Laid out with the columns, the lines move with them as a
  // window is resized, not once the table is measured again.
  columnLines: {
    position: "absolute",
    top: 0,
    bottom: 0,
    insetInlineStart: 0,
    insetInlineEnd: 0,
    display: "flex",
    flexDirection: "row",
    zIndex: 4,
  },
  columnLineSlot: {
    position: "relative",
    flexShrink: 0,
  },
  columnLine: {
    position: "absolute",
    top: 0,
    bottom: 0,
    insetInlineEnd: 0,
    width: 0,
    pointerEvents: "auto",
  },
  // The frozen column's rows end in its line (frozenEdge).
  columnLinesEnd: (w: number) => ({
    marginInlineEnd: w,
  }),
  frozenEdge: {
    borderInlineEndWidth: 1,
    borderInlineEndStyle: "solid",
    borderInlineEndColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  // The pane beside the frozen column. A flex item grows to fit its
  // content unless told it may shrink; without minWidth 0 it takes the
  // whole table's width, HScroll inside it never overflows, and the
  // table's rounded overflow: hidden cuts the far columns off.
  tableScrollBeside: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
  // Beside the frozen column: as wide as its columns' shares (`grow`, one
  // each) and what it holds at a fixed width (`basis`).
  paneShare: (grow: number, basis: number) => ({
    flexGrow: grow,
    flexShrink: 1,
    flexBasis: basis,
  }),
  // The frozen column, when its column shares the width: one share, on what
  // it holds at a fixed width (`basis`: row numbers, its line); never
  // narrower than a column can be squeezed to.
  frozenShare: (basis: number, least: number, grow: number) => ({
    flexGrow: grow,
    flexShrink: 0,
    flexBasis: basis,
    minWidth: least,
  }),
  // The columns that scroll are never narrower than they can be squeezed
  // to: past that, the pane is wider than its frame and scrolls.
  paneLeast: (w: number) => ({
    minWidth: w,
  }),
  tableScrollPane: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    // The HScroll wrapper handles the actual horizontal scroll;
    // this is the column-of-rows it contains.
  },
  // Dynamic cell width — computed per-render from viewport width / ncols.
  // Applied at use-site to both header and body cells so columns align.
  cellWidth: (w: number) => ({
    width: w,
  }),
  // A table grows with its space only as far as its columns' natural widths.
  frameMost: (w: number) => ({
    maxWidth: w,
  }),
  // A column that shares the table's width with the others nobody resized,
  // in the layout: it follows the window as it's resized, in the same pass
  // as the text around it, rather than once the table is measured again.
  // Never narrower than `least` (as narrow as a column can be squeezed):
  // past that, it holds its width and the columns beside the frozen one scroll.
  // No width of its own (width and basis 0), so what's in a cell never
  // widens it: every row of a table shares its width the same way, its
  // header, its rows and its totals alike, whatever each holds.
  // Columns grow by their natural widths (`grow`), so a frame as wide as
  // those (`frameMost`) has each at its own.
  columnShare: (least: number, grow: number) => ({
    flexGrow: grow,
    flexShrink: 1,
    flexBasis: 0,
    width: 0,
    minWidth: least,
  }),
  // A column's header slot (headerCell): what's in it is as wide as it is.
  headerSlot: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    flexShrink: 0,
  },
  // A header in its slot: as tall as the header row.
  slotFill: {
    flexGrow: 1,
  },
  // A row that stops short of the "+" column after it.
  rowStopsBefore: (w: number) => ({
    marginInlineEnd: w,
  }),
  rowHeight: (h: number) => ({
    height: h,
  }),
  positioned: {
    position: "relative",
  },
  // Native: the frozen column over the pane beside it, so its line's strip, which
  // reaches past its edge, isn't under the pane's first cells.
  frozenOverPane: {
    position: "relative",
    zIndex: 5,
  },
  // A Sheet view's merged cells (D58): a place of no height where the rows
  // start, and each block a box over its cells, placed from there.
  mergeLayer: {
    position: "relative",
    height: 0,
    zIndex: 2,
  },
  // A block's place: it paints nothing of its own (the cells under it are
  // blank, with no lines between them), so it sits on whatever the table does.
  mergeBox: {
    position: "absolute",
  },
  // The block's cell, at the block's size.
  blockCell: {
    height: "100%",
  },
  blockSize: (width: number, height: number) => ({
    width,
    height,
  }),
  // A row a block runs down past: its rule is its cells' (cellLineBelow), so none runs under the block.
  rowLinesByCells: {
    borderBottomWidth: 0,
  },
  cellLineBelow: {
    borderBottomWidth: ROW_BORDER,
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  // A range of cells selected (cellRange): a ring round it, tinted inside,
  // as a spreadsheet's selection is. Touches go through it to the cells.
  // A selected column's header, or a selected row's number: tinted as the range is.
  lineSelected: {
    backgroundColor: {
      default: "rgba(10, 132, 255, 0.14)",
      "@media (prefers-color-scheme: dark)": "rgba(10, 132, 255, 0.28)",
    },
  },
  rangeRing: {
    position: "absolute",
    boxSizing: "border-box",
    borderWidth: 1.5,
    borderStyle: "solid",
    borderColor: "#0a84ff",
    backgroundColor: {
      default: "rgba(10, 132, 255, 0.05)",
      "@media (prefers-color-scheme: dark)": "rgba(10, 132, 255, 0.12)",
    },
    pointerEvents: "none",
  },
  // Where a selected block's grips hang from: its bottom edge (rowGripAnchor's, for a block).
  blockGripAnchor: (top: number) => ({
    position: "absolute",
    top,
    insetInlineStart: 0,
    height: 0,
    zIndex: 3,
  }),
  // A corner of the selection, on touch: a dot to drag the range out by, as Numbers has.
  rangeDotAt: (left: number, top: number) => ({
    position: "absolute",
    insetInlineStart: left - 22,
    top: top - 22,
    zIndex: 4,
  }),
  rangeDotHit: {
    width: 44,
    height: 44,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  // Solid, with a rim of the page's colour, so it reads as something to take hold of (as Numbers' does).
  rangeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#1c1c1e",
    },
    backgroundColor: "#0a84ff",
  },
  // Held: larger, so the finger on it doesn't hide that it's been taken.
  rangeDotHeld: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  mergeAt: (left: number, top: number, width: number, height: number) => ({
    insetInlineStart: left,
    top,
    width,
    height,
  }),
  // The header and a view's frozen rows (D58), over the rows scrolled up
  // under the page's top: a place of no height that stays at the top of
  // whatever scrolls the table, and the band hung from it. A page with a bar
  // of its own over what it scrolls says how tall it is (--page-top), and the
  // band stays under it.
  bandAnchor: {
    position: "sticky",
    top: "var(--page-top, 0px)",
    height: 0,
    zIndex: 6,
  },
  band: {
    position: "absolute",
    top: 0,
    insetInlineStart: 0,
    insetInlineEnd: 0,
    overflow: "hidden",
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#0e0e10",
    },
    boxShadow: "0 2px 4px rgba(0, 0, 0, 0.12)",
    pointerEvents: "none",
  },
  bandRow: {
    display: "flex",
    flexDirection: "row",
  },
  // Edge to edge on the web, what's over the table's sideways scroller (its
  // header band): as tall as the table, and as wide as what it shows.
  edgeHolder: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
  edgeOver: {
    position: "absolute",
    top: 0,
    bottom: 0,
    insetInlineStart: 0,
    insetInlineEnd: 0,
    pointerEvents: "none",
    zIndex: 6,
  },
  bandFrozen: {
    flexShrink: 0,
  },
  bandRest: {
    flexGrow: 1,
    minWidth: 0,
    overflow: "hidden",
  },
  // On the web the table clips without being a place that scrolls, so the band can stay at the top.
  tableClips: {
    overflow: "clip",
  },
  // A line of no height under the selected row, outside its row-actions
  // wrapper, that the grip hangs from. On iOS that wrapper is a native
  // context-menu view, which takes no touch outside its bounds, so a grip
  // inside the row couldn't be touched below the row's edge.
  rowGripAnchor: {
    position: "relative",
    height: 0,
    zIndex: 3,
  },
  // A selected row's grip, straddling its bottom edge under the selected
  // cell (rowGripAt).
  rowGripAt: (x: number) => ({
    insetInlineStart: x,
  }),
  rowGripSlot: {
    position: "absolute",
    bottom: -17,
    zIndex: 3,
  },
  // Room for a finger around the pill: 52 by 34, centred on the row's edge.
  rowGripHit: {
    paddingBlock: 10,
    paddingInline: 12,
    cursor: "row-resize",
  },
  rowGrip: {
    width: 28,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#0a84ff",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  rowGripBar: {
    width: 12,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: "#ffffff",
  },
  // A selected cell's column grip (columnGrip): the row's grip on its side,
  // straddling the cell's end edge at the row's middle.
  columnGripAt: (x: number, bottom: number) => ({
    insetInlineStart: x,
    bottom,
  }),
  columnGripSlot: {
    position: "absolute",
    zIndex: 3,
  },
  // Room for a finger around the pill: 38 by 48, centred on the cell's edge.
  columnGripHit: {
    paddingBlock: 10,
    paddingInline: 12,
    cursor: "col-resize",
  },
  columnGrip: {
    width: 14,
    height: 28,
    borderRadius: 7,
    backgroundColor: "#0a84ff",
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  columnGripBar: {
    width: 1.5,
    height: 12,
    borderRadius: 1,
    backgroundColor: "#ffffff",
  },
  // The grabbers look (the "Resize handles" display setting): the pill's
  // place, left clear but for a short bar like an iOS sheet's grabber,
  // ringed in the page's colour so it reads over whatever is under it.
  gripClear: {
    backgroundColor: "transparent",
  },
  rowGrabber: {
    width: 26,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: "#0a84ff",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#000000",
    },
  },
  columnGrabber: {
    width: 9,
    height: 26,
    borderRadius: 4.5,
    backgroundColor: "#0a84ff",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#000000",
    },
  },
  // Beside the pill, out of the flow, so the pill stays put as it appears.
  rowGripLabel: {
    position: "absolute",
    bottom: 5,
    insetInlineStart: "100%",
    whiteSpace: "nowrap",
    fontSize: 11,
    fontWeight: 600,
    color: "#ffffff",
    backgroundColor: "#0a84ff",
    borderRadius: 6,
    paddingInline: 6,
    paddingBlock: 2,
  },
  // The same while a row's line is dragged: at the start of the row, just
  // above the line.
  rowLineLabel: {
    bottom: 8,
    insetInlineStart: 8,
  },
  /** A value that can't wrap: one line, cut short with an ellipsis. */
  oneLine: {
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    lineHeight: `${CELL_LINE_HEIGHT}px`,
  },
  /** Cell text shows only the lines its row has room for. */
  // lineClamp becomes numberOfLines on native (with an ellipsis); on
  // web it doesn't take effect, so maxHeight stops the text at the last
  // whole line instead.
  clamp: (n: number) => ({
    lineClamp: n,
    overflow: "hidden",
    minWidth: 0,
    lineHeight: `${CELL_LINE_HEIGHT}px`,
    maxHeight: n * CELL_LINE_HEIGHT,
  }),
  tableRow: {
    display: "flex",
    flexDirection: "row",
    borderBottomWidth: ROW_BORDER,
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  tableRowLast: {
    borderBottomWidth: 0,
  },
  // Edge to edge, the header row is the frame's top: its background takes
  // the frame's corners (the frame's radius less its border), which on the
  // Mac the frame doesn't clip it to.
  tableHeaderRound: {
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
  },
  tableHeaderRow: {
    backgroundColor: {
      default: "#f5f5f7",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
  },
  tableCell: {
    // Width comes from `cellWidth()` function-style — dynamic per render
    // so cells fill wide viewports (macOS / web) and snap to
    // MIN_CELL_WIDTH on mobile (triggering horizontal scroll). Static
    // structural styles only here; width applied at use-site.
    flexShrink: 0,
    flexGrow: 0,
    overflow: "hidden",
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    paddingInline: 16,
    paddingBlock: 10,
    minHeight: 40,
    fontSize: 13,
    boxSizing: "border-box",
    // Base text color for cell content. RN's Text inherits color from
    // a parent Text (which `html.span` renders to on native), so the
    // unstyled value span inside CellValue picks this up. Without it,
    // RSD falls back to a static "black" default that doesn't adapt to
    // appearance and renders invisibly on dark backgrounds.
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    // An inset ring when the cell contains a focused descendant (i.e. the
    // input is open). Indicator lives on the cell, not on the input, so
    // the input itself can stay layout-neutral and the text doesn't shift
    // on edit-mode swap. :focus-within is CSS-only — RN port via the same
    // useFocused hook pattern documented in strict.css.
    ":focus-within": {
      // The same ring as a selected cell: editing is the selected cell
      // with a caret in it, as in Sheets.
      boxShadow: "inset 0 0 0 2px #0a84ff",
    },
  },
  tableCellAlignCenter: {
    justifyContent: "center",
    textAlign: "center",
  },
  tableCellAlignEnd: {
    justifyContent: "flex-end",
    textAlign: "end",
  },
  /** A formula cell can be clicked to see how it was worked out. */
  formulaCellClickable: {
    cursor: "pointer",
  },
  /** The column a formula belongs to, while one of its cells is open. */
  formulaColumnTint: {
    backgroundColor: {
      default: "rgba(10, 132, 255, 0.06)",
      "@media (prefers-color-scheme: dark)": "rgba(10, 132, 255, 0.10)",
    },
  },
  /** The cell that was opened. */
  formulaCellActive: {
    boxShadow: "inset 0 0 0 2px #0a84ff",
  },
  /** A cell the open formula reads, in the same row. */
  formulaInputCell: {
    boxShadow: "inset 0 0 0 1px rgba(10, 132, 255, 0.7)",
    backgroundColor: {
      default: "rgba(10, 132, 255, 0.10)",
      "@media (prefers-color-scheme: dark)": "rgba(10, 132, 255, 0.16)",
    },
  },
  tableCellSeparator: {
    borderInlineEndWidth: 1,
    borderInlineEndStyle: "solid",
    borderInlineEndColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  tableHeaderCell: {
    // One line, always: a header that wraps is taller than the frozen
    // pane's, and every row below it then sits out of line.
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },

  // Board
  board: {
    display: "flex",
    flexDirection: "row",
    gap: 12,
    overflowX: "auto",
    paddingBottom: 8,
  },
  // One width, whatever the board's: a narrower window shows fewer of them
  // and the board scrolls, rather than every card wrapping again as the
  // window is resized.
  boardColumn: {
    display: "flex",
    flexDirection: "column",
    width: BOARD_COLUMN_WIDTH,
    flexShrink: 0,
    padding: 12,
    borderRadius: 8,
    backgroundColor: {
      default: "#f5f5f7",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: "transparent",
    gap: 8,
  },
  // Used when the board renders as a column carousel on narrow
  // viewports — the column takes a fixed width sized to ~84% of the
  // viewport so the next column peeks. min/max from `boardColumn`
  // would hold it at 280, which defeats the purpose; override.
  boardColumnCarouselWidth: (w: number) => ({
    // The width includes the padding and border, so a column is as wide
    // as the snap step expects and the next one peeks. Measured on iOS,
    // content-box made each column 28pt wider: the next never showed, and
    // each swipe landed further off its column.
    boxSizing: "border-box",
    minWidth: w,
    maxWidth: w,
    width: w,
  }),
  boardColumnDropTarget: {
    borderColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
  },
  boardCardWrapper: {
    display: "flex",
    flexDirection: "column",
  },
  cardDragging: {
    opacity: 0.4,
  },
  listItemDragging: {
    opacity: 0.4,
  },
  // Board drop position: a line above or below the card under the pointer.
  dropBefore: {
    boxShadow: "0 -3px 0 0 #3478f6",
  },
  dropAfter: {
    boxShadow: "0 3px 0 0 #3478f6",
  },
  listItemDropTarget: {
    borderTopWidth: 2,
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
  },
  draggableHandle: {
    cursor: "grab",
  },

  // Floating ghost — follows the pointer during drag. Rendered via portal
  // so it escapes any clipping ancestor (e.g. table's rounded corners).
  ghost: {
    position: "fixed",
    zIndex: 100,
    pointerEvents: "none",
    width: 240, // GHOST_WIDTH
    opacity: 0.95,
    borderRadius: 8,
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.25)",
    transform: "rotate(-2deg)",
  },
  ghostPosition: (x: number, y: number) => ({
    left: x,
    top: y,
  }),
  ghostListRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#1c1c1e",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    fontSize: 13,
    fontWeight: "500",
  },
  boardColumnHeader: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
    paddingInline: 4,
    marginBottom: 4,
  },
  boardColumnMark: { marginInlineEnd: 6 },
  boardCount: {
    marginInlineStart: 6,
    fontSize: 11,
    fontWeight: "400",
  },
  /** Under a cut column's cards: how many more it has. */
  boardMore: {
    paddingInlineStart: 4,
    fontSize: 11,
    fontWeight: "400",
    // Said outright, as a card's labels are: text on native takes no colour from what holds it, so it was black on the dark column.
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },

  // Gallery
  // One wrapping container, half a gap past each side (each card has half a gap either side of it).
  gallery: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 12,
    marginInline: -6,
  },
  // A card's share of its row: a percentage (galleryShareOf), less half a gap either side.
  galleryShare: { paddingInline: 6, boxSizing: "border-box", display: "flex", flexDirection: "column" },
  galleryShareOf: (width: string) => ({ width }),
  // Not yet measured, with no gallery's width to go by: not shown, rather than one card to a row.
  unmeasured: { opacity: 0 },
  /** A gallery card: no line around it, a soft fill, its picture to its edges. */
  galleryCardLook: {
    display: "flex",
    flexDirection: "column",
    // As tall as the row's tallest card, so a row's cards line up.
    flexGrow: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: {
      default: "#f2f2f7",
      ":hover": { default: "#e9e9ef", "@media (prefers-color-scheme: dark)": "#27272b" },
      "@media (prefers-color-scheme: dark)": "#1c1c1f",
    },
  },
  galleryPictureButton: { display: "flex", padding: 0, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  galleryPicture: { width: "100%", aspectRatio: "16 / 9", objectFit: "cover" },
  // Where a card's picture would be when it has none: the same size, so every card's heading starts at one height.
  // A picture on the web not yet loaded: its mark over the website it would come from.
  galleryWebPicture: { flexDirection: "column", gap: 6 },
  galleryLoadChip: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    columnGap: 6,
    paddingInline: 10,
    paddingBlock: 5,
    borderRadius: 8,
    backgroundColor: {
      default: "rgba(118, 118, 128, 0.12)",
      "@media (prefers-color-scheme: dark)": "rgba(118, 118, 128, 0.24)",
    },
  },
  galleryLoadChipText: {
    fontSize: 15,
    color: {
      default: "#3c3c43",
      "@media (prefers-color-scheme: dark)": "#ebebf5",
    },
  },
  galleryWebHost: {
    fontSize: 13,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  galleryNoPicture: {
    width: "100%",
    aspectRatio: "16 / 9",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    paddingInline: 12,
    boxSizing: "border-box",
    borderWidth: 0,
    fontSize: 13,
    overflow: "hidden",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8e8e93" },
    backgroundColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262a" },
  },
  galleryAddPicture: { cursor: "pointer" },
  galleryBody: { display: "flex", flexDirection: "column", gap: 3, paddingInline: 12, paddingTop: 10, paddingBottom: 12 },
  galleryTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  galleryMeta: { display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 2 },
  galleryMetaDot: { fontSize: 12, color: { default: "#5f5f64", "@media (prefers-color-scheme: dark)": "#a1a1a6" } },
  galleryMetaItem: { display: "flex", flexDirection: "row", alignItems: "baseline", columnGap: 6, minWidth: 0, flexShrink: 1 },
  // The values' own colour: plain text in a cell takes its colour from what holds it.
  galleryMetaValue: { fontSize: 12, minWidth: 0, flexShrink: 1, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#aeaeb2" } },
  galleryUnavailable: { display: "flex", flexDirection: "row", alignItems: "center", columnGap: 6 },
  galleryUnavailableText: {
    fontSize: 15,
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#98989d" },
  },
  galleryCardHero: {
    fontSize: 12,
    lineHeight: 1.4,
    color: {
      default: "#3c3c43",
      "@media (prefers-color-scheme: dark)": "#c7c7cc",
    },
    marginBottom: 6,
    paddingInline: 4,
    paddingBlock: 4,
  },

  // List
  list: {
    display: "flex",
    flexDirection: "column",
  },
  listItem: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    paddingBlock: 10,
    paddingInline: 12,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    gap: 12,
  },
  // Touch-viewport variant — Apple HIG minimum tap target is 44pt
  // (Android Material is 48dp; 44 covers both). Spread alongside
  // `listItem` on narrow viewports.
  listItemTouch: {
    minHeight: 44,
    paddingBlock: 12,
  },
  listItemLast: {
    borderBottomWidth: 0,
  },
  listItemTitle: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    flex: 1,
    minWidth: 0,
  },
  listItemTitleText: {
    fontSize: 13,
    fontWeight: "500",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  // A title and its "doc" badge side by side, wrapping as the title would.
  titleWithBadge: {
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
  },
  listItemSecondary: {
    fontSize: 12,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },

  // Calendar — month grid (7 cols × 6 rows = 42 cells).
  // Calendar: edge to edge on the page, with hairlines and no box.
  calendar: { display: "flex", flexDirection: "column" },
  calendarNavDisabled: {
    opacity: 0.3,
    cursor: "default",
  },
  calendarWeekdays: {
    display: "flex",
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomStyle: "solid",
    borderBottomColor: { default: "#c6c6c8", "@media (prefers-color-scheme: dark)": "#38383a" },
  },
  calendarWeekday: {
    boxSizing: "border-box",
    paddingBlock: 6,
    paddingInlineEnd: 11,
    fontSize: 14,
    fontWeight: "500",
    textAlign: "end",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  calendarDayDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
    backgroundColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
  },
  // Bottom-sheet event list — one tappable row per event for the
  // selected day.
  daySheetTitle: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 8,
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  daySheetItem: {
    paddingInline: 8,
    paddingBlock: 12,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    fontSize: 14,
    backgroundColor: "transparent",
    borderInlineStartWidth: 0,
    borderInlineEndWidth: 0,
    borderBottomWidth: 0,
    cursor: "pointer",
    textAlign: "start",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  daySheetEmpty: {
    paddingInline: 8,
    paddingBlock: 24,
    fontSize: 13,
    textAlign: "center",
    color: {
      default: "#8e8e93",
      "@media (prefers-color-scheme: dark)": "#6e6e73",
    },
  },
  // Calendar: on the page as a gallery is, with soft fills and no chrome.
  calendarPage: { display: "flex", flexDirection: "column", gap: 12, minWidth: 0 },
  calendarTopBar: { display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  calendarHeading: { fontSize: 28, fontWeight: "700", color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" } },
  calendarWeekRow: { position: "relative", display: "flex", flexDirection: "row", flexWrap: "nowrap" },
  calendarWeekHeight: (height: number) => ({ height }),
  calendarCell: {
    flexShrink: 1, flexGrow: 0, minWidth: 0, boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center",
    paddingBlock: 4, paddingInline: 2, cursor: "pointer", textAlign: "center",
    backgroundColor: "transparent", borderTopWidth: 0, borderInlineStartWidth: 0,
    borderInlineEndWidth: 1, borderInlineEndStyle: "solid",
    borderInlineEndColor: { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#242428" },
    borderBottomWidth: 1, borderBottomStyle: "solid",
    borderBottomColor: { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#242428" },
  },
  calendarCellWide: { alignItems: "flex-end", paddingInline: 5 },
  calendarCellOther: { backgroundColor: "transparent" },
  calendarCellChosen: { backgroundColor: { default: "#e8f0fe", "@media (prefers-color-scheme: dark)": "#1e2a44" } },
  calendarCellDrop: { backgroundColor: { default: "#dbe8ff", "@media (prefers-color-scheme: dark)": "#233a63" } },
  calendarNumber: {
    minWidth: 26, height: 26, lineHeight: "26px", paddingInline: 4, boxSizing: "border-box", borderRadius: 13, overflow: "hidden",
    fontSize: 15, fontWeight: "500", textAlign: "center",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  calendarNumberOther: { color: { default: "#c7c7cc", "@media (prefers-color-scheme: dark)": "#5a5a60" } },
  calendarNumberToday: {
    color: "#ffffff", fontWeight: "700",
    backgroundColor: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
  },
  calendarMore: { fontSize: 10, marginTop: "auto", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8e8e93" } },
  calendarBarPlace: { position: "absolute", height: 20, paddingInline: 2, boxSizing: "border-box" },
  calendarBarAt: (left: string, top: number, width: string) => ({ left, top, width }),
  calendarBar: {
    display: "flex", flexDirection: "row", alignItems: "center", gap: 4, width: "100%", height: 20, boxSizing: "border-box",
    paddingInline: 6, borderRadius: 5, borderWidth: 0, overflow: "hidden", cursor: "pointer", textAlign: "start",
    backgroundColor: { default: "#e8f0fe", ":hover": "#d2e3fc", "@media (prefers-color-scheme: dark)": "#1e2a44" },
  },
  calendarBarFromBefore: { borderStartStartRadius: 0, borderEndStartRadius: 0 },
  calendarBarIntoNext: { borderStartEndRadius: 0, borderEndEndRadius: 0 },
  calendarBarTime: { fontSize: 10, flexShrink: 0, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  calendarBarTitle: {
    fontSize: 11, fontWeight: "500", lineClamp: 1, overflow: "hidden", flexShrink: 1, minWidth: 0,
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  calendarBarEnd: { position: "absolute", top: 0, bottom: 0, insetInlineEnd: 2, width: 8 },
  calendarBarEndGrip: { width: 8, height: 20, cursor: "col-resize" },
  calendarColumn: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, boxSizing: "border-box" },
  calendarGutter: { width: 52, flexShrink: 0, flexGrow: 0, boxSizing: "border-box", alignItems: "flex-end", paddingInlineEnd: 6 },
  calendarWeekHead: {
    display: "flex", flexDirection: "row", paddingBlock: 6,
    borderBottomWidth: 1, borderBottomStyle: "solid",
    borderBottomColor: { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#242428" },
  },
  calendarWeekHeadDay: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  calendarWeekdayInline: { fontSize: 11, fontWeight: "600", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" } },
  calendarAllDay: {
    display: "flex", flexDirection: "row",
    borderBottomWidth: 1, borderBottomStyle: "solid",
    borderBottomColor: { default: "#dcdce2", "@media (prefers-color-scheme: dark)": "#303036" },
  },
  calendarAllDayArea: { position: "relative", display: "flex", flexDirection: "row", flexGrow: 1, flexShrink: 1, minWidth: 0 },
  calendarTimeGrid: { display: "flex", flexDirection: "row" },
  calendarGridColumn: {
    position: "relative",
    borderInlineStartWidth: 1, borderInlineStartStyle: "solid",
    borderInlineStartColor: { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#242428" },
  },
  calendarHourLabel: { fontSize: 10, paddingTop: 2, textAlign: "end", color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#7c7c84" } },
  calendarHourLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: { default: "#f0f0f4", "@media (prefers-color-scheme: dark)": "#222226" } },
  calendarLineAt: (top: number) => ({ top }),
  calendarEventPlace: { position: "absolute", paddingInline: 2, boxSizing: "border-box" },
  calendarEventAt: (top: number, height: number, left: string, width: string) => ({ top, height, left, width }),
  calendarEvent: {
    display: "flex", flexDirection: "column", alignItems: "flex-start", width: "100%", boxSizing: "border-box", paddingInline: 5, paddingBlock: 2,
    borderRadius: 5, borderWidth: 0, overflow: "hidden", cursor: "pointer", textAlign: "start",
    backgroundColor: { default: "#e8f0fe", ":hover": "#d2e3fc", "@media (prefers-color-scheme: dark)": "#1e2a44" },
  },
  calendarNow: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: "#ff3b30" },
  calendarJump: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8 },
  calendarJumpTrigger: { display: "flex", flexDirection: "row", alignItems: "center", gap: 9, padding: 0, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  // A chevron drawn from two edges of a turned square, centred on the heading.
  calendarJumpChevron: {
    width: 7, height: 7, marginTop: -3, transform: "rotate(45deg)",
    borderRightWidth: 1.75, borderBottomWidth: 1.75, borderRightStyle: "solid", borderBottomStyle: "solid",
    borderRightColor: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
    borderBottomColor: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  calendarJumpInput: { fontSize: 13 },
  // A heading that's a menu (the web's month and year): the heading's type, none of a field's chrome.
  calendarHeadingSelect: { appearance: "none", backgroundColor: "transparent", borderWidth: 0, padding: 0, cursor: "pointer", fontFamily: "inherit" },
  calendarUndatedList: { display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 6 },
  calendarUndatedChip: {
    display: "flex", flexDirection: "row", alignItems: "center", height: 26, maxWidth: 240, paddingInline: 10, borderRadius: 13, borderWidth: 0, cursor: "pointer",
    backgroundColor: { default: "#f2f2f7", ":hover": "#e9e9ef", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
  },
  calendarAgenda: { display: "flex", flexDirection: "column", gap: 16 },
  calendarAgendaDay: { display: "flex", flexDirection: "column", gap: 4 },
  calendarAgendaHead: { fontSize: 13, fontWeight: "600", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  calendarAgendaToday: { color: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" } },
  calendarLine: {
    display: "flex", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, boxSizing: "border-box", width: "100%",
    paddingInline: 10, paddingBlock: 6, borderRadius: 10, borderWidth: 0, cursor: "pointer", textAlign: "start",
    backgroundColor: { default: "#f2f2f7", ":hover": "#e9e9ef", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
  },
  calendarLineTime: { fontSize: 12, flexShrink: 0, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  calendarLineTitle: {
    fontSize: 14, fontWeight: "500", flexShrink: 1, minWidth: 0, lineClamp: 1, overflow: "hidden",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  calendarDisclosureTitle: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8 },
  calendarDisclosure: {
    width: 6, height: 6, transform: "rotate(-45deg)",
    borderRightWidth: 1.5, borderBottomWidth: 1.5, borderRightStyle: "solid", borderBottomStyle: "solid",
    borderRightColor: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
    borderBottomColor: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  calendarDisclosureOpen: { transform: "rotate(45deg)" },
  // A phone's calendar, after the system's: no box, hairlines, and marks.
  phoneHead: { display: "flex", flexDirection: "column", gap: 10 },
  phoneTitleRow: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  calendarYear: { fontWeight: "400" },
  calendarMark: (color: string) => ({ backgroundColor: color }),
  calendarTick: { width: 3, height: 13, borderRadius: 2, flexShrink: 0 },
  calendarBarSingle: { backgroundColor: { default: "transparent", ":hover": "#f2f2f7", "@media (prefers-color-scheme: dark)": "transparent" } },
  calendarEventEdge: (color: string) => ({ borderInlineStartWidth: 3, borderInlineStartStyle: "solid", borderInlineStartColor: color }),
  calendarCellOffDay: { backgroundColor: { default: "#f8f8fa", "@media (prefers-color-scheme: dark)": "#18181b" } },
  phoneHeading: { fontSize: 24, fontWeight: "700", color: { default: "#000000", "@media (prefers-color-scheme: dark)": "#ffffff" } },
  phoneWeekdays: {
    display: "flex", flexDirection: "row", paddingBottom: 5,
    borderBottomWidth: 0.5, borderBottomStyle: "solid",
    borderBottomColor: { default: "#c6c6c8", "@media (prefers-color-scheme: dark)": "#38383a" },
  },
  phoneWeekday: { fontSize: 12, fontWeight: "600", textAlign: "center", color: { default: "#000000", "@media (prefers-color-scheme: dark)": "#ffffff" } },
  phoneOffDay: { color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#8e8e93" } },
  phoneWeek: { display: "flex", flexDirection: "row", height: 58 },
  phoneDay: {
    display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 4, cursor: "pointer", backgroundColor: "transparent",
    borderTopWidth: 0, borderInlineStartWidth: 0, borderInlineEndWidth: 0,
    borderBottomWidth: 0.5, borderBottomStyle: "solid",
    borderBottomColor: { default: "#c6c6c8", "@media (prefers-color-scheme: dark)": "#38383a" },
  },
  phoneNumber: {
    width: 34, height: 34, lineHeight: "34px", borderRadius: 17, overflow: "hidden", textAlign: "center", fontSize: 20, fontWeight: "500",
    color: { default: "#000000", "@media (prefers-color-scheme: dark)": "#ffffff" },
  },
  phoneDayTurned: { flexDirection: "row", justifyContent: "center", gap: 5, paddingTop: 0 },
  phoneNumberTurned: { width: 28, height: 28, lineHeight: "28px", borderRadius: 14, fontSize: 16 },
  phoneMarksTurned: { marginTop: 0, maxWidth: "42%" },
  phoneToday: { fontWeight: "700", color: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" } },
  phoneChosen: {
    fontWeight: "700",
    color: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#000000" },
    backgroundColor: { default: "#000000", "@media (prefers-color-scheme: dark)": "#ffffff" },
  },
  phoneChosenToday: { color: "#ffffff", backgroundColor: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" } },
  phoneMarks: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center", height: 8, marginTop: 3, borderRadius: 3, overflow: "hidden", maxWidth: "76%" },
  phoneDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: { default: "#aebff0", "@media (prefers-color-scheme: dark)": "#4a5f96" } },
  phoneStripe: { width: 9, height: 6, flexShrink: 1, opacity: 0.55, backgroundColor: { default: "#aebff0", "@media (prefers-color-scheme: dark)": "#4a5f96" } },
  calendarRow: {
    display: "flex", flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46, width: "100%", boxSizing: "border-box",
    paddingBlock: 8, borderTopWidth: 0, borderInlineStartWidth: 0, borderInlineEndWidth: 0, cursor: "pointer", textAlign: "start", backgroundColor: "transparent",
    borderBottomWidth: 0.5, borderBottomStyle: "solid",
    borderBottomColor: { default: "#c6c6c8", "@media (prefers-color-scheme: dark)": "#38383a" },
  },
  calendarRowDot: { width: 12, height: 12, borderRadius: 6, flexShrink: 0, backgroundColor: { default: "#aebff0", "@media (prefers-color-scheme: dark)": "#4a5f96" } },
  calendarRowTitle: { fontSize: 17, fontWeight: "500", flexGrow: 1 },
  calendarRowTime: { fontSize: 15, flexShrink: 0, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  calendarUndated: { display: "flex", flexDirection: "column", gap: 4 },
  calendarUndatedHead: {
    display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBlock: 6,
    borderWidth: 0, backgroundColor: "transparent", cursor: "pointer",
  },
  calendarEmpty: {
    padding: 24,
    textAlign: "center",
    fontSize: 13,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },

  // Card (shared by board + gallery)
  card: {
    display: "flex",
    flexDirection: "column",
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#0e0e10",
    },
    gap: 6,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  cardField: {
    display: "flex",
    flexDirection: "row",
    fontSize: 12,
    gap: 8,
  },
  cardFieldLabel: {
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    minWidth: 56,
    color: {
      default: "#8e8e93",
      "@media (prefers-color-scheme: dark)": "#6e6e73",
    },
  },
  cardFieldValue: {
    flex: 1,
    fontSize: 12,
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },

  // Pill (for enum values)
  /** A footer cell inside a menu button: fills the row's height, as the others do. */
  // A total in its slot (a menu's trigger): as wide and tall as the slot.
  totalCellFill: {
    alignSelf: "stretch",
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  // A total's slot: the column's width, around the menu that wraps the cell.
  totalSlot: {
    display: "flex",
    flexDirection: "row",
    alignItems: "stretch",
  },
  /** Pills cut to one line, with a "+N" for the rest. */
  pillListOneLine: {
    flexWrap: "nowrap",
    overflow: "hidden",
    minWidth: 0,
  },
  pillMore: {
    flexShrink: 0,
  },
  pillShrinks: {
    // On the row's centre line, as the pills beside it.
    alignSelf: "center",
    flexShrink: 1,
    minWidth: 0,
  },
  // Its height is its line's and the same everywhere: text that sets its own can sit off the middle.
  pill: {
    paddingInline: 10,
    paddingBlock: 3,
    borderRadius: 999,
    fontSize: 11,
    lineHeight: "15px",
    fontWeight: "500",
    maxWidth: "100%",
  },
  // With a picture or an icon before its label, which starts where the other tags' rounding ends.
  pillWithMark: { display: "flex", flexDirection: "row", alignItems: "center", gap: 4, paddingInlineStart: 7, boxSizing: "border-box" },
  pillName: { flexShrink: 1, minWidth: 0, fontSize: 11, lineHeight: "15px", fontWeight: "500" },
  pillNameLines: (n: number) => ({ lineClamp: n, overflow: "hidden" }),
  // Its words on its own ground, not on a second one.
  onPill: { backgroundColor: "transparent" },
  // lineClamp is what native reads, and the rest what the web does.
  pillOneLine: { lineClamp: 1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  /** In a row with room for more than one line, and corners for them. */
  pillLines: (n: number) => ({ lineClamp: n, overflow: "hidden", borderRadius: 11, maxHeight: n * 15 + 6 }),

  // The totals footer.
  totalsRow: {
    height: 36,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262b" },
    backgroundColor: { default: "#fafafa", "@media (prefers-color-scheme: dark)": "#111114" },
  },
  totalsRowQuiet: {
    height: 32,
    borderTopWidth: 0,
    backgroundColor: "transparent",
  },
  newRow: {
    display: "flex",
    height: NEW_ROW_HEIGHT,
    // On the band, not the label: native drops a text span's inline padding.
    paddingInline: 16,
    alignItems: "center",
    cursor: "pointer",
  },
  newRowHot: {
    backgroundColor: { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#17171a" },
  },
  // A place a row could go, not a row: faint until the pointer is on it.
  // Where nothing hovers (a touch screen) it stays faint, and still reads.
  newRowLabel: {
    fontSize: 14,
    whiteSpace: "nowrap",
    color: ADD_COLOR,
  },
  newRowLabelHot: {
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  totalCell: {
    display: "flex",
    // Fits the 36px totals row. A cell's usual minimum of 40 hung below
    // it, and in the scrolling pane that overhang could be scrolled.
    minHeight: 0,
    paddingBlock: 0,
    gap: 6,
    cursor: "pointer",
    alignItems: "center",
  },
  totalLabel: {
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },
  shown: {
    opacity: 1,
  },
  totalPlaceholder: {
    fontSize: 11,
    // Shown on hover, or all along where nothing hovers (a touch screen):
    // otherwise the footer is a blank strip there.
    opacity: { default: 0, ":hover": 1, "@media (hover: none)": 1 },
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },
  // A grouped table's band at the start of each group (fixed height, so
  // the frozen and scrolling panes stay in line).
  groupRow: {
    display: "flex",
    // It's given a row's width: its padding is inside that, so it ends where the rows do.
    // Its line is inside too, so the height counts it and the rows below stay where they're measured.
    boxSizing: "border-box",
    height: GROUP_ROW_HEIGHT + ROW_BORDER,
    alignItems: "center",
    paddingInline: 16,
    backgroundColor: { default: "#f5f5f7", "@media (prefers-color-scheme: dark)": "#141417" },
  },
  groupLabel: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    whiteSpace: "nowrap",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" },
  },
  listGroup: {
    paddingInline: 4,
    paddingTop: 14,
    paddingBottom: 6,
  },
  // A group's heading in the frozen column, as wide as the table shows: it reads on over the pane beside it.
  groupLabelAcross: (width: number) => ({
    width,
    flexShrink: 0,
  }),
  groupCount: {
    fontWeight: "400",
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },
  // A sheet's row numbers and column letters (`coordinates`, D34).
  rowNumber: {
    width: 32,
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingInline: 6,
    boxSizing: "border-box",
    fontSize: 11,
    fontVariantNumeric: "tabular-nums",
    borderInlineEndWidth: 1,
    borderInlineEndStyle: "solid",
    borderInlineEndColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#26262b" },
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
    backgroundColor: { default: "#fafafa", "@media (prefers-color-scheme: dark)": "#111114" },
  },
  rowNumberWide: (width: number) => ({
    width,
  }),
  rowNumberCorner: {
    alignSelf: "stretch",
  },
  columnLetter: {
    marginInlineEnd: 6,
    fontSize: 10,
    fontWeight: "600",
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },
  // On native the letter stacks above the name instead of sitting before it: without the gap, so the two share an edge.
  columnLetterStacked: {
    marginInlineEnd: 0,
  },
  // The 14 symbolic enum colours (SPEC section 2, DECISIONS D43), mapped onto light and dark.
  pillGray: { backgroundColor: { default: "#e8e8ed", "@media (prefers-color-scheme: dark)": "#2c2c31" }, color: { default: "#3a3a3c", "@media (prefers-color-scheme: dark)": "#e5e5ea" } },
  pillBrown: { backgroundColor: { default: "#eee3d8", "@media (prefers-color-scheme: dark)": "#3b2a1d" }, color: { default: "#7a4a21", "@media (prefers-color-scheme: dark)": "#d9b08c" } },
  pillRed: { backgroundColor: { default: "#fde2e1", "@media (prefers-color-scheme: dark)": "#4a1f1f" }, color: { default: "#b42318", "@media (prefers-color-scheme: dark)": "#ff8a80" } },
  pillOrange: { backgroundColor: { default: "#fde8d4", "@media (prefers-color-scheme: dark)": "#4a2c14" }, color: { default: "#b54708", "@media (prefers-color-scheme: dark)": "#ffb86b" } },
  pillYellow: { backgroundColor: { default: "#fdf3c4", "@media (prefers-color-scheme: dark)": "#433a10" }, color: { default: "#7a5f00", "@media (prefers-color-scheme: dark)": "#f5d565" } },
  pillLime: { backgroundColor: { default: "#eaf5cc", "@media (prefers-color-scheme: dark)": "#2b3a10" }, color: { default: "#4d6b00", "@media (prefers-color-scheme: dark)": "#c3e56a" } },
  pillGreen: { backgroundColor: { default: "#dcf5e3", "@media (prefers-color-scheme: dark)": "#16341f" }, color: { default: "#1f7a2c", "@media (prefers-color-scheme: dark)": "#7ee08a" } },
  pillMint: { backgroundColor: { default: "#d8f5ea", "@media (prefers-color-scheme: dark)": "#12362b" }, color: { default: "#0b6b4d", "@media (prefers-color-scheme: dark)": "#7fe3c0" } },
  pillTeal: { backgroundColor: { default: "#d4f1f2", "@media (prefers-color-scheme: dark)": "#10353a" }, color: { default: "#0e6b73", "@media (prefers-color-scheme: dark)": "#76dde6" } },
  pillCyan: { backgroundColor: { default: "#d6eefb", "@media (prefers-color-scheme: dark)": "#0f3447" }, color: { default: "#075985", "@media (prefers-color-scheme: dark)": "#7cd3f7" } },
  pillBlue: { backgroundColor: { default: "#dde9fd", "@media (prefers-color-scheme: dark)": "#15284a" }, color: { default: "#1d4ed8", "@media (prefers-color-scheme: dark)": "#8ab4ff" } },
  pillIndigo: { backgroundColor: { default: "#e1e4fb", "@media (prefers-color-scheme: dark)": "#1f2347" }, color: { default: "#4338ca", "@media (prefers-color-scheme: dark)": "#a5adff" } },
  pillPurple: { backgroundColor: { default: "#ece3fd", "@media (prefers-color-scheme: dark)": "#2d1f4a" }, color: { default: "#6d28d9", "@media (prefers-color-scheme: dark)": "#c4a8ff" } },
  pillPink: { backgroundColor: { default: "#fce1f0", "@media (prefers-color-scheme: dark)": "#4a1f36" }, color: { default: "#be185d", "@media (prefers-color-scheme: dark)": "#ff9ecb" } },
  // A view's colour rules (SPEC section 4, D53): a row or cell behind its values, in the choice's own background.
  tintGray: { backgroundColor: { default: "#e8e8ed", "@media (prefers-color-scheme: dark)": "#2c2c31" } },
  tintBrown: { backgroundColor: { default: "#eee3d8", "@media (prefers-color-scheme: dark)": "#3b2a1d" } },
  tintRed: { backgroundColor: { default: "#fde2e1", "@media (prefers-color-scheme: dark)": "#4a1f1f" } },
  tintOrange: { backgroundColor: { default: "#fde8d4", "@media (prefers-color-scheme: dark)": "#4a2c14" } },
  tintYellow: { backgroundColor: { default: "#fdf3c4", "@media (prefers-color-scheme: dark)": "#433a10" } },
  tintLime: { backgroundColor: { default: "#eaf5cc", "@media (prefers-color-scheme: dark)": "#2b3a10" } },
  tintGreen: { backgroundColor: { default: "#dcf5e3", "@media (prefers-color-scheme: dark)": "#16341f" } },
  tintMint: { backgroundColor: { default: "#d8f5ea", "@media (prefers-color-scheme: dark)": "#12362b" } },
  tintTeal: { backgroundColor: { default: "#d4f1f2", "@media (prefers-color-scheme: dark)": "#10353a" } },
  tintCyan: { backgroundColor: { default: "#d6eefb", "@media (prefers-color-scheme: dark)": "#0f3447" } },
  tintBlue: { backgroundColor: { default: "#dde9fd", "@media (prefers-color-scheme: dark)": "#15284a" } },
  tintIndigo: { backgroundColor: { default: "#e1e4fb", "@media (prefers-color-scheme: dark)": "#1f2347" } },
  tintPurple: { backgroundColor: { default: "#ece3fd", "@media (prefers-color-scheme: dark)": "#2d1f4a" } },
  tintPink: { backgroundColor: { default: "#fce1f0", "@media (prefers-color-scheme: dark)": "#4a1f36" } },
  pillList: { display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 },
  // A cell with a note (D57): a small triangle in its top end corner, as spreadsheets mark one.
  noteCorner: { position: "absolute", top: 0, insetInlineEnd: 0, width: 28, height: 28 },
  noteCornerButton: { width: 28, height: 28, padding: 0, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer" },
  noted: {
    position: "relative",
    backgroundImage: {
      default: "linear-gradient(225deg, #e8a33d 9px, transparent 9px)",
      "@media (prefers-color-scheme: dark)": "linear-gradient(225deg, #f5b94f 9px, transparent 9px)",
    },
  },
  choiceItem: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8 },
  choiceLine: (height: number) => ({ height, width: "100%", boxSizing: "border-box" }),
  choiceCheck: { flexShrink: 0, width: 12, fontSize: 12 },
  choiceName: { flexShrink: 1, minWidth: 0, lineClamp: 1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" },
  relationList: { display: "flex", flexDirection: "row", flexWrap: "wrap", columnGap: 8, rowGap: 2 },
  /** Links cut to one line, with a "+N" for the rest; the last one shown is cut short if it must be. */
  relationListOneLine: { flexWrap: "nowrap", overflow: "hidden", alignItems: "center", minWidth: 0 },
  link: {
    textDecorationLine: "underline",
    textDecorationColor: { default: "rgba(0,0,0,0.25)", "@media (prefers-color-scheme: dark)": "rgba(255,255,255,0.3)" },
    color: { default: "#1d4ed8", "@media (prefers-color-scheme: dark)": "#8ab4ff" },
  },
  attachmentThumb: { width: 28, height: 28, borderRadius: 4, objectFit: "cover" },
  attachmentAdd: { fontSize: 13, color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" } },

  /**
   * Relation cell — looks like a link, opens the target row on click.
   * `html.button` rather than `html.a` so we get cross-platform press
   * handling (RSD maps html.button to Pressable on RN).
   */
  relationLink: {
    paddingInline: 0,
    paddingBlock: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    textAlign: "start",
    maxWidth: "100%",
    fontSize: 13,
    color: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
    textDecorationLine: "underline",
    textDecorationStyle: "solid",
  },
  /**
   * Dangling relation — the row id has no matching row in the related
   * table (or the table isn't loaded). Surface visibly rather than
   * silently rendering nothing.
   */
  /** A computed field whose formula failed (#DIV/0!, #VALUE!, …). */
  formulaError: {
    color: {
      default: "#c00",
      "@media (prefers-color-scheme: dark)": "#ff6b6b",
    },
  },
  relationBroken: {
    fontStyle: "italic",
    opacity: 0.55,
    color: {
      default: "#c00",
      "@media (prefers-color-scheme: dark)": "#ff6b6b",
    },
    textDecorationLine: "line-through",
    textDecorationStyle: "solid",
  },

  // Clickable header cell wrapper — width applied at use-site via the
  // same cellWidth function-style so headers align with body cells.
  headerCellWrapper: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    flexGrow: 0,
    overflow: "hidden",
    // As tableCell: the separator is inside the column's width. Without
    // this each header is 1px wider than its cells, and the drift adds up
    // across the row.
    boxSizing: "border-box",
  },
  headerCellButton: {
    flex: 1,
    minWidth: 0,
    // One line, as tableHeaderCell: the full title is in the hover hint.
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    paddingBlock: 10,
    paddingInline: 16,
    backgroundColor: "transparent",
    borderWidth: 0,
    textAlign: "start",
    cursor: "pointer",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  // A column's title, on one line however narrow its column: cut short
  // with an ellipsis (the full title is in the hover hint), never broken
  // across two. On native the button's nowrap doesn't reach the text;
  // lineClamp does (numberOfLines).
  headerTitle: {
    lineClamp: 1,
    overflow: "hidden",
    minWidth: 0,
    flexShrink: 1,
  },
  headerTitleCut: {
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
  headerUnseen: {
    flex: "none",
    width: 0,
    paddingInline: 0,
    opacity: 0,
  },
  headerCellButtonCenter: {
    textAlign: "center",
  },
  headerCellButtonEnd: {
    textAlign: "end",
  },
  headerCellDeprecated: {
    textDecorationLine: "line-through",
    opacity: 0.6,
  },

  // Editable-cell input — layout-identical to the idle wrapper
  // (cellEditableIdle) so swapping between display and edit doesn't shift
  // anything by even a pixel. Zero padding, zero border, transparent.
  // The focus indicator is on the parent tableCell via :focus-within.
  // A cell whose draft wasn't saved (D42): the reason, just under it.
  cellProblem: {
    position: "fixed",
    zIndex: 1000,
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    width: "max-content",
    maxWidth: 320,
    paddingInline: 10,
    paddingBlock: 6,
    borderRadius: 8,
    fontSize: 12,
    lineHeight: 1.35,
    whiteSpace: "normal",
    boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
  },
  cellProblemAt: (top: number, left: number) => ({ top, left }),
  /** Long text being written: a box over its cell, at least as wide, growing with its lines. */
  cellLongText: {
    position: "fixed",
    zIndex: 60,
    minHeight: 120,
    maxHeight: "50vh",
    paddingInline: 10,
    paddingBlock: 8,
    fontSize: 13,
    lineHeight: 1.45,
    fontFamily: "inherit",
    resize: "none",
    boxSizing: "border-box",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: { default: "#3478f6", "@media (prefers-color-scheme: dark)": "#0a84ff" },
    borderRadius: 6,
    outlineStyle: "none",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#1c1c1e" },
    boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
  },
  cellLongTextAt: (top: number, left: number, width: number) => ({ top, left, width }),
  cellProblemRefused: {
    color: "#ffffff",
    backgroundColor: { default: "#c62828", "@media (prefers-color-scheme: dark)": "#b3261e" },
  },
  cellProblemAsk: {
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    backgroundColor: { default: "#fff4d6", "@media (prefers-color-scheme: dark)": "#3a3120" },
  },
  cellProblemFix: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: "600",
    paddingInline: 8,
    paddingBlock: 3,
    borderRadius: 6,
    borderWidth: 0,
    cursor: "pointer",
    color: "#ffffff",
    backgroundColor: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
  },
  cellInput: {
    width: "100%",
    paddingInline: 0,
    paddingBlock: 0,
    fontSize: 13,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    outlineStyle: "none",
    minHeight: 22,
    boxSizing: "border-box",
  },
  // Idle (display) wrapper inside an editable cell — fills the cell so
  // clicks anywhere in the cell start editing, not just on the text run.
  /** A value being typed in an editor outside the cell (#352), shown as it is typed. */
  cellOutsideDraft: {
    fontSize: 14,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    color: { default: "#1d1d1f", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  cellEditableIdle: {
    display: "flex",
    flex: 1,
    alignItems: "center",
    width: "100%",
    // May be narrower than its value, so a long one is cut short, not
    // pushed out of the cell.
    minWidth: 0,
    minHeight: 22,
  },
  // On the web a cell shows the text cursor. Not on the Mac, as in Numbers
  // and Finder's lists: there each view with a cursor of its own is one
  // more region the window walks at every step of a resize.
  cellIdleCursor: {
    cursor: "text",
  },

  // Spacer in body rows to mirror the "+ Field" header column slot.
  // Width must match SchemaEditor's `addFieldWrapper.width` — kept as a
  // literal here because StyleX is static-extraction-only and can't
  // resolve cross-module constants inside css.create().
  cellInputAffixed: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    width: "100%",
  },
  cellInputAffix: {
    fontSize: 12,
    flexShrink: 0,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  noRightBorder: {
    borderInlineEndWidth: 0,
  },
  noBottomBorder: {
    borderBottomWidth: 0,
  },
  // The totals footer's menu (the row menu is RowActions').
  rowMenuBackdrop: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 49,
    backgroundColor: "transparent",
  },
  rowMenu: {
    position: "fixed",
    zIndex: 50,
    minWidth: 180,
    paddingBlock: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    display: "flex",
    flexDirection: "column",
    boxShadow: "0 6px 24px rgba(0, 0, 0, 0.18)",
    borderColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#2c2c31" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
  },
  rowMenuAt: (top: number, left: number) => ({ top, left }),
  rowMenuItem: {
    textAlign: "start",
    paddingInline: 12,
    paddingBlock: 6,
    fontSize: 13,
    borderWidth: 0,
    cursor: "pointer",
    backgroundColor: {
      default: "transparent",
      ":hover": { default: "#f2f2f7", "@media (prefers-color-scheme: dark)": "#2a2a2e" },
    },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },

  // "doc" badge for rows with a markdown body — clickable variant overrides
  // Beside a 13px title, where it sat when it was inline: 3px down, and
  // no taller than the title's line, so the row keeps its height.
  bodyBadgeBesideTitle: {
    marginTop: 3,
    marginBottom: -0.5,
  },
  bodyBadgeHintBesideTitle: {
    marginInlineStart: 6,
    marginTop: 3,
    marginBottom: -0.5,
  },
  bodyBadgeButtonBesideTitle: {
    marginInlineStart: 0,
  },
  bodyBadgeButton: {
    borderWidth: 0,
    cursor: "pointer",
  },
  bodyMark: {
    display: "flex",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    padding: 0,
    marginInlineStart: 6,
    backgroundColor: "transparent",
  },
  bodyBadge: {
    // Its own width, its text centred: on native a button is a box that otherwise keeps its text at the start.
    display: "flex",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    paddingInline: 6,
    paddingBlock: 1,
    marginInlineStart: 6,
    borderRadius: 4,
    fontSize: 9,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    backgroundColor: {
      default: "#dbeafe",
      "@media (prefers-color-scheme: dark)": "#1e293b",
    },
    color: {
      default: "#1e40af",
      "@media (prefers-color-scheme: dark)": "#93c5fd",
    },
  },

  // Body excerpt (gallery cards) — clickable when onOpenBody is provided
  bodyExcerptButton: {
    borderInlineStartWidth: 0,
    borderInlineEndWidth: 0,
    borderBottomWidth: 0,
    cursor: "pointer",
    textAlign: "start",
    backgroundColor: "transparent",
  },
  bodyExcerpt: {
    fontSize: 11,
    lineHeight: 1.45,
    color: {
      default: "#3c3c43",
      "@media (prefers-color-scheme: dark)": "#a1a1aa",
    },
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    marginTop: 4,
  },
});
// On iOS, the interface's colours become the system's (internal/systemColors).
adoptSystemColors(styles);

/**
 * Fields by name, each carrying the format it is shown with. A formula
 * with no format of its own shows its inputs' currency (D33): a formula
 * over dollars is shown in dollars, never silently relabelled.
 */

function cellAlignStyle(align: FieldAlignment) {
  if (align === "center") return styles.tableCellAlignCenter;
  if (align === "end") return styles.tableCellAlignEnd;
  return false as const;
}

function headerAlignStyle(align: FieldAlignment) {
  if (align === "center") return styles.headerCellButtonCenter;
  if (align === "end") return styles.headerCellButtonEnd;
  return false as const;
}




/** A table cell's padding at each side (tableCell's paddingInline). */
const CELL_PADDING_INLINE = 16;

/** The width a table cell's content has, for pills to know how many fit. */
const CellWidth = createContext<number | undefined>(undefined);

/** A pill's width, roughly: its label at 11 pt medium (about 6.2 pt a character), its padding and the gap after it. */
const pillWidth = (p: Pill) => String(p.label).length * 6.2 + 24 + (pillMarked(p) ? MARK_EXTRA_WIDTH : 0);
/** A "+N" pill's width, with the gap before it. */
const moreWidth = (n: number) => (String(n).length + 1) * 6.2 + 24;
/** The pills that fit in `width`, leaving room for a "+N" when some don't. */
function pillsThatFit(pills: Pill[], width: number): Pill[] {
  let used = 0;
  const out: Pill[] = [];
  for (let i = 0; i < pills.length; i++) {
    const w = pillWidth(pills[i]!);
    const reserve = i < pills.length - 1 ? moreWidth(pills.length - i - 1) : 0;
    if (out.length > 0 && used + w + reserve > width) break;
    out.push(pills[i]!);
    used += w;
  }
  return out;
}

/** A related row's name, roughly: its label at 13 pt and the gap after it. */
const linkWidth = (l: RelationLink) => String(l.label ?? l.id).length * 7 + 8;
/** The links that fit in `width`, leaving room for a "+N" when some don't; the first always shows, cut short if it must be. */
function linksThatFit(links: RelationLink[], width: number): RelationLink[] {
  let used = 0;
  const out: RelationLink[] = [];
  for (let i = 0; i < links.length; i++) {
    const w = linkWidth(links[i]!);
    const reserve = i < links.length - 1 ? moreWidth(links.length - i - 1) : 0;
    if (out.length > 0 && used + w + reserve > width) break;
    out.push(links[i]!);
    used += w;
  }
  return out;
}

interface CellValueProps {
  field: Field | undefined;
  value: unknown;
  /** Loaded sibling tables, for resolving relation cells. */
  relatedTables?: Record<string, ParsedTable>;
  /** Called with a row address when a relation cell is clicked. */
  onOpenRelation?: (address: string) => void;
  /** In a grid: the lines of text the row has room for; the rest is clipped. */
  lines?: number;
  /**
   * Shown in a column (a card's value), not a table row: a lone chip keeps
   * its own width at the start instead of stretching across, as a native
   * column stretches its children. On the web it's inline there already.
   */
  inColumn?: boolean;
  /** In a formula's panel: a failed formula says its code too, in Excel style (#685). */
  inPanel?: boolean;
}

function CellValue({ field, value, relatedTables, onOpenRelation, lines, inColumn, inPanel }: CellValueProps) {
  const clamp = lines !== undefined ? styles.clamp(lines) : undefined;
  const width = useContext(CellWidth);
  const display = useDisplaySettings();
  const shown = describeCell(field, value, display, relatedTables);
  switch (shown.kind) {
    case "relations":
      // One related row reads as itself; many sit in a row of links.
      if (!Array.isArray(value)) return <RelationCellValue link={shown.links[0]!} onOpenRelation={onOpenRelation} />;
      {
        // On one line in a table, as many as fit and then "+2", as choices
        // are: a row's height stays the row's, not its longest list's.
        const oneLine = width !== undefined && (lines ?? 1) <= 1;
        const shownLinks = oneLine ? linksThatFit(shown.links, width) : shown.links;
        const more = shown.links.length - shownLinks.length;
        return (
          <html.div style={[styles.relationList, oneLine && styles.relationListOneLine]}>
            {shownLinks.map((link) => (
              <RelationCellValue key={link.id} link={link} onOpenRelation={onOpenRelation} />
            ))}
            {more > 0 ? (
              <html.span aria-label={`${more} more`} style={[styles.pill, styles.pillGray, styles.pillMore]}>
                +{more}
              </html.span>
            ) : null}
          </html.div>
        );
      }
    case "error":
      // Its kind's mark and what's wrong; resting the pointer on it says why, and where the fix is (#685).
      return (
        <Hinted hint={shown.explanation} style={styles.formulaError} box>
          <ErrorMark group={shown.group} />
          <html.span style={styles.formulaError}>{inPanel ? shown.withCode : shown.text}</html.span>
        </Hinted>
      );
    case "pills": {
      // One choice sits in the room it has as a list's does, and gives way when that's too little.
      if (!Array.isArray(value)) {
        return (
          <html.div style={[styles.pillList, styles.pillListOneLine]}>
            <EnumPill pill={shown.pills[0]!} shrinks lines={lines} />
          </html.div>
        );
      }
      // On one line in a table, as many as fit and then "+3".
      const shownPills = width !== undefined && (lines ?? 1) <= 1 ? pillsThatFit(shown.pills, width) : shown.pills;
      const more = shown.pills.length - shownPills.length;
      return (
        <html.div style={[styles.pillList, width !== undefined && (lines ?? 1) <= 1 && styles.pillListOneLine]}>
          {shownPills.map((pill, i) => (
            <EnumPill
              key={`${i}\u0000${String(pill.value)}`}
              pill={pill}
              lines={lines}
              // Only a pill too wide for the cell on its own gives way, so the
              // "+N" after it is never cut off at the cell's edge.
              shrinks={width !== undefined && i === 0 && pillWidth(pill) + (more > 0 ? moreWidth(more) : 0) > width}
            />
          ))}
          {more > 0 ? (
            <html.span aria-label={`${more} more`} style={[styles.pill, styles.pillGray, styles.pillMore]}>
              +{more}
            </html.span>
          ) : null}
        </html.div>
      );
    }
    case "attachment":
      return <AttachmentValue fileName={shown.fileName} />;
    case "link":
      // A link the pointer clicks; on a touch screen, text with a button
      // that opens it, so a tap on the cell still selects it (CellLink).
      return (
        <CellLink href={shown.href} external={shown.external} label={linkLabel(shown.href, shown.text)} style={[styles.link, clamp]}>
          {shown.text}
        </CellLink>
      );
    case "text": {
      // An empty list is its dash, clamped like any text.
      if (Array.isArray(value)) return <html.span style={clamp}>{shown.text}</html.span>;
      const textStyle = shown.oneToken && lines !== undefined ? styles.oneLine : clamp;
      // Each value reads in its own direction (D40): a Hebrew name in an
      // English table, or an English one in an Arabic table.
      return <html.span dir="auto" style={textStyle}>{shown.text}</html.span>;
    }
  }
}

/**
 * A column's header and longest values, drawn out of sight on one line
 * each as the table draws them: the widest is what the column needs. Says
 * so once, or null if it could not be measured.
 */
function ColumnFitMeasure({
  title,
  letter,
  field,
  values,
  relatedTables,
  onMeasured,
}: {
  title: string;
  letter?: string;
  field: Field | undefined;
  values: unknown[];
  relatedTables?: Record<string, ParsedTable>;
  onMeasured: (width: number | null) => void;
}) {
  const said = useRef(onMeasured);
  said.current = onMeasured;
  const node = useRef<unknown>(null);
  useEffect(() => {
    let stopped = false;
    let tries = 0;
    const read = () => {
      if (stopped) return;
      void measureAnchor(node.current).then((rect) => {
        if (stopped) return;
        if (rect && rect.width > 0) said.current(rect.width);
        else if (++tries < 8) setTimeout(read, 16);
        else said.current(null);
      });
    };
    const first = setTimeout(read, 0);
    return () => {
      stopped = true;
      clearTimeout(first);
    };
  }, []);
  return (
    <html.div aria-hidden={true} style={styles.fitClip}>
      <html.div style={styles.fitRoom}>
        <html.div
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ref={(el: any) => {
            node.current = el;
          }}
          style={styles.fitColumn}
        >
          <html.div style={[styles.tableCell, styles.tableHeaderCell]}>
            {letter !== undefined && <html.span style={[styles.columnLetter, PLATFORM_OS !== "web" && styles.columnLetterStacked]}>{letter}</html.span>}
            <html.span>{title}</html.span>
          </html.div>
          {values.map((value, i) => (
            <html.div key={i} style={styles.tableCell}>
              <CellValue field={field} value={value} relatedTables={relatedTables} />
            </html.div>
          ))}
        </html.div>
      </html.div>
    </html.div>
  );
}

const PILL_COLORS = {
  gray: styles.pillGray,
  brown: styles.pillBrown,
  red: styles.pillRed,
  orange: styles.pillOrange,
  yellow: styles.pillYellow,
  lime: styles.pillLime,
  green: styles.pillGreen,
  mint: styles.pillMint,
  teal: styles.pillTeal,
  cyan: styles.pillCyan,
  blue: styles.pillBlue,
  indigo: styles.pillIndigo,
  purple: styles.pillPurple,
  pink: styles.pillPink,
} as const;

const TINT_COLORS = {
  gray: styles.tintGray,
  brown: styles.tintBrown,
  red: styles.tintRed,
  orange: styles.tintOrange,
  yellow: styles.tintYellow,
  lime: styles.tintLime,
  green: styles.tintGreen,
  mint: styles.tintMint,
  teal: styles.tintTeal,
  cyan: styles.tintCyan,
  blue: styles.tintBlue,
  indigo: styles.tintIndigo,
  purple: styles.tintPurple,
  pink: styles.tintPink,
} as const;

const NO_COLORS: RowColors = { cells: {} };

/**
 * A view's colour rules for each row (D53): none to work out when the view
 * has none, and each row's worked out once while the rules stay the same.
 */
function useRowColors(view: Pick<View, "colors">, schema?: TableSchema): (row: Row) => RowColors {
  return useMemo(() => {
    if (!hasColorRules(view)) return () => NO_COLORS;
    const seen = new WeakMap<Row, RowColors>();
    return (row: Row) => {
      let colors = seen.get(row);
      if (!colors) seen.set(row, (colors = rowColors(view, row, schema)));
      return colors;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.colors, schema]);
}

/** A colour rule's colour as a background (D53); none for no colour. */
function tintOf(color: EnumColor | undefined) {
  return color ? TINT_COLORS[color] : undefined;
}

/** What opening a link does, for assistive technology: "Email a@b.c", "Call +44…", "Open example.com". */
function linkLabel(href: string, text: string): string {
  if (href.startsWith("mailto:")) return `Email ${text}`;
  if (href.startsWith("tel:")) return `Call ${text}`;
  return `Open ${text}`;
}

/** What a view calls its rows (cards.ts' rowTitle): `titled(row, name)`. */
function useRowTitles(fieldMap: Map<string, Field>, relatedTables: Record<string, ParsedTable> | undefined): (row: Row, name: string | undefined) => string {
  const display = useDisplaySettings();
  return (row, name) => rowTitle(row, name, { field: name === undefined ? undefined : fieldMap.get(name), display, relatedTables });
}

/** A choice as the schema describes it: its label, in its colour, after its picture or its icon. `near`: in a list, as ChoiceMark's. */
function EnumPill({ pill, shrinks, lines = 1, near }: { pill: Pill; shrinks?: boolean; lines?: number | undefined; near?: boolean | undefined }) {
  const pictures = useChoicePictures(PLATFORM_OS);
  // No colour, or a name this reader doesn't know, is gray (SPEC section 4).
  const color = pill.color && Object.hasOwn(PILL_COLORS, pill.color) ? PILL_COLORS[pill.color as keyof typeof PILL_COLORS] : styles.pillGray;
  const look = choiceLook(pill, pictures);
  if (look.icon !== undefined || look.picture) {
    return (
      <html.div style={[styles.pill, styles.pillWithMark, lines > 1 && styles.pillLines(lines), color, shrinks && styles.pillShrinks]}>
        <ChoiceMark {...look} size="tag" inTag {...(near === undefined ? {} : { near })} />
        <html.span style={[styles.pillName, lines > 1 ? styles.pillNameLines(lines) : styles.pillOneLine, color, styles.onPill]}>{pill.label}</html.span>
      </html.div>
    );
  }
  // Longer than there's room for, it's cut short with an ellipsis: on one line, or as many as the row has.
  return <html.span style={[styles.pill, lines > 1 ? styles.pillLines(lines) : styles.pillOneLine, color, shrinks && styles.pillShrinks]}>{pill.label}</html.span>;
}

/** A board column's heading: the choice's label when it has one, after its picture or its icon. */
function BoardColumnTitle({ field, value }: { field: Field | undefined; value: string }) {
  const pictures = useChoicePictures(PLATFORM_OS);
  const look = choiceLook(pillFor(field, value), pictures);
  return (
    <>
      {look.icon !== undefined || look.picture ? (
        <html.div style={styles.boardColumnMark}>
          <ChoiceMark {...look} size="tag" />
        </html.div>
      ) : null}
      <html.span>{columnLabel(field, value)}</html.span>
    </>
  );
}

function AttachmentValue({ fileName }: { fileName: string }) {
  const url = useAttachmentUrl()(fileName);
  // An image on its way: its place, empty, rather than its name for a moment.
  if (url === null && isImageFile(fileName, PLATFORM_OS)) return <html.div style={styles.attachmentThumb} />;
  if (!url) return <html.span>{fileName}</html.span>;
  // An image is shown as itself, its filename only its label: the name is how the file is kept
  // (SPEC section 6), not something to read. Any other file is its name, which opens it.
  if (isImageFile(fileName, PLATFORM_OS)) return <AttachmentImage src={url} name={fileName} fit="cover" style={styles.attachmentThumb} />;
  return (
    <CellLink href={url} external label={`Open ${fileName}`} style={styles.link}>
      {fileName}
    </CellLink>
  );
}

function RelationCellValue({
  link,
  onOpenRelation,
}: {
  link: RelationLink;
  onOpenRelation?: (address: string) => void;
}) {
  if (link.label === null) {
    // Dangling — no related table loaded, OR table loaded but row not
    // in it. Render visibly rather than silently.
    return (
      <html.span style={styles.relationBroken} aria-label={`Dangling: ${link.address}`}>
        {link.id}
      </html.span>
    );
  }

  if (!onOpenRelation) {
    // Resolvable but no navigation callback wired up — render the label
    // as plain text (read-only consumer).
    return <html.span>{link.label}</html.span>;
  }

  // The related row opens from its name with a pointer; on a touch
  // screen from a button beside it, so a tap on the cell still selects it
  // and a second opens the picker (CellLink).
  return (
    <CellLink onOpen={() => onOpenRelation(link.address)} label={`Open ${link.label}`} style={styles.relationLink}>
      <html.span style={styles.clamp(1)}>{link.label}</html.span>
    </CellLink>
  );
}

interface EditableCellProps {
  /**
   * Typing `=…` gives the cell its own formula (D52): what that needs, the
   * formula it has now, and where it's saved. Absent: `=` is typed as text.
   */
  formula?: CellFormulaEntry & { syntax?: "excel" | "stored"; onSet: (expr: string) => void };
  /**
   * Whose cell this is (its row's id). A list that recycles its rows hands
   * a cell another row's value; what was being written in it belonged to
   * the row before, and is dropped, never saved into the new one.
   */
  rowKey?: string;
  field: Field | undefined;
  value: unknown;
  onCommit: (next: unknown) => void;
  /** Forwarded to CellValue for relation-cell rendering in idle state. */
  relatedTables?: Record<string, ParsedTable>;
  /** The rows a linked field is picked from, each with what it is (useLinkedRows). */
  linkedRows: ReturnType<typeof useLinkedRows>;
  onOpenRelation?: (address: string) => void;
  /** Forwarded to CellValue: the lines of text the row has room for. */
  lines?: number;
  /** The column's alignment, which the idle cell fills the width to keep. */
  align?: FieldAlignment;
  /** Open for typing as soon as it appears: a row just added. */
  autoEdit?: boolean;
  /**
   * In a table with a selected cell: a click on an unselected cell only
   * selects it, and a click on the selected one edits.
   * Absent outside a table, where a click edits as before.
   */
  selected?: boolean;
  /**
   * Select this cell. The cell calls it itself: on native a click reaches
   * only the innermost pressable, never the table's own handler.
   */
  onSelect?: () => void;
  /**
   * The cell around it takes the clicks (selects, and edits once selected),
   * so the idle value has no handler of its own: a view that only lays out
   * is folded into the one around it on native, one view fewer for every
   * cell a table draws, each moved again at every step of a window resize.
   */
  clicksFromCell?: boolean;
  /**
   * For an attachment column: what editing does instead of typing a name,
   * such as choosing a file to copy into the table's folder. Absent, the
   * name is typed as before.
   */
  onAttach?: () => void;
  /** Start editing; `text` replaces the value (a key typed on the cell). */
  editRequest?: EditRequest;
  /** Told once the cell has taken `editRequest`, for the table to let it go. */
  onEditHeard?: () => void;
  /** How editing ended from the keyboard, so the table can move on. */
  onEditEnd?: (how: EditEnd) => void;
  /**
   * An editor outside the cell (#352): asked first whenever the cell would
   * start editing; true means it took the edit and the cell stays idle.
   */
  editOutside?: (text?: string, startFormula?: boolean) => boolean;
  /** That editor's draft, shown in the cell as it is typed. */
  outsideDraft?: string;
}

/** A request from the table to open a cell; `n` changes for each one. */
export interface EditRequest {
  n: number;
  text?: string;
  /** Start a formula of the cell's own (D52), empty, its `=` before the box: Android's Cell Formula…. */
  formula?: boolean;
}
export type EditEnd = "enter" | "tab" | "shift-tab" | "escape" | "done";

/** What a key event carries on the web, beyond RSD's `{ key }`. */
interface KeyEventLike {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  preventDefault?: () => void;
  target?: unknown;
}

function EditableCell({
  rowKey,
  field,
  value,
  onCommit,
  relatedTables,
  linkedRows,
  onOpenRelation,
  lines,
  align,
  autoEdit,
  selected,
  onSelect,
  clicksFromCell,
  onAttach,
  editRequest,
  onEditHeard,
  onEditEnd,
  editOutside,
  outsideDraft,
  formula,
}: EditableCellProps) {
  const pictures = useChoicePictures(PLATFORM_OS);
  // A computed field is derived on read and never stored, so there is
  // nothing to edit. (Hooks below stay unconditional; this only picks
  // what renders.)
  const kind = editorKind(field);
  const readOnly = kind === "readonly";
  const [editing, setEditing] = useState(false);
  const attachedName = typeof value === "string" ? value : "";
  const [draft, setDraft] = useState<string>("");
  // Editing the cell's own formula (D52): its `=` is drawn before the box, not in it, and put back on saving.
  const [asFormula, setAsFormula] = useState(false);
  // Why the draft wasn't saved (D42), and which draft an early year was
  // already queried for, so Enter again keeps it.
  const [problem, setProblem] = useState<(CellCheck & { ok: false }) | null>(null);
  // Where to show it: over the table, which clips anything that leaves a cell.
  const [problemAt, setProblemAt] = useState<AnchorRect | null>(null);
  const queried = useRef<string | null>(null);
  // Once the edit is saved or cancelled, the input's blur (which fires as
  // it goes away) mustn't save the draft again over what was chosen.
  const closed = useRef(false);
  // Saved or cancelled, said at once (useTyped). Not a cell given another row (below): that edit is still to be finished.
  const ended = useRef(false);
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>(null);
  // Long text (a markdown string) is written in a box over the cell, where
  // lines have room; the cell itself is a row high. Measured from the cell.
  const cellAnchor = useRef<HTMLElement | null>(null);
  const [longAt, setLongAt] = useState<AnchorRect | null>(null);
  // The phone turned or the window resized: the box goes where the cell is
  // now, once the new layout has settled.
  useEffect(
    () =>
      onWindowResize(() => {
        for (const ms of [100, 300]) {
          setTimeout(() => {
            const el = cellAnchor.current;
            if (el) void measureAnchor(el).then((at) => at && setLongAt(at));
          }, ms);
        }
      }),
    [],
  );
  // Opened by typing a character: the caret goes after it, so the next
  // one adds to it. Opened any other way, the whole value is selected.
  const caretAtEnd = useRef(false);
  // Given another row's cell (a recycled row): start again, as a new cell
  // would. Closed, so the old input's blur as it goes doesn't save to this one:
  // what was typed there is saved to the row it was typed in (useTyped).
  const [heldFor, setHeldFor] = useState(rowKey);
  if (heldFor !== rowKey) {
    setHeldFor(rowKey);
    setEditing(false);
    setDraft("");
    setProblem(null);
    setProblemAt(null);
    setLongAt(null);
    queried.current = null;
    closed.current = true;
  }
  const hints = inputHints(field);
  // A cell's own formula is typed as a formula, whatever the column holds: letters and
  // brackets, not the number pad a number column asks for.
  // (Android's: iOS's number pad for numbers and punctuation has what a formula needs.)
  const typing = asFormula && PLATFORM_OS === "android" ? FORMULA_INPUT : hints;
  const { Select: SelectControl, DateInput: DateInputControl, CellProblem } = usePlatformControls();

  useEffect(() => {
    if (editing) {
      const el = inputRef.current;
      applyKeyboard(el, typing);
      const still = () => !closed.current;
      if (caretAtEnd.current && el && "setSelectionRange" in el) {
        // A native input's ref doesn't carry its value: what was typed is the draft.
        const end = (typeof el.value === "string" ? el.value : draft).length;
        // The caret placed once it has the focus (which waits a frame on Android).
        focusInput(el, {
          still,
          then: () => {
            try {
              el.setSelectionRange(end, end);
            } catch {
              // number and date inputs have no caret to place
            }
          },
        });
      } else if (el && "select" in el && typeof el.select === "function") el.select();
      else focusInput(el, { still });
    }
  }, [editing]);

  const startEdit = (text?: string, startFormula = false) => {
    if (editOutside?.(text, startFormula)) return;
    closed.current = false;
    ended.current = false;
    caretAtEnd.current = text !== undefined;
    // A cell with its own formula is edited as that formula (D52), in the reader's syntax, its `=` outside the box.
    const own = text === undefined && formula?.own !== undefined;
    // Asked to start one (Android's Cell Formula…): an empty formula, its `=` outside the box.
    const starting = startFormula && formula !== undefined;
    setAsFormula(own || starting);
    before.current = null;
    setDraft(starting ? "" : (text ?? (own ? cellFormulaText(formula!.own!, formula!.grid, formula!.syntax) : draftOf(value))));
    setProblem(null);
    queried.current = null;
    setEditing(true);
  };
  // A click edits the selected cell; an unselected one it leaves to the
  // table to select. Outside a table (no `selected`), a click edits.
  const clickToEdit = () => {
    if (selected === false) onSelect?.();
    else if (kind === "attachment" && onAttach) onAttach();
    else startEdit();
  };
  // The idle value's own click, unless the cell around it takes them.
  const idleClick = clicksFromCell ? undefined : clickToEdit;

  /**
   * Save the draft if the column can hold it (D42). Returns false, and
   * keeps the cell open with the reason, when it can't. On blur there's
   * no one to ask: a value that can't be held is dropped, and an early
   * year is kept, since it's a valid date.
   */
  const commit = (raw: string, how: "key" | "blur" = "key"): boolean => {
    const result = commitDraft(field, value, asFormula ? FORMULA_PREFIX + raw : raw, how, queried.current, formula);
    if (result.kind === "problem") {
      queried.current = result.queried;
      setProblem(result.check);
      void measureAnchor(inputRef.current).then(setProblemAt);
      return false;
    }
    closed.current = true;
    ended.current = true;
    setEditing(false);
    setProblem(null);
    if (result.kind === "dropped") return false;
    if (result.kind === "save") onCommit(result.value);
    if (result.kind === "formula") formula?.onSet(result.expr);
    return true;
  };

  const cancel = () => {
    closed.current = true;
    ended.current = true;
    setEditing(false);
    setProblem(null);
    // Kept while the app was away: what was there before it is put back.
    const had = before.current;
    before.current = null;
    if (had && had.own !== undefined) formula?.onSet(had.own);
    else if (had) onCommit(had.value);
  };

  // What the cell had when what's being typed was first kept with the edit still open (keepTyped).
  const before = useRef<{ value: unknown; own: string | undefined } | null>(null);
  useTyped(
    editing,
    {
      // As a tap on another cell leaves it: the table left, another view shown, or its row scrolled away.
      finish: () => void commit(draft, "blur"),
      keep: () => {
        const result = commitDraft(field, value, asFormula ? FORMULA_PREFIX + draft : draft, "blur", queried.current, formula);
        if (result.kind !== "save" && result.kind !== "formula") return;
        before.current ??= { value, own: formula?.own };
        if (result.kind === "save") onCommit(result.value);
        else formula?.onSet(result.expr);
      },
    },
    ended,
    rowKey,
  );

  useEffect(() => {
    if (!autoEdit || readOnly) return;
    if (PLATFORM_OS === "web") return startEdit();
    // Native: once the page has gone to the row, so what keeps a cell clear of the keyboard finds it where it is.
    const t = setTimeout(() => startEdit(), OPENS_AFTER_MS);
    return () => clearTimeout(t);
    // Only as the cell first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (editRequest && !readOnly) {
      if (kind === "attachment" && onAttach) onAttach();
      else startEdit(editRequest.text, editRequest.formula);
    }
    if (editRequest) onEditHeard?.();
    // Each request once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest?.n]);

  // Enter saves and moves down, Tab saves and moves across, Escape
  // cancels; each hands the keyboard back to the table.
  const onEditKey = (e: KeyEventLike) => {
    if (e.key === "Enter") {
      if (commit(draft)) onEditEnd?.("enter");
    } else if (e.key === "Tab") {
      e.preventDefault?.();
      if (commit(draft)) onEditEnd?.(e.shiftKey ? "shift-tab" : "tab");
    } else if (e.key === "Escape") {
      cancel();
      onEditEnd?.("escape");
    }
  };

  if (readOnly) {
    return (
      <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} />
    );
  }

  // Being edited outside the cell: show what is typed, as it is typed.
  if (outsideDraft !== undefined) {
    return (
      <html.div onClick={idleClick} style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>
        <html.span dir="auto" style={styles.cellOutsideDraft}>{outsideDraft}</html.span>
      </html.div>
    );
  }

  // An attachment a file can be chosen for: the file itself, or where one goes.
  if (kind === "attachment" && onAttach) {
    return (
      <>
        <html.div onClick={idleClick} style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>
          {attachedName !== "" ? (
            <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} />
          ) : (
            <html.span aria-label="Add a file" style={styles.attachmentAdd}>
              {selected ? "+ Add file" : "+"}
            </html.span>
          )}
        </html.div>
      </>
    );
  }

  // Boolean: toggle on click, no draft state. A formula that failed shows why, not an unticked box.
  if (kind === "boolean" && !(value instanceof FormulaError)) {
    return (
      <Toggle
        role="cell"
        checked={value === true}
        label={field?.title ?? field?.name}
        onChange={(checked) => {
          onSelect?.();
          onCommit(checked);
        }}
      />
    );
  }

  // A multi-select or a link with an outside editor: picked there, links
  // to many rows included (the editor ticks them on and off), as long as
  // there are rows to link to.
  if (
    field &&
    editOutside &&
    ((kind === "list" && enumOptions(field).length > 0) || (kind === "relation" && relationOptions(field, relatedTables).length > 0))
  ) {
    return (
      <html.div onClick={idleClick} style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>
        <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} />
      </html.div>
    );
  }

  // A list: a multi-select picks from its choices; a plain list is typed
  // as comma-separated text.
  // A relation to many rows is ticked on and off, as a multi-select is.
  if (kind === "relation" && relatesMany(field) && field) {
    return (
      <ListCell
        field={field}
        value={value}
        onCommit={onCommit}
        relatedTables={relatedTables}
        lines={lines}
        selected={selected}
        onSelect={onSelect}
        editRequest={editRequest}
        onEditEnd={onEditEnd}
        choices={linkedRows(field, relatedTables)}
        toggled={(id) => relationToggled(field, value, id, relatedTables)}
        onOpenRelation={onOpenRelation}
      />
    );
  }

  if (kind === "list" && field) {
    return (
      <ListCell
        field={field}
        value={value}
        onCommit={onCommit}
        relatedTables={relatedTables}
        lines={lines}
        selected={selected}
        onSelect={onSelect}
        editRequest={editRequest}
        onEditEnd={onEditEnd}
      />
    );
  }

  // Enum: select dropdown. Normalised via enumOptions() so both the
  // bare-string and { value, color, label } on-disk forms render.
  const enumOpts = enumOptions(field);
  // A relation to one row is picked the same way, from the related table's rows.
  const singleRelation = kind === "relation" && !relatesMany(field);
  const choiceOpts: SelectOption[] = singleRelation
    ? linkedRows(field, relatedTables)
    : choiceOptions(field, pictures);
  if (kind === "choice" || singleRelation) {
    if (!editing) {
      const shown = (
        <CellValue
          field={field}
          value={value}
          relatedTables={relatedTables}
          onOpenRelation={onOpenRelation}
          lines={lines}
        />
      );
      // On a phone the selected cell is itself the system's menu of
      // choices: its next tap chooses, as a text cell's next tap types.
      // Not a relation: its value has a button of its own (CellLink),
      // which a menu's label would swallow.
      // An outside editor offers the choices itself.
      if (kind === "choice" && selected !== false && SelectControl.opensFromTrigger && !editOutside) {
        return (
          <Select
            value={typeof value === "string" ? value : ""}
            options={[{ value: "", label: EMPTY_TEXT }, ...choiceOpts]}
            onChange={(next) => {
              commit(next);
              onEditEnd?.("done");
            }}
            label={field?.title ?? field?.name}
            trigger={<html.div style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>{shown}</html.div>}
          />
        );
      }
      return (
        <html.div onClick={idleClick} style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>
          {shown}
        </html.div>
      );
    }
    return (
      <Select
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={inputRef as any}
        value={typeof value === "string" ? value : ""}
        options={[{ value: "", label: EMPTY_TEXT }, ...choiceOpts]}
        // Where the choices open from the cell itself (the Mac's popover), the
        // cell keeps showing its value, its tag, while they're open, rather
        // than turning into a button of its label.
        {...(kind === "choice" && SelectControl.opensFromTrigger
          ? {
              trigger: (
                <html.div style={[styles.cellEditableIdle, cellAlignStyle(align ?? "start")]}>
                  <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} />
                </html.div>
              ),
            }
          : {})}
        onChange={(next) => {
          commit(next);
          onEditEnd?.("done");
        }}
        onKeyDown={(e: KeyEventLike) => {
          if (e.key === "Escape") {
            cancel();
            onEditEnd?.("escape");
          } else if (e.key === "Tab") {
            e.preventDefault?.();
            cancel();
            onEditEnd?.(e.shiftKey ? "shift-tab" : "tab");
          }
        }}
        onBlur={cancel}
        style={styles.cellInput}
      />
    );
  }

  // Text/number/integer: text input on click
  if (!editing) {
    const shown = (
      <CellValue
        field={field}
        value={value}
        relatedTables={relatedTables}
        onOpenRelation={onOpenRelation}
        lines={lines}
      />
    );
    // On a phone a selected date, time, or date and time is the system's
    // picker: its next tap picks, and typing on it still edits the text.
    const pickedKind = hints.kind === "date" || hints.kind === "time" || hints.kind === "datetime" ? hints.kind : null;
    if (pickedKind && selected !== false && DateInputControl.available && !editOutside) {
      return (
        <DateInputControl
          kind={pickedKind}
          value={draftOf(value)}
          onChange={(next) => {
            commit(next);
            onEditEnd?.("done");
          }}
          label={field?.title ?? field?.name}
          trigger={<html.div style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>{shown}</html.div>}
        />
      );
    }
    return (
      <html.div onClick={idleClick} style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}>
        {shown}
      </html.div>
    );
  }

  // Native HTML5 controls for time-shaped fields. On RN these would be
  // swapped for @react-native-community/datetimepicker (or similar); the
  // RSD strict-subset purity is deliberately broken here in favour of
  // platform-native pickers — see PR description.
  // A number's box takes `=` when the cell can have a formula: a number input would refuse it.
  const inputType = formula && inputKind(field) === "number" ? "text" : inputKind(field);
  // The stored value is a plain number; a currency format only changes
  // how it's shown. While editing, show the symbol beside the input so
  // it's clear what the number is in.
  const currencySymbol = currencySymbolOf(field);
  // Long text: the cell shows its value as it stands, and the writing is
  // done in a box over it. Enter is a new line, as in a row's page;
  // ⌘/Ctrl+Enter saves and moves down; Escape cancels; clicking away saves.
  if (field && displayOf(field) === "markdown" && kind === "text") {
    return (
      <>
        <html.span
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ref={(el: any) => {
            if (el && !cellAnchor.current) {
              cellAnchor.current = el;
              void measureAnchor(el).then(setLongAt);
            }
          }}
          style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor, cellAlignStyle(align ?? "start")]}
        >
          <CellValue field={field} value={value} relatedTables={relatedTables} lines={lines} />
        </html.span>
        {longAt && (
          <Portal>
            <html.textarea
              dir="auto"
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ref={(el: any) => {
                if (el && inputRef.current !== el) {
                  inputRef.current = el;
                  focusInput(el);
                  const end = el.value.length;
                  el.setSelectionRange?.(caretAtEnd.current ? end : 0, end);
                }
              }}
              aria-label={field.title ?? field.name}
              value={draft}
              onChange={(e: { target: { value: string } }) => {
                setDraft(e.target.value);
                setProblem(null);
              }}
              onBlur={() => {
                if (!closed.current) commit(draft, "blur");
              }}
              onKeyDown={(e: KeyEventLike) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault?.();
                  if (commit(draft)) onEditEnd?.("enter");
                } else if (e.key === "Enter") return;
                else onEditKey(e);
              }}
              style={[styles.cellLongText, styles.cellLongTextAt(longAt.top - 2, longAt.left - 2, Math.max(longAt.width + 4, 320))]}
            />
          </Portal>
        )}
      </>
    );
  }
  const input = (
    <html.input
        dir="auto"
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={inputRef as any}
      // The keyboard the field wants: a number pad, an @ for an email, no
      // capitals or corrections in a code (inputHints).
      {...inputAttributes(typing, inputType)}
      value={draft}
      onChange={(e: { target: { value: string } }) => {
        setDraft(e.target.value);
        setProblem(null);
      }}
      onBlur={() => {
        if (!closed.current) commit(draft, "blur");
      }}
      onKeyDown={(e: KeyEventLike) => {
        // Backspace before the formula's first character takes its `=`: what's left is a value (D52).
        const el = inputRef.current as { selectionStart?: number | null; selectionEnd?: number | null } | null;
        if (asFormula && e.key === "Backspace" && el?.selectionStart === 0 && el.selectionEnd === 0) {
          e.preventDefault?.();
          setAsFormula(false);
          return;
        }
        onEditKey(e);
      }}
      aria-invalid={problem && !problem.confirmable ? true : undefined}
      style={[styles.cellInput, cellInputFit]}
    />
  );
  // Before the box: a formula's `=`, or a currency's symbol. A div, not a span: on native a span is a run of
  // text, and an input inside one doesn't sit on its line.
  const affix = asFormula ? FORMULA_PREFIX : currencySymbol;
  const field_ = affix ? (
    <html.div style={styles.cellInputAffixed}>
      <html.span style={styles.cellInputAffix}>{affix}</html.span>
      {input}
    </html.div>
  ) : (
    input
  );
  if (!problem || !problemAt) return field_;
  if (CellProblem) {
    const suggestion = problem.suggestion;
    return (
      <>
        {field_}
        <CellProblem
          message={problem.message}
          confirmable={problem.confirmable === true}
          suggestion={
            suggestion
              ? {
                  label: `Use ${suggestion.slice(0, 4)}`,
                  onUse: () => {
                    setDraft(suggestion);
                    if (commit(suggestion)) onEditEnd?.("done");
                  },
                }
              : undefined
          }
          rect={problemAt}
        />
      </>
    );
  }
  return (
    <>
      {field_}
      <Portal>
      <html.span
        role="alert"
        style={[
          styles.cellProblem,
          // Kept inside the window: a cell in the last column is near its edge.
          styles.cellProblemAt(
            problemAt.top + problemAt.height + 6,
            !hasWindowSize() ? problemAt.left - 8 : Math.max(8, Math.min(problemAt.left - 8, window.innerWidth - 348)),
          ),
          problem.confirmable ? styles.cellProblemAsk : styles.cellProblemRefused,
        ]}
      >
        {problem.message}
        {problem.suggestion && (
          <html.button
            style={styles.cellProblemFix}
            // Keeps the input focused, so no blur saves the draft first.
            onMouseDown={(e: { preventDefault?: () => void }) => e.preventDefault?.()}
            onClick={() => {
              setDraft(problem.suggestion!);
              if (commit(problem.suggestion!)) onEditEnd?.("done");
            }}
          >
            Use {problem.suggestion.slice(0, 4)}
          </html.button>
        )}
      </html.span>
      </Portal>
    </>
  );
}

/** A line of the list below: a choice's tag, or a linked row's name, and 6 points above and below. */
const TAG_LINE_HEIGHT = 33;
const NAME_LINE_HEIGHT = 30;
/** A tag's own padding, either side of its name. */
const TAG_PADDING = 20;

/**
 * A list cell (D35). With a choice list it opens a picker of the choices,
 * each toggled on click and saved straight away, as Notion's multi-select
 * does; without one it's typed as comma-separated text.
 */
function ListCell({
  field,
  value,
  onCommit,
  relatedTables,
  lines,
  selected,
  onSelect,
  editRequest,
  onEditEnd,
  choices,
  toggled,
  onOpenRelation,
}: {
  field: Field;
  value: unknown;
  /** A related row's link, opened: shown as links, as a relation cell is. */
  onOpenRelation?: (address: string) => void;
  /** The choices, when they aren't the field's own (a relation's rows). */
  choices?: LinkedRow[];
  /** The value with a choice toggled, when that isn't listToggled's (a relation keeps its table's order). */
  toggled?: (choice: string) => unknown;
  onCommit: (next: unknown) => void;
  relatedTables?: Record<string, ParsedTable>;
  lines?: number;
  selected?: boolean;
  onSelect?: () => void;
  editRequest?: EditRequest;
  onEditEnd?: (how: EditEnd) => void;
}) {
  const items = listItems(value);
  const options = choices ?? enumOptions(field);
  const [open, setOpen] = useState(false);
  const pictures = useChoicePictures(PLATFORM_OS);
  // The platform's own list of several choices, where it has one (a popover on a Mac).
  const { ChooseMany } = usePlatformControls();
  const anchorId = `choices-${useId()}`;
  // The value as last toggled: toggles come faster than the table draws again.
  const latest = useRef(value);
  latest.current = value;
  const [text, setText] = useState("");
  // Whether the text box was focused since it opened: once, not on every keystroke.
  const textFocused = useRef(false);
  if (!open) textFocused.current = false;
  const [rect, setRect] = useState<AnchorRect | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anchor = useRef<any>(null);
  // Where the cell is, measured as the finger comes down, so the picker opens on the tap with nothing to wait for.
  const measuredAtPress = useRef<AnchorRect | null>(null);
  const measureOnPress = () => {
    measuredAtPress.current = null;
    void measureAnchor(anchor.current).then((r) => void (measuredAtPress.current = r));
  };
  const openPicker = async () => {
    ended.current = false;
    beforeKept.current = null;
    setText(listText(value));
    const ready = measuredAtPress.current;
    measuredAtPress.current = null;
    setRect(ready ?? (await measureAnchor(anchor.current)));
    setOpen(true);
  };
  useEffect(() => {
    if (editRequest) void openPicker();
    // Each request once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest?.n]);
  const close = (how: EditEnd) => {
    ended.current = true;
    setOpen(false);
    onEditEnd?.(how);
  };
  // A plain list, typed: kept as any cell's typing is.
  const ended = useRef(false);
  const typedList = () => {
    const next = listFromText(text);
    if (listText(next) !== listText(value)) onCommit(next);
  };
  const beforeKept = useRef<{ value: unknown } | null>(null);
  useTyped(
    open && options.length === 0,
    {
      finish: typedList,
      keep: () => {
        if (listText(listFromText(text)) !== listText(value)) beforeKept.current ??= { value };
        typedList();
      },
    },
    ended,
  );
  // Space or Enter toggles (the button's own); Escape closes; Tab closes and moves across.
  const onPickerKey = (e: MenuKeyEvent) => {
    if (e.key === "Escape") close("done");
    else if (e.key === "Tab") {
      e.preventDefault?.();
      close(e.shiftKey ? "shift-tab" : "tab");
    }
  };
  const shown = (
    <html.div
      id={anchorId}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={(el: any) => {
        anchor.current = el;
      }}
      onTouchStart={measureOnPress}
      onClick={() => {
        if (selected !== false) void openPicker();
        else onSelect?.();
      }}
      style={[styles.cellEditableIdle, PLATFORM_OS === "web" && styles.cellIdleCursor]}
    >
      <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} />
    </html.div>
  );
  if (!open) return shown;
  if (options.length === 0) {
    const commit = () => {
      if (ended.current) return;
      ended.current = true;
      setOpen(false);
      typedList();
    };
    return (
      <html.input
        dir="auto"
        type="text"
        autoFocus
        // RSD drops autoFocus on native, so it's focused here too, once (#281).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          if (!el || textFocused.current) return;
          textFocused.current = true;
          focusInput(el);
        }}
        value={text}
        placeholder="a, b, c"
        onChange={(e: { target: { value: string } }) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e: KeyEventLike) => {
          if (e.key === "Enter") {
            commit();
            onEditEnd?.("enter");
          } else if (e.key === "Escape") {
            const had = beforeKept.current;
            close("escape");
            if (had) onCommit(had.value);
          }
        }}
        style={styles.cellInput}
      />
    );
  }
  const marked = !choices && choiceOptions(field, pictures).some((o) => o.icon !== undefined || o.picture);
  const toggle = (choice: string) => onCommit(toggled ? toggled(choice) : listToggled(field, value, choice));
  const marks = markSize(choices ?? []);
  if (ChooseMany) {
    return (
      <>
        {shown}
        <ChooseMany
          options={choices ?? choiceOptions(field, pictures)}
          selected={items}
          onToggle={(choice) => {
            const next = toggled ? toggled(choice) : listToggled(field, latest.current, choice);
            latest.current = next;
            onCommit(next);
          }}
          anchor={anchorId}
          rect={rect}
          onClose={() => close("done")}
        />
      </>
    );
  }
  return (
    <>
      {shown}
      {rect ? (
        <MenuList
          anchor={rect}
          labels={options.map((o) => o.label ?? o.value)}
          itemHeight={choices ? NAME_LINE_HEIGHT : TAG_LINE_HEIGHT}
          mark={choices ? MARK_WIDTH[marks] : TAG_PADDING + (marked ? MARK_EXTRA_WIDTH : 0)}
          // The cell stays in sight: it changes with each one ticked.
          beside
          // The first one ticked, else the first, so arrows and Space work at once.
          startAt={Math.max(0, options.findIndex((o) => items.includes(o.value)))}
          multiple
          onDismiss={() => setOpen(false)}
          onKey={onPickerKey}
        >
          {(i, line) => {
            const o = options[i]!;
            return (
              <html.button
                key={o.value}
                ref={line.ref}
                role="option"
                aria-selected={items.includes(o.value)}
                style={[styles.rowMenuItem, styles.choiceItem, styles.choiceLine(choices ? NAME_LINE_HEIGHT : TAG_LINE_HEIGHT)]}
                onClick={() => toggle(o.value)}
              >
                <html.div style={styles.choiceCheck}>{items.includes(o.value) ? <Icon name="check" size={12} /> : null}</html.div>
                {/* A relation's rows are named, each with its picture or its colour's dot, not tagged as choices are. */}
                {choices ? (
                  <>
                    <ChoiceMark color={choices[i]!.color} picture={choices[i]!.picture} size={marks} near={line.near} />
                    <html.span style={styles.choiceName}>{choices[i]!.label}</html.span>
                  </>
                ) : (
                  <EnumPill pill={pillFor(field, o.value)} shrinks near={line.near} />
                )}
              </html.button>
            );
          }}
        </MenuList>
      ) : null}
    </>
  );
}

/** The symbol for a `currency:XXX` format, in the reader's locale, or null. */



/**
 * Floating ghost that follows the pointer during drag. Rendered via the
 * cross-platform `Portal` so it escapes any clipping ancestor (e.g. the
 * table's rounded `overflow: hidden`).
 */
function DragGhost({
  pointerPos,
  longPressMs,
  children,
}: {
  pointerPos: { x: number; y: number } | null;
  /** The handle's: where the system drags what's held, it draws it too. */
  longPressMs: number | undefined;
  children: ReactNode;
}) {
  const windowWidth = useViewportWidth();
  if (!pointerPos || dragsBySystem(longPressMs)) return null;
  // With a pointer, beside it, as a cursor carries it. Under a finger, centred
  // on it and kept on screen: beside the finger, at the screen's edge where a
  // card is taken to reach the next column, most of it was off screen.
  const touch = PLATFORM_OS === "ios" || PLATFORM_OS === "android";
  const x = touch ? Math.min(Math.max(8, pointerPos.x - GHOST_WIDTH / 2), windowWidth - GHOST_WIDTH - 8) : pointerPos.x + 14;
  const y = touch ? pointerPos.y - 24 : pointerPos.y + 14;
  return (
    <Portal>
      <html.div
        style={[styles.ghost, styles.ghostPosition(x, y)]}
      >
        {children}
      </html.div>
    </Portal>
  );
}

/**
 * The corner of a cell with a note (D57): hover shows the note where there's
 * a pointer, and a click or tap opens it, as a touch screen has no hover.
 */
/** A touch held this long reads the cell rather than opening it for typing. */
const LONG_PRESS_MS = 400;

function NoteCorner({ note, onOpen }: { note: string; onOpen?: () => void }) {
  return (
    <html.div style={styles.noteCorner}>
      <Tooltip text={note}>
        <html.button
          aria-label={`Note: ${note}`}
          style={styles.noteCornerButton}
          onClick={(event: { stopPropagation?: () => void }) => {
            event?.stopPropagation?.();
            onOpen?.();
          }}
        />
      </Tooltip>
    </html.div>
  );
}

function BodyBadge({ onClick, besideTitle }: { onClick?: () => void; besideTitle?: boolean }) {
  // A mark (the platform's or the host's: PlatformControls.PageMark) alone, with no chip around it; else the word.
  const { PageMark } = usePlatformControls();
  const badge = PageMark ? styles.bodyMark : styles.bodyBadge;
  const content = PageMark ? <PageMark /> : "page";
  if (!onClick) return <html.span aria-label="Has a page" style={[badge, besideTitle && styles.bodyBadgeBesideTitle]}>{content}</html.span>;
  // Beside a title, the hint's wrapper takes the badge's place and margins:
  // on native it's a Text, and a button inside one loses its own.
  return (
    <Hinted hint="This row has a page. Click to open it." style={besideTitle ? styles.bodyBadgeHintBesideTitle : undefined}>
    <html.button
      aria-label="Open page"
      onClick={(e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onClick();
      }}
      style={[badge, styles.bodyBadgeButton, besideTitle && styles.bodyBadgeButtonBesideTitle]}
    >
      {content}
    </html.button>
    </Hinted>
  );
}

/**
 * Edge to edge (`on`): what it holds scrolls sideways over the page's
 * margins to the screen's edges, starting and ending in line with the
 * page. Off: as it is.
 */
/** The flash of a changed cell, brightest first (styles.cellFlash0…3). */
const FLASH_STEPS = [0, 1, 2, 3].map((n) => (styles as unknown as Record<string, unknown>)[`cellFlash${n}`]) as unknown as (typeof styles)["cellFlash0"][];

function EdgeToEdge({
  on,
  fill,
  children,
  snapTo,
  scroll,
  over,
}: {
  on: boolean;
  fill?: boolean;
  children: ReactNode;
  /**
   * Drawn over the scroller rather than in it, as tall as it (the web's header band): a box
   * that scrolls sideways is one a sticky band inside it keeps to, never reaching the page's top.
   */
  over?: ReactNode;
  snapTo?: readonly number[];
  /** Where it's scrolled to, and its scroller, for a selection to be brought into view (as PaneScroll's). */
  scroll?: { ref: { current: unknown }; x: { current: number } };
}) {
  if (!on) return <>{children}</>;
  const scroller = (
      <HScroll
        snapTo={snapTo}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        scrollProps={
          {
            ...(fill ? { contentContainerStyle: PANE_CONTENT } : {}),
            ...(scroll
              ? {
                  ref: scroll.ref,
                  onScroll: (e: { nativeEvent: { contentOffset: { x: number } } }) => void (scroll.x.current = e.nativeEvent.contentOffset.x),
                  scrollEventThrottle: 16,
                }
              : {}),
          } as any
        }
      >
        <html.div style={[styles.bleedRow, fill && styles.fitGrow]}>
          <GutterSpacer />
          {children}
          <GutterSpacer />
        </html.div>
      </HScroll>
  );
  return (
    <Bleed>
      {over ? (
        <html.div style={styles.edgeHolder}>
          {scroller}
          <html.div style={styles.edgeOver}>{over}</html.div>
        </html.div>
      ) : (
        scroller
      )}
    </Bleed>
  );
}

const PANE_CONTENT = { flexGrow: 1 };

/** A board's columns, side by side: a sideways scroller of their own on React Native; the web's board scrolls itself. */
function BoardScroll({
  children,
  snapTo,
  scrollProps,
}: {
  children: ReactNode;
  snapTo?: readonly number[];
  scrollProps?: ComponentProps<typeof HScroll>["scrollProps"];
}) {
  return PLATFORM_OS === "web" ? <>{children}</> : <HScroll snapTo={snapTo} scrollProps={scrollProps}>{children}</HScroll>;
}

/** The columns beside a pinned one scroll inside the frame (`on`); edge to edge, the frame scrolls instead. */
function PaneScroll({
  on,
  children,
  scroll,
  snapTo,
}: {
  on: boolean;
  children: ReactNode;
  scroll?: { ref: { current: unknown }; x: { current: number } };
  snapTo?: readonly number[];
}) {
  return on ? (
    <HScroll
      snapTo={snapTo}
      // HScroll spreads these onto its ScrollView, ref included (its type leaves the ref out).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      scrollProps={
        scroll &&
        ({
          ref: scroll.ref,
          // What it holds is at least as wide as the pane, for columns that
          // share the width to fill it; wider (at their narrowest), it scrolls.
          contentContainerStyle: PANE_CONTENT,
          onScroll: (e: { nativeEvent: { contentOffset: { x: number } } }) => void (scroll.x.current = e.nativeEvent.contentOffset.x),
          scrollEventThrottle: 16,
        } as any)
      }
    >
      {children}
    </HScroll>
  ) : (
    <>{children}</>
  );
}

/** A cell's draft ("2026-03-01", "09:30", "2026-03-01T09:30") as a Date for the system's picker. */
function dateOfDraft(draft: string, kind: InputHintKind): Date | undefined {
  if (!draft) return undefined;
  if (kind === "time") {
    const [h, m] = draft.split(":").map(Number);
    if (h === undefined || Number.isNaN(h)) return undefined;
    const d = new Date();
    d.setHours(h, m ?? 0, 0, 0);
    return d;
  }
  const [date, time] = draft.split("T");
  const [y, mo, da] = (date ?? "").split("-").map(Number);
  if (!y || !mo || !da) return undefined;
  const [h, mi] = (time ?? "").split(":").map(Number);
  return new Date(y, mo - 1, da, h || 0, mi || 0);
}

/** A picked Date as the draft a cell of this kind takes, in local time. */
function draftOfDate(d: Date, kind: InputHintKind): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const time = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return kind === "date" ? date : kind === "time" ? time : `${date}T${time}`;
}

/** The outside editor's keyboard for each kind of entry (inputHints); a signed number needs a minus. */
const BAR_KEYBOARD: Partial<Record<InputHintKind, NonNullable<CellEditSession["keyboard"]>>> = {
  integer: "numeric",
  decimal: "decimal-pad",
  "signed-decimal": "numbers-and-punctuation",
  email: "email-address",
  url: "url",
  phone: "phone-pad",
};

/** A row at its place, with the group it starts, if any. */
type RowEntry = { row: Row; starts?: { label: string; count: number } };
const NO_SOURCE = memoryViewRows([]);
const NO_IDS: readonly string[] = [];
const NO_ENTRIES: RowEntry[] = [];

export function TableView({
  view,
  cut,
  fillWidth,
  onWidest,
  rows,
  schema,
  bodies,
  relatedTables,
  onUpdateRow,
  onUpdateField,
  onRenameField,
  onAddEnumValue,
  onRemoveEnumValue,
  onDeleteField,
  onMoveField,
  onRestoreSchema,
  onAddField,
  newFieldRequest,
  onAddRow,
  onDeleteRow,
  onDeleteRows,
  onAddToTable,
  onChangeAndAdd,
  onSelectRows,
  onDeleteFields,
  onCopyText,
  onOpenBody,
  onOpenRelation,
  onUpdateView,
  allRows,
  source: given,
  tableKey,
  sheet,
  onInsertRow,
  onAttachFile,
  onPlace,
  restorePlace,
  onTypeAhead,
  onPlaceMeasure,
  cells,
  onSetCellFormula,
  formQuestions,
  onSetIteration,
  onAskCellNote,
  onAskMerge,
  onMergeCells,
  onUnmerge,
  grid: mergeGrid,
  remoteImages,
}: ViewProps) {
  // Columns a form fills hold values only: `=` typed there is text (SPEC section 9, "Forms").
  const askedHere = useMemo(() => new Set(formQuestions ?? []), [formQuestions]);
  // Every prop as given, to tell a drawing the screen asked for from one
  // only the index's window caused (drawKey, below).
  // eslint-disable-next-line prefer-rest-params
  const tableProps = arguments[0] as Record<string, unknown>;
  const display = useDisplaySettings();
  const { formulaSyntax } = display;
  const rtl = useDirection() === "rtl";
  const fields = visibleFields(view, schema);
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);
  const linkedRows = useLinkedRows(remoteImages, PLATFORM_OS);
  const choicePictures = useChoicePictures(PLATFORM_OS);
  const titleField = fields[0];

  // Resizing: live values while a handle is dragged, committed to the
  // view (columnWidths / rowHeights, SPEC section 4) when it's let go.
  const [liveWidths, setLiveWidths] = useState<Record<string, number>>({});
  // The column being fitted, and the values read to measure it.
  const [fitting, setFitting] = useState<{ name: string; values: unknown[] } | null>(null);
  const fitAsked = useRef(false);
  const [liveRow, setLiveRow] = useState<{ rowId: string; h: number; by: "grip" | "line" } | null>(null);
  const resizeStart = useRef<{ at: number; size: number } | null>(null);
  // Each row's own height, else the view's default; the row being
  // resized follows the drag.
  const heightOf = (rowId: string) => (liveRow?.rowId === rowId ? liveRow.h : rowHeightOf(view, rowId));
  const haptics = useHaptics();
  // The height the drag last ticked at, so each line passed ticks once.
  const lastStep = useRef(0);
  const [editingFieldName, setEditingFieldName] = useState<string | null>(null);
  // The schema as a field's settings opened, for their Cancel to put back.
  const schemaBefore = useRef<TableSchema | null>(null);
  // A field renamed with its settings open: they follow it, and what Cancel puts back has the new name.
  const renamedField = useRef<{ from: string; to: string } | null>(null);
  useEffect(() => {
    const renamed = renamedField.current;
    renamedField.current = null;
    if (renamed && schemaBefore.current && editingFieldName === renamed.to) {
      schemaBefore.current = { ...schemaBefore.current, fields: schemaBefore.current.fields.map((f) => (f.name === renamed.from ? { ...f, name: renamed.to } : f)) };
      return;
    }
    schemaBefore.current = editingFieldName ? schema : null;
    // Only on opening and closing: what's changed since is what Cancel undoes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingFieldName]);
  // The field whose settings are open, by id: renamed on another device while they're open, they follow it
  // rather than closing (a field's name is how it's shown; its id is what it is).
  const editingFieldId = useRef<string | null>(null);
  useEffect(() => {
    editingFieldId.current = editingFieldName ? (schema.fields.find((f) => f.name === editingFieldName)?.id ?? editingFieldId.current) : null;
    // Only as settings open, close or follow a rename.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingFieldName]);
  useEffect(() => {
    if (!editingFieldName || schema.fields.some((f) => f.name === editingFieldName)) return;
    const id = editingFieldId.current;
    const now = id ? schema.fields.find((f) => f.id === id) : undefined;
    if (!now) return;
    renamedField.current = { from: editingFieldName, to: now.name };
    setEditingFieldName(now.name);
    // Followed as the schema changes under open settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema]);
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  // Ref typed loosely (`unknown`) because the underlying instance differs
  // per platform — HTMLButtonElement on web, a Pressable view ref on
  // native. measureAnchor() handles the platform-specific measurement.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const headerButtonRefs = useRef<Record<string, any>>({});
  // Each column's header slot, as laid out: where the merged blocks and the range are drawn from.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const headerSlotRefs = useRef<Record<string, any>>({});
  const schemaEditable = !!(onUpdateField && onAddEnumValue && onMoveField);
  // A formula cell opened to see how it was worked out: which row and
  // column, and where to anchor the panel. While it's open, the column is
  // tinted and the cells it read in that row are outlined.
  const [formulaCell, setFormulaCell] = useState<{ rowId: string; name: string; rect: AnchorRect } | null>(null);
  // A formula cell, measured as the finger comes down on it, so the tap opens its popover with nothing to wait for.
  const formulaPress = useRef<{ key: string; rect: AnchorRect } | null>(null);
  const measureFormulaOnPress = (key: string) => {
    formulaPress.current = null;
    void measureAnchor(cellRefs.current[key]).then((rect) => void (rect && (formulaPress.current = { key, rect })));
  };
  const formulaAtPress = (key: string): AnchorRect | undefined => {
    const pressed = formulaPress.current;
    formulaPress.current = null;
    return pressed?.key === key ? pressed.rect : undefined;
  };
  // A row's actions (open its page, insert, delete), offered the
  // platform's way: right-click on the web and macOS, touch and hold on a
  // phone. A host can replace the control (PlatformControlsProvider).
  const { RowActions, Sheet: SheetControl } = usePlatformControls();
  // Field settings shown apart from the header (an inspector, a sheet) don't
  // point at it, so they open on the click, not after it's measured.
  const settingsApart = !!SheetControl.presentsSettings;
  // Each row as last drawn, by id: what a key or a menu on a selected cell reads its note from (D57).
  const drawnRows = useRef(new Map<string, Row>());
  // When a touch on a cell began, to tell a long press from a tap. Cleared as
  // it's read, so a later click from a mouse is never taken for a long press.
  const pressedAt = useRef(0);
  const wasHeld = () => {
    const at = pressedAt.current;
    pressedAt.current = 0;
    return at !== 0 && Date.now() - at >= LONG_PRESS_MS;
  };
  const noteFor = (rowId: string, name: string) => ownNote(cells, rowId, name, drawnRows.current.get(rowId));
  const actionsFor = (rowId: string) => {
    // On iOS and the Mac each cell has its own menu (cellMenu), about what was pressed (#917).
    if (CELL_MENUS) return [];
    const spread = rangeMenu(rowId);
    return spread ?? rowActions(rowId, {
      onOpenBody,
      hasBody: bodies?.[rowId] !== undefined,
      onInsertRow,
      onFitRow: onUpdateView && !onAddToTable ? (id) => fitRow(id) : undefined,
      onResetRowHeight: onUpdateView && !onAddToTable && view.rowHeights?.[rowId] !== undefined ? (id) => resetRowHeight(id) : undefined,
      onDeleteRow,
      ...(onAddToTable ? { onAddToTable: (id: string) => onAddToTable([id]) } : {}),
      ...(onChangeAndAdd ? { onChangeAndAdd } : {}),
      ...(onAskCellNote && sel?.rowId === rowId ? { onCellNote: () => onAskCellNote(rowId, sel.name, noteFor(rowId, sel.name)) } : {}),
      // Android: a formula for the selected cell, as its keyboard for a number has no `=` to start one with.
      ...(PLATFORM_OS === "android" && onSetCellFormula && sel?.rowId === rowId && editable(sel.name) && !askedHere.has(sel.name) && takesCellFormula(fieldMap.get(sel.name))
        ? { onCellFormula: () => void openCell(rowId, sel.name, undefined, ownFormula(cells, rowId, sel.name, drawnRows.current.get(rowId)) === undefined) }
        : {}),
      // Held answers aren't hidden: they're added or deleted.
      ...(onUpdateView && !onAddToTable ? { onHideRow: (id: string) => onUpdateView(hiddenPatch(view, id, true)) } : {}),
      // Merged cells (D58): a range selected merges, from any of its rows; a selected block shows
      // its cells again; in a Sheet view, a block can be typed from the selected cell (B2:C4).
      ...mergeActions(rowId),
    });
  };
  // A range of cells selected, more than one cell or block, and the menu opened from a row in it:
  // about that range and nothing wider (#917). (Where each cell has its own menu, selectionMenu.)
  const rangeMenu = (rowId: string) => {
    const r = rowAtId.get(rowId);
    if (!range || isOneCell(range, merges) || r === undefined || r < range.row || r >= range.row + range.rows) return null;
    return selectionMenu();
  };
  const mergeActions = (rowId: string) => {
    const r = rowAtId.get(rowId);
    if (range && rangeMerges && onMergeCells && r !== undefined && r >= range.row && r < range.row + range.rows) {
      const from = cellAt({ row: range.row, col: range.col });
      const to = cellAt({ row: range.row + range.rows - 1, col: range.col + range.cols - 1 });
      return {
        onMergeRange: () => {
          onMergeCells({ rowId: from.rowId, field: from.name }, { rowId: to.rowId, field: to.name });
          setSel(from);
        },
      };
    }
    if (sel?.rowId !== rowId) return {};
    if (selBlock && onUnmerge) return { onUnmergeCells: () => onUnmerge(rowId, sel.name) };
    if (coords && sheet && onAskMerge) return { onMergeCells: () => onAskMerge(rowId, sel.name) };
    return {};
  };
  // The totals footer (SPEC section 4, `totals`), like Notion's Calculate.
  const [totalsMenu, setTotalsMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  // The phone turned or the window resized: a menu or panel placed over a
  // cell would stay where the cell was, so it's closed.
  useEffect(
    () =>
      onWindowResize(() => {
        setTotalsMenu(null);
        setFormulaCell(null);
      }),
    [],
  );
  const { Select: TotalsSelect } = usePlatformControls();
  const chooseTotal = (name: string, kind: ViewTotal | null) => {
    const next = { ...(view.totals ?? {}) };
    if (kind) next[name] = kind;
    else delete next[name];
    onUpdateView?.({ totals: Object.keys(next).length ? next : undefined });
    setTotalsMenu(null);
  };
  // The row just added from "+ New row": its first cell opens for typing
  // as it appears, then this clears (the cell's effect runs first).
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  // Added from the page's foot, it isn't drawn until the list has gone to it: it opens as it's drawn, soon after.
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  useEffect(() => {
    if (openRowId === null) return;
    const t = setTimeout(() => setOpenRowId(null), OPENS_WITHIN_MS);
    return () => clearTimeout(t);
  }, [openRowId]);
  // The selected cell, as a spreadsheet has one: arrows move it, Enter or
  // typing edits it (#85). Cleared when focus leaves the table.
  const [sel, setSelOnly] = useState<{ rowId: string; name: string } | null>(null);
  // A range of cells (cellRange): from the selected cell to this one. A new
  // selection starts without one; a corner dragged moves the selected cell
  // too (setSelOnly), keeping the range.
  const [rangeTo, setRangeTo] = useState<{ rowId: string; name: string } | null>(null);
  // The corner dot being dragged, drawn larger while it's held.
  const [heldDot, setHeldDot] = useState<"start" | "end" | null>(null);
  // The range is whole rows or whole columns (#917): chosen from a row's number or a column's
  // header (or Select Row, Select Column), and its menu is theirs. Anything else is cells.
  const [selWhole, setSelWhole] = useState<"rows" | "columns" | null>(null);
  const setSel = (next: { rowId: string; name: string } | null) => {
    setSelOnly(next);
    setRangeTo(null);
    setSelWhole(null);
  };
  // A cell asked to open for editing (Enter, or a key typed on it). It clears
  // once the cell has heard it (`onEditHeard`), so the cell doesn't open
  // again when its row is scrolled away and drawn anew.
  const [editReq, setEditReq] = useState<{ rowId: string; name: string; req: EditRequest } | null>(null);
  const editHeard = useCallback(() => setEditReq(null), []);
  // An editor outside the table (#352), when the host provides one: the
  // draft it is typing into a cell, or into a formula column, shown live.
  const editor = useCellEditor();
  const [barDraft, setBarDraft] = useState<{ rowId: string; name: string; text: string } | null>(null);
  const [barFormula, setBarFormula] = useState<{ rowId: string; name: string; draft: string } | null>(null);
  const barSession = useRef<CellEditSession | null>(null);
  const barSeq = useRef(0);
  // Another view or table on screen (or this one gone): the open edit ends with it, kept as typed, in the table
  // it was typed in (an edit says which). Without this the editor kept editing a field that was no longer shown.
  const barTyped = barDraft?.text ?? barFormula?.draft;
  useTyped(
    barTyped !== undefined,
    {
      finish: () => {
        const open = barSession.current;
        if (!open) return;
        if (!open.leave?.(barTyped!)) open.cancel();
        barSession.current = null;
        editor?.end(open.key);
      },
      keep: () => barSession.current?.keep?.(barTyped!),
    },
    undefined,
    `${view.id}\u0000${tableKey ?? ""}`,
  );
  useEffect(
    () => () => {
      // A choice or a date, saved as it was picked: nothing typed.
      const open = barSession.current;
      if (!open) return;
      barSession.current = null;
      open.cancel();
      editor?.end(open.key);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, view.id, tableKey],
  );
  // When this table goes (another view, another table), nothing in it is
  // selected any more: the editor is told, or it goes on showing the cell.
  useEffect(() => () => editor?.select(null), [editor, view.id, tableKey]);
  // The editor shows the selected cell, and can deselect it or edit it.
  useEffect(() => {
    if (!editor) return;
    const row = sel ? rowOf(sel.rowId) : undefined;
    const field = sel ? fieldMap.get(sel.name) : undefined;
    if (!sel || !row || !field) return editor.select(null);
    // A cell with its own formula shows that formula, as it's edited: the "=" apart, then the text
    // in the reader's syntax (the stored form untouched). Its value is in the cell itself.
    const own = ownFormula(cells, sel.rowId, sel.name, row);
    const selectedNote = ownNote(cells, sel.rowId, sel.name, row);
    editor.select({
      rowId: sel.rowId,
      name: sel.name,
      label: field.title ?? field.name,
      // The row's name is this cell: said once.
      rowLabel: sel.name === titleField ? "" : titled(row, titleField),
      ...(own !== undefined ? { prefix: FORMULA_PREFIX } : {}),
      text: own !== undefined
        ? cellFormulaText(own, grid ? { ...grid, here: sel.rowId } : undefined, formulaSyntax)
        : field.computed
        ? formulaDraftOf(field, grid ? { ...grid, here: sel.rowId } : undefined, formulaSyntax)
        : field.relation
          ? // A link reads as the rows it points at, as the cell shows them.
            (() => {
              const names = new Map(relationOptions(field, relatedTables).map((o) => [o.value, o.label] as const));
              const ids = Array.isArray(row[sel.name]) ? listItems(row[sel.name]) : row[sel.name] ? [String(row[sel.name])] : [];
              return ids.map((id) => names.get(id) ?? id).join(", ");
            })()
          : field.categories
            ? // Choices by their labels, never what's stored.
              shownText(describeCell(field, row[sel.name], display))
            : formatCellValue(field, row[sel.name], display),
      formula: own === undefined && field.computed !== undefined,
      // A cell's note first (D57): on a touch screen, selecting the cell is how it's read.
      ...(selectedNote !== undefined
        ? { description: `Note: ${selectedNote}` }
        : field.description
          ? { description: field.description }
          : {}),
      // What the web's header hover says, for a platform with no hover.
      facts: (() => {
        const hint = fieldHint({ field, name: sel.name, schema, editable: false, formulaSyntax });
        // A formula that failed: what's wrong first, as a hover says it on the web (#685).
        const value = row[sel.name];
        const problem = value instanceof FormulaError ? formulaErrorShow(value, field, formulaSyntax).explanation : undefined;
        return [selectedNote !== undefined ? `Note: ${selectedNote}` : undefined, problem, hint.facts.join(" · "), hint.description, hint.formula, hint.storedAs]
          .filter(Boolean)
          .join("\n\n");
      })(),
    });
  });
  /** Where a cell is, each time it's asked. */
  const whereIs = (rowId: string, name: string) => () => measureAnchor(cellRefs.current[`${rowId}\u0000${name}`]);
  useEffect(() => {
    if (!editor) return;
    editor.attach({
      deselect: () => setSel(null),
      editSelected: () => void (sel && openCell(sel.rowId, sel.name)),
      revealSelected: () => void (sel && measureAnchor(cellRefs.current[`${sel.rowId}\u0000${sel.name}`]).then((rect) => rect && editor.reveal?.(rect, whereIs(sel.rowId, sel.name)))),
      // As clicking the heading does; a sheet ignores where the heading is,
      // but the editor waits for a place, so a heading scrolled away still opens it.
      ...(schemaEditable
        ? {
            openFieldSettings: (name: string) => {
              setFormulaCell(null);
              void measureAnchor(headerButtonRefs.current[name]).then((rect) => {
                setAnchorRect(rect ?? { top: 0, left: 0, width: 0, height: 0 });
                setEditingFieldName(name);
              });
            },
          }
        : {}),
    });
  });
  useEffect(() => () => editor?.attach(null), [editor]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gridRef = useRef<any>(null);
  // Where the keys come from on macOS, which needs a view of its own for them (GridKeys).
  const keysRef = useRef<GridKeysHandle | null>(null);
  // On the Mac, a table that comes into view takes the keyboard, so the first
  // arrow selects its first cell (gridKey) without a click first. Not on the
  // web, where focusing would scroll the page, nor on a phone; nor where the
  // host says not to (a document's embeds: KeyboardOnShow).
  const keyboardOnShow = useContext(KeyboardOnShow);
  useEffect(() => {
    if (PLATFORM_OS !== "macos" || !keyboardOnShow) return;
    const t = setTimeout(() => keysRef.current?.focus(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);
  useEffect(() => {
    // A row in the index is selected by its id whether or not it's on screen: the list goes to it.
    if (focusRowId && (indexed || rows.some((r) => r.id === focusRowId))) {
      // Straight there, not seen as it moves: one move, before the cell is asked about.
      const at = placeOfId(focusRowId);
      if (at >= 0) paneRows.current?.scrollIndexIntoView(at);
      setSel({ rowId: focusRowId, name: fields[0]! });
      setFocusRowId(null);
    }
  }, [rows, focusRowId, given?.version]);
  // Which "+ New row" the pointer is on: a group's, by its last row's place, or the table's.
  const [newRowHot, setNewRowHot] = useState<number | "end" | null>(null);
  const addRow = onAddRow
    ? (values?: Record<string, unknown>) => {
        const id = values ? onAddRow(values) : onAddRow();
        if (typeof id !== "string") return;
        setFocusRowId(id);
        setOpenRowId(id);
      }
    : undefined;
  const newRowShown = !!addRow;
  useAskedOfView("add", () => addRow?.());
  const totals = view.totals ?? {};
  // Where totals are chosen in the view's settings (a phone's settings
  // form), an empty footer is only noise: it shows once a column has a total.
  const { SettingsForm: settingsForm } = usePlatformControls();
  // Nor under a table cut to its first rows (`cut`): an empty row there reads as part of what was left out.
  const leavesOut = cut !== undefined && (given ? given.count : rows.length) > cut;
  const showTotals = Object.keys(totals).length > 0 || (!!onUpdateView && !settingsForm && !leavesOut);
  // No totals chosen: the footer is only a place to choose one, so it
  // stays quiet (no fill, rules or separators) until "Calculate" is hovered.
  const quietTotals = Object.keys(totals).length === 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cellRefs = useRef<Record<string, any>>({});
  const openFormulaField = formulaCell ? fieldMap.get(formulaCell.name) : undefined;
  // A sheet (SPEC section 4, `coordinates`): lettered columns, numbered
  // rows, in this view's order, and formulas typed and shown as =B7.
  const coords = view.coordinates === true;
  // The rows, by place: in group order when the view groups, and row numbers
  // follow what's shown. They are either all here (`rows`), or in the index
  // (`source`), read a window at a time around what the list is showing. A
  // row of the index that hasn't arrived has no entry, and is drawn empty at
  // its height.
  const indexed = given !== undefined;
  const [shownRange, setShownRange] = useState({ start: 0, end: 80 });
  const windowRows = useViewWindow(given ?? NO_SOURCE, shownRange.start, shownRange.end);
  const windowStart = Math.max(0, shownRange.start);
  // Rows with a height of their own, by id: their places come from the source.
  const ownHeights = useMemo(
    () => [...new Set([...Object.keys(view.rowHeights ?? {}), ...(liveRow ? [liveRow.rowId] : [])])],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view.rowHeights, liveRow?.rowId],
  );
  const facts = useViewFacts(given ?? NO_SOURCE, indexed ? ownHeights : NO_IDS);
  const inMemory = indexed ? NO_ENTRIES : groupedRows(view, rows, schema);
  // Cut to its first rows (`cut`), only those have a place; the totals and each group's count are still of every row.
  const whole = indexed ? given.count : inMemory.length;
  const total = cut === undefined ? whole : Math.min(whole, cut);
  const groupStarts = indexed
    ? new Map(facts.groups.map((g) => [g.start, { label: groupLabel(g.key, view.group?.field ?? "", schema), count: g.count }] as const))
    : null;
  const startsAt = (place: number) => (groupStarts ? groupStarts.get(place) : inMemory[place]?.starts);
  // Each group ends with a "+ New row" of its own, which gives the row the group's value, so it stays there.
  // Not where that value is worked out: then only the table's end has one.
  const groupAdds = newRowShown && total > 0 && !!view.group && !!fieldMap.get(view.group.field) && !fieldMap.get(view.group.field)!.computed;
  const newRowAfter = (place: number) => groupAdds && (place === total - 1 || !!startsAt(place + 1));
  const newRowHeight = (place: number) => NEW_ROW_HEIGHT + (place === total - 1 && !showTotals ? 0 : ROW_BORDER);
  const entryAt = (place: number): RowEntry | undefined => {
    if (!groupStarts) return inMemory[place];
    const row = windowRows[place - windowStart];
    if (!row) return undefined;
    const starts = groupStarts.get(place);
    return starts ? { row, starts } : { row };
  };
  const idAt = (place: number) => entryAt(place)?.row.id;
  // The rows held, by id: all of them in memory, the window's of an index.
  let heldById: { place: Map<string, number>; row: Map<string, Row> } | null = null;
  const held = () => {
    if (heldById) return heldById;
    const place = new Map<string, number>();
    const row = new Map<string, Row>();
    const hold = (r: Row, at: number) => {
      if (place.has(r.id)) return;
      place.set(r.id, at);
      row.set(r.id, r);
    };
    if (indexed) windowRows.forEach((r, i) => r && hold(r, windowStart + i));
    else inMemory.forEach((d, i) => hold(d.row, i));
    return (heldById = { place, row });
  };
  const placeOfId = (id: string) => held().place.get(id) ?? -1;
  const rowOf = (id: string) => held().row.get(id);
  // The rows go through a list that draws only what's on screen (RowList):
  // each item is a place: its row and, when it starts a group, the band above it.
  const places = useMemo(() => Array.from({ length: total }, (_, i) => i), [total]);
  const rowKeyOf = (place: number) => (indexed ? String(place) : (idAt(place) ?? String(place)));
  const defaultHeight = view.rowHeight ?? DEFAULT_ROW_HEIGHT;
  // The places of the rows with a height of their own.
  const tallAt = new Map<number, number>();
  for (const id of ownHeights) {
    // From an index, a row's place is asked for and arrives a moment later;
    // a row on screen (one being resized, or just saved) is already known
    // from the rows drawn, so the rows below it move with it at once.
    const place = indexed ? (facts.places.get(id) ?? placeOfId(id)) : placeOfId(id);
    if (place >= 0) tallAt.set(place, heightOf(id));
  }
  // A row's border is outside its height, so it adds its 1 px, except under
  // the last row when nothing follows it (tableRowLast). A group's band adds
  // its height and border likewise.
  const rowItemHeight = (place: number) =>
    (tallAt.get(place) ?? defaultHeight) +
    (place === total - 1 && !newRowShown ? 0 : ROW_BORDER) +
    (startsAt(place) ? GROUP_ROW_HEIGHT + ROW_BORDER : 0) +
    (newRowAfter(place) ? newRowHeight(place) : 0);
  const rowsVersion = `${view.rowHeight ?? ""}|${JSON.stringify(view.rowHeights ?? {})}|${liveRow?.rowId ?? ""}:${liveRow?.h ?? ""}|${
    // Not the source's own version: an edit changes that, and no row's height.
    indexed
      ? `${given.count}:${facts.groups.map((g) => g.start).join(",")}:${[...facts.places.values()].join(",")}`
      : // In memory: where each group starts (an edit can move a row to another group, and its heading with it), and which rows are tall.
        `${total}:${view.group ? inMemory.flatMap((d, place) => (d.starts ? [place] : [])).join(",") : ""}:${[...tallAt.keys()].join(",")}`
  }|${
    // The last row has no rule under it when nothing follows it.
    newRowShown ? 1 : 0
  }${groupAdds ? 1 : 0}${showTotals ? 1 : 0}`;
  // The selected row's grip hangs below it, over the next row.
  const rowRaised = (place: number) => !!sel && idAt(place) === sel.rowId;
  // Every place's top, without drawing any: for going to a row and for saying where one is.
  const layoutOf = () => {
    const marks: RowMark[] = [];
    if (groupStarts) for (const place of groupStarts.keys()) marks.push({ place, before: GROUP_ROW_HEIGHT + ROW_BORDER });
    else inMemory.forEach((d, place) => d.starts && marks.push({ place, before: GROUP_ROW_HEIGHT + ROW_BORDER }));
    for (const [place, height] of tallAt) marks.push({ place, taller: height - defaultHeight });
    // A group ends where the next one starts, and the last with the table.
    if (groupAdds) {
      const ends = groupStarts ? [...groupStarts.keys()] : inMemory.flatMap((d, place) => (d.starts ? [place] : []));
      for (const start of [...ends, total]) if (start > 0 && start <= total) marks.push({ place: start - 1, taller: newRowHeight(start - 1) });
    }
    // The last row has no rule under it when nothing follows it (rowItemHeight).
    if (total > 0 && !newRowShown) marks.push({ place: total - 1, taller: -ROW_BORDER });
    return rowLayout(total, defaultHeight + ROW_BORDER, marks);
  };
  // The page's foot has "+ New row" while the table's end is further down. Grouped, it's the group there it adds to.
  const page = useContext(PageScrollContext);
  const footPlace = (y: number): number | null => {
    const top = page?.windowTop() ?? null;
    const from = paneRows.current?.top() ?? null;
    if (top === null || from === null || total === 0 || y + top < from) return null;
    return Math.min(total - 1, laid().layout.at(y + top - from));
  };
  // Asked at every scroll of a grouped table: worked out once for the rows as they are.
  const laidLast = useRef<{ of: string; layout: ReturnType<typeof layoutOf>; starts: number[] } | null>(null);
  const laid = () => {
    if (laidLast.current?.of !== rowsVersion) {
      const starts = groupStarts ? [...groupStarts.keys()] : inMemory.flatMap((d, place) => (d.starts ? [place] : []));
      laidLast.current = { of: rowsVersion, layout: layoutOf(), starts: starts.sort((a, b) => a - b) };
    }
    return laidLast.current;
  };
  const groupAt = (place: number) => {
    const { starts } = laid();
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid]! <= place) lo = mid + 1;
      else hi = mid;
    }
    return lo === 0 ? undefined : startsAt(starts[lo - 1]!);
  };
  const tableEnd = usePinnedAdd(
    addRow && total > 0
      ? {
          labelAt: (y) => {
            if (!groupAdds) return "New row";
            const place = footPlace(y);
            const value = place === null ? undefined : entryAt(place)?.row[view.group!.field];
            const label = place === null || value === undefined || value === null || value === "" ? undefined : groupAt(place)?.label;
            return label ? `New row in ${label}` : "New row";
          },
          add: (y) => {
            const place = groupAdds ? footPlace(y) : null;
            const value = place === null ? undefined : entryAt(place)?.row[view.group!.field];
            addRow(value === undefined || value === null ? undefined : { [view.group!.field]: value });
          },
          away: PLATFORM_OS !== "macos" && sel !== null,
          // Grouped, each group ends with its own: the foot's goes as the last one arrives.
          settles: !groupAdds,
        }
      : null,
  );
  /**
   * A place's item: its row as `draw` draws it, or, while it's on its way
   * from the index, an empty row of its height in `pane`'s columns: the
   * same cells and lines as a row, so the grid stays whole and only the
   * values arrive.
   */
  const drawn = (place: number, draw: (entry: RowEntry, place: number) => ReactNode, pane: "frozen" | "rest"): ReactNode => {
    const entry = entryAt(place);
    if (entry) return draw(entry, place);
    const frozen = pane === "frozen";
    const names = frozen && frozenOn ? frozenNames : restNames;
    const numbered = coords && (frozen || !frozenOn);
    return (
      <>
        {startsAt(place) && <html.div style={[styles.tableRow, styles.groupRow, frozen ? styles.frozenEdge : restRowWidth()]} />}
        <html.div
          style={[
            styles.tableRow,
            styles.rowHeight(tallAt.get(place) ?? defaultHeight),
            frozen ? styles.frozenEdge : restRowWidth(),
            place === total - 1 && !newRowShown && styles.tableRowLast,
          ]}
        >
          {numbered && <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth)]} />}
          {names.map((name, idx) => (
            <html.div
              key={name}
              style={[styles.tableCell, columnStyle(name), (idx !== names.length - 1 || closes(name)) && styles.tableCellSeparator]}
            />
          ))}
        </html.div>
      </>
    );
  };
  // What the list is showing decides the window read from an index, with room either side.
  // Further ahead the way the list is scrolling, so a fast scroll finds
  // its rows already read rather than drawing each one twice, empty and then
  // filled: two of the index's pages (VIEW_PAGE) ahead, a few rows behind.
  const lastShown = useRef(0);
  const onShown = indexed
    ? (first: number, last: number) => {
        const down = first >= lastShown.current;
        lastShown.current = first;
        const start = Math.max(0, Math.floor((first - (down ? 60 : 400)) / 40) * 40);
        const end = Math.ceil((last + (down ? 400 : 60)) / 40) * 40;
        setShownRange((was) => (was.start === start && was.end === end ? was : { start, end }));
      }
    : undefined;
  const frozenRows = useRef<RowListHandle | null>(null);
  const paneRows = useRef<RowListHandle | null>(null);
  // The columns beside the frozen one, when they scroll sideways in their own pane, and how far.
  const paneScroll = { ref: useRef<unknown>(null), x: useRef(0) };
  const pageReveal = useContext(PageReveal);
  // A cell just changed from outside it (a fix), washed green for a moment.
  const [flashed, setFlashed] = useState<{ key: string; step: number } | null>(null);
  const gutter = useContext(PageGutter);
  const groupTitle = view.group ? (fieldMap.get(view.group.field)?.title ?? view.group.field) : "";
  // A group's heading: its field and value ("Status · Done"). Held answers ("To review") are grouped by why they
  // were held, which their headings say alone.
  const headingOf = (label: string) => (view.held || !groupTitle ? label : `${groupTitle} · ${label}`);
  // Typed and shown against the grid as saved, so =C3 means the same row
  // whatever this reader's sort or search (D41).
  // (A Sheet view is never held in an index, so only rows in memory have a grid.)
  const grid = viewGrid(view, fields, indexed ? [] : inMemory.map((d) => d.row.id), sheet);
  // The cells the open formula reads, outlined: by row id, this row, or by place (D41).
  const inputCells = formulaCell
    ? formulaInputCells(openFormulaField, formulaCell.rowId, view, fields, sheet?.order)
    : barFormula
      ? formulaInputCells(fieldMap.get(barFormula.name), barFormula.rowId, view, fields, sheet?.order)
      : new Set<string>();
  // A formula being written in the outside editor: every row of its column
  // shows what the draft makes, once it compiles. The column is the preview.
  const barColumn = (() => {
    if (!barFormula) return null;
    const field = fieldMap.get(barFormula.name);
    const row = rowOf(barFormula.rowId);
    if (!field || !row) return null;
    const ex = explainFormula({
      field, row, fields: schema.fields, draft: barFormula.draft, editable: true,
      grid: grid ? { ...grid, here: barFormula.rowId } : undefined, allRows, computeOptions: { tables: relatedTables, self: tableKey },
    });
    const computed = ex.save?.computed;
    if (!computed) return null;
    const trial = schema.fields.map((f) => (f.name === field.name ? { ...f, computed } : f));
    const out = computeRows({ fields: trial }, allRows ?? rows, { tables: relatedTables, self: tableKey }).rows;
    return new Map(out.map((r) => [r.id, r[field.name]] as const));
  })();
  const canAddField = !!onAddField;
  // A new field can land past the right edge: bring its header into view
  // once it has rendered.
  const [addedField, setAddedField] = useState<string | null>(null);
  // The new-field editor, opened from somewhere other than its "+": a
  // column's Insert Field Left or Right (with where the field goes, and the
  // column's header to open by), or the host's New Field.
  const [fieldAsk, setFieldAsk] = useState<{ id: number; anchor?: AnchorRect; place?: { name: string; side: "before" | "after" } } | null>(null);
  const asks = useRef(0);
  const addField = (field: Field) => {
    onAddField?.(field, fieldAsk?.place);
    setAddedField(field.name);
  };
  // A field's settings, at its header: from the header's menu (Field Settings…), or a tap where a
  // tap doesn't select the column.
  // Each header, measured as the finger comes down on it: its settings then open on the tap, at once.
  const headerAtPress = useRef(new Map<string, AnchorRect>());
  const measureHeaderOnPress = (name: string) => {
    headerAtPress.current.delete(name);
    void measureAnchor(headerButtonRefs.current[name]).then((r) => void (r && headerAtPress.current.set(name, r)));
  };
  const openFieldSettings = async (name: string) => {
    const ready = headerAtPress.current.get(name);
    headerAtPress.current.delete(name);
    if (settingsApart || ready) {
      if (ready) setAnchorRect(ready);
      setEditingFieldName(name);
      if (!ready) {
        const rect = await measureAnchor(headerButtonRefs.current[name]);
        if (rect) setAnchorRect(rect);
      }
    } else {
      const rect = await measureAnchor(headerButtonRefs.current[name]);
      if (rect) setAnchorRect(rect);
      setEditingFieldName(name);
    }
  };
  const insertField = async (name: string, side: "before" | "after") => {
    const anchor = (await measureAnchor(headerButtonRefs.current[name])) ?? undefined;
    setFieldAsk({ id: ++asks.current, anchor, place: { name, side } });
  };
  const addFieldButton = (compact: boolean) => (
    <Hinted box hint="Add a field">
      <AddFieldButton
        compact={compact}
        hug={!compact}
        existingNames={new Set(schema.fields.map((f) => f.name))}
        fields={schema.fields}
        grid={grid}
        onAdd={addField}
        request={fieldAsk}
        onClosed={() => setFieldAsk(null)}
      />
    </Hinted>
  );
  // The host's New Field: the end of the header comes into view, and the
  // editor opens from its "+".
  useEffect(() => {
    if (!newFieldRequest || !canAddField) return;
    const last = fields[fields.length - 1];
    if (last) headerButtonRefs.current[last]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    setFieldAsk({ id: ++asks.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newFieldRequest]);
  useEffect(() => {
    if (!addedField) return;
    const el = headerButtonRefs.current[addedField];
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
    setAddedField(null);
  }, [addedField, fields]);
  // Editors for the last columns on screen open back towards the table,
  // so they stay inside the window: leftwards in a left-to-right layout,
  // rightwards in a right-to-left one. On screen, not in the schema: a
  // view can hide or reorder fields, so the schema's last field may not
  // be the last shown.
  const opensTowardStart = (name: string) => fields.indexOf(name) >= Math.max(0, fields.length - 2);

  // Frozen primary column on the left, scrollable rest on the right —
  // useful on wide viewports for tables with many columns. On narrow
  // portrait viewports it ate too much real estate (the title column
  // is the widest), so default it off there: the table falls back to
  // a single horizontal scroll over all fields, primary included.
  // On the Mac a table is laid out for a pointer however narrow its window:
  // a window dragged under the touch width took the phone's layout a moment
  // after the drag, when the window's size reached it, and the table jumped
  // to columns of another width.
  const compact = useCompactViewport(TOUCH_VIEWPORT_MAX);
  const wide = PLATFORM_OS === "macos" || !compact;
  // Frozen columns are, for now, the web's wide layout. Elsewhere a table is
  // edge to edge, as the markdown library's tables are and the phone's always
  // were: it fills the width when it fits, and when it doesn't it scrolls
  // sideways over the page's margins, to its edges, rather than inside a
  // frame with a margin either side.
  const freezePrimary = wide && PLATFORM_OS === "web";
  // The frozen columns are the first in the visible order: the view's
  // `frozen.columns` of them (D58), the title field alone when it doesn't
  // say, and never all of them, so something is left to scroll. Empty
  // tables (no fields) still render a placeholder header. The left pane
  // gets the frozen columns and the right pane the rest; with none
  // frozen, the right pane gets all fields and the left pane is unused.
  const frozenCount = freezePrimary ? Math.min(frozenColumnsOf(view), Math.max(1, fields.length - 1)) : 0;
  const frozenNames = fields.slice(0, frozenCount);
  const frozenOn = frozenNames.length > 0;

  // Responsive cell width: cells fill the table's CONTAINER when
  // there's room (wide windows) and snap to MIN_CELL_WIDTH on narrow
  // viewports (mobile portrait), triggering horizontal scroll via the
  // consumer's ScrollView wrapper. Reactive via `useContainerWidth`
  // (web: ResizeObserver on the outer table div; native: RN onLayout).
  // Container-measured (not viewport-measured) so a sidebar-narrowed
  // main pane on web gets the right cell sizes, and an embedded
  // table inside a constrained panel does the right thing too.
  // In a frame, the layout keeps the columns right as its width changes
  // (columnShare): the table isn't drawn again at each step of a window
  // being resized, only once it's still.
  const { measureProps, width: containerWidth } = useContainerWidth(() => wide);

  // Column-width model. The earlier version divided the container by
  // `fields + 1` (counting the "+ Field" slot) but then rendered that
  // slot at a FIXED width — so every row fell short of the container
  // by `cellWidth − ADD_FIELD_COLUMN_WIDTH`, leaving a dead strip on
  // the right (the "misaligned" look). Three corrections:
  //
  //   1. Divide by the DATA columns only (`fields.length`); the
  //      "+ Field" slot is a fixed-width reservation, not a 1/N share.
  //   2. Subtract that reservation (and the table's own 1px borders, +
  //      the frozen column's 1px divider) up front so the summed
  //      columns never exceed the content box and spawn a spurious
  //      horizontal scrollbar.
  //   3. Hand the `floor()` remainder out one pixel at a time to the
  //      leftmost columns so the columns sum EXACTLY to the available
  //      width — no hairline gap between the last cell and the border.
  //
  // The frozen-pane case needs no special math: the frozen column and
  // the scroll pane share the same global column order, so the per-
  // column widths still sum to the same total whether a column lives
  // left of the freeze line or right of it.
  //
  // Columns the user has resized keep their width; the rest share what's
  // left the same way.
  // A sheet's row numbers: their gutter is as wide as the largest of them, once.
  const largestNumber = useMemo(() => {
    let most = total;
    if (sheet?.position) for (const n of sheet.position.values()) if (n > most) most = n;
    return most;
  }, [total, sheet?.position]);
  const numberWidth = coords ? rowNumberWidth(largestNumber) : 0;
  const chrome = (frozenOn ? 3 : 2) + numberWidth;
  // The "+" for a new field is a narrow column of its own at the end of the
  // header: it takes its width from the columns', as the borders do.
  const addFieldW = canAddField && fields.length > 0 ? ADD_FIELD_WIDTH : 0;
  // With it there, the last column ends in a line as the others do; without, the table's frame is its end.
  const closes = (name: string) => addFieldW > 0 && name === fields[fields.length - 1];
  const setWidths = { ...(view.columnWidths ?? {}), ...liveWidths };
  // Squeezed past fitting, a framed table's columns hold the squeezed width
  // and scroll, rather than growing to the comfortable one as its space shrinks.
  // How narrow each column may go, by what it holds: a checkbox or a
  // choice gives its room before the title or an amount does.
  const leastOf = (name: string) => squeezedWidthOf(fieldMap.get(name), schema, name === fields[0]);
  // How wide each grows when there's room, and no wider: the table stops
  // there. Asked to fill its width (`width=full`), none stops, and they
  // share it evenly.
  const mostOf = (name: string) => roomiestWidthOf(fieldMap.get(name), schema, name === fields[0]);
  const growOf = (name: string) => (fillWidth ? 1 : mostOf(name));
  const colWidth = columnWidths(
    fields,
    setWidths,
    containerWidth,
    chrome + addFieldW,
    SQUEEZED_CELL_WIDTH,
    wide ? SQUEEZED_CELL_WIDTH : undefined,
    wide ? leastOf : undefined,
    fillWidth ? undefined : mostOf,
  );
  // In a frame, the columns nobody resized share its width in the layout
  // (columnShare), down to the squeezed width; past that they hold it and
  // the columns beside the frozen one scroll. The layout does it, in the
  // same pass as everything around the table: a window being resized moves
  // them with it, and crossing from fitting to scrolling changes no view,
  // where it had been a different table, built again, a moment after the
  // window moved. `colWidth` is what they were when last measured: what
  // grips and scroll positions go by, a step behind at most.
  const shares = (name: string) => wide && typeof setWidths[name] !== "number";
  // As narrow as a sharing column can be: the squeezed width, or, when a
  // column dragged wider has made the table scroll, what they had before
  // (a column dragged wider widens the table, rather than taking the
  // others' room).
  const flexibleWidth = fields.find((name) => typeof setWidths[name] !== "number");
  const overflows =
    containerWidth > 0 && fields.reduce((n, name) => n + colWidth(name), 0) > containerWidth - chrome - addFieldW;
  const shareLeast = (name: string) =>
    overflows && flexibleWidth !== undefined ? Math.max(leastOf(name), colWidth(name)) : leastOf(name);
  const columnStyle = (name: string) => (shares(name) ? styles.columnShare(shareLeast(name), growOf(name)) : styles.cellWidth(colWidth(name)));
  // Where the "+" column is, the scrolling pane's rows are as wide as their
  // columns and stop there: no row line, group band or total runs under the
  // "+", which is a place a column could go, not a column.
  const restRowWidth = () =>
    addFieldW > 0
      ? !edgeToEdge || fills
        ? styles.rowStopsBefore(addFieldW)
        : styles.cellWidth(restNames.reduce((n, name) => n + colWidth(name), 0) + (coords && !frozenOn ? numberWidth : 0))
      : false;

  // A column's resize handle is on its end edge; in a right-to-left
  // layout that's the left, so dragging leftwards widens it.
  const widen = (start: { at: number }, pageX: number) => (rtl ? start.at - pageX : pageX - start.at);
  // Back to an even share of the width: what a dragged column had before.
  const dropWidth = (name: string) => {
    if (!onUpdateView || view.columnWidths?.[name] === undefined) return false;
    const { [name]: _gone, ...rest } = view.columnWidths;
    onUpdateView({ columnWidths: Object.keys(rest).length > 0 ? rest : undefined });
    return true;
  };
  const resetWidth = (name: string) => {
    if (dropWidth(name)) haptics.step?.();
  };
  // The rows a fit looks through: spread across the table, so a long value
  // anywhere in it is likely seen, without reading all of a large one.
  const rowsToFit = async (): Promise<Row[]> => {
    if (!indexed) return spreadPlaces(total).flatMap((at) => (inMemory[at] ? [inMemory[at]!.row] : []));
    const slices = 5;
    const size = Math.floor(FIT_READ_ROWS / slices);
    const starts = spreadPlaces(Math.max(1, total - size + 1), slices);
    const read = await Promise.all(starts.map((at) => given.rows(at, Math.min(total, at + size))));
    return [...new Map(read.flat().map((row) => [row.id, row])).values()];
  };
  // A double tap on a column's edge: fits it to what it holds, and on a
  // column already fitted, puts it back to its share.
  const fitOrResetWidth = (name: string) => {
    if (!onUpdateView || fitAsked.current) return;
    fitAsked.current = true;
    haptics.step?.();
    const field = fieldMap.get(name);
    void rowsToFit().then(
      (found) => {
        const values = longestOf(found, (row) => shownLength(describeCell(field, row[name], display, relatedTables))).map((row) => row[name]);
        setFitting({ name, values });
      },
      () => {
        fitAsked.current = false;
      },
    );
  };
  const finishFit = (name: string, measured: number | null) => {
    setFitting(null);
    fitAsked.current = false;
    if (measured === null || !onUpdateView) return;
    // The column's line is inside its width.
    const fitted = fittedColumnWidth(measured + 1, containerWidth, byLines);
    const set = view.columnWidths?.[name];
    if (set === fitted) dropWidth(name);
    else if (set !== undefined || fitted !== colWidth(name)) onUpdateView({ columnWidths: { ...(view.columnWidths ?? {}), [name]: fitted } });
  };
  // A column has no lines to pass, so a drag is felt every so many points of width.
  const feelColumnWidth = (width: number) => {
    const step = Math.floor(width / COLUMN_HAPTIC_POINTS);
    if (step !== lastStep.current) haptics.step?.();
    lastStep.current = step;
  };
  // With a pointer, a column resizes from its line anywhere down the table
  // (columnLines), as in Numbers or Sheets; on touch, from the header's edge.
  const byLines = RESIZE_BY_LINES && !!onUpdateView;
  // The lines of `names`' columns, as strips over a pane, each at the end of
  // its column: it shows a line on hover, drags to resize, and a double
  // click fits the column, a second putting it back to its share. In a row laid out as the
  // pane's rows are (`from` before the columns, `end` after them), whose
  // clicks pass through, so only the strips take the pointer.
  const columnLines = (names: string[], from: number, end: number) => {
    if (!byLines) return null;
    return (
      <html.div style={[styles.columnLines, passThrough, end > 0 && styles.columnLinesEnd(end)]}>
        {from > 0 && <html.div style={[styles.columnLineSlot, passThrough, styles.cellWidth(from)]} />}
        {names.map((name) => (
          <html.div key={name} style={[styles.columnLineSlot, passThrough, columnStyle(name)]}>
            <html.div style={styles.columnLine}>{columnResizer(name, true)}</html.div>
          </html.div>
        ))}
      </html.div>
    );
  };
  // On a column's line (`straddle`), the strip is centred on the line.
  const columnResizer = (name: string, straddle = false) =>
    onUpdateView ? (
      <DragHandle
        edge="end"
        straddle={straddle}
        // A double click on the edge fits the column, and a second puts it back.
        onDoubleTap={() => fitOrResetWidth(name)}
        onDragStart={(e) => {
          resizeStart.current = { at: e.pageX, size: colWidth(name) };
          lastStep.current = Math.floor(colWidth(name) / COLUMN_HAPTIC_POINTS);
        }}
        onDragMove={(e) => {
          const start = resizeStart.current;
          if (!start) return;
          const w = resizedColumnWidth(start.size, widen(start, e.pageX));
          feelColumnWidth(w);
          setLiveWidths((prev) => ({ ...prev, [name]: w }));
        }}
        onDragEnd={(e) => {
          const start = resizeStart.current;
          resizeStart.current = null;
          if (!start) return;
          const w = resizedColumnWidth(start.size, widen(start, e.pageX));
          onUpdateView({ columnWidths: { ...(view.columnWidths ?? {}), [name]: w } });
          setLiveWidths({});
        }}
      />
    ) : null;

  const saveRowHeight = (rowId: string, h: number) => {
    if (h !== rowHeightOf(view, rowId)) onUpdateView?.({ rowHeights: { ...(view.rowHeights ?? {}), [rowId]: h } });
  };
  // A row's height for what it holds: each cell's text in its column's width.
  // A merged block's cells (D58): those it covers are blank, so they ask for nothing; its own
  // value, at the block's top-left, wraps across the block's width and down all its rows, so
  // this row needs only what the block's other rows don't already give it.
  const fittedHeightOf = (row: Row) => {
    let blockNeeds = 0;
    const cells = fields.flatMap((name) => {
      const show = describeCell(fieldMap.get(name), row[name], display, relatedTables);
      const block = blockOf(row.id, name);
      if (!block) return [{ show, width: colWidth(name) }];
      if (block.rowId !== row.id || block.field !== name) return [];
      const width = colsWidth(frozenNames.includes(name) ? "frozen" : "rest", block.column, block.columns);
      let others = 0;
      for (let r = block.row; r < block.row + block.rows; r++) {
        const id = mergedShown[r];
        if (id !== undefined && id !== row.id) others += heightOf(id);
      }
      blockNeeds = Math.max(blockNeeds, heightForLines(linesNeeded(show, width)) - others);
      return [];
    });
    return Math.max(fittedRowHeight(cells), blockNeeds);
  };
  // From the row's menu: fit it, or put it back to the view's height.
  const fitRow = (rowId: string) => {
    const row = rowOf(rowId);
    if (row) saveRowHeight(rowId, fittedHeightOf(row));
  };
  const resetRowHeight = (rowId: string) => {
    if (view.rowHeights?.[rowId] === undefined) return;
    const { [rowId]: _gone, ...rest } = view.rowHeights;
    onUpdateView?.({ rowHeights: Object.keys(rest).length > 0 ? rest : undefined });
  };
  // Resizing a row, from its grip or its line: in whole lines, with a tick
  // for each; a double tap fits it to what it holds.
  const rowResize = (row: Row, by: "grip" | "line") => {
    const saveHeight = (h: number) => saveRowHeight(row.id, h);
    return {
      onDragStart: (e: DragEvent) => {
        resizeStart.current = { at: e.pageY, size: heightOf(row.id) };
        lastStep.current = heightOf(row.id);
      },
      onDragMove: (e: DragEvent) => {
        const start = resizeStart.current;
        if (!start) return;
        const h = snappedRowHeight(start.size, e.pageY - start.at);
        if (h !== lastStep.current) haptics.step?.();
        lastStep.current = h;
        setLiveRow({ rowId: row.id, h, by });
      },
      onDragEnd: (e: DragEvent) => {
        const start = resizeStart.current;
        resizeStart.current = null;
        if (!start) return;
        saveHeight(snappedRowHeight(start.size, e.pageY - start.at));
        setLiveRow(null);
      },
      onDoubleTap: () => saveHeight(fittedHeightOf(row)),
    };
  };
  // How many lines a row being dragged by `by` has, for its label.
  const draggedLines = (row: Row, by: "grip" | "line") => {
    if (liveRow?.rowId !== row.id || liveRow.by !== by) return null;
    const n = linesFor(liveRow.h);
    return `${n} ${n === 1 ? "line" : "lines"}`;
  };

  // A row's grip: only on the row with the selected cell, so nothing else
  // can be dragged by a scroll that starts on a row's edge. A pill on the
  // row's bottom edge under the start of the selected cell, so it's in
  // view wherever the row has been scrolled, that takes a touch as it
  // lands.
  // As grabbers (the "Resize handles" setting), it's centred on the cell's
  // bottom edge instead, as the column's is on its end edge.
  const grabbers = display.resizeHandles === "grabbers";
  const rowGrip = (row: Row, cellStart: number, cellWidth: number) => {
    if (!onUpdateView) return null;
    const label = draggedLines(row, "grip");
    // The pill's hit area is 52 wide; centred, its middle is the cell's.
    const at = grabbers ? cellStart + cellWidth / 2 - 26 : cellStart + 4;
    return (
      <html.div style={[styles.rowGripSlot, styles.rowGripAt(at)]}>
        <DragHandle grabOnTouch {...rowResize(row, "grip")}>
          <html.div role="button" aria-label="Resize row" style={styles.rowGripHit}>
            {grabbers ? (
              <html.div style={[styles.rowGrip, styles.gripClear]}>
                <html.div style={styles.rowGrabber} />
              </html.div>
            ) : (
              <html.div style={styles.rowGrip}>
                <html.div style={styles.rowGripBar} />
                <html.div style={styles.rowGripBar} />
              </html.div>
            )}
          </html.div>
        </DragHandle>
        {label !== null && <html.span style={styles.rowGripLabel}>{label}</html.span>}
      </html.div>
    );
  };

  // With a pointer, a row also resizes from the line under it, anywhere
  // along it, as a column does from its line: a strip inside the row's
  // bottom edge in each pane, lit in both while it's dragged. `labelled`
  // is the pane that shows the lines while dragging (the first).
  const rowLine = (row: Row, labelled: boolean) => {
    if (!byLines) return null;
    const label = labelled ? draggedLines(row, "line") : null;
    return (
      <DragHandle edge="bottom" lit={liveRow?.rowId === row.id && liveRow.by === "line"} {...rowResize(row, "line")}>
        {label !== null && <html.span style={[styles.rowGripLabel, styles.rowLineLabel]}>{label}</html.span>}
      </DragHandle>
    );
  };

  // A selected cell's column grip, on touch: the row's grip turned on its
  // side, on the cell's end edge at the middle of the row. Dragging resizes
  // the column, as dragging a header's edge does with a pointer (where a
  // column's lines do it, there's no grip: columnLines); a double tap fits
  // it to what it holds, and a second puts it back to its share.
  const columnGrip = (name: string, cellEnd: number, rowHeight: number) => {
    if (byLines || !onUpdateView) return null;
    // At the row's middle, but no lower than leaves the selection's end dot, at the cell's
    // bottom corner, clear of it: in a short row the two met (COLUMN_GRIP_CLEAR).
    const middle = Math.min(rowHeight / 2, rowHeight - COLUMN_GRIP_CLEAR);
    return (
      <html.div style={[styles.columnGripSlot, styles.columnGripAt(cellEnd - 19, rowHeight - middle - 24)]}>
        <DragHandle
          grabOnTouch
          onDragStart={(e) => {
            resizeStart.current = { at: e.pageX, size: colWidth(name) };
            lastStep.current = Math.floor(colWidth(name) / COLUMN_HAPTIC_POINTS);
          }}
          onDragMove={(e) => {
            const start = resizeStart.current;
            if (!start) return;
            const w = resizedColumnWidth(start.size, widen(start, e.pageX));
            feelColumnWidth(w);
            setLiveWidths((prev) => ({ ...prev, [name]: w }));
          }}
          onDragEnd={(e) => {
            const start = resizeStart.current;
            resizeStart.current = null;
            if (!start) return;
            onUpdateView({ columnWidths: { ...(view.columnWidths ?? {}), [name]: resizedColumnWidth(start.size, widen(start, e.pageX)) } });
            setLiveWidths({});
          }}
          onDoubleTap={() => fitOrResetWidth(name)}
        >
          <html.div role="button" aria-label="Resize column" style={styles.columnGripHit}>
            {grabbers ? (
              <html.div style={[styles.columnGrip, styles.gripClear]}>
                <html.div style={styles.columnGrabber} />
              </html.div>
            ) : (
              <html.div style={styles.columnGrip}>
                <html.div style={styles.columnGripBar} />
                <html.div style={styles.columnGripBar} />
              </html.div>
            )}
          </html.div>
        </DragHandle>
      </html.div>
    );
  };

  // Where the selected cell starts in its pane: the grip sits under that
  // cell, so it's in view wherever the pane has been scrolled.
  const cellStartIn = (names: string[], name: string, numbered: boolean) => {
    let x = numbered ? numberWidth : 0;
    for (const n of names) {
      if (n === name) break;
      x += colWidth(n);
    }
    return x;
  };

  // Split fields into primary (frozen, leftmost) + rest (scrollable).
  // Fitting or scrolling, the same two panes: sharing the frame's width, the
  // frozen columns take their share and the pane beside them the rest
  // (frozenShare, paneShare), so they're as even as in one pane.
  // Tables are edge to edge, as the markdown library's are: the framed
  // grid rests on the page's margin and scrolls sideways over it to the
  // screen's edges (Bleed). With a pinned first column the frame stays
  // put and its other columns scroll inside it.
  const edgeToEdge = !frozenOn || fields.length === 0;
  // Edge to edge on a wide screen, the columns share the page's width in
  // the layout, as they do beside a pinned column: the scroller's content
  // is at least as wide as the page, and the frame and its pane grow to it.
  const fills = wide && edgeToEdge;
  // As wide as the frame grows: its columns at their natural widths (or
  // what a resized one was given), with its lines, row numbers and "+".
  const frameMostWidth = fields.reduce((n, name) => n + (shares(name) ? mostOf(name) : colWidth(name)), 0) + chrome + addFieldW;
  const frameMost = styles.frameMost(frameMostWidth);
  const widest = wide && !fillWidth ? frameMostWidth : null;
  useEffect(() => {
    onWidest?.(widest);
  }, [onWidest, widest]);
  const restNames = fields.slice(frozenNames.length);
  // The frozen columns' share of the width: theirs that share it (at their
  // natural widths, as the columns grow by), on what they hold at a fixed
  // width and at their narrowest.
  const frozenSharing = frozenNames.filter(shares).reduce((n, name) => n + growOf(name), 0);
  const frozenFixed = frozenNames.reduce((n, name) => n + (shares(name) ? 0 : colWidth(name)), 0);
  const frozenLeast = frozenNames.reduce((n, name) => n + (shares(name) ? shareLeast(name) : colWidth(name)), 0);
  // Beside the frozen columns: a share for each of its columns that shares
  // the width (its natural width, as the columns grow by), on what it holds
  // at a fixed width; or, when none does and the frozen ones don't either,
  // the rest of the frame.
  const restSharing = restNames.filter(shares).reduce((n, name) => n + growOf(name), 0);
  const restFixed = restNames.reduce((n, name) => n + (shares(name) ? 0 : colWidth(name)), 0) + addFieldW;
  const paneShare = styles.paneShare(restSharing > 0 || !frozenOn || frozenSharing === 0 ? Math.max(1, restSharing) : 0, restFixed);
  // Its columns at their narrowest: past that, it scrolls.
  const restLeast = restNames.reduce((n, name) => n + (shares(name) ? shareLeast(name) : colWidth(name)), 0) + addFieldW;
  // Where each column of the sideways-scrolling part starts, from that
  // part's own start: a scroll comes to rest on one, so no column is left
  // cut in half at the edge with its title out of sight. (Row numbers,
  // when they scroll with the columns, stay before the first.)
  const widthsKey = restNames.map((name) => colWidth(name)).join(",");
  // An empty row of this table, for a list to show where its rows aren't drawn yet (RowList's
  // `placeholder`): the view's row height, the rule under it, and the line after each column.
  const rowPlaceholder = (names: readonly string[], from: number) => {
    let x = from;
    return {
      rowHeight: defaultHeight + ROW_BORDER,
      rule: RULE,
      ruleWidth: ROW_BORDER,
      columns: names.map((name) => (x += colWidth(name))),
    };
  };
  const columnStarts = useMemo(() => {
    const starts: number[] = [];
    let at = 0;
    for (const width of widthsKey === "" ? [] : widthsKey.split(",").map(Number)) {
      starts.push(at);
      at += width;
    }
    return starts;
  }, [widthsKey]);

  // Cell renderers — extracted because both panes share them.
  const renderHeaderCell = (name: string, idxInPane: number, paneLen: number) => {
    const field = fieldMap.get(name);
    const isEditing = editingFieldName === name;
    const fieldIndex = schema.fields.findIndex((f) => f.name === name);
    const align = effectiveAlign(field);
    // `isLast` controls whether the right-border separator shows. The
    // primary pane never has a right-edge separator (the column's own
    // right border does it); rest-pane cells separate themselves
    // except the last one, where the `+ Field` button takes over.
    const isLast = idxInPane === paneLen - 1;
    const hint = <FieldHint field={field} name={name} schema={schema} editable={schemaEditable} />;
    // The same facts as text, for the system tooltip where there's no rich one (macOS).
    const hintText = fieldHintText(fieldHint({ field, name, schema, editable: schemaEditable, formulaSyntax }));
    if (!schemaEditable) {
      return (
        <Hinted
          key={name}
          box
          hint={hint}
          text={hintText}
          style={[
            styles.tableCell,
            styles.slotFill,
            styles.tableHeaderCell,
            styles.positioned,
            cellAlignStyle(align),
            (!isLast || closes(name)) && styles.tableCellSeparator,
          ]}
        >
          {coords && <html.span style={[styles.columnLetter, PLATFORM_OS !== "web" && styles.columnLetterStacked]}>{columnLetter(fields.indexOf(name))}</html.span>}
          {/* In a span: on native a bare string in a view isn't drawn (and is an error). */}
          {/* Ended with "…" where it's cut, as an editable header's is: in a flex cell the cell's own text-overflow doesn't reach it. */}
          <html.span style={[styles.headerTitle, PLATFORM_OS === "web" && styles.headerTitleCut]}>{field?.title ?? name}</html.span>
          {!byLines && columnResizer(name)}
        </Hinted>
      );
    }
    // Right-click the header (touch and hold on a phone) to insert a field
    // beside it, put back a width that was dragged, or delete it.
    const menu = CELL_MENUS ? headerMenu(name) : columnActions(name, {
      onInsertField: canAddField ? (n, side) => void insertField(n, side) : undefined,
      onResetWidth: onUpdateView && view.columnWidths?.[name] !== undefined ? resetWidth : undefined,
      onDeleteField,
      rtl,
    });
    return (
      <RowActions key={name} actions={menu} onOpen={CELL_MENUS && rangesHere ? () => openingHeader(name) : undefined}>
      <Hinted
        box
        hint={isEditing ? null : hint}
        text={isEditing ? undefined : hintText}
        style={[
          styles.headerCellWrapper,
          styles.slotFill,
          (!isLast || closes(name)) && styles.tableCellSeparator,
          // Its column selected, whole (#917).
          wholeKind === "columns" && range !== null && inSelection(mergedShown[range.row] ?? "", name) && styles.lineSelected,
          // Its settings open: the header is selected, as a cell is.
          isEditing && styles.cellSelected,
        ]}
      >
        <html.button
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ref={(el: any) => {
            headerButtonRefs.current[name] = el;
          }}
          onTouchStart={() => {
            pressedAt.current = Date.now();
            measureHeaderOnPress(name);
          }}
          onClick={async (e: { shiftKey?: boolean; nativeEvent?: { shiftKey?: boolean } }) => {
            // The click a touch and hold ends in: the hold was for the header's menu.
            if (CELL_MENUS && wasHeld()) return;
            if (isEditing) {
              setEditingFieldName(null);
            } else if (CELL_MENUS && rangesHere) {
              // A tap selects the column (#917); its settings are in its menu.
              clickColumn(name, !!(e?.shiftKey || e?.nativeEvent?.shiftKey));
            } else {
              await openFieldSettings(name);
            }
          }}
          style={[
            styles.headerCellButton,
            !!field?.deprecated && styles.headerCellDeprecated,
            headerAlignStyle(align),
          ]}
        >
          {coords && <html.span style={[styles.columnLetter, PLATFORM_OS !== "web" && styles.columnLetterStacked]}>{columnLetter(fields.indexOf(name))}</html.span>}
          {/* In a span: on native a bare string in a view isn't drawn (and is an error). */}
          <html.span style={styles.headerTitle}>{field?.title ?? name}</html.span>
        </html.button>
        {isEditing && field && (anchorRect || settingsApart) && (
          <SchemaFieldEditor
            // The field as the file has it. fieldMap's copy carries the
            // format it is *shown* with, which for a formula may be an
            // inherited currency (D33) — editing that would write the
            // inheritance down as the field's own format.
            field={schema.fields[fieldIndex] ?? field}
            fieldIndex={fieldIndex}
            totalFields={schema.fields.length}
            align={opensTowardStart(name) !== rtl ? "right" : "left"}
            anchorRect={anchorRect ?? NO_ANCHOR}
            onUpdate={(patch) => onUpdateField!(name, patch)}
            onRename={
              onRenameField
                ? (to) => {
                    renamedField.current = { from: name, to };
                    onRenameField(name, to);
                    setEditingFieldName(to);
                  }
                : undefined
            }
            onAddEnumValue={(value) => onAddEnumValue!(name, value)}
            onRemoveEnumValue={onRemoveEnumValue ? (value) => onRemoveEnumValue(name, value) : undefined}
            onDelete={
              onDeleteField
                ? () => {
                    // The settings close first: the field they show is going.
                    setEditingFieldName(null);
                    setAnchorRect(null);
                    onDeleteField(name);
                  }
                : undefined
            }
            onMove={(delta) => onMoveField!(name, delta)}
            onCancel={
              onRestoreSchema
                ? () => {
                    if (schemaBefore.current) onRestoreSchema(schemaBefore.current);
                    setEditingFieldName(null);
                    setAnchorRect(null);
                  }
                : undefined
            }
            fields={schema.fields}
            grid={grid}
            // Every row known (not read from an index) and none holding a value, nor a cell's own formula.
            empty={
              !indexed &&
              allRows !== undefined &&
              allRows.every((r) => isBlankValue(r[name])) &&
              !(cells ?? []).some((c) => c.field === name)
            }
            onClose={() => {
              setEditingFieldName(null);
              setAnchorRect(null);
            }}
          />
        )}
        {!byLines && columnResizer(name)}
      </Hinted>
      </RowActions>
    );
  };
  // Each header in a slot of its column's width, straight in the row: what
  // wraps a header (its right-click menu, its tooltip) are views of their
  // own on a Mac, and a width given inside them never reached the row.
  const headerCell = (name: string, idxInPane: number, paneLen: number) => (
    <html.div
      key={name}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={(el: any) => {
        if (el) headerSlotRefs.current[name] = el;
      }}
      style={[styles.headerSlot, columnStyle(name)]}
    >
      {renderHeaderCell(name, idxInPane, paneLen)}
    </html.div>
  );
  // The "+" for a new field, in the header after the last column.
  // Alone in its pane (the table's only column is the fixed one beside it), it has a title's height from one unseen,
  // or the pane's rows would sit higher than the fixed column's.
  const headerAddCell = addFieldW > 0 && (
    <html.div style={[styles.headerAddCell, styles.cellWidth(addFieldW)]}>
      {restNames.length === 0 && (
        <html.div aria-hidden={true} style={[styles.headerCellButton, styles.headerUnseen]}>
          {coords && <html.span style={[styles.columnLetter, PLATFORM_OS !== "web" && styles.columnLetterStacked]}>A</html.span>}
          <html.span style={styles.headerTitle}>A</html.span>
        </html.div>
      )}
      {addFieldButton(true)}
    </html.div>
  );

  const renderTotalCell = (name: string, idxInPane: number, paneLen: number) => {
    const field = fieldMap.get(name);
    const kind = totals[name];
    const { value: shown, numeric } = kind
      ? indexed
        ? shownTotal(facts.totals[name], kind)
        : totalFor(rows, name, kind)
      : { value: undefined, numeric: false };
    const content = kind ? (
      <>
        <html.span style={styles.totalLabel}>{TOTAL_LABELS[kind]}</html.span>
        {numeric ? (
          <CellValue field={field} value={shown} relatedTables={relatedTables} lines={1} />
        ) : (
          <html.span>{String(shown ?? "")}</html.span>
        )}
      </>
    ) : onUpdateView ? (
      <html.span style={[styles.totalPlaceholder, !HOVERS && styles.shown]}>Calculate</html.span>
    ) : null;
    const cellLook = [
      styles.tableCell,
      cellAlignStyle(effectiveAlign(field)),
      (idxInPane !== paneLen - 1 || closes(name)) && !quietTotals && styles.tableCellSeparator,
      styles.totalCell,
    ];
    // On a phone the footer cell is itself the system's menu of totals, as a
    // choice cell is its menu of choices; elsewhere it opens the popover below.
    if (onUpdateView && TotalsSelect.opensFromTrigger) {
      // The menu wraps the cell in a view of its own, which the row lays
      // out: the column's width goes on a slot around it, as a header's
      // does, and the cell fills the slot. On the menu's own view, the
      // totals took an even share of the row whatever the columns above.
      return (
        <html.div key={name} style={[styles.totalSlot, columnStyle(name)]}>
          <Select
            value={kind ?? ""}
            options={[{ value: "", label: "None" }, ...totalKindsFor(field).map((k) => ({ value: k, label: TOTAL_NAMES[k] }))]}
            onChange={(next) => chooseTotal(name, (next || null) as ViewTotal | null)}
            label={`Calculate ${field?.title ?? name}`}
            trigger={<html.div style={[...cellLook, styles.totalCellFill]}>{content}</html.div>}
          />
        </html.div>
      );
    }
    return (
      <html.div
        key={name}
        style={[...cellLook.slice(0, 1), columnStyle(name), ...cellLook.slice(1)]}
        onClick={
          onUpdateView
            ? (e: { pageX: number; pageY: number }) =>
                // The menu is fixed to the window: page coordinates less the scroll.
                setTotalsMenu({
                  name,
                  x: e.pageX - (!hasWindowSize() ? 0 : window.scrollX),
                  y: e.pageY - (!hasWindowSize() ? 0 : window.scrollY),
                })
            : undefined
        }
      >
        {content}
      </html.div>
    );
  };

  // A view's colour rules (D53), worked out once per row as it's drawn.
  const colorsOf = useRowColors(view, schema);

  // A cell under a merged block: blank, with a line only at the block's end
  // and under the block, and a tap on it is a tap on the block (its top-left cell).
  const coveredCell = (row: Row, name: string, block: { row: number; column: number; columns: number; rows: number }, idxInPane: number, paneLen: number) => {
    const top = cellAt({ row: block.row, col: block.column });
    const atEnd = fields.indexOf(name) === block.column + block.columns - 1;
    return (
      <html.div
        key={name}
        onTouchStart={() => {
          pressedAt.current = Date.now();
        }}
        onClick={(e: unknown) => {
          if (extendTo(e, top.rowId, top.name)) return;
          if (sel?.rowId === top.rowId && sel.name === top.name && !wasHeld()) void openCell(top.rowId, top.name);
          else {
            setSel(top);
            keysRef.current?.focus();
          }
        }}
        style={[
          styles.tableCell,
          columnStyle(name),
          atEnd && (idxInPane !== paneLen - 1 || closes(name)) && styles.tableCellSeparator,
          splitRow(row.id) && lineUnder(row.id, name) && styles.cellLineBelow,
        ]}
      />
    );
  };
  // A click with Shift held, a cell already selected: the range runs to this cell.
  const extendTo = (e: unknown, rowId: string, name: string) => {
    const ev = e as { shiftKey?: boolean; nativeEvent?: { shiftKey?: boolean } } | undefined;
    if (!(ev?.shiftKey || ev?.nativeEvent?.shiftKey) || !sel || !rangesHere) return false;
    setRangeTo({ rowId, name });
    keysRef.current?.focus();
    return true;
  };
  /**
   * Move the range's far corner one cell with an arrow: out past the edge
   * it points at, or back in from the far side, a block at a time.
   */
  const extendRangeBy = (key: string): boolean => {
    const anchor = selPlace;
    if (!anchor) return false;
    const corner = toPlace ?? anchor;
    const span = range ?? rangeSpan(anchor, anchor, merges);
    let { row, col } = corner;
    if (key === "ArrowRight") col = corner.col < anchor.col ? span.col + 1 : span.col + span.cols;
    else if (key === "ArrowLeft") col = corner.col > anchor.col ? span.col + span.cols - 2 : span.col - 1;
    else if (key === "ArrowDown") row = corner.row < anchor.row ? span.row + 1 : span.row + span.rows;
    else if (key === "ArrowUp") row = corner.row > anchor.row ? span.row + span.rows - 2 : span.row - 1;
    else return false;
    const to = { row: Math.max(0, Math.min(mergedShown.length - 1, row)), col: Math.max(0, Math.min(fields.length - 1, col)) };
    setRangeTo(to.row === anchor.row && to.col === anchor.col ? null : cellAt(to));
    return true;
  };
  const shiftOr = (rowId: string, name: string, then: () => unknown) => (e: unknown) => {
    // On a phone a touch and hold still ends in a click. Where the cell has its own menu, that
    // hold was for the menu, which selects what it's about itself (openingOn): the click is
    // dropped, or it took a cell inside the selection for a tap and left the selection behind.
    if (CELL_MENUS && pressedAt.current !== 0 && Date.now() - pressedAt.current >= LONG_PRESS_MS) {
      pressedAt.current = 0;
      return;
    }
    if (!extendTo(e, rowId, name)) void then();
  };
  const renderBodyCell = (
    row: Row,
    name: string,
    idxInPane: number,
    paneLen: number,
    // Drawn as a merged block (mergeLayer): its width and height, over the cells it covers.
    asBlock?: { width: number; height: number },
  ) => {
    // A cell under a merged block is blank: the block (mergeLayer) is the cell.
    if (!asBlock) {
      const block = blockOf(row.id, name);
      if (block) return coveredCell(row, name, block, idxInPane, paneLen);
    }
    const field = fieldMap.get(name);
    const align = effectiveAlign(field);
    const isLast = idxInPane === paneLen - 1;
    const isFormula = field?.computed !== undefined;
    const cellKey = `${row.id}\u0000${name}`;
    const inOpenColumn = formulaCell?.name === name || barFormula?.name === name;
    const isOpenCell = inOpenColumn && (formulaCell?.rowId ?? barFormula?.rowId) === row.id;
    const shownValue = barColumn && barFormula?.name === name ? barColumn.get(row.id) : row[name];
    const select = () => {
      // Writing a formula, a tap may add a reference instead.
      if (editor?.tapWhileEditing?.(row.id, name, coords && grid ? (coordinateOf(name, row.id, grid) ?? name) : name)) return;
      // A tap elsewhere ends the open edit, so the editor follows to the
      // cell tapped: what was typed saves first; a choice or a date has
      // saved already. (The session clears itself on saving: hold it.)
      const open = barSession.current;
      if (open) {
        const typed = barDraft?.text ?? barFormula?.draft;
        if (typed !== undefined) {
          const done = open.save(typed);
          // A formula that can't be saved (an error is an error) doesn't hold the table: it's
          // dropped, the column keeping the formula it had, and the tap moves on. A value that
          // can't be held keeps its edit open, to be put right.
          // Never held: what was typed is kept as it stands (D65).
          if (!done.ok && !open.leave?.(typed)) open.cancel();
        }
        editor?.end(open.key);
        barSession.current = null;
        setBarDraft(null);
        setBarFormula(null);
      }
      setSel({ rowId: row.id, name });
      keysRef.current?.focus();
      // While editing, the next cell tapped opens for editing too, as a
      // spreadsheet keeps typing from cell to cell. Only selected, a tap
      // only selects, so the table can be browsed without a keyboard.
      if (open) beginBar(row.id, name);
    };
    const isInputCell = inputCells.has(cellKey);
    const isSelected = sel?.rowId === row.id && sel.name === name;
    // Under a range of cells, the ring round the range is the selection: no second one round its first cell.
    const ringed = isSelected && !(range && !isOneCell(range, merges));
    drawnRows.current.set(row.id, row);
    // A note on the cell (D57): a mark in its corner, and the note itself on hover.
    const note = ownNote(cells, row.id, name, row);
    // The cell takes the clicks for an editable value's idle view (EditableCell's
    // clicksFromCell); a checkbox keeps its own.
    const cellClicks = !!onUpdateRow && field?.type !== "boolean";
    const request = editReq?.rowId === row.id && editReq.name === name ? editReq.req : undefined;
    // On iOS and the Mac the cell has its own menu (#917), in a slot of its column's width.
    const slotted = CELL_MENUS && !asBlock;
    // Slotted, the cell is as tall as its row: the menu's own wrapper (iOS) is only as tall as
    // what's in it, so the cell can't simply stretch, and its selection ring would stop short.
    // The row's line is drawn below its height, not within it, so the cell takes the whole height.
    const drawnCell = (
      <html.div
        key={name}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          cellRefs.current[cellKey] = el;
        }}
        onTouchStart={() => {
          pressedAt.current = Date.now();
          // A formula's popover opens on the tap, at the cell measured now.
          if (isFormula && !editor) measureFormulaOnPress(cellKey);
        }}
        onClick={shiftOr(
          row.id,
          name,
          isFormula && editor
            ? () => {
                // With an outside editor the formula opens there, on a second tap.
                if (isSelected && !barFormula && !wasHeld()) beginBar(row.id, name);
                else select();
              }
            : isFormula
            ? async () => {
                setSel({ rowId: row.id, name });
                keysRef.current?.focus();
                if (isOpenCell) {
                  setFormulaCell(null);
                  return;
                }
                const rect = formulaAtPress(cellKey) ?? (await measureAnchor(cellRefs.current[cellKey]));
                if (rect) setFormulaCell({ rowId: row.id, name, rect });
              }
            : cellClicks
            ? () => {
                // Selected, a click edits it, as a key does (openCell). A long
                // press is for reading it (its note, its value in the bar).
                if (isSelected && !wasHeld()) void openCell(row.id, name);
                else select();
              }
            : select,
        )}
        style={[
          styles.tableCell,
          asBlock || slotted ? false : columnStyle(name),
          slotted && [styles.slotFill, styles.rowHeight(heightOf(row.id))],
          cellAlignStyle(align),
          asBlock ? [styles.cellWidth(asBlock.width), styles.blockCell] : (!isLast || closes(name)) && styles.tableCellSeparator,
          !asBlock && splitRow(row.id) && lineUnder(row.id, name) && styles.cellLineBelow,
          isFormula && styles.formulaCellClickable,
          inOpenColumn && styles.formulaColumnTint,
          isInputCell && styles.formulaInputCell,
          isOpenCell && styles.formulaCellActive,
          tintOf(colorsOf(row).cells[name]),
          note !== undefined && styles.noted,
          ringed && styles.cellSelected,
          flashed?.key === cellKey && FLASH_STEPS[flashed.step],
        ]}
        {...(note !== undefined ? { title: note } : {})}
      >
        <CellWidth.Provider value={(asBlock?.width ?? colWidth(name)) - CELL_PADDING_INLINE * 2}>
        {onUpdateRow ? (
          <EditableCell
            rowKey={row.id}
            field={field}
            value={shownValue}
            onCommit={(next) => onUpdateRow(row.id, name, next)}
            relatedTables={relatedTables}
            linkedRows={linkedRows}
            onOpenRelation={onOpenRelation}
            lines={linesFor(asBlock?.height ?? heightOf(row.id))}
            align={align}
            autoEdit={(row.id === focusRowId || row.id === openRowId) && name === fields[0]}
            selected={isSelected}
            onSelect={select}
            clicksFromCell={cellClicks}
            onAttach={onAttachFile && field?.attachment ? () => onAttachFile(row.id, name, typeof shownValue === "string" && shownValue !== "" ? shownValue : undefined) : undefined}
            editRequest={request}
            onEditHeard={editHeard}
            onEditEnd={endEdit(row.id, name)}
            editOutside={
              editor && (!editor.formulasOnly || isFormula || (editor.ownFormulas && ownFormula(cells, row.id, name, row) !== undefined))
                ? (text, startFormula) => beginBar(row.id, name, text, startFormula)
                : undefined
            }
            outsideDraft={barDraft?.rowId === row.id && barDraft.name === name ? barDraft.text : undefined}
            formula={
              onSetCellFormula && !askedHere.has(name)
                ? {
                    fields: schema.fields,
                    ...(grid ? { grid: { ...grid, here: row.id } } : {}),
                    ...(ownFormula(cells, row.id, name, row) !== undefined ? { own: ownFormula(cells, row.id, name, row)! } : {}),
                    syntax: formulaSyntax,
                    onSet: (expr) => onSetCellFormula(row.id, name, expr),
                  }
                : undefined
            }
          />
        ) : field?.type === "boolean" && typeof shownValue === "boolean" ? (
          // A yes or no nothing here can change (a view-only link, a computed field): the same box as one that can be, ticked or not.
          <Toggle role="cell" checked={shownValue} label={field.title ?? field.name} onChange={IGNORED} readOnly />
        ) : (
          <CellValue
            field={field}
            value={shownValue}
            relatedTables={relatedTables}
            onOpenRelation={onOpenRelation}
            lines={linesFor(asBlock?.height ?? heightOf(row.id))}
          />
        )}
        </CellWidth.Provider>
        {name === titleField && bodies?.[row.id] ? (
          <BodyBadge onClick={onOpenBody ? () => onOpenBody(row.id) : undefined} />
        ) : null}
        {note !== undefined ? (
          <NoteCorner note={note} onOpen={onAskCellNote ? () => onAskCellNote(row.id, name, note) : undefined} />
        ) : null}
      </html.div>
    );
    if (!slotted) return drawnCell;
    return (
      <html.div key={name} style={[styles.headerSlot, columnStyle(name)]}>
        <RowActions
          fill
          actions={cellMenu(row.id, name)}
          onOpen={() => openingOn(row.id, name)}
          {...(inSelection(row.id, name) ? { lift: selectionLift(row.id, name) } : {})}
          title={titleField ? titled(row, titleField) : undefined}
        >
          {drawnCell}
        </RowActions>
      </html.div>
    );
  };

  // A row's number (a Sheet view's, or with row numbers on): a click selects the row, Shift-click
  // the rows from the one selected (#917), and its menu is the row's, or the selected rows'.
  const rowNumberCell = (rowId: string, n: number | string | undefined) => {
    const rowSelected = wholeKind === "rows" && fields[0] !== undefined && inSelection(rowId, fields[0]);
    // Inside the row's line below it, unless the row's cells draw their own lines.
    const numberHeight = heightOf(rowId) - (splitRow(rowId) ? 0 : ROW_BORDER);
    const number = (
      <html.div
        onTouchStart={() => {
          pressedAt.current = Date.now();
        }}
        onClick={
          CELL_MENUS && rangesHere
            ? (e: { shiftKey?: boolean; nativeEvent?: { shiftKey?: boolean } }) => {
                // The click a touch and hold ends in: the hold was for the row's menu.
                if (wasHeld()) return;
                clickRow(rowId, !!(e?.shiftKey || e?.nativeEvent?.shiftKey));
              }
            : undefined
        }
        // The row's own height, not a stretch: on iOS the menu's native view doesn't pass the row's height to what it holds.
        style={[styles.rowNumber, styles.rowNumberWide(numberWidth), styles.rowHeight(numberHeight), splitRow(rowId) && styles.cellLineBelow, rowSelected && styles.lineSelected]}
      >
        <html.span>{n}</html.span>
      </html.div>
    );
    if (!CELL_MENUS || !rangesHere) return number;
    return (
      <html.div style={[styles.headerSlot, styles.rowNumberWide(numberWidth), styles.rowHeight(numberHeight)]}>
        <RowActions fill actions={rowNumberMenu(rowId)} onOpen={() => openingRowNumber(rowId)}>
          {number}
        </RowActions>
      </html.div>
    );
  };

  // ---- keyboard: a selected cell, moved and opened from the keyboard,
  // as Sheets and Airtable have it. Columns in display order, rows as shown.
  const lastRow = total - 1;

  // Where you are, for history: the cell selected, reported as it changes,
  // and put back when the view is gone back to.
  const placeReport = useRef(onPlace);
  placeReport.current = onPlace;
  useEffect(() => {
    placeReport.current?.(sel ? { rowId: sel.rowId, field: sel.name } : {});
    // Again for a new view: the app starts each view's place afresh.
  }, [sel?.rowId, sel?.name, view.id]);
  // A place whose row isn't here yet (an index still being connected to): kept until it is.
  const pendingPlace = useRef<number | null>(null);
  useEffect(() => {
    const p = restorePlace?.place;
    if (!p) return;
    const found = !!p.rowId && (indexed || placeOfId(p.rowId) >= 0);
    if (p.rowId && p.field && !found && fields.includes(p.field)) {
      pendingPlace.current = restorePlace?.n ?? null;
      return;
    }
    pendingPlace.current = null;
    if (p.rowId && p.field && found && fields.includes(p.field)) {
      setSel({ rowId: p.rowId, name: p.field });
      // Its edit started, with what was typed on it before this view had it (a preview's, #914).
      if ((restorePlace?.edit || restorePlace?.text !== undefined) && editable(p.field)) void openCell(p.rowId, p.field, restorePlace.text);
      if (restorePlace?.flash) {
        const key = `${p.rowId}\u0000${p.field}`;
        // Bright as the table settles on it (0.7 s), then fading out in steps (0.9 s); a new flash takes its place.
        setFlashed({ key, step: 0 });
        FLASH_STEPS.forEach((_, i) =>
          setTimeout(() => setFlashed((was) => (was?.key === key ? (i + 1 < FLASH_STEPS.length ? { key, step: i + 1 } : null) : was)), 700 + i * 220),
        );
      }
    } else setSel(null);
    // Each place once, as it arrives, and again once its row is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restorePlace?.n, pendingPlace.current !== null && (indexed || total)]);
  // How far down, as a row and an offset. Where the rows are a windowed list
  // (the web), a row's top is the list's top plus the heights before it, so
  // a row that isn't drawn has a place too. Elsewhere it's measured from the
  // rows' first cells, which run top to bottom, so a halving search needs few.
  const measureRows = useRef({ first: fields[0], total, layoutOf, placeOfId, idAt, source: given });
  measureRows.current = { first: fields[0], total, layoutOf, placeOfId, idAt, source: given };
  useEffect(() => {
    if (!onPlaceMeasure) return;
    const listTop = () => (paneRows.current ?? frozenRows.current)?.top() ?? null;
    const measured = async (rowId: string) => {
      const { first } = measureRows.current;
      const rect = first ? await measureAnchor(cellRefs.current[`${rowId}\u0000${first}`]) : null;
      return rect ? rect.top : null;
    };
    const topOf = async (rowId: string) => {
      const now = measureRows.current;
      const from = listTop();
      if (from === null) return measured(rowId);
      let at = now.placeOfId(rowId);
      // In an index, and not among the rows on screen: the index says where it is.
      if (at < 0 && now.source) at = await now.source.placeOf(rowId);
      return at < 0 ? null : from + now.layoutOf().topOf(at);
    };
    onPlaceMeasure({
      topOf,
      rowAt: async (y) => {
        const now = measureRows.current;
        if (now.total === 0) return null;
        const from = listTop();
        if (from !== null) {
          const layout = now.layoutOf();
          const at = Math.min(now.total - 1, layout.at(y - from));
          const rowId = now.idAt(at) ?? (now.source ? (await now.source.ids(at, at + 1))[0] : undefined);
          return rowId === undefined ? null : { rowId, offset: Math.round(y - (from + layout.topOf(at))) };
        }
        let lo = 0;
        let hi = now.total - 1;
        let found: { rowId: string; offset: number } | null = null;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const rowId = now.idAt(mid);
          const top = rowId === undefined ? null : await measured(rowId);
          if (rowId === undefined || top === null) return found;
          if (top <= y) {
            found = { rowId, offset: Math.round(y - top) };
            lo = mid + 1;
          } else hi = mid - 1;
        }
        const firstId = now.idAt(0);
        return found ?? (firstId ? { rowId: firstId, offset: 0 } : null);
      },
    });
    return () => onPlaceMeasure(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onPlaceMeasure]);
  const lastCol = fields.length - 1;
  // A place to select once its row has arrived from the index.
  const selectWhenHere = useRef<{ place: number; name: string } | null>(null);
  /** Select the cell at a place, wherever it is: a row of an index that isn't here yet is gone to, and selected as it arrives. */
  const selectAt = (r: number, c: number) => {
    const place = Math.max(0, Math.min(lastRow, r));
    const col = Math.max(0, Math.min(lastCol, c));
    // A cell in a merged block is selected as the block (D58).
    const at = merges.length > 0 ? snapToBlock(merges, { row: place, col }) : { row: place, col };
    const name = fields[at.col]!;
    const rowId = idAt(at.row);
    if (rowId !== undefined) return setSel({ rowId, name });
    if (!indexed || total === 0) return;
    selectWhenHere.current = { place, name };
    paneRows.current?.scrollIndexIntoView(place);
    frozenRows.current?.scrollIndexIntoView(place);
  };
  useEffect(() => {
    const wanted = selectWhenHere.current;
    const rowId = wanted ? idAt(wanted.place) : undefined;
    if (!wanted || rowId === undefined) return;
    selectWhenHere.current = null;
    setSel({ rowId, name: wanted.name });
  });
  const editable = (name: string) => !!onUpdateRow && fieldMap.get(name)?.computed === undefined;
  /**
   * Hand a cell's edit to the outside editor (#352). A formula column's
   * formula, a value typed, or a choice picked; anything else (a toggle,
   * a list, a date with its picker, a file) stays in the cell. False when
   * there is no editor or it doesn't take this cell.
   */
  const beginBar = (rowId: string, name: string, text?: string, startFormula = false): boolean => {
    if (!editor) return false;
    const field = fieldMap.get(name);
    const row = rowOf(rowId);
    if (!field || !row) return false;
    const label = field.title ?? field.name;
    const rowLabel = name === titleField ? "" : titled(row, titleField);
    const key = `${rowId}\u0000${name}\u0000${++barSeq.current}`;
    let session: CellEditSession;
    if (field.computed) {
      if (!schemaEditable) return false;
      const g = grid ? { ...grid, here: rowId } : undefined;
      // The column's formula as it is now: what was kept while the app was away is what the next save is a change to.
      let has = field;
      const explain = (draft: string) =>
        explainFormula({ field: has, row, fields: schema.fields, draft, editable: true, grid: g, allRows, computeOptions: { tables: relatedTables, self: tableKey } });
      const initial = formulaDraftOf(field, g, formulaSyntax);
      // The draft a problem was last said about: entered again, it's kept.
      let asked: string | null = null;
      const keepAsTyped = (t: string): { ok: true } => {
        const expr = storedAsTyped(t, schema.fields.map((f) => f.name), g);
        if (expr !== (has.computed?.expr ?? "")) onUpdateField!(name, { computed: { expr, dialect: FORMULA_DIALECT } });
        setBarFormula(null);
        barSession.current = null;
        return { ok: true };
      };
      setFormulaCell(null);
      setBarFormula({ rowId, name, draft: initial });
      session = {
        key, rowId, name, rowLabel, initial,
        label: `ƒ ${label} · every row`,
        mode: "formula",
        suggestions: false,
        change: (t) => {
          setBarFormula({ rowId, name, draft: t });
          const ex = explain(t);
          if (ex.status?.kind === "error") {
            const open = (t.match(/\(/g) ?? []).length - (t.match(/\)/g) ?? []).length;
            return { error: { message: ex.status.message, fix: open > 0 ? ")" : undefined } };
          }
          return { result: formatCellValue(field, ex.preview ? ex.preview.value : row[name], display) };
        },
        // The web panel's working, as text: each input as its cell shows it.
        details: (t) => {
          const ex = explain(t);
          const shown = (i: { field: string; value: unknown }) => {
            const f = fieldMap.get(i.field);
            return f ? formatCellValue(f, i.value, display) : i.value == null ? "" : String(i.value);
          };
          return {
            thisRow: ex.thisRow.map((i) => ({ label: i.label, shown: shown(i) })),
            otherRows: ex.otherRows.map((i) => ({ label: i.label, shown: shown(i) })),
            result: formatCellValue(field, row[name], display),
            ...(ex.changed && ex.preview ? { after: formatCellValue(field, ex.preview.value, display) } : {}),
          };
        },
        save: (t) => {
          const ex = explain(t);
          // A problem is said once; the same formula entered again is kept as it stands (D65).
          if (ex.status?.kind === "error" && asked !== t) {
            asked = t;
            return { ok: false, error: { message: `${ex.status.message} Press Return again to keep it as typed.` } };
          }
          if (ex.status?.kind === "error") return keepAsTyped(t);
          if (ex.save) onUpdateField!(name, ex.save);
          setBarFormula(null);
          barSession.current = null;
          return { ok: true };
        },
        keep: (t) => {
          const ex = explain(t);
          const expr = storedAsTyped(t, schema.fields.map((f) => f.name), g);
          const patch = ex.status?.kind === "error" ? (expr !== (has.computed?.expr ?? "") ? { computed: { expr, dialect: FORMULA_DIALECT } } : undefined) : ex.save;
          if (!patch) return;
          onUpdateField!(name, patch);
          has = { ...has, ...patch };
        },
        // Left unfinished (a tap on another cell): kept as it stands, its cells saying what's wrong (D65).
        leave: (t) => keepAsTyped(t).ok,
        cancel: () => {
          setBarFormula(null);
          barSession.current = null;
          if (has !== field) onUpdateField!(name, { computed: field.computed });
        },
        next: () => {},
      };
    } else {
      if (!editable(name)) return false;
      const kind = editorKind(field);
      const hints = inputHints(field);
      const many = kind === "list" && enumOptions(field).length > 0;
      // A link to rows: its choices are the linked table's rows.
      const linked = kind === "relation" ? linkedRows(field, relatedTables) : [];
      const linksMany = linked.length > 0 && relatesMany(field);
      const linksOne = linked.length > 0 && !linksMany;
      const dated = hints.kind === "date" || hints.kind === "time" || hints.kind === "datetime";
      if (kind !== "text" && kind !== "choice" && !many && !linksOne && !linksMany) return false;
      // A cell with its own formula is edited as that formula (D52); `=…` typed gives it one.
      const own = ownFormula(cells, rowId, name, row);
      const cellFormula: CellFormulaEntry | undefined =
        onSetCellFormula && !askedHere.has(name) && kind === "text" && !dated
          ? { fields: schema.fields, ...(grid ? { grid: { ...grid, here: rowId } } : {}), ...(own !== undefined ? { own } : {}) }
          : undefined;
      // What the cell holds now: what was kept while the app was away is what the next save is a change to.
      let has: unknown = row[name];
      let kept = false;
      const typedAs = (t: string, how: "key" | "blur", asked: string | null) => commitDraft(field, has, prefixed ? FORMULA_PREFIX + t : t, how, asked, cellFormula);
      const put = (r: Commit) => {
        if (r.kind === "save") onUpdateRow!(rowId, name, r.value);
        if (r.kind === "formula") onSetCellFormula?.(rowId, name, r.expr);
      };
      // Its own formula, its `=` drawn as the bar's prefix and put back on saving.
      // Or one started empty (Android's Cell Formula…), its `=` the prefix as for one it has.
      const starting = startFormula && cellFormula !== undefined;
      const asFormula = starting || (text === undefined && cellFormula?.own !== undefined);
      // Whether the `=` is still there: the reader may drop it (dropPrefix), and every save after says so.
      let prefixed = asFormula;
      const initial = starting ? "" : (text ?? (asFormula ? cellFormulaText(cellFormula!.own!, cellFormula!.grid, formulaSyntax) : draftOf(row[name])));
      // A draft already asked about (an early year): Return again keeps it.
      let queried: string | null = null;
      // A multi-select's value as it's toggled, each toggle saved.
      let current: unknown = row[name];
      // Typed values show as they're typed; a choice keeps its pill until it's picked.
      if (kind === "text" && !dated) setBarDraft({ rowId, name, text: initial });
      session = {
        key, rowId, name, label, rowLabel, initial,
        mode: displayOf(field) === "markdown" ? "text" : "line",
        // The keyboard the field wants, as a cell's own input has (inputHints); on Android a cell's own formula is typed as a formula.
        keyboard: asFormula && PLATFORM_OS === "android" ? "default" : (BAR_KEYBOARD[hints.kind] ?? "default"),
        suggestions: asFormula && PLATFORM_OS === "android" ? false : hints.autocorrect,
        ...(asFormula
          ? {
              prefix: FORMULA_PREFIX,
              dropPrefix: () => {
                prefixed = false;
              },
            }
          : kind === "text" && !dated && currencySymbolOf(field)
            ? { prefix: currencySymbolOf(field)! }
            : {}),
        ...(kind === "choice" || many
          ? {
              choices: choiceOptions(field, choicePictures).map(({ value, label, color, ...look }) => ({ id: value, label, colors: pillColors(color), ...look })),
              ...(onAddEnumValue
                ? {
                    addChoice: (label: string) => {
                      const value = label.trim();
                      if (!value) return;
                      if (!enumOptions(field).some((o) => o.value === value)) onAddEnumValue(name, value);
                      if (many) {
                        current = listToggled({ ...field, ...categoriesPatch(field, [...(rawChoices(field) ?? []), value]) }, current, value);
                        onUpdateRow!(rowId, name, current);
                      } else onUpdateRow!(rowId, name, value);
                    },
                  }
                : {}),
            }
          : {}),
        ...(kind === "choice" || linksOne ? { selected: typeof row[name] === "string" ? (row[name] as string) : undefined } : {}),
        ...(linksOne || linksMany ? { choices: linked.map(({ value, ...o }) => ({ id: value, label: o.label, ...(o.picture ? { picture: o.picture } : {}), ...(o.color ? { dot: choiceDot(o.color) } : {}) })) } : {}),
        ...(linksMany
          ? {
              multiple: true,
              selectedMany: listItems(row[name]),
              toggle: (id: string) => {
                current = relationToggled(field, current, id, relatedTables);
                onUpdateRow!(rowId, name, current);
                return listItems(current);
              },
            }
          : {}),
        ...(many
          ? {
              multiple: true,
              selectedMany: listItems(row[name]),
              toggle: (id: string) => {
                current = listToggled(field, current, id);
                onUpdateRow!(rowId, name, current);
                return listItems(current);
              },
            }
          : {}),
        ...(dated
          ? {
              date: {
                value: dateOfDraft(draftOf(row[name]), hints.kind),
                components: hints.kind === "date" ? ["date" as const] : hints.kind === "time" ? ["hourAndMinute" as const] : ["date" as const, "hourAndMinute" as const],
                shown: formatCellValue(field, row[name], display),
                pick: (d: Date) => {
                  const r = commitDraft(field, current, draftOfDate(d, hints.kind), "key", null);
                  if (r.kind === "problem") return { ok: false as const, error: { message: r.check.message } };
                  if (r.kind === "save") {
                    current = r.value;
                    onUpdateRow!(rowId, name, r.value);
                  }
                  return { ok: true as const, shown: formatCellValue(field, current, display) };
                },
              },
            }
          : {}),
        change: (t) => {
          setBarDraft({ rowId, name, text: t });
          return {};
        },
        save: (t) => {
          if (linksOne) {
            setBarDraft(null);
            barSession.current = null;
            if (t !== row[name]) onUpdateRow!(rowId, name, t);
            return { ok: true };
          }
          // The `=` put back, unless the reader dropped it: then what's left is a value.
          const r = typedAs(t, "key", queried);
          if (r.kind === "problem") {
            queried = r.queried;
            return { ok: false, error: { message: r.check.message, ...(r.check.suggestion ? { replace: r.check.suggestion } : {}) } };
          }
          setBarDraft(null);
          barSession.current = null;
          put(r);
          return { ok: true };
        },
        keep: (t) => {
          if (linksOne) return;
          const r = typedAs(t, "blur", queried);
          if (r.kind !== "save" && r.kind !== "formula") return;
          put(r);
          kept = true;
          has = r.kind === "save" ? r.value : has;
          if (cellFormula) {
            if (r.kind === "formula") cellFormula.own = r.expr;
            else delete cellFormula.own;
          }
        },
        // Left unfinished (a tap on another cell): kept as typed, as leaving a cell on the web keeps it (D65).
        leave: (t) => {
          if (linksOne) return false;
          const r = typedAs(t, "blur", queried);
          setBarDraft(null);
          barSession.current = null;
          put(r);
          return true;
        },
        // Emptied as the Delete key does (the value goes, not ""), required or not:
        // the table then reports a required one as missing, as on the web.
        ...((kind === "choice" && !many) || linksOne || dated
          ? {
              clear: () => {
                setBarDraft(null);
                barSession.current = null;
                if (row[name] !== undefined) onUpdateRow!(rowId, name, undefined);
              },
            }
          : {}),
        cancel: () => {
          setBarDraft(null);
          barSession.current = null;
          if (kept) put(own !== undefined ? { kind: "formula", expr: own } : { kind: "save", value: row[name] });
        },
        // Return: down a row, still editing, as a spreadsheet does.
        next: () => {
          const below = idAt(placeOfId(rowId) + 1);
          setSel({ rowId: below ?? rowId, name });
          if (below) beginBar(below, name);
        },
      };
    }
    if (!editor.begin(session)) {
      setBarDraft(null);
      setBarFormula(null);
      return false;
    }
    barSession.current = session;
    setSel({ rowId, name });
    // Keep it in view above the editor (and the keyboard).
    void measureAnchor(cellRefs.current[`${rowId}\u0000${name}`]).then((rect) => rect && editor.reveal?.(rect, whereIs(rowId, name)));
    return true;
  };

  const openCell = async (rowId: string, name: string, text?: string, startFormula = false) => {
    if (beginBar(rowId, name, text, startFormula)) return;
    const field = fieldMap.get(name);
    if (field?.computed) {
      // A formula cell opens its formula, as a click does.
      const rect = await measureAnchor(cellRefs.current[`${rowId}\u0000${name}`]);
      if (rect) setFormulaCell({ rowId, name, rect });
      return;
    }
    if (!editable(name)) return;
    if (field?.type === "boolean") {
      const row = rowOf(rowId);
      onUpdateRow!(rowId, name, !(row?.[name] === true));
      return;
    }
    setEditReq({ rowId, name, req: { n: Date.now(), text, ...(startFormula ? { formula: true } : {}) } });
  };
  // Where the selection goes when editing ends from the keyboard; the
  // table takes the keyboard back either way.
  const endEdit = (rowId: string, name: string) => (how: EditEnd) => {
    const next = afterEdit({ row: placeOfId(rowId), col: fields.indexOf(name) }, how, total, fields.length);
    selectAt(next.row, next.col);
    gridRef.current?.focus?.({ preventScroll: true });
    keysRef.current?.focus();
    // And again once the cell's editor has gone. On the Mac the editor is
    // still the first responder when this runs; when it's removed a moment
    // later, AppKit hands the keyboard to the window, and the arrows stop
    // reaching the table until a cell is clicked.
    setTimeout(() => keysRef.current?.focus(), 0);
  };
  const onGridKey = (e: KeyEventLike) => {
    const tag = (e.target as { tagName?: string } | undefined)?.tagName;
    // Typing in a cell editor, a picker or a header button is theirs.
    if (tag && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(tag)) return;
    const cur = sel && placeOfId(sel.rowId) >= 0 && fields.includes(sel.name) ? sel : null;
    const field = cur ? fieldMap.get(cur.name) : undefined;
    // What the key does is table-ui/shared's gridKey, as table-gtk's grid has it.
    const typed = { key: e.key, shift: e.shiftKey, jump: e.metaKey || e.ctrlKey, alt: e.altKey };
    // Right to left, Left and Right are where they are on screen.
    const pressed = rtl ? mirroredKey(typed) : typed;
    // ⌘C copies what's selected, as shown; ⌘A selects every cell (#917).
    if (pressed.jump && !pressed.shift && !pressed.alt && (pressed.key === "c" || pressed.key === "C") && cur && onCopyText) {
      copySelection();
      e.preventDefault?.();
      return;
    }
    if (pressed.jump && !pressed.shift && !pressed.alt && (pressed.key === "a" || pressed.key === "A") && rangesHere) {
      selectAll();
      e.preventDefault?.();
      return;
    }
    // Shift and an arrow moves the range's far corner (D58).
    if (cur && pressed.shift && !pressed.jump && !pressed.alt && /^Arrow/.test(pressed.key) && extendRangeBy(pressed.key)) {
      e.preventDefault?.();
      return;
    }
    // A cell that can't be edited here, as a preview's: a character or Backspace typed on it is kept
    // for the table that takes its place (#914).
    if (cur && onTypeAhead && !onUpdateRow && !pressed.jump && !pressed.alt && ([...pressed.key].length === 1 || pressed.key === "Backspace")) {
      onTypeAhead(pressed.key);
      e.preventDefault?.();
      return;
    }
    const at = cur ? { row: placeOfId(cur.rowId), col: fields.indexOf(cur.name) } : null;
    const action = gridKey(
      // An arrow leaves a merged block from the edge it points at.
      at && merges.length > 0 ? arrowFrom(merges, at, pressed.key) : at,
      total,
      fields.length,
      pressed,
      { editable: !!cur && editable(cur.name), boolean: field?.type === "boolean", picks: cellPicks(field), computed: !!field?.computed },
    );
    if (!action || action.kind === "leave") return;
    if (action.kind === "deselect") return setSel(null);
    e.preventDefault?.();
    if (action.kind === "select") return selectAt(action.at.row, action.at.col);
    if (!cur) return;
    if (action.kind === "note") return onAskCellNote?.(cur.rowId, cur.name, noteFor(cur.rowId, cur.name));
    if (action.kind === "clear") return onUpdateRow!(cur.rowId, cur.name, undefined);
    void openCell(cur.rowId, cur.name, action.kind === "open" ? action.text : undefined);
  };
  // Focus leaving the table (not moving within it) drops the selection.
  // The browser's own focusout: RSD's blur event doesn't say where focus went.
  useEffect(() => {
    const el = gridRef.current;
    if (!el?.addEventListener) return;
    const onOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (!next || !el.contains(next)) setSel(null);
    };
    el.addEventListener("focusout", onOut);
    return () => el.removeEventListener("focusout", onOut);
  }, []);
  useEffect(() => {
    if (!sel) return;
    const cell = cellRefs.current[`${sel.rowId}\u0000${sel.name}`];
    if (cell?.scrollIntoView) {
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    // Native, a column off to the side may not be drawn, so has no cell to measure: the pane
    // scrolls to where it starts (its width summed from the columns before it), seen as it moves,
    // then the cell, drawn by then, is brought into the page's view.
    const column = frozenNames.includes(sel.name) ? -1 : restNames.indexOf(sel.name);
    if (!cell && column >= 0 && placeOfId(sel.rowId) >= 0) {
      void measureAnchor(paneScroll.ref.current).then((pane) => {
        if (!pane) return;
        const widths = widthsKey.split(",").map(Number);
        // Edge to edge, the scroller starts at the screen's edge, the page's margin before the first column.
        const left = (columnStarts[column] ?? 0) + (edgeToEdge ? gutter : 0);
        const right = left + (widths[column] ?? 0);
        const x = paneScroll.x.current;
        const to = left < x ? left - 8 : right > x + pane.width ? right - pane.width + 8 : x;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if (to !== x) (paneScroll.ref.current as any)?.scrollTo?.({ x: Math.max(0, to), animated: true });
        setTimeout(() => {
          const drawn = cellRefs.current[`${sel.rowId}\u0000${sel.name}`];
          if (drawn) void measureAnchor(drawn).then((rect) => rect && pageReveal?.(rect));
          else paneRows.current?.scrollIndexIntoView(placeOfId(sel.rowId));
        }, 320);
      });
      return;
    }
    if (cell) {
      // Native has no scrollIntoView: the columns' own pane scrolls sideways
      // here, and the page, which the app scrolls, is asked for the rest.
      void measureAnchor(cell).then(async (rect) => {
        if (!rect) return;
        const pane = frozenNames.includes(sel.name) ? null : await measureAnchor(paneScroll.ref.current);
        if (pane) {
          const margin = 8;
          const dx =
            rect.left < pane.left
              ? rect.left - pane.left - margin
              : rect.left + rect.width > pane.left + pane.width
                ? rect.left + rect.width - (pane.left + pane.width) + margin
                : 0;
          if (dx !== 0) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (paneScroll.ref.current as any)?.scrollTo?.({ x: Math.max(0, paneScroll.x.current + dx), animated: false });
          }
        }
        pageReveal?.(rect);
      });
      return;
    }
    // Off screen, the row isn't drawn and has no cell to scroll to: ask the
    // list. Both panes follow one scroller, so either list will do.
    const at = placeOfId(sel.rowId);
    if (at >= 0) paneRows.current?.scrollIndexIntoView(at);
    // In an index and not on screen: it says where the row is.
    else if (given) void Promise.resolve(given.placeOf(sel.rowId)).then((place) => place >= 0 && paneRows.current?.scrollIndexIntoView(place));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  // "+ New row", in the table under the last row, as Notion and Airtable
  // have it. It spans both panes at one height so they stay level; the
  // pane with the first column carries the label, and either half adds.
  const newRowBand = (labelled: boolean, group?: { place: number; row: Row }) => {
    const at = group?.place ?? "end";
    const hot = newRowHot === at;
    const field = view.group?.field;
    const value = group && field ? group.row[field] : undefined;
    return (
    <html.div
      role="button"
      aria-label={group && field ? `New row in ${groupLabel(String(value ?? ""), field, schema) || "this group"}` : "New row"}
      onClick={() => addRow?.(field && value !== undefined && value !== null ? { [field]: value } : undefined)}
      onPointerEnter={() => setNewRowHot(at)}
      onPointerLeave={() => setNewRowHot(null)}
      style={[styles.tableRow, styles.newRow, hot && styles.newRowHot, !showTotals && (!group || group.place === total - 1) && styles.tableRowLast]}
    >
      {labelled && (
        <Hinted
          hint={
            "Add a row and start typing in it. A view's filter may hide it until it's filled in." +
            (onDeleteRow && RowActions.gesture ? `\n${RowActions.gesture} to delete it.` : "")
          }
        >
          <html.span style={[styles.newRowLabel, hot && styles.newRowLabelHot]}>+ New row</html.span>
        </Hinted>
      )}
    </html.div>
    );
  };

  // An app makes some of the table's props afresh each time it draws (an
  // inline callback, the bundle's tables gathered again), and draws again on
  // every selection, as it hears where you are. A part counts as changed only
  // when what it holds has: any two functions are the same part (each just
  // asks the app to act, and a row drawn again takes the newer), and a small
  // record is the same when every entry is.
  const samePart = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (typeof a === "function" && typeof b === "function") return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return false;
    const ka = Object.keys(a);
    const rb = b as Record<string, unknown>;
    return ka.length === Object.keys(b).length && ka.every((k) => (a as Record<string, unknown>)[k] === rb[k]);
  };
  // When the table draws again only because the window read from an index
  // moved, or its rows arrived, a row on screen whose own row is the same
  // isn't drawn again (RowList's stampOf and drawKey): over a long scroll
  // that was nearly all the table's drawing. The selection and a row's
  // dragged height are a row's own too (rowStamp). Anything else changed (a prop, the table's own state,
  // its settings, the editor) draws every row again, as before.
  const drawSeen = useRef<{ key: number; range: unknown; win: unknown; sel: unknown; to: unknown; live: unknown; rest: unknown[] } | null>(null);
  const drawRest: unknown[] = [
    ...Object.values(tableProps),
    liveWidths,
    editingFieldName,
    anchorRect,
    formulaCell,
    totalsMenu,
    focusRowId,
    openRowId,
    editReq,
    barDraft,
    barFormula,
    newRowHot,
    addedField,
    fieldAsk,
    display,
    rtl,
    editor,
    facts,
    frozenCount,
    freezePrimary,
    wide,
    containerWidth,
    pageReveal,
  ];
  const drawWas = drawSeen.current;
  const windowOnly =
    !!drawWas &&
    (drawWas.range !== shownRange || drawWas.win !== windowRows || drawWas.sel !== sel || drawWas.to !== rangeTo || drawWas.live !== liveRow) &&
    drawWas.rest.length === drawRest.length &&
    drawWas.rest.every((v, i) => samePart(v, drawRest[i]));
  const drawKey = windowOnly ? drawWas.key : (drawWas?.key ?? 0) + 1;
  drawSeen.current = { key: drawKey, range: shownRange, win: windowRows, sel, to: rangeTo, live: liveRow, rest: drawRest };
  // A row's own part of what it draws: its row, the group it starts, the
  // cell selected in it, and its height while it's dragged. Those are the
  // row's, not the table's: selecting a cell draws again the row it left
  // and the row it's in, and a drag the row dragged, not every row drawn
  // (on the Mac, a hundred of them, a second and a half each time).
  const rowStamp = (place: number): readonly unknown[] => {
    const entry = entryAt(place);
    const selected = entry && sel?.rowId === entry.row.id ? sel.name : null;
    const dragged = entry && liveRow?.rowId === entry.row.id ? liveRow : null;
    // A cell of it flashing after a fix, and how far it has faded: each step draws the row again.
    const flashing = entry && flashed?.key.startsWith(`${entry.row.id}\u0000`) ? flashed.step : null;
    // The range selected, in a row it reaches: its menu offers Merge Cells (D58).
    const r = entry ? rowAtId.get(entry.row.id) : undefined;
    const ranged = range && r !== undefined && r >= range.row && r < range.row + range.rows ? `${range.row},${range.col},${range.rows},${range.cols},${rangeMerges},${selWhole}` : null;
    return [entry?.row, entry?.starts?.label, entry?.starts?.count, selected, dragged, flashing, ranged, newRowAfter(place)];
  };

  // The header and the view's frozen rows (D58), over the top of whatever scrolls the page once the
  // table has gone up under it: drawn again, to look at, while the rows scroll on beneath; its columns
  // kept with the pane's sideways scroll. At rest it isn't drawn, so nothing is there twice. On the
  // web: native's page scrolls in the app, out of the table's reach.
  const frozenRowCount = Math.max(0, Math.min(view.frozen?.rows ?? 0, total));
  const [banded, setBanded] = useState(false);
  const bandTop = useRef<HTMLDivElement | null>(null);
  const bandBox = useRef<HTMLDivElement | null>(null);
  const bandAnchor = useRef<HTMLDivElement | null>(null);
  // How far the columns' pane is scrolled sideways, which the band's columns follow.
  const bandAcross = useRef(0);
  // Edge to edge, the whole table scrolls sideways (EdgeToEdge), and the band
  // is drawn above that scroller rather than in it: a box that scrolls
  // sideways scrolls up and down too, as far as a sticky band is concerned,
  // so one inside it would never stay at the page's top.
  const bandAcrossBox = useRef<HTMLElement | null>(null);
  const followAcross = () => {
    bandBox.current?.querySelectorAll<HTMLElement>("[data-band-rest]").forEach((rest) => {
      rest.style.transform = `translateX(${-bandAcross.current}px)`;
    });
  };
  useEffect(() => {
    const top = bandTop.current;
    const table = top?.parentElement;
    if (PLATFORM_OS !== "web" || !top || !table) return;
    let acrossBox: HTMLElement | null = null;
    for (let node: HTMLElement | null = edgeToEdge ? (gridRef.current?.parentElement ?? null) : null; node !== null && node !== table; node = node.parentElement) {
      if (getComputedStyle(node).overflowX === "auto") {
        acrossBox = node;
        break;
      }
    }
    bandAcrossBox.current = acrossBox;
    bandAcross.current = acrossBox?.scrollLeft ?? 0;
    // Whatever scrolled: the page or a pane the table is in, up and down; the table's own pane, across.
    let asked = 0;
    const onScroll = (event: Event) => {
      const by = event.target;
      if (by instanceof Element && (by === acrossBox || (!edgeToEdge && by !== table && table.contains(by)))) {
        bandAcross.current = by.scrollLeft;
        followAcross();
        return;
      }
      const isPage = by === document || by === document.documentElement || by === document.body;
      if (!isPage && !(by instanceof Element && by.contains(top))) return;
      cancelAnimationFrame(asked);
      asked = requestAnimationFrame(() => {
        const under = bandAnchor.current ? parseFloat(getComputedStyle(bandAnchor.current).top) || 0 : 0;
        const edge = (isPage ? 0 : (by as Element).getBoundingClientRect().top) + under;
        setBanded(top.getBoundingClientRect().top < edge - 1);
      });
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(asked);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edgeToEdge]);
  // Drawn, it starts where the pane is.
  useEffect(() => {
    if (!banded) return;
    if (bandAcrossBox.current) bandAcross.current = bandAcrossBox.current.scrollLeft;
    followAcross();
  }, [banded]);
  const bandCell = (name: string, idx: number, len: number, height: number | null, content: ReactNode, extra?: unknown) => (
    <html.div
      key={name}
      style={[
        styles.tableCell,
        styles.cellWidth(colWidth(name)),
        height === null ? styles.tableHeaderCell : styles.rowHeight(height),
        cellAlignStyle(effectiveAlign(fieldMap.get(name))),
        (idx !== len - 1 || closes(name)) && styles.tableCellSeparator,
        extra as never,
      ]}
    >
      {content}
    </html.div>
  );
  const bandHeader = (name: string, idx: number, len: number) =>
    bandCell(
      name,
      idx,
      len,
      null,
      <>
        {coords && <html.span style={styles.columnLetter}>{columnLetter(fields.indexOf(name))}</html.span>}
        <html.span>{fieldMap.get(name)?.title ?? name}</html.span>
      </>,
    );
  const bandValue = (row: Row, name: string, idx: number, len: number) =>
    bandCell(
      name,
      idx,
      len,
      heightOf(row.id),
      <CellWidth.Provider value={colWidth(name) - CELL_PADDING_INLINE * 2}>
        <CellValue field={fieldMap.get(name)} value={row[name]} relatedTables={relatedTables} lines={linesFor(heightOf(row.id))} />
      </CellWidth.Provider>,
      tintOf(colorsOf(row).cells[name]),
    );
  const bandRows: Row[] = [];
  for (let place = 0; place < frozenRowCount; place++) {
    const entry = entryAt(place);
    if (entry) bandRows.push(entry.row);
  }
  const bandLine = (key: string, height: number | null, frozenPart: ReactNode, restPart: ReactNode, tint?: unknown) => (
    <html.div key={key} style={[styles.bandRow, styles.tableRow, height === null ? styles.tableHeaderRow : styles.rowHeight(height), tint as never]}>
      {frozenOn && <html.div style={[styles.bandRow, styles.bandFrozen, styles.frozenEdge]}>{frozenPart}</html.div>}
      <html.div style={styles.bandRest}>
        <html.div data-band-rest={true} style={styles.bandRow}>
          {edgeToEdge && <GutterSpacer />}
          {restPart}
        </html.div>
      </html.div>
    </html.div>
  );
  const gutterCell = (corner: boolean, n?: number) => (
    <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth), corner && styles.rowNumberCorner]}>{n !== undefined && <html.span>{n}</html.span>}</html.div>
  );
  const band =
    PLATFORM_OS === "web" ? (
      <>
        <html.div ref={bandTop} style={{ height: 0 } as never} />
        <html.div ref={bandAnchor} style={styles.bandAnchor}>
          {banded && (
            <html.div ref={bandBox} data-testid="frozen-band" style={styles.band}>
              {bandLine(
                "header",
                null,
                <>
                  {coords && gutterCell(true)}
                  {frozenNames.map((name, idx) => bandHeader(name, idx, frozenNames.length))}
                </>,
                <>
                  {coords && !frozenOn && gutterCell(true)}
                  {restNames.map((name, idx) => bandHeader(name, idx, restNames.length))}
                </>,
              )}
              {bandRows.map((row, i) =>
                bandLine(
                  row.id,
                  heightOf(row.id),
                  <>
                    {coords && gutterCell(false, rowNumber(sheet?.position, row.id, i))}
                    {frozenNames.map((name, idx) => bandValue(row, name, idx, frozenNames.length))}
                  </>,
                  <>
                    {coords && !frozenOn && gutterCell(false, rowNumber(sheet?.position, row.id, i))}
                    {restNames.map((name, idx) => bandValue(row, name, idx, restNames.length))}
                  </>,
                  tintOf(colorsOf(row).row),
                ),
              )}
            </html.div>
          )}
        </html.div>
      </>
    ) : null;

  // Merged cells (D58), over the rows as they're shown, in memory and not grouped (a group's
  // heading would come between its rows): each block one cell, drawn over the cells it covers
  // (which are blank, with no lines between them), with its top-left cell's value. A block is
  // drawn in the pane its columns are in. A range of cells (cellRange) is selected in memory,
  // grouped or not, and where blocks can be, the cells are merged from it.
  const rangesHere = !indexed && total > 0;
  const mergedShown = rangesHere ? inMemory.map((d) => d.row.id) : [];
  const merges = view.merged?.length && mergedShown.length > 0 && !view.group ? mergedBlocks(view, fields, mergedShown, sheet?.order ?? mergeGrid ?? mergedShown, frozenNames.length) : [];
  const rowAtId = new Map(mergedShown.map((id, i) => [id, i] as const));
  const placeIn = (rowId: string, name: string): Place | null => {
    const row = rowAtId.get(rowId);
    const col = fields.indexOf(name);
    return row === undefined || col < 0 ? null : { row, col };
  };
  const cellAt = (p: Place) => ({ rowId: mergedShown[p.row]!, name: fields[p.col]! });
  const blockOf = (rowId: string, name: string) => {
    const p = merges.length > 0 ? placeIn(rowId, name) : null;
    return p ? blockAt(merges, p) : undefined;
  };
  // The selected block, if the selected cell is one's top-left.
  const selBlock = sel ? blockOf(sel.rowId, sel.name) : undefined;
  // The range selected, from the selected cell to `rangeTo`, grown to whole blocks.
  const selPlace = sel && rangesHere ? placeIn(sel.rowId, sel.name) : null;
  const toPlace = rangeTo && rangesHere ? placeIn(rangeTo.rowId, rangeTo.name) : null;
  const range: Span | null = selPlace && toPlace ? rangeSpan(selPlace, toPlace, merges) : null;
  const rangeMerges = range !== null && !view.group && !isOneCell(range, merges) && !(frozenNames.length > 0 && range.col < frozenNames.length && range.col + range.cols > frozenNames.length);
  // Whole rows or whole columns, while the range still is them (an arrow or a Shift-click since
  // makes it cells again).
  const wholeKind: "rows" | "columns" | null =
    range && selWhole === "columns" && range.row === 0 && range.rows === mergedShown.length
      ? "columns"
      : range && selWhole === "rows" && range.col === 0 && range.cols === fields.length
        ? "rows"
        : null;
  // The rows selected, for a host's own bar (onSelectRows): the range's, or the selected cell's row.
  const selectedRows = range ? mergedShown.slice(range.row, range.row + range.rows) : sel && rowAtId.has(sel.rowId) ? [sel.rowId] : NO_IDS;
  const selectedRowsKey = selectedRows.join("\u0000");
  useEffect(() => {
    onSelectRows?.([...selectedRows]);
    // Told as the rows selected change, not at every draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRowsKey, onSelectRows]);
  // What a menu opened on a cell is about: the selection, when the cell is in one wider than itself.
  const wideSelection = range !== null && (wholeKind !== null || !isOneCell(range, merges));
  const inSelection = (rowId: string, name: string) => {
    if (!range || !wideSelection) return false;
    const p = placeIn(rowId, name);
    return !!p && p.row >= range.row && p.row < range.row + range.rows && p.col >= range.col && p.col < range.col + range.cols;
  };
  // Whole columns or rows selected, from `from` to `to` (#917): every row of them, or every field.
  const selectColumns = (from: string, to = from) => {
    const first = mergedShown[0];
    const last = mergedShown[mergedShown.length - 1];
    if (!rangesHere || first === undefined || last === undefined) return;
    setSelOnly({ rowId: first, name: from });
    setRangeTo({ rowId: last, name: to });
    setSelWhole("columns");
    keysRef.current?.focus();
  };
  const selectRows = (from: string, to = from) => {
    const first = fields[0];
    const last = fields[fields.length - 1];
    if (!rangesHere || first === undefined || last === undefined) return;
    setSelOnly({ rowId: from, name: first });
    setRangeTo({ rowId: to, name: last });
    setSelWhole("rows");
    keysRef.current?.focus();
  };
  const selectAll = () => {
    const firstRow = mergedShown[0];
    const lastRow = mergedShown[mergedShown.length - 1];
    const firstField = fields[0];
    const lastField = fields[fields.length - 1];
    if (!rangesHere || firstRow === undefined || lastRow === undefined || firstField === undefined || lastField === undefined) return;
    setSelOnly({ rowId: firstRow, name: firstField });
    setRangeTo({ rowId: lastRow, name: lastField });
    setSelWhole(null);
  };
  // A header clicked (Shift: from the column selected to this one), or a row's number.
  const clickColumn = (name: string, shift: boolean) => {
    if (shift && wholeKind === "columns" && sel) selectColumns(sel.name, name);
    else selectColumns(name);
  };
  const clickRow = (rowId: string, shift: boolean) => {
    if (shift && wholeKind === "rows" && sel) selectRows(sel.rowId, rowId);
    else selectRows(rowId);
  };
  // The cells of a span as shown, as tab-separated rows, onto the clipboard (#917). A cell a
  // merged block covers is empty; the block's value is in its top-left cell, as spreadsheets copy it.
  const copySpan = (span: Span) => {
    if (!onCopyText) return;
    const lines: string[][] = [];
    for (let r = span.row; r < span.row + span.rows; r++) {
      const row = rowOf(mergedShown[r] ?? "");
      const line: string[] = [];
      for (let c = span.col; c < span.col + span.cols; c++) {
        const name = fields[c]!;
        const block = row ? blockOf(row.id, name) : undefined;
        const covered = block && (block.rowId !== row!.id || block.field !== name);
        line.push(!row || covered ? "" : shownText(describeCell(fieldMap.get(name), row[name], display, relatedTables)));
      }
      lines.push(line);
    }
    onCopyText(tabSeparated(lines));
    haptics.step?.();
  };
  const copyCell = (rowId: string, name: string) => {
    const row = rowOf(rowId);
    if (!onCopyText || !row) return;
    onCopyText(shownText(describeCell(fieldMap.get(name), row[name], display, relatedTables)));
    haptics.step?.();
  };
  // What's selected, onto the clipboard: the range, or the one cell (⌘C on a Mac).
  const copySelection = () => {
    if (range) copySpan(range);
    else if (sel) {
      const block = blockOf(sel.rowId, sel.name);
      if (block) copySpan({ row: block.row, col: block.column, rows: 1, cols: 1 });
      else copyCell(sel.rowId, sel.name);
    }
  };
  const resetWidths = (names: string[]) => {
    const rest = { ...(view.columnWidths ?? {}) };
    for (const n of names) delete rest[n];
    onUpdateView?.({ columnWidths: Object.keys(rest).length > 0 ? rest : undefined });
  };
  // The menu of what's selected, from anywhere in it (#917): whole rows', whole columns', or a range of cells'.
  // Rows' menu, and columns' (#917): from their numbers and headers, or from inside them selected.
  const rowsMenu = (ids: string[], onCopy?: () => void) =>
      rowsActions(ids, {
        onCopy,
        onOpenBody,
        hasBody: ids.length === 1 && bodies?.[ids[0]!] !== undefined,
        onInsertRow,
        ...(onAddToTable ? { onAddToTable } : {}),
        ...(onUpdateView && !onAddToTable
          ? {
              onHideRows: (hide: string[]) => {
                setSel(null);
                onUpdateView({ hidden: [...new Set([...(view.hidden ?? []), ...hide])] });
              },
              onFitRows: (fit: string[]) => {
                const heights = { ...(view.rowHeights ?? {}) };
                for (const id of fit) {
                  const row = rowOf(id);
                  if (row) heights[id] = fittedHeightOf(row);
                }
                onUpdateView({ rowHeights: heights });
              },
            }
          : {}),
        ...(onUpdateView && !onAddToTable && ids.some((id) => view.rowHeights?.[id] !== undefined)
          ? {
              onResetRowHeights: (reset: string[]) => {
                const heights = { ...(view.rowHeights ?? {}) };
                for (const id of reset) delete heights[id];
                onUpdateView({ rowHeights: Object.keys(heights).length > 0 ? heights : undefined });
              },
            }
          : {}),
        onDeleteRows: onDeleteRows ?? (onDeleteRow && ids.length === 1 ? (one: string[]) => onDeleteRow(one[0]!) : undefined),
      });
  // A group's heading menu: its rows selected, or what applies to them all, from the heading.
  const groupMenu = (place: number) => {
    const starts = rangesHere ? inMemory[place]?.starts : undefined;
    if (!starts) return [];
    const ids = inMemory.slice(place, place + starts.count).map((d) => d.row.id);
    if (ids.length === 0) return [];
    return groupActions(ids, { onSelectGroup: () => selectRows(ids[0]!, ids[ids.length - 1]!) }, rowsMenu(ids));
  };
  const columnsMenu = (names: string[], onCopy?: () => void) =>
      columnsActions(names, {
        onCopy,
        ...(canAddField ? { onInsertField: (n: string, side: "before" | "after") => void insertField(n, side) } : {}),
        ...(onUpdateView && names.some((n) => view.columnWidths?.[n] !== undefined) ? { onResetWidths: resetWidths } : {}),
        ...(schemaEditable ? { onFieldSettings: (n: string) => void openFieldSettings(n) } : {}),
        onDeleteFields: onDeleteFields ?? (onDeleteField && names.length === 1 ? (one: string[]) => onDeleteField(one[0]!) : undefined),
        rtl,
      });
  const selectionMenu = () => {
    if (!range) return [];
    const onCopy = onCopyText ? () => copySpan(range) : undefined;
    if (wholeKind === "rows") return rowsMenu(mergedShown.slice(range.row, range.row + range.rows), onCopy);
    if (wholeKind === "columns") return columnsMenu(fields.slice(range.col, range.col + range.cols), onCopy);
    const from = cellAt({ row: range.row, col: range.col });
    return rangeActions({
      onCopy,
      ...(rangeMerges && onMergeCells
        ? {
            onMergeRange: () => {
              const to = cellAt({ row: range.row + range.rows - 1, col: range.col + range.cols - 1 });
              onMergeCells({ rowId: from.rowId, field: from.name }, { rowId: to.rowId, field: to.name });
              setSel(from);
            },
          }
        : {}),
    });
  };
  // A cell's menu (#917): the selection's, when the cell is in it; else what acts on that cell, and
  // the way to its row and its column.
  const cellMenu = (rowId: string, name: string) => {
    if (inSelection(rowId, name)) return selectionMenu();
    const block = blockOf(rowId, name);
    return cellActions({
      ...(onCopyText ? { onCopy: () => (block ? copySpan({ row: block.row, col: block.column, rows: 1, cols: 1 }) : copyCell(rowId, name)) } : {}),
      ...(onOpenBody ? { onOpenBody: () => onOpenBody(rowId), hasBody: bodies?.[rowId] !== undefined } : {}),
      ...(PLATFORM_OS === "android" && onSetCellFormula && editable(name) && !askedHere.has(name) && takesCellFormula(fieldMap.get(name))
        ? { onCellFormula: () => void openCell(rowId, name, undefined, ownFormula(cells, rowId, name, drawnRows.current.get(rowId)) === undefined) }
        : {}),
      ...(onAskCellNote ? { onCellNote: () => onAskCellNote(rowId, name, noteFor(rowId, name)) } : {}),
      ...(block && onUnmerge ? { onUnmergeCells: () => onUnmerge(rowId, name) } : {}),
      ...(!block && coords && sheet && onAskMerge ? { onMergeCells: () => onAskMerge(rowId, name) } : {}),
      ...(rangesHere ? { onSelectRow: () => selectRows(rowId), onSelectColumn: () => selectColumns(name) } : {}),
      // A held answer ("To review"): what's done with it, from the menu every cell has here.
      ...(onAddToTable ? { onAddToTable: () => onAddToTable([rowId]) } : {}),
      ...(onChangeAndAdd ? { onChangeAndAdd: () => onChangeAndAdd(rowId) } : {}),
      ...(onAddToTable && onDeleteRow ? { onDeleteRow: () => onDeleteRow(rowId) } : {}),
    });
  };
  // What lifts as a selection's menu opens (iOS, #917): the selection itself, as it's drawn, from
  // the cell held: where it is from that cell's corner, and how big. Within the cell's pane.
  const selectionLift = (rowId: string, name: string) => {
    const at = placeIn(rowId, name);
    if (!range || !at || !mergeTop) return undefined;
    const pane = frozenNames.includes(name) ? "frozen" : "rest";
    const first = pane === "frozen" ? 0 : frozenNames.length;
    const last = pane === "frozen" ? frozenNames.length : fields.length;
    const from = Math.max(range.col, first);
    const to = Math.min(range.col + range.cols, last);
    if (from >= to) return undefined;
    const top = mergeTop.topOf(range.row);
    const end = range.row + range.rows - 1;
    return {
      x: colLeftIn(pane, from) - colLeftIn(pane, at.col),
      y: top - mergeTop.topOf(at.row),
      width: colsWidth(pane, from, to - from),
      height: mergeTop.topOf(end) + mergeTop.heightOf(end) - top,
    };
  };
  // As a cell's menu opens: a cell outside the selection is selected, so the menu and what's
  // selected agree (#917). Inside it, the selection stays.
  const openingOn = (rowId: string, name: string) => {
    if (inSelection(rowId, name)) return;
    if (sel?.rowId !== rowId || sel.name !== name || range) setSel({ rowId, name });
  };
  // A header's menu: the selected columns', when it's one of them; else its own column's.
  const headerMenu = (name: string) => {
    if (wholeKind === "columns" && inSelection(mergedShown[range!.row] ?? "", name)) return selectionMenu();
    const col = fields.indexOf(name);
    return columnsMenu([name], onCopyText && rangesHere && mergedShown.length > 0 ? () => copySpan({ row: 0, col, rows: mergedShown.length, cols: 1 }) : undefined);
  };
  const openingHeader = (name: string) => {
    if (!(wholeKind === "columns" && range && inSelection(mergedShown[range.row] ?? "", name))) selectColumns(name);
  };
  // A row number's menu: the selected rows', when it's one of them; else its own row's.
  const rowNumberMenu = (rowId: string) => {
    if (wholeKind === "rows" && fields[0] !== undefined && inSelection(rowId, fields[0])) return selectionMenu();
    const r = rowAtId.get(rowId);
    return rowsMenu([rowId], onCopyText && r !== undefined ? () => copySpan({ row: r, col: 0, rows: 1, cols: fields.length }) : undefined);
  };
  const openingRowNumber = (rowId: string) => {
    if (!(wholeKind === "rows" && fields[0] !== undefined && inSelection(rowId, fields[0]))) selectRows(rowId);
  };
  // A row a block runs down past: its rule is drawn by its cells, but not under the block.
  const splits = new Map<number, typeof merges>();
  for (const b of merges) for (let r = b.row; r < b.row + b.rows - 1; r++) splits.set(r, [...(splits.get(r) ?? []), b]);
  const splitRow = (rowId: string) => {
    const r = rowAtId.get(rowId);
    return r !== undefined && splits.has(r);
  };
  const lineUnder = (rowId: string, name: string) => {
    const r = rowAtId.get(rowId);
    const c = fields.indexOf(name);
    return r !== undefined && !(splits.get(r) ?? []).some((b) => c >= b.column && c < b.column + b.columns);
  };
  const mergeTop = merges.length > 0 || range !== null || selPlace !== null ? layoutOf() : null;
  // Where a dragged corner of the selection started: the layer's place on
  // screen, its pane, and the corner that stays put.
  const rangeDrag = useRef<{ x: number; y: number; pane: "frozen" | "rest"; fixed: Place; at?: Place } | null>(null);
  const layerRefs = useRef<{ frozen?: unknown; rest?: unknown }>({});
  // Where each column is, as laid out, from the layer's start: its header's place and width. On a
  // wide screen the columns share the width in the layout (columnShare), so `colWidth`, worked out
  // here, is only near it; a block, the range's ring and its dots go by these once they're measured,
  // and so follow a window resized, a column dragged wider or fitted, and a field added.
  const [colBoxes, setColBoxes] = useState<Record<string, { x: number; w: number }>>({});
  const geometryKey = `${containerWidth}|${fields.join("\u0000")}|${JSON.stringify(setWidths)}|${frozenNames.length}|${coords}|${mergeTop !== null}`;
  useEffect(() => {
    if (!mergeTop) return;
    type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void };
    const at = (node: unknown) =>
      new Promise<{ x: number; w: number } | null>((done) => {
        const m = (node as Measurable | undefined)?.measureInWindow;
        if (!m) return done(null);
        m.call(node, (x, _y, w) => done({ x, w }));
      });
    let live = true;
    void (async () => {
      const next: Record<string, { x: number; w: number }> = {};
      for (const pane of ["frozen", "rest"] as const) {
        const layer = await at(layerRefs.current[pane]);
        if (!layer) continue;
        const names = pane === "frozen" ? frozenNames : fields.slice(frozenNames.length);
        const boxes = await Promise.all(names.map((name) => at(headerSlotRefs.current[name])));
        names.forEach((name, i) => {
          const box = boxes[i];
          if (box && box.w > 0) next[name] = { x: box.x - layer.x, w: box.w };
        });
      }
      if (!live) return;
      setColBoxes((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    })();
    return () => {
      live = false;
    };
    // The places change with the layout's inputs, not with each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometryKey]);
  // A column's start and width from the layer's start: as laid out where measured, else as worked out.
  const colLeftIn = (pane: "frozen" | "rest", col: number) => {
    const box = colBoxes[fields[col]!];
    if (box) return box.x;
    const start = pane === "frozen" ? 0 : frozenNames.length;
    let x = coords && (pane === "frozen" || !frozenOn) ? numberWidth : 0;
    for (let c = start; c < col; c++) x += colWidth(fields[c]!);
    return x;
  };
  const colsWidth = (pane: "frozen" | "rest", col: number, cols: number) => {
    const first = colBoxes[fields[col]!];
    const last = colBoxes[fields[col + cols - 1]!];
    if (first && last) return last.x + last.w - first.x;
    let w = 0;
    for (let c = col; c < col + cols; c++) w += colWidth(fields[c]!);
    return w;
  };
  // The cell under a finger dragging a corner: by the columns' widths and the rows' places.
  const placeUnder = (pane: "frozen" | "rest", x: number, y: number): Place | null => {
    if (!mergeTop) return null;
    const start = pane === "frozen" ? 0 : frozenNames.length;
    const end = pane === "frozen" ? frozenNames.length : fields.length;
    let col = end - 1;
    for (let c = start; c < end; c++) {
      if (x < colLeftIn(pane, c) + colsWidth(pane, c, 1)) {
        col = c;
        break;
      }
    }
    let row = mergedShown.length - 1;
    for (let r = 0; r < mergedShown.length; r++) {
      if (y < mergeTop.topOf(r) + mergeTop.heightOf(r)) {
        row = r;
        break;
      }
    }
    return { row: Math.max(0, row), col: Math.max(start, col) };
  };
  const mergeLayer = (pane: "frozen" | "rest") => {
    if (!mergeTop) return null;
    const start = pane === "frozen" ? 0 : frozenNames.length;
    const end = pane === "frozen" ? frozenNames.length : fields.length;
    const leftOf = (col: number) => colLeftIn(pane, col);
    const widthOf = (col: number, cols: number) => colsWidth(pane, col, cols);
    const topAt = (r: number) => mergeTop.topOf(r);
    const bottomAt = (r: number) => mergeTop.topOf(r) + mergeTop.heightOf(r);
    const here = (col: number) => col >= start && col < end;
    const boxes = merges.filter((b) => here(b.column));
    // The selection's corners, on touch: the range's, or the selected cell's (or block's).
    const sp: Span | null = range ?? (selBlock ? { row: selBlock.row, col: selBlock.column, rows: selBlock.rows, cols: selBlock.columns } : selPlace ? { ...selPlace, rows: 1, cols: 1 } : null);
    // Its corners move by touch where a range does something: merges, or held answers added or deleted.
    const dots = sp && (onMergeCells || onAddToTable) && rangesHere && !RESIZE_BY_LINES && !barSession.current;
    const dot = (corner: "start" | "end") => {
      if (!sp) return null;
      const col = corner === "start" ? sp.col : sp.col + sp.cols - 1;
      if (!here(col)) return null;
      // Kept inside the pane, whose edge would cut a dot on the table's own edge in half.
      const paneEnd = leftOf(end - 1) + widthOf(end - 1, 1);
      const x = Math.min(paneEnd - 9, Math.max(9, corner === "start" ? leftOf(sp.col) : leftOf(col) + widthOf(col, 1)));
      const y = corner === "start" ? topAt(sp.row) : bottomAt(sp.row + sp.rows - 1);
      const fixed = corner === "start" ? { row: sp.row + sp.rows - 1, col: sp.col + sp.cols - 1 } : { row: sp.row, col: sp.col };
      return (
        <html.div key={corner} style={styles.rangeDotAt(x, y)}>
          <DragHandle
            grabOnTouch
            onDragStart={() => {
              const layer = layerRefs.current[pane] as { measureInWindow?: (cb: (x: number, y: number) => void) => void } | undefined;
              layer?.measureInWindow?.((lx, ly) => {
                rangeDrag.current = { x: lx, y: ly, pane, fixed };
              });
              haptics.range?.();
              setHeldDot(corner);
            }}
            onDragMove={(e) => {
              const drag = rangeDrag.current;
              if (!drag) return;
              const at = placeUnder(drag.pane, e.pageX - drag.x, e.pageY - drag.y);
              if (!at) return;
              // Felt each time the range takes in, or lets go of, a cell.
              const was = drag.at;
              if (was && (was.row !== at.row || was.col !== at.col)) haptics.range?.();
              drag.at = at;
              setSelOnly(cellAt(drag.fixed));
              setRangeTo(cellAt(at));
            }}
            onDragEnd={() => {
              rangeDrag.current = null;
              setHeldDot(null);
            }}
          >
            <html.div role="button" aria-label={corner === "start" ? "Selection start" : "Selection end"} style={styles.rangeDotHit}>
              <html.div style={[styles.rangeDot, heldDot === corner && styles.rangeDotHeld]} />
            </html.div>
          </DragHandle>
        </html.div>
      );
    };
    // The range, as far as it's in this pane.
    const ringFrom = range ? Math.max(range.col, start) : 0;
    const ringTo = range ? Math.min(range.col + range.cols, end) : 0;
    return (
      <html.div
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          layerRefs.current[pane] = el;
        }}
        style={styles.mergeLayer}
      >
        {boxes.map((block) => {
          const left = leftOf(block.column);
          const width = widthOf(block.column, block.columns) - ROW_BORDER;
          const last = block.row + block.rows - 1;
          const top = topAt(block.row);
          const height = bottomAt(last) - top - ROW_BORDER;
          const entry = inMemory[block.row];
          if (!entry) return null;
          return (
            <html.div key={`${block.field}\u0000${block.rowId}`} data-testid="merged-cells" style={[styles.mergeBox, styles.mergeAt(left, top, width, height)]}>
              <RowActions
                actions={CELL_MENUS ? cellMenu(block.rowId, block.field) : actionsFor(block.rowId)}
                onOpen={CELL_MENUS ? () => openingOn(block.rowId, block.field) : undefined}
                title={titleField ? formatValue(entry.row[titleField]) : undefined}
              >
                <html.div style={styles.blockSize(width, height)}>{renderBodyCell(entry.row, block.field, 0, 1, { width, height })}</html.div>
              </RowActions>
            </html.div>
          );
        })}
        {selBlock && !range && here(selBlock.column) && inMemory[selBlock.row + selBlock.rows - 1] && (
          <html.div style={styles.blockGripAnchor(bottomAt(selBlock.row + selBlock.rows - 1))}>
            {rowGrip(inMemory[selBlock.row + selBlock.rows - 1]!.row, leftOf(selBlock.column), widthOf(selBlock.column, selBlock.columns))}
            {columnGrip(
              fields[selBlock.column + selBlock.columns - 1]!,
              leftOf(selBlock.column) + widthOf(selBlock.column, selBlock.columns),
              bottomAt(selBlock.row + selBlock.rows - 1) - topAt(selBlock.row),
            )}
          </html.div>
        )}
        {range && ringFrom < ringTo && (
          <html.div
            style={[
              styles.rangeRing,
              styles.mergeAt(leftOf(ringFrom), topAt(range.row), widthOf(ringFrom, ringTo - ringFrom), bottomAt(range.row + range.rows - 1) - topAt(range.row)),
            ]}
          />
        )}
        {dots && dot("start")}
        {dots && dot("end")}
      </html.div>
    );
  };

  return (
    <>
    {/* "+" for a new field sits at the end of the header row, just outside
        the table, as Airtable has it: the grid gives up its width once,
        rather than every row carrying an empty column (#71). */}
    {edgeToEdge && (
      <html.div aria-hidden={true} style={[styles.tableWithAdd, styles.measureRow]}>
        <html.div {...measureProps} style={styles.tableGrow} />
      </html.div>
    )}
    {fitting && (
      <ColumnFitMeasure
        key={fitting.name}
        title={fieldMap.get(fitting.name)?.title ?? fitting.name}
        letter={coords ? columnLetter(fields.indexOf(fitting.name)) : undefined}
        field={fieldMap.get(fitting.name)}
        values={fitting.values}
        relatedTables={relatedTables}
        onMeasured={(width) => finishFit(fitting.name, width)}
      />
    )}
    <EdgeToEdge on={edgeToEdge} fill={fills} snapTo={columnStarts} scroll={paneScroll} over={band}>
    <GridKeys ref={keysRef} onKeyDown={onGridKey} grow={fills} most={wide && !fillWidth ? frameMostWidth : undefined}>
    <html.div
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={(el: any) => {
        gridRef.current = el;
      }}
      // The keyboard's way into the table on the web. Not on native, where
      // keys come through GridKeys: a focusable view there gets a system
      // focus ring, which react-native-macos masks over the view's whole
      // bounds, and a table's bounds are all its rows. AppKit renders that
      // mask to a bitmap, and for thousands of rows it took gigabytes.
      tabIndex={PLATFORM_OS === "web" ? 0 : undefined}
      onKeyDown={onGridKey}
      style={[styles.tableWithAdd, edgeToEdge && styles.tableFit, fills && styles.fitGrow, wide && !fillWidth && frameMost]}
    >
    <html.div {...(edgeToEdge ? {} : measureProps)} style={[styles.table, PLATFORM_OS === "web" && styles.tableClips, edgeToEdge ? styles.tableFit : styles.tableGrow, fills && styles.fitGrow, wide && !fillWidth && frameMost]}>
      {!edgeToEdge && band}
      <html.div style={styles.tablePanes}>
        {/* Frozen pane: primary (title) field — header + one cell per row,
            stacked vertically. The primary stays put while the user pans
            the rest pane horizontally. Omitted entirely on narrow
            viewports — the right pane then carries all fields. */}
        {frozenOn && (
          <html.div
            style={[
              styles.tableFrozenColumn,
              frozenSharing > 0 && styles.frozenShare(numberWidth + FROZEN_EDGE + frozenFixed, numberWidth + FROZEN_EDGE + frozenLeast, frozenSharing),
              // Grouped, over the pane on every platform: a group's heading reads on across it.
              view.group ? styles.frozenOverPane : byLines && (PLATFORM_OS === "web" ? styles.positioned : styles.frozenOverPane),
            ]}
          >
            {columnLines(frozenNames, numberWidth, FROZEN_EDGE)}
            <html.div style={[styles.tableRow, styles.tableHeaderRow, styles.frozenEdge]}>
              {coords && <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth), styles.rowNumberCorner]} />}
              {frozenNames.map((name, idx) => headerCell(name, idx, frozenNames.length))}
            </html.div>
            {mergeLayer("frozen")}
            <RowList
              items={places}
              keyOf={rowKeyOf}
              sizeOf={rowItemHeight}
              version={rowsVersion}
              raised={rowRaised}
              handle={frozenRows}
              layout={layoutOf}
              placeholder={rowPlaceholder(frozenNames, coords ? numberWidth : 0)}
              stampOf={rowStamp}
              drawKey={drawKey}
              render={(place) => drawn(place, ({ row, starts }, i) => (
                <>
                  {starts && (
                    <RowActions actions={groupMenu(i)} title={headingOf(starts.label)}>
                      {/* No line at the column's end: the heading reads on across the pane beside it, which the
                          frozen column is over (a grouped table), so it isn't cut at the first column's width. */}
                      <html.div style={[styles.tableRow, styles.groupRow]}>
                        <html.span style={[styles.groupLabel, containerWidth > 0 && styles.groupLabelAcross(containerWidth - 32)]}>
                          {headingOf(starts.label)}
                          <html.span style={styles.groupCount}>{`${SPAN_GAP}${starts.count}`}</html.span>
                        </html.span>
                      </html.div>
                    </RowActions>
                  )}
                  <RowActions actions={actionsFor(row.id)} title={titleField ? titled(row, titleField) : undefined}>
                    <html.div
                      style={[
                        styles.tableRow,
                        styles.rowHeight(heightOf(row.id)),
                        styles.positioned,
                        styles.frozenEdge,
                        i === total - 1 && !newRowShown && styles.tableRowLast,
                        splitRow(row.id) && styles.rowLinesByCells,
                        tintOf(colorsOf(row).row),
                      ]}
                    >
                      {coords && rowNumberCell(row.id, rowNumber(sheet?.position, row.id, i))}
                      {frozenNames.map((name, idx) => renderBodyCell(row, name, idx, frozenNames.length))}
                      {rowLine(row, true)}
                    </html.div>
                  </RowActions>
                  {sel?.rowId === row.id && frozenNames.includes(sel.name) && !selBlock && !range && (
                    <html.div style={styles.rowGripAnchor}>
                      {rowGrip(row, cellStartIn(frozenNames, sel.name, !!coords), colWidth(sel.name))}
                      {columnGrip(sel.name, cellStartIn(frozenNames, sel.name, !!coords) + colWidth(sel.name), heightOf(row.id))}
                    </html.div>
                  )}
                  {newRowAfter(i) && newRowBand(true, { place: i, row })}
                </>
              ), "frozen")}
            />
            {newRowShown && !groupAdds && newRowBand(true)}
            {showTotals && (
              <html.div style={[styles.tableRow, styles.totalsRow, quietTotals && styles.totalsRowQuiet, !quietTotals && styles.frozenEdge, styles.tableRowLast]}>
                {coords && <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth), styles.rowNumberCorner]} />}
                {frozenNames.map((name, idx) => renderTotalCell(name, idx, frozenNames.length))}
              </html.div>
            )}
          </html.div>
        )}
        {/* Scrollable pane: everything past the primary field, plus the
            `+ Field` affordance. Renders inside HScroll which delivers a
            horizontal scrollbar on web and an RN ScrollView on native. */}
        <html.div style={edgeToEdge ? [styles.tablePaneFit, fills && styles.fitGrow] : [styles.tableScrollBeside, paneShare]}>
          <PaneScroll on={!edgeToEdge} scroll={paneScroll} snapTo={columnStarts}>
            <html.div
              style={[
                edgeToEdge ? [styles.tablePaneFit, fills && styles.fitGrow, fills && styles.paneLeast(restLeast)] : [styles.tableScrollPane, styles.paneLeast(restLeast)],
                byLines && styles.positioned,
              ]}
            >
              {columnLines(restNames, coords && !frozenOn ? numberWidth : 0, edgeToEdge && !fills ? 0 : addFieldW)}
              <html.div style={[styles.tableRow, styles.tableHeaderRow, edgeToEdge && styles.tableHeaderRound]}>
                {coords && !frozenOn && <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth), styles.rowNumberCorner]} />}
                {restNames.map((name, idx) =>
                  headerCell(name, idx, restNames.length),
                )}
                {headerAddCell}
              </html.div>
              {mergeLayer("rest")}
              <RowList
                items={places}
                keyOf={rowKeyOf}
                sizeOf={rowItemHeight}
                version={rowsVersion}
                raised={rowRaised}
                handle={paneRows}
                layout={layoutOf}
                placeholder={rowPlaceholder(restNames, coords && !frozenOn ? numberWidth : 0)}
                stampOf={rowStamp}
                drawKey={drawKey}
                onShown={onShown}
                render={(place) => drawn(place, ({ row, starts }, i) => (
                  <>
                    {starts && (
                      // The frozen pane labels the group; this pane's band
                      // matches its height so the rows stay in line.
                      <RowActions actions={groupMenu(i)} title={headingOf(starts.label)}>
                        <html.div style={[styles.tableRow, styles.groupRow, restRowWidth()]}>
                          {!frozenOn && (
                            <html.span style={styles.groupLabel}>
                              {headingOf(starts.label)}
                              <html.span style={styles.groupCount}>{`${SPAN_GAP}${starts.count}`}</html.span>
                            </html.span>
                          )}
                        </html.div>
                      </RowActions>
                    )}
                    <RowActions actions={actionsFor(row.id)} title={titleField ? titled(row, titleField) : undefined}>
                      <html.div
                        style={[
                          styles.tableRow,
                          styles.rowHeight(heightOf(row.id)),
                          styles.positioned,
                          restRowWidth(),
                          i === total - 1 && !newRowShown && styles.tableRowLast,
                          splitRow(row.id) && styles.rowLinesByCells,
                          tintOf(colorsOf(row).row),
                        ]}
                      >
                        {coords && !frozenOn && rowNumberCell(row.id, rowNumber(sheet?.position, row.id, i))}
                        {restNames.map((name, idx) =>
                          renderBodyCell(row, name, idx, restNames.length),
                        )}
                        {rowLine(row, !frozenOn)}
                      </html.div>
                    </RowActions>
                    {sel?.rowId === row.id && !frozenNames.includes(sel.name) && !selBlock && !range && (
                      <html.div style={styles.rowGripAnchor}>
                        {rowGrip(row, cellStartIn(restNames, sel.name, !!coords && !frozenOn), colWidth(sel.name))}
                        {columnGrip(sel.name, cellStartIn(restNames, sel.name, !!coords && !frozenOn) + colWidth(sel.name), heightOf(row.id))}
                      </html.div>
                    )}
                    {newRowAfter(i) && newRowBand(!frozenOn, { place: i, row })}
                  </>
                ), "rest")}
              />
              {newRowShown && !groupAdds && newRowBand(!frozenOn)}
              <html.div ref={tableEnd as never} />
              {showTotals && (
                <html.div style={[styles.tableRow, styles.totalsRow, quietTotals && styles.totalsRowQuiet, restRowWidth(), styles.tableRowLast]}>
                  {coords && !frozenOn && <html.div style={[styles.rowNumber, styles.rowNumberWide(numberWidth), styles.rowNumberCorner]} />}
                  {restNames.map((name, idx) => renderTotalCell(name, idx, restNames.length))}
                </html.div>
              )}
            </html.div>
          </PaneScroll>
        </html.div>
      </html.div>
    </html.div>
    </html.div>
    </GridKeys>
    </EdgeToEdge>
    {/* A table with no columns has no header to put the "+" on. */}
    {canAddField && fields.length === 0 && <html.div style={styles.addFieldBelow}>{addFieldButton(false)}</html.div>}
      {formulaCell && openFormulaField && (() => {
        const openRow = rowOf(formulaCell.rowId);
        if (!openRow) return null;
        const name = formulaCell.name;
        return (
          <FormulaCellPanel
            // A fresh draft for each cell opened — never another column's.
            key={`${formulaCell.rowId}\u0000${name}`}
            field={schema.fields.find((f) => f.name === name) ?? openFormulaField}
            row={openRow}
            fields={schema.fields}
            anchorRect={formulaCell.rect}
            renderValue={(fieldName, value) => (
              <CellValue
                field={fieldMap.get(fieldName)}
                value={value}
                relatedTables={relatedTables}
                lines={1}
                inPanel
              />
            )}
            onSave={schemaEditable ? (patch) => onUpdateField!(name, patch) : undefined}
            {...(ownFormula(cells, formulaCell.rowId, name, openRow) !== undefined ? { own: ownFormula(cells, formulaCell.rowId, name, openRow)! } : {})}
            onSaveRow={onSetCellFormula ? (expr) => onSetCellFormula(formulaCell.rowId, name, expr) : undefined}
            // Rows from an index are worked out a row at a time: a table that repeats its loops is held whole (D60).
            onSetIteration={indexed ? undefined : onSetIteration}
            // The cell under a click, named as a tap names it on iOS: its
            // coordinate in a sheet, else its column. Only a page has points.
            referenceAt={
              typeof document === "undefined"
                ? undefined
                : (x, y) => {
                    const under = document.elementsFromPoint(x, y);
                    for (const [key, node] of Object.entries(cellRefs.current)) {
                      if (!node || !under.some((el) => node === el || (node as Element).contains?.(el))) continue;
                      const [rowId, field] = key.split("\u0000") as [string, string];
                      return coords && grid ? (coordinateOf(field, rowId, grid) ?? field) : field;
                    }
                    return null;
                  }
            }
            onMoreOptions={
              schemaEditable
                ? async () => {
                    setFormulaCell(null);
                    const rect = await measureAnchor(headerButtonRefs.current[name]);
                    if (rect) setAnchorRect(rect);
                    setEditingFieldName(name);
                  }
                : undefined
            }
            onClose={() => setFormulaCell(null)}
            grid={grid ? { ...grid, here: formulaCell.rowId } : undefined}
            allRows={allRows}
            computeOptions={{ tables: relatedTables, self: tableKey }}
          />
        );
      })()}
      {totalsMenu && onUpdateView && (() => {
        const kinds = totalKindsFor(fieldMap.get(totalsMenu.name));
        const choose = (kind: ViewTotal | null) => chooseTotal(totalsMenu.name, kind);
        return (
          <Portal>
            <html.div style={styles.rowMenuBackdrop} onClick={() => setTotalsMenu(null)} />
            <html.div
              role="menu"
              style={[
                styles.rowMenu,
                styles.rowMenuAt(
                  !hasWindowSize() ? totalsMenu.y : Math.min(totalsMenu.y, window.innerHeight - 40 * (kinds.length + 1)),
                  !hasWindowSize() ? totalsMenu.x : Math.min(totalsMenu.x, window.innerWidth - 190),
                ),
              ]}
            >
              <html.button role="menuitem" style={styles.rowMenuItem} onClick={() => choose(null)}>
                None
              </html.button>
              {kinds.map((k) => (
                <html.button key={k} role="menuitem" style={styles.rowMenuItem} onClick={() => choose(k)}>
                  {TOTAL_NAMES[k]}
                </html.button>
              ))}
            </html.div>
          </Portal>
        );
      })()}
    </>
  );
}

/**
 * Keyboard focus for the views that show rows as cards: one card has a
 * ring, arrows move it (`move` says where), Enter opens the card's
 * page, and Escape, or focus leaving the view, drops it. `onAltKey`
 * takes Option/Alt+arrow first (moving a card), returning whether it did.
 */
function useCardKeys({
  move,
  firstId,
  onOpen,
  onAltKey,
}: {
  move: (id: string, key: string) => string;
  firstId: string | undefined;
  onOpen?: (id: string) => void;
  onAltKey?: (id: string, key: string) => boolean;
}) {
  const [focusId, setFocusId] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cardRefs = useRef<Record<string, any>>({});
  // The container can change (a board becomes a carousel on a phone), so
  // its focusout listener follows it: the browser's own event, as RSD's
  // blur doesn't say where focus went.
  const unbind = useRef<(() => void) | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const containerRef = (el: any) => {
    unbind.current?.();
    unbind.current = null;
    if (!el?.addEventListener) return;
    const onOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (!next || !el.contains(next)) setFocusId(null);
    };
    el.addEventListener("focusout", onOut);
    unbind.current = () => el.removeEventListener("focusout", onOut);
  };
  useEffect(() => {
    if (focusId) cardRefs.current[focusId]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [focusId]);
  const onKeyDown = (e: KeyEventLike) => {
    const tag = (e.target as { tagName?: string } | undefined)?.tagName;
    if (tag && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(tag)) return;
    if (!focusId) {
      if (firstId && /^(Arrow|Home$|End$)/.test(e.key)) {
        e.preventDefault?.();
        setFocusId(firstId);
      }
      return;
    }
    if (e.altKey && onAltKey?.(focusId, e.key)) {
      e.preventDefault?.();
      return;
    }
    if (e.key === "Enter") {
      if (onOpen) {
        e.preventDefault?.();
        onOpen(focusId);
      }
      return;
    }
    if (e.key === "Escape") {
      setFocusId(null);
      return;
    }
    if (/^(Arrow|Home$|End$)/.test(e.key)) {
      e.preventDefault?.();
      setFocusId(move(focusId, e.key));
    }
  };
  return {
    focusId,
    setFocusId,
    // Focusable on the web only, as the table is (its tabIndex says why).
    containerProps: { ref: containerRef, tabIndex: PLATFORM_OS === "web" ? (0 as const) : undefined, onKeyDown },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cardRef: (id: string) => (el: any) => {
      cardRefs.current[id] = el;
    },
  };
}

export function BoardView({
  view,
  cut,
  rows,
  schema,
  bodies,
  onUpdateRow,
  onMoveCard,
  onUpdateView,
  onOpenBody,
  onAddRow,
  allRows,
  relatedTables,
  onOpenRelation,
  onWidest,
  onDeleteRow,
  onAddToTable,
  onChangeAndAdd,
}: ViewProps) {
  const { RowActions } = usePlatformControls();
  /** A card's menu: its row's (cardActions). */
  const menuOf = (rowId: string) => cardActions(rowId, view, { bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onChangeAndAdd });
  const [adding, setAdding] = useState<Adding | null>(null);
  // From the bar, into the first column; the form asks which.
  useAskedOfView("add", () => addCard(board.keys[0]));
  const colorsOf = useRowColors(view, schema);
  const board = boardColumns(view, rows, schema);
  const groupField = board.field;
  const fields = cardFields(view, schema, groupField);
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);
  const haptics = useHaptics();
  // Where a dragged card would land, so it's felt only when that changes.
  const feltSpot = useRef<string | null>(null);
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [hoveredColumn, setHoveredColumn] = useState<string | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const canDrag = !!onUpdateRow;
  const {
    register: registerColumn,
    hitTest,
    remeasure: remeasureColumns,
    rectOf: columnRect,
  } = useDropTargets<string>();
  // Cards are drop targets too, so a card lands where it's dropped
  // within a column — before or after the card under the pointer —
  // not only at the end.
  const {
    register: registerCard,
    hitTest: hitTestCard,
    remeasure: remeasureCards,
    rectOf: cardRect,
  } = useDropTargets<string>();
  const [dropSlot, setDropSlot] = useState<{ id: string; after: boolean } | null>(null);

  // After a row's group field changes (card moved between columns),
  // the columns can resize / shift — refresh the rect cache so the
  // next drag's hit-test reflects the new layout. Same pattern as
  // ListView; see the comment there for the bug it fixes.
  useEffect(() => {
    remeasureColumns();
    remeasureCards();
  }, [rows, remeasureColumns, remeasureCards]);

  /** The card slot under the pointer, if it's in `column` and isn't the dragged card. */
  const slotAt = (x: number, y: number, column: string | null, dragged: string) => {
    if (!column || hitTestCard(x, y) === dragged) return null;
    const others = (board.groups[column] ?? []).flatMap((r) => {
      const at = r.id === dragged ? null : cardRect(r.id);
      return at ? [{ id: r.id, y: at.y, height: at.height }] : [];
    });
    return slotNear(others, y);
  };

  // The column at (x, y), or the one above or below it: a column can end
  // above the finger, and a card let go under its last card belongs at its end.
  const columnAt = (x: number, y: number) =>
    hitTest(x, y) ??
    columnKeys.find((key) => {
      const r = columnRect(key);
      return r !== null && x >= r.x && x <= r.x + r.width;
    }) ??
    null;
  const feelPlace = () => (haptics.place ?? haptics.step)?.();
  /** Show where a card held at (x, y) would land, felt when that changes. Returns the column it's over. */
  const markDrop = (x: number, y: number, dragged: string) => {
    const hit = columnAt(x, y);
    setHoveredColumn((prev) => (prev === hit ? prev : hit));
    const slot = slotAt(x, y, hit, dragged);
    if (hit !== null) {
      const spot = `${hit}\n${slot?.id ?? ""}\n${slot?.after ?? ""}`;
      if (feltSpot.current !== null && spot !== feltSpot.current) feelPlace();
      feltSpot.current = spot;
    }
    setDropSlot((prev) => (prev?.id === slot?.id && prev?.after === slot?.after ? prev : slot));
    return hit;
  };

  /** The whole view's row order with `dragged` moved into `column` at `slot`. */
  const orderAfterDropHere = (dragged: string, column: string, slot: { id: string; after: boolean } | null) =>
    orderAfterDrop(rows, board, dragged, column, slot);

  // Phone-shaped viewport → column carousel: each column is sized to
  // ~84% of the viewport so the next one peeks at the right edge, and
  // dragging a card requires a long-press so casual horizontal swipes
  // navigate columns instead of starting a drag. Above the breakpoint
  // we fall back to free horizontal scroll with the default 240-280pt
  // columns and immediate drag activation (desktop / wide tablet).
  const compactSide = useCompactSide();
  const isTouchViewport = useCompactViewport(TOUCH_VIEWPORT_MAX);
  const windowWidth = useViewportWidth();
  // A card held at the screen's edge while it's dragged pages the carousel
  // that way, and again while it stays there: only the column on screen and
  // a sliver of the next can be reached otherwise, and a card let go over
  // that sliver went into a column out of sight, as if lost.
  const carousel = useRef<CarouselPager | null>(null);
  // The page the board is drawn in (a document's embed frame, or the app's
  // page), scrolled so the column a page turns to has its cards in view.
  const pageScroll = useContext(PageScrollContext);
  // The finger and the card, as the last move left them, for what's under it once a page has turned.
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const draggedRef = useRef<string | null>(null);
  draggedRef.current = draggedRowId;
  lastPointer.current = pointerPos;
  const edgePaging = useRef<{ direction: -1 | 0 | 1; timer: ReturnType<typeof setTimeout> | null }>({ direction: 0, timer: null });
  const stopEdgePaging = () => {
    if (edgePaging.current.timer) clearTimeout(edgePaging.current.timer);
    edgePaging.current = { direction: 0, timer: null };
  };
  useEffect(() => stopEdgePaging, []);
  // A card held near the page's top or bottom scrolls it, so a place in a
  // column longer than the screen can be reached though the page is held.
  const edgeScroll = useRef<{ direction: -1 | 0 | 1; timer: ReturnType<typeof setInterval> | null }>({ direction: 0, timer: null });
  const stopEdgeScroll = () => {
    if (edgeScroll.current.timer) clearInterval(edgeScroll.current.timer);
    edgeScroll.current = { direction: 0, timer: null };
  };
  useEffect(() => stopEdgeScroll, []);
  const scrollAtEdge = (y: number) => {
    if (!pageScroll || !isTouchViewport || PLATFORM_OS === "web") return;
    const { offset, height } = pageScroll.now();
    const top = pageScroll.windowTop() + offset;
    const direction = y > top + height - PAGE_EDGE_BOTTOM ? 1 : y < top + PAGE_EDGE_TOP ? -1 : 0;
    if (direction === edgeScroll.current.direction) return;
    stopEdgeScroll();
    if (direction === 0) return;
    let ticks = 0;
    const timer = setInterval(() => {
      pageScroll.scrollBy(direction * PAGE_EDGE_STEP);
      if (++ticks % PAGE_EDGE_MEASURE_EVERY !== 0) return;
      // Where the cards are now, then what's under the finger.
      remeasureColumns();
      remeasureCards();
      setTimeout(() => {
        const at = lastPointer.current;
        const dragged = draggedRef.current;
        if (at && dragged) markDrop(at.x, at.y, dragged);
      }, CAROUSEL_MEASURED_MS);
    }, 16);
    edgeScroll.current = { direction, timer };
  };
  /**
   * A page turned to a column shorter than the one it left, with the page
   * scrolled down, showed an empty column: its cards were above what's on
   * screen, and a card let go there went somewhere out of sight. Scroll up
   * until its last card (or, empty, its top) is in view. True when it scrolled.
   */
  const bringColumnIntoView = (column: string, dragged: string): boolean => {
    if (!pageScroll) return false;
    const cards = (board.groups[column] ?? []).filter((r) => r.id !== dragged);
    const last = cards[cards.length - 1];
    const lastRect = last ? cardRect(last.id) : null;
    const columnTop = columnRect(column)?.y ?? null;
    const bottom = lastRect ? lastRect.y + lastRect.height : columnTop !== null ? columnTop + CAROUSEL_EMPTY_COLUMN_SHOWN : null;
    if (bottom === null) return false;
    const { offset, height } = pageScroll.now();
    const visibleTop = pageScroll.windowTop() + offset;
    if (bottom >= visibleTop + CAROUSEL_IN_VIEW) return false;
    // Its last card a third of the way down what's on screen.
    pageScroll.scrollBy(bottom - visibleTop - height / 3);
    return true;
  };
  const pageAtEdge = (x: number) => {
    if (!isTouchViewport || PLATFORM_OS === "web") return;
    const direction = x > windowWidth - CAROUSEL_EDGE ? 1 : x < CAROUSEL_EDGE ? -1 : 0;
    if (direction === edgePaging.current.direction) return;
    stopEdgePaging();
    if (direction === 0) return;
    edgePaging.current.direction = direction;
    const after = (ms: number) => {
      edgePaging.current.timer = setTimeout(() => {
        carousel.current?.page(direction);
        // Where the columns and cards are once the page has turned, for the
        // drop; then what's under the finger, which may not have moved: the
        // column it's over and the gap between cards, outlined as a move shows them.
        setTimeout(() => {
          remeasureColumns();
          remeasureCards();
          setTimeout(() => {
            const at = lastPointer.current;
            const dragged = draggedRef.current;
            if (!at || !dragged) return;
            const hit = markDrop(at.x, at.y, dragged);
            if (hit && bringColumnIntoView(hit, dragged)) {
              // Scrolled: where everything is now, and what's under the finger.
              setTimeout(() => {
                remeasureColumns();
                remeasureCards();
                setTimeout(() => {
                  const now = lastPointer.current;
                  if (!now || !draggedRef.current) return;
                  markDrop(now.x, now.y, draggedRef.current);
                }, CAROUSEL_MEASURED_MS);
              }, CAROUSEL_SETTLE_MS);
            }
          }, CAROUSEL_MEASURED_MS);
        }, CAROUSEL_SETTLE_MS);
        after(CAROUSEL_PAGE_AGAIN_MS);
      }, ms);
    };
    after(CAROUSEL_PAGE_FIRST_MS);
  };
  // On a Mac, a card held near the edge of what's showing scrolls the page or
  // the columns, as the web's board does (edgeSpeed).
  const boardScroller = useRef<{
    scrollTo(to: { x: number; animated: boolean }): void;
    measure(done: (x: number, y: number, width: number, height: number, pageX: number) => void): void;
  } | null>(null);
  const boardAt = useRef({ x: 0, left: 0, width: 0, content: 0 });
  const edgeHold = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopEdgeHold = () => {
    if (edgeHold.current) clearInterval(edgeHold.current);
    edgeHold.current = null;
  };
  useEffect(() => stopEdgeHold, []);
  const startEdgeHold = () => {
    if (PLATFORM_OS !== "macos" || isTouchViewport || edgeHold.current) return;
    const frame = boardAt.current;
    boardScroller.current?.measure((_x, _y, width, _height, pageX) => {
      frame.left = pageX;
      frame.width = width;
    });
    let ticks = 0;
    edgeHold.current = setInterval(() => {
      const at = lastPointer.current;
      const dragged = draggedRef.current;
      if (!at || !dragged) return;
      if (pageScroll) {
        const { offset, height, inset = 0 } = pageScroll.now();
        const top = pageScroll.windowTop() + offset;
        const dy = (edgeSpeed(at.y, top + inset, top + height) * EDGE_HOLD_MS) / 1000;
        if (dy !== 0) pageScroll.scrollBy(dy);
      }
      const dx = (edgeSpeed(at.x, frame.left, frame.left + frame.width) * EDGE_HOLD_MS) / 1000;
      const x = Math.min(Math.max(0, frame.content - frame.width), Math.max(0, frame.x + dx));
      if (x !== frame.x) {
        frame.x = x;
        boardScroller.current?.scrollTo({ x, animated: false });
      }
      if (++ticks % EDGE_HOLD_MEASURE_EVERY !== 0) return;
      remeasureColumns();
      remeasureCards();
      setTimeout(() => {
        const now = lastPointer.current;
        if (now && draggedRef.current) markDrop(now.x, now.y, draggedRef.current);
      }, EDGE_HOLD_MS);
    }, EDGE_HOLD_MS);
  };
  const boardScrollProps = {
    ref: boardScroller,
    scrollEventThrottle: 16,
    onScroll: (e: { nativeEvent: { contentOffset: { x: number }; contentSize: { width: number } } }) => {
      boardAt.current.x = e.nativeEvent.contentOffset.x;
      boardAt.current.content = e.nativeEvent.contentSize.width;
    },
    onContentSizeChange: (width: number) => {
      boardAt.current.content = width;
    },
    // HScroll spreads these onto its ScrollView, ref included (its type leaves the ref out).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;

  // Carousel column width: the screen's shorter side (as the layout is
  // chosen, so a turned phone keeps its columns' width and shows more of
  // them, rather than one column as wide as the screen) minus 16pt side
  // padding and a ~52pt peek of the next column on the right.
  const carouselColumnWidth = Math.max(240, compactSide - 16 - 52);
  // Snap interval: column width + the gap between columns (`styles.board.gap`).
  const carouselSnapInterval = carouselColumnWidth + 12;
  const dragLongPressMs = isTouchViewport ? TOUCH_DRAG_LONGPRESS_MS : undefined;

  // Render rows as-is — the dragged card stays in its source column
  // with a "lifted" visual style; only `hoveredColumn` highlights the
  // destination. Mutating displayRows to physically move the dragged
  // card during a drag caused it to obscure subsequent hit-tests on
  // macOS (the moving card sat under the cursor and intercepted every
  // hover detection). Commit on release uses the cursor's final coords
  // via the release-position hit-test in onDragEnd.
  // Every choice is a column, even an empty one, so a card can be
  // dropped into it (boardColumns).
  const groups = board.groups;
  const columnKeys = board.keys;

  // A phone's page foot adds to the column it shows, while that column's own "+ New card" is further down.
  const [footColumn, setFootColumn] = useState(0);
  const footKey = columnKeys[Math.min(footColumn, columnKeys.length - 1)];
  const canAddCard = !!onAddRow && !schema.fields.find((f) => f.name === groupField)?.computed;
  const addCard = (key: string | undefined) => {
    const value = key === undefined ? undefined : columnValue(key);
    setAdding({ title: "New Card", initial: value === null || value === undefined ? {} : { [groupField]: value } });
  };
  const columnEnd = usePinnedAdd(
    canAddCard && isTouchViewport && footKey !== undefined
      ? { labelAt: () => `New card in ${groupLabel(footKey, groupField, schema)}`, add: () => addCard(footKey), away: draggedRowId !== null, settles: false }
      : null,
    footKey,
  );

  // The cards drawn in a column: all of them, or its first few when the board is cut (`cut`).
  const drawnIn = (key: string): Row[] => {
    const members = groups[key] ?? [];
    return cut === undefined ? members : members.slice(0, cut);
  };
  const cardColumns = columnKeys.map((k) => drawnIn(k).map((r) => r.id));
  const cards = useCardKeys({
    move: (id, key) => moveInColumns(cardColumns, id, key),
    firstId: cardColumns.find((col) => col.length > 0)?.[0],
    onOpen: onOpenBody,
    // Option/Alt+←→ moves the card to the next column, Option/Alt+↑↓
    // within its column: what dragging does, from the keyboard.
    onAltKey: (id, key) => {
      if (!onUpdateRow || !/^Arrow/.test(key) || (!onUpdateView && (key === "ArrowUp" || key === "ArrowDown"))) return false;
      const moved = boardCardMove(cardColumns, columnKeys, id, key);
      if (moved?.kind === "column") onUpdateRow(id, groupField, columnValue(moved.column));
      if (moved?.kind === "swap") onUpdateView?.({ order: orderSwapped(rows, id, moved.with) });
      return true;
    },
  });

  // One ref for each card, kept between renders. A new one each render made
  // React detach the old, which dropped the card's measured place until it was
  // measured again, so a drop right after a move missed it and went to the column's end.
  const cardRefNow = useRef({ cardRef: cards.cardRef, canDrag });
  cardRefNow.current = { cardRef: cards.cardRef, canDrag };
  const cardRefs = useRef(new Map<string, (el: unknown) => void>());
  const cardRefOf = (id: string) => {
    let ref = cardRefs.current.get(id);
    if (!ref) {
      ref = (el: unknown) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cardRefNow.current.cardRef(id)(el as any);
        if (cardRefNow.current.canDrag) registerCard(id).ref(el);
      };
      cardRefs.current.set(id, ref);
    }
    return ref;
  };

  // With no column to add to (nothing to group by yet), the board itself offers the first card.
  const columnsContent = columnKeys.length === 0 && canAddCard ? <AddEntry label="+ New card" onPress={() => addCard(undefined)} /> : columnKeys.map((key) => {
    const groupRows = groups[key] ?? [];
    const dropReg = canDrag ? registerColumn(key) : undefined;
    return (
      <html.div
        key={key}
        ref={dropReg?.ref}
        style={[
          styles.boardColumn,
          isTouchViewport && styles.boardColumnCarouselWidth(carouselColumnWidth),
          hoveredColumn === key && draggedRowId !== null && styles.boardColumnDropTarget,
        ]}
      >
        <html.div style={styles.boardColumnHeader}>
          <BoardColumnTitle field={schema.fields.find((f) => f.name === groupField)} value={key} />
          <html.span style={styles.boardCount}>{groupRows.length}</html.span>
        </html.div>
        {drawnIn(key).map((row) => (
          <DragHandle
            key={row.id}
            longPressMs={dragLongPressMs}
            onDragStart={
              canDrag
                ? (e: DragEvent) => {
                    feelPlace();
                    feltSpot.current = null;
                    setDraggedRowId(row.id);
                    setHoveredColumn(key);
                    setPointerPos({ x: e.pageX, y: e.pageY });
                    remeasureColumns();
                    remeasureCards();
                    startEdgeHold();
                  }
                : undefined
            }
            onDragMove={
              canDrag
                ? (e: DragEvent) => {
                    setPointerPos({ x: e.pageX, y: e.pageY });
                    pageAtEdge(e.pageX);
                    scrollAtEdge(e.pageY);
                    markDrop(e.pageX, e.pageY, row.id);
                  }
                : undefined
            }
            onDragEnd={
              canDrag
                ? (e: DragEvent) => {
                    stopEdgePaging();
                    stopEdgeScroll();
                    stopEdgeHold();
                    const target = columnAt(e.pageX, e.pageY);
                    // Let go over itself, the card goes back where it was: a long
                    // press that didn't move (it starts a drag on a phone) moved
                    // it to the end of its column, as a drop on no card does.
                    const backWhereItWas = hitTestCard(e.pageX, e.pageY) === row.id;
                    if (target && onUpdateRow && !backWhereItWas) {
                      // Felt, and an edit, only if it's somewhere new: a drop in the gap it came from isn't.
                      const here = (groups[target] ?? []).map((r) => r.id);
                      const order = onUpdateView ? orderAfterDropHere(row.id, target, slotAt(e.pageX, e.pageY, target, row.id)) : null;
                      const isNew = columnOf(row, groupField) !== target || (order !== null && order.filter((id) => here.includes(id)).join("\n") !== here.join("\n"));
                      if (isNew) feelPlace();
                      // The card slides into its place and the columns to their heights.
                      animateNextLayout();
                      const source = rows.find((r) => r.id === row.id);
                      const to = source && source[groupField] !== target ? { field: groupField, value: columnValue(target) } : null;
                      // Where in the column: saved as the view's manual
                      // order, as the list does (SPEC section 4, `order`).
                      if (isNew && order && onMoveCard) onMoveCard(row.id, to, order);
                      else if (isNew) {
                        if (to) onUpdateRow(row.id, to.field, to.value);
                        if (order) onUpdateView?.({ order });
                      }
                    }
                    setDraggedRowId(null);
                    setHoveredColumn(null);
                    setPointerPos(null);
                    setDropSlot(null);
                  }
                : undefined
            }
          >
            <RowActions actions={menuOf(row.id)} title={fields[0] ? titled(row, fields[0]) : undefined}>
              <html.div
                ref={cardRefOf(row.id)}
                onClick={() => {
                  cards.setFocusId(row.id);
                  onOpenBody?.(row.id);
                }}
                style={[
                  styles.boardCardWrapper,
                  canDrag && styles.draggableHandle,
                  cards.focusId === row.id && styles.cardFocused,
                  draggedRowId === row.id && styles.cardDragging,
                  dropSlot?.id === row.id && (dropSlot.after ? styles.dropAfter : styles.dropBefore),
                ]}
              >
                <Card
                  tint={colorsOf(row).row}
                  row={row}
                  fields={fields}
                  fieldMap={fieldMap}
                  relatedTables={relatedTables}
                  onOpenRelation={onOpenRelation}
                  hasBody={!!bodies?.[row.id]}
                />
              </html.div>
            </RowActions>
          </DragHandle>
        ))}
        {groupRows.length > drawnIn(key).length ? (
          <html.span style={styles.boardMore}>{`+${groupRows.length - drawnIn(key).length} more`}</html.span>
        ) : null}
        {canAddCard ? <AddEntry label="+ New card" onPress={() => addCard(key)} /> : null}
        {key === footKey ? <html.div key="end" ref={columnEnd as never} /> : null}
      </html.div>
    );
  });

  const ghost =
    draggedRowId &&
    (() => {
      const row = rows.find((r) => r.id === draggedRowId);
      if (!row) return null;
      return (
        <DragGhost pointerPos={pointerPos} longPressMs={dragLongPressMs}>
          <Card row={row} fields={fields} fieldMap={fieldMap} relatedTables={relatedTables} hasBody={!!bodies?.[row.id]} tint={colorsOf(row).row} />
        </DragGhost>
      );
    })();

  // As wide as its columns, side by side: what sits with it (an embed's
  // caption line) ends where it does. A phone's carousel takes the width.
  const boardWidest = isTouchViewport ? null : board.keys.length * BOARD_COLUMN_WIDTH + Math.max(0, board.keys.length - 1) * BOARD_GAP;
  useEffect(() => {
    onWidest?.(boardWidest);
  }, [onWidest, boardWidest]);

  // Phone: snap-paging carousel — one column dominates the viewport,
  // peek of next at the right edge, swipe horizontally to advance.
  // Above the touch breakpoint: keep the free-scrolling multi-column
  // layout from the original desktop design.
  // Either way the columns run to the page's edges as they scroll (Bleed),
  // starting and ending in line with the page (GutterSpacer).
  if (isTouchViewport) {
    // Each column is a snap point of its own, so the carousel pages one
    // column at a time and rests wherever it's swiped to.
    return (
      <>
        <html.div {...cards.containerProps}>
          <Bleed>
            <SnapHScroll snapInterval={carouselSnapInterval} gap={BOARD_GAP} pager={carousel} onStep={setFootColumn}>
              {columnsContent}
            </SnapHScroll>
          </Bleed>
        </html.div>
        {ghost}
        {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
      </>
    );
  }
  return (
    <>
      <Bleed>
        {/* The web's board scrolls itself (overflowX); React Native's needs a scroller. */}
        <BoardScroll snapTo={columnKeys.map((_, i) => i * (BOARD_COLUMN_WIDTH + BOARD_GAP))} scrollProps={boardScrollProps}>
          <html.div {...cards.containerProps} style={styles.board}>
            <GutterSpacer gap={BOARD_GAP} />
            {columnsContent}
            <GutterSpacer gap={BOARD_GAP} />
          </html.div>
        </BoardScroll>
      </Bleed>
      {ghost}
        {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </>
  );
}


/**
 * Asks for the system's layout animation as it's drawn, when `pending` says
 * so: drawn after what's to ease, so the update the easing goes to is theirs.
 */
function EaseNextUpdate({ pending }: { pending: { current: boolean } }): null {
  if (pending.current) {
    pending.current = false;
    animateNextLayout();
  }
  return null;
}


/** The width the last gallery was measured at: a new one starts there until it is measured itself. */
let lastGalleryWidth = 0;

/** Plain text longer than this is a sentence, and takes a line of its own on a card. */
const GALLERY_INLINE_CHARS = 28;

/** The site a picture's address would fetch from, for asking about it. */
function webHost(url: string): string {
  const m = /^https?:\/\/(?:[^@/?#]*@)?([^/:?#]+)/i.exec(url.trim());
  return m?.[1]?.toLowerCase() ?? url;
}

/** Rows of gallery cards drawn in the first frame: a screenful, and a little more. */
const GALLERY_FIRST_ROWS = 4;
/** And at most this many more rows of them in a frame. */
const GALLERY_MOST_ROWS = 16;

/**
 * A gallery card's attached picture. It asks for the file itself, so on a
 * phone only cards near the screen do (NearPage): an app may have to fetch
 * or unpack each one. On its way, its place is kept; not found, or not an
 * image after all, its name says which file it was.
 */
function AttachedPicture({ name }: { name: string }) {
  const url = useAttachmentUrl()(name);
  const [failed, setFailed] = useState<string | null>(null);
  if (url && url !== failed) {
    return <AttachmentImage src={url} name={name} fit="cover" style={styles.galleryPicture} onError={() => setFailed(url)} />;
  }
  return <html.div style={styles.galleryNoPicture}>{url === null ? null : <html.span dir="auto">{name}</html.span>}</html.div>;
}

export function GalleryView({
  view,
  cut,
  rows,
  schema,
  bodies,
  onOpenBody,
  onEditRow,
  onAddRow,
  allRows,
  relatedTables,
  onOpenRelation,
  onAttachFile,
  remoteImages,
  onDeleteRow,
  onUpdateView,
  onAddToTable,
  onChangeAndAdd,
}: ViewProps) {
  const { RowActions } = usePlatformControls();
  /** A card's menu: its row's (cardActions). */
  const menuOf = (rowId: string) => cardActions(rowId, view, { bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onChangeAndAdd });
  const [adding, setAdding] = useState<Adding | null>(null);
  useAskedOfView("add", () => setAdding({ title: "New", initial: {} }));
  const end = usePinnedAdd(onAddRow ? { labelAt: () => "New", add: () => setAdding({ title: "New", initial: {} }), away: false, settles: false } : null);
  const colorsOf = useRowColors(view, schema);
  const galleryField = view.gallery_field;
  // A picture on the web, asked for as the card's: drawn again once the reader has said yes.
  const [, setAsked] = useState(0);
  // Pictures that couldn't be fetched or read (a site gone, a file that isn't an image):
  // their places say so, rather than standing empty.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const failedPicture = (src: string) => setFailed((f) => (f.has(src) ? f : new Set(f).add(src)));
  // Every picture on the web the gallery's cards lead with: what its Web Images sheet counts.
  const webPictures = galleryField
    ? rows.flatMap((r) => {
        const v = r[galleryField];
        return typeof v === "string" && /^https?:\/\//i.test(v.trim()) ? [v.trim()] : [];
      })
    : [];
  // Each card's picture place, measured to point the question at it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const picturePlaces = useRef<Record<string, any>>({});
  const fields = cardFields(view, schema, galleryField);
  const [titleField, ...metaFields] = fields;
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);

  // As many cards to a row as fit (galleryLayout), each a share of the
  // row's width (a percentage, which the layout resolves), all in one
  // wrapping container. A window being resized, or a sidebar opening, is
  // followed by the layout alone: the cards are drawn again only when the
  // number in a row changes, and then they ease to their new places. The
  // container reaches half a gap past each side, so every card can have
  // half a gap either side of it. Until it's measured, the last gallery's
  // width is used, so it doesn't open one card to a row.
  const perRowOf = (w: number) => galleryLayout(w - GALLERY_GAP).perRow;
  // When the number in a row changes, the cards ease to their new places:
  // the system's layout animation, which eases whatever update comes next.
  // The cards take a while to draw again (a tenth of a second for a hundred),
  // and an update that lands in that time (a window being resized, another
  // part of it drawn) would take the easing, the cards then jumping. So it's
  // asked for as the cards' drawing ends (EaseNextUpdate, drawn after them),
  // just before their own update.
  const easeNext = useRef(false);
  const { measureProps, width: measured } = useContainerWidth(
    (from, to) => perRowOf(from) === perRowOf(to),
    (from, to) => {
      if (from <= 0 || perRowOf(from) === perRowOf(to)) return;
      easeNext.current = true;
    },
  );
  if (measured > 0) lastGalleryWidth = measured;
  const containerWidth = measured || lastGalleryWidth;
  const cardsPerRow = perRowOf(containerWidth);

  // Cut (`cut`), only the first cards are drawn.
  const all = cut === undefined ? rows : rows.slice(0, cut);
  // The first screen of cards in the first frame, and as many again each frame after it: a gallery of a
  // hundred pictures shows at once rather than after every card is made (workspace#1280). Doubling, as every
  // card already there is drawn again with each frame: a few rows at a time took a hundred cards seconds.
  // But never more than GALLERY_MOST_ROWS more, so a phone lets go of the far ones (NearCard) as they come.
  const firstScreen = Math.max(1, cardsPerRow) * GALLERY_FIRST_ROWS;
  const [shown, setShown] = useState(firstScreen);
  useEffect(() => {
    if (shown >= all.length) return;
    const next = requestAnimationFrame(() => setShown((n) => n + Math.min(n, Math.max(1, cardsPerRow) * GALLERY_MOST_ROWS)));
    return () => cancelAnimationFrame(next);
  }, [shown, all.length, cardsPerRow]);
  const drawn = shown >= all.length ? all : all.slice(0, shown);
  const ids = all.map((r) => r.id);
  const cards = useCardKeys({
    move: (id, key) => moveInGrid(ids, cardsPerRow, id, key),
    firstId: ids[0],
    onOpen: onOpenBody,
  });
  return (
    <>
    <html.div
      {...measureProps}
      {...cards.containerProps}
      // Both want the element: the width measure and the keyboard.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={(el: any) => {
        cards.containerProps.ref(el);
        measureProps.ref?.(el);
      }}
      style={[styles.gallery, containerWidth === 0 && styles.unmeasured]}
    >
      {drawn.map((row) => {
        const excerpt = bodyExcerpt(bodies?.[row.id], titleField ? titled(row, titleField) : undefined);
        const hasBody = !!bodies?.[row.id];
        // The lead field's picture: an attached image whose file is found.
        const lead = galleryField ? row[galleryField] : undefined;
        const pictureName = typeof lead === "string" ? lead : "";
        // A gallery led by a file field: every card keeps a place for its picture.
        const pictureField = galleryField && fieldMap.get(galleryField)?.attachment ? galleryField : undefined;
        // Or a picture on the web: the lead field holds its address. It's fetched only from a site
        // the reader has agreed to (`remoteImages`): fetching tells that site who looked, and when.
        const webPicture = !pictureField && galleryField && /^https?:\/\//i.test(pictureName.trim()) ? pictureName.trim() : undefined;
        const webAllowed = !!webPicture && !!remoteImages?.mayLoad(webPicture);
        // An attached image is asked for by its place (AttachedPicture), once that's near the screen.
        const attached = !!pictureField && isImageFile(pictureName, PLATFORM_OS);
        const wanted = webAllowed ? webPicture : undefined;
        const picture = wanted && !failed.has(wanted) ? wanted : undefined;
        const leadPicture = attached ? (
          <AttachedPicture name={pictureName} />
        ) : picture ? (
          <AttachmentImage src={picture} name={pictureName} fit="cover" style={styles.galleryPicture} onError={() => failedPicture(picture)} />
        ) : null;
        return (
          <html.div key={row.id} style={[styles.galleryShare, styles.galleryShareOf(`${100 / cardsPerRow}%`)]}>
          <NearCard>
          {() => (
          <RowActions fill actions={menuOf(row.id)} title={titleField ? titled(row, titleField) : undefined}>
            <html.div
              ref={cards.cardRef(row.id)}
              onClick={() => {
                cards.setFocusId(row.id);
                onEditRow?.(row.id);
              }}
              style={[
                styles.galleryCardLook,
                tintOf(colorsOf(row).row),
                cards.focusId === row.id && styles.cardFocused,
              ]}
            >
              {leadPicture ? (
                // The picture fills the card's head. Where files can be attached it opens as the cell's does.
                onAttachFile && galleryField ? (
                  <html.button aria-label={`Open ${pictureName}`} style={styles.galleryPictureButton} onClick={() => onAttachFile(row.id, galleryField, pictureName)}>
                    <NearPage aspectRatio={16 / 9}>{leadPicture}</NearPage>
                  </html.button>
                ) : (
                  <NearPage aspectRatio={16 / 9}>{leadPicture}</NearPage>
                )
              ) : wanted ? (
                // Asked for and not drawn: the site is gone, or what came back isn't a picture.
                <html.div role="img" aria-label="Picture unavailable" style={[styles.galleryNoPicture, styles.galleryWebPicture]}>
                  <html.div style={styles.galleryUnavailable}>
                    <PictureMark />
                    <html.span style={styles.galleryUnavailableText}>Picture Unavailable</html.span>
                  </html.div>
                </html.div>
              ) : webPicture ? (
                // A picture on the web not yet allowed: its place kept, and a way to ask. Never its address as text.
                remoteImages?.ask ? (
                  <html.button
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    ref={(el: any) => {
                      picturePlaces.current[row.id] = el;
                    }}
                    aria-label={`Load picture from ${webHost(webPicture)}`}
                    style={[styles.galleryNoPicture, styles.galleryAddPicture, styles.galleryWebPicture]}
                    onClick={async () => {
                      const at = (await measureAnchor(picturePlaces.current[row.id])) ?? undefined;
                      const yes = await remoteImages.ask!(webPicture, at, webPictures);
                      if (yes) setAsked((n) => n + 1);
                    }}
                  >
                    {/* As a document's web image waits: a chip saying what a tap does, and where from. */}
                    {/* A row (div), not text (span): inside text the icon's gap and centring are ignored. */}
                    <html.div style={styles.galleryLoadChip}>
                      <PictureMark />
                      <html.span dir="auto" style={styles.galleryLoadChipText}>{`Load ${titleField ? titled(row, titleField) : "picture"}`}</html.span>
                    </html.div>
                  </html.button>
                ) : (
                  <html.div style={styles.galleryNoPicture} />
                )
              ) : pictureField ? (
                // No picture to draw: its place kept, holding the file's name when it isn't an image
                // (or isn't found), or, empty where files can be attached, a way to add one.
                onAttachFile ? (
                  <html.button
                    style={[styles.galleryNoPicture, styles.galleryAddPicture]}
                    onClick={() => onAttachFile(row.id, pictureField, pictureName || undefined)}
                  >
                    {pictureName ? <html.span dir="auto">{pictureName}</html.span> : "+ Add picture"}
                  </html.button>
                ) : (
                  <html.div style={styles.galleryNoPicture}>{pictureName ? <html.span dir="auto">{pictureName}</html.span> : null}</html.div>
                )
              ) : null}
              <html.div style={styles.galleryBody}>
                {galleryField && !pictureField && !webPicture ? <html.span dir="auto" style={styles.galleryCardHero}>{formatValue(row[galleryField])}</html.span> : null}
                {/* The first field is the card's heading; the rest sit under it on a quiet line, each as its cell shows it. */}
                {titleField ? <html.span dir="auto" style={styles.galleryTitle}>{titled(row, titleField)}</html.span> : null}
                {(() => {
                  // Short values share a line, a dot between each; a sentence (a long piece of
                  // plain text) takes a line of its own, with no dot to lead it. Empty ones are left out.
                  const filled = metaFields.filter((name) => row[name] !== undefined && row[name] !== null && row[name] !== "");
                  const isSentence = (name: string) => {
                    const v = row[name];
                    return typeof v === "string" && !fieldMap.get(name)?.format && v.length > GALLERY_INLINE_CHARS;
                  };
                  const inline = filled.filter((name) => !isSentence(name));
                  const own = filled.filter(isSentence);
                  const value = (name: string) => (
                    <html.div style={styles.galleryMetaValue}>
                      <CellValue field={fieldMap.get(name)} value={row[name]} relatedTables={relatedTables} onOpenRelation={onOpenRelation} inColumn />
                    </html.div>
                  );
                  return (
                    <>
                      {inline.length > 0 ? (
                        <html.div style={styles.galleryMeta}>
                          {inline.map((name, i) => (
                            <html.div key={name} style={styles.galleryMetaItem}>
                              {i > 0 ? <html.span style={styles.galleryMetaDot}>·</html.span> : null}
                              {value(name)}
                            </html.div>
                          ))}
                        </html.div>
                      ) : null}
                      {own.map((name) => (
                        <Fragment key={name}>{value(name)}</Fragment>
                      ))}
                    </>
                  );
                })()}
                {excerpt && (
                  hasBody && onOpenBody ? (
                    <html.button
                      onClick={() => onOpenBody(row.id)}
                      style={[styles.bodyExcerpt, styles.bodyExcerptButton]}
                    >
                      {excerpt}
                    </html.button>
                  ) : (
                    <html.span style={styles.bodyExcerpt}>{excerpt}</html.span>
                  )
                )}
              </html.div>
            </html.div>
          </RowActions>
          )}
          </NearCard>
          </html.div>
        );
      })}
      {onAddRow && drawn.length === all.length ? (
        <html.div style={[styles.galleryShare, styles.galleryShareOf(`${100 / cardsPerRow}%`)]}>
          <AddEntry card label="+ New" onPress={() => setAdding({ title: "New", initial: {} })} />
        </html.div>
      ) : null}
      <EaseNextUpdate pending={easeNext} />
    </html.div>
    <html.div ref={end as never} />
    {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

export function ListView({
  view,
  cut,
  rows,
  schema,
  bodies,
  onOpenBody,
  onAddRow,
  allRows,
  onUpdateView,
  relatedTables,
  onOpenRelation,
  onDeleteRow,
  onAddToTable,
  onChangeAndAdd,
}: ViewProps) {
  const { RowActions } = usePlatformControls();
  /** A card's menu: its row's (cardActions). */
  const menuOf = (rowId: string) => cardActions(rowId, view, { bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onChangeAndAdd });
  const [adding, setAdding] = useState<Adding | null>(null);
  useAskedOfView("add", () => setAdding({ title: "New", initial: {} }));
  const end = usePinnedAdd(onAddRow ? { labelAt: () => "New", add: () => setAdding({ title: "New", initial: {} }), away: false, settles: false } : null);
  const colorsOf = useRowColors(view, schema);
  const fields = visibleFields(view, schema);
  const titleField = fields[0] ?? schema.fields[0]?.name;
  const secondaryFields = fields.slice(1);
  const fieldMap = fieldsByName(schema);
  const titled = useRowTitles(fieldMap, relatedTables);
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  // Just track which row the cursor is over — no reorder preview.
  // Rendering rows in their original order keeps the drop targets
  // stationary so hit-tests stay consistent throughout the drag.
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const canDrag = !!onUpdateView;
  const touchViewport = useCompactViewport(TOUCH_VIEWPORT_MAX);
  const dragLongPressMs = touchViewport ? TOUCH_DRAG_LONGPRESS_MS : undefined;
  const {
    register: registerRow,
    hitTest,
    remeasure: remeasureRows,
  } = useDropTargets<string>();

  // After a reorder, rows shift to new screen positions but the same
  // React elements are reused (keyed by row.id). Refs don't re-fire,
  // so the rect cache holds the previous-frame positions — a tap on
  // a just-moved row hit-tests against the row that's NOW where it
  // used to be, committing another one-slot reorder. Trigger an
  // explicit remeasure whenever the `rows` array identity changes.
  useEffect(() => {
    remeasureRows();
  }, [rows, remeasureRows]);

  const computeOrder = (draggedId: string, targetRowId: string): string[] => orderMovedTo(rows, draggedId, targetRowId);

  // Cut (`cut`), only the first rows are drawn; a group's count is still of all its rows.
  const everyRow = groupedRows(view, rows, schema);
  const listed = cut === undefined ? everyRow : everyRow.slice(0, cut);
  const cards = useCardKeys({
    move: (id, key) => moveInColumns([listed.map((d) => d.row.id)], id, key),
    firstId: listed[0]?.row.id,
    onOpen: onOpenBody,
    // Option/Alt+↑↓ moves the row, as dragging it does.
    onAltKey: (id, key) => {
      if (!onUpdateView || (key !== "ArrowUp" && key !== "ArrowDown")) return false;
      onUpdateView({ order: nudge(rows.map((r) => r.id), id, key === "ArrowUp" ? -1 : 1) });
      return true;
    },
  });

  return (
    <>
    <html.div {...cards.containerProps} style={styles.list}>
      {listed.map(({ row, starts }, i) => {
        const dropReg = canDrag ? registerRow(row.id) : undefined;
        const isDropTarget =
          draggedRowId !== null &&
          hoveredRowId === row.id &&
          hoveredRowId !== draggedRowId;
        return (
          <Fragment key={row.id}>
          {starts && (
            <html.div style={styles.listGroup}>
              <html.span style={styles.groupLabel}>
                {view.group ? (fieldMap.get(view.group.field)?.title ?? view.group.field) : ""} · {starts.label}
                <html.span style={styles.groupCount}>{`${SPAN_GAP}${starts.count}`}</html.span>
              </html.span>
            </html.div>
          )}
          <DragHandle
            longPressMs={dragLongPressMs}
            onDragStart={
              canDrag
                ? (e: DragEvent) => {
                    setDraggedRowId(row.id);
                    setHoveredRowId(null);
                    setPointerPos({ x: e.pageX, y: e.pageY });
                    remeasureRows();
                  }
                : undefined
            }
            onDragMove={
              canDrag
                ? (e: DragEvent) => {
                    setPointerPos({ x: e.pageX, y: e.pageY });
                    const target = hitTest(e.pageX, e.pageY);
                    setHoveredRowId((prev) =>
                      prev === target ? prev : target,
                    );
                  }
                : undefined
            }
            onDragEnd={
              canDrag
                ? (e: DragEvent) => {
                    const target = hitTest(e.pageX, e.pageY);
                    if (target && target !== row.id && onUpdateView) {
                      onUpdateView({ order: computeOrder(row.id, target) });
                    }
                    setDraggedRowId(null);
                    setHoveredRowId(null);
                    setPointerPos(null);
                  }
                : undefined
            }
          >
            <RowActions actions={menuOf(row.id)} title={titleField ? titled(row, titleField) : undefined}>
              <html.div
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                ref={(el: any) => {
                  cards.cardRef(row.id)(el);
                  dropReg?.ref(el);
                }}
                onClick={() => {
                  cards.setFocusId(row.id);
                  onOpenBody?.(row.id);
                }}
                style={[
                  styles.listItem,
                  tintOf(colorsOf(row).row),
                  cards.focusId === row.id && styles.listItemFocused,
                  touchViewport && styles.listItemTouch,
                  i === listed.length - 1 && styles.listItemLast,
                  canDrag && styles.draggableHandle,
                  draggedRowId === row.id && styles.listItemDragging,
                  isDropTarget && styles.listItemDropTarget,
                ]}
              >
                {/* The badge beside the title, not inside it: on native a span is a
                    Text, and one nested in it loses its margin. */}
                <html.div style={styles.listItemTitle}>
                  <html.span dir="auto" style={styles.listItemTitleText}>
                    {titleField ? titled(row, titleField) : ""}
                  </html.span>
                  {bodies?.[row.id] ? (
                    <BodyBadge besideTitle onClick={onOpenBody ? () => onOpenBody(row.id) : undefined} />
                  ) : null}
                </html.div>
                {secondaryFields.map((name) => (
                  <html.div key={name} style={styles.listItemSecondary}>
                    <CellValue
                      field={fieldMap.get(name)}
                      value={row[name]}
                      relatedTables={relatedTables}
                      onOpenRelation={onOpenRelation}
                    />
                  </html.div>
                ))}
              </html.div>
            </RowActions>
          </DragHandle>
          </Fragment>
        );
      })}
      {draggedRowId &&
        (() => {
          const row = rows.find((r) => r.id === draggedRowId);
          if (!row) return null;
          return (
            <DragGhost pointerPos={pointerPos} longPressMs={dragLongPressMs}>
              <html.div style={styles.ghostListRow}>
                {titleField ? titled(row, titleField) : row.id}
              </html.div>
            </DragGhost>
          );
        })()}
    </html.div>
    {onAddRow ? (
      <AddEntry label="+ New" onPress={() => setAdding({ title: "New", initial: {} })} />
    ) : null}
    <html.div ref={end as never} />
    {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

/**
 * `YYYY-MM-DD` (or the date part of a datetime) as a LOCAL calendar
 * day. `new Date("2026-01-15")` is midnight UTC, which west of UTC is
 * the evening of the 14th — so the day shown, and the month the
 * calendar opens on, came out a day early there.
 */

/** Each choice colour at full strength, for the small marks a calendar draws. */
const CALENDAR_MARKS: Record<EnumColor, string> = {
  gray: "#8e8e93", brown: "#a2845e", red: "#ff3b30", orange: "#ff9500", yellow: "#ffcc00", lime: "#9fc92d", green: "#34c759",
  mint: "#00c7be", teal: "#30b0c7", cyan: "#32ade6", blue: "#007aff", indigo: "#5856d6", purple: "#af52de", pink: "#ff2d55",
};

/** A month's week row: the day's number, then its bars. */
const CALENDAR_DAY_HEAD = 34;
const CALENDAR_LANE = 22;
const CALENDAR_MORE = 18;
const CALENDAR_HOUR = 44;

/**
 * The calendar: a month of bars, a week of days, or an agenda, with what has
 * no date under it. What goes where is calendar.ts's. On a phone the month is
 * a compact grid over the chosen day's entries, as the system's Calendar has
 * it. Where the table can be edited, an entry drags to another day, its end
 * drags to change its length, and a double click adds a row on a day.
 */
/** Adds a row from a view that isn't a table: what it's filled with is the view's to say. */
/** "+ New" where the new entry will go: quieter than what's in the file, as the table's own band is. `card`: a gallery's place. */
function AddEntry({ label, card, onPress }: { label: string; card?: boolean; onPress: () => void }) {
  return (
    <html.button style={[styles.addEntry, card && styles.addCard]} onClick={onPress}>
      {label}
    </html.button>
  );
}

export function CalendarView({ view, rows, schema, bodies, cells, searchQuery, onOpenBody, onUpdateRow, onAddRow, allRows, onDeleteRow, onUpdateView, onAddToTable, onChangeAndAdd, relatedTables }: ViewProps) {
  const titled = useRowTitles(fieldsByName(schema), relatedTables);
  /** A card's menu: its row's (cardActions). */
  const menuOf = (rowId: string) => cardActions(rowId, view, { bodies, onOpenBody, onDeleteRow, onUpdateView, onAddToTable, onChangeAndAdd });
  const colorsOf = useRowColors(view, schema);
  const calField = view.calendar_field;
  const { RowActions, ChooseOne, CalendarControls, DateInput: DateInputControl, Select: SelectControl } = usePlatformControls();
  const searching = !!searchQuery;
  // A phone on its side keeps the grid clear of the Dynamic Island: the page's margin holds the safe area.
  const turned = useViewportWidth() > useCompactSide();
  const dayAnchor = `day-${useId()}`;
  const isCompact = useCompactViewport(TOUCH_VIEWPORT_MAX);
  const { measureProps, width: containerWidth } = useContainerWidth();
  const range: CalendarRange = useCalendarRange(view.id) ?? "month";
  const setRange = (next: CalendarRange) => setCalendarRange(view.id, next);
  const rangeInBar = useContext(CalendarRangeInBar);
  const [cursor, setCursor] = useState(() => dateKey(initialMonth(view, rows)));
  // The middle of the months a swipe can reach, moved when a date beyond them is chosen.
  const [pagerCentre, setPagerCentre] = useState(() => monthPosition(cursor));
  if (Math.abs(monthPosition(cursor) - pagerCentre) >= MONTHS_EITHER_SIDE) setPagerCentre(monthPosition(cursor));
  // How far what's under a phone's month has moved, from the pager, once it's measured.
  const [belowShift, setBelowShift] = useState<unknown>(null);
  const todayKey = dateKey(new Date());
  const [chosenDay, setChosenDay] = useState<string>(todayKey);
  const [listedDay, setListedDay] = useState<string | null>(null);
  const [showUndated, setShowUndated] = useState(false);
  const [dragged, setDragged] = useState<{ id: string; end: boolean } | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const { register: registerDay, hitTest: dayAt, remeasure, rectOf: dayRect } = useDropTargets<string>();
  const lastClick = useRef<{ day: string; at: number } | null>(null);
  const barClicked = useRef(false);
  // The page's height, so a month or a week fits the window as it changes.
  const pageScroll = useContext(PageScrollContext);
  const [pageHeight, setPageHeight] = useState(() => pageScroll?.now().height ?? 0);
  useEffect(() => {
    if (!pageScroll) return;
    const read = () => setPageHeight(pageScroll.now().height);
    read();
    return pageScroll.subscribe((what) => {
      if (what === "resize") read();
    });
  }, [pageScroll]);
  useEffect(() => remeasure(), [rows, cursor, range, containerWidth, pageHeight, showUndated, remeasure]);

  if (!calField) {
    return (
      <html.div style={styles.calendarEmpty}>
        <html.span>Choose which date field this calendar uses in View Settings.</html.span>
      </html.div>
    );
  }

  const { entries, undated } = calendarEntries(view, rows);
  const canEdit = !!onUpdateRow;
  const titleField = schema.fields[0]?.name;
  const labelOf = (row: Row) => titled(row, titleField);
  const markOf = (row: Row) => CALENDAR_MARKS[colorsOf(row).row ?? "blue"] ?? CALENDAR_MARKS.blue;
  const weekStart = firstDayOfWeek();
  const offDay = (column: number) => (column + weekStart) % 7 === 0 || (column + weekStart) % 7 === 6;
  const weekdayNames = rotateWeekdays(weekdayNamesShort(), weekStart);
  const cursorDate = localDay(cursor)!;
  const firstOfCursor = `${cursor.slice(0, 7)}-01`;
  const lastOfCursor = dateKey(calendarDate(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 0));
  const thisWeek = weekDays(cursor, weekStart);
  const { start: minMonth, end: maxMonth } = calendarBounds(view);
  const inBounds = (key: string) => {
    const month = localDay(`${key.slice(0, 7)}-01`)!;
    return (!minMonth || month >= minMonth) && (!maxMonth || month <= maxMonth);
  };
  const canGo = (by: number) => {
    const from = range === "week" ? cursor : firstOfCursor;
    const next = stepRange(range, from, by);
    return next !== from && inBounds(next);
  };
  const go = (by: number) => {
    if (canGo(by)) setCursor(stepRange(range, range === "week" ? cursor : firstOfCursor, by));
  };
  const goToday = () => {
    if (!inBounds(todayKey)) return;
    setCursor(todayKey);
    setChosenDay(todayKey);
  };
  const chosenInView = range === "week" ? cursor : chosenDay.slice(0, 7) === cursor.slice(0, 7) ? chosenDay : cursor;
  const jumpTo = (value: string) => {
    const day = value.slice(0, 10);
    if (!localDay(day) || !inBounds(day)) return;
    setCursor(day);
    setChosenDay(day);
  };
  // A phone's week, short enough to sit beside its controls: "16–22 Nov", "26 Oct–1 Nov".
  const weekFrom = localDay(thisWeek[0]!)!;
  const weekTo = localDay(thisWeek[6]!)!;
  const dayMonth = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const shortWeek = `${weekFrom.getMonth() === weekTo.getMonth() ? weekFrom.getDate() : dayMonth(weekFrom)}–${dayMonth(weekTo)}`;
  const heading =
    range === "week"
      ? isCompact
        ? `${shortWeek} ${weekTo.getFullYear()}`
        : `${dayMonth(weekFrom)} – ${weekTo.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
      : `${monthNameLong(cursorDate)} ${cursorDate.getFullYear()}`;
  // The month picker: the month's name and its year, each a choice, going to the first of the month chosen.
  const pickYears = pickerYears(cursorDate.getFullYear(), minMonth, maxMonth);
  const names = monthNames();
  const jumpMonth = (year: number, month: number) => jumpTo(monthStart(year, month));
  // The month in bold and its year beside it, on both the Mac and a phone.
  const headingLine = (style: typeof styles.phoneHeading | typeof styles.calendarHeading) =>
    range === "week" ? (
      <html.span style={style}>{heading}</html.span>
    ) : (
      <html.span style={style}>
        {monthNameLong(cursorDate)} <html.span style={styles.calendarYear}>{cursorDate.getFullYear()}</html.span>
      </html.span>
    );
  const longDay = (key: string) =>
    localDay(key)!.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  // Seven equal columns, by proportion rather than a measured width, so
  // they follow the pane the moment it changes (a sidebar closing). The
  // measure only sets how tall a week is.
  const dayWidth = containerWidth > 0 ? Math.floor((containerWidth - 2) / 7) : 0;
  const share = (days: number) => `${(days / 7) * 100}%`;
  const hours = hourWindow(entries, thisWeek);
  const hourHeight =
    pageHeight > 0
      ? Math.max(28, Math.min(CALENDAR_HOUR, Math.floor((pageHeight - (turned ? 170 : 290)) / (hours.last - hours.first))))
      : CALENDAR_HOUR;
  const isDatetime = schema.fields.find((f) => f.name === calField)?.type === "datetime";
  // What's above and below the grid: the title, the controls, the weekdays,
  // the page's margin, and No Date (with its chips when it's open).
  const aroundGrid = 186 + (undated.length > 0 ? 40 : 0) + (undated.length > 0 && showUndated ? 40 : 0);
  const weeksShown = monthGrid(cursorDate, weekStart)[35]!.inMonth ? 6 : 5;
  // A phone on its side: the month's rows share the height there is.
  const phoneRowFor = (weeks: number) => (turned && pageHeight > 0 ? Math.max(36, Math.min(58, Math.floor((pageHeight - 176) / weeks))) : 58);
  const GridEdges = turned ? Fragment : Bleed;
  const weekHeight =
    pageHeight > 0
      ? Math.max(88, Math.min(190, Math.floor((pageHeight - aroundGrid) / weeksShown)))
      : Math.max(104, Math.min(136, Math.round(dayWidth * 0.72)));
  const maxLanes = Math.max(1, Math.floor((weekHeight - CALENDAR_DAY_HEAD - CALENDAR_MORE) / CALENDAR_LANE));

  const valueOn = (day: string) => {
    const type = schema.fields.find((f) => f.name === calField)?.type;
    return type === "datetime" ? `${day}T09:00:00` : day;
  };
  const canAdd = !!onAddRow && !schema.fields.find((f) => f.name === calField)?.computed;
  const [adding, setAdding] = useState<Adding | null>(null);
  // A new event is asked about on this day; added, the calendar goes to wherever it was put.
  const addOn = (day: string) => {
    if (!canAdd) return;
    setAdding({
      title: "New Event",
      initial: { [calField]: valueOn(day) },
      then: (values) => {
        const at = values[calField];
        if (typeof at === "string") jumpTo(at);
      },
    });
  };
  useAskedOfView("add", () => addOn(chosenInView));
  const newOn = (day: string, label: string) => (canAdd ? <AddEntry label={label} onPress={() => addOn(day)} /> : null);
  const drop = (id: string, end: boolean, day: string, minutes?: number) => {
    if (!onUpdateRow) return;
    const entry = entries.find((e) => e.row.id === id);
    const at = minutes !== undefined && isDatetime ? minutes : undefined;
    const clock = at === undefined ? "" : `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
    const patch = entry
      ? end
        ? resizeEntry(view, entry, day)
        : at !== undefined
          ? retimeEntry(view, entry, day, at)
          : entry.start === day
            ? null
            : moveEntry(view, entry, day)
      : { [calField]: at !== undefined ? `${day}T${clock}:00` : valueOn(day) };
    if (!patch) return;
    animateNextLayout();
    for (const [field, value] of Object.entries(patch)) onUpdateRow(id, field, value);
  };
  // A date worked out by a formula isn't moved, and a value that isn't a
  // real date (in No Date) isn't overwritten by a drag: its text is kept.
  const worksOut = (id: string, field: string | undefined) =>
    !!field &&
    (!!schema.fields.find((f) => f.name === field)?.computed || !!cells?.some((c) => c.id === id && c.field === field && c.expr));
  const canDrag = (id: string, end: boolean) => {
    if (!canEdit) return false;
    const row = rows.find((r) => r.id === id);
    if (!row) return false;
    const held = row[calField];
    const dated = entries.some((e) => e.row.id === id);
    if (!dated && held !== undefined && held !== null && held !== "") return false;
    if (end) return !worksOut(id, view.calendar_end_field);
    return !worksOut(id, calField) && !(dated && row[view.calendar_end_field ?? ""] && worksOut(id, view.calendar_end_field));
  };
  const dragProps = (id: string, end = false) =>
    canDrag(id, end)
      ? {
          longPressMs: isCompact ? 300 : undefined,
          onDragStart: (e: DragEvent) => {
            remeasure();
            setDragged({ id, end });
            setPointerPos({ x: e.pageX, y: e.pageY });
          },
          onDragMove: (e: DragEvent) => {
            setPointerPos({ x: e.pageX, y: e.pageY });
            const hit = dayAt(e.pageX, e.pageY);
            setHoverDay((was) => (was === hit ? was : hit));
          },
          onDragEnd: (e: DragEvent) => {
            const hit = dayAt(e.pageX, e.pageY);
            if (hit?.startsWith("t:")) {
              const rect = dayRect(hit);
              const raw = rect ? hours.first * 60 + ((e.pageY - rect.y) / hourHeight) * 60 : hours.first * 60;
              drop(id, end, hit.slice(2), Math.max(0, Math.min(1425, Math.round(raw / 15) * 15)));
            } else if (hit) drop(id, end, hit);
            setDragged(null);
            setHoverDay(null);
            setPointerPos(null);
          },
        }
      : {};

  const clickDay = (day: string, hidden: number) => {
    if (barClicked.current) {
      barClicked.current = false;
      return;
    }
    const now = Date.now();
    const again = lastClick.current?.day === day && now - lastClick.current.at < 400;
    lastClick.current = { day, at: now };
    setChosenDay(day);
    if (again && !isCompact) {
      addOn(day);
      return;
    }
    if (hidden > 0) setListedDay(day);
  };

  /** An entry on its own line, in a day's list or the agenda. */
  const entryLine = (entry: CalendarEntry, day: string) => (
    <DragHandle key={`${entry.row.id}-${day}`} {...dragProps(entry.row.id)}>
      <RowActions actions={menuOf(entry.row.id)} title={labelOf(entry.row)}>
        <html.button
          onClick={() => onOpenBody?.(entry.row.id)}
          style={[styles.calendarRow, dragged?.id === entry.row.id && styles.cardDragging]}
        >
          <html.span style={[styles.calendarRowDot, styles.calendarMark(markOf(entry.row))]} />
          <html.span dir="auto" style={[styles.calendarLineTitle, styles.calendarRowTitle]}>{labelOf(entry.row)}</html.span>
          {bodies?.[entry.row.id] ? <BodyBadge /> : null}
          <html.span style={styles.calendarRowTime}>
            {entry.start !== entry.end ? `Day ${daysBetween(entry.start, day) + 1} of ${daysBetween(entry.start, entry.end) + 1}` : (entry.time ?? "all-day")}
          </html.span>
        </html.button>
      </RowActions>
    </DragHandle>
  );

  const weekdayRow = (
    <html.div style={styles.calendarWeekdays}>
      {weekdayNames.map((name, i) => (
        <html.span key={i} style={[styles.calendarWeekday, styles.calendarColumn, offDay(i) && styles.phoneOffDay]}>{name}</html.span>
      ))}
    </html.div>
  );

  const barOf = (s: WeekSegment, top: number) => (
            <html.div
              key={s.entry.row.id}
              style={[
                styles.calendarBarPlace,
                styles.calendarBarAt(share(s.column), top + s.lane * CALENDAR_LANE, share(s.span)),
              ]}
            >
              <DragHandle {...dragProps(s.entry.row.id)}>
                <RowActions actions={menuOf(s.entry.row.id)} title={labelOf(s.entry.row)}>
                  <html.button
                    onClick={() => {
                      barClicked.current = false;
                      onOpenBody?.(s.entry.row.id);
                    }}
                    style={[
                      styles.calendarBar,
                      s.span === 1 && !s.continuesBefore && !s.continuesAfter ? styles.calendarBarSingle : tintOf(colorsOf(s.entry.row).row),
                      s.continuesBefore && styles.calendarBarFromBefore,
                      s.continuesAfter && styles.calendarBarIntoNext,
                      dragged?.id === s.entry.row.id && styles.cardDragging,
                    ]}
                  >
                    <html.span style={[styles.calendarTick, styles.calendarMark(markOf(s.entry.row))]} />
                    <html.span dir="auto" style={styles.calendarBarTitle}>{labelOf(s.entry.row)}</html.span>
                    {s.entry.time ? <html.span style={styles.calendarBarTime}>{s.entry.time}</html.span> : null}
                  </html.button>
                </RowActions>
              </DragHandle>
              {canEdit && view.calendar_end_field && !s.continuesAfter ? (
                <html.div style={styles.calendarBarEnd}>
                  <DragHandle {...dragProps(s.entry.row.id, true)}>
                    <html.div style={styles.calendarBarEndGrip} />
                  </DragHandle>
                </html.div>
              ) : null}
            </html.div>
  );

  // A phone's month, as the system's Calendar lays one out: edge to edge with
  // no box, only the month's own days, and a mark under each for what's on it.
  const phoneWeeksIn = (position: number) => monthGridWeeks(localDay(monthAtPosition(position))!, weekStart);
  const phoneMonthHeight = (position: number) => phoneWeeksIn(position) * phoneRowFor(phoneWeeksIn(position));
  const phoneTallest = Math.max(5 * phoneRowFor(5), 6 * phoneRowFor(6));
  /** One month's weeks on a phone. */
  const phoneWeeks = (position: number) => {
    const cells = monthGrid(localDay(monthAtPosition(position))!, weekStart);
    const weeks = phoneWeeksIn(position);
    const row = phoneRowFor(weeks);
    const live = position === monthPosition(cursor);
    return (
      <>
        {Array.from({ length: weeks }, (_, week) => (
      <html.div key={week} style={[styles.phoneWeek, styles.calendarWeekHeight(row)]}>
        {cells.slice(week * 7, week * 7 + 7).map((cell, column) => {
          const key = dateKey(cell.date);
          if (!cell.inMonth) return <html.div key={key} style={styles.calendarColumn} />;
          const on = entriesOn(entries, key);
          // Only the month at rest takes a dragged row.
          const target = canEdit && live ? registerDay(key) : undefined;
          const isToday = key === todayKey;
          const isChosen = key === chosenInView;
          return (
            <html.button
              key={key}
              ref={target?.ref}
              aria-label={longDay(key)}
              onClick={() => clickDay(key, 0)}
              style={[styles.calendarColumn, styles.phoneDay, turned && styles.phoneDayTurned, hoverDay === key && styles.calendarCellDrop]}
            >
              <html.span
                style={[
                  styles.phoneNumber,
                  turned && styles.phoneNumberTurned,
                  offDay(column) && styles.phoneOffDay,
                  isToday && styles.phoneToday,
                  isChosen && styles.phoneChosen,
                  isChosen && isToday && styles.phoneChosenToday,
                ]}
              >
                {cell.date.getDate()}
              </html.span>
              <html.div style={[styles.phoneMarks, turned && styles.phoneMarksTurned]}>
                {on.slice(0, 5).map((entry) => (
                  <html.span key={entry.row.id} style={[on.length === 1 ? styles.phoneDot : styles.phoneStripe, styles.calendarMark(markOf(entry.row))]} />
                ))}
              </html.div>
            </html.button>
          );
        })}
      </html.div>
    ))}
      </>
    );
  };

  const phoneMonth = () => {
    const letters = rotateWeekdays(
      Array.from({ length: 7 }, (_, i) => calendarDate(1970, 0, 4 + i).toLocaleDateString(undefined, { weekday: "narrow" })),
      weekStart,
    );
    const PhoneEdges = turned ? Fragment : Bleed;
    return (
      <PhoneEdges>
        <html.div style={styles.phoneWeekdays}>
          {letters.map((letter, i) => (
            <html.span key={i} style={[styles.phoneWeekday, styles.calendarColumn, offDay(i) && styles.phoneOffDay]}>{letter}</html.span>
          ))}
        </html.div>
        <MonthPager
          month={monthPosition(cursor)}
          {...monthsAround(pagerCentre, minMonth ? monthPosition(dateKey(minMonth)) : undefined, maxMonth ? monthPosition(dateKey(maxMonth)) : undefined)}
          heightOf={phoneMonthHeight}
          tallest={phoneTallest}
          onShift={setBelowShift}
          renderMonth={phoneWeeks}
          onMonth={(position) => setCursor(monthAtPosition(position))}
        />
      </PhoneEdges>
    );
  };

  const monthWeeks = () => {
    const cells = monthGrid(cursorDate, weekStart);
    // Five weeks when the month fits: a sixth would hold only the next month.
    const weeks = cells[35]!.inMonth ? 6 : 5;
    return Array.from({ length: weeks }, (_, week) => {
      const days = cells.slice(week * 7, week * 7 + 7);
      const keys = days.map((c) => dateKey(c.date));
      const segments = isCompact ? [] : weekSegments(entries, keys);
      return (
        <html.div key={week} style={[styles.calendarWeekRow, styles.calendarWeekHeight(isCompact ? 50 : weekHeight)]}>
          {days.map((cell, column) => {
            const key = keys[column]!;
            const count = isCompact ? entriesOn(entries, key).length : 0;
            const hidden = isCompact ? 0 : hiddenOnDay(segments, column, maxLanes);
            const target = canEdit ? registerDay(key) : undefined;
            return (
              <html.button
                key={key}
                ref={target?.ref}
                id={`${dayAnchor}-${key}`}
                onClick={() => clickDay(key, hidden)}
                style={[
                  styles.calendarCell,
                  styles.calendarColumn,
                  column === 6 && styles.noRightBorder,
                  week === weeks - 1 && styles.noBottomBorder,
                  !isCompact && styles.calendarCellWide,
                  offDay(column) && styles.calendarCellOffDay,
                  !cell.inMonth && styles.calendarCellOther,
                  isCompact && chosenInView === key && styles.calendarCellChosen,
                  hoverDay === key && styles.calendarCellDrop,
                ]}
              >
                <html.span style={[styles.calendarNumber, !cell.inMonth && styles.calendarNumberOther, key === todayKey && styles.calendarNumberToday]}>
                  {cell.date.getDate() === 1 ? cell.date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : cell.date.getDate()}
                </html.span>
                {isCompact && count > 0 ? <html.span style={styles.calendarDayDot} /> : null}
                {hidden > 0 ? <html.span style={styles.calendarMore}>{`+${hidden} more`}</html.span> : null}
              </html.button>
            );
          })}
          {segments.filter((s) => s.lane < maxLanes).map((s) => barOf(s, CALENDAR_DAY_HEAD))}
        </html.div>
      );
    });
  };

  const agendaOf = (from: string, to: string) => {
    const days = agendaDays(entries, from, to);
    if (days.length === 0) return <html.div style={styles.calendarEmpty}><html.span>Nothing in this period.</html.span></html.div>;
    return days.map(({ day, entries: on }) => (
      <html.div key={day} style={styles.calendarAgendaDay}>
        <html.span style={[styles.calendarAgendaHead, day === todayKey && styles.calendarAgendaToday]}>{longDay(day)}</html.span>
        {on.map((entry) => entryLine(entry, day))}
      </html.div>
    ));
  };

  const weekColumns = () => {
    const allDay = entries.filter((e) => !isTimed(e));
    const segments = weekSegments(allDay, thisWeek);
    const lanes = segments.reduce((most, s) => Math.max(most, s.lane + 1), 0);
    const hourList = Array.from({ length: hours.last - hours.first }, (_, i) => hours.first + i);
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    return (
      <>
        <html.div style={styles.calendarWeekHead}>
          <html.div style={styles.calendarGutter} />
          {thisWeek.map((day, column) => (
            <html.div key={day} style={[styles.calendarColumn, styles.calendarWeekHeadDay]}>
              <html.span style={styles.calendarWeekdayInline}>{weekdayNames[column]}</html.span>
              <html.span style={[styles.calendarNumber, day === todayKey && styles.calendarNumberToday]}>{localDay(day)!.getDate()}</html.span>
            </html.div>
          ))}
        </html.div>
        <html.div style={styles.calendarAllDay}>
          <html.div style={styles.calendarGutter}>
            <html.span style={styles.calendarHourLabel}>all-day</html.span>
          </html.div>
          <html.div style={[styles.calendarAllDayArea, styles.calendarWeekHeight(Math.max(30, lanes * CALENDAR_LANE + 6))]}>
            {thisWeek.map((day, column) => {
              const target = canEdit ? registerDay(day) : undefined;
              return (
                <html.div
                  key={day}
                  ref={target?.ref}
                  onClick={() => clickDay(day, 0)}
                  style={[styles.calendarColumn, styles.calendarGridColumn, column === 6 && styles.noRightBorder, hoverDay === day && styles.calendarCellDrop]}
                />
              );
            })}
            {segments.map((s) => barOf(s, 3))}
          </html.div>
        </html.div>
        <html.div style={styles.calendarTimeGrid}>
          <html.div style={styles.calendarGutter}>
            {hourList.map((hour) => (
              <html.div key={hour} style={styles.calendarWeekHeight(hourHeight)}>
                <html.span style={styles.calendarHourLabel}>{`${String(hour).padStart(2, "0")}:00`}</html.span>
              </html.div>
            ))}
          </html.div>
          {thisWeek.map((day, column) => {
            const key = `t:${day}`;
            const target = canEdit ? registerDay(key) : undefined;
            return (
              <html.div
                key={day}
                ref={target?.ref}
                onClick={() => clickDay(day, 0)}
                style={[styles.calendarColumn, styles.calendarGridColumn, styles.calendarWeekHeight(hourList.length * hourHeight), column === 6 && styles.noRightBorder, offDay(column) && styles.calendarCellOffDay, hoverDay === key && styles.calendarCellDrop]}
              >
                {hourList.map((hour, i) => (
                  <html.div key={hour} style={[styles.calendarHourLine, styles.calendarLineAt(i * hourHeight)]} />
                ))}
                {dayTimeline(entries, day).map((t) => {
                  const top = ((Math.max(t.from, hours.first * 60) - hours.first * 60) / 60) * hourHeight;
                  const height = Math.max(22, ((t.to - t.from) / 60) * hourHeight - 2);
                  return (
                    <html.div key={t.entry.row.id} style={[styles.calendarEventPlace, styles.calendarEventAt(top, height, `${(t.column / t.columns) * 100}%`, `${100 / t.columns}%`)]}>
                      <DragHandle {...dragProps(t.entry.row.id)}>
                        <RowActions actions={menuOf(t.entry.row.id)} title={labelOf(t.entry.row)}>
                          <html.button
                            onClick={() => onOpenBody?.(t.entry.row.id)}
                            style={[styles.calendarEvent, styles.calendarWeekHeight(height), tintOf(colorsOf(t.entry.row).row), styles.calendarEventEdge(markOf(t.entry.row)), dragged?.id === t.entry.row.id && styles.cardDragging]}
                          >
                            <html.span style={styles.calendarBarTime}>{t.entry.time}</html.span>
                            <html.span dir="auto" style={styles.calendarBarTitle}>{labelOf(t.entry.row)}</html.span>
                          </html.button>
                        </RowActions>
                      </DragHandle>
                    </html.div>
                  );
                })}
                {day === todayKey && nowMinutes >= hours.first * 60 && nowMinutes < hours.last * 60 ? (
                  <html.div style={[styles.calendarNow, styles.calendarLineAt(((nowMinutes - hours.first * 60) / 60) * hourHeight)]} />
                ) : null}
              </html.div>
            );
          })}
        </html.div>
      </>
    );
  };

  // Searching: what it found, wherever it is in time, each once, under its day.
  const searchResults = () => {
    if (entries.length === 0 && undated.length === 0) {
      return <html.div style={styles.calendarEmpty}><html.span>No matches.</html.span></html.div>;
    }
    const days = [...new Set(entries.map((e) => e.start))];
    return (
      <html.div style={styles.calendarAgenda}>
        {days.map((day) => (
          <html.div key={day} style={styles.calendarAgendaDay}>
            <html.span style={[styles.calendarAgendaHead, day === todayKey && styles.calendarAgendaToday]}>
              {localDay(day)!.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </html.span>
            {entries.filter((e) => e.start === day).map((entry) => entryLine(entry, day))}
          </html.div>
        ))}
        {undated.length > 0 ? (
          <html.div style={styles.calendarAgendaDay}>
            <html.span style={styles.calendarAgendaHead}>No Date</html.span>
            {undated.map((row) => (
              <RowActions key={row.id} actions={menuOf(row.id)} title={labelOf(row)}>
                <html.button onClick={() => onOpenBody?.(row.id)} style={styles.calendarRow}>
                  <html.span style={[styles.calendarRowDot, styles.calendarMark(markOf(row))]} />
                  <html.span dir="auto" style={[styles.calendarLineTitle, styles.calendarRowTitle]}>{labelOf(row)}</html.span>
                </html.button>
              </RowActions>
            ))}
          </html.div>
        ) : null}
      </html.div>
    );
  };

  const listedRows = listedDay ? entriesOn(entries, listedDay) : [];
  const draggedRow = dragged ? rows.find((r) => r.id === dragged.id) : undefined;

  const undatedSection = () => (
        <html.div style={styles.calendarUndated}>
          <html.button onClick={() => setShowUndated((shown) => !shown)} style={styles.calendarUndatedHead}>
            <html.div style={styles.calendarDisclosureTitle}>
              <html.div style={[styles.calendarDisclosure, showUndated && styles.calendarDisclosureOpen]} />
              <html.span style={styles.calendarAgendaHead}>No Date</html.span>
            </html.div>
            <html.span style={styles.calendarMore}>{undated.length}</html.span>
          </html.button>
          {showUndated ? (
            <html.div style={styles.calendarUndatedList}>
              {undated.map((row) => (
                <DragHandle key={row.id} {...dragProps(row.id)}>
                  <RowActions actions={menuOf(row.id)} title={labelOf(row)}>
                    <html.button onClick={() => onOpenBody?.(row.id)} style={[styles.calendarUndatedChip, tintOf(colorsOf(row).row), dragged?.id === row.id && styles.cardDragging]}>
                      <html.span dir="auto" style={styles.calendarBarTitle}>{labelOf(row)}</html.span>
                    </html.button>
                  </RowActions>
                </DragHandle>
              ))}
            </html.div>
          ) : null}
        </html.div>
  );

  return (
    <html.div {...measureProps} style={styles.calendarPage}>
      {isCompact ? (
        <html.div style={styles.phoneHead}>
          <html.div style={styles.phoneTitleRow}>
            {PLATFORM_OS === "ios" ? (
              <CalendarJump
                title={range === "week" ? shortWeek : monthNameLong(cursorDate)}
                detail={String(range === "week" ? weekTo.getFullYear() : cursorDate.getFullYear())}
                small={range === "week"}
                value={chosenInView}
                onChange={jumpTo}
                years={pickYears}
              />
            ) : DateInputControl.available ? (
              <DateInputControl
                kind="date"
                fit
                label="Go to date"
                value={chosenInView}
                onChange={jumpTo}
                trigger={
                  <html.div style={styles.calendarJumpTrigger}>
                    {headingLine(styles.phoneHeading)}
                    <html.div style={styles.calendarJumpChevron} />
                  </html.div>
                }
              />
            ) : (
              headingLine(styles.phoneHeading)
            )}
            <CalendarControls
              part="navigate"
              range={range}
              onRange={setRange}
              canPrevious={canGo(-1)}
              canNext={canGo(1)}
              canToday={inBounds(todayKey)}
              onPrevious={() => go(-1)}
              onNext={() => go(1)}
              onToday={goToday}
            />
          </html.div>
          {rangeInBar ? null : (
            <CalendarControls
              part="range"
              range={range}
              onRange={setRange}
              canPrevious={canGo(-1)}
              canNext={canGo(1)}
              canToday={inBounds(todayKey)}
              onPrevious={() => go(-1)}
              onNext={() => go(1)}
              onToday={goToday}
            />
          )}
        </html.div>
      ) : (
      <html.div style={styles.calendarTopBar}>
        {PLATFORM_OS === "ios" ? (
          // iPad: the same month and year picker as a phone's.
          <CalendarJump
            title={range === "week" ? heading : monthNameLong(cursorDate)}
            detail={range === "week" ? undefined : String(cursorDate.getFullYear())}
            small={range === "week"}
            value={chosenInView}
            onChange={jumpTo}
            years={pickYears}
          />
        ) : PLATFORM_OS === "macos" && SelectControl.opensFromTrigger ? (
          // The Mac: the month's name and its year, each opening a menu of its own.
          <html.div style={styles.calendarJump}>
            <SelectControl
              fit
              value={String(cursorDate.getMonth())}
              options={names.map((name, m) => ({ value: String(m), label: name }))}
              onChange={(m) => jumpMonth(cursorDate.getFullYear(), Number(m))}
              label="Month"
              trigger={<html.span style={[styles.calendarHeading, styles.calendarJumpTrigger]}>{range === "week" ? heading : monthNameLong(cursorDate)}</html.span>}
            />
            {range === "week" ? null : (
              <SelectControl
                fit
                value={String(cursorDate.getFullYear())}
                options={pickYears.map((y) => ({ value: String(y), label: String(y) }))}
                onChange={(y) => jumpMonth(Number(y), cursorDate.getMonth())}
                label="Year"
                trigger={<html.span style={[styles.calendarHeading, styles.calendarYear, styles.calendarJumpTrigger]}>{cursorDate.getFullYear()}</html.span>}
              />
            )}
          </html.div>
        ) : DateInputControl.available ? (
          <html.div style={styles.calendarJump}>
            <DateInputControl
              kind="date"
              fit
              label="Go to date"
              value={chosenInView}
              onChange={jumpTo}
              trigger={
                <html.div style={styles.calendarJumpTrigger}>
                  {headingLine(styles.calendarHeading)}
                  <html.div style={styles.calendarJumpChevron} />
                </html.div>
              }
            />
          </html.div>
        ) : (
          // The web: the month's name and its year are the browser's own menus, drawn as the heading.
          <html.div style={styles.calendarJump}>
            <html.select
              aria-label="Month"
              value={String(cursorDate.getMonth())}
              onChange={(e: { target: { value: string } }) => jumpMonth(cursorDate.getFullYear(), Number(e.target.value))}
              style={[styles.calendarHeading, styles.calendarHeadingSelect]}
            >
              {names.map((name, m) => (
                <html.option key={m} value={String(m)}>
                  {name}
                </html.option>
              ))}
            </html.select>
            <html.select
              aria-label="Year"
              value={String(cursorDate.getFullYear())}
              onChange={(e: { target: { value: string } }) => jumpMonth(Number(e.target.value), cursorDate.getMonth())}
              style={[styles.calendarHeading, styles.calendarYear, styles.calendarHeadingSelect]}
            >
              {pickYears.map((y) => (
                <html.option key={y} value={String(y)}>
                  {String(y)}
                </html.option>
              ))}
            </html.select>
          </html.div>
        )}
        <CalendarControls
          range={range}
          onRange={setRange}
          canPrevious={canGo(-1)}
          canNext={canGo(1)}
          canToday={inBounds(todayKey)}
          onPrevious={() => go(-1)}
          onNext={() => go(1)}
          onToday={goToday}
        />
      </html.div>
      )}

      {searching ? searchResults() : range === "agenda" || (range === "week" && isCompact && !turned) ? (
        <html.div style={styles.calendarAgenda}>
          {range === "week" ? agendaOf(thisWeek[0]!, thisWeek[6]!) : agendaOf(firstOfCursor, lastOfCursor)}
          {newOn(chosenInView, `+ New on ${longDay(chosenInView)}`)}
        </html.div>
      ) : isCompact && range === "month" ? (
        phoneMonth()
      ) : (
        <GridEdges>
          <html.div style={styles.calendar}>
            {range === "week" ? weekColumns() : weekdayRow}
            {range === "week" ? null : monthWeeks()}
          </html.div>
        </GridEdges>
      )}

      {!searching && !isCompact && range !== "agenda" ? newOn(chosenInView, `+ New on ${longDay(chosenInView)}`) : null}

      {!searching && range === "month" && isCompact ? (
        <FollowsMonth shift={belowShift ?? phoneMonthHeight(monthPosition(cursor)) - phoneTallest}>
        <html.div style={styles.calendarAgendaDay}>
          <html.span style={styles.calendarAgendaHead}>{longDay(chosenInView)}</html.span>
          {entriesOn(entries, chosenInView).length === 0 ? (
            <html.span style={styles.daySheetEmpty}>Nothing on this day.</html.span>
          ) : (
            entriesOn(entries, chosenInView).map((entry) => entryLine(entry, chosenInView))
          )}
          {newOn(chosenInView, "+ New")}
        </html.div>
        </FollowsMonth>
      ) : null}

      {!searching && undated.length > 0 ? (
        range === "month" && isCompact ? (
          <FollowsMonth shift={belowShift ?? phoneMonthHeight(monthPosition(cursor)) - phoneTallest}>{undatedSection()}</FollowsMonth>
        ) : (
          undatedSection()
        )
      ) : null}

      {draggedRow && pointerPos ? (
        <DragGhost pointerPos={pointerPos} longPressMs={isCompact ? 300 : undefined}>
          <html.div style={[styles.calendarBar, tintOf(colorsOf(draggedRow).row)]}>
            <html.span style={styles.calendarBarTitle}>{labelOf(draggedRow)}</html.span>
          </html.div>
        </DragGhost>
      ) : null}

      {listedDay && listedRows.length > 0 && ChooseOne ? (
        <ChooseOne
          key={listedDay}
          options={listedRows.map((e) => ({ value: e.row.id, label: labelOf(e.row) }))}
          anchor={`${dayAnchor}-${listedDay}`}
          onPick={(id) => {
            setListedDay(null);
            onOpenBody?.(id);
          }}
          onClose={() => setListedDay(null)}
        />
      ) : null}
      {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
      {!ChooseOne ? (
        <BottomSheet visible={listedDay !== null} onDismiss={() => setListedDay(null)} title={listedDay ? longDay(listedDay) : ""}>
          {listedRows.map((e) => (
            <html.button
              key={e.row.id}
              onClick={() => {
                setListedDay(null);
                onOpenBody?.(e.row.id);
              }}
              style={styles.daySheetItem}
            >
              {labelOf(e.row)}
              {bodies?.[e.row.id] ? <BodyBadge /> : null}
            </html.button>
          ))}
        </BottomSheet>
      ) : null}
    </html.div>
  );
}

interface CardProps {
  row: Row;
  fields: string[];
  fieldMap: Map<string, Field>;
  relatedTables?: Record<string, ParsedTable>;
  onOpenRelation?: (address: string) => void;
  /** The row has a long-form body (its page); the card shows the PAGE badge. */
  hasBody?: boolean;
  /** The row's colour from the view's colour rules (D53). */
  tint?: EnumColor;
}

function Card({ row, fields, fieldMap, relatedTables, onOpenRelation, hasBody, tint }: CardProps) {
  const titled = useRowTitles(fieldMap, relatedTables);
  const titleField = fields[0];
  const restFields = fields.slice(1);
  return (
    <html.div style={[styles.card, tintOf(tint)]}>
      {titleField && (
        // The badge beside the title, not inside it (see the list's title).
        <html.div style={styles.titleWithBadge}>
          <html.span dir="auto" style={styles.cardTitle}>
            {titled(row, titleField)}
          </html.span>
          {hasBody ? <BodyBadge besideTitle /> : null}
        </html.div>
      )}
      <CardBody
        row={row}
        fields={restFields}
        fieldMap={fieldMap}
        relatedTables={relatedTables}
        onOpenRelation={onOpenRelation}
        hideTitle
      />
    </html.div>
  );
}

function CardBody({
  row,
  fields,
  fieldMap,
  relatedTables,
  onOpenRelation,
}: CardProps & { hideTitle?: boolean }) {
  return (
    <>
      {fields.map((name) => (
        <html.div key={name} style={styles.cardField}>
          <html.span style={styles.cardFieldLabel}>{fieldMap.get(name)?.title ?? name}</html.span>
          <html.div style={styles.cardFieldValue}>
            <CellValue
              field={fieldMap.get(name)}
              value={row[name]}
              relatedTables={relatedTables}
              onOpenRelation={onOpenRelation}
              inColumn
            />
          </html.div>
        </html.div>
      ))}
    </>
  );
}
