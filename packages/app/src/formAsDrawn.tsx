// A form view, for whoever has the table open, where the platform draws
// forms (the web, the iPhone): the form as people sent a
// link to it see it, said to be a preview. Sending adds a row the way the
// view's own "new row" does, through the same check an entry from outside
// gets (table-core's acceptEntry), so trying a form tries what it will do.
// That compares it with every row, so a table read from its index, whose rows
// aren't all in memory, has its form drawn with nothing to send.

import { useMemo } from "react";
import { acceptEntry, checkEntry, formDefinition, makeEntry } from "@workspace.sh/table-core";
import { usePlatformControls } from "@workspace.sh/table-ui";
import { TableForm, type FormAnswer } from "@workspace.sh/table-ui/form";
import { FORM_WORDS, type ViewProps } from "@workspace.sh/table-ui/shared";

export function FormView({ view, schema, allRows, source, onAddRow, onUpdateRow }: ViewProps) {
  const form = useMemo(() => formDefinition(schema, view), [schema, view]);
  const closed = form.closes !== undefined && Date.parse(form.closes) <= Date.now();
  const canAdd = onAddRow && onUpdateRow && allRows && !source;
  const add = async (values: Record<string, unknown>, { consent }: { consent: boolean }): Promise<FormAnswer> => {
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const answer = acceptEntry({ schema, rows: allRows ?? [] }, view, makeEntry(form, values, { at: now, consent }), { receivedAt: now });
    if (answer.answer === "already-there") return { ok: true };
    if (answer.answer !== "row") {
      const held = answer.answer === "held" && answer.problems.some((p) => p.code === "entry.held-by-rule");
      return { ok: false, problems: answer.problems, ...(held ? { message: FORM_WORDS.previewHeld } : {}) };
    }
    const id = onAddRow?.();
    if (typeof id !== "string") return { ok: false };
    for (const [name, value] of Object.entries(answer.row)) if (name !== "id") onUpdateRow?.(id, name, value);
    return { ok: true };
  };
  // The platform's own grouped form where the host gives one (the Mac's), else TableForm.
  const Drawn = usePlatformControls().Form ?? TableForm;
  return <Drawn preview form={form} check={(values, given) => checkEntry(form, values, given)} closed={closed} {...(canAdd ? { onSubmit: add } : {})} />;
}
