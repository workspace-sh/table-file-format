/**
 * macOS: a link the pointer clicks, as on the web, opened by the system
 * (React Strict DOM's `<a>` doesn't follow its `href` on native).
 */
import { Alert, Linking } from "react-native";
import { html } from "react-strict-dom";
import { OpenButton, ASK_BEFORE_OPENING, linkOpening, type CellLinkProps } from "./cellLinkParts";

export type { CellLinkProps } from "./cellLinkParts";

export function CellLink({ href, onOpen, label, style, children }: CellLinkProps) {
  if (onOpen) return <OpenButton onOpen={onOpen} style={style}>{children}</OpenButton>;
  return (
    <html.span
      role="link"
      aria-label={label}
      onClick={(e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        openCellLink(href);
      }}
      style={style}
    >
      {children}
    </html.span>
  );
}

/** Opens at once, or asks first for an address that leaves for another app (see `linkOpening`). */
function openCellLink(href: string | undefined): void {
  const how = linkOpening(href);
  if (how === "none" || href === undefined) return;
  const go = () => void Linking.openURL(href.trim()).catch(() => {});
  if (how === "open") return go();
  Alert.alert(ASK_BEFORE_OPENING.title, href.trim(), [
    { text: ASK_BEFORE_OPENING.cancel, style: "cancel" },
    { text: ASK_BEFORE_OPENING.open, onPress: go },
  ]);
}
