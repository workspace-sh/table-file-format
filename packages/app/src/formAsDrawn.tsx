// A form view, for whoever has the table open, where the platform draws
// forms (the web, the iPhone): the form as people sent a
// link to it see it, said to be a preview. Sending adds a row the way the
// view's own "new row" does, through the same check an entry from outside
// gets (table-core's acceptEntry), so trying a form tries what it will do.
// That compares it with every row, so a table read from its index, whose rows
// aren't all in memory, has its form drawn with nothing to send.

import { useContext, useMemo } from "react";
import { checkEntry, formDefinition } from "@workspace.sh/table-core";
import { OptionsInBar, useAnswers, usePlatformControls } from "@workspace.sh/table-ui";
import { TableForm } from "@workspace.sh/table-ui/form";
import { formWithPictures, type ViewProps } from "@workspace.sh/table-ui/shared";
import { addFormEntry } from "./formEntry.ts";

export function FormView({ view, schema, allRows, source, onAddRow, onEditRow, onDeleteRow, onAddQuestion }: ViewProps) {
  const form = useMemo(() => formWithPictures(formDefinition(schema, view), schema), [schema, view]);
  const closed = form.closes !== undefined && Date.parse(form.closes) <= Date.now();
  // A table read from its index has its rows elsewhere, so its form has nothing to send.
  const canAdd = onAddRow && allRows && !source;
  // The platform's own grouped form where the host gives one (the Mac's), else TableForm.
  const Drawn = usePlatformControls().Form ?? TableForm;
  const inBar = useContext(OptionsInBar);
  // How many there are, in the form, and the list it opens.
  const answers = useAnswers({ view, schema, rows: allRows && !source ? allRows : null, ...(onEditRow ? { onEdit: onEditRow } : {}), ...(onDeleteRow ? { onDelete: onDeleteRow } : {}) });
  return (
    <>
    <Drawn
      {...(answers.lead ? { lead: answers.lead } : {})}
      // Under the questions, where the next one goes: for whoever makes the form, never for who answers it.
      {...(onAddQuestion ? { tail: [{ label: "+ Add Question", onPress: onAddQuestion }] } : {})}
      // Where the host's bar has the options, the form is drawn as people get it, with no note about it.
      preview={!inBar}
      form={form}
      check={(values, given) => checkEntry(form, values, given)}
      closed={closed}
      {...(canAdd ? { onSubmit: async (values: Record<string, unknown>, given: { consent: boolean }) => addFormEntry({ schema, view, form, rows: allRows, onAddRow }, values, given) } : {})}
    />
    {answers.sheet}
    </>
  );
}
