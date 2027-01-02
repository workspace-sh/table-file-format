/**
 * What's before a name in a list to pick from: a linked row's picture, or
 * the dot of a colour (ChoiceDot); with neither, its room, so the names
 * under one another start in line. Not read out: the name is.
 */
import { useRef, useState } from "react";
import { html, css } from "react-strict-dom";
import { useAttachmentUrl } from "../Attachments";
import { hasDots } from "../choiceDots";
import { hasPictures, type RowPicture } from "../linkedRows";
import { AttachmentImage } from "./AttachmentImage";
import { ChoiceDot } from "./ChoiceDot";

export type MarkSize = "none" | "dot" | "picture" | "large";

/** What each list keeps before its names, in points: a dot's width, or a line of text's height. */
export const MARK_WIDTH: Readonly<Record<MarkSize, number>> = { none: 0, dot: 12, picture: 18, large: 22 };

/** What a list of `options` keeps before its names; `roomy`, its rows are a finger's height and its text as large as a page's. */
export function markSize(options: readonly { color?: string | undefined; picture?: RowPicture | undefined }[], roomy = false): MarkSize {
  return hasPictures(options) ? (roomy ? "large" : "picture") : hasDots(options) ? "dot" : "none";
}

/** `near`: its row is on screen, or nearly: until then its picture isn't asked for, and from then it stays. */
export function ChoiceMark({ color, picture, size, near = true }: { color?: string | undefined; picture?: RowPicture | undefined; size: MarkSize; near?: boolean }) {
  if (size === "none") return null;
  if (size === "dot") return <ChoiceDot color={color} />;
  return (
    <html.div aria-hidden={true} style={[styles.place, size === "large" && styles.placeLarge]}>
      {picture ? <Picture picture={picture} size={size} near={near} /> : color !== undefined ? <ChoiceDot color={color} /> : null}
    </html.div>
  );
}

function Picture({ picture, size, near }: { picture: RowPicture; size: MarkSize; near: boolean }) {
  // A file on its way (`null`) is asked for again once the app gives a new function.
  useAttachmentUrl();
  const wanted = useRef(false);
  if (near) wanted.current = true;
  const url = wanted.current ? picture.url() : null;
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || url === failed) return null;
  return <AttachmentImage src={url} name={picture.name} fit="cover" style={[styles.picture, size === "large" && styles.pictureLarge]} onError={() => setFailed(url)} />;
}

// MARK_WIDTH's sizes: StyleX styles take literals. Rounded as a cell's picture is (views.tsx' attachmentThumb).
const styles = css.create({
  place: { display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", width: 18, height: 18 },
  placeLarge: { width: 22, height: 22 },
  picture: { width: 18, height: 18, borderRadius: 4, objectFit: "cover" },
  pictureLarge: { width: 22, height: 22 },
});
