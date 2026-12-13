/** Web variant of `FormMarks.tsx`: Lucide's shapes, in the text's colour. */
import type { ReactNode } from "react";
import { css, html } from "react-strict-dom";

function Mark({ size, width, children }: { size: string; width: number; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ width: size, height: size, flexShrink: 0, display: "block" }}>
      {children}
    </svg>
  );
}

export function ProblemMark() {
  return (
    <Mark size="1.125em" width={2}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </Mark>
  );
}

export function SentMark() {
  return (
    <Mark size="1.5rem" width={2.5}>
      <path d="M20 6 9 17l-5-5" />
    </Mark>
  );
}

export function OpensMark() {
  return (
    <Mark size="1.125rem" width={2}>
      <path d="m6 9 6 6 6-6" />
    </Mark>
  );
}

export function SendingMark() {
  return <html.span aria-hidden={true} style={styles.ring} />;
}

const turn = css.keyframes({ from: { transform: "rotate(0deg)" }, to: { transform: "rotate(360deg)" } });
const fade = css.keyframes({ "0%": { opacity: 1 }, "50%": { opacity: 0.35 }, "100%": { opacity: 1 } });

const styles = css.create({
  ring: {
    display: "block",
    boxSizing: "border-box",
    width: "1.25rem",
    height: "1.25rem",
    borderRadius: "50%",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: "currentColor",
    borderInlineEndColor: "transparent",
    // Where less motion is asked for, it fades in place rather than turning.
    animationName: { default: turn, "@media (prefers-reduced-motion: reduce)": fade },
    animationDuration: { default: "0.8s", "@media (prefers-reduced-motion: reduce)": "1.6s" },
    animationTimingFunction: { default: "linear", "@media (prefers-reduced-motion: reduce)": "ease-in-out" },
    animationIterationCount: "infinite",
  },
});
