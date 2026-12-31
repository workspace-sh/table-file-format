/** How far along a form is: a thin line across its top, under whatever bar the page has, that stays as the page scrolls. */
import { css, html } from "react-strict-dom";

/** `done` is from 0 to 1. `words` say the same to someone who can't see it. */
export function ProgressLine({ done, words }: { done: number; words: string }) {
  const percent = Math.round(Math.max(0, Math.min(1, done)) * 100);
  return (
    <html.div role="progressbar" aria-label={words} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={styles.track}>
      <html.div style={[styles.done, styles.to(percent)]} />
    </html.div>
  );
}

const styles = css.create({
  track: {
    position: "sticky",
    top: "var(--form-under, 0px)",
    zIndex: 2,
    height: 3,
    marginBottom: -3,
    backgroundColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#2c2c31" },
  },
  done: {
    height: 3,
    backgroundColor: { default: "#0a66d8", "@media (prefers-color-scheme: dark)": "#4c9bff" },
    transitionProperty: "width",
    transitionDuration: { default: "0.25s", "@media (prefers-reduced-motion: reduce)": "0s" },
    transitionTimingFunction: "ease-out",
  },
  to: (percent: number) => ({ width: `${percent}%` }),
});
