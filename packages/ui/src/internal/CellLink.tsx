/**
 * Touch default (iOS, Android). A tap on a cell selects it, a second
 * edits it (or opens its picker, for a relation), as for any cell: the
 * value is text, not a link that would take the tap. The link opens from
 * its own button beside it, a target of its own (28 pt, the HIG's least).
 */
import { Alert, Linking } from "react-native";
import { html, css } from "react-strict-dom";
import { ASK_BEFORE_OPENING, linkOpening, type CellLinkProps } from "./cellLinkParts";
import { Icon } from "./Icon";

export type { CellLinkProps } from "./cellLinkParts";

export function CellLink({ href, onOpen, label, style, children }: CellLinkProps) {
  return (
    <html.div style={styles.row}>
      <html.span style={[style, styles.text]}>{children}</html.span>
      <html.button
        aria-label={label}
        onClick={(e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          if (onOpen) onOpen();
          else openCellLink(href);
        }}
        style={styles.open}
      >
        <Icon name="leaves" size={15} tint="link" />
      </html.button>
    </html.div>
  );
}

const styles = css.create({
  row: { display: "flex", flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  text: { flexShrink: 1, minWidth: 0 },
  open: {
    flexShrink: 0,
    width: 28,
    height: 28,
    marginBlock: -6,
    borderWidth: 0,
    borderRadius: 14,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 15,
    backgroundColor: "transparent",
    color: { default: "#1d4ed8", "@media (prefers-color-scheme: dark)": "#8ab4ff" },
  },
});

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
