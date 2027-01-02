// A view's settings (#86 step 6): its name and layout, the field a board,
// calendar or gallery is drawn from, whether a table is a sheet, and its
// filters, sorts and grouping (SPEC section 4). Every change is a patch to
// the view; the app keeps it with the table. With `onArrange`, filters,
// sorts and grouping are the reader's own until they save them for
// everyone (D4, D41): the app keeps those outside the table.

import { Fragment, useEffect, useRef, useState } from "react";
import type React from "react";
import { useTyped } from "./typing";
import { html, css } from "react-strict-dom";
import { useDisplaySettings } from "./DisplaySettings";
import { phoneCountryChoices, SERVICE_CHOICES, takesPhone, withService } from "./fieldEdit";
import { Services } from "./SchemaEditor";
import { Select, Toggle, usePlatformControls } from "./PlatformControls";
import type { ChartBucket, ChartType, Field, FilterOperator, TableSchema, View, ViewFilter, ViewFormSection, ViewLayout, ViewSort, ViewTotal } from "@workspace.sh/table-core";
import { TOTAL_NAMES, totalKindsFor } from "./display";
import type { SelectOption, SettingsRow, SettingsSection } from "./controlSlots";
import { chartPatch, chartSettings } from "@workspace.sh/table-core";

import {
  OPERATOR_LABELS,
  filterOnField,
  filtersPatch,
  filterValueFrom,
  filterValueText,
  filterWithOperator,
  layoutOptions,
  layoutPatch,
  unfinishedCondition,
  addTextPatch,
  deleteSectionPatch,
  askLine,
  moveLine,
  ONE_QUESTION,
  questionLines,
  NEW_TEXT,
  sectionName,
  sectionPatch,
  textConditionFields,
  editedWords,
  formLinks,
  linkWords,
  newLink,
  plainWords,
  unlinkAt,
  type LinkDraft,
  type TextDraft,
  columnWords,
  conditionFor,
  FORM_PAGES,
  FORM_TEXTS,
  formPagesNote,
  formPagesOf,
  formPagesPatch,
  formTextPatch,
  formTextPlaceholder,
  questionWordsPatch,
  COUNTRY_NOTE,
  NEW_QUESTION,
  QUESTION_KINDS,
  questionField,
  type QuestionDraft,
  type QuestionKind,
  questionColumns,
  type ListedQuestion,
  type QuestionColumn,
  questionLabel,
  questionsNote,
  newFilter,
  newSort,
  operatorsFor,
  picksChoice,
  sortsPatch,
  moveSort,
  shownColumns,
  columnShownPatch,
  takesValue,
  viewFieldChoices,
  sheetNote,
  sheetPatch,
  orderNote,
  RULE_COLORS,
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
  questionConditions,
  colorTargetPatch,
  newColorRule,
  withColorRule,
  withFirstCondition,
  CHART_BUCKET_LABELS,
  CHART_TOTALS,
  CHART_TYPE_LABELS,
  chartFields,
  chartYPatch,
  ANSWERS_NOTE,
  answersInChoice,
} from "./viewEdit";
import { aboutSections, aboutSummary, copyPatch, copyRows, fileChanged, personalNote, type TextFiles } from "./aboutEdit";
import { CHART_BUCKETS, CHART_TYPES, chartBucket, chartType } from "./chart";

import { choiceOptions, type ChoicePictures } from "./choiceLook";
import { useChoicePictures } from "./useChoicePictures";
export type { ViewSettingsProps } from "./viewEdit";
import type { ViewSettingsProps } from "./viewEdit";
import { Icon } from "./internal/Icon";
import { PLATFORM_OS } from "./internal/platformOS";


/** A form's questions and its text, as they're listed, and changing them. */
interface QuestionLines {
  list: ListedQuestion[];
  /** The question that couldn't be switched off, being the only one. */
  refused: string | null;
  ask: (name: string, on: boolean) => void;
  move: (from: number, to: number) => void;
}

/** Said on a question's row when its condition can't be used yet. */
const NEEDS_VALUE = "Condition needs a value";

export function ViewSettings({
  view,
  schema,
  onChange,
  onDelete,
  onClose,
  onCancel,
  onArrange,
  personal,
  onSaveForEveryone,
  onReset,
  sheetReaders,
  onAddField,
  askQuestion = 0,
  answersIn,
  textFiles,
}: ViewSettingsProps) {
  // A question being added.
  const { locale } = useDisplaySettings();
  const [draft, setDraft] = useState<QuestionDraft | null>(askQuestion > 0 ? NEW_QUESTION : null);
  // Asked for again with this already open (a Mac's inspector stays): a question being written is kept.
  useEffect(() => {
    if (askQuestion > 0) setDraft((was) => was ?? NEW_QUESTION);
  }, [askQuestion]);
  // Where each question and piece of text is listed, kept while this is open: switching one off doesn't move it.
  const [order, setOrder] = useState<readonly string[]>([]);
  // The question that was switched off and couldn't be, being the only one.
  const [refused, setRefused] = useState<string | null>(null);
  const lines: QuestionLines = {
    list: questionLines(view, schema, order),
    refused,
    ask: (name, on) => {
      const change = askLine(view, schema, order, name, on);
      setRefused(change || on ? null : name);
      if (!change) return;
      setOrder(change.order);
      onChange(change.patch);
    },
    move: (from, to) => {
      const change = moveLine(view, schema, order, from, to);
      if (!change) return;
      setOrder(change.order);
      onChange(change.patch);
    },
  };
  // The question whose wording and condition are open, in place of the list.
  const [editing, setEditing] = useState<string | null>(null);
  const opened = view.layout === "form" && editing ? questionColumns(view, schema).find((q) => q.field.name === editing && !q.cannot)?.field : undefined;
  const madeField = draft && questionField(draft, schema);
  const addQuestion = () => {
    if (!madeField) return;
    onAddField?.(madeField);
    // The next one opens in its place, so the keyboard and the sheet stay as they are.
    setDraft(NEW_QUESTION);
  };
  // A piece of text being written, and the one whose page is open.
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [editingText, setEditingText] = useState<string | null>(null);
  // A link being made in one of the form's fields.
  const [linking, setLinking] = useState<LinkDraft | null>(null);
  const openedText = view.layout === "form" && editingText !== null ? view.form?.sections?.find((s) => s.id === editingText) : undefined;
  // What the form tells people: its page, in place of the list.
  const [aboutOpen, setAboutOpen] = useState(false);
  const openedAbout = aboutOpen && view.layout === "form";
  const copying = useCopying(openedText, textFiles, (id, file, text) => onChange(copyPatch(view, id, file, text)));
  const textPatch = textDraft && addTextPatch(view, textDraft);
  const addText = () => {
    if (!textPatch) return;
    onChange(textPatch);
    setTextDraft(null);
  };
  const addingText: AddingText = { draft: textDraft, ready: !!textPatch, set: setTextDraft, add: addText };
  // Done keeps a question written and not yet added, and so does leaving the table; Cancel drops it with the rest.
  const ended = useRef(false);
  const takeTyped = () => {
    if (madeField) onAddField?.(madeField);
    // Text written and not yet added is kept too.
    if (textDraft) {
      const patch = addTextPatch(view, textDraft);
      if (patch) onChange(patch);
    }
  };
  const done = () => {
    ended.current = true;
    takeTyped();
    onClose?.();
  };
  const cancel = onCancel && (() => {
    ended.current = true;
    onCancel();
  });
  useTyped(!!madeField || !!textPatch, { finish: takeTyped }, ended);
  // Typed in again, where the settings stay open after Done (a Mac's inspector).
  useEffect(() => {
    ended.current = false;
  }, [draft, textDraft]);
  // Words with nothing to make a column of yet (a choice with no options): Done waits.
  const unfinished = !!draft && draft.words.trim() !== "" && !madeField;
  const adding: AddingQuestion | undefined = onAddField ? { draft, ready: !!madeField, set: setDraft, add: addQuestion } : undefined;
  const { Sheet: SheetControl, SettingsForm } = usePlatformControls();
  const pictures = useChoicePictures(PLATFORM_OS);
  const arrange = onArrange ?? onChange;
  const choices = viewFieldChoices(schema);
  const live = choices.live;
  const byName = new Map(schema.fields.map((f) => [f.name, f]));
  const label = (f: Field) => f.title ?? f.name;
  const filters = view.filter ?? [];
  const sorts = view.sort ?? [];

  const setLayout = (layout: ViewLayout) => onChange(layoutPatch(view, schema, layout));
  const setFilters = (next: ViewFilter[]) => arrange(filtersPatch(next));
  const setSorts = (next: ViewSort[]) => arrange(sortsPatch(next));
  // Which columns show is the view's own (its `fields`), not a personal arrangement.
  const showsColumns = view.layout === "table" || view.layout === "list";
  const shown = shownColumns(view, schema);
  const setShown = (name: string, on: boolean) => {
    const patch = columnShownPatch(view, schema, name, on);
    if (patch) onChange(patch);
  };

  const dateFields = choices.date;
  const chartable = chartFields(live);
  const chartX = live.find((f) => f.name === chartSettings(view).x);
  const chartDated = chartX?.type === "date" || chartX?.type === "datetime";
  const boardFields = choices.board;

  const body = (
    <>

      <html.div style={styles.fields}>
        <FieldRow label="Name">
          <html.input
            type="text"
            value={view.name}
            onChange={(e: { target: { value: string } }) => onChange({ name: e.target.value })}
            style={[styles.input, styles.textInput]}
          />
        </FieldRow>

        <FieldRow label="Layout">
        <Select
          value={view.layout}
          options={layoutOptions(schema, view)}
          onChange={(next) => setLayout(next as ViewLayout)}
          style={styles.input}
        />
        </FieldRow>

        {view.layout === "board" && (
          <FieldRow label="Columns from">
            <FieldSelect fields={boardFields} value={view.board_field} onChange={(f) => onChange({ board_field: f })} />
          </FieldRow>
        )}
        {view.layout === "calendar" && (
          <FieldRow label="Dates from">
            <FieldSelect fields={dateFields} value={view.calendar_field} onChange={(f) => onChange({ calendar_field: f })} />
          </FieldRow>
        )}
        {view.layout === "calendar" && (
          <FieldRow label="Ends on">
            <FieldSelect fields={dateFields} value={view.calendar_end_field} none="Nothing" onChange={(f) => onChange({ calendar_end_field: f || undefined })} />
          </FieldRow>
        )}
        {view.layout === "chart" && (
          <>
            <FieldRow label="Chart">
              <Select value={chartType(view)} options={CHART_TYPES.map((t) => ({ value: t, label: CHART_TYPE_LABELS[t] }))} onChange={(t) => onChange(chartPatch(view, { type: t as ChartType }, schema))} style={styles.input} />
            </FieldRow>
            <FieldRow label="Categories from">
              <FieldSelect fields={chartable.x} value={chartSettings(view).x} onChange={(f) => onChange(chartPatch(view, { x: f || undefined }, schema))} />
            </FieldRow>
            {chartDated && (
              <FieldRow label="Dates by">
                <Select value={chartBucket(view)} options={CHART_BUCKETS.map((b) => ({ value: b, label: CHART_BUCKET_LABELS[b] }))} onChange={(b) => onChange(chartPatch(view, { bucket: b as ChartBucket }, schema))} style={styles.input} />
              </FieldRow>
            )}
            <FieldRow label="Measure">
              <FieldSelect fields={chartable.y} value={chartSettings(view).y?.field} none="Number of rows" onChange={(f) => onChange(chartYPatch(view, f || undefined, undefined, schema))} />
            </FieldRow>
            {chartSettings(view).y && (
              <FieldRow label="Total">
                <Select value={chartSettings(view).y!.total} options={CHART_TOTALS.map((t) => ({ value: t, label: TOTAL_NAMES[t] }))} onChange={(t) => onChange(chartYPatch(view, chartSettings(view).y!.field, t as ViewTotal, schema))} style={styles.input} />
              </FieldRow>
            )}
            {chartType(view) !== "pie" && (
              <FieldRow label="Series from">
                <FieldSelect fields={chartable.series} value={chartSettings(view).series} none="Nothing" onChange={(f) => onChange(chartPatch(view, { series: f || undefined }, schema))} />
              </FieldRow>
            )}
          </>
        )}
        {view.layout === "gallery" && (
          <FieldRow label="Card lead">
            <FieldSelect
              fields={live}
              value={view.gallery_field}
              none="Nothing"
              onChange={(f) => onChange({ gallery_field: f })}
            />
          </FieldRow>
        )}
        {view.layout === "form" && answersIn !== undefined && (
          <FieldRow label="Save answers in">
            <Select value={answersIn.table} options={answersInChoice(answersIn).options} onChange={answersInChoice(answersIn).choose} style={styles.input} />
          </FieldRow>
        )}
        {view.layout === "table" && (
          <FieldRow label="Sheet">
            <Toggle
              role="setting"
              checked={view.coordinates === true}
              onChange={(checked) => onChange(sheetPatch(checked))}
              style={styles.check}
            >
              {sheetNote(view, sheetReaders)}
            </Toggle>
          </FieldRow>
        )}
        {view.layout === "table" && (
          <>
            <FieldRow label="Freeze columns">
              <Select
                value={String(frozenColumnsOf(view))}
                options={frozenOptions(shown.size)}
                onChange={(n) => onChange(frozenPatch(view, Number(n)))}
                style={styles.input}
              />
            </FieldRow>
            <FieldRow label="Freeze rows">
              <Select
                value={String(frozenRowsOf(view))}
                options={frozenRowOptions()}
                onChange={(n) => onChange(frozenRowsPatch(view, Number(n)))}
                style={styles.input}
              />
            </FieldRow>
          </>
        )}
        {(view.layout === "table" || view.layout === "list") && (
          <FieldRow label="Group by">
            <FieldSelect
              fields={choices.group}
              value={view.group?.field}
              none="No grouping"
              onChange={(f) => arrange({ group: f ? { field: f } : undefined })}
            />
          </FieldRow>
        )}
      </html.div>

      {showsColumns && (
        <>
          <html.span style={styles.section}>Columns</html.span>
          {schema.fields.map((f) => (
            <Toggle
              key={f.name}
              role="setting"
              checked={shown.has(f.name)}
              onChange={(on) => setShown(f.name, on)}
              style={styles.check}
            >
              {label(f)}
            </Toggle>
          ))}
          {shown.size === 1 && <html.span style={styles.note}>One column always shows.</html.span>}
        </>
      )}

      {opened && (
        <>
          <html.button style={[styles.add, styles.withIcon]} onClick={() => setEditing(null)}>
            <Icon name="back" size={13} />
            <html.span>Questions</html.span>
          </html.button>
          <html.span style={styles.section}>{questionLabel(view, opened)}</html.span>
          <FieldRow label="Wording">
            <html.input type="text" aria-label="Wording" placeholder={opened.title ?? columnWords(opened.name)} value={view.form?.questions?.[opened.name]?.label ?? ""} onChange={(e: { target: { value: string } }) => onChange(questionWordsPatch(view, opened.name, { label: e.target.value }))} style={[styles.input, styles.textInput]} />
          </FieldRow>
          <FieldRow label="Help">
            <html.input type="text" aria-label="Help" placeholder="Said under the question" value={view.form?.questions?.[opened.name]?.help ?? ""} onChange={(e: { target: { value: string } }) => onChange(questionWordsPatch(view, opened.name, { help: e.target.value }))} style={[styles.input, styles.textInput]} />
          </FieldRow>
          <FieldRow label="Required">
            {opened.constraints?.required ? (
              <html.span style={styles.note}>Every row needs it.</html.span>
            ) : (
              <Toggle role="setting" checked={view.form?.questions?.[opened.name]?.required === true} onChange={(on) => onChange(questionWordsPatch(view, opened.name, { required: on }))} style={styles.check}>
                Must be answered
              </Toggle>
            )}
          </FieldRow>
          {takesPhone(opened) && (
            <FieldRow label="Country">
              <Select value={view.form?.questions?.[opened.name]?.country ?? ""} options={phoneCountryChoices(locale)} onChange={(country) => onChange(questionWordsPatch(view, opened.name, { country }))} style={styles.input} />
              <html.span style={styles.note}>{COUNTRY_NOTE}</html.span>
            </FieldRow>
          )}
          {view.fields?.includes(opened.name) && (
            <>
              <html.span style={styles.section}>Show Only If</html.span>
              {questionConditions(view)
                .filter((c) => c.question === opened.name)
                .map((c) => {
                  const [first, ...rest] = c.when;
                  return (
                    <html.div key={c.question} style={styles.rule}>
                      <FilterRow
                        filter={first!}
                        // Named as the form asks them, not by their columns' stored names.
                        fields={earlierQuestions(view, schema, c.question).map((f) => ({ ...f, title: questionLabel(view, f) }))}
                        field={byName.get(first!.field)}
                        label={(f) => questionLabel(view, f)}
                        onChange={(next) => onChange(conditionPatch(view, c.question, [next, ...rest]))}
                        onRemove={() => onChange(conditionPatch(view, c.question, null))}
                      />
                      {rest.length > 0 && <html.span style={styles.note}>And {rest.length} more.</html.span>}
                      {c.when.some(unfinishedCondition) && <html.span style={styles.note}>Give it a value. Until then this is asked of everyone.</html.span>}
                    </html.div>
                  );
                })}
              {!questionConditions(view).some((c) => c.question === opened.name) &&
                (conditionFor(view, schema, opened.name) ? (
                  <html.button style={styles.add} onClick={() => onChange(conditionPatch(view, opened.name, conditionFor(view, schema, opened.name)))}>
                    + Add condition
                  </html.button>
                ) : (
                  <html.span style={styles.note}>Asked always: a condition needs a question above, and not one every row needs.</html.span>
                ))}
            </>
          )}
        </>
      )}

      {openedText && (
        <>
          <html.button style={[styles.add, styles.withIcon]} onClick={() => setEditingText(null)}>
            <Icon name="back" size={13} />
            <html.span>{openedAbout ? "About this form" : "Questions"}</html.span>
          </html.button>
          <html.span style={styles.section}>{sectionName(openedText)}</html.span>
          <Rows rows={copying.rows} />
          <FieldRow label="Title">
            <html.input type="text" aria-label="Title" placeholder="No title" value={openedText.title ?? ""} onChange={(e: { target: { value: string } }) => onChange(sectionPatch(view, openedText.id, { title: e.target.value }))} style={[styles.input, styles.textInput]} />
          </FieldRow>
          <FieldRow label="Text">
            <html.textarea aria-label="Text" rows={4} value={plainWords(openedText.text ?? "")} onChange={(e: { target: { value: string } }) => onChange(sectionPatch(view, openedText.id, { text: editedWords(openedText.text ?? "", e.target.value) }))} style={[styles.input, styles.textInput]} />
          </FieldRow>
          <Links field={`text-${openedText.id}`} markdown={openedText.text ?? ""} view={view} not={openedText.id} draft={linking} onDraft={setLinking} onChange={(text) => onChange(sectionPatch(view, openedText.id, { text }))} />
          {openedText.title ? (
            <FieldRow label="Folded">
              <Toggle role="setting" checked={openedText.folded === true} onChange={(on) => onChange(sectionPatch(view, openedText.id, { folded: on }))} style={styles.check}>
                Only the title until it's opened
              </Toggle>
            </FieldRow>
          ) : null}
          <html.span style={styles.section}>Show Only If</html.span>
          {openedText.when?.[0] ? (
            <html.div style={styles.rule}>
              <FilterRow
                filter={openedText.when[0]}
                fields={textConditionFields(view, schema).map((f) => ({ ...f, title: questionLabel(view, f) }))}
                field={byName.get(openedText.when[0].field)}
                label={(f) => questionLabel(view, f)}
                onChange={(next) => onChange(sectionPatch(view, openedText.id, { when: [next, ...openedText.when!.slice(1)] }))}
                onRemove={() => onChange(sectionPatch(view, openedText.id, { when: null }))}
              />
              {openedText.when.length > 1 && <html.span style={styles.note}>And {openedText.when.length - 1} more.</html.span>}
              {openedText.when.some(unfinishedCondition) && <html.span style={styles.note}>Give it a value. Until then this is always shown.</html.span>}
            </html.div>
          ) : textConditionFields(view, schema).length > 0 ? (
            <html.button style={styles.add} onClick={() => onChange(sectionPatch(view, openedText.id, { when: [newFilter(textConditionFields(view, schema))!] }))}>
              + Add condition
            </html.button>
          ) : null}
          <html.button
            style={styles.add}
            onClick={() => {
              setEditingText(null);
              onChange(deleteSectionPatch(view, openedText.id));
            }}
          >
            Delete text
          </html.button>
        </>
      )}

      {openedAbout && !openedText && (
        <>
          <html.button style={[styles.add, styles.withIcon]} onClick={() => setAboutOpen(false)}>
            <Icon name="back" size={13} />
            <html.span>Questions</html.span>
          </html.button>
          {aboutSections({ view, onChange, openText: setEditingText }).map((section) => (
            <Fragment key={section.id}>
              <html.span style={styles.section}>{section.title}</html.span>
              <Rows rows={section.rows} />
              {section.footer ? <html.span style={styles.note}>{section.footer}</html.span> : null}
            </Fragment>
          ))}
        </>
      )}

      {view.layout === "form" && !opened && !openedText && !openedAbout && (
        <>
          <html.span style={styles.section}>What people are told</html.span>
          <Rows rows={aboutRows(view, schema, () => setAboutOpen(true))} />
          {personalNote(view, schema) ? <html.span style={styles.note}>{personalNote(view, schema)}</html.span> : null}
          <html.span style={styles.section}>Questions</html.span>
          {lines.list.map((line, i) => {
            const count = lines.list.length;
            const move = (to: number) => lines.move(i, to);
            const arrows = (words: string) =>
              count > 1 && (
                <>
                  <html.button style={[styles.remove, i === 0 && styles.off]} aria-label={`Move ${words} earlier`} disabled={i === 0} onClick={() => move(i - 1)}>
                    <Icon name="up" />
                  </html.button>
                  <html.button style={[styles.remove, i === count - 1 && styles.off]} aria-label={`Move ${words} later`} disabled={i === count - 1} onClick={() => move(i + 1)}>
                    <Icon name="down" />
                  </html.button>
                </>
              );
            if (line.kind === "text") {
              const words = sectionName(line.section);
              return (
                <html.div key={`#${line.section.id}`} style={styles.row}>
                  <html.span style={styles.check}>{words}</html.span>
                  <html.span style={styles.note}>Text</html.span>
                  <html.button style={styles.remove} aria-label={`Edit ${words}`} onClick={() => setEditingText(line.section.id)}>
                    <Icon name="edit" />
                  </html.button>
                  {arrows(words)}
                </html.div>
              );
            }
            const q = line.column;
            const name = q.field.name;
            const words = questionLabel(view, q.field);
            return (
              <html.div key={name} style={styles.row}>
                <Toggle
                  role="setting"
                  checked={q.asked}
                  readOnly={q.locked}
                  onChange={(on) => lines.ask(name, on)}
                  style={styles.check}
                >
                  {q.cannot ? `${words} (can't be asked)` : q.locked ? `${words} (always asked)` : words}
                </Toggle>
                {questionConditions(view).some((c) => c.question === name && c.when.some(unfinishedCondition)) && <html.span style={styles.note}>{NEEDS_VALUE}</html.span>}
                {lines.refused === name && <html.span style={styles.note}>{ONE_QUESTION}</html.span>}
                {!q.cannot && (
                  <html.button style={styles.remove} aria-label={`Edit ${words}`} onClick={() => setEditing(name)}>
                    <Icon name="edit" />
                  </html.button>
                )}
                {arrows(words)}
              </html.div>
            );
          })}
          <html.span style={styles.note}>{questionsNote(view, schema, "")}</html.span>
          {adding && !draft && (
            <html.button style={styles.add} onClick={() => setDraft(NEW_QUESTION)}>
              + Add question
            </html.button>
          )}
          {adding && draft && (
            <html.div style={styles.rule}>
              <FieldRow label="Answer">
                <Select value={draft.kind} options={QUESTION_KINDS} onChange={(kind) => setDraft({ ...draft, kind: kind as QuestionKind })} style={styles.input} />
              </FieldRow>
              <FieldRow label="Question">
                <html.input
                  type="text"
                  aria-label="Question"
                  value={draft.words}
                  onChange={(e: { target: { value: string } }) => setDraft({ ...draft, words: e.target.value })}
                  onKeyDown={(e: { key: string }) => e.key === "Enter" && addQuestion()}
                  style={[styles.input, styles.textInput]}
                />
              </FieldRow>
              {draft.kind === "profile" && (
                <FieldRow label="Services">
                  <Services picked={draft.services} onChange={(s, on) => setDraft({ ...draft, services: withService(draft.services, s, on) })} />
                </FieldRow>
              )}
              {draft.kind === "choice" && (
                <FieldRow label="Choices">
                  <html.input
                    type="text"
                    aria-label="Choices"
                    placeholder="Yes, No, Maybe"
                    value={draft.choices}
                    onChange={(e: { target: { value: string } }) => setDraft({ ...draft, choices: e.target.value })}
                    onKeyDown={(e: { key: string }) => e.key === "Enter" && addQuestion()}
                    style={[styles.input, styles.textInput]}
                  />
                </FieldRow>
              )}
              <html.div style={styles.row}>
                <html.button style={[styles.add, !madeField && styles.off]} disabled={!madeField} onClick={addQuestion}>
                  Add
                </html.button>
                <html.button style={styles.add} onClick={() => setDraft(null)}>
                  {draft.words ? "Cancel" : "Close"}
                </html.button>
              </html.div>
            </html.div>
          )}

          {!textDraft && (
            <html.button style={styles.add} onClick={() => setTextDraft(NEW_TEXT)}>
              + Add text
            </html.button>
          )}
          {textDraft && (
            <html.div style={styles.rule}>
              <FieldRow label="Title">
                <html.input type="text" aria-label="Title of the text" value={textDraft.title} onChange={(e: { target: { value: string } }) => setTextDraft({ ...textDraft, title: e.target.value })} style={[styles.input, styles.textInput]} />
              </FieldRow>
              <FieldRow label="Text">
                <html.textarea aria-label="Words of the text" rows={3} value={textDraft.text} onChange={(e: { target: { value: string } }) => setTextDraft({ ...textDraft, text: e.target.value })} style={[styles.input, styles.textInput]} />
              </FieldRow>
              <html.div style={styles.row}>
                <html.button style={[styles.add, !textPatch && styles.off]} disabled={!textPatch} onClick={addText}>
                  Add
                </html.button>
                <html.button style={styles.add} onClick={() => setTextDraft(null)}>
                  {textDraft.title || textDraft.text ? "Cancel" : "Close"}
                </html.button>
              </html.div>
            </html.div>
          )}

          <FieldRow label="Show">
            <Select value={formPagesOf(view)} options={[...FORM_PAGES]} onChange={(picked) => onChange(formPagesPatch(view, picked))} style={styles.input} />
          </FieldRow>
          <html.span style={styles.note}>{formPagesNote(view)}</html.span>
          <html.span style={styles.section}>Words</html.span>
          {FORM_TEXTS.map((text) => (
            <Fragment key={text.key}>
            <FieldRow label={text.label}>
              {"grows" in text ? (
                <html.textarea aria-label={text.label} rows={2} placeholder={formTextPlaceholder(view, text.key)} value={LINKING.has(text.key) ? plainWords(view.form?.[text.key] ?? "") : (view.form?.[text.key] ?? "")} onChange={(e: { target: { value: string } }) => onChange(formTextPatch(view, text.key, LINKING.has(text.key) ? editedWords(view.form?.[text.key] ?? "", e.target.value) : e.target.value))} style={[styles.input, styles.textInput]} />
              ) : (
                <html.input type="text" aria-label={text.label} placeholder={formTextPlaceholder(view, text.key)} value={view.form?.[text.key] ?? ""} onChange={(e: { target: { value: string } }) => onChange(formTextPatch(view, text.key, e.target.value))} style={[styles.input, styles.textInput]} />
              )}
            </FieldRow>
            {LINKING.has(text.key) ? <Links field={text.key} markdown={view.form?.[text.key] ?? ""} view={view} draft={linking} onDraft={setLinking} onChange={(next) => onChange(formTextPatch(view, text.key, next))} /> : null}
            </Fragment>
          ))}
        </>
      )}

      {/* A form asks for a new row and shows none: nothing here to filter, colour or sort. */}
      {view.layout !== "form" && (
        <>
      <html.span style={styles.section}>Filter</html.span>
      {filters.map((flt, i) => (
        <FilterRow
          key={i}
          filter={flt}
          fields={live}
          field={byName.get(flt.field)}
          label={label}
          onChange={(next) => setFilters(filters.map((f, j) => (j === i ? next : f)))}
          onRemove={() => setFilters(filters.filter((_, j) => j !== i))}
        />
      ))}
      <html.button
        style={styles.add}
        onClick={() => {
          const made = newFilter(live);
          if (made) setFilters([...filters, made]);
        }}
      >
        + Add filter
      </html.button>
      {filters.length > 1 && <html.span style={styles.note}>Rows must match every filter.</html.span>}
      {hiddenRowsText(view) && (
        <html.div style={styles.row}>
          <html.span style={styles.note}>{hiddenRowsText(view)}</html.span>
          <html.button style={styles.add} onClick={() => onChange({ hidden: undefined })}>
            Show all
          </html.button>
        </html.div>
      )}

      <html.span style={styles.section}>Colours</html.span>
      {colorRulesOf(view).map((rule, i) => {
        const rules = colorRulesOf(view);
        const set = (next: typeof rule | null) => onChange(colorRulesPatch(withColorRule(rules, i, next)));
        const first = rule.filter[0] ?? newFilter(live);
        return (
          <html.div key={i} style={styles.rule}>
            {first && (
              <FilterRow
                filter={first}
                fields={live}
                field={byName.get(first.field)}
                label={label}
                onChange={(next) => set(withFirstCondition(rule, next))}
                onRemove={() => set(null)}
              />
            )}
            <html.div style={styles.row}>
              <Select
                value={RULE_COLORS.includes(rule.color as never) ? rule.color : "gray"}
                options={RULE_COLOR_CHOICES}
                onChange={(next) => set({ ...rule, color: next })}
                style={styles.input}
              />
              <Select
                value={rule.field ?? ""}
                options={[{ value: "", label: "Whole row" }, ...live.map((f) => ({ value: f.name, label: `${label(f)} only` }))]}
                onChange={(next) => set(colorTargetPatch(rule, next))}
                style={styles.input}
              />
              {rule.filter.length > 1 && <html.span style={styles.note}>{`and ${rule.filter.length - 1} more condition${rule.filter.length === 2 ? "" : "s"}`}</html.span>}
            </html.div>
          </html.div>
        );
      })}
      <html.button
        style={styles.add}
        onClick={() => {
          const made = newColorRule(live, colorRulesOf(view));
          if (made) onChange(colorRulesPatch([...colorRulesOf(view), made]));
        }}
      >
        + Add colour
      </html.button>
      {colorRulesOf(view).length > 1 && <html.span style={styles.note}>The first rule that matches a row or cell colours it.</html.span>}

      <html.span style={styles.section}>Sort</html.span>
      {sorts.map((srt, i) => (
        <html.div key={i} style={styles.row}>
          <FieldSelect
            fields={live}
            value={srt.field}
            onChange={(f) => f && setSorts(sorts.map((s, j) => (j === i ? { ...s, field: f } : s)))}
          />
          <Select
            value={srt.direction}
            options={[
              { value: "asc", label: "Ascending" },
              { value: "desc", label: "Descending" },
            ]}
            onChange={(next) =>
              setSorts(sorts.map((s, j) => (j === i ? { ...s, direction: next as "asc" | "desc" } : s)))
            }
            style={styles.input}
          />
          {sorts.length > 1 && (
            <>
              <html.button style={[styles.remove, i === 0 && styles.off]} aria-label="Sort earlier" disabled={i === 0} onClick={() => setSorts(moveSort(sorts, i, i - 1))}>
                <Icon name="up" />
              </html.button>
              <html.button style={[styles.remove, i === sorts.length - 1 && styles.off]} aria-label="Sort later" disabled={i === sorts.length - 1} onClick={() => setSorts(moveSort(sorts, i, i + 1))}>
                <Icon name="down" />
              </html.button>
            </>
          )}
          <html.button style={styles.remove} aria-label="Remove sort" onClick={() => setSorts(sorts.filter((_, j) => j !== i))}>
            <Icon name="close" />
          </html.button>
        </html.div>
      ))}
      <html.button
        style={styles.add}
        onClick={() => {
          const made = newSort(live, sorts);
          if (made) setSorts([...sorts, made]);
        }}
      >
        + Add sort
      </html.button>
      {sorts.length > 1 && <html.span style={styles.note}>The first sort comes first.</html.span>}
      {orderNote(view, sorts) && <html.span style={styles.note}>{orderNote(view, sorts)}</html.span>}
        </>
      )}

      {onArrange && personal && (
        <html.div style={styles.personal} role="status">
          <html.span style={styles.personalText}>
            Only you see this filter, sort and grouping.{view.coordinates === true ? " Row numbers and formulas follow the view as saved." : ""}
          </html.span>
          {onSaveForEveryone && (
            <html.button style={styles.save} onClick={onSaveForEveryone}>
              Save for everyone
            </html.button>
          )}
          {onReset && (
            <html.button style={styles.reset} onClick={onReset}>
              Reset
            </html.button>
          )}
        </html.div>
      )}

      {onDelete && (
        <html.button
          style={styles.delete}
          onClick={onDelete}
        >
          Delete this view
        </html.button>
      )}
    </>
  );

  // Where the platform has a settings form of its own (iOS), the same
  // settings as its sections and rows, drawn its way.
  if (SheetControl.presentsSettings && SettingsForm) {
    return (
      <SheetControl
        size="settings"
        // A question open is a page of its own: its name, and the way back to the list.
        title={opened ? questionLabel(view, opened) : openedText ? sectionName(openedText) : openedAbout ? ABOUT_TITLE : "View settings"}
        cancel={
          opened || openedText || openedAbout
            ? { label: "Back", onPress: () => (opened ? setEditing(null) : openedText ? setEditingText(null) : setAboutOpen(false)), back: true }
            : cancel && { label: "Cancel", onPress: cancel }
        }
        confirm={{ label: "Done", onPress: done, disabled: unfinished }}
        dismissible
        onDismiss={done}
        fill
      >
        <SettingsForm
          sections={viewSettingsSections({ locale, view, schema, onChange, onDelete, arrange, onArrange, personal, onSaveForEveryone, onReset, sheetReaders, answersIn, reorderHint: SettingsForm.reorderHint, lines, adding, editing: opened?.name, onEdit: setEditing, addingText, editingText: openedText?.id, onEditText: setEditingText, linking, onLinking: setLinking, about: openedAbout, onAbout: setAboutOpen, copyRows: copying.rows, pictures })}
        />
      </SheetControl>
    );
  }

  // On a phone, the platform's settings sheet, with Done; elsewhere a panel
  // in the page, with its own heading and close button.
  if (SheetControl.presentsSettings) {
    return (
      <SheetControl
        size="settings"
        title="View settings"
        cancel={cancel && { label: "Cancel", onPress: cancel }}
        confirm={{ label: "Done", onPress: done, disabled: unfinished }}
        dismissible
        onDismiss={done}
      >
        <html.div style={styles.sheetBody}>{body}</html.div>
      </SheetControl>
    );
  }
  return (
    <html.div style={styles.panel} role="dialog" aria-label="View settings">
      <html.div style={styles.row}>
        <html.span style={styles.heading}>View settings</html.span>
        <html.button style={styles.close} onClick={done} aria-label="Close view settings">
          <Icon name="close" />
        </html.button>
      </html.div>
      {body}
    </html.div>
  );
}

function fieldOptions(fields: Field[], none?: string): SelectOption[] {
  return [
    ...(none !== undefined ? [{ value: "", label: none }] : []),
    ...fields.map((f) => ({ value: f.name, label: f.title ?? f.name })),
  ];
}

/** The form's words that can link to its text: what's said once it's sent has none in view. */
const LINKING: ReadonlySet<string> = new Set(["description", "consent"]);

/** What a link's row says it goes to. */
const goesTo = (sections: readonly ViewFormSection[], id: string) => {
  const section = sections.find((s) => s.id === id);
  return `goes to ${section ? sectionName(section) : "text that isn’t there"}`;
};

/** A field's links, each in words with a way to take it off, and making one: nothing of how they're written. */
function Links({ field, markdown, view, not, draft, onDraft, onChange }: { field: string; markdown: string; view: View; not?: string; draft: LinkDraft | null; onDraft: (draft: LinkDraft | null) => void; onChange: (markdown: string) => void }) {
  const all = view.form?.sections ?? [];
  const sections = all.filter((s) => s.id !== not);
  const links = formLinks(markdown);
  const open = draft?.field === field ? draft : null;
  const made = open?.to ? linkWords(markdown, open.words, open.to) : null;
  if (links.length === 0 && sections.length === 0) return null;
  return (
    <>
      {links.map((link, i) => (
        <html.div key={i} style={styles.row}>
          <html.span style={styles.check}>
            “{link.words}” {goesTo(all, link.to)}
          </html.span>
          <html.button style={styles.remove} aria-label={`Remove the link on ${link.words}`} onClick={() => onChange(unlinkAt(markdown, i))}>
            <Icon name="close" />
          </html.button>
        </html.div>
      ))}
      {open ? (
        <html.div style={styles.rule}>
          <FieldRow label="Words">
            <html.input type="text" aria-label="Words to link" placeholder="Which words" value={open.words} onChange={(e: { target: { value: string } }) => onDraft({ ...open, words: e.target.value })} style={[styles.input, styles.textInput]} />
          </FieldRow>
          <FieldRow label="Go to">
            <Select value={open.to} options={[{ value: "", label: "Choose text" }, ...sections.map((s) => ({ value: s.id, label: sectionName(s) }))]} onChange={(to) => onDraft({ ...open, to })} style={styles.input} />
          </FieldRow>
          {open.words.trim() && open.to && made === null ? <html.span style={styles.note}>Those words aren’t there, or are linked already.</html.span> : null}
          <html.div style={styles.row}>
            <html.button
              style={[styles.add, made === null && styles.off]}
              disabled={made === null}
              onClick={() => {
                if (made === null) return;
                onChange(made);
                onDraft(null);
              }}
            >
              Add link
            </html.button>
            <html.button style={styles.add} onClick={() => onDraft(null)}>
              Cancel
            </html.button>
          </html.div>
        </html.div>
      ) : sections.length > 0 ? (
        <html.button style={styles.add} onClick={() => onDraft(newLink(field, markdown, sections))}>
          Link…
        </html.button>
      ) : null}
    </>
  );
}

/** What a form's page of what people are told is called. */
const ABOUT_TITLE = "About This Form";

/** The settings' row that opens it. */
const aboutRows = (view: View, schema: TableSchema, open: () => void): SettingsRow[] => [{ kind: "link", id: "about-form", label: ABOUT_TITLE, value: aboutSummary(view, schema), onPress: open }];

/**
 * Copying a piece of text from a file beside the table. The files are listed, and the one it came from read, as
 * its page opens: that's when a change to it is offered.
 */
function useCopying(section: ViewFormSection | undefined, files: TextFiles | undefined, put: (id: string, file: string, text: string) => void): { rows: SettingsRow[] } {
  const [found, setFound] = useState<{ of: string; files: string[]; now: string | null } | null>(null);
  const id = section?.id;
  const from = section?.from?.file;
  const filesRef = useRef(files);
  filesRef.current = files;
  useEffect(() => {
    const host = filesRef.current;
    if (id === undefined || !host) return;
    let live = true;
    void Promise.all([host.list().catch(() => []), from === undefined ? null : host.read(from).catch(() => null)]).then(([list, now]) => live && setFound({ of: id, files: list, now }));
    return () => {
      live = false;
    };
  }, [id, from]);
  if (!section || !files || found?.of !== section.id) return { rows: [] };
  const copy = (file: string) =>
    void files
      .read(file)
      .catch(() => null)
      .then((text) => {
        if (text === null || !text.trim()) return;
        put(section.id, file, text);
        setFound((was) => was && { ...was, now: text });
      });
  return { rows: copyRows({ section, files: found.files, changed: fileChanged(section, found.now), copy }) };
}

/** Settings rows as the shared layout draws them: the plain kinds, for a page written once for every platform (aboutEdit.ts). */
function Rows({ rows }: { rows: readonly SettingsRow[] }) {
  return (
    <>
      {rows.map((row) => {
        switch (row.kind) {
          case "text":
            return (
              <FieldRow key={row.id} label={row.label}>
                {row.grows ? (
                  <html.textarea aria-label={row.label} rows={2} value={row.value} onChange={(e: { target: { value: string } }) => row.onChange(e.target.value)} style={[styles.input, styles.textInput]} />
                ) : (
                  <html.input type="text" aria-label={row.label} value={row.value} onChange={(e: { target: { value: string } }) => row.onChange(e.target.value)} style={[styles.input, styles.textInput]} />
                )}
              </FieldRow>
            );
          case "choice":
            return (
              <FieldRow key={row.id} label={row.label}>
                <Select value={row.value} label={row.label} options={row.options} onChange={row.onChange} style={styles.input} />
              </FieldRow>
            );
          case "info":
            return (
              <html.span key={row.id} style={styles.note}>
                {row.label} {row.value}
              </html.span>
            );
          case "link":
            return (
              <html.button key={row.id} style={[styles.add, styles.withIcon]} onClick={row.onPress}>
                <html.span>{row.value ? `${row.label} (${row.value})` : row.label}</html.span>
                <Icon name="next" size={13} />
              </html.button>
            );
          case "action":
            return (
              <html.button key={row.id} style={[styles.add, row.disabled === true && styles.off]} disabled={row.disabled} onClick={row.onPress}>
                {row.role === "add" ? `+ ${row.label}` : row.label}
              </html.button>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

/** A piece of text being added, for the settings' form to draw. */
export interface AddingText {
  /** Null until Add Text is pressed. */
  draft: TextDraft | null;
  ready: boolean;
  set: (draft: TextDraft | null) => void;
  add: () => void;
}

/** A question being added, for the settings' form to draw. */
export interface AddingQuestion {
  /** Null until Add Question is pressed. */
  draft: QuestionDraft | null;
  /** Whether there's enough to make its column. */
  ready: boolean;
  set: (draft: QuestionDraft | null) => void;
  add: () => void;
}

/**
 * A view's settings as a platform's settings form shows them: the view
 * itself, the sheet switch with what it means, filters, sorts, the
 * reader's own arrangement, and deleting the view. The same patches as the
 * shared layout makes.
 */
function viewSettingsSections({
  view,
  schema,
  onChange,
  onDelete,
  arrange,
  onArrange,
  personal,
  onSaveForEveryone,
  onReset,
  sheetReaders,
  answersIn,
  lines,
  adding,
  editing,
  onEdit,
  addingText,
  editingText,
  onEditText,
  linking,
  onLinking,
  about,
  onAbout,
  copyRows: copied = [],
  pictures,
  locale,
  reorderHint = "Touch and hold to reorder.",
}: Pick<ViewSettingsProps, "view" | "schema" | "onChange" | "onDelete" | "onArrange" | "personal" | "onSaveForEveryone" | "onReset" | "sheetReaders" | "answersIn"> & {
  arrange: ViewSettingsProps["onChange"];
  locale: string | undefined;
  /** How the form's rows are reordered, said under the sorts: a phone's gesture unless the form says otherwise. */
  reorderHint?: string;
  /** A form's questions and text as they're listed. */
  lines: QuestionLines;
  /** Add Question, where a column can be added. */
  adding?: AddingQuestion;
  /** The question opened in place of the list, and opening one. */
  editing?: string | undefined;
  onEdit?: (question: string | null) => void;
  addingText?: AddingText;
  /** The piece of text opened in place of the list, by its section's id, and opening one. */
  editingText?: string | undefined;
  onEditText?: (id: string | null) => void;
  /** A link being made in one of the form's fields. */
  linking?: LinkDraft | null;
  onLinking?: (draft: LinkDraft | null) => void;
  /** What the form tells people is open in place of the list, and opening it. */
  about?: boolean;
  onAbout?: (open: boolean) => void;
  /** For the open piece of text: copying it from a file. */
  copyRows?: SettingsRow[];
  /** What a filter's choices' pictures are shown from. */
  pictures?: ChoicePictures | undefined;
}): SettingsSection[] {
  const choices = viewFieldChoices(schema);
  const live = choices.live;
  const byName = new Map(schema.fields.map((f) => [f.name, f]));
  const filters = view.filter ?? [];
  const sorts = view.sort ?? [];
  const setFilters = (next: ViewFilter[]) => arrange(filtersPatch(next));
  const setSorts = (next: ViewSort[]) => arrange(sortsPatch(next));
  const rules = colorRulesOf(view);
  const setRules = (next: typeof rules) => onChange(colorRulesPatch(next));
  const choice = (
    id: string,
    label: string,
    value: string | undefined,
    options: SelectOption[],
    onPick: (value: string) => void,
  ): SettingsRow => ({ kind: "choice", id, label, value: value ?? "", options, onChange: onPick });
  // One condition's rows, as a filter, a colour rule and a question each ask one: its field, its condition and its value.
  const conditionParts = (key: string, flt: ViewFilter, set: (next: ViewFilter) => void, from: Field[] = live): SettingsRow[] => {
    const field = byName.get(flt.field);
    const parts: SettingsRow[] = [
      choice(`${key}-field`, "Field", flt.field, fieldOptions(from), (name) => {
        const next = from.find((f) => f.name === name);
        if (next) set(filterOnField(flt, next));
      }),
      choice(
        `${key}-operator`,
        "Condition",
        flt.operator,
        operatorsFor(field).map((op) => ({ value: op, label: OPERATOR_LABELS[op] })),
        (op) => set(filterWithOperator(flt, field, op as FilterOperator, filterValueText(flt.value))),
      ),
    ];
    if (takesValue(flt.operator)) {
      if (picksChoice(field, flt.operator)) {
        parts.push(
          choice(
            `${key}-value`,
            "Value",
            String(flt.value ?? ""),
            [{ value: "", label: "Choose…" }, ...choiceOptions(field, pictures)],
            (value) => set({ ...flt, value }),
          ),
        );
      } else {
        parts.push({
          kind: "text",
          // Its field and condition in the id: a new field starts the value afresh.
          id: `${key}-value-${flt.field}-${flt.operator}`,
          label: "Value",
          value: filterValueText(flt.value),
          placeholder: flt.operator === "in" || flt.operator === "not_in" ? "a, b, c" : "Value",
          onChange: (text) => set({ ...flt, value: filterValueFrom(field, flt.operator, text) }),
        });
      }
    }
    return parts;
  };

  const viewRows: SettingsRow[] = [
    { kind: "text", id: "name", label: "Name", value: view.name, follows: true, onChange: (name) => onChange({ name }) },
    choice("layout", "Layout", view.layout, layoutOptions(schema, view), (next) => onChange(layoutPatch(view, schema, next as ViewLayout))),
  ];
  if (view.layout === "board") {
    viewRows.push(choice("board", "Columns from", view.board_field, fieldOptions(choices.board), (f) => onChange({ board_field: f || undefined })));
  }
  if (view.layout === "calendar") {
    viewRows.push(choice("calendar", "Dates from", view.calendar_field, fieldOptions(choices.date), (f) => onChange({ calendar_field: f || undefined })));
    viewRows.push(choice("calendar-end", "Ends on", view.calendar_end_field, fieldOptions(choices.date, "Nothing"), (f) => onChange({ calendar_end_field: f || undefined })));
  }
  if (view.layout === "chart") {
    const chartable = chartFields(live);
    const x = live.find((f) => f.name === chartSettings(view).x);
    viewRows.push(choice("chart-type", "Chart", chartType(view), CHART_TYPES.map((t) => ({ value: t, label: CHART_TYPE_LABELS[t] })), (t) => onChange(chartPatch(view, { type: t as ChartType }, schema))));
    viewRows.push(choice("chart-x", "Categories from", chartSettings(view).x, fieldOptions(chartable.x), (f) => onChange(chartPatch(view, { x: f || undefined }, schema))));
    if (x?.type === "date" || x?.type === "datetime") {
      viewRows.push(choice("chart-bucket", "Dates by", chartBucket(view), CHART_BUCKETS.map((b) => ({ value: b, label: CHART_BUCKET_LABELS[b] })), (b) => onChange(chartPatch(view, { bucket: b as ChartBucket }, schema))));
    }
    viewRows.push(choice("chart-y", "Measure", chartSettings(view).y?.field, fieldOptions(chartable.y, "Number of rows"), (f) => onChange(chartYPatch(view, f || undefined, undefined, schema))));
    if (chartSettings(view).y) {
      viewRows.push(choice("chart-total", "Total", chartSettings(view).y!.total, CHART_TOTALS.map((t) => ({ value: t, label: TOTAL_NAMES[t] })), (t) => onChange(chartYPatch(view, chartSettings(view).y!.field, t as ViewTotal, schema))));
    }
    if (chartType(view) !== "pie") {
      viewRows.push(choice("chart-series", "Series from", chartSettings(view).series, fieldOptions(chartable.series, "Nothing"), (f) => onChange(chartPatch(view, { series: f || undefined }, schema))));
    }
  }
  if (view.layout === "gallery") {
    viewRows.push(choice("gallery", "Card lead", view.gallery_field, fieldOptions(live, "Nothing"), (f) => onChange({ gallery_field: f || undefined })));
  }
  // No Freeze here yet: iOS and the Mac draw a table edge to edge, with no
  // frozen columns or rows to set (#674).
  if (view.layout === "table" || view.layout === "list") {
    viewRows.push(
      choice("group", "Group by", view.group?.field, fieldOptions(choices.group, "No grouping"), (f) => arrange({ group: f ? { field: f } : undefined })),
    );
  }

  const answers = view.layout === "form" && answersIn !== undefined;
  if (answers) {
    const { options, choose } = answersInChoice(answersIn);
    viewRows.push(choice("answers-table", "Save answers in", answersIn.table, options, choose));
  }
  const sections: SettingsSection[] = [{ id: "view", rows: viewRows, ...(answers ? { footer: ANSWERS_NOTE } : {}) }];

  // Which columns show (the view's `fields`). Absent, all do; one always stays.
  if (view.layout === "table" || view.layout === "list") {
    const shown = shownColumns(view, schema);
    const setShown = (name: string, on: boolean) => {
      const patch = columnShownPatch(view, schema, name, on);
      if (patch) onChange(patch);
    };
    sections.push({
      id: "columns",
      title: "Columns",
      footer: shown.size === 1 ? "One column always shows." : undefined,
      rows: schema.fields.map((f) => ({
        kind: "toggle" as const,
        id: `column-${f.name}`,
        label: f.title ?? f.name,
        value: shown.has(f.name),
        onChange: (on: boolean) => setShown(f.name, on),
      })),
    });
  }

  // A total under each column (SPEC section 4, `totals`), chosen here on a phone.
  if (view.layout === "table") {
    const totals = view.totals ?? {};
    const shownFields = (view.fields ?? schema.fields.map((f) => f.name)).map((n) => byName.get(n)).filter((f): f is Field => !!f);
    sections.push({
      id: "totals",
      title: "Totals",
      footer: "Shown in a row under the table.",
      rows: shownFields.map((f) => {
        const kinds = totalKindsFor(f);
        return choice(
          `total-${f.name}`,
          f.title ?? f.name,
          totals[f.name] ?? "none",
          [{ value: "none", label: "None" }, ...kinds.map((k) => ({ value: k, label: TOTAL_NAMES[k] }))],
          (picked) => {
            const next = { ...totals };
            if (picked === "none") delete next[f.name];
            else next[f.name] = picked as ViewTotal;
            // Written to the view itself: a personal arrangement keeps only
            // filters, sorts and grouping, so a total sent there was dropped.
            onChange({ totals: Object.keys(next).length ? next : undefined });
          },
        );
      }),
    });
  }

  if (view.layout === "table") {
    sections.push({
      id: "sheet",
      footer: sheetNote(view, sheetReaders),
      rows: [{ kind: "toggle", id: "sheet", label: "Sheet", value: view.coordinates === true, onChange: (on) => onChange(sheetPatch(on)) }],
    });
  }

  // What a form asks, in its order (SPEC section 4, "Forms"): the asked ones as
  // rows that move, the rest as switches after them.
  if (view.layout === "form" && editing) return questionPage(editing);
  if (view.layout === "form" && editingText !== undefined) return textPage(editingText);
  if (view.layout === "form" && about) return aboutSections({ view, onChange, ...(onEditText ? { openText: onEditText } : {}) });
  if (view.layout === "form") {
    const personalSaid = personalNote(view, schema);
    if (onAbout) sections.push({ id: "about", title: "What People Are Told", ...(personalSaid ? { footer: personalSaid } : {}), rows: aboutRows(view, schema, () => onAbout(true)) });
    sections.push(questionSection(), { id: "pages", footer: formPagesNote(view), rows: [choice("form-pages", "Show", formPagesOf(view), [...FORM_PAGES], (picked) => onChange(formPagesPatch(view, picked)))] }, wordsSection());
  }
  function wordsSection(): SettingsSection {
    return {
      id: "words",
      title: "Words",
      rows: FORM_TEXTS.flatMap((text): SettingsRow[] => {
        const written = view.form?.[text.key] ?? "";
        const links = LINKING.has(text.key);
        const set = (next: string) => onChange(formTextPatch(view, text.key, next));
        return [
          {
            kind: "text",
            id: `form-${text.key}`,
            label: text.label,
            // The plain words: their links are the rows beneath.
            value: links ? plainWords(written) : written,
            placeholder: formTextPlaceholder(view, text.key),
            ...("grows" in text ? { grows: true } : {}),
            onChange: (value: string) => set(links ? editedWords(written, value) : value),
          },
          ...(links ? linkRows(text.key, written, undefined, set) : []),
        ];
      }),
    };
  }
  /** A field's links, each in words with a way to take it off, and making one: nothing of how they're written. */
  function linkRows(field: string, markdown: string, not: string | undefined, set: (markdown: string) => void): SettingsRow[] {
    const all = view.form?.sections ?? [];
    const sections = all.filter((s) => s.id !== not);
    const rows: SettingsRow[] = formLinks(markdown).map((link, i) => ({ kind: "info", id: `${field}-link-${i}`, label: `“${link.words}”`, value: goesTo(all, link.to), remove: { label: "Remove Link", run: () => set(unlinkAt(markdown, i)) } }));
    if (sections.length === 0 || !onLinking) return rows;
    const open = linking?.field === field ? linking : null;
    if (!open) return [...rows, { kind: "action", id: `${field}-link`, label: "Link…", role: "add", onPress: () => onLinking(newLink(field, markdown, sections)) }];
    const made = open.to ? linkWords(markdown, open.words, open.to) : null;
    return [
      ...rows,
      { kind: "text", id: `${field}-link-words`, label: "Words", value: open.words, placeholder: "Which words", follows: true, onChange: (words) => onLinking({ ...open, words }) },
      choice(`${field}-link-to`, "Go to", open.to, [{ value: "", label: "Choose text" }, ...sections.map((s) => ({ value: s.id, label: sectionName(s) }))], (to) => onLinking({ ...open, to })),
      ...(open.words.trim() && open.to && made === null ? [{ kind: "info" as const, id: `${field}-link-none`, label: "Not found", value: "Those words aren’t there, or are linked already" }] : []),
      {
        kind: "action",
        id: `${field}-link-make`,
        label: "Add Link",
        role: "add",
        disabled: made === null,
        onPress: () => {
          if (made === null) return;
          set(made);
          onLinking(null);
        },
      },
      { kind: "action", id: `${field}-link-cancel`, label: "Cancel", onPress: () => onLinking(null) },
    ];
  }
  /** One piece of text: its title and words, whether it's folded, when it's shown, and deleting it. */
  function textPage(id: string): SettingsSection[] {
    const section = view.form!.sections!.find((s) => s.id === id)!;
    const fields = textConditionFields(view, schema);
    const when = section.when ?? [];
    const start = newFilter(fields);
    return [
      {
        id: "text",
        rows: [
          { kind: "text", id: `text-title-${id}`, label: "Title", value: section.title ?? "", placeholder: "No title", grows: true, onChange: (title) => onChange(sectionPatch(view, id, { title })) },
          { kind: "text", id: `text-words-${id}-${section.from?.id ?? ""}`, label: "Text", value: plainWords(section.text ?? ""), placeholder: "What it says", grows: true, onChange: (next) => onChange(sectionPatch(view, id, { text: editedWords(section.text ?? "", next) })) },
          ...copied,
          ...linkRows(`text-${id}`, section.text ?? "", id, (text) => onChange(sectionPatch(view, id, { text }))),
          ...(section.title ? [{ kind: "toggle" as const, id: `text-folded-${id}`, label: "Folded", value: section.folded === true, onChange: (folded: boolean) => onChange(sectionPatch(view, id, { folded })) }] : []),
        ],
      },
      {
        id: "text-condition",
        title: "Show Only If",
        footer: when.some(unfinishedCondition) ? "Give it a value. Until then this is always shown." : when.length > 0 ? "Shown only when the answer meets this." : start ? "Always shown." : "A condition needs a question.",
        onRemove: () => onChange(sectionPatch(view, id, { when: null })),
        rows: [
          ...(when[0]
            ? [
                ((): SettingsRow => {
                  const [first, ...rest] = when;
                  const parts = conditionParts(`text-when-${id}`, first!, (next) => onChange(sectionPatch(view, id, { when: [next, ...rest] })), fields.map((f) => ({ ...f, title: questionLabel(view, f) })));
                  if (rest.length > 0) parts.push({ kind: "info", id: `text-when-${id}-more`, label: "And", value: `${rest.length} more condition${rest.length === 1 ? "" : "s"}` });
                  return { kind: "compound", id: `text-when-${id}`, parts, removeLabel: "Remove condition" };
                })(),
              ]
            : start
              ? [{ kind: "action" as const, id: "add-text-condition", label: "Add Condition", role: "add" as const, onPress: () => onChange(sectionPatch(view, id, { when: [start] })) }]
              : []),
        ],
      },
      {
        id: "text-delete",
        rows: [
          {
            kind: "action",
            id: "delete-text",
            label: "Delete Text",
            role: "destructive",
            onPress: () => {
              onEditText?.(null);
              onChange(deleteSectionPatch(view, id));
            },
          },
        ],
      },
    ];
  }
  /** Add Text: a button, then its title and words. */
  function addTextRows(): SettingsRow[] {
    if (!addingText) return [];
    const { draft, set } = addingText;
    if (!draft) return [{ kind: "action", id: "add-text", label: "Add Text", role: "add", onPress: () => set(NEW_TEXT) }];
    return [
      { kind: "text", id: "new-text-title", label: "Title", value: draft.title, autoFocus: true, follows: true, onChange: (title) => set({ ...draft, title }) },
      { kind: "text", id: "new-text-words", label: "Text", value: draft.text, follows: true, grows: true, onChange: (text) => set({ ...draft, text }) },
      { kind: "action", id: "new-text-add", label: "Add", role: "add", disabled: !addingText.ready, onPress: addingText.add },
      { kind: "action", id: "new-text-cancel", label: draft.title || draft.text ? "Cancel" : "Close", onPress: () => set(null) },
    ];
  }
  /** One question's wording, help, whether it must be answered, and when it's asked. */
  function questionPage(name: string): SettingsSection[] {
    const field = byName.get(name)!;
    const asked = view.form?.questions?.[name];
    const conditions = questionConditions(view).filter((c) => c.question === name);
    const start = conditionFor(view, schema, name);
    return [
      {
        id: "wording",
        footer: field.constraints?.required ? "Every row needs it, so it must be answered." : undefined,
        rows: [
          { kind: "text", id: `label-${name}`, label: "Wording", value: asked?.label ?? "", placeholder: field.title ?? columnWords(name), grows: true, onChange: (label) => onChange(questionWordsPatch(view, name, { label })) },
          { kind: "text", id: `help-${name}`, label: "Help", value: asked?.help ?? "", placeholder: "Said under the question", grows: true, onChange: (help) => onChange(questionWordsPatch(view, name, { help })) },
          ...(field.constraints?.required ? [] : [{ kind: "toggle" as const, id: `required-${name}`, label: "Required", value: asked?.required === true, onChange: (required: boolean) => onChange(questionWordsPatch(view, name, { required })) }]),
          ...(takesPhone(field) ? [choice(`country-${name}`, "Country", asked?.country ?? "", phoneCountryChoices(locale), (country) => onChange(questionWordsPatch(view, name, { country })))] : []),
        ],
      },
      // One that's off is asked of nobody.
      ...(view.fields?.includes(name) ? [{
        id: "condition",
        title: "Show Only If",
        footer: conditions.some((c) => c.when.some(unfinishedCondition))
          ? "Give it a value. Until then this is asked of everyone."
          : conditions.length > 0 ? "Asked only when the answer above meets this." : start ? "Asked of everyone." : "A condition needs a question above, and not one every row needs.",
        onRemove: () => onChange(conditionPatch(view, name, null)),
        rows: [
          ...conditions.map((c): SettingsRow => {
            const [first, ...rest] = c.when;
            const above = earlierQuestions(view, schema, name).map((f) => ({ ...f, title: questionLabel(view, f) }));
            const parts = conditionParts(`when-${name}`, first!, (next) => onChange(conditionPatch(view, name, [next, ...rest])), above);
            if (rest.length > 0) parts.push({ kind: "info", id: `when-${name}-more`, label: "And", value: `${rest.length} more condition${rest.length === 1 ? "" : "s"}` });
            return { kind: "compound", id: `when-${name}`, parts, removeLabel: "Remove condition" };
          }),
          ...(conditions.length === 0 && start ? [{ kind: "action" as const, id: "add-condition", label: "Add Condition", role: "add" as const, onPress: () => onChange(conditionPatch(view, name, start)) }] : []),
        ],
      }] : []),
    ];
  }
  /** Whether this question has a condition waiting for its value. */
  function needsValue(name: string): boolean {
    return questionConditions(view).some((c) => c.question === name && c.when.some(unfinishedCondition));
  }
  /** Add Question: a button, then what's needed to make its column. */
  function addRows(): SettingsRow[] {
    if (!adding) return [];
    // The same fields for each question, emptied after one is added: made afresh, they'd lose the keyboard, and on
    // an iPhone the sheet drops to half its height with it.
    const { draft, set } = adding;
    if (!draft) return [{ kind: "action", id: "add-question", label: "Add Question", role: "add", onPress: () => set(NEW_QUESTION) }];
    return [
      choice("new-question-kind", "Answer", draft.kind, QUESTION_KINDS, (kind) => set({ ...draft, kind: kind as QuestionKind })),
      { kind: "text", id: "new-question-words", label: "Question", value: draft.words, autoFocus: true, follows: true, onChange: (words) => set({ ...draft, words }) },
      ...(draft.kind === "choice"
        ? [{ kind: "text" as const, id: "new-question-choices", label: "Choices", placeholder: "Yes, No, Maybe", value: draft.choices, follows: true, onChange: (choices: string) => set({ ...draft, choices }) }]
        : []),
      ...(draft.kind === "profile"
        ? SERVICE_CHOICES.map((s) => ({ kind: "toggle" as const, id: `new-question-${s.value}`, label: s.label, value: draft.services.includes(s.value), onChange: (on: boolean) => set({ ...draft, services: withService(draft.services, s.value, on) }) }))
        : []),
      { kind: "action", id: "new-question-add", label: "Add", role: "add", disabled: !adding.ready, onPress: adding.add },
      { kind: "action", id: "new-question-cancel", label: draft.words ? "Cancel" : "Close", onPress: () => set(null) },
    ];
  }
  function questionSection(): SettingsSection {
    const toggle = (q: QuestionColumn): SettingsRow => ({
      kind: "toggle",
      id: `question-${q.field.name}`,
      label: q.cannot ? `${questionLabel(view, q.field)} (can't be asked)` : questionLabel(view, q.field),
      value: q.asked,
      onChange: (on) => lines.ask(q.field.name, on),
    });
    return {
      id: "questions",
      title: "Questions",
      footer:
        adding?.draft?.words.trim() && !adding.ready && (adding.draft.kind === "choice" || adding.draft.kind === "profile")
          ? adding.draft.kind === "choice"
            ? "Add its choices, or cancel the question."
            : "Choose at least one service, or cancel the question."
          : questionsNote(view, schema, reorderHint),
      onMove: lines.move,
      rows: [
        // Every question, asked or not, and the text among them: the lines that move.
        ...lines.list.map((line): SettingsRow => {
          if (line.kind === "text") {
            const { id } = line.section;
            return { kind: "compound", id: `asked-text-${id}`, removeLabel: "Delete", parts: [{ kind: "info", id: `text-${id}`, label: sectionName(line.section), value: "Text", onOpen: () => onEditText?.(id) }] };
          }
          const q = line.column;
          return {
            kind: "compound",
            id: `asked-${q.field.name}`,
            removeLabel: "Stop asking",
            parts: [
              {
                ...(q.locked ? { kind: "info" as const, id: `question-${q.field.name}`, label: questionLabel(view, q.field), value: "Always asked" } : (toggle(q) as Extract<SettingsRow, { kind: "toggle" }>)),
                ...(q.cannot ? {} : { onOpen: () => onEdit?.(q.field.name) }),
                ...(lines.refused === q.field.name ? { warning: ONE_QUESTION } : needsValue(q.field.name) ? { warning: NEEDS_VALUE } : {}),
              },
            ],
          };
        }),
        ...addRows(),
        ...addTextRows(),
      ],
    };
  }

  sections.push({
    id: "filters",
    title: "Filters",
    footer: filters.length > 1 ? "Rows must match every filter." : undefined,
    onRemove: (i) => setFilters(filters.filter((_, j) => j !== i)),
    rows: [
      ...filters.map((flt, i): SettingsRow => {
        const set = (next: ViewFilter) => setFilters(filters.map((f, j) => (j === i ? next : f)));
        const parts = conditionParts(`filter-${i}`, flt, set);
        return { kind: "compound", id: `filter-${i}`, parts, removeLabel: "Remove filter" };
      }),
      {
        kind: "action",
        id: "add-filter",
        label: "Add Filter",
        role: "add",
        onPress: () => {
          const made = newFilter(live);
          if (made) setFilters([...filters, made]);
        },
      },
    ],
  });

  // Rows hidden by hand (D58): said, and put back in one go.
  const hiddenText = hiddenRowsText(view);
  if (hiddenText) {
    sections.push({ id: "hidden", footer: hiddenText, rows: [{ kind: "action", id: "show-hidden", label: "Show Hidden Rows", onPress: () => onChange({ hidden: undefined }) }] });
  }
  sections.push({
    id: "colors",
    title: "Colours",
    footer: rules.length > 1 ? "The first rule that matches a row or cell colours it." : undefined,
    onRemove: (i) => setRules(withColorRule(rules, i, null)),
    rows: [
      ...rules.map((rule, i): SettingsRow => {
        const set = (next: typeof rule | null) => setRules(withColorRule(rules, i, next));
        const first = rule.filter[0] ?? newFilter(live);
        const parts: SettingsRow[] = first ? conditionParts(`color-${i}`, first, (next) => set(withFirstCondition(rule, next))) : [];
        if (rule.filter.length > 1) parts.push({ kind: "info", id: `color-${i}-more`, label: "And", value: `${rule.filter.length - 1} more condition${rule.filter.length === 2 ? "" : "s"}` });
        const firstLine = parts.length;
        parts.push(
          choice(`color-${i}-color`, "Colour", RULE_COLORS.includes(rule.color as never) ? rule.color : "gray", RULE_COLOR_CHOICES, (c) => set({ ...rule, color: c })),
          choice(`color-${i}-target`, "Colours", rule.field ?? "", [{ value: "", label: "Whole row" }, ...fieldOptions(live).map((o) => ({ ...o, label: `${o.label} only` }))], (t) => set(colorTargetPatch(rule, t))),
        );
        return { kind: "compound", id: `color-${i}`, parts, firstLine, removeLabel: "Remove colour" };
      }),
      {
        kind: "action",
        id: "add-color",
        label: "Add Colour",
        role: "add",
        onPress: () => {
          const made = newColorRule(live, rules);
          if (made) setRules([...rules, made]);
        },
      },
    ],
  });

  sections.push({
    id: "sorts",
    title: "Sort",
    footer: orderNote(view, sorts) || (sorts.length > 1 ? `The first sort comes first. ${reorderHint}` : undefined),
    onRemove: (i) => setSorts(sorts.filter((_, j) => j !== i)),
    onMove: (from, to) => setSorts(moveSort(sorts, from, to)),
    rows: [
      ...sorts.map(
        (srt, i): SettingsRow => ({
          kind: "compound",
          id: `sort-${i}`,
          removeLabel: "Remove sort",
          parts: [
            choice(`sort-${i}-field`, "Field", srt.field, fieldOptions(live), (f) => f && setSorts(sorts.map((s, j) => (j === i ? { ...s, field: f } : s)))),
            choice(
              `sort-${i}-direction`,
              "Direction",
              srt.direction,
              [
                { value: "asc", label: "Ascending" },
                { value: "desc", label: "Descending" },
              ],
              (d) => setSorts(sorts.map((s, j) => (j === i ? { ...s, direction: d as "asc" | "desc" } : s))),
            ),
          ],
        }),
      ),
      {
        kind: "action",
        id: "add-sort",
        label: "Add Sort",
        role: "add",
        onPress: () => {
          const made = newSort(live, sorts);
          if (made) setSorts([...sorts, made]);
        },
      },
    ],
  });

  if (onArrange && personal) {
    const actions: SettingsRow[] = [];
    if (onSaveForEveryone) actions.push({ kind: "action", id: "save", label: "Save for Everyone", onPress: onSaveForEveryone });
    if (onReset) actions.push({ kind: "action", id: "reset", label: "Reset", onPress: onReset });
    sections.push({
      id: "personal",
      footer:
        "Only you see this filter, sort and grouping." +
        (view.coordinates === true ? " Row numbers and formulas follow the view as saved." : ""),
      rows: actions,
    });
  }

  if (onDelete) {
    sections.push({ id: "delete", rows: [{ kind: "action", id: "delete", label: "Delete View", role: "destructive", onPress: onDelete }] });
  }
  // A form asks for a new row and shows none: nothing to filter, colour or sort.
  return view.layout === "form" ? sections.filter((s) => !["filters", "hidden", "colors", "sorts", "personal"].includes(s.id)) : sections;
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <html.div style={styles.field}>
      <html.span style={styles.label}>{label}</html.span>
      {children}
    </html.div>
  );
}

function FieldSelect({
  fields,
  value,
  onChange,
  none,
}: {
  fields: Field[];
  value: string | undefined;
  onChange: (field: string | undefined) => void;
  none?: string;
}) {
  return (
    <Select
      value={value ?? ""}
      options={[
        ...(none !== undefined ? [{ value: "", label: none }] : []),
        ...fields.map((f) => ({ value: f.name, label: f.title ?? f.name })),
      ]}
      onChange={(next) => onChange(next || undefined)}
      style={styles.input}
    />
  );
}

function FilterRow({
  filter,
  fields,
  field,
  onChange,
  onRemove,
}: {
  filter: ViewFilter;
  fields: Field[];
  field: Field | undefined;
  label: (f: Field) => string;
  onChange: (next: ViewFilter) => void;
  onRemove: () => void;
}) {
  const operators = operatorsFor(field);
  // What's typed, kept as typed, so "1," on the way to "1, 2" isn't
  // tidied away under the cursor. The stored value follows it.
  const [draft, setDraft] = useState(() => filterValueText(filter.value));
  // One choice from the list: equal to it, or (for a multi-select) having it.
  const pickChoice = picksChoice(field, filter.operator);
  const pictures = useChoicePictures(PLATFORM_OS);
  return (
    <html.div style={styles.row}>
      <FieldSelect
        fields={fields}
        value={filter.field}
        onChange={(name) => {
          if (!name) return;
          const next = fields.find((f) => f.name === name);
          if (!next) return;
          setDraft("");
          onChange(filterOnField(filter, next));
        }}
      />
      <Select
        value={filter.operator}
        options={operators.map((op) => ({ value: op, label: OPERATOR_LABELS[op] }))}
        onChange={(next) => {
          onChange(filterWithOperator(filter, field, next as FilterOperator, draft));
        }}
        style={styles.input}
      />
      {takesValue(filter.operator) &&
        (pickChoice ? (
          <Select
            value={String(filter.value ?? "")}
            options={[
              { value: "", label: "Choose…" },
              ...choiceOptions(field, pictures),
            ]}
            onChange={(next) => onChange({ ...filter, value: next })}
            style={styles.input}
          />
        ) : (
          <html.input
            type="text"
            value={draft}
            placeholder={filter.operator === "in" || filter.operator === "not_in" ? "a, b, c" : "Value"}
            onChange={(e: { target: { value: string } }) => {
              setDraft(e.target.value);
              onChange({ ...filter, value: filterValueFrom(field, filter.operator, e.target.value) });
            }}
            style={[styles.input, styles.textInput]}
          />
        ))}
      <html.button style={styles.remove} aria-label="Remove filter" onClick={onRemove}>
        <Icon name="close" />
      </html.button>
    </html.div>
  );
}

const styles = css.create({
  panel: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    marginBottom: 16,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#17171a" },
    maxWidth: 720,
  },
  row: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  // A colour rule: its condition, and under it its colour and what it colours.
  rule: { display: "flex", flexDirection: "column", gap: 6 },
  // In a phone's sheet: the panel's spacing without its frame.
  sheetBody: { display: "flex", flexDirection: "column", gap: 8 },
  fields: { display: "flex", flexDirection: "column", gap: 8 },
  field: { display: "flex", flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  heading: { flex: 1, fontSize: 14, fontWeight: "600" },
  section: {
    marginTop: 6,
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" },
  },
  label: { width: 110, flexShrink: 0, fontSize: 12, color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" } },
  input: {
    fontSize: 12,
    paddingInline: 8,
    paddingBlock: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  // Room for a few words. React Native sizes a text field to what's typed,
  // so without it a name or a filter's value is cut short. A browser's text
  // field is already wider: 125px inside its padding (min-width counts only
  // that there, the whole box on native), so the web doesn't change.
  textInput: { minWidth: 120 },
  check: { display: "flex", flexDirection: "row", alignItems: "center", gap: 6, fontSize: 12 },
  add: {
    alignSelf: "flex-start",
    fontSize: 12,
    paddingInline: 8,
    paddingBlock: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: "transparent",
    cursor: "pointer",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" },
  },
  /** An icon beside its words. */
  withIcon: { display: "flex", flexDirection: "row", alignItems: "center", columnGap: 4 },
  /** A button that can't act here (the first sort can't go earlier). */
  off: { opacity: 0.3, cursor: "default" },
  remove: {
    fontSize: 14,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" },
  },
  close: { fontSize: 16, borderWidth: 0, backgroundColor: "transparent", cursor: "pointer", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#8a8a93" } },
  note: { fontSize: 11, color: { default: "#8e8e93", "@media (prefers-color-scheme: dark)": "#6e6e73" } },
  personal: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 6,
    paddingInline: 10,
    paddingBlock: 8,
    borderRadius: 8,
    backgroundColor: { default: "#f2f2f7", "@media (prefers-color-scheme: dark)": "#222226" },
  },
  personalText: { flexGrow: 1, flexBasis: 220, fontSize: 12, color: { default: "#3a3a3c", "@media (prefers-color-scheme: dark)": "#d1d1d6" } },
  save: {
    fontSize: 12,
    fontWeight: "600",
    paddingInline: 10,
    paddingBlock: 5,
    borderRadius: 6,
    borderWidth: 0,
    cursor: "pointer",
    color: "#ffffff",
    backgroundColor: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
  },
  reset: {
    fontSize: 12,
    paddingInline: 10,
    paddingBlock: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: "transparent",
    cursor: "pointer",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  delete: {
    alignSelf: "flex-start",
    marginTop: 8,
    fontSize: 12,
    paddingInline: 10,
    paddingBlock: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#f3c2c2", "@media (prefers-color-scheme: dark)": "#5a2a2a" },
    backgroundColor: "transparent",
    cursor: "pointer",
    color: { default: "#c00", "@media (prefers-color-scheme: dark)": "#ff6b6b" },
  },
});
