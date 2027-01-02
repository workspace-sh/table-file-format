// What's before a name in a list to pick from, as table-ui's ChoiceMark on
// the web: a linked row's picture, or the dot of a colour; with neither, its
// room, so the names start in line. Not read out: the name is.

import * as Gdk from "@gtkx/gi/gdk";
import * as GdkPixbuf from "@gtkx/gi/gdkpixbuf";
import * as Gio from "@gtkx/gi/gio";
import * as GLib from "@gtkx/gi/glib";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox, GtkImage } from "@gtkx/jsx/gtk";
import type { RowPicture } from "@workspace.sh/table-ui/shared";
import { useEffect, useState } from "react";
import { isWebPicture, localPath } from "./AttachmentImage.js";
import { dotClass, styles } from "./theme.js";

export interface Mark {
  color?: string | undefined;
  picture?: RowPicture | undefined;
}

/** A picture's side: a line of text's height. */
const SIDE = 18;
/** Read at twice that, so it's sharp on a 2x display too. */
const PIXELS = SIDE * 2;

/** Each picture read, by where it is: a list opened or scrolled again has it at once. */
const pictures = new Map<string, Promise<Gdk.Texture | null>>();

/** A row's picture, its middle square, read no larger than it's drawn and without the list waiting; null when it can't be. */
function smallPicture(picture: RowPicture): Promise<Gdk.Texture | null> {
  const url = picture.url();
  if (!url) return Promise.resolve(null);
  let reading = pictures.get(url);
  if (!reading) {
    reading = read(url).catch(() => null);
    pictures.set(url, reading);
    // Not there yet, or the web out of reach: asked for again the next time it's shown.
    void reading.then((found) => found ?? pictures.delete(url));
  }
  return reading;
}

async function read(url: string): Promise<Gdk.Texture | null> {
  let open: () => Promise<Gio.InputStream>;
  if (isWebPicture(url)) {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bytes = GLib.Bytes.new(new Uint8Array(await response.arrayBuffer()));
    open = () => Promise.resolve(Gio.MemoryInputStream.newFromBytes(bytes));
  } else {
    const path = localPath(url);
    if (path === undefined) return null;
    open = () => Gio.File.newForPath(path).readAsync(GLib.PRIORITY_DEFAULT_IDLE);
  }
  const at = async (width: number, height: number) => GdkPixbuf.Pixbuf.newFromStreamAtScaleAsync(await open(), width, height, true);
  // As tall as its place; one narrower than that, as wide.
  let whole = await at(-1, PIXELS);
  if (whole && whole.getWidth() < PIXELS) whole = await at(PIXELS, -1);
  if (!whole) return null;
  // The right way up: a phone's photo says which way it was held.
  whole = whole.applyEmbeddedOrientation() ?? whole;
  const side = Math.min(whole.getWidth(), whole.getHeight());
  return Gdk.Texture.newForPixbuf(whole.newSubpixbuf(Math.floor((whole.getWidth() - side) / 2), Math.floor((whole.getHeight() - side) / 2), side, side));
}

const dotClasses = (color: string | undefined, dark: boolean) => [styles.choiceDot, ...(color !== undefined ? [dotClass(color, dark)] : [])];

/** Draws `mark` in `place`, in a list whose rows are made by a factory: each is filled as it comes on screen. */
export function fillMark(place: Gtk.Box, { color, picture }: Mark, pictured: boolean, dark: boolean): void {
  if (!pictured) return place.setCssClasses(dotClasses(color, dark));
  place.setSizeRequest(SIDE, SIDE);
  for (let was = place.getFirstChild(); was; was = place.getFirstChild()) place.remove(was);
  if (picture) {
    const image = new Gtk.Image({ pixelSize: SIDE, overflow: Gtk.Overflow.HIDDEN, cssClasses: [styles.choicePicture], accessibleRole: Gtk.AccessibleRole.PRESENTATION });
    place.append(image);
    void smallPicture(picture).then((read) => {
      if (read) image.setFromPaintable(read);
    });
  } else if (color !== undefined) {
    place.append(new Gtk.Box({ hexpand: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, cssClasses: dotClasses(color, dark) }));
  }
}

/** The same in a list of React's. Its picture is read once it's shown: a closed menu's rows are already made. */
export function ChoiceMark({ color, picture, pictured, dark }: Mark & { pictured: boolean; dark: boolean }) {
  const [shown, setShown] = useState(false);
  const [paintable, setPaintable] = useState<Gdk.Texture | null>(null);
  const name = picture?.name;
  useEffect(() => {
    if (!shown || !picture) return;
    let current = true;
    void smallPicture(picture).then((read) => {
      if (current) setPaintable(read);
    });
    return () => {
      current = false;
    };
    // `picture` is made anew at each drawing; its name says whether it's another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, name]);
  const dot = <GtkBox hexpand={pictured} halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER} cssClasses={dotClasses(color, dark)} />;
  if (!pictured) return dot;
  return (
    <GtkBox widthRequest={SIDE} heightRequest={SIDE} valign={Gtk.Align.CENTER} onMap={() => setShown(true)}>
      {picture ? (
        <GtkImage pixelSize={SIDE} paintable={paintable} overflow={Gtk.Overflow.HIDDEN} cssClasses={[styles.choicePicture]} accessibleRole={Gtk.AccessibleRole.PRESENTATION} />
      ) : color !== undefined ? (
        dot
      ) : null}
    </GtkBox>
  );
}
