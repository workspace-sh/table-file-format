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
  /** How long it's kept, for a row that is an answer with a last day, and what says more of it. */
  kept?: { label: string; open: () => void };
  /** Erase the row for good (SPEC section 15): for who may. */
  onErase?: () => void;
  /** It isn't in the table yet: done, it's added, changed or not (a held answer's). */
  adds?: boolean;
  onClose: () => void;
}

export function EditRow({ title, row, view, schema, onSave, page, kept, onDelete, onErase, adds = false, onClose }: EditRowProps): ReactElement {
  const { Sheet, Form } = usePlatformControls();
  const Drawn = Form ?? TableForm;
  const asked = useMemo(() => addingView(view, schema), [view, schema]);
  const form = useMemo(() => formDefinition(schema, asked), [schema, asked]);
  // The row as it was opened: what's typed is an edit of that, whatever arrives meanwhile.
  const [was] = useState(row);
  const initial = useMemo(() => Object.fromEntries((asked.fields ?? []).flatMap((n) => (was[n] === undefined || was[n] === null ? [] : [[n, was[n]]]))), [asked, was]);
  const handle = useRef<FormHandle | null>(null);
  const [typed, setTyped] = useState(false);
  // The table left with this up (its file or window closed, the app sent away from): what's typed is kept, as a cell's
  // is, each column as it stands (D65). Not a held answer's, which keeping would add to the table: that's asked for.
  const ended = useRef(false);
  const saved = useRef<ReadonlySet<string>>(new Set());
  /** What changed, and what was kept before and is as it was again. */
  const changesTo = (values: Record<string, unknown>) => ({ ...Object.fromEntries([...saved.current].map((n) => [n, was[n]])), ...rowChanges(was, asked.fields ?? [], values) });
  const keep = () => {
    const changes = changesTo(handle.current?.values() ?? {});
    if (!handle.current || Object.keys(changes).length === 0) return;
    saved.current = new Set([...saved.current, ...Object.keys(changes)]);
    onSave(changes);
  };
  useTyped((typed || saved.current.size > 0) && !adds, { finish: keep, keep }, ended);
  // Leaving drops what was changed, so that is asked about first.
  const leaving = (then: () => void) => {
    if (!typed) return then();
    void confirmDestructive({ title: "Discard your changes?", message: "The row stays as it was.", confirm: "Discard", cancel: "Keep Editing" }).then((yes) => {
      if (!yes) return;
      ended.current = true;
      // Kept while the app was away: put back as it was.
      if (saved.current.size > 0) onSave(Object.fromEntries([...saved.current].map((n) => [n, was[n]])));
      then();
    });
  };
  const tail: FormAction[] = [
    ...(page ? [{ label: page.exists ? "Open Page" : "Add Page", onPress: () => leaving(page.open) }] : []),
    ...(kept ? [{ label: `${kept.label}…`, onPress: () => leaving(kept.open) }] : []),
    ...(onDelete ? [{ label: "Delete", destructive: true, onPress: () => ((ended.current = true), onDelete()) }] : []),
    ...(onErase ? [{ label: "Erase…", destructive: true, onPress: () => leaving(onErase) }] : []),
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
      confirm={{ label: adds ? "Add to Table" : "Done", onPress: () => (typed || adds || saved.current.size > 0 ? handle.current?.send() : onClose()) }}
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
