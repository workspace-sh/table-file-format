// A table just made, named where it is (table-app's TableNaming): called
// "Table 3" already, with its name over it ready to type over.

import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkEntry, GtkEventControllerFocus, GtkEventControllerKey } from "@gtkx/jsx/gtk";
import { tableNameOf, type AppAction, type AppState } from "@workspace.sh/table-app";
import { useTyped } from "@workspace.sh/table-ui/shared";
import { useRef, useState } from "react";

/** Over the table: nothing while no table is being named. */
export function TableNaming({ state, dispatch }: { state: AppState; dispatch: (action: AppAction) => void }) {
  const key = state.naming;
  const table = key === null ? undefined : state.tables[key];
  return key !== null && table ? <NameEntry key={key} title={table.meta.title ?? tableNameOf(key)} name={(title, done) => dispatch({ type: "nameTable", key, title, ...(done ? { done } : {}) })} /> : null;
}

function NameEntry({ title, name }: { title: string; name: (title: string, done: boolean) => void }) {
  // What it's called is there as what's typed will replace, so typing is all there is to do.
  const given = useRef(title).current;
  const entry = useRef<Gtk.Entry | null>(null);
  const [typed, setTyped] = useState("");
  const ended = useRef(false);
  const save = (done: boolean) => {
    if (done) ended.current = true;
    name(typed.trim() || given, done);
  };
  useTyped(typed.trim() !== "", { finish: () => save(false), keep: () => save(false) }, ended);
  return (
    <GtkEntry
      ref={entry}
      name="table-name"
      accessibleLabel="Table name"
      placeholderText={given}
      cssClasses={["title-3"]}
      marginStart={12}
      marginEnd={12}
      marginTop={6}
      marginBottom={6}
      onMap={() => entry.current?.grabFocus()}
      onChanged={(e) => setTyped(e.getText())}
      onActivate={() => save(true)}
      controllers={
        <>
          <GtkEventControllerFocus onLeave={() => !ended.current && save(false)} />
          <GtkEventControllerKey
            propagationPhase={Gtk.PropagationPhase.CAPTURE}
            onKeyPressed={(keyval) => {
              if (keyval !== Gdk.KEY_Escape) return false;
              ended.current = true;
              name(given, true);
              return true;
            }}
          />
        </>
      }
    />
  );
}
