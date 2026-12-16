// A form view, for whoever has the table open. Native default (Android,
// macOS for now): as a table, which is how a reader shows a layout it doesn't draw
// (SPEC section 4, "Layouts"). The web and the iPhone draw the form: formAsDrawn.tsx.

import { TableView } from "@workspace.sh/table-ui";
import type { ViewProps } from "@workspace.sh/table-ui/shared";

export function FormView(props: ViewProps) {
  return <TableView {...props} />;
}
