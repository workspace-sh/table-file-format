/**
 * Web: a link, as the browser draws one, or a button for a link within
 * the app (a related row). A click on it opens it, not the cell; anywhere
 * else in the cell selects it. `CellLink.macos.tsx` and `CellLink.tsx`
 * serve native.
 */
import { useState } from "react";
import { html } from "react-strict-dom";
import { ASK_BEFORE_OPENING, linkOpening, OpenButton, type CellLinkProps } from "./cellLinkParts";

export type { CellLinkProps } from "./cellLinkParts";


export function CellLink({ href, onOpen, external, style, children }: CellLinkProps) {
  // An address that leaves for another app asks first: the first click shows where it goes, a second opens it.
  const [asking, setAsking] = useState(false);
  if (onOpen) return <OpenButton onOpen={onOpen} style={style}>{children}</OpenButton>;
  const how = linkOpening(href);
  if (how === "script" || how === "none") return <html.span style={style}>{children}</html.span>;
  return (
    <html.a
      href={href}
      target={external ? "_blank" : undefined}
      rel="noopener noreferrer"
      title={how === "ask" ? `${ASK_BEFORE_OPENING.title} ${href}` : undefined}
      onClick={(e: { stopPropagation: () => void; preventDefault: () => void }) => {
        e.stopPropagation();
        if (how === "ask" && !asking) {
          e.preventDefault();
          setAsking(true);
        }
      }}
      onBlur={() => setAsking(false)}
      style={style}
    >
      {how === "ask" && asking ? `${ASK_BEFORE_OPENING.open} ${href}?` : children}
    </html.a>
  );
}
