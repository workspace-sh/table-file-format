// An entry row whose text is taken with its apply button, or Enter, and kept
// however else it's left: its dialog closed, its table gone from the screen,
// the window left (table-ui's typing.ts). A dialog's Cancel says so (`cancelled`).

import { AdwEntryRow } from "@gtkx/jsx/adw";
import { useTyped } from "@workspace.sh/table-ui/shared";
import { useState } from "react";

export interface TypedRowProps {
  title: string;
  text: string;
  cssClasses?: string[];
  onChange?: (text: string) => void;
  /** What's typed is taken. */
  onApply: (text: string) => void;
  cancelled?: { readonly current: boolean };
}

export function TypedRow({ title, text, cssClasses, onChange, onApply, cancelled }: TypedRowProps) {
  const [typed, setTyped] = useState(text);
  const take = () => onApply(typed);
  useTyped(typed !== text, { finish: take, keep: take }, cancelled);
  return (
    <AdwEntryRow
      title={title}
      text={text}
      showApplyButton
      cssClasses={cssClasses ?? []}
      onChanged={(row) => {
        setTyped(row.getText());
        onChange?.(row.getText());
      }}
      onApply={(row) => onApply(row.getText())}
    />
  );
}
