/** Web variant of `StepFrame.tsx`: a short slide the way it's going, and a fade alone where less motion is asked for. */
import { useEffect, useState, type ReactNode } from "react";
import { css, html } from "react-strict-dom";

export function StepFrame({ back, children }: { back: boolean; children: ReactNode }) {
  return <html.div style={[styles.frame, back ? styles.back : styles.on]}>{children}</html.div>;
}

/** Safari draws its keyboard over the page and leaves what's at the window's foot under it. */
export function useKeyboardRoom(on: boolean): number {
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const seen = window.visualViewport;
    if (!on || !seen) return;
    // Zoomed in by pinching is no keyboard.
    const measure = () => setRoom(seen.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - seen.height - seen.offsetTop)));
    measure();
    seen.addEventListener("resize", measure);
    seen.addEventListener("scroll", measure);
    return () => {
      seen.removeEventListener("resize", measure);
      seen.removeEventListener("scroll", measure);
    };
  }, [on]);
  return room;
}

const on = css.keyframes({ from: { opacity: 0, transform: "translateX(20px)" }, to: { opacity: 1, transform: "translateX(0)" } });
const back = css.keyframes({ from: { opacity: 0, transform: "translateX(-20px)" }, to: { opacity: 1, transform: "translateX(0)" } });
const fade = css.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

const styles = css.create({
  frame: { display: "flex", flexDirection: "column", rowGap: "1.75rem", animationDuration: "0.22s", animationTimingFunction: "ease-out" },
  on: { animationName: { default: on, "@media (prefers-reduced-motion: reduce)": fade } },
  back: { animationName: { default: back, "@media (prefers-reduced-motion: reduce)": fade } },
});
