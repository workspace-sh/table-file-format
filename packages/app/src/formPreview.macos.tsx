// The Mac draws a form view as its own grouped form where the host gives
// one (table-mac-controls' MacForm, in the Form slot), and as the table the
// form adds to where it doesn't.

import { TableView, usePlatformControls } from "@workspace.sh/table-ui";
import type { ViewProps } from "@workspace.sh/table-ui/shared";
import { FormView as FormAsDrawn } from "./formAsDrawn";

export function FormView(props: ViewProps) {
  return usePlatformControls().Form ? <FormAsDrawn {...props} /> : <TableView {...props} />;
}
