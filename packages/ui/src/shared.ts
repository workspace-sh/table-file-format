// Everything here is free of any renderer: no react-strict-dom, no
// react-native, no DOM. Another view library (table-gtk on Linux) imports
// this subpath so it shows and edits a table exactly as these views do,
// without pulling the views themselves in.

export * from "./display";
export * from "./choiceDots";
export * from "./choiceLook";
export { CHOICE_DRAWINGS, choiceDrawing } from "./choiceIcons";
export { useChoicePictures } from "./useChoicePictures";
export { checkEntry, coerceValue, type CellCheck } from "./cellCheck";
export { moveInColumns, moveInGrid, nudge } from "./cardNav";
export { fieldKey } from "./fieldKey";
export { sheetDirectory, sheetDependents, canInsertAt, insertRowAt, placeCells, rowNumber } from "./sheets";
export { DisplaySettingsProvider, useDirection, useDisplaySettings } from "./DisplaySettings";
export type { DisplayChoiceRow, DisplaySettingKind, DisplaySettings } from "./DisplaySettings";
export * from "./viewEdit";
export * from "./aboutEdit";
export type { PlaceMeasure, ViewProps } from "./viewProps";
export * from "./cards";
export * from "./chart";
export * from "./chartVegaLite";
export { firstDayOfWeek, monthNameLong, rotateWeekdays, weekdayNamesShort } from "./internal/calendarLocale";
export { cellFormulaDraft, cellFormulaText, FORMULA_PREFIX, commitDraft, storedAsTyped, currencySymbolOf, draftOf, ownFormula, ownNote, type CellFormulaEntry, editorKind, inputKind, listFromText, listItems, listText, listToggled, relatesMany, relationOptions, relationToggled, type Commit, type EditorKind, type InputKind } from "./cellEdit";
export { expectsReference, explainFormula, FORMULA_DIALECT, formulaDraftOf, formulaPlaceholder, formulaInputCells, formulaStatus, typeFamily, viewGrid, type FormulaExplained, type FormulaInput, type FormulaStatus } from "./formulaCell";
export { LOOP_ITERATION, loopNote } from "./formulaCell";
export * from "./fieldEdit";
export { AttachmentsProvider, ChoicePicturesProvider, isImageFile, useAttachmentUrl, type AttachmentUrl, type ChoicePictureUrl, type LinkedAttachmentUrl } from "./Attachments";
export { hasPictures, linkedRows, type LinkedRow, type RowPicture } from "./linkedRows";
export { useLinkedRows } from "./useLinkedRows";
export { pageSave, type PageSave } from "./pageEdit";
export { keepTyped, useTyped, type Typed } from "./typing";
export { fieldHint, fieldHintText, type FieldHintFacts } from "./fieldHintFacts";
export { afterEdit, cellPicks, clampPlace, gridKey, mirroredKey, type EditEnd as GridEditEnd, type GridAction, type GridCell, type GridKey, type GridPlace } from "./gridNav";
export { inputHints, inputModeOf, type InputHintKind, type InputHints } from "./inputHints";
export { cardActions, cellActions, columnActions, columnsActions, groupActions, rangeActions, rowActions, rowsActions, type CellAction, type CellProblemProps, type CellProblemSlot, type ChooseManyProps, type ChooseManySlot, type ChooseOneProps, type CalendarControlsProps, type PageEditorProps, type ChooseOneSlot, type DateInputProps, type DateInputSlot, type FieldAction, type FormSlot, type MenuAction, type PlatformControls, type RowAction, type RowActionsProps, type RowActionsSlot, type SelectHandle, type SelectOption, type SelectProps, type SelectSlot, type SettingsFormProps, type SettingsFormSlot, type SettingsRow, type SettingsSection, type SheetProps, type SheetSlot, type ToggleProps, type ToggleSlot } from "./controlSlots";
export { CalendarRangeInBar, OptionsInBar, AskedOfViewContext, useAskedOfView, type AskedOfView, calendarRange, remember, remembered, setCalendarRange, setViewMemory, tableViewKey, useCalendarRange, type CalendarRangeName, type ViewMemory } from "./viewMemory";
export { dateOfStored, localDate, storedOfDate, type DateKind } from "./dateEntry";
export { rowLayout, type RowLayout, type RowMark } from "./rowLayout";
export { isImmediate, useViewFacts, useViewWindow, VIEW_PAGE, type ViewFacts } from "./useViewRows";
export { addDays, agendaDays, calendarEntries, daysBetween, dayTimeline, entriesOn, hiddenOnDay, hourWindow, isTimed, monthStart, moveEntry, pickerYears, resizeEntry, retimeEntry, stepRange, weekDays, weekSegments, type CalendarEntry, type TimedEntry, type WeekSegment } from "./calendar";
export * from "./formFill";
export * from "./formSteps";
export { FORM_WORDS, formFormat, formRuns, linksWithin, monthNames, plainParagraphs, troubleWords, type DurationUnit, type FormFormat, type FormRun, type FormWords } from "./formWords";
export { formInformation, INFORMATION, nameInWords, personalDetails, rowWords, type AnswerFacts, type AnswerFactsOf, type Asker, type FormInformation, type InformationRow } from "./formInformation";
// A form as a platform draws it with its own controls (SwiftUI, AppKit, GTK): what's on screen, and what is done in it.
export { draftNow, formPictureOf, useFormPicture, type FormPicture, type PictureAction, type PictureLink, type PictureRow, type PictureSection, type FormHandle, type TableFormProps, type FormAnswer } from "./formPicture";
