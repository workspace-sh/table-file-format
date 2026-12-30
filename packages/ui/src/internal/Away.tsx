/** A contact or a link out of a form, opened by the system when it's pressed: a page, a message to write, or a number to ring. */
import type { ReactNode } from "react";
import { Linking } from "react-native";
import { html } from "react-strict-dom";

export function Away({ to, children, style }: { to: string; children: ReactNode; style?: unknown }) {
  return (
    <html.button type="button" role="link" onClick={() => void Linking.openURL(to).catch(() => {})} style={style as never}>
      {children}
    </html.button>
  );
}
