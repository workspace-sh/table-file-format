// Adding a row from a view that isn't a table: a calendar's day, a board's
// column, a gallery, a list. The table's columns are asked as a form asks
// them (the platform's own form control), in a sheet with a cross and a tick,
// with what the view already knows filled in. Nothing is added until the tick.

import { useMemo, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { css, html } from "react-strict-dom";
import { acceptEntry, checkEntry, formDefinition, makeEntry, type Row, type TableSchema, type View } from "@workspace.sh/table-core";

import { confirmDestructive } from "./internal/confirm";
import type { FormHandle } from "./formPicture";
import { PageGutter } from "./pageGutter";
import { PageScrollContext } from "./pageScroll";
import { usePlatformControls } from "./PlatformControls";
import { formWithPictures } from "./choiceLook";
import { PLATFORM_OS } from "./internal/platformOS";
import { TableForm } from "./TableForm";
import { addingView } from "./viewEdit";

/** What one "New …" is to make: the sheet's title, and what's known of it already. */
export interface Adding {
  title: string;
  initial: Record<string, unknown>;
  /** Once it's added, with its values: for the view to bring it into sight. */
  then?: (values: Record<string, unknown>) => void;
}

interface AddRowProps {
  adding: Adding;
  view: View;
  schema: TableSchema;
  /** Every row: a new one is compared with them all. */
  rows: readonly Row[];
  onAddRow: (values: Record<string, unknown>) => string | void;
  onClose: () => void;
}

export function AddRow({ adding, view, schema, rows, onAddRow, onClose }: AddRowProps): ReactElement {
  const { Sheet, Form } = usePlatformControls();
  const Drawn = Form ?? TableForm;
  const asked = useMemo(() => addingView(view, schema), [view, schema]);
  const form = useMemo(() => formWithPictures(formDefinition(schema, asked), schema), [schema, asked]);
  const handle = useRef<FormHandle | null>(null);
  const [typed, setTyped] = useState(false);
  // Leaving drops what was typed, so that is asked about first.
  const cancel = () => {
    if (!typed) return onClose();
    void confirmDestructive({ title: "Discard what you typed?", message: "Nothing has been added yet.", confirm: "Discard", cancel: "Keep Editing" }).then((yes) => {
      if (yes) onClose();
    });
  };
  const body: ReactNode = (
    <Drawn
      bare
      autoFocus
      form={form}
      initial={adding.initial}
      handle={handle}
      onTyped={setTyped}
      check={(values, given) => checkEntry(form, values, given)}
      onSubmit={async (values, given) => {
        const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        const answer = acceptEntry({ schema, rows: [...rows] }, asked, makeEntry(form, values, { at: now, consent: given.consent }), { receivedAt: now });
        if (answer.answer !== "row") return answer.answer === "already-there" ? { ok: true } : { ok: false, problems: answer.problems };
        const { id: _entry, ...row } = answer.row;
        onAddRow(row);
        onClose();
        adding.then?.(row);
        return { ok: true };
      }}
    />
  );
  return (
    <Sheet
      size="page"
      fill
      title={adding.title}
      cancel={{ label: "Cancel", onPress: cancel }}
      // A row with nothing in it yet is a row: it can be filled in later.
      confirm={{ label: "Add", onPress: () => handle.current?.send() }}
      dismissible={!typed}
      onDismiss={cancel}
    >
      {/* The sheet's own surface: not the page behind it, which scrolls and has margins of its own. */}
      <PageScrollContext.Provider value={null}>
        <PageGutter.Provider value={0}>
          {PLATFORM_OS === "ios" || PLATFORM_OS === "android" ? body : <html.div style={Form ? styles.drawn : styles.scrolls}>{body}</html.div>}
        </PageGutter.Provider>
      </PageScrollContext.Provider>
    </Sheet>
  );
}

const styles = css.create({
  // The web's card scrolls what doesn't fit in it.
  scrolls: { display: "flex", flexDirection: "column", overflowY: "auto", minHeight: 0, maxHeight: "65vh" },
  // A platform's own form (the Mac's) fills what it's given, so it's given a height.
  drawn: { display: "flex", flexDirection: "column", height: 420 },
});
