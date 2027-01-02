// What's before a name in a list to pick from, as table-ui's ChoiceMark on
// the web: a picture (a linked row's, or a choice's), or else a choice's icon,
// or else the dot of a colour; with none, its room, so the names start in
// line. And a choice's tag. Not read out: the name is.

import * as Gdk from "@gtkx/gi/gdk";
import * as GdkPixbuf from "@gtkx/gi/gdkpixbuf";
import * as Gio from "@gtkx/gi/gio";
import * as GLib from "@gtkx/gi/glib";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox, GtkLabel } from "@gtkx/jsx/gtk";
import { choiceDrawing, choiceLook, useChoicePictures, type Pill, type RowPicture } from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { isWebPicture, localPath } from "./AttachmentImage.js";
import { dotClass, inkClass, pillClass, styles } from "./theme.js";

export interface Mark {
  color?: string | undefined;
  icon?: string | undefined;
  picture?: RowPicture | undefined;
}

/** A picture's side: a line of text's height. */
const SIDE = 18;
/** Read at twice that, so it's sharp on a 2x display too. */
const PIXELS = SIDE * 2;
/** In a tag. */
const TAG_SIDE = 14;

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

const drawings = new Map<string, Gtk.Svg>();

/** A named icon's outline, made once, in GTK's symbolic format: it takes the colour of what it's in, as the text does. */
function outlineOf(icon: string, paths: readonly string[]): Gtk.Svg {
  let svg = drawings.get(icon);
  if (!svg) {
    const drawn = paths.map((d) => `<path d="${d}" class="transparent-fill foreground-stroke" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`);
    svg = Gtk.Svg.newFromBytes(GLib.Bytes.new(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${drawn.join("")}</svg>`)));
    drawings.set(icon, svg);
  }
  return svg;
}

/** What's drawn in a place `side` a side, until there's a picture to put there: the icon, in its choice's colour or a tag's text's, or the dot. */
function iconOrDot({ color, icon }: Mark, side: number, dark: boolean, inTag: boolean): Gtk.Widget | null {
  const role = Gtk.AccessibleRole.PRESENTATION;
  const middle = { hexpand: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER } as const;
  const drawing = icon === undefined ? undefined : choiceDrawing(icon);
  if (drawing) {
    const image = new Gtk.Image({ ...middle, pixelSize: side - 2, cssClasses: inTag ? [] : [color === undefined ? "dim-label" : inkClass(color, dark)], accessibleRole: role });
    image.setFromPaintable(outlineOf(icon!, drawing.paths));
    return image;
  }
  if (icon !== undefined) return new Gtk.Label({ ...middle, label: icon, cssClasses: [styles.choiceEmoji], accessibleRole: role });
  return color !== undefined && !inTag ? new Gtk.Box({ ...middle, cssClasses: dotClasses(color, dark) }) : null;
}

function emptied(place: Gtk.Box): void {
  for (let was = place.getFirstChild(); was; was = place.getFirstChild()) place.remove(was);
}

/** Which drawing of a place is the last: a picture read late isn't put where another mark is by then. */
const drawn = new WeakMap<Gtk.Box, number>();

/** Draws `mark` in `place`, a box `side` a side. With nothing to draw, a place in a tag takes no room. */
function draw(place: Gtk.Box, mark: Mark, side: number, dark: boolean, inTag: boolean): void {
  const now = (drawn.get(place) ?? 0) + 1;
  drawn.set(place, now);
  const put = (child: Gtk.Widget | null) => {
    emptied(place);
    if (child) place.append(child);
    place.setVisible(child !== null || !inTag);
  };
  place.setSizeRequest(side, side);
  const { picture } = mark;
  if (!picture) return put(iconOrDot(mark, side, dark, inTag));
  // Its place, empty until it's read.
  const image = new Gtk.Image({ pixelSize: side, overflow: Gtk.Overflow.HIDDEN, cssClasses: [styles.choicePicture], accessibleRole: Gtk.AccessibleRole.PRESENTATION });
  put(image);
  void smallPicture(picture).then((read) => {
    if (drawn.get(place) !== now) return;
    if (read) image.setFromPaintable(read);
    else put(iconOrDot(mark, side, dark, inTag));
  });
}

/** Draws `mark` in `place`, in a list whose rows are made by a factory: each is filled as it comes on screen. `marked`: some of the list's have a picture or an icon, so it's as large. */
export function fillMark(place: Gtk.Box, mark: Mark, marked: boolean, dark: boolean): void {
  if (!marked) return place.setCssClasses(dotClasses(mark.color, dark));
  draw(place, mark, SIDE, dark, false);
}

/** In a tag: smaller, in the tag's text's colour, and no dot, its ground being the colour. */
export const fillTagMark = (place: Gtk.Box, mark: Mark, dark: boolean): void => draw(place, mark, TAG_SIDE, dark, true);

/** The same in a list of React's. Its picture is read once it's shown: a closed menu's rows are already made. */
export function ChoiceMark({ color, icon, picture, marked, dark, inTag = false }: Mark & { marked: boolean; dark: boolean; inTag?: boolean }) {
  const place = useRef<Gtk.Box | null>(null);
  const [shown, setShown] = useState(false);
  const name = picture?.name;
  useEffect(() => {
    if (!shown || !place.current || !marked) return;
    draw(place.current, { color, icon, picture }, inTag ? TAG_SIDE : SIDE, dark, inTag);
    // `picture` is made anew at each drawing; its name says whether it's another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, name, color, icon, dark, marked, inTag]);
  if (!marked) return <GtkBox halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER} cssClasses={dotClasses(color, dark)} />;
  const side = inTag ? TAG_SIDE : SIDE;
  return <GtkBox ref={place} widthRequest={side} heightRequest={side} valign={Gtk.Align.CENTER} onMap={() => setShown(true)} />;
}

/** Before a board column's name: its choice's picture or icon, and nothing for one that has neither. */
export function HeadMark({ pill, dark }: { pill: Pill; dark: boolean }) {
  const look = choiceLook(pill, useChoicePictures());
  return look.icon === undefined && !look.picture ? null : <ChoiceMark {...look} marked dark={dark} />;
}

/** A choice as its tag: its label on its colour, after its picture or its icon. */
export function Tag({ pill, dark, label = {} }: { pill: Pill; dark: boolean; label?: Partial<ComponentProps<typeof GtkLabel>> }) {
  const look = choiceLook(pill, useChoicePictures());
  if (look.icon === undefined && !look.picture) return <GtkLabel label={pill.label} {...label} cssClasses={[styles.pill, pillClass(pill.color, dark)]} />;
  return (
    <GtkBox spacing={4} halign={Gtk.Align.START} valign={Gtk.Align.CENTER} cssClasses={[styles.pill, styles.pillWithMark, pillClass(pill.color, dark)]}>
      <ChoiceMark {...look} marked inTag dark={dark} />
      <GtkLabel label={pill.label} {...label} />
    </GtkBox>
  );
}
