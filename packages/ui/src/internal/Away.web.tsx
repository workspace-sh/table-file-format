/** Web variant of `Away.tsx`: a link in a tab of its own, so nothing typed is lost, which isn't told where it was pressed. */
import type { ReactNode } from "react";
import { html } from "react-strict-dom";

export function Away({ to, children, style }: { to: string; children: ReactNode; style?: unknown }) {
  const page = /^https:/i.test(to);
  return (
    <html.a href={to} {...(page ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})} style={style as never}>
      {children}
    </html.a>
  );
}
