// A field's editor and "add a field", on GTK, as libadwaita preference
// dialogs. What they offer and what each change sets come from
// table-ui/shared's fieldEdit (formats, choices, required, formulas, new
// fields' keys), as the web field editor's do.

import type * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import {
  AdwComboRow,
  AdwDialog,
  AdwEntryRow,
  AdwExpanderRow,
  AdwHeaderBar,
  AdwPreferencesGroup,
  AdwPreferencesPage,
  AdwSwitchRow,
  AdwToolbarView,
} from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkLabel } from "@gtkx/jsx/gtk";
import { FORMULA_DIALECT, storedAsTyped, useTyped } from "@workspace.sh/table-ui/shared";
import { defaultAlignFor, enumOptions, profilesOf, renameProblem, type CompileResult, type EnumOption, type Field, type Grid } from "@workspace.sh/table-core";
import {
  addableChoices,
  CHOICE_COLOURS,
  choiceColour,
  choiceLabel,
  choicesPatch,
  movedChoices,
  ALIGN_CHOICES,
  alignLabel,
  alignPatch,
  currencyCodes,
  currencyName,
  fieldFormula,
  formatState,
  formulaStatus,
  friendlyType,
  newChoice,
  newField,
  nextFieldName,
  requiredPatch,
  takesChoices,
  useDirection,
  useDisplaySettings,
  formulaDraftOf,
  type AddableChoice,
  DECIMAL_PLACES,
  deprecatedPatch,
  formulaPlaceholder,
  SERVICE_CHOICES,
  servicePatch,
} from "@workspace.sh/table-ui/shared";
import { useRef, useState } from "react";
import { columnsFor, FormulaEntry } from "./FormulaEntry.js";
import { choiceFactory } from "./choiceFactory.js";
import { StringList } from "./StringList.js";
import { TypedRow } from "./TypedRow.js";
import { useSelected } from "./useSelected.js";
import { pillClass, styles, useDark } from "./theme.js";

/** A combo row over values, showing labels; the selection set once its model is in. */
function Combo({
  title,
  options,
  value,
  onChange,
  search,
}: {
  title: string;
  options: { value: string; label: string; color?: string }[];
  value: string;
  onChange: (value: string) => void;
  search?: boolean;
}) {
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const labels = options.map((o) => o.label);
  const dark = useDark();
  const ref = useSelected<Adw.ComboRow>(at, labels.join("\u0000"));
  return (
    <AdwComboRow
      ref={ref}
      title={title}
      enableSearch={search}
      {...choiceFactory(options, dark)}
      model={<StringList strings={labels} />}
      selected={at}
      onNotifySelected={(index) => {
        if (index === null || index === at || !options[index]) return;
        onChange(options[index].value);
      }}
    />
  );
}

/** A formula's status line, as the web's: why it won't save, its warnings, or what the file will hold. */
function FormulaLine({ compiled, typed }: { compiled: CompileResult | null; typed: string }) {
  if (!compiled) return null;
  const status = formulaStatus(compiled, typed);
  if (status.kind === "error") return <GtkLabel label={status.message} xalign={0} wrap cssClasses={["error", "caption"]} />;
  return (
    <>
      {status.warnings.map((w) => (
        <GtkLabel key={w} label={w} xalign={0} wrap cssClasses={["warning", "caption"]} />
      ))}
      {status.storedAs !== undefined ? <GtkLabel label={`Stored as ${status.storedAs}`} xalign={0} wrap selectable cssClasses={["dim-label", "caption", "monospace"]} /> : null}
    </>
  );
}

export interface FieldEditorProps {
  field: Field;
  /** Where it is among the fields, so it can't move past either end. */
  fieldIndex: number;
  totalFields: number;
  /** The table's fields: formulas are checked against them, and formats inherit from them. */
  fields: Field[];
  onUpdate: (patch: Partial<Field>) => void;
  onAddChoice: (value: string) => void;
  /** Remove a choice; rows holding it lose it. Absent: choices can't be removed here. */
  onRemoveChoice?: (value: string) => void;
  /** Delete the field: the app's Undo brings it back. */
  onDelete?: () => void;
  /** Close, putting the field back as it was when the editor opened. Absent: there's no Cancel. */
  onCancel?: () => void;
  /** Rename the field: its name becomes `to` everywhere it's used. Absent: the name is shown, not edited. */
  onRename?: (to: string) => void;
  onMove: (delta: -1 | 1) => void;
  onClose: () => void;
  /** The sheet, when the view shows coordinates: `=B7` can be typed and is shown (D34). */
  grid?: Grid;
}

export function FieldEditor({ field, fieldIndex, totalFields, fields, onUpdate, onAddChoice, onRemoveChoice, onDelete, onCancel, onRename, onMove, onClose, grid }: FieldEditorProps) {
  // Why the name typed can't be the field's, until it's typed again.
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const display = useDisplaySettings();
  const rtl = useDirection() === "rtl";
  const [choiceDraft, setChoiceDraft] = useState("");
  const [formulaDraft, setFormulaDraft] = useState(() => (field.computed ? formulaDraftOf(field, grid, display.formulaSyntax) : ""));
  const formula = field.computed ? fieldFormula(field, fields, formulaDraft, grid) : null;
  // Cancelled: what's typed and not yet taken goes with the rest. Closed any other way, it's taken.
  const cancelled = useRef(false);
  const formulaTyped = field.computed !== undefined && formulaDraft !== formulaDraftOf(field, grid, display.formulaSyntax);
  const takeTyped = () => {
    if (formulaTyped) onUpdate(formula?.save ?? { computed: { expr: storedAsTyped(formulaDraft, fields.map((f) => f.name), grid), dialect: FORMULA_DIALECT } });
    const choice = newChoice(field, choiceDraft);
    if (choice === null) return;
    onAddChoice(choice);
    setChoiceDraft("");
  };
  useTyped(formulaTyped || choiceDraft.trim() !== "", { finish: takeTyped, keep: takeTyped }, cancelled);
  const format = formatState(field, fields, display);
  const auto = alignLabel(defaultAlignFor(field.type), rtl).toLowerCase();
  const dark = useDark();
  const choices = enumOptions(field);
  const services = profilesOf(field);
  const setChoices = (next: EnumOption[]) => {
    if (next !== choices) onUpdate(choicesPatch(field, next));
  };

  return (
    <AdwDialog title={field.title ?? field.name} contentWidth={520} contentHeight={640} onClosed={onClose}>
      <AdwToolbarView
        topBar={
          // Changes are made as they're chosen; Cancel puts the field back as it was when this opened.
          <AdwHeaderBar start={onCancel ? <GtkButton label="Cancel" onClicked={() => ((cancelled.current = true), onCancel())} /> : undefined} />
        }
      >
        <AdwPreferencesPage>
          <AdwPreferencesGroup
            description={
              onRename
                ? `${field.computed ? "Formula" : friendlyType(field.type)}. ${nameProblem ?? "Formulas read the field by its name: renaming it renames it in every formula."}`
                : `${field.computed ? "Formula" : friendlyType(field.type)} · stored as “${field.name}”`
            }
          >
            {onRename ? (
              <TypedRow
                title="Name"
                text={field.name}
                cssClasses={nameProblem ? ["error"] : []}
                onChange={() => setNameProblem(null)}
                cancelled={cancelled}
                onApply={(to) => {
                  const problem = renameProblem({ schema: { fields } }, field.name, to);
                  if (problem) setNameProblem(problem);
                  else if (to !== field.name) onRename(to);
                }}
              />
            ) : null}
            <TypedRow title="Title" text={field.title ?? ""} cancelled={cancelled} onApply={(text) => onUpdate({ title: text || undefined })} />
            <TypedRow title="Description" text={field.description ?? ""} cancelled={cancelled} onApply={(text) => onUpdate({ description: text || undefined })} />
          </AdwPreferencesGroup>

          {formula ? (
            <AdwPreferencesGroup title="Formula" description="One formula for the whole column.">
              <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={4}>
                <FormulaEntry
                  text={formulaDraft}
                  onChange={setFormulaDraft}
                  onActivate={() => formula.save && onUpdate(formula.save)}
                  error={!formula.compiled.ok}
                  columns={columnsFor(fields, grid, field.name)}
                >
                  <FormulaLine compiled={formula.compiled} typed={formulaDraft} />
                </FormulaEntry>
                <GtkButton
                  label="Save Formula"
                  halign={Gtk.Align.END}
                  cssClasses={["suggested-action"]}
                  sensitive={formula.save !== undefined}
                  onClicked={() => formula.save && onUpdate(formula.save)}
                />
              </GtkBox>
            </AdwPreferencesGroup>
          ) : null}

          <AdwPreferencesGroup title="Display">
            {format ? <Combo title="Format" options={format.choices} value={format.kind} onChange={(v) => onUpdate(format.choose(v))} /> : null}
            {format?.kind === "decimal" || format?.kind === "scientific" ? (
              <Combo
                title="Decimal Places"
                options={DECIMAL_PLACES.map((d) => ({ value: String(d), label: String(d) }))}
                value={String(format.digits)}
                onChange={(v) => onUpdate(format.kind === "decimal" ? format.decimal(Number(v)) : format.scientific(Number(v)))}
              />
            ) : null}
            {format?.kind === "currency" ? (
              <Combo
                title="Currency"
                search
                options={currencyCodes().map((c) => ({ value: c, label: `${c} · ${currencyName(c, display.locale)}` }))}
                value={format.code}
                onChange={(v) => onUpdate(format.currency(v))}
              />
            ) : null}
            {format?.takesParens ? (
              <AdwSwitchRow
                title="Negatives in Brackets"
                active={format.parens}
                onNotifyActive={(on) => {
                  if (!!on !== format.parens) onUpdate(format.setParens(!!on));
                }}
              />
            ) : null}
            <Combo
              title="Alignment"
              options={ALIGN_CHOICES.map((a) => ({ value: a, label: a === "auto" ? `Auto (${auto})` : alignLabel(a, rtl) }))}
              value={field.align ?? "auto"}
              onChange={(v) => onUpdate(alignPatch(v as (typeof ALIGN_CHOICES)[number]))}
            />
          </AdwPreferencesGroup>
          {format && format.notes.length > 0 ? (
            <AdwPreferencesGroup>
              {format.notes.map((n) => (
                <GtkLabel key={n.text} label={n.text} xalign={0} wrap cssClasses={[n.kind === "warn" ? "warning" : "dim-label", "caption"]} />
              ))}
            </AdwPreferencesGroup>
          ) : null}

          {services.length > 0 ? (
            <AdwPreferencesGroup title="Services" description="A profile on any of these is taken. One always is.">
              {SERVICE_CHOICES.map((s) => (
                <AdwSwitchRow
                  key={s.value}
                  title={s.label}
                  active={services.includes(s.value)}
                  sensitive={services.length > 1 || !services.includes(s.value)}
                  onNotifyActive={(on) => {
                    if (!!on !== services.includes(s.value)) onUpdate(servicePatch(field, s.value, !!on));
                  }}
                />
              ))}
            </AdwPreferencesGroup>
          ) : null}

          <AdwPreferencesGroup title="Rules">
            <AdwSwitchRow
              title="Required"
              active={field.constraints?.required === true}
              onNotifyActive={(on) => {
                if (!!on !== (field.constraints?.required === true)) onUpdate(requiredPatch(field, !!on));
              }}
            />
            <AdwSwitchRow
              title="Deprecated"
              subtitle="Hidden from new views; its values stay in the file"
              active={field.deprecated === true}
              onNotifyActive={(on) => {
                if (!!on !== (field.deprecated === true)) onUpdate(deprecatedPatch(!!on));
              }}
            />
          </AdwPreferencesGroup>

          {takesChoices(field) ? (
            <AdwPreferencesGroup title="Choices">
              {/* Each choice: its colour, and opened, its label and colour to change; moved earlier or later, or removed. */}
              {choices.map((o, i) => (
                <AdwExpanderRow
                  key={o.value}
                  title={o.label ?? o.value}
                  subtitle={o.label && o.label !== o.value ? o.value : ""}
                  useMarkup={false}
                  prefix={<GtkBox name="choice-swatch" valign={Gtk.Align.CENTER} cssClasses={[styles.choiceSwatch, pillClass(o.color, dark)]} />}
                  suffix={
                    <GtkBox spacing={2} valign={Gtk.Align.CENTER}>
                      <GtkButton iconName="go-up-symbolic" cssClasses={["flat"]} sensitive={i > 0} tooltipText={`Move ${o.label ?? o.value} Earlier`} onClicked={() => setChoices(movedChoices(choices, i, i - 1))} />
                      <GtkButton
                        iconName="go-down-symbolic"
                        cssClasses={["flat"]}
                        sensitive={i < choices.length - 1}
                        tooltipText={`Move ${o.label ?? o.value} Later`}
                        onClicked={() => setChoices(movedChoices(choices, i, i + 1))}
                      />
                      {onRemoveChoice ? <GtkButton iconName="edit-delete-symbolic" cssClasses={["flat"]} tooltipText={`Remove ${o.label ?? o.value}`} onClicked={() => onRemoveChoice(o.value)} /> : null}
                    </GtkBox>
                  }
                  rows={
                    <>
                      <TypedRow
                        title="Label"
                        text={o.label ?? ""}
                        cancelled={cancelled}
                        onApply={(text) => setChoices(choices.map((c, j) => (j === i ? choiceLabel(c, text) : c)))}
                      />
                      <Combo title="Colour" options={CHOICE_COLOURS} value={o.color ?? "none"} onChange={(c) => setChoices(choices.map((x, j) => (j === i ? choiceColour(x, c) : x)))} />
                    </>
                  }
                />
              ))}
              <AdwEntryRow
                title="Add Choice"
                text={choiceDraft}
                showApplyButton
                onChanged={(row) => setChoiceDraft(row.getText())}
                onApply={(row) => {
                  const value = newChoice(field, row.getText());
                  if (value === null) return;
                  onAddChoice(value);
                  setChoiceDraft("");
                  row.setText("");
                }}
              />
            </AdwPreferencesGroup>
          ) : null}

          <AdwPreferencesGroup title="Position">
            <GtkBox spacing={6}>
              <GtkButton label="Move Earlier" sensitive={fieldIndex > 0} onClicked={() => onMove(-1)} />
              <GtkButton label="Move Later" sensitive={fieldIndex < totalFields - 1} onClicked={() => onMove(1)} />
            </GtkBox>
          </AdwPreferencesGroup>

          {onDelete ? (
            <AdwPreferencesGroup>
              <GtkButton label="Delete Field" cssClasses={["destructive-action"]} halign={Gtk.Align.START} onClicked={onDelete} />
            </AdwPreferencesGroup>
          ) : null}
        </AdwPreferencesPage>
      </AdwToolbarView>
    </AdwDialog>
  );
}

export interface AddFieldProps {
  /** Every field's key, so the new one's never clashes. */
  existing: Set<string>;
  fields: Field[];
  onAdd: (field: Field) => void;
  onClose: () => void;
  grid?: Grid;
}

/** "Add a field": a name ("Field 3" until one is typed over it), a type, and a formula when it's a formula. */
export function AddField({ existing, fields, onAdd, onClose, grid }: AddFieldProps) {
  const { formulaSyntax } = useDisplaySettings();
  const unnamed = nextFieldName(fields);
  const [name, setName] = useState(unnamed);
  const nameRow = useRef<Adw.EntryRow | null>(null);
  const [type, setType] = useState<AddableChoice>("string");
  const [formulaDraft, setFormulaDraft] = useState("");
  const made = newField({ name: name.trim() || unnamed, type, formula: formulaDraft, existing, fields, grid });
  const add = () => {
    if (!made.field) return;
    onAdd(made.field);
    onClose();
  };
  const trimmed = name.trim();

  return (
    <AdwDialog title="Add Field" contentWidth={440} onClosed={onClose}>
      <AdwToolbarView
        topBar={<AdwHeaderBar />}
        bottomBar={
          <GtkBox marginStart={12} marginEnd={12} marginTop={6} marginBottom={12} halign={Gtk.Align.END}>
            <GtkButton label="Add Field" cssClasses={["suggested-action"]} sensitive={made.field !== null} onClicked={add} />
          </GtkBox>
        }
      >
        <AdwPreferencesPage>
          <AdwPreferencesGroup description={trimmed && trimmed !== unnamed && made.key !== trimmed ? `Stored as “${made.key}”` : undefined}>
            <AdwEntryRow
              ref={nameRow}
              title="Name"
              text={unnamed}
              // All of it chosen, the keyboard in it: what's typed takes its place.
              onMap={() => {
                nameRow.current?.grabFocus();
                nameRow.current?.selectRegion(0, -1);
              }}
              onChanged={(row) => setName(row.getText())}
              onEntryActivated={add}
            />
            <Combo title="Type" options={addableChoices()} value={type} onChange={(v) => setType(v as AddableChoice)} />
          </AdwPreferencesGroup>
          {type === "formula" ? (
            <AdwPreferencesGroup title="Formula">
              <FormulaEntry
                text={formulaDraft}
                onChange={setFormulaDraft}
                onActivate={add}
                error={!!made.compiled && !made.compiled.ok}
                placeholder={formulaPlaceholder(formulaSyntax)}
                columns={columnsFor(fields, grid)}
              >
                <FormulaLine compiled={made.compiled} typed={formulaDraft} />
              </FormulaEntry>
            </AdwPreferencesGroup>
          ) : null}
        </AdwPreferencesPage>
      </AdwToolbarView>
    </AdwDialog>
  );
}
