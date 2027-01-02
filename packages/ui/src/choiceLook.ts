// What a choice looks like beside its name, wherever it's drawn (SPEC section
// 2, "Choices"; DECISIONS D77). One thing is shown: its picture, or else its
// icon, or else its colour's dot. In a tag the colour is the ground, so there
// it's the picture or the icon, or nothing.

import { choiceIcon, choicePicture, enumOptions, type Field, type FormDefinition, type TableSchema } from "@workspace.sh/table-core";
import { isImageFile } from "./Attachments";
import { hasDots } from "./choiceDots";
import { hasPictures, type RowPicture } from "./linkedRows";

/** What may be drawn of a choice, the first there is: `picture`, `icon`, `color`. */
export interface ChoiceLook {
  color?: string;
  /** An emoji, or one of CHOICE_ICONS. */
  icon?: string;
  picture?: RowPicture;
}

/** What the host can show a choice's picture from. */
export interface ChoicePictures {
  /** Where the file at a path from the table's folder is drawn from, as `AttachmentUrl` says it. */
  url: (path: string) => string | null | undefined;
  /** The platform, for the images it can draw (isImageFile). */
  os?: string | undefined;
}

/** `choice` as the schema has it, read: an icon that isn't one, a picture from the web, and one this host can't find are none. */
export function choiceLook(choice: { color?: string | undefined; icon?: string | undefined; image?: string | undefined }, pictures?: ChoicePictures): ChoiceLook {
  const icon = choiceIcon(choice.icon);
  const path = pictures && choicePicture(choice.image);
  return {
    ...(choice.color ? { color: choice.color } : {}),
    ...(icon !== undefined ? { icon } : {}),
    ...(path !== undefined && isImageFile(path, pictures!.os) ? { picture: { name: path, url: () => pictures!.url(path) } } : {}),
  };
}

/** A field's choices as a menu offers them: each one's name, and what it looks like. */
export function choiceOptions(field: Field | undefined, pictures?: ChoicePictures): ({ value: string; label: string } & ChoiceLook)[] {
  return enumOptions(field).map((o) => ({ value: o.value, label: o.label ?? o.value, ...choiceLook(o, pictures) }));
}

/** Whether any of a list's choices has an icon, so the rest keep its place and their names line up. */
export function hasIcons(options: readonly { icon?: string | undefined }[]): boolean {
  return options.some((o) => o.icon !== undefined);
}

/** Whether any of a list's choices has anything before its name. */
export function hasMarks(options: readonly ChoiceLook[]): boolean {
  return hasDots(options) || hasIcons(options) || hasPictures(options);
}

/**
 * A form asked within the app, with its choices' pictures from the table it's
 * a view of. A definition never says where a picture is: it's sent to people
 * who have only the link, and the picture is a file of whoever asks.
 */
export function formWithPictures(form: FormDefinition, schema: TableSchema): FormDefinition {
  const fields = form.fields.map((asked) => {
    const images = new Map(enumOptions(schema.fields.find((f) => f.name === asked.name)).flatMap((o) => (o.image ? [[o.value, o.image] as const] : [])));
    return images.size === 0 ? asked : { ...asked, choices: asked.choices.map((c) => (images.has(c.value) ? { ...c, image: images.get(c.value)! } : c)) };
  });
  return fields.some((f, i) => f !== form.fields[i]) ? { ...form, fields } : form;
}
