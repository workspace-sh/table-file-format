// Adding from a view, where the new thing will go: the quiet "+ New" after a
// view's last card, row or question, and, for a view that isn't a table, the
// dialog that asks for the new row's columns as a form asks them (table-ui's
// AddRow, drawn by libadwaita). Nothing is added until Add.

import * as Adw from "@gtkx/gi/adw";
import * as Gtk from "@gtkx/gi/gtk";
import { AdwAlertDialog, AdwDialog, AdwHeaderBar, AdwToolbarView } from "@gtkx/jsx/adw";
import { GtkButton, GtkLabel } from "@gtkx/jsx/gtk";
import { acceptEntry, checkEntry, formDefinition, makeEntry, type Row, type TableSchema, type View } from "@workspace.sh/table-core";
import { addingView } from "@workspace.sh/table-ui/shared";
import { useMemo, useRef, useState } from "react";

import { TableForm } from "./TableForm.js";
import { styles } from "./theme.js";

/** What one "New …" is to make: the dialog's title, and what's known of it already. */
export interface Adding {
  title: string;
  initial: Record<string, unknown>;
}

export interface AddRowProps {
  adding: Adding;
  view: View;
  schema: TableSchema;
  /** Every row: a new one is compared with them all. */
  rows: readonly Row[];
  onAddRow: (values: Record<string, unknown>) => string | void;
  onClose: () => void;
}

export function AddRow({ adding, view, schema, rows, onAddRow, onClose }: AddRowProps) {
  const asked = useMemo(() => addingView(view, schema), [view, schema]);
  const form = useMemo(() => formDefinition(schema, asked), [schema, asked]);
  const handle = useRef<{ send: () => void } | null>(null);
  const [typed, setTyped] = useState(false);
  // Leaving drops what was typed, so that is asked about first.
  const [leaving, setLeaving] = useState(false);
  // Told at once, not as its closing animation ends: by then another may have been asked for.
  const leave = () => (typed ? setLeaving(true) : onClose());
  return (
    <>
      <AdwDialog title={adding.title} contentWidth={480} contentHeight={560} canClose={!typed} onCloseAttempt={leave} onClosed={onClose}>
        <AdwToolbarView
          topBar={
            <AdwHeaderBar
              showStartTitleButtons={false}
              showEndTitleButtons={false}
              start={<GtkButton label="Cancel" onClicked={leave} />}
              // Nothing known and nothing typed: there's nothing to add yet.
              end={<GtkButton name="add-row-confirm" label="Add" cssClasses={["suggested-action"]} sensitive={typed || Object.keys(adding.initial).length > 0} onClicked={() => handle.current?.send()} />}
            />
          }
        >
          <TableForm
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
              return { ok: true };
            }}
          />
        </AdwToolbarView>
      </AdwDialog>
      {leaving ? (
        <AdwAlertDialog
          heading="Discard what you typed?"
          body="Nothing has been added yet."
          closeResponse="keep"
          defaultResponse="keep"
          responses={[
            { id: "keep", label: "Keep Editing" },
            { id: "discard", label: "Discard", appearance: Adw.ResponseAppearance.DESTRUCTIVE },
          ]}
          onResponse={(response) => {
            setLeaving(false);
            if (response === "discard") onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** "+ New" where the new entry will go: quieter than what's in the file. `card`: a gallery's place, outlined and never filled as a card is. */
export function AddEntry({ label, what, card, onPress }: { label: string; what?: string; card?: boolean; onPress: () => void }) {
  return (
    <GtkButton name="add-entry" accessibleLabel={what ?? label.replace(/^\+ /, "")} cssClasses={["flat", styles.addEntry, ...(card ? [styles.addCard] : [])]} hexpand onClicked={onPress}>
      <GtkLabel label={label} xalign={card ? 0.5 : 0} halign={card ? Gtk.Align.CENTER : Gtk.Align.START} />
    </GtkButton>
  );
}
