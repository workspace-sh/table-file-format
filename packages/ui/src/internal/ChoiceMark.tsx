/**
 * What's before a name in a list to pick from, or in a choice's tag: a
 * picture (a linked row's, or a choice's own), or else a choice's icon, or
 * else the dot of a colour (ChoiceDot). With none, its room in a list, so the
 * names under one another start in line. Not read out: the name is.
 */
import { useRef, useState, type ReactElement } from "react";
import { html, css } from "react-strict-dom";
import { useAttachmentUrl } from "../Attachments";
import { hasDots } from "../choiceDots";
import { hasIcons, type ChoiceLook } from "../choiceLook";
import { hasPictures, type RowPicture } from "../linkedRows";
import { AttachmentImage } from "./AttachmentImage";
import { ChoiceDot } from "./ChoiceDot";
import { ChoiceIcon, drawsIcon } from "./ChoiceIcon";

/** `tag`: in a tag, whose ground is the colour already, or a heading in small capitals. It has no dot, and with nothing to draw takes no room. */
export type MarkSize = "none" | "dot" | "picture" | "large" | "tag";

/** What each list keeps before its names, in points: a dot's width, or a line of text's height. */
export const MARK_WIDTH: Readonly<Record<MarkSize, number>> = { none: 0, dot: 12, picture: 18, large: 22, tag: 14 };
/** An icon's side in each, a little less than its place, as a picture fills it and an outline doesn't. */
const ICON_SIDE: Readonly<Record<MarkSize, number>> = { none: 0, dot: 12, picture: 16, large: 20, tag: 13 };

/** What a list of `options` keeps before its names; `roomy`, its rows are a finger's height and its text as large as a page's. */
export function markSize(options: readonly { color?: string | undefined; icon?: string | undefined; picture?: RowPicture | undefined }[], roomy = false): MarkSize {
  return hasPictures(options) || hasIcons(options) ? (roomy ? "large" : "picture") : hasDots(options) ? "dot" : "none";
}

interface ChoiceMarkProps extends ChoiceLook {
  size: MarkSize;
  /** Its row is on screen, or nearly: until then its picture isn't asked for, and from then it stays. */
  near?: boolean;
  /** In a tag: an icon takes the tag's text's colour. */
  inTag?: boolean;
}

export function ChoiceMark({ color, icon, picture, size, near = true, inTag = false }: ChoiceMarkProps) {
  if (size === "none") return null;
  if (size === "dot") return <ChoiceDot color={color} />;
  const otherwise = icon !== undefined && drawsIcon(icon) ? <ChoiceIcon icon={icon} size={ICON_SIDE[size]} color={color} inTag={inTag} /> : color !== undefined && size !== "tag" ? <ChoiceDot color={color} /> : null;
  return picture ? <Picture picture={picture} size={size} near={near} otherwise={otherwise} /> : <Place size={size}>{otherwise}</Place>;
}

function Place({ size, children }: { size: MarkSize; children: ReactElement | null }) {
  if (children === null && size === "tag") return null;
  return (
    <html.div aria-hidden={true} style={[styles.place, size === "large" && styles.placeLarge, size === "tag" && styles.placeTag]}>
      {children}
    </html.div>
  );
}

/** `otherwise`: what's shown when there's no such picture, or it can't be read. */
function Picture({ picture, size, near, otherwise }: { picture: RowPicture; size: MarkSize; near: boolean; otherwise: ReactElement | null }) {
  // A file on its way (`null`) is asked for again once the app gives a new function.
  useAttachmentUrl();
  const wanted = useRef(false);
  if (near) wanted.current = true;
  const url = wanted.current ? picture.url() : null;
  const [failed, setFailed] = useState<string | null>(null);
  if (url === undefined || url === "" || (url !== null && url === failed)) return <Place size={size}>{otherwise}</Place>;
  return (
    <html.div aria-hidden={true} style={[styles.place, size === "large" && styles.placeLarge, size === "tag" && styles.placeTag]}>
      {url === null ? null : <AttachmentImage src={url} name={picture.name} fit="cover" style={[styles.picture, size === "large" && styles.placeLarge, size === "tag" && styles.pictureTag]} onError={() => setFailed(url)} />}
    </html.div>
  );
}

// MARK_WIDTH's sizes: StyleX styles take literals. Rounded as a cell's picture is (views.tsx' attachmentThumb).
const styles = css.create({
  place: { display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", width: 18, height: 18 },
  placeLarge: { width: 22, height: 22 },
  placeTag: { width: 14, height: 14 },
  picture: { width: 18, height: 18, borderRadius: 4, objectFit: "cover" },
  pictureTag: { width: 14, height: 14, borderRadius: 3 },
});
