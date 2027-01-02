/** An emoji in a square `size` points a side. Not read out: the name beside it is. */
import { css, html } from "react-strict-dom";

export function Emoji({ icon, size }: { icon: string; size: number }) {
  return (
    <html.span aria-hidden={true} style={styles.at(size, Math.round(size * 0.86))}>
      {icon}
    </html.span>
  );
}

const styles = css.create({
  at: (size: number, font: number) => ({ flexShrink: 0, fontSize: font, lineHeight: `${size}px`, minWidth: size, textAlign: "center" }),
});
