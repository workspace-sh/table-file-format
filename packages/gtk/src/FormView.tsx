// A form view, for whoever has the table open: the form as people sent a
// link to it see it, said to be a preview, drawn as libadwaita draws a form
// (TableForm.tsx). Sending adds a row through the same check an entry from
// outside gets (table-app's addFormEntry), as on the web, the iPhone and the
// Mac. A table read from its index, whose rows aren't all in memory, has its
// form drawn with nothing to send.

import { checkEntry, formDefinition } from "@workspace.sh/table-core";
import { addFormEntry } from "@workspace.sh/table-app";
import { formWithPictures, type ViewProps } from "@workspace.sh/table-ui/shared";
import { useMemo } from "react";

import { AddEntry } from "./AddRow.js";
import { TableForm } from "./TableForm.js";

export function FormView({ view, schema, allRows, source, onAddRow, onAddQuestion }: ViewProps) {
  const form = useMemo(() => formWithPictures(formDefinition(schema, view), schema), [schema, view]);
  const closed = form.closes !== undefined && Date.parse(form.closes) <= Date.now();
  const canAdd = onAddRow && allRows && !source;
  return (
    <TableForm
      preview
      {...(onAddQuestion ? { foot: <AddEntry label="+ Add Question" onPress={onAddQuestion} /> } : {})}
      form={form}
      check={(values, given) => checkEntry(form, values, given)}
      closed={closed}
      {...(canAdd ? { onSubmit: async (values: Record<string, unknown>, given: { consent: boolean }) => addFormEntry({ schema, view, form, rows: allRows, onAddRow }, values, given) } : {})}
    />
  );
}
