/**
 * Where a platform draws no symbols of its own yet (Android): the character
 * nearest the icon. The web has `Icon.web.tsx`, Apple's platforms their own.
 */
import { css, html } from "react-strict-dom";

import { ICONS, type IconProps } from "./icons";

export type { IconName, IconProps } from "./icons";

export function Icon({ name, size = 16 }: IconProps) {
  return (
    <html.span aria-hidden={true} style={styles.at(size)}>
      {ICONS[name].character}
    </html.span>
  );
}

const styles = css.create({ at: (size: number) => ({ fontSize: size }) });
