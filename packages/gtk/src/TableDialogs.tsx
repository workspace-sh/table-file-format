// What a table held over table-app's reducer asks and tells, and a row's
// page: drawn the same way wherever the table is (an embed in a document, a
// .table opened as a document of its own).

import * as Adw from "@gtkx/gi/adw";
import type * as Gtk from "@gtkx/gi/gtk";
import { AdwAlertDialog } from "@gtkx/jsx/adw";
import { GtkEntry } from "@gtkx/jsx/gtk";
import { rowTitleFor, type AppAction, type AppState, type Confirm, type NamePrompt } from "@workspace.sh/table-app";
import type { ParsedTable } from "@workspace.sh/table-core";
import { useRef, useState } from "react";

import { RowPage } from "./RowPage.js";

/** Ask for a name, worded by table-app's namePrompt; what's typed goes to `onName` as it is. */
export function NameDialog({ prompt, onName, onClose }: { prompt: NamePrompt; onName: (typed: string) => void; onClose: () => void }) {
  const [name, setName] = useState(prompt.value ?? "");
  const entry = useRef<Gtk.Entry | null>(null);
  return (
    <AdwAlertDialog
      heading={prompt.heading}
      closeResponse="cancel"
      defaultResponse="create"
      responses={[
        { id: "cancel", label: "Cancel" },
        { id: "create", label: prompt.action, appearance: Adw.ResponseAppearance.SUGGESTED },
      ]}
      onResponse={(response) => {
        if (response === "create") onName(name);
        onClose();
      }}
    >
      <GtkEntry
        ref={entry}
        // The keyboard starts in the field: an alert starts it on its first button, Cancel.
        onMap={() => entry.current?.grabFocus()}
        text={prompt.value ?? ""}
        placeholderText={prompt.placeholder}
        activatesDefault
        onChanged={(e) => setName(e.getText())}
      />
    </AdwAlertDialog>
  );
}

/** A question, answered with a button: the platform's own dialog. */
export function ConfirmDialog({ confirm, onResponse }: { confirm: Confirm; onResponse: (response: string) => void }) {
  return (
    <AdwAlertDialog
      heading={confirm.heading}
      body={confirm.body}
      closeResponse="cancel"
      defaultResponse="cancel"
      responses={confirm.responses.map((r) => ({
        id: r.id,
        label: r.label,
        ...(r.destructive ? { appearance: Adw.ResponseAppearance.DESTRUCTIVE } : {}),
      }))}
      onResponse={onResponse}
    />
  );
}

export function TableDialogs({ state, dispatch, table }: { state: AppState; dispatch: (action: AppAction) => void; table: ParsedTable }) {
  const asking = state.asking;
  return (
    <>
      {state.openPage !== null ? (
        <RowPage
          key={`${state.active}#${state.openPage}`}
          rowId={state.openPage}
          rowTitle={rowTitleFor(table, state.openPage)}
          content={table.bodies?.[state.openPage] ?? ""}
          onSave={(content) => dispatch({ type: "updateBody", rowId: state.openPage!, content, table: state.active })}
          onClose={() => dispatch({ type: "openPage", rowId: null })}
        />
      ) : null}
      {asking?.kind === "confirm" ? (
        <ConfirmDialog confirm={asking.confirm} onResponse={(response) => dispatch({ type: "answer", response })} />
      ) : null}
      {asking?.kind === "name" ? (
        <NameDialog
          prompt={asking.prompt}
          onName={(text) => dispatch({ type: "answer", response: "create", text })}
          onClose={() => dispatch({ type: "answer", response: "cancel" })}
        />
      ) : null}
      {state.telling ? (
        <AdwAlertDialog
          heading={state.telling.heading}
          body={state.telling.body}
          closeResponse="ok"
          defaultResponse="ok"
          responses={[{ id: "ok", label: "OK" }]}
          onResponse={() => dispatch({ type: "told" })}
        />
      ) : null}
    </>
  );
}
