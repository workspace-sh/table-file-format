// An attachment drawn as its image, when the app can say where its file
// is (table-ui/shared's AttachmentsProvider; table-app's attachmentPath on
// Linux) and it's a picture. GTK decodes the formats its image loaders
// know, SVG included through librsvg.

import * as Gdk from "@gtkx/gi/gdk";
import * as GdkPixbuf from "@gtkx/gi/gdkpixbuf";
import * as Gio from "@gtkx/gi/gio";
import * as GLib from "@gtkx/gi/glib";
import * as Graphene from "@gtkx/gi/graphene";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkPicture } from "@gtkx/jsx/gtk";
import { isImageFile, useAttachmentUrl } from "@workspace.sh/table-ui/shared";
import { useEffect, useMemo, useState } from "react";

/** A local path for an attachment URL: a plain path, or a file:// URL. Remote URLs aren't drawn. */
export function localPath(url: string | undefined): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("file://")) return decodeURIComponent(url.slice("file://".length));
  return url.startsWith("/") ? url : undefined;
}

/**
 * The paintable for `fileName` at `size`, or null when it isn't an image
 * the app can find. An SVG is drawn at the size it's shown (an icon
 * paintable renders it there); loaded as a file, it's rasterised at its
 * own small size and then scaled up, blurred. Any other is read no larger
 * than it's drawn on a 2x display: a photo whole is tens of megabytes.
 */
export function useAttachmentPaintable(fileName: string, size: number): Gdk.Paintable | null {
  const path = localPath(useAttachmentUrl()(fileName) ?? undefined);
  return useMemo(() => {
    if (!path || !isImageFile(fileName)) return null;
    const file = Gio.File.newForPath(path);
    // A file that isn't there, or isn't what its name says, is shown by name.
    if (!file.queryExists(null)) return null;
    try {
      // Twice the size, so it stays sharp on a 2x display too.
      if (/\.svg$/i.test(fileName)) return Gtk.IconPaintable.newForFile(file, size, 2);
      // A kind gdk-pixbuf can't read, GTK may. Smaller than that, it's read as it is.
      const [kind, width, height] = GdkPixbuf.Pixbuf.getFileInfo(path);
      if (!kind) return Gdk.Texture.newFromFile(file);
      const scale = Math.min(1, (size * 2) / Math.max(width, height));
      const read = GdkPixbuf.Pixbuf.newFromFileAtScale(path, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), true);
      // The right way up: a phone's photo says which way it was held.
      return Gdk.Texture.newForPixbuf(read?.applyEmbeddedOrientation() ?? read!);
    } catch {
      return null;
    }
  }, [path, fileName, size]);
}

/** `paintable` no larger than `width` × `height`: a picture asks for its paintable's own size, and would stretch its row or card to it. */
function within(paintable: Gdk.Paintable, width: number, height: number): Gdk.Paintable {
  const [w, h] = [paintable.getIntrinsicWidth(), paintable.getIntrinsicHeight()];
  const scale = w > 0 && h > 0 ? Math.min(width / w, height / h) : 1;
  if (scale >= 1) return paintable;
  const size = { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  const drawn = new Gtk.Snapshot();
  paintable.snapshot(drawn, size.width, size.height);
  return drawn.toPaintable(new Graphene.Size(size)) ?? paintable;
}

/** A picture drawn from a paintable, fitted inside `width` × `height`. */
export function AttachmentPicture({ paintable, fileName, width, height }: { paintable: Gdk.Paintable; fileName: string; width: number; height: number }) {
  const fitted = useMemo(() => within(paintable, width, height), [paintable, width, height]);
  return (
    <GtkPicture
      paintable={fitted}
      contentFit={Gtk.ContentFit.CONTAIN}
      canShrink
      widthRequest={width}
      heightRequest={height}
      valign={Gtk.Align.CENTER}
      alternativeText={fileName}
    />
  );
}

/** The picture for `fileName`, or null when it isn't an image the app can find. */
export function AttachmentImage({ fileName, width, height }: { fileName: string; width: number; height: number }) {
  const paintable = useAttachmentPaintable(fileName, Math.max(width, height));
  return paintable ? <AttachmentPicture paintable={paintable} fileName={fileName} width={width} height={height} /> : null;
}

/** Pictures fetched from the web, by address, once each: what a gallery redraws reuses them. */
const webTextures = new Map<string, Promise<Gdk.Texture | null>>();

/** Whether `text` is a picture's address on the web. */
export const isWebPicture = (text: unknown): text is string => typeof text === "string" && /^https?:\/\//i.test(text.trim());

/**
 * A picture on the web, fetched only when `allowed` (the reader agreed to its site, or Settings
 * says always): fetching tells that site who looked, and when. `undefined` while it loads; null
 * when it couldn't be fetched or isn't a picture GTK can read.
 */
export function useWebPicture(url: string, allowed: boolean): Gdk.Texture | null | undefined {
  const [texture, setTexture] = useState<Gdk.Texture | null | undefined>(undefined);
  useEffect(() => {
    if (!allowed) return;
    let current = true;
    let fetching = webTextures.get(url);
    if (fetching === undefined) {
      fetching = (async () => {
        try {
          const response = await fetch(url);
          if (!response.ok) return null;
          return Gdk.Texture.newFromBytes(GLib.Bytes.new(new Uint8Array(await response.arrayBuffer())));
        } catch {
          return null;
        }
      })();
      webTextures.set(url, fetching);
    }
    void fetching.then((t) => {
      if (current) setTexture(t);
    });
    return () => {
      current = false;
    };
  }, [url, allowed]);
  return allowed ? texture : null;
}
