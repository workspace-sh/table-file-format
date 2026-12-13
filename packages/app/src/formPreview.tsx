// A form view, for whoever has the table open. Native default (iOS, Android,
// macOS): as a table, which is how a reader shows a layout it doesn't draw
// (SPEC section 4, "Layouts"). The web draws the form: formPreview.web.tsx.

import { TableView } from "@workspace.sh/table-ui";
import type { ViewProps } from "@workspace.sh/table-ui/shared";

export function FormView(props: ViewProps) {
  return <TableView {...props} />;
}
