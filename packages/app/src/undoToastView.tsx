// The toast with Undo as the views themselves draw it, where a table has no
// bar of the host's to say it in: over the foot of an embed, or of the page.

import { css, html } from "react-strict-dom";

import type { UndoToastShown } from "./useUndoToast.ts";

/** `over`: the foot of what it's in, or of the window, `above` a bar that many points tall. */
export function UndoToastView({ toast, over, above = 0 }: { toast: UndoToastShown | null; over: "table" | "window"; above?: number }) {
  return (
    // There before it says anything, so what it says is read out as it comes.
    <html.div role="status" style={[styles.place, over === "window" ? styles.window(above + 16) : styles.table]}>
      {toast ? (
        <html.div style={styles.toast}>
          <html.span style={styles.text}>{toast.label}</html.span>
          <html.button onClick={toast.onUndo} style={styles.undo}>
            Undo
          </html.button>
        </html.div>
      ) : null}
    </html.div>
  );
}

const styles = css.create({
  place: { insetInline: 0, zIndex: 61, display: "flex", flexDirection: "row", justifyContent: "center", pointerEvents: "none", paddingInline: 12 },
  table: { position: "absolute", bottom: 8 },
  window: (bottom: number) => ({ position: "fixed", bottom }),
  toast: {
    pointerEvents: "auto",
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 480,
    paddingInlineStart: 14,
    paddingInlineEnd: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#3a3a3f" },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#2c2c2e" },
    boxShadow: "0 6px 24px rgba(0, 0, 0, 0.18)",
  },
  text: { flexShrink: 1, minWidth: 0, fontSize: 14, lineHeight: 1.35, paddingBlock: 8, color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" } },
  undo: {
    flexShrink: 0,
    minHeight: 40,
    paddingInline: 12,
    borderWidth: 0,
    backgroundColor: "transparent",
    cursor: "pointer",
    fontSize: 14,
    fontWeight: "600",
    color: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
  },
});
