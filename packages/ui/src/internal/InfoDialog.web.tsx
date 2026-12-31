/**
 * Web: the browser's own modal dialog, so Escape closes it, the page behind
 * can't be reached, and focus goes back to what opened it. At the foot of a
 * phone's window, in the middle of a wider one. A press beside it closes it:
 * nothing in it can be lost.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { css, html } from "react-strict-dom";

import { Icon } from "./Icon";

export interface InfoDialogProps {
  title: string;
  close: string;
  onClose: () => void;
  children: ReactNode;
}

export function InfoDialog({ title, close, onClose, children }: InfoDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const closed = useRef(onClose);
  closed.current = onClose;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = was;
      el.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      // Closed by the page, once: the browser's own closing would leave it open here.
      onCancel={(e) => {
        e.preventDefault();
        closed.current();
      }}
      style={{ boxSizing: "border-box", width: "100%", height: "100%", maxWidth: "none", maxHeight: "none", margin: 0, padding: 0, border: 0, background: "transparent", color: "inherit", colorScheme: "light dark", overflow: "hidden" }}
    >
      <html.div style={styles.all}>
        <html.div aria-hidden={true} onClick={() => closed.current()} style={styles.behind} />
        <html.div style={styles.panel}>
          <html.div style={styles.head}>
            <html.h2 id={id} style={styles.title}>
              {title}
            </html.h2>
            <html.button type="button" aria-label={close} onClick={() => closed.current()} style={styles.close}>
              <Icon name="close" size={18} />
            </html.button>
          </html.div>
          <html.div style={styles.body}>{children}</html.div>
        </html.div>
      </html.div>
    </dialog>
  );
}

const rise = css.keyframes({ from: { transform: "translateY(24px)", opacity: 0 }, to: { transform: "translateY(0)", opacity: 1 } });
const fade = css.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

const styles = css.create({
  all: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: { default: "flex-end", "@media (min-width: 700px)": "center" },
    width: "100%",
    height: "100%",
  },
  behind: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.5)", animationName: fade, animationDuration: "0.18s" },
  panel: {
    position: "relative",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    width: "100%",
    maxWidth: { default: "none", "@media (min-width: 700px)": "32rem" },
    maxHeight: { default: "88%", "@media (min-width: 700px)": "80%" },
    borderStartStartRadius: 20,
    borderStartEndRadius: 20,
    borderEndStartRadius: { default: 0, "@media (min-width: 700px)": 20 },
    borderEndEndRadius: { default: 0, "@media (min-width: 700px)": 20 },
    backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#1c1c1f" },
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
    fontSize: "1.0625rem",
    lineHeight: 1.45,
    overflowWrap: "anywhere",
    animationName: { default: rise, "@media (prefers-reduced-motion: reduce)": fade },
    animationDuration: "0.22s",
    animationTimingFunction: "ease-out",
  },
  head: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", columnGap: 12, paddingInlineStart: 20, paddingInlineEnd: 12, paddingTop: 12, paddingBottom: 8 },
  title: { fontSize: "1.25rem", lineHeight: 1.3, fontWeight: "600" },
  close: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: 44,
    height: 44,
    borderWidth: 0,
    borderRadius: 22,
    cursor: "pointer",
    backgroundColor: "transparent",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  },
  body: { overflowY: "auto", overscrollBehavior: "contain", paddingInline: 20, paddingBottom: "calc(20px + env(safe-area-inset-bottom, 0px))" },
});
