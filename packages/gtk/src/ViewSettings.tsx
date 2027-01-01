// A view's settings on GTK, as a libadwaita preferences dialog: its name
// and layout, the field a board, calendar or gallery is drawn from, whether
// a table is a sheet, its grouping, filters and sorts (SPEC section 4).
// The rules (which layouts a table can use, what a new filter starts as,
// that a sort drops a dragged order) are table-ui/shared's viewEdit, as
// the web panel's are; the props are the same `ViewSettingsProps`.

import type * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import {
  AdwActionRow,
  AdwButtonRow,
  AdwComboRow,
  AdwDialog,
  AdwEntryRow,
  AdwHeaderBar,
  AdwPreferencesGroup,
  AdwPreferencesPage,
  AdwSwitchRow,
  AdwToolbarView,
} from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkDropDown, GtkEntry, GtkImage, GtkListBoxRow, GtkTextBuffer, GtkTextView } from "@gtkx/jsx/gtk";
import { chartPatch, chartSettings, type ChartBucket, type ChartType, type Field, type FilterOperator, type View, type ViewFilter, type ViewFormSection, type ViewLayout, type ViewSort, type ViewTotal } from "@workspace.sh/table-core";
import {
  aboutSections,
  aboutSummary,
  copyPatch,
  copyRows,
  deleteSectionPatch,
  fileChanged,
  personalNote,
  sectionPatch,
  type SettingsRow,
  type TextFiles,
  OPERATOR_LABELS,
  RULE_COLORS,
  choiceOptions,
  RULE_COLOR_CHOICES,
  hiddenRowsText,
  frozenColumnsOf,
  frozenOptions,
  frozenPatch,
  frozenRowsOf,
  frozenRowOptions,
  frozenRowsPatch,
  colorRulesOf,
  colorRulesPatch,
  conditionPatch,
  conditionalQuestions,
  earlierQuestions,
  moveCondition,
  newCondition,
  questionConditions,
  colorTargetPatch,
  newColorRule,
  withColorRule,
  withFirstCondition,
  filterOnField,
  filtersPatch,
  filterValueFrom,
  filterValueText,
  filterWithOperator,
  layoutOptions,
  layoutPatch,
  moveQuestion,
  NEW_QUESTION,
  QUESTION_KINDS,
  questionField,
  type QuestionDraft,
  type QuestionKind,
  questionColumns,
  questionLabel,
  questionShownPatch,
  questionsNote,
  questionWordsPatch,
  COUNTRY_NOTE,
  phoneCountryChoices,
  SERVICE_CHOICES,
  takesPhone,
  withService,
  newFilter,
  newSort,
  operatorsFor,
  picksChoice,
  sortsPatch,
  moveSort,
  takesValue,
  viewFieldChoices,
  type ViewSettingsProps,
  sheetPatch,
  orderNote,
  shownColumns,
  columnShownPatch,
  TOTAL_NAMES,
  totalKindsFor,
  CHART_BUCKET_LABELS,
  CHART_BUCKETS,
  CHART_TOTALS,
  CHART_TYPE_LABELS,
  CHART_TYPES,
  chartBucket,
  ANSWERS_NOTE,
  answersInChoice,
  chartFields,
  chartType,
  chartYPatch,
} from "@workspace.sh/table-ui/shared";
import { choiceFactory } from "./choiceFactory.js";
import { StringList } from "./StringList.js";
import { startAt } from "./startAt.js";
import { growWithText } from "./textHeight.js";
import { useDark } from "./theme.js";
import { useSelected } from "./useSelected.js";
import { useEffect, useRef, useState } from "react";
import { useDisplaySettings, useTyped } from "@workspace.sh/table-ui/shared";
import { TypedRow } from "./TypedRow.js";

const label = (f: Field) => f.title ?? f.name;

/**
 * A combo row over string values. A combo row can't disable an entry, so
 * only what can be chosen is offered; `none` adds an empty first choice.
 */
function Choice({
  title,
  subtitle,
  options,
  value,
  none,
  onChange,
}: {
  title: string;
  subtitle?: string;
  options: { value: string; label: string; color?: string }[];
  value: string | undefined;
  none?: string;
  onChange: (value: string | undefined) => void;
}) {
  const all = none !== undefined ? [{ value: "", label: none }, ...options] : options;
  const at = Math.max(0, all.findIndex((o) => o.value === (value ?? "")));
  const dark = useDark();
  const ref = useSelected<Adw.ComboRow>(at, all.map((o) => o.label).join("\u0000"));
  return (
    <AdwComboRow
      ref={ref}
      title={title}
      subtitle={subtitle}
      {...choiceFactory(all, dark)}
      model={<StringList strings={all.map((o) => o.label)} />}
      selected={at}
      onNotifySelected={(index) => {
        if (index === null || index === at || !all[index]) return;
        onChange(all[index].value || undefined);
      }}
    />
  );
}

/** A small drop-down, for a filter's or sort's parts in one row. */
function Pick({ options, value, onChange, tooltip }: { options: { value: string; label: string; color?: string }[]; value: string; onChange: (value: string) => void; tooltip: string }) {
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const dark = useDark();
  const ref = useSelected<Gtk.DropDown>(at, options.map((o) => o.label).join("\u0000"));
  return (
    <GtkDropDown
      ref={ref}
      tooltipText={tooltip}
      {...choiceFactory(options, dark)}
      valign={Gtk.Align.CENTER}
      selected={at}
      model={<StringList strings={options.map((o) => o.label)} />}
      onNotifySelected={(index) => {
        if (index === null || index === at || !options[index]) return;
        onChange(options[index].value);
      }}
    />
  );
}

function FilterRow({ filter, fields, onChange, onRemove }: { filter: ViewFilter; fields: Field[]; onChange: (next: ViewFilter) => void; onRemove: () => void }) {
  const field = fields.find((f) => f.name === filter.field);
  // What's typed, kept as typed, so "1," on the way to "1, 2" isn't
  // tidied away under the cursor. The stored value follows it.
  const [draft, setDraft] = useState(() => filterValueText(filter.value));
  return (
    <AdwActionRow title="Where" activatable={false}
      suffix={
        <GtkBox spacing={6} valign={Gtk.Align.CENTER}>
          <Pick
            tooltip="Field"
            options={fields.map((f) => ({ value: f.name, label: label(f) }))}
            value={filter.field}
            onChange={(name) => {
              const next = fields.find((f) => f.name === name);
              if (!next) return;
              setDraft("");
              onChange(filterOnField(filter, next));
            }}
          />
          <Pick
            tooltip="Condition"
            options={operatorsFor(field).map((op) => ({ value: op, label: OPERATOR_LABELS[op] }))}
            value={filter.operator}
            onChange={(op) => onChange(filterWithOperator(filter, field, op as FilterOperator, draft))}
          />
          {takesValue(filter.operator) ? (
            picksChoice(field, filter.operator) ? (
              <Pick
                tooltip="Value"
                options={[{ value: "", label: "Choose…" }, ...choiceOptions(field)]}
                value={String(filter.value ?? "")}
                onChange={(v) => onChange({ ...filter, value: v })}
              />
            ) : (
              <GtkEntry
                text={draft}
                widthChars={10}
                valign={Gtk.Align.CENTER}
                placeholderText={filter.operator === "in" || filter.operator === "not_in" ? "a, b, c" : "Value"}
                onChanged={(e) => {
                  const text = e.getText();
                  if (text === draft) return;
                  setDraft(text);
                  onChange({ ...filter, value: filterValueFrom(field, filter.operator, text) });
                }}
              />
            )
          ) : null}
          <GtkButton iconName="list-remove-symbolic" cssClasses={["flat", "circular"]} valign={Gtk.Align.CENTER} tooltipText="Remove Filter" onClicked={onRemove} />
        </GtkBox>
      }
    />
  );
}

function SortRow({
  sort,
  fields,
  onChange,
  onRemove,
  onEarlier,
  onLater,
}: {
  sort: ViewSort;
  fields: Field[];
  onChange: (next: ViewSort) => void;
  onRemove: () => void;
  /** Sort by this before the one above it; absent for the first. */
  onEarlier?: () => void;
  /** After the one below it; absent for the last. */
  onLater?: () => void;
}) {
  return (
    <AdwActionRow title="By" activatable={false}
      suffix={
        <GtkBox spacing={6} valign={Gtk.Align.CENTER}>
          <Pick tooltip="Field" options={fields.map((f) => ({ value: f.name, label: label(f) }))} value={sort.field} onChange={(name) => onChange({ ...sort, field: name })} />
          <Pick
            tooltip="Direction"
            options={[
              { value: "asc", label: "Ascending" },
              { value: "desc", label: "Descending" },
            ]}
            value={sort.direction}
            onChange={(d) => onChange({ ...sort, direction: d as "asc" | "desc" })}
          />
          <GtkButton iconName="go-up-symbolic" cssClasses={["flat", "circular"]} valign={Gtk.Align.CENTER} tooltipText="Sort Earlier" sensitive={!!onEarlier} onClicked={() => onEarlier?.()} />
          <GtkButton iconName="go-down-symbolic" cssClasses={["flat", "circular"]} valign={Gtk.Align.CENTER} tooltipText="Sort Later" sensitive={!!onLater} onClicked={() => onLater?.()} />
          <GtkButton iconName="list-remove-symbolic" cssClasses={["flat", "circular"]} valign={Gtk.Align.CENTER} tooltipText="Remove Sort" onClicked={onRemove} />
        </GtkBox>
      }
    />
  );
}

/** A settings row that's written once for every platform (table-ui's aboutEdit), as libadwaita's own. */
function PlainRow({ row }: { row: SettingsRow }) {
  switch (row.kind) {
    case "text":
      return row.grows ? <Lines label={row.label} text={row.value} onChange={row.onChange} /> : <Line title={row.label} text={row.value} onChange={row.onChange} />;
    case "choice":
      return <Choice title={row.label} options={row.options} value={row.value} onChange={(v) => row.onChange(v ?? "")} />;
    case "info":
      return <AdwActionRow useMarkup={false} title={row.label} subtitle={row.value} />;
    case "action":
      return <AdwButtonRow useMarkup={false} title={row.label} {...(row.role === "add" ? { startIconName: "list-add-symbolic" } : {})} onActivated={row.onPress} />;
    default:
      return null;
  }
}

/** One line typed: its text is the row's own once seeded, and each change is told. */
function Line({ title, text, onChange }: { title: string; text: string; onChange: (text: string) => void }) {
  const [seed] = useState(text);
  return <AdwEntryRow useMarkup={false} title={title} text={seed} onChanged={(row) => onChange(row.getText())} />;
}

/** Several lines typed, in the group's box. */
function Lines({ label, text, onChange }: { label: string; text: string; onChange: (text: string) => void }) {
  const [seed] = useState(text);
  return (
    <GtkListBoxRow activatable={false} selectable={false}>
      <GtkTextView ref={growWithText} wrapMode={Gtk.WrapMode.WORD_CHAR} acceptsTab={false} topMargin={12} bottomMargin={12} leftMargin={12} rightMargin={12} heightRequest={64} cssClasses={["inline"]} tooltipText={label} accessibleLabel={label}>
        <GtkTextBuffer text={seed} onChanged={(buffer) => onChange(buffer.text)} />
      </GtkTextView>
    </GtkListBoxRow>
  );
}

/** What a form tells people before they send it: who is asking, and the rest, and its longer text. */
function AboutPage({ view, onChange, textFiles }: { view: View; onChange: ViewSettingsProps["onChange"]; textFiles: TextFiles | undefined }) {
  const sections = view.form?.sections ?? [];
  return (
    <AdwPreferencesPage>
      {aboutSections({ view, onChange, openText: () => {} }).map((section) => (
        // A link taken out moves the ones after it up, and a field holds its own text: made again.
        <AdwPreferencesGroup key={section.id === "about-links" ? `${section.id}-${view.form?.about?.links?.length ?? 0}` : section.id} title={section.title} description={section.footer}>
          {section.rows.map((row) => (
            <PlainRow key={row.id} row={row} />
          ))}
        </AdwPreferencesGroup>
      ))}
      {sections
        .filter((s) => s.folded === true)
        .map((s) => (
          <LongerText key={`${s.id}-${s.from?.id ?? ""}`} view={view} section={s} onChange={onChange} files={textFiles} />
        ))}
    </AdwPreferencesPage>
  );
}

/** One piece of the form's folded text, written here or copied from a file beside the table. */
function LongerText({ view, section, onChange, files }: { view: View; section: ViewFormSection; onChange: ViewSettingsProps["onChange"]; files: TextFiles | undefined }) {
  const [found, setFound] = useState<{ files: string[]; now: string | null }>({ files: [], now: null });
  const from = section.from?.file;
  // As it opens: that's when a change to the file is offered.
  useEffect(() => {
    if (!files) return;
    let live = true;
    void Promise.all([files.list().catch(() => []), from === undefined ? null : files.read(from).catch(() => null)]).then(([list, now]) => live && setFound({ files: list, now }));
    return () => {
      live = false;
    };
  }, [files, from]);
  const copy = (file: string) =>
    void files
      ?.read(file)
      .catch(() => null)
      .then((text) => {
        if (text !== null && text.trim()) onChange(copyPatch(view, section.id, file, text));
      });
  return (
    <AdwPreferencesGroup title="Longer Text">
      <Line title="Title" text={section.title ?? ""} onChange={(title) => onChange(sectionPatch(view, section.id, { title }))} />
      <Lines label="Text" text={section.text ?? ""} onChange={(text) => onChange(sectionPatch(view, section.id, { text }))} />
      {copyRows({ section, files: found.files, changed: fileChanged(section, found.now), copy }).map((row) => (
        <PlainRow key={row.id} row={row} />
      ))}
      <AdwButtonRow title="Delete Text" onActivated={() => onChange(deleteSectionPatch(view, section.id))} />
    </AdwPreferencesGroup>
  );
}

export interface GtkViewSettingsProps extends ViewSettingsProps {
  /**
   * Bumped when a change the controls made was refused (a question
   * answered Cancel): a GTK switch or picker keeps what it was set to, so
   * the layout controls are drawn again from the view.
   */
  revision?: number;
}

export function ViewSettings({ view, schema, onChange, onDelete, onClose, onCancel, onArrange, personal, onSaveForEveryone, onReset, onAddField, answersIn, textFiles, revision = 0, askQuestion = 0 }: GtkViewSettingsProps) {
  // What the form tells people: a page of its own, in place of the rest.
  const [aboutOpen, setAboutOpen] = useState(false);
  const { locale } = useDisplaySettings();
  const numbered = view.layout === "form" ? questionColumns(view, schema).filter((q) => q.asked && takesPhone(q.field)).map((q) => q.field) : [];
  const [draft, setDraft] = useState<QuestionDraft | null>(askQuestion > 0 ? NEW_QUESTION : null);
  const madeField = draft && questionField(draft, schema);
  const addQuestion = () => {
    if (!madeField) return;
    onAddField?.(madeField);
    setDraft(null);
  };
  // Cancelled: what's typed and not yet taken goes with the rest. A question written and not added is, as it's closed.
  const cancelled = useRef(false);
  useTyped(!!madeField, { finish: () => madeField && onAddField?.(madeField) }, cancelled);
  const arrange = onArrange ?? onChange;
  const choices = viewFieldChoices(schema);
  const chartable = chartFields(choices.live);
  const chartX = schema.fields.find((f) => f.name === chartSettings(view).x);
  const chartDated = chartX?.type === "date" || chartX?.type === "datetime";
  const shown = shownColumns(view, schema);
  // A switch that was refused (the last column shown) is drawn again as it was.
  const [refused, setRefused] = useState(0);
  const filters = view.filter ?? [];
  const sorts = view.sort ?? [];
  const fieldOptions = (fields: Field[]) => fields.map((f) => ({ value: f.name, label: label(f) }));
  const layouts = layoutOptions(schema, view);

  if (aboutOpen && view.layout === "form") {
    return (
      <AdwDialog title="About This Form" contentWidth={560} contentHeight={640} onClosed={onClose}>
        <AdwToolbarView topBar={<AdwHeaderBar start={<GtkButton iconName="go-previous-symbolic" tooltipText="Back" onClicked={() => setAboutOpen(false)} />} />}>
          <AboutPage view={view} onChange={onChange} textFiles={textFiles} />
        </AdwToolbarView>
      </AdwDialog>
    );
  }

  return (
    <AdwDialog title="View Settings" contentWidth={560} contentHeight={640} onClosed={onClose}>
      {/* Changes are made as they're chosen; Cancel puts the view back as it was when this opened. */}
      <AdwToolbarView topBar={<AdwHeaderBar start={onCancel ? <GtkButton label="Cancel" onClicked={() => ((cancelled.current = true), onCancel())} /> : undefined} />}>
        <AdwPreferencesPage>
          <AdwPreferencesGroup key={revision}>
            <TypedRow title="Name" text={view.name} cancelled={cancelled} onApply={(name) => onChange({ name })} />
            <Choice
              title="Layout"
              options={layouts}
              value={view.layout}
              onChange={(l) => l && onChange(layoutPatch(view, schema, l as ViewLayout))}
            />
            {view.layout === "board" ? (
              <Choice title="Columns From" options={fieldOptions(choices.board)} value={view.board_field} onChange={(f) => onChange({ board_field: f })} />
            ) : null}
            {view.layout === "calendar" ? (
              <Choice title="Dates From" options={fieldOptions(choices.date)} value={view.calendar_field} onChange={(f) => onChange({ calendar_field: f })} />
            ) : null}
            {view.layout === "calendar" ? (
              <Choice title="Ends On" options={fieldOptions(choices.date)} value={view.calendar_end_field} none="Nothing" onChange={(f) => onChange({ calendar_end_field: f })} />
            ) : null}
            {view.layout === "chart" ? (
              <>
                <Choice title="Chart" options={CHART_TYPES.map((t) => ({ value: t, label: CHART_TYPE_LABELS[t] }))} value={chartType(view)} onChange={(t) => t && onChange(chartPatch(view, { type: t as ChartType }, schema))} />
                <Choice title="Categories From" options={fieldOptions(chartable.x)} value={chartSettings(view).x} onChange={(f) => onChange(chartPatch(view, { x: f || undefined }, schema))} />
                {chartDated ? (
                  <Choice title="Dates By" options={CHART_BUCKETS.map((b) => ({ value: b, label: CHART_BUCKET_LABELS[b] }))} value={chartBucket(view)} onChange={(b) => b && onChange(chartPatch(view, { bucket: b as ChartBucket }, schema))} />
                ) : null}
                <Choice title="Measure" options={fieldOptions(chartable.y)} value={chartSettings(view).y?.field} none="Number of Rows" onChange={(f) => onChange(chartYPatch(view, f, undefined, schema))} />
                {chartSettings(view).y ? (
                  <Choice title="Total" options={CHART_TOTALS.map((t) => ({ value: t, label: TOTAL_NAMES[t] }))} value={chartSettings(view).y!.total} onChange={(t) => t && onChange(chartYPatch(view, chartSettings(view).y?.field, t as ViewTotal, schema))} />
                ) : null}
                {chartType(view) !== "pie" ? (
                  <Choice title="Series From" options={fieldOptions(chartable.series)} value={chartSettings(view).series} none="Nothing" onChange={(f) => onChange(chartPatch(view, { series: f || undefined }, schema))} />
                ) : null}
              </>
            ) : null}
            {view.layout === "form" && answersIn !== undefined ? (
              <Choice title="Save Answers In" subtitle={ANSWERS_NOTE} options={answersInChoice(answersIn).options} value={answersIn.table} onChange={(v) => v !== undefined && answersInChoice(answersIn).choose(v)} />
            ) : null}
            {view.layout === "gallery" ? (
              <Choice title="Cards Lead With" options={fieldOptions(choices.live)} value={view.gallery_field} none="Nothing" onChange={(f) => onChange({ gallery_field: f })} />
            ) : null}
            {view.layout === "table" ? (
              <AdwSwitchRow
                title="Sheet"
                subtitle="Letter the columns and number the rows, so formulas can use =B7"
                active={view.coordinates === true}
                onNotifyActive={(active) => {
                  if (active !== (view.coordinates === true)) onChange(sheetPatch(!!active));
                }}
              />
            ) : null}
            {view.layout === "table" ? (
              <>
                <Choice
                  title="Freeze Columns"
                  subtitle="Columns that stay put while the rest scroll across"
                  options={frozenOptions(shown.size).map((o) => ({ ...o, label: o.label.replace(/column/, "Column") }))}
                  value={String(frozenColumnsOf(view))}
                  onChange={(n) => n !== undefined && onChange(frozenPatch(view, Number(n)))}
                />
                <Choice
                  title="Freeze Rows"
                  subtitle="Rows that stay at the top with the header as the rest scroll down"
                  options={frozenRowOptions().map((o) => ({ ...o, label: o.label.replace(/\b(only|row|rows)\b/g, (w) => w[0]!.toUpperCase() + w.slice(1)) }))}
                  value={String(frozenRowsOf(view))}
                  onChange={(n) => n !== undefined && onChange(frozenRowsPatch(view, Number(n)))}
                />
              </>
            ) : null}
            {view.layout === "table" || view.layout === "list" ? (
              <Choice
                title="Group By"
                options={fieldOptions(choices.group)}
                value={view.group?.field}
                none="No Grouping"
                onChange={(f) => arrange({ group: f ? { field: f } : undefined })}
              />
            ) : null}
          </AdwPreferencesGroup>

          {/* Which columns show: the view's own (`fields`), in the table's order. One always does. */}
          {view.layout === "table" || view.layout === "list" ? (
            <AdwPreferencesGroup title="Columns" description={shown.size === 1 ? "One column always shows." : undefined}>
              {schema.fields.map((f) => (
                <AdwSwitchRow
                  key={`${f.name}:${shown.has(f.name)}:${refused}`}
                  title={f.title ?? f.name}
                  active={shown.has(f.name)}
                  onNotifyActive={(active) => {
                    if (!!active === shown.has(f.name)) return;
                    const patch = columnShownPatch(view, schema, f.name, !!active);
                    // The last column can't be hidden: the switch goes back.
                    if (patch) onChange(patch);
                    else setRefused((n) => n + 1);
                  }}
                />
              ))}
            </AdwPreferencesGroup>
          ) : null}

          {/* A total under each column the table shows (SPEC section 4, `totals`), as its footer's cells choose. */}
          {view.layout === "table" ? (
            <AdwPreferencesGroup title="Totals" description="Shown in a row under the table.">
              {(view.fields ?? schema.fields.map((f) => f.name))
                .map((name) => schema.fields.find((f) => f.name === name))
                .filter((f): f is Field => !!f)
                .map((f) => (
                  <Choice
                    key={f.name}
                    title={label(f)}
                    options={totalKindsFor(f).map((k) => ({ value: k, label: TOTAL_NAMES[k] }))}
                    value={view.totals?.[f.name]}
                    none="None"
                    onChange={(kind) => {
                      const next = { ...(view.totals ?? {}) };
                      if (kind) next[f.name] = kind as ViewTotal;
                      else delete next[f.name];
                      onChange({ totals: Object.keys(next).length ? next : undefined });
                    }}
                  />
                ))}
            </AdwPreferencesGroup>
          ) : null}

          {view.layout === "form" ? (
            <AdwPreferencesGroup title="What People Are Told" description={personalNote(view, schema)}>
              <AdwActionRow useMarkup={false} title="About This Form" subtitle={aboutSummary(view, schema)} activatable onActivated={() => setAboutOpen(true)} suffix={<GtkImage iconName="go-next-symbolic" />} />
            </AdwPreferencesGroup>
          ) : null}

          {view.layout === "form" ? (
            <AdwPreferencesGroup title="Questions" description={questionsNote(view, schema, "")}>
              {questionColumns(view, schema).map((q, i, all) => {
                const asked = all.filter((o) => o.asked).length;
                const words = questionLabel(view, q.field);
                const move = (to: number) => {
                  const patch = moveQuestion(view, schema, i, to);
                  if (patch) onChange(patch);
                };
                return (
                  <AdwSwitchRow
                    key={`${q.field.name}:${q.asked}:${refused}`}
                    useMarkup={false}
                    title={q.cannot ? `${words} (can't be asked)` : words}
                    subtitle={q.locked ? "Always asked" : undefined}
                    active={q.asked}
                    sensitive={!q.locked}
                    onNotifyActive={(active) => {
                      if (!!active === q.asked) return;
                      const patch = questionShownPatch(view, schema, q.field.name, !!active);
                      // The last question can't go: the switch goes back.
                      if (patch) onChange(patch);
                      else setRefused((n) => n + 1);
                    }}
                    suffix={
                      q.asked && asked > 1 ? (
                        <GtkBox valign={Gtk.Align.CENTER}>
                          <GtkButton iconName="go-up-symbolic" cssClasses={["flat"]} tooltipText="Ask earlier" sensitive={i > 0} onClicked={() => move(i - 1)} />
                          <GtkButton iconName="go-down-symbolic" cssClasses={["flat"]} tooltipText="Ask later" sensitive={i < asked - 1} onClicked={() => move(i + 1)} />
                        </GtkBox>
                      ) : undefined
                    }
                  />
                );
              })}
              {onAddField && !draft ? <AdwButtonRow title="Add Question" startIconName="list-add-symbolic" onActivated={() => setDraft(NEW_QUESTION)} /> : null}
              {draft ? <Choice title="Answer" options={QUESTION_KINDS} value={draft.kind} onChange={(kind) => kind && setDraft({ ...draft, kind: kind as QuestionKind })} /> : null}
              {draft ? (
                <AdwEntryRow
                  name="new-question"
                  title="Question"
                  text={draft.words}
                  // The cursor starts here, and the settings scroll to it.
                  onMap={startAt}
                  onChanged={(e) => {
                    const words = e.getText();
                    if (words !== draft.words) setDraft({ ...draft, words });
                  }}
                />
              ) : null}
              {draft?.kind === "profile"
                ? SERVICE_CHOICES.map((s) => (
                    <AdwSwitchRow
                      key={`service-${s.value}`}
                      title={s.label}
                      active={draft.services.includes(s.value)}
                      onNotifyActive={(on) => {
                        if (!!on !== draft.services.includes(s.value)) setDraft({ ...draft, services: withService(draft.services, s.value, !!on) });
                      }}
                    />
                  ))
                : null}
              {draft?.kind === "choice" ? (
                <AdwEntryRow
                  title="Choices, with commas between"
                  text={draft.choices}
                  onChanged={(e) => {
                    const choices = e.getText();
                    if (choices !== draft.choices) setDraft({ ...draft, choices });
                  }}
                />
              ) : null}
              {draft ? (
                <AdwActionRow
                  activatable={false}
                  suffix={
                    <GtkBox spacing={6} valign={Gtk.Align.CENTER}>
                      <GtkButton label="Cancel" onClicked={() => setDraft(null)} />
                      <GtkButton name="add-question" label="Add" cssClasses={["suggested-action"]} sensitive={!!madeField} onClicked={addQuestion} />
                    </GtkBox>
                  }
                />
              ) : null}
            </AdwPreferencesGroup>
          ) : null}

          {/* The country of a number typed without one, for each question that takes a number. */}
          {numbered.length > 0 ? (
            <AdwPreferencesGroup title="Country of Phone Numbers" description={COUNTRY_NOTE}>
              {numbered.map((f) => (
                <Choice
                  key={f.name}
                  title={questionLabel(view, f)}
                  options={phoneCountryChoices(locale)}
                  value={view.form?.questions?.[f.name]?.country ?? ""}
                  onChange={(country) => onChange(questionWordsPatch(view, f.name, { country }))}
                />
              ))}
            </AdwPreferencesGroup>
          ) : null}

          {view.layout === "form" ? (
            <AdwPreferencesGroup
              title="Show Only If"
              description="A question here is asked only when the answer above meets its condition."
              headerSuffix={
                <GtkButton
                  iconName="list-add-symbolic"
                  cssClasses={["flat"]}
                  tooltipText="Add Condition"
                  sensitive={newCondition(view, schema) !== null}
                  onClicked={() => {
                    const made = newCondition(view, schema);
                    if (made) onChange(conditionPatch(view, made.question, made.when));
                  }}
                />
              }
            >
              {questionConditions(view).flatMap((c) => {
                const asked = questionConditions(view);
                const open = conditionalQuestions(view, schema).filter((f) => f.name === c.question || !asked.some((o) => o.question === f.name));
                const [first, ...rest] = c.when;
                return [
                  <AdwActionRow key={`ask-${c.question}`} title="Ask" subtitle={rest.length > 0 ? `And ${rest.length} more condition${rest.length === 1 ? "" : "s"}` : undefined} activatable={false}
                    suffix={
                      <Pick
                        tooltip="Question"
                        options={open.map((f) => ({ value: f.name, label: questionLabel(view, f) }))}
                        value={c.question}
                        onChange={(to) => onChange(moveCondition(view, schema, c.question, to))}
                      />
                    }
                  />,
                  <FilterRow
                    key={`when-${c.question}`}
                    filter={first!}
                    fields={earlierQuestions(view, schema, c.question)}
                    onChange={(next) => onChange(conditionPatch(view, c.question, [next, ...rest]))}
                    onRemove={() => onChange(conditionPatch(view, c.question, null))}
                  />,
                ];
              })}
            </AdwPreferencesGroup>
          ) : null}

          {/* A form asks for a new row and shows none: nothing here to filter, colour or sort. */}
          {view.layout !== "form" ? (
            <>
          <AdwPreferencesGroup
            title="Filters"
            headerSuffix={
              <GtkButton
                iconName="list-add-symbolic"
                cssClasses={["flat"]}
                tooltipText="Add Filter"
                onClicked={() => {
                  const made = newFilter(choices.live);
                  if (made) arrange(filtersPatch([...filters, made]));
                }}
              />
            }
          >
            {filters.map((flt, i) => (
              <FilterRow
                key={i}
                filter={flt}
                fields={choices.live}
                onChange={(next) => arrange(filtersPatch(filters.map((f, j) => (j === i ? next : f))))}
                onRemove={() => arrange(filtersPatch(filters.filter((_, j) => j !== i)))}
              />
            ))}
          </AdwPreferencesGroup>

          {hiddenRowsText(view) ? (
            <AdwPreferencesGroup>
              <AdwActionRow title={hiddenRowsText(view)!} activatable={false}
                suffix={
                  <GtkButton label="Show All" valign={Gtk.Align.CENTER} onClicked={() => onChange({ hidden: undefined })} />
                }
              />
            </AdwPreferencesGroup>
          ) : null}

          <AdwPreferencesGroup
            title="Colours"
            description={colorRulesOf(view).length > 1 ? "The first rule that matches a row or cell colours it." : undefined}
            headerSuffix={
              <GtkButton
                iconName="list-add-symbolic"
                cssClasses={["flat"]}
                tooltipText="Add Colour"
                onClicked={() => {
                  const made = newColorRule(choices.live, colorRulesOf(view));
                  if (made) onChange(colorRulesPatch([...colorRulesOf(view), made]));
                }}
              />
            }
          >
            {colorRulesOf(view).flatMap((rule, i) => {
              const set = (next: typeof rule | null) => onChange(colorRulesPatch(withColorRule(colorRulesOf(view), i, next)));
              const first = rule.filter[0] ?? newFilter(choices.live);
              return [
                first ? <FilterRow key={`where-${i}`} filter={first} fields={choices.live} onChange={(next) => set(withFirstCondition(rule, next))} onRemove={() => set(null)} /> : null,
                <AdwActionRow key={`color-${i}`} title="Colour" subtitle={rule.filter.length > 1 ? `And ${rule.filter.length - 1} more condition${rule.filter.length === 2 ? "" : "s"}` : undefined} activatable={false}
                  suffix={
                    <GtkBox spacing={6} valign={Gtk.Align.CENTER}>
                      <Pick
                        tooltip="Colour"
                        options={RULE_COLOR_CHOICES}
                        value={RULE_COLORS.includes(rule.color as never) ? rule.color : "gray"}
                        onChange={(c) => set({ ...rule, color: c })}
                      />
                      <Pick
                        tooltip="What it colours"
                        options={[{ value: "", label: "Whole row" }, ...choices.live.map((f) => ({ value: f.name, label: `${label(f)} only` }))]}
                        value={rule.field ?? ""}
                        onChange={(t) => set(colorTargetPatch(rule, t))}
                      />
                    </GtkBox>
                  }
                />,
              ];
            })}
          </AdwPreferencesGroup>

          <AdwPreferencesGroup
            title="Sorts"
            description={orderNote(view, sorts)}
            headerSuffix={
              <GtkButton
                iconName="list-add-symbolic"
                cssClasses={["flat"]}
                tooltipText="Add Sort"
                onClicked={() => {
                  const made = newSort(choices.live, sorts);
                  if (made) arrange(sortsPatch([...sorts, made]));
                }}
              />
            }
          >
            {sorts.map((srt, i) => (
              <SortRow
                key={i}
                sort={srt}
                fields={choices.live}
                onChange={(next) => arrange(sortsPatch(sorts.map((s, j) => (j === i ? next : s))))}
                onRemove={() => arrange(sortsPatch(sorts.filter((_, j) => j !== i)))}
                onEarlier={i > 0 ? () => arrange(sortsPatch(moveSort(sorts, i, i - 1))) : undefined}
                onLater={i < sorts.length - 1 ? () => arrange(sortsPatch(moveSort(sorts, i, i + 1))) : undefined}
              />
            ))}
          </AdwPreferencesGroup>
            </>
          ) : null}

          {onArrange && personal ? (
            <AdwPreferencesGroup
              description={`Only you see this filter, sort and grouping.${view.coordinates === true ? " Row numbers and formulas follow the view as saved." : ""}`}
            >
              <GtkBox spacing={6}>
                {onSaveForEveryone ? <GtkButton label="Save for Everyone" cssClasses={["suggested-action"]} onClicked={onSaveForEveryone} /> : null}
                {onReset ? <GtkButton label="Reset" onClicked={onReset} /> : null}
              </GtkBox>
            </AdwPreferencesGroup>
          ) : null}

          {onDelete ? (
            <AdwPreferencesGroup>
              <GtkButton label="Delete View" cssClasses={["destructive-action"]} halign={Gtk.Align.START} onClicked={onDelete} />
            </AdwPreferencesGroup>
          ) : null}
        </AdwPreferencesPage>
      </AdwToolbarView>
    </AdwDialog>
  );
}
