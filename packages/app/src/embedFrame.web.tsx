// The embed's frame and dialog on the web: a box that scrolls once what it
// holds is taller than the limit (table-ui's web list follows the nearest
// box that scrolls it), and the browser's confirm for a question. See
// embedView.shared.tsx. The box runs over the host page's side padding to
// its edges (`--page-gutter`, as table-ui's Bleed does), so a view that
// scrolls sideways inside it isn't cut off at the padding; what it holds
// starts and ends in line with the page. A page that doesn't set the
// variable gets no bleed.

import { useEffect, useRef } from "react";
import { css, html } from "react-strict-dom";

import { confirmText, type Confirm } from "./confirm.ts";
import { EMBED_MAX_HEIGHT, TableEmbedWith, type EmbedFrameProps, type EmbedIndex, type TableEmbedProps } from "./embedView.shared.tsx";

export { EMBED_MAX_HEIGHT, type EmbedIndex, type TableEmbedProps };

function Frame({ limit, children, onTouched, onSettled }: EmbedFrameProps) {
  // Drawn at once: nothing here waits for its columns to be measured.
  const told = useRef(onSettled);
  told.current = onSettled;
  useEffect(() => told.current?.(), []);
  return (
    <html.div style={Number.isFinite(limit) ? styles.frame(limit) : styles.page} {...(onTouched ? { onPointerDown: onTouched, onScroll: onTouched } : {})}>
      {children}
    </html.div>
  );
}

function ask(confirm: Confirm, answer: (response: string) => void) {
  // window.confirm has two answers: OK is the question's own (the last), Cancel is cancel.
  const ok = confirm.responses.length === 1 ? (window.alert(confirmText(confirm)), true) : window.confirm(confirmText(confirm));
  answer(ok ? confirm.responses.at(-1)!.id : "cancel");
}

export function TableEmbed(props: TableEmbedProps) {
  return TableEmbedWith(props, Frame, ask);
}

const styles = css.create({
  // No limit: as tall as what it holds, scrolled with the page (a host that
  // is the table's own page), so the browser's own ways of scrolling it, as
  // tapping the top of the screen on iOS, reach it.
  page: {
    position: "relative",
    marginInline: "calc(-1 * var(--page-gutter, 0px))",
    paddingInline: "var(--page-gutter, 0px)",
  },
  frame: (limit: number) => ({
    maxHeight: limit,
    overflowY: "auto",
    position: "relative",
    marginInline: "calc(-1 * var(--page-gutter, 0px))",
    paddingInline: "var(--page-gutter, 0px)",
  }),
});
