// A whole row, away from the table: a card, an event, a list's row or a form's answer. Every column a person can fill
// in is asked as a form asks it, with what it holds; its page and deleting it are under them. Nothing changes until the tick.

import { useMemo, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { css, html } from "react-strict-dom";
import { checkEntry, formDefinition, type Row, type TableSchema, type View } from "@workspace.sh/table-core";

import { confirmDestructive } from "./internal/confirm";
import type { FormAction, FormHandle } from "./formPicture";
import { PageGutter } from "./pageGutter";
import { PageScrollContext } from "./pageScroll";
import { usePlatformControls } from "./PlatformControls";
import { formWithPictures } from "./choiceLook";
import { PLATFORM_OS } from "./internal/platformOS";
import { changedProblems, rowChanges } from "./rowEdit";
import { TableForm } from "./TableForm";
import { useTyped } from "./typing";
import { addingView } from "./viewEdit";

export interface EditRowProps {
  /** What the row is called: the sheet's title. */
  title: string;
  row: Row;
  view: View;
  schema: TableSchema;
  /** The columns changed, with their values: `undefined` for one emptied. */
  onSave: (values: Record<string, unknown>) => void;
  /** Its page, opened in this sheet's place. */
  page?: { exists: boolean; open: () => void };
  onDelete?: () => void;
  /** It isn't in the table yet: done, it's added, changed or not (a held answer's). */
  adds?: boolean;
  onClose: () => void;
}

export function EditRow({ title, row, view, schema, onSave, page, onDelete, adds = false, onClose }: EditRowProps): ReactElement {
  const { Sheet, Form } = usePlatformControls();
  const Drawn = Form ?? TableForm;
  const asked = useMemo(() => addingView(view, schema), [view, schema]);
  const form = useMemo(() => formWithPictures(formDefinition(schema, asked), schema), [schema, asked]);
  // The row as it was opened: what's typed is an edit of that, whatever arrives meanwhile.
  const [was] = useState(row);
  const initial = useMemo(() => Object.fromEntries((asked.fields ?? []).flatMap((n) => (was[n] === undefined || was[n] === null ? [] : [[n, was[n]]]))), [asked, was]);
  const handle = useRef<FormHandle | null>(null);
  const [typed, setTyped] = useState(false);
  // The table left with this up (its file or window closed, the app sent away from): what's typed is kept, as a cell's
  // is, each column as it stands (D65). Not a held answer's, which keeping would add to the table: that's asked for.
  const ended = useRef(false);
  const kept = useRef<ReadonlySet<string>>(new Set());
  /** What changed, and what was kept before and is as it was again. */
  const changesTo = (values: Record<string, unknown>) => ({ ...Object.fromEntries([...kept.current].map((n) => [n, was[n]])), ...rowChanges(was, asked.fields ?? [], values) });
  const keep = () => {
    const changes = changesTo(handle.current?.values() ?? {});
    if (!handle.current || Object.keys(changes).length === 0) return;
    kept.current = new Set([...kept.current, ...Object.keys(changes)]);
    onSave(changes);
  };
  useTyped((typed || kept.current.size > 0) && !adds, { finish: keep, keep }, ended);
  // Leaving drops what was changed, so that is asked about first.
  const leaving = (then: () => void) => {
    if (!typed) return then();
    void confirmDestructive({ title: "Discard your changes?", message: "The row stays as it was.", confirm: "Discard", cancel: "Keep Editing" }).then((yes) => {
      if (!yes) return;
      ended.current = true;
      // Kept while the app was away: put back as it was.
      if (kept.current.size > 0) onSave(Object.fromEntries([...kept.current].map((n) => [n, was[n]])));
      then();
    });
  };
  const tail: FormAction[] = [
    ...(page ? [{ label: page.exists ? "Open Page" : "Add Page", onPress: () => leaving(page.open) }] : []),
    ...(onDelete ? [{ label: "Delete", destructive: true, onPress: () => ((ended.current = true), onDelete()) }] : []),
  ];
  const body: ReactNode = (
    <Drawn
      bare
      form={form}
      initial={initial}
      handle={handle}
      onTyped={setTyped}
      tail={tail}
      check={(values, given) => changedProblems(was, values, checkEntry(form, values, given))}
      onSubmit={async (values) => {
        const changes = changesTo(values);
        ended.current = true;
        if (adds || Object.keys(changes).length > 0) onSave(changes);
        onClose();
        return { ok: true };
      }}
    />
  );
  return (
    <Sheet
      size="page"
      fill
      title={title}
      cancel={{ label: "Cancel", onPress: () => leaving(onClose) }}
      confirm={{ label: adds ? "Add to Table" : "Done", onPress: () => (typed || adds || kept.current.size > 0 ? handle.current?.send() : onClose()) }}
      dismissible={!typed}
      onDismiss={() => leaving(onClose)}
    >
      <PageScrollContext.Provider value={null}>
        <PageGutter.Provider value={0}>
          {PLATFORM_OS === "ios" || PLATFORM_OS === "android" ? body : <html.div style={Form ? styles.drawn : styles.scrolls}>{body}</html.div>}
        </PageGutter.Provider>
      </PageScrollContext.Provider>
    </Sheet>
  );
}

const styles = css.create({
  // As a new row's sheet (AddRow).
  scrolls: { display: "flex", flexDirection: "column", overflowY: "auto", minHeight: 0, maxHeight: "65vh" },
  drawn: { display: "flex", flexDirection: "column", height: 420 },
});
