// A table just made, named where it is: it's called "Table 3" already, with
// its name over it ready to type over. Nothing has to be typed, and there's no
// dialog; it goes once the table has something in it, or is left.

import { useEffect, useRef, useState } from "react";
import { css, html } from "react-strict-dom";
import { focusInput, keyboardOnScreen } from "@workspace.sh/table-ui";
import { useTyped } from "@workspace.sh/table-ui/shared";

import { tableNameOf } from "./bundles.ts";
import type { AppAction, AppState } from "./appState.ts";

/** Over the table: nothing while no table is being named. */
export function TableNaming({ state, dispatch }: { state: AppState; dispatch: (action: AppAction) => void }) {
  const key = state.naming;
  const table = key === null ? undefined : state.tables[key];
  return key !== null && table ? <NameField key={key} title={table.meta.title ?? tableNameOf(key)} name={(title, done) => dispatch({ type: "nameTable", key, title, ...(done ? { done } : {}) })} /> : null;
}

function NameField({ title, name }: { title: string; name: (title: string, done: boolean) => void }) {
  // What it's called is there as what's typed will replace, so typing is all there is to do.
  const given = useRef(title).current;
  const [typed, setTyped] = useState("");
  const input = useRef<unknown>(null);
  const ended = useRef(false);
  const save = (done: boolean) => {
    if (done) ended.current = true;
    name(typed.trim() || given, done);
  };
  // On a phone it waits to be tapped: the name can be left as it is, and the keyboard would cover the table.
  useEffect(() => {
    if (!keyboardOnScreen()) focusInput(input.current);
  }, []);
  useTyped(typed.trim() !== "", { finish: () => save(false), keep: () => save(false) }, ended);
  return (
    <html.input
      dir="auto"
      ref={(el: unknown) => {
        input.current = el;
      }}
      type="text"
      aria-label="Table name"
      placeholder={given}
      value={typed}
      onChange={(e: { target: { value: string } }) => setTyped(e.target.value)}
      onBlur={() => {
        if (!ended.current) save(false);
      }}
      onKeyDown={(e: { key: string }) => {
        if (e.key === "Enter") save(true);
        else if (e.key === "Escape") {
          ended.current = true;
          name(given, true);
        }
      }}
      style={styles.name}
    />
  );
}

const styles = css.create({
  name: {
    alignSelf: "stretch",
    marginBlock: 8,
    paddingBlock: 6,
    paddingInline: 10,
    fontSize: 20,
    fontWeight: "600",
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 8,
    outlineStyle: "none",
    borderColor: {
      default: "#d1d1d6",
      "@media (prefers-color-scheme: dark)": "#3a3a3f",
      ":focus": { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
    },
    backgroundColor: "transparent",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
});
