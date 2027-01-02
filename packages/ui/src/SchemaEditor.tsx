import { useEffect, useRef, useState } from "react";
import { focusInput } from "./focusInput";
import { html, css } from "react-strict-dom";
import { Select, Toggle, usePlatformControls } from "./PlatformControls";
import type { EnumOption, CompileResult, ComputeOptions, Field, Grid, Row } from "@workspace.sh/table-core";
import type { ReactNode } from "react";
import type { SettingsRow, SettingsSection } from "./controlSlots";
import { movesBack, revertPatch } from "./revert";
import { profilesOf, type ProfileService,
  defaultAlignFor,
  enumOptions,
  printFormula,
  renameProblem,
} from "@workspace.sh/table-core";
import { Portal } from "./internal/Portal";
import { keyboardOnScreen } from "./internal/keyboardOnScreen";
import { PLATFORM_OS } from "./internal/platformOS";
import { storedAsTyped } from "./cellEdit";
import { useTyped } from "./typing";
import { expectsReference, explainFormula, FORMULA_DIALECT, formulaDraftOf, formulaStatus, formulaPlaceholder, LOOP_ITERATION, loopNote } from "./formulaCell";
import {
  addableChoices,
  kindOf,
  retypePatch,
  ALIGN_CHOICES,
  alignLabel,
  alignPatch,
  currencyCodes,
  currencyName,
  fieldFormula,
  formatState,
  friendlyType,
  newChoice,
  CHOICE_COLOURS,
  choiceColour,
  choiceLabel,
  choicesPatch,
  movedChoices,
  newField,
  nextFieldName,
  requiredPatch,
  takesChoices,
  type AddableChoice,
  DECIMAL_PLACES,
  deprecatedPatch,
  SERVICE_CHOICES,
  servicePatch,
} from "./fieldEdit";
import { useDirection, useDisplaySettings } from "./DisplaySettings";
import { measureAnchor, type AnchorRect } from "./internal/measureAnchor";
import { useViewportHeight } from "./internal/useViewportHeight";
import { useViewportWidth } from "./internal/useViewportWidth";
import { Icon } from "./internal/Icon";

/**
 * Fixed width for the "+ Field" trailing column slot. Body rows in
 * TableView render a matching-width spacer to keep columns aligned.
 *
 * NOTE: this literal is duplicated as `84` inside the StyleX rules below
 * and in views.tsx's spacer rule. StyleX is static-extraction only and
 * cannot resolve cross-module identifiers (it would interpret the import
 * as a `.stylex.js` theme variable). If you change this, update both
 * `addFieldWrapper.width` here and `addFieldSpacer.width` in views.tsx.
 */
export const ADD_FIELD_COLUMN_WIDTH = 84;



export { friendlyType };

/**
 * What a field holds, as people say it: a formula, one choice or several,
 * a link to rows, else its stored type ("Text", "Number").
 */

function typeShown(field: Field): string {
  if (field.computed) return "Formula";
  if (field.relation) return field.relation.cardinality === "many" || field.type === "array" ? "Links to rows" : "Link to a row";
  const n = enumOptions(field).length;
  if (n > 0) return `${field.type === "array" ? "Choices" : "Choice"} · ${n} option${n === 1 ? "" : "s"}`;
  if (Array.isArray(field.categories)) return field.type === "array" ? "Choices" : "Choice";
  if (field.attachment) return "Image or file";
  if (field.format === "uri") return profilesOf(field).length > 0 ? "Profile" : "Link";
  if (field.format === "email") return "Email";
  if (field.display === "phone") return "Phone";
  if (field.display === "markdown") return "Long text";
  return friendlyType(field.type);
}

/** The services a profile may be on, each on or off. */
export function Services({ picked, onChange }: { picked: readonly ProfileService[]; onChange: (service: ProfileService, on: boolean) => void }) {
  return (
    <html.div role="group" aria-label="Services" style={styles.services}>
      {SERVICE_CHOICES.map((s) => (
        <Toggle key={s.value} role="setting" checked={picked.includes(s.value)} onChange={(on) => onChange(s.value, on)} style={styles.checkRow}>
          {s.label}
        </Toggle>
      ))}
    </html.div>
  );
}

const styles = css.create({
  services: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 4,
  },
  /**
   * Fullscreen transparent backdrop captures outside-tap dismiss. Inside
   * a `<Portal>` (web: detached from the table; native: inside an RN
   * Modal). Standard "press anywhere outside the popover to close"
   * pattern — replaces the web-only `document.addEventListener
   * ('mousedown')` approach the previous implementation used.
   */
  backdrop: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 49,
    backgroundColor: "transparent",
    borderWidth: 0,
    padding: 0,
    cursor: "default",
  },
  popover: {
    position: "fixed",
    zIndex: 50,
    padding: 12,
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
    boxShadow: "0 8px 24px rgba(0,0,0,0.15)",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  // In a phone's sheet: the popover's spacing without its frame.
  sheetBody: { display: "flex", flexDirection: "column", gap: 8 },
  popoverPosition: (top: number, left: number, width: number) => ({
    top,
    left,
    width,
  }),
  /** Placed above its trigger: anchored by its bottom edge, so its height doesn't matter. */
  popoverAbove: (bottom: number, left: number, width: number) => ({
    bottom,
    left,
    width,
  }),
  /** Never taller than the room it has; scrolls instead of running off-screen. */
  popoverMaxHeight: (maxHeight: number) => ({
    maxHeight,
    overflowY: "auto",
  }),
  identity: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    fontSize: 12,
    fontWeight: "600",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
  },
  // The name being edited takes the row's room; the type badge keeps its own.
  nameInRow: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    marginInlineEnd: 8,
  },
  typeBadge: {
    flexShrink: 0,
    display: "flex",
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
    paddingInline: 6,
    paddingBlock: 2,
    borderRadius: 4,
    fontSize: 10,
    fontWeight: "500",
    textTransform: "uppercase",
    backgroundColor: {
      default: "#f5f5f7",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  typeBadgeTechnical: {
    fontSize: 9,
    fontWeight: "400",
    textTransform: "none",
    opacity: 0.7,
  },
  label: {
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  input: {
    paddingInline: 8,
    paddingBlock: 6,
    fontSize: 12,
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 4,
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    outlineStyle: "none",
  },
  checkRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
  },
  choiceRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  choiceLabel: {
    flex: 1,
    minWidth: 0,
  },
  choiceColour: {
    width: 88,
  },
  smallButton: {
    minWidth: 26,
    paddingInline: 6,
    paddingBlock: 4,
    fontSize: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderStyle: "solid",
    cursor: "pointer",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  dangerButton: {
    color: {
      default: "#d70015",
      "@media (prefers-color-scheme: dark)": "#ff6961",
    },
  },
  /** An icon beside its words. */
  withIcon: { display: "flex", flexDirection: "row", alignItems: "center", columnGap: 4, justifyContent: "center" },
  actionRow: {
    display: "flex",
    flexDirection: "row",
    gap: 6,
    marginTop: 6,
  },
  alignmentRow: {
    display: "flex",
    flexDirection: "row",
    gap: 4,
  },
  alignmentButton: {
    flex: 1,
    paddingBlock: 5,
    fontSize: 11,
    fontWeight: "500",
    borderRadius: 4,
    borderWidth: 1,
    borderStyle: "solid",
    cursor: "pointer",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  alignmentButtonActive: {
    backgroundColor: {
      default: "#e8e8ed",
      "@media (prefers-color-scheme: dark)": "#26262b",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    borderColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
  },
  button: {
    flex: 1,
    paddingInline: 8,
    paddingBlock: 6,
    fontSize: 12,
    fontWeight: "500",
    borderRadius: 4,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#17171a",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
    cursor: "pointer",
  },
  primaryButton: {
    backgroundColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
    borderColor: {
      default: "#3478f6",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
    color: "#ffffff",
  },
  addFieldWrapper: {
    position: "relative",
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: 84, // == ADD_FIELD_COLUMN_WIDTH; StyleX needs a literal
    flexShrink: 0,
  },
  addFieldButton: {
    paddingInline: 8,
    paddingBlock: 4,
    fontSize: 11,
    fontWeight: "600",
    borderRadius: 4,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
    },
    backgroundColor: "transparent",
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
    cursor: "pointer",
  },
  /** "+" at the end of the header row, just outside the table. */
  addFieldCompactWrapper: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
  },
  plusMark: {
    position: "relative",
    width: 13,
    height: 13,
  },
  plusBar: {
    position: "absolute",
    borderRadius: 1,
    backgroundColor: { default: "#aeaeb2", "@media (prefers-color-scheme: dark)": "#5a5a60" },
  },
  plusAcross: {
    left: 0,
    right: 0,
    top: 5.75,
    height: 1.5,
  },
  plusDown: {
    top: 0,
    bottom: 0,
    left: 5.75,
    width: 1.5,
  },
  addFieldCompact: {
    width: 30,
    height: 30,
    // The "+" in the middle of its square: on native a button's text sits
    // at its top unless it's centred.
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    fontSize: 18,
    lineHeight: "18px",
    borderRadius: 6,
    borderWidth: 0,
    cursor: "pointer",
    backgroundColor: {
      default: "transparent",
      ":hover": { default: "#ececf0", "@media (prefers-color-scheme: dark)": "#1f1f23" },
    },
    // A place a column could go, as "+ New row" is a place a row could:
    // faint at rest, full strength under the pointer.
    color: {
      default: "#aeaeb2",
      ":hover": "#1c1c1e",
      "@media (prefers-color-scheme: dark)": { default: "#5a5a60", ":hover": "#f5f5f7" },
    },
  },
  fieldNameInput: {
    fontSize: 14,
  },
  typeGrid: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  typeRow: {
    display: "flex",
    flexDirection: "row",
    gap: 4,
  },
  typeSpacer: { opacity: 0, cursor: "default" },
  // An equal share whatever the padding: the basis counts the whole box.
  typeCell: {
    boxSizing: "border-box",
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  typeChoice: {
    paddingInline: 8,
    paddingBlock: 6,
    fontSize: 12,
    textAlign: "start",
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    cursor: "pointer",
    borderColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#2c2c31",
    },
    backgroundColor: "transparent",
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  typeChoiceOn: {
    borderColor: "#0a84ff",
    backgroundColor: {
      default: "#eaf3ff",
      "@media (prefers-color-scheme: dark)": "#0f2744",
    },
  },
  errorText: {
    fontSize: 11,
    color: {
      default: "#c00",
      "@media (prefers-color-scheme: dark)": "#ff6b6b",
    },
  },
  /** Formulas are code-shaped: monospace keeps brackets and operators legible. */
  formulaInput: {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  warnText: {
    fontSize: 11,
    color: {
      default: "#9a6700",
      "@media (prefers-color-scheme: dark)": "#e3b341",
    },
  },
  inputRow: {
    display: "flex",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
  },
  inputName: {
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  resultRow: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#2c2c30",
    },
    fontWeight: "600",
  },
  previewRow: {
    fontWeight: "600",
    color: {
      default: "#0a84ff",
      "@media (prefers-color-scheme: dark)": "#4aa3ff",
    },
  },
  linkButton: {
    alignSelf: "flex-start",
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    fontSize: 11,
    cursor: "pointer",
    color: {
      default: "#0a84ff",
      "@media (prefers-color-scheme: dark)": "#4aa3ff",
    },
  },
  /** Plain explanatory text; hintText is for code-shaped content. */
  noteText: {
    fontSize: 11,
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
  hintText: {
    fontSize: 11,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    color: {
      default: "#6e6e73",
      "@media (prefers-color-scheme: dark)": "#8a8a93",
    },
  },
});


/** numeric, text or true/false — what a formula's type change actually changes. */

/**
 * The line under a formula box: why it can't be saved, what might go
 * wrong, or — once it compiles — exactly what the file will hold. Showing
 * the stored form keeps D29's two notations honest: what you typed is a
 * convenience, the bracketed form is the formula. When what was typed
 * already is the stored form, the line would only repeat it (#76).
 */
function FormulaStatus({ result, typed }: { result: CompileResult | null; typed: string }) {
  if (result === null) return null;
  const status = formulaStatus(result, typed);
  if (status.kind === "error") return <html.span style={styles.errorText}>{status.message}</html.span>;
  return (
    <>
      {status.warnings.map((w) => (
        <html.span key={w} style={styles.warnText}>
          {w}
        </html.span>
      ))}
      {status.storedAs === undefined ? null : <html.span style={styles.hintText}>Stored as {status.storedAs}</html.span>}
    </>
  );
}

// ---- display formats (SPEC section 2, "Field format")



/**
 * Choose how a column's values are shown — never what is stored. Values
 * stay raw (SPEC section 2); `format` is a token from a closed vocabulary
 * that any reader renders with Intl. Currency is an ISO 4217 code, so a
 * .table written here reads the same in any app that follows the spec.
 */
function FormatPicker({
  field,
  fields,
  onUpdate,
}: {
  field: Field;
  fields: Field[];
  onUpdate: (patch: Partial<Field>) => void;
}) {
  const display = useDisplaySettings();
  const state = formatState(field, fields, display);
  if (!state) return null;
  const { kind, digits, code, notes } = state;
  const shown = state.choices;
  const choose = (next: string) => onUpdate(state.choose(next));
  return (
    <>
      <html.span style={styles.label}>Format</html.span>
      <Select
        value={kind}
        options={shown.map((o) => ({ value: o.value, label: o.label }))}
        onChange={choose}
        style={styles.input}
      />
      {(kind === "decimal" || kind === "scientific") && (
        <Select
          value={String(digits)}
          options={DECIMAL_PLACES.map((d) => ({
            value: String(d),
            label: `${d} decimal place${d === 1 ? "" : "s"}`,
          }))}
          onChange={(next) => onUpdate(kind === "decimal" ? state.decimal(Number(next)) : state.scientific(Number(next)))}
          style={styles.input}
        />
      )}
      {kind === "currency" && (
        <Select
          value={code}
          options={currencyCodes().map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))}
          onChange={(next) => onUpdate(state.currency(next))}
          style={styles.input}
        />
      )}
      {state.takesParens && (
        <html.div style={styles.checkRow}>
          <Toggle role="setting" checked={state.parens} onChange={(on) => onUpdate(state.setParens(on))} style={styles.checkRow}>
            Negatives in brackets
          </Toggle>
        </html.div>
      )}
      {notes.map((n) => (
        <html.span key={n.text} style={n.kind === "warn" ? styles.warnText : styles.noteText}>
          {n.text}
        </html.span>
      ))}
    </>
  );
}


interface SchemaFieldEditorProps {
  field: Field;
  fieldIndex: number;
  totalFields: number;
  align?: "left" | "right";
  /**
   * Trigger element's viewport-relative rect — produced by
   * `measureAnchor()`. `{ top, left, width, height }` rather than the
   * web-only DOMRect shape so the same prop works on native.
   */
  anchorRect: AnchorRect;
  onUpdate: (patch: Partial<Field>) => void;
  onAddEnumValue: (value: string) => void;
  /** Remove a choice (the host asks first when rows hold it). Absent: choices can't be removed. */
  onRemoveEnumValue?: (value: string) => void;
  /** Delete the field (the host asks first). Absent: no delete. */
  onDelete?: () => void;
  onMove: (delta: -1 | 1) => void;
  onClose: () => void;
  /**
   * Cancel, where the host puts the table's schema back as the settings
   * opened (`onRestoreSchema`). Absent: the editor puts its field back
   * itself, through onUpdate and onMove.
   */
  onCancel?: () => void;
  /** The table's fields, so a formula can warn about a name that doesn't exist. */
  fields?: Field[];
  /**
   * Rename the field: its name (the key formulas read it by) becomes `to`
   * everywhere it's used. Absent: the name is shown, not edited.
   */
  onRename?: (to: string) => void;
  /** The sheet, when the view shows coordinates: `=B7` can be typed and is shown (D34). */
  grid?: Grid;
  /**
   * No row holds a value in this field (every row known, none of them with one). Its type can then
   * be switched, as nothing held has to be read again as another type (#519).
   */
  empty?: boolean;
}

const POPOVER_WIDTH = 280;
const POPOVER_GAP = 6;
/** Below this much room, a popover opens on whichever side has more. */
const POPOVER_COMFORTABLE_HEIGHT = 360;
const VIEWPORT_MARGIN = 8;

/**
 * Which side of its trigger a popover opens on, and how tall it may be.
 *
 * A popover opened below a trigger near the bottom of the window runs
 * off-screen, taking its buttons with it — the "+ Field" popover did,
 * and its Add button couldn't be clicked. So it opens below when there's
 * comfortable room (or more room than above), otherwise above; and it is
 * capped at the room on that side, scrolling rather than overflowing.
 */
function placePopover(anchor: AnchorRect, viewportHeight: number) {
  const below = viewportHeight - (anchor.top + anchor.height) - POPOVER_GAP - VIEWPORT_MARGIN;
  const above = anchor.top - POPOVER_GAP - VIEWPORT_MARGIN;
  const openBelow = below >= POPOVER_COMFORTABLE_HEIGHT || below >= above;
  return openBelow
    ? { below: true as const, top: anchor.top + anchor.height + POPOVER_GAP, maxHeight: Math.max(120, below) }
    : { below: false as const, bottom: viewportHeight - anchor.top + POPOVER_GAP, maxHeight: Math.max(120, above) };
}

export function SchemaFieldEditor({
  field,
  fieldIndex,
  totalFields,
  align = "left",
  anchorRect,
  onUpdate,
  onAddEnumValue,
  onRemoveEnumValue,
  onDelete,
  onMove,
  onClose,
  onCancel,
  fields,
  onRename,
  grid,
  empty,
}: SchemaFieldEditorProps) {
  const { Sheet: SheetControl, SettingsForm } = usePlatformControls();
  const display = useDisplaySettings();
  const [enumDraft, setEnumDraft] = useState("");
  // Cancelled: what's typed and not yet taken goes with the rest.
  const cancelled = useRef(false);
  // The field as it opened, for Cancel to put back: its changes are made as
  // they're chosen, and Done keeps them.
  const [before] = useState(field);
  const [beforeIndex] = useState(fieldIndex);
  const cancel = () => {
    cancelled.current = true;
    if (onCancel) return onCancel();
    // A rename isn't put back here: it changed more than this field (Undo takes it back whole).
    const { name: _renamed, ...patch } = revertPatch(before, field);
    if (Object.keys(patch).length > 0) onUpdate(patch);
    for (const delta of movesBack(beforeIndex, fieldIndex)) onMove(delta);
    onClose();
  };
  // A formula is shown in the app's chosen syntax, typed in either, and
  // saved in the stored form (D29, #76). Only a field that is already
  // computed shows this: turning a stored field into a formula would drop
  // its data, and schemas only grow.
  const { formulaSyntax } = useDisplaySettings();
  const rtl = useDirection() === "rtl";
  const [formulaDraft, setFormulaDraft] = useState(() =>
    field.computed ? printFormula(field.computed.expr, { grid, syntax: formulaSyntax }) : "",
  );
  const formulaEdit = field.computed ? fieldFormula(field, fields ?? [], formulaDraft, grid) : null;
  const formula = formulaEdit?.compiled ?? null;
  const formulaChanged = formulaEdit?.save !== undefined;
  const saveFormula = () => {
    if (formulaEdit?.save) onUpdate(formulaEdit.save);
  };
  // The name, as it's being typed; renamed on Enter or on leaving the box, when it can be.
  const [nameDraft, setNameDraft] = useState(field.name);
  // Renamed elsewhere (synced, or by this person's own Enter): the box follows only if nothing has been typed
  // in it since, so a name being typed is never wiped by a change from another device.
  const shownName = useRef(field.name);
  useEffect(() => {
    const was = shownName.current;
    shownName.current = field.name;
    setNameDraft((draft) => (draft === was ? field.name : draft));
  }, [field.name]);
  const nameProblem = nameDraft === field.name ? null : renameProblem({ schema: { fields: fields ?? [field] } }, field.name, nameDraft);
  const rename = () => {
    if (onRename && nameDraft !== field.name && nameProblem === null) onRename(nameDraft);
  };
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();

  // Below the trigger when there's room, above it when there isn't.
  const place = placePopover(anchorRect, viewportHeight);
  const anchorRight = anchorRect.left + anchorRect.width;
  const popoverLeft =
    align === "right"
      ? Math.max(8, anchorRight - POPOVER_WIDTH)
      : Math.min(viewportWidth - POPOVER_WIDTH - 8, anchorRect.left);

  // A list field can always gain choices: that's what makes it a multi-select (D35).
  const hasEnum = takesChoices(field);
  // Where its profiles may be: one always is.
  const services = profilesOf(field);

  const setRequired = (next: boolean) => onUpdate(requiredPatch(field, next));

  const submitEnumValue = () => {
    const value = newChoice(field, enumDraft);
    if (value === null) return;
    onAddEnumValue(value);
    setEnumDraft("");
  };

  // Closed any other way (its Close, a click outside, the table left): the name, the formula and a choice typed and not
  // entered are taken, as leaving a cell takes it. A formula that can't be read is kept as typed, its cells saying so (D65).
  const names = (fields ?? []).map((f) => f.name);
  const formulaTyped = field.computed !== undefined && formulaDraft !== printFormula(field.computed.expr, { grid, syntax: formulaSyntax });
  const takeTyped = () => {
    if (formulaTyped) {
      const expr = storedAsTyped(formulaDraft, names, grid);
      if (formulaEdit?.save) saveFormula();
      else if (expr !== field.computed!.expr) onUpdate({ computed: { expr, dialect: FORMULA_DIALECT } });
    }
    submitEnumValue();
    // Last: the others go by the name it has.
    rename();
  };
  useTyped(nameDraft !== field.name || formulaTyped || enumDraft.trim() !== "", { finish: takeTyped, keep: takeTyped }, cancelled);

  // The field's choices written back, each as { value, label?, color? } (SPEC "enum").
  const setChoices = (next: EnumOption[]) => onUpdate(choicesPatch(field, next));
  const choices = hasEnum ? enumOptions(field) : [];
  const moveChoice = (from: number, to: number) => {
    const next = movedChoices(choices, from, to);
    if (next !== choices) setChoices(next);
  };

  const body = (
    <>
        <html.div style={styles.identity}>
          {onRename ? (
            <html.input
              dir="auto"
              type="text"
              aria-label="Name in formulas"
              value={nameDraft}
              onChange={(e: { target: { value: string } }) => setNameDraft(e.target.value)}
              onKeyDown={(e: { key: string }) => {
                if (e.key === "Enter") rename();
                if (e.key === "Escape") setNameDraft(field.name);
              }}
              onBlur={rename}
              style={[styles.input, styles.fieldNameInput, styles.nameInRow]}
            />
          ) : (
            <html.span>{field.name}</html.span>
          )}
          <html.span style={styles.typeBadge}>
            <html.span>{typeShown(field)}</html.span>
            <html.span style={styles.typeBadgeTechnical}>· {field.type}</html.span>
          </html.span>
        </html.div>
        {onRename ? (
          <html.span style={nameProblem ? styles.errorText : styles.noteText}>{nameProblem ?? "Formulas read the field by this name. Renaming it renames it in every formula."}</html.span>
        ) : null}

        {field.computed && (
          <>
            <html.span style={styles.label}>Formula</html.span>
            <html.input
        dir="auto"
              type="text"
              value={formulaDraft}
              onChange={(e: { target: { value: string } }) => setFormulaDraft(e.target.value)}
              onKeyDown={(e: { key: string }) => {
                if (e.key === "Enter") saveFormula();
              }}
              style={[styles.input, styles.formulaInput]}
            />
            <FormulaStatus result={formula} typed={formulaDraft} />
            <html.div style={styles.actionRow}>
              <html.button
                disabled={!formulaChanged}
                onClick={saveFormula}
                style={[styles.button, formulaChanged && styles.primaryButton]}
              >
                Save formula
              </html.button>
            </html.div>
          </>
        )}

        <html.span style={styles.label}>Display title</html.span>
        <html.input
        dir="auto"
          type="text"
          value={field.title ?? ""}
          placeholder={field.name}
          onChange={(e: { target: { value: string } }) =>
            onUpdate({ title: e.target.value || undefined })
          }
          style={styles.input}
        />

        <html.span style={styles.label}>Description</html.span>
        <html.input
        dir="auto"
          type="text"
          value={field.description ?? ""}
          onChange={(e: { target: { value: string } }) =>
            onUpdate({ description: e.target.value || undefined })
          }
          style={styles.input}
        />

        <FormatPicker field={field} fields={fields ?? []} onUpdate={onUpdate} />

        {services.length > 0 && (
          <>
            <html.span style={styles.label}>Services</html.span>
            <Services picked={services} onChange={(s, on) => onUpdate(servicePatch(field, s, on))} />
          </>
        )}

        <html.div style={styles.checkRow}>
          <Toggle role="setting" checked={field.constraints?.required === true} onChange={setRequired} style={styles.checkRow}>
            Required
          </Toggle>
        </html.div>

        <html.div style={styles.checkRow}>
          <Toggle role="setting" checked={field.deprecated === true} onChange={(checked) => onUpdate(deprecatedPatch(checked))} style={styles.checkRow}>
            Deprecated
          </Toggle>
        </html.div>

        {hasEnum && (
          <>
            <html.span style={styles.label}>{field.type === "array" ? "Choices (each item is one of these)" : "Enum values"}</html.span>
            {/* Each choice: its label to rename, its colour, its place, and removing it. */}
            {choices.map((o, i) => (
              <html.div key={o.value} style={styles.choiceRow}>
                <html.input
                  dir="auto"
                  type="text"
                  aria-label={`Label for ${o.value}`}
                  value={o.label ?? o.value}
                  placeholder={o.value}
                  onChange={(e: { target: { value: string } }) => setChoices(choices.map((c, j) => (j === i ? choiceLabel(c, e.target.value) : c)))}
                  style={[styles.input, styles.choiceLabel]}
                />
                <Select
                  value={o.color ?? "none"}
                  options={CHOICE_COLOURS}
                  onChange={(c) => setChoices(choices.map((x, j) => (j === i ? choiceColour(x, c) : x)))}
                  style={[styles.input, styles.choiceColour]}
                />
                <html.button aria-label={`Move ${o.label ?? o.value} up`} disabled={i === 0} onClick={() => moveChoice(i, i - 1)} style={styles.smallButton}>
                  <Icon name="up" size={14} />
                </html.button>
                <html.button aria-label={`Move ${o.label ?? o.value} down`} disabled={i === choices.length - 1} onClick={() => moveChoice(i, i + 1)} style={styles.smallButton}>
                  <Icon name="down" size={14} />
                </html.button>
                {onRemoveEnumValue && (
                  <html.button aria-label={`Remove ${o.label ?? o.value}`} onClick={() => onRemoveEnumValue(o.value)} style={styles.smallButton}>
                    <Icon name="close" size={14} />
                  </html.button>
                )}
              </html.div>
            ))}
            <html.input
        dir="auto"
              type="text"
              value={enumDraft}
              placeholder="Add value, press Enter"
              onChange={(e: { target: { value: string } }) => setEnumDraft(e.target.value)}
              onKeyDown={(e: { key: string }) => {
                if (e.key === "Enter") submitEnumValue();
              }}
              style={styles.input}
            />
          </>
        )}

        <html.span style={styles.label}>
          Alignment <html.span style={styles.typeBadgeTechnical}>
            · auto = {alignLabel(defaultAlignFor(field.type), rtl).toLowerCase()}
          </html.span>
        </html.span>
        <html.div style={styles.alignmentRow}>
          {ALIGN_CHOICES.map((opt) => {
            const isAuto = opt === "auto";
            const isActive = isAuto ? field.align === undefined : field.align === opt;
            return (
              <html.button
                key={opt}
                onClick={() => onUpdate(alignPatch(opt))}
                style={[
                  styles.alignmentButton,
                  isActive && styles.alignmentButtonActive,
                ]}
              >
                {isAuto ? "Auto" : alignLabel(opt, rtl)}
              </html.button>
            );
          })}
        </html.div>

        <html.div style={styles.actionRow}>
          <html.button
            disabled={fieldIndex === 0}
            onClick={() => onMove(-1)}
            style={[styles.button, styles.withIcon]}
          >
            <Icon name="up" size={14} />
            <html.span>Move up</html.span>
          </html.button>
          <html.button
            disabled={fieldIndex >= totalFields - 1}
            onClick={() => onMove(1)}
            style={[styles.button, styles.withIcon]}
          >
            <Icon name="down" size={14} />
            <html.span>Move down</html.span>
          </html.button>
        </html.div>

        {onDelete && (
          <>
            <html.div style={styles.actionRow}>
              <html.button onClick={onDelete} style={[styles.button, styles.dangerButton]}>
                Delete field
              </html.button>
            </html.div>
            <html.span style={styles.noteText}>Its values go with it, from every row.</html.span>
          </>
        )}
    </>
  );

  // The same settings as a platform's own form shows them (iOS).
  const fieldSections = (): SettingsSection[] => {
    // A column with nothing in it can be any type; one holding values keeps its own until they can be
    // read again as another (#519).
    const kind = kindOf(field);
    const retypable = empty === true && kind !== null;
    const nameNote = onRename ? (nameProblem ?? "Formulas read the field by this name. Renaming it renames it in every formula.") : null;
    const typeNote = kind === null ? null : retypable ? null : "The type can be changed while the column is empty.";
    const footer = [nameNote, typeNote].filter((n) => n !== null).join(" ");
    const sections: SettingsSection[] = [
      {
        id: "identity",
        ...(footer ? { footer } : {}),
        rows: [
          onRename
            ? { kind: "text", id: "name", label: "Name", value: nameDraft, onChange: setNameDraft }
            : { kind: "info", id: "name", label: "Stored as", value: field.name },
          retypable
            ? {
                kind: "choice",
                id: "type",
                label: "Type",
                value: kind,
                options: addableChoices()
                  .filter((c) => c.value !== "formula")
                  .map((c) => ({ value: c.value, label: c.label })),
                onChange: (next) => onUpdate(retypePatch(field, next as Exclude<AddableChoice, "formula">)),
              }
            : { kind: "info", id: "type", label: "Type", value: typeShown(field) },
        ],
      },
    ];
    if (field.computed) {
      const status = formula === null ? null : formulaStatus(formula, formulaDraft);
      sections.push({
        id: "formula",
        title: "Formula",
        footer:
          status === null
            ? undefined
            : status.kind === "error"
              ? status.message
              : [...status.warnings, ...(status.storedAs === undefined ? [] : [`Stored as ${status.storedAs}`])].join(" ") || undefined,
        rows: [
          { kind: "text", id: "formula", label: "Formula", value: formulaDraft, onChange: setFormulaDraft },
          { kind: "action", id: "save-formula", label: "Save Formula", disabled: !formulaChanged, onPress: saveFormula },
        ],
      });
    }
    sections.push({
      id: "words",
      rows: [
        { kind: "text", id: "title", label: "Title", placeholder: field.name, value: field.title ?? "", onChange: (t) => onUpdate({ title: t || undefined }) },
        {
          kind: "text",
          id: "description",
          label: "Description",
          placeholder: "None",
          value: field.description ?? "",
          onChange: (d) => onUpdate({ description: d || undefined }),
        },
      ],
    });
    const format = formatState(field, fields ?? [], display);
    if (format) {
      const rows: SettingsRow[] = [
        {
          kind: "choice",
          id: "format",
          label: "Format",
          value: format.kind,
          options: format.choices.map((o) => ({ value: o.value, label: o.label })),
          onChange: (next) => onUpdate(format.choose(next)),
        },
      ];
      if (format.kind === "decimal" || format.kind === "scientific") {
        rows.push({
          kind: "choice",
          id: "digits",
          label: "Decimal places",
          value: String(format.digits),
          options: DECIMAL_PLACES.map((d) => ({ value: String(d), label: String(d) })),
          onChange: (next) => onUpdate(format.kind === "decimal" ? format.decimal(Number(next)) : format.scientific(Number(next))),
        });
      }
      if (format.kind === "currency") {
        rows.push({
          kind: "choice",
          id: "currency",
          label: "Currency",
          value: format.code,
          options: currencyCodes().map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` })),
          onChange: (next) => onUpdate(format.currency(next)),
        });
      }
      if (format.takesParens) {
        rows.push({ kind: "toggle", id: "parens", label: "Negatives in brackets", value: format.parens, onChange: (on) => onUpdate(format.setParens(on)) });
      }
      sections.push({ id: "format", footer: format.notes.map((n) => n.text).join(" ") || undefined, rows });
    }
    sections.push({
      id: "rules",
      rows: [
        { kind: "toggle", id: "required", label: "Required", value: field.constraints?.required === true, onChange: setRequired },
        { kind: "toggle", id: "deprecated", label: "Deprecated", value: field.deprecated === true, onChange: (on) => onUpdate(deprecatedPatch(on)) },
      ],
    });
    if (services.length > 0) {
      sections.push({
        id: "services",
        title: "Services",
        footer: "A profile on any of these is taken.",
        rows: SERVICE_CHOICES.map((s) => ({ kind: "toggle", id: `service-${s.value}`, label: s.label, value: services.includes(s.value), onChange: (on) => onUpdate(servicePatch(field, s.value, on)) })),
      });
    }
    if (hasEnum) {
      const options = enumOptions(field);
      sections.push({
        id: "choices",
        title: "Choices",
        footer: field.type === "array" ? "Each item is one of these." : undefined,
        // Each choice: its label to rename, its colour to change; a swipe
        // removes it and touch and hold drags it into another place.
        onRemove: onRemoveEnumValue ? (i) => options[i] && onRemoveEnumValue(options[i]!.value) : undefined,
        onMove: (from, to) => {
          const next = movedChoices(options, from, to);
          if (next !== options) setChoices(next);
        },
        rows: [
          ...options.map(
            (o, i): SettingsRow => ({
              kind: "compound",
              id: `choice-${o.value}`,
              removeLabel: "Remove",
              parts: [
                {
                  kind: "text",
                  id: `choice-label-${o.value}`,
                  label: o.value,
                  placeholder: o.value,
                  value: o.label ?? o.value,
                  onChange: (t) => setChoices(options.map((c, j) => (j === i ? choiceLabel(c, t) : c))),
                },
                {
                  kind: "choice",
                  id: `choice-color-${o.value}`,
                  label: "Colour",
                  value: o.color ?? "none",
                  options: CHOICE_COLOURS,
                  onChange: (c) => setChoices(options.map((x, j) => (j === i ? choiceColour(x, c) : x))),
                },
              ],
            }),
          ),
          {
            kind: "text",
            // A new id after each added choice: the field starts empty again.
            id: `add-choice-${options.length}`,
            label: "Add Choice",
            placeholder: "Add Choice",
            value: "",
            onChange: setEnumDraft,
            onSubmit: (typed) => {
              const value = newChoice(field, typed);
              if (value === null) return;
              onAddEnumValue(value);
              setEnumDraft("");
            },
          },
        ],
      });
    }
    sections.push({
      id: "alignment",
      title: "Alignment",
      footer: `Auto is ${alignLabel(defaultAlignFor(field.type), rtl).toLowerCase()}.`,
      rows: [
        {
          kind: "choice",
          id: "align",
          label: "Alignment",
          style: "segmented",
          value: field.align ?? "auto",
          options: ALIGN_CHOICES.map((opt) => ({ value: opt, label: opt === "auto" ? "Auto" : alignLabel(opt, rtl) })),
          onChange: (next) => onUpdate(alignPatch(next as (typeof ALIGN_CHOICES)[number])),
        },
      ],
    });
    sections.push({
      id: "order",
      title: "Order",
      rows: [
        { kind: "action", id: "up", label: "Move Up", disabled: fieldIndex === 0, onPress: () => onMove(-1) },
        { kind: "action", id: "down", label: "Move Down", disabled: fieldIndex >= totalFields - 1, onPress: () => onMove(1) },
      ],
    });
    if (onDelete) {
      sections.push({
        id: "delete",
        footer: "Its values go with it, from every row.",
        rows: [{ kind: "action", id: "delete-field", label: "Delete Field", role: "destructive", onPress: onDelete }],
      });
    }
    return sections;
  };

  if (SheetControl.presentsSettings && SettingsForm) {
    // The name and formula are typed into a platform's own fields, which have no "leaving the box"
    // to take them on: Done takes them, as closing the sheet does, and waits while the name can't be.
    const done = () => {
      takeTyped();
      cancelled.current = true;
      onClose();
    };
    return (
      <SheetControl
        size="settings"
        title={field.title ?? field.name}
        cancel={{ label: "Cancel", onPress: cancel }}
        confirm={{ label: "Done", onPress: done, disabled: nameProblem !== null }}
        dismissible
        onDismiss={done}
        fill
      >
        <SettingsForm sections={fieldSections()} />
      </SheetControl>
    );
  }

  // On a phone, the platform's settings sheet, titled with the field and
  // with Done; elsewhere a popover under (or over) the column's heading.
  if (SheetControl.presentsSettings) {
    return (
      <SheetControl
        size="settings"
        title={field.title ?? field.name}
        cancel={{ label: "Cancel", onPress: cancel }}
        confirm={{ label: "Done", onPress: onClose }}
        dismissible
        onDismiss={onClose}
      >
        <html.div style={styles.sheetBody}>{body}</html.div>
      </SheetControl>
    );
  }
  return (
    <Portal>
      {/* Fullscreen backdrop — tap anywhere outside the popover closes it.
          html.button maps to <button> on web and Pressable on native, so
          the same onClick handler wires up correctly. */}
      <html.button onClick={onClose} style={styles.backdrop} />
      <html.div
        style={[
          styles.popover,
          place.below
            ? styles.popoverPosition(place.top, popoverLeft, POPOVER_WIDTH)
            : styles.popoverAbove(place.bottom, popoverLeft, POPOVER_WIDTH),
          styles.popoverMaxHeight(place.maxHeight),
        ]}
      >
        {body}
      </html.div>
    </Portal>
  );
}

interface AddFieldButtonProps {
  existingNames: Set<string>;
  onAdd: (field: Field) => void;
  /** The table's fields: a formula's references are checked against them. */
  fields?: Field[];
  /** The sheet, when the view shows coordinates (D34). */
  grid?: Grid;
  /** A small "+" at the end of the header row, not a labelled button. */
  compact?: boolean;
  /** Labelled, as wide as its label: it sits where it is put, rather than centred in a column's width. */
  hug?: boolean;
  /**
   * Opens the editor from elsewhere — a column's "Insert Field Left", or a
   * toolbar's New Field — each time `id` changes: by `anchor` (the column's
   * header), or by the "+" itself when there's none.
   */
  request?: { id: number; anchor?: AnchorRect } | null;
  /** The editor has closed, a field added or not. */
  onClosed?: () => void;
}


/**
 * A "+" drawn as two bars, centred in its box. On native a text "+" sits
 * where the font puts it, above the middle and by a different amount on
 * each platform; the web's text "+" is centred, and takes its hover colour.
 */
function PlusMark() {
  return (
    <html.div style={styles.plusMark}>
      <html.div style={[styles.plusBar, styles.plusAcross]} />
      <html.div style={[styles.plusBar, styles.plusDown]} />
    </html.div>
  );
}

/** `items` two at a time; the last pair may have one. */
function pairsOf<T>(items: T[]): T[][] {
  const pairs: T[][] = [];
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
  return pairs;
}

export function AddFieldButton({ existingNames, onAdd, fields, grid, compact, hug, request, onClosed }: AddFieldButtonProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<AddableChoice>("string");
  const [formulaDraft, setFormulaDraft] = useState("");
  const { formulaSyntax } = useDisplaySettings();
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  // Ref typed as `unknown` because the underlying instance differs per
  // platform (HTMLButtonElement on web, Pressable view ref on native).
  // measureAnchor() handles the platform-specific measurement internally.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const triggerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nameRef = useRef<any>(null);
  // Whether the name was focused since the editor opened.
  const nameFocused = useRef(false);
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();
  // On a phone, the platform's settings sheet (Cancel, the title, Add), as
  // a field's settings are: a popover under a table at the foot of the
  // screen had its Add button under the keyboard.
  const { Sheet: SheetControl, SettingsForm } = usePlatformControls();
  const inSheet = !!SheetControl.presentsSettings;

  // What's typed is the column's title; its stored key is made from it,
  // never clashing, so there's no "name in use" to fix by hand.
  const trimmed = name.trim();
  // A formula field can only be added once its formula compiles: nothing
  // that can't be stored in the canonical form is ever written (D29).
  // What it's called with nothing typed: shown where the name goes, for typing to take its place.
  const unnamed = nextFieldName(fields ?? []);
  const made = newField({ name: trimmed || unnamed, type, formula: formulaDraft, existing: existingNames, fields: fields ?? [], grid });
  const key = made.key;
  const formula = made.compiled;
  const valid = made.field !== null;

  const close = () => {
    setName("");
    setType("string");
    setFormulaDraft("");
    setOpen(false);
    onClosed?.();
  };

  // Which time it was opened: a sheet is made again for each.
  const [opening, setOpening] = useState(0);
  // Where the "+" is, measured as the finger comes down, so the tap opens the editor with nothing to wait for.
  const measuredAtPress = useRef<AnchorRect | null>(null);
  const measureOnPress = () => {
    measuredAtPress.current = null;
    void measureAnchor(triggerRef.current).then((r) => void (measuredAtPress.current = r));
  };
  const openAt = async (anchor?: AnchorRect) => {
    const ready = anchor ?? measuredAtPress.current;
    measuredAtPress.current = null;
    // A sheet isn't placed by the "+": nothing to measure. A popover is, from the press or (a click with no
    // touch before it, as the web's mouse) measured now, which the web does at once.
    const rect = inSheet ? null : ready ?? (await measureAnchor(triggerRef.current));
    if (rect) setAnchorRect(rect);
    // Pressed while it's meant to be open, its sheet isn't up (a sheet
    // covers the "+"): it's made again rather than left as it was.
    setOpening((n) => n + 1);
    setOpen(true);
  };
  const requestId = request?.id;
  useEffect(() => {
    if (requestId === undefined) return;
    void openAt(request?.anchor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  // Open: typing goes straight into the name, and Escape closes. On a phone the keyboard would cover the types, and
  // the name can be left as it is, so it waits to be tapped.
  useEffect(() => {
    if (!open) {
      nameFocused.current = false;
      return;
    }
    if (!keyboardOnScreen()) focusInput(nameRef.current);
    // React Native has a `window` (its global), but no addEventListener.
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const submit = () => {
    if (!made.field) return;
    onAdd(made.field);
    close();
  };

  // Derive popover position from the anchor rect when open. AnchorRect
  // is {top, left, width, height} — derive right from left+width.
  const anchorRight = anchorRect ? anchorRect.left + anchorRect.width : 0;
  // Near the bottom of the window it opens upwards rather than off-screen.
  const place = anchorRect ? placePopover(anchorRect, viewportHeight) : null;
  // Use viewport width to clamp the left edge so the popover doesn't
  // overflow the right edge of the screen.
  const desiredLeft = Math.max(8, anchorRight - POPOVER_WIDTH);
  const popoverLeft = anchorRect
    ? Math.min(viewportWidth - POPOVER_WIDTH - 8, desiredLeft)
    : 0;

  const choices = addableChoices();

  // The same as `form` below, as a platform's settings form shows it.
  const newFieldSections = (): SettingsSection[] => {
    const status = formula === null ? null : formulaStatus(formula, formulaDraft);
    const sections: SettingsSection[] = [
      {
        id: "name",
        footer: trimmed.length > 0 && key !== trimmed ? `Stored as ${key}` : undefined,
        rows: [{ kind: "text", id: "name", label: "Name", placeholder: unnamed, value: name, autoFocus: !keyboardOnScreen(), onChange: setName }],
      },
      {
        id: "type",
        title: "Type",
        rows: [
          {
            kind: "choice",
            id: "type",
            label: "Type",
            style: "inline",
            value: type,
            options: choices.map((c) => ({ value: c.value, label: c.label })),
            onChange: (next) => setType(next as AddableChoice),
          },
        ],
      },
    ];
    if (type === "formula") {
      sections.push({
        id: "formula",
        title: "Formula",
        footer:
          status === null
            ? undefined
            : status.kind === "error"
              ? status.message
              : [...status.warnings, ...(status.storedAs === undefined ? [] : [`Stored as ${status.storedAs}`])].join(" ") || undefined,
        rows: [
          { kind: "text", id: "formula", label: "Formula", placeholder: formulaPlaceholder(formulaSyntax), value: formulaDraft, onChange: setFormulaDraft },
        ],
      });
    }
    return sections;
  };

  const form = (
    <>
      <html.input
        dir="auto"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          nameRef.current = el;
          // Focused once as it appears: in a popover it can mount
          // after the effect below has run (on native, #281).
          if (el && !nameFocused.current && !keyboardOnScreen()) {
            nameFocused.current = true;
            focusInput(el);
          }
        }}
        type="text"
        value={name}
        aria-label="Field name"
        placeholder={unnamed}
        onChange={(e: { target: { value: string } }) => setName(e.target.value)}
        onKeyDown={(e: { key: string }) => {
          if (e.key === "Enter") submit();
        }}
        style={[styles.input, styles.fieldNameInput]}
      />
      {trimmed.length > 0 && key !== trimmed ? (
        <html.span style={styles.hintText}>Stored as {key}</html.span>
      ) : null}

      <html.span style={styles.label}>Type</html.span>
      <html.div role="radiogroup" aria-label="Field type" style={styles.typeGrid}>
        {/* Two to a row, each an equal share: the same as a two-column
            grid, which React Native doesn't have. A lone last choice
            keeps its half beside an empty one. */}
        {pairsOf(choices).map((pair) => (
          <html.div key={pair[0]!.value} style={styles.typeRow}>
            {pair.map((c) => (
              <html.button
                key={c.value}
                role="radio"
                aria-checked={type === c.value}
                onClick={() => setType(c.value)}
                style={[styles.typeChoice, styles.typeCell, type === c.value && styles.typeChoiceOn]}
              >
                {c.label}
              </html.button>
            ))}
            {pair.length === 1 && (
              // The same box as a choice (its padding and border count
              // in the share), unseen.
              <html.div aria-hidden={true} style={[styles.typeChoice, styles.typeCell, styles.typeSpacer]} />
            )}
          </html.div>
        ))}
      </html.div>

      {type === "formula" && (
        <>
          <html.span style={styles.label}>Formula</html.span>
          <html.input
        dir="auto"
            type="text"
            value={formulaDraft}
            placeholder={formulaPlaceholder(formulaSyntax)}
            onChange={(e: { target: { value: string } }) => setFormulaDraft(e.target.value)}
            onKeyDown={(e: { key: string }) => {
              if (e.key === "Enter") submit();
            }}
            style={[styles.input, styles.formulaInput]}
          />
          <FormulaStatus result={formula} typed={formulaDraft} />
        </>
      )}

    </>
  );

  return (
    <html.div style={compact || hug ? styles.addFieldCompactWrapper : styles.addFieldWrapper}>
      <html.button
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          triggerRef.current = el;
        }}
        aria-label="Add a field"
        onTouchStart={measureOnPress}
        onClick={() => void openAt()}
        style={compact ? styles.addFieldCompact : styles.addFieldButton}
      >
        {compact ? PLATFORM_OS === "web" ? "+" : <PlusMark /> : "+ Field"}
      </html.button>
      {open && inSheet && SettingsForm && (
        // The platform's own form (iOS): the name, the type as a ticked
        // list, and a formula's text with what it makes of it.
        <SheetControl
          key={opening}
          size="settings"
          title="New field"
          cancel={{ label: "Cancel", onPress: close }}
          confirm={{ label: "Add", onPress: submit, disabled: !valid }}
          dismissible
          onDismiss={close}
          fill
        >
          <SettingsForm sections={newFieldSections()} />
        </SheetControl>
      )}
      {open && inSheet && !SettingsForm && (
        <SheetControl
          key={opening}
          size="settings"
          title="New field"
          cancel={{ label: "Cancel", onPress: close }}
          confirm={{ label: "Add", onPress: submit, disabled: !valid }}
          dismissible
          onDismiss={close}
        >
          <html.div style={styles.sheetBody}>{form}</html.div>
        </SheetControl>
      )}
      {open && !inSheet && anchorRect && (
        <Portal>
          <html.button onClick={close} style={styles.backdrop} />
          <html.div
            style={[
              styles.popover,
              place?.below === false
                ? styles.popoverAbove(place.bottom, popoverLeft, POPOVER_WIDTH)
                : styles.popoverPosition(place?.below ? place.top : 0, popoverLeft, POPOVER_WIDTH),
              styles.popoverMaxHeight(place?.maxHeight ?? 400),
            ]}
          >
            {form}
            <html.div style={styles.actionRow}>
              <html.button
                disabled={!valid}
                onClick={submit}
                style={[styles.button, valid && styles.primaryButton]}
              >
                Add field
              </html.button>
              <html.button onClick={close} style={styles.button}>
                Cancel
              </html.button>
            </html.div>
          </html.div>
        </Portal>
      )}
    </html.div>
  );
}

interface FormulaCellPanelProps {
  field: Field;
  /** The row as displayed — computed values already filled in. */
  row: Record<string, unknown>;
  fields: Field[];
  anchorRect: AnchorRect;
  /** Render one of this row's values the way its cell shows it. */
  renderValue: (fieldName: string, value: unknown) => ReactNode;
  /**
   * Save a new formula for the column. Absent when the schema can't be
   * edited here, and the panel is read-only.
   */
  onSave?: (patch: Partial<Field>) => void;
  /** This cell's own formula, when it has one: its row's exception to the column's (D52). */
  own?: string;
  /**
   * Save a formula for this row only, or (null) take this row's back to
   * the column's (D52). Absent: the panel offers only the column's.
   */
  onSaveRow?: (expr: string | null) => void;
  /** Work the table's loops out by repeating, or not (null) (D60). Absent: not offered. */
  onSetIteration?: (iteration: { max: number; change: number } | null) => void;
  /** Open the column's full editor — title, alignment and the rest. */
  onMoreOptions?: () => void;
  onClose: () => void;
  /** The sheet, with this row as `here`, when the view shows coordinates (D34). */
  grid?: Grid;
  /**
   * Every row of the table as stored, so a formula that reads another row
   * previews, and shows that row's input, correctly. Absent: this row only.
   */
  allRows?: Row[];
  /** The other tables, so lookups and linked rows preview too (D36). */
  computeOptions?: ComputeOptions;
  /**
   * The reference to the cell at a point on the page (its column, or its
   * coordinate in a sheet), or null where there's no cell: a click on a
   * cell while the formula waits for one adds it, rather than closing.
   */
  referenceAt?: (x: number, y: number) => string | null;
}

/**
 * What a formula cell is: the column's one formula, what it read in this
 * row, and what it made. A formula belongs to its column (SPEC section 2),
 * so the panel says so and offers to edit the column rather than the cell.
 */
export function FormulaCellPanel({
  field,
  row,
  fields,
  anchorRect,
  renderValue,
  onSave,
  onMoreOptions,
  onClose,
  grid,
  allRows,
  computeOptions,
  referenceAt,
  own,
  onSaveRow,
  onSetIteration,
}: FormulaCellPanelProps) {
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();
  const place = placePopover(anchorRect, viewportHeight);
  const left = Math.max(
    8,
    Math.min(viewportWidth - POPOVER_WIDTH - 8, anchorRect.left + anchorRect.width - POPOVER_WIDTH),
  );
  const stored = field.computed?.expr ?? "";
  const { formulaSyntax } = useDisplaySettings();
  // Edited here, from any cell, as Grist does — but it is the column's
  // formula, so saving says "every row" and every row changes.
  // A row with its own formula opens on it, for this row only (D52).
  const [rowOnly, setRowOnly] = useState(own !== undefined);
  const [draft, setDraft] = useState(() => (own !== undefined ? printFormula(own, { grid, syntax: formulaSyntax }) : formulaDraftOf(field, grid, formulaSyntax)));
  const explained = explainFormula({ field, row, fields, draft, editable: !!onSave, grid, allRows, computeOptions, rowOnly, ...(own !== undefined ? { own } : {}) });
  const { compiled, changed, thisRow, otherRows, preview } = explained;
  // The draft that needs no saving: as it opened, or as last saved.
  const [settled, setSettled] = useState(draft);
  const save = () => {
    if (rowOnly && onSaveRow && explained.saveRow) onSaveRow(explained.saveRow);
    else if (!rowOnly && onSave && explained.save) onSave(explained.save);
    else return;
    ended.current = true;
    setSettled(draft);
  };
  // Nothing typed is waiting: saved, or let go of.
  const ended = useRef(false);
  const type = (text: string) => {
    ended.current = false;
    setDraft(text);
  };
  const before = useRef<(() => void) | null>(null);
  // Escape: what's typed goes, and what was there before it was kept (the app left meanwhile) is put back.
  const cancel = () => {
    ended.current = true;
    before.current?.();
    onClose();
  };
  // Closed any other way (Close, a click outside, the table left): kept as it stands, as any cell's is (D65).
  const keep = () => {
    const expr = storedAsTyped(draft, fields.map((f) => f.name), grid);
    if (rowOnly && onSaveRow) {
      before.current ??= () => onSaveRow(own ?? null);
      onSaveRow(explained.saveRow ?? expr);
    } else if (!rowOnly && onSave) {
      before.current ??= () => onSave({ computed: field.computed });
      onSave(explained.save ?? { computed: { expr, dialect: FORMULA_DIALECT } });
    }
    setSettled(draft);
  };
  useTyped(!!onSave && draft !== settled, { finish: keep, keep }, ended);
  const input = useRef<HTMLInputElement | null>(null);
  // A click outside the panel closes it, unless the formula is waiting for
  // something to work on and the click is on a cell: then the cell's
  // reference goes in at the cursor, as a spreadsheet's formula bar does.
  const outside = (e: { pageX: number; pageY: number }) => {
    const el = input.current;
    if (onSave && referenceAt && el && typeof window !== "undefined") {
      const start = el.selectionStart ?? draft.length;
      const end = el.selectionEnd ?? start;
      if (expectsReference(draft.slice(0, start))) {
        // The page's point, as the window shows it.
        const reference = referenceAt(e.pageX - window.scrollX, e.pageY - window.scrollY);
        if (reference) {
          type(draft.slice(0, start) + reference + draft.slice(end));
          const at = start + reference.length;
          requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(at, at);
          });
          return;
        }
      }
    }
    onClose();
  };

  return (
    <Portal>
      <html.button onClick={outside} style={styles.backdrop} />
      <html.div
        style={[
          styles.popover,
          place.below
            ? styles.popoverPosition(place.top, left, POPOVER_WIDTH)
            : styles.popoverAbove(place.bottom, left, POPOVER_WIDTH),
          styles.popoverMaxHeight(place.maxHeight),
        ]}
      >
        <html.div style={styles.identity}>
          <html.span>{field.title ?? field.name}</html.span>
          <html.span style={styles.typeBadge}>
            <html.span>Formula</html.span>
            <html.span style={styles.typeBadgeTechnical}>{rowOnly ? "· this row" : "· every row"}</html.span>
          </html.span>
        </html.div>

        {onSave ? (
          <>
            <html.input
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ref={input as any}
              dir="auto"
              type="text"
              value={draft}
              onChange={(e: { target: { value: string } }) => type(e.target.value)}
              onKeyDown={(e: { key: string }) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") cancel();
              }}
              style={[styles.input, styles.formulaInput]}
            />
            <FormulaStatus result={compiled} typed={draft} />
            {referenceAt && expectsReference(draft) && <html.span style={styles.hintText}>Click a cell to add it.</html.span>}
          </>
        ) : (
          <>
            <html.span style={[styles.input, styles.formulaInput]}>{printFormula(stored, { grid, syntax: formulaSyntax })}</html.span>
            {formulaSyntax === "stored" ? null : <html.span style={styles.hintText}>Stored as {stored}</html.span>}
          </>
        )}

        {thisRow.length > 0 && (
          <>
            <html.span style={styles.label}>In this row</html.span>
            {thisRow.map((input) => (
              <html.div key={input.field} style={styles.inputRow}>
                <html.span style={styles.inputName}>{input.label}</html.span>
                <html.span>{renderValue(input.field, input.value)}</html.span>
              </html.div>
            ))}
          </>
        )}
        {otherRows.length > 0 && (
          <>
            <html.span style={styles.label}>From other rows</html.span>
            {otherRows.map((r) => (
              <html.div key={`${r.rowId}\u0000${r.field}`} style={styles.inputRow}>
                <html.span style={styles.inputName}>{r.label}</html.span>
                <html.span>{renderValue(r.field, r.value)}</html.span>
              </html.div>
            ))}
          </>
        )}
        <html.div style={[styles.inputRow, styles.resultRow]}>
          <html.span style={styles.inputName}>Result</html.span>
          <html.span>{renderValue(field.name, row[field.name])}</html.span>
        </html.div>
        {preview && (
          <html.div style={[styles.inputRow, styles.previewRow]}>
            <html.span style={styles.inputName}>After saving</html.span>
            <html.span>{renderValue(field.name, preview.value)}</html.span>
          </html.div>
        )}

        {onSaveRow && onSave && (
          <html.div style={styles.checkRow}>
            <Toggle role="setting" checked={rowOnly} onChange={setRowOnly} style={styles.checkRow}>
              This row only
            </Toggle>
          </html.div>
        )}
        <html.span style={styles.noteText}>
          {rowOnly
            ? "A formula for this row only. Every other row is worked out by the column's."
            : own !== undefined
              ? "This row has a formula of its own; the column's is shown. Saving it for every row leaves this row's as it is."
              : "One formula for the whole column. Every row is worked out the same way."}
        </html.span>
        {explained.loops && onSetIteration && (
          <>
            <html.span style={styles.noteText}>{loopNote(explained.loops)}</html.span>
            <html.button onClick={() => onSetIteration(explained.loops === "stuck" ? LOOP_ITERATION : null)} style={styles.linkButton}>
              {explained.loops === "stuck" ? "Repeat until it settles" : "Stop repeating"}
            </html.button>
          </>
        )}

        <html.div style={styles.actionRow}>
          {onSave && (
            <html.button
              disabled={!changed}
              onClick={save}
              style={[styles.button, changed && styles.primaryButton]}
            >
              {rowOnly ? "Save for this row" : "Save for every row"}
            </html.button>
          )}
          {own !== undefined && onSaveRow && (
            <html.button
              onClick={() => {
                ended.current = true;
                onSaveRow(null);
              }}
              style={styles.button}
            >
              Use the column's formula
            </html.button>
          )}
          <html.button onClick={onClose} style={styles.button}>
            Close
          </html.button>
        </html.div>
        {onMoreOptions && (
          <html.button onClick={onMoreOptions} style={styles.linkButton}>
            More options…
          </html.button>
        )}
      </html.div>
    </Portal>
  );
}
