/**
 * The dot of a choice's colour, before its name; with no colour, a dot's
 * room, so the names under one another start in line. Not read out: the
 * name is.
 */
import { html, css } from "react-strict-dom";
import { dotColor } from "../choiceDots";
import { useDark } from "./useDark";

export function ChoiceDot({ color }: { color: string | undefined }) {
  const dark = useDark();
  return <html.div aria-hidden={true} style={[styles.dot, color !== undefined && styles.filled(dotColor(color, dark))]} />;
}

const styles = css.create({
  dot: { flexShrink: 0, width: 12, height: 12, borderRadius: 6 },
  filled: (color: string) => ({ backgroundColor: color }),
});
