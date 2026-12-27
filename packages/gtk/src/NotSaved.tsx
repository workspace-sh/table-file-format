// A save that didn't reach its file, said in place above the table with what
// can be done about it: never a blocking alert for a file's state, and the
// edits stay where they are until one is chosen.

import * as Gtk from "@gtkx/gi/gtk";
import { css } from "@gtkx/css";
import { GtkBox, GtkButton, GtkLabel } from "@gtkx/jsx/gtk";
import { changedElsewherePrompt } from "@workspace.sh/table-app";
import type { ReactNode } from "react";

function Bar({ name, heading, body, children }: { name: string; heading: string; body: string; children: ReactNode }) {
  return (
    <GtkBox name={name} spacing={12} cssClasses={[bar]}>
      <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand valign={Gtk.Align.CENTER}>
        <GtkLabel label={heading} xalign={0} wrap cssClasses={["heading"]} />
        <GtkLabel label={body} xalign={0} wrap />
      </GtkBox>
      {children}
    </GtkBox>
  );
}

/**
 * A single file changed somewhere else since it was opened, so not saved
 * over: said in place, above the table, with what can be done with the
 * edits. It stays until one is chosen, and the edits stay in the working
 * folder meanwhile.
 */
export function ChangedElsewhereBar({ file, onAnswer }: { file: string; onAnswer: (file: string, how: "copy" | "discard") => void }) {
  const prompt = changedElsewherePrompt(file);
  const choices = prompt.responses.filter((r): r is typeof r & { id: "copy" | "discard" } => r.id === "copy" || r.id === "discard");
  return (
    <Bar name="changed-elsewhere" heading={prompt.heading} body={prompt.body}>
      {choices.map((r) => (
        <GtkButton key={r.id} label={r.label} valign={Gtk.Align.CENTER} cssClasses={r.destructive ? ["destructive-action"] : ["suggested-action"]} onClicked={() => onAnswer(file, r.id)} />
      ))}
    </Bar>
  );
}

/** Any other save that failed (a full disk, a folder that can't be written), and trying it again. */
export function NotSavedBar({ message, onTryAgain }: { message: string; onTryAgain: () => void }) {
  return (
    <Bar name="not-saved" heading="Your changes aren’t saved yet" body={message}>
      <GtkButton label="Try Again" valign={Gtk.Align.CENTER} cssClasses={["suggested-action"]} onClicked={onTryAgain} />
    </Bar>
  );
}

const bar = css({ padding: "10px 12px", backgroundColor: "alpha(@warning_bg_color, 0.18)", borderBottom: "1px solid alpha(@warning_bg_color, 0.4)" });
