// The .table views for GTK4 and libadwaita, through GTKX. Same names and
// props as @workspace.sh/table-ui, so an app wires the same callbacks to
// either; what a cell shows comes from table-ui's shared logic, so both
// show a table the same way.

export { TableView } from "./TableView.js";
export { BoardView, GalleryView, ListView } from "./cards.js";
export { ChartView } from "./chart.js";
export { CalendarView } from "./calendar.js";
export { CellValue, type CellValueProps } from "./CellValue.js";
export { EditableCell, type EditableCellProps } from "./EditableCell.js";
export { useDark } from "./theme.js";
export { useUndoToast } from "./useUndoToast.js";
export { DisplaySettingsProvider, useDirection, useDisplaySettings, type DisplaySettings, type ViewProps, type ViewSettingsProps } from "@workspace.sh/table-ui/shared";
export { FormulaPanel, type FormulaPanelProps } from "./FormulaPanel.js";
export { ViewSettings } from "./ViewSettings.js";
export { AddField, FieldEditor, type AddFieldProps, type FieldEditorProps } from "./FieldEditor.js";
export { RowPage, type RowPageProps } from "./RowPage.js";
export { AttachmentImage } from "./AttachmentImage.js";
export { AttachmentsProvider, ChoicePicturesProvider, type AttachmentUrl, type ChoicePictureUrl, type LinkedAttachmentUrl } from "@workspace.sh/table-ui/shared";
export { DisplayControls, type DisplayControlsProps } from "./DisplayControls.js";
export { LayoutView } from "./LayoutView.js";
export { EmbeddedContext, useEmbedded, type Embedded } from "./embedded.js";
export { ChangedElsewhereBar } from "./NotSaved.js";
export { NameDialog } from "./TableDialogs.js";
export { TableNaming } from "./TableNaming.js";
