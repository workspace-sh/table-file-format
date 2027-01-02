// What a row linked from another table is, beside its name wherever it's
// picked, told from the linked table itself: its picture, else the colour of
// its choice, as a dot, else nothing but its name. One place decides, so
// every platform's picker shows a row the same way.

import { enumOptions, type Field, type ParsedTable, type Row } from "@workspace.sh/table-core";
import { isImageFile, type LinkedAttachmentUrl } from "./Attachments";
import { relationOptions } from "./cellEdit";

/** A row's picture, not yet asked for: a list asks for the ones it shows. */
export interface RowPicture {
  /** Its file's name, or its address on the web. */
  name: string;
  /** Where it's drawn from, as `AttachmentUrl` says it: `null` while it's on its way. */
  url: () => string | null | undefined;
}

/** A linked table's row, as a picker offers it. */
export interface LinkedRow {
  value: string;
  label: string;
  picture?: RowPicture;
  /** The colour of its choice. */
  color?: string;
  /** A row, not a choice: its colour is a dot before its name, never a tag around it. */
  linked: true;
}

/** What the host can show a picture from. */
export interface PictureSources {
  /** Where a linked table's attachments are (AttachmentsProvider's `linked`). Absent: none are shown. */
  attachment?: LinkedAttachmentUrl | undefined;
  /** Whether the reader has agreed to load a picture from its site (`remoteImages.mayLoad`). Absent: none are. */
  mayLoad?: ((url: string) => boolean) | undefined;
  /** The platform, for the images it can draw (isImageFile). */
  os?: string | undefined;
}

const webAddress = (value: unknown): string | undefined => (typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : undefined);

const live = (table: ParsedTable, name: string | undefined): Field | undefined => table.schema.fields.find((f) => f.name === name && !f.deprecated);

/** The field a linked table's rows take their picture from: what its gallery leads with, else its first attached field, whichever first holds a picture. */
export function pictureField(table: ParsedTable, os?: string): Field | undefined {
  const led = table.views.filter((v) => v.layout === "gallery").map((v) => live(table, v.gallery_field));
  const attached = table.schema.fields.filter((f) => f.attachment && !f.deprecated);
  return [...led, ...attached].find((field) =>
    table.rows.some((row) => {
      const value = field && row[field.name];
      return field?.attachment ? typeof value === "string" && isImageFile(value, os) : webAddress(value) !== undefined;
    }),
  );
}

/** The choice a linked table's rows take their colour from: what its board is grouped by. None without a board, or with boards grouped by different ones. */
export function colorField(table: ParsedTable): Field | undefined {
  const grouped = new Set(table.views.filter((v) => v.layout === "board").map((v) => v.board_field ?? "status"));
  const field = grouped.size === 1 ? live(table, [...grouped][0]) : undefined;
  return field && field.type !== "array" && enumOptions(field).some((o) => o.color) ? field : undefined;
}

function pictureOf(row: Row, field: Field, tableName: string, { attachment, mayLoad, os }: PictureSources): RowPicture | undefined {
  const value = row[field.name];
  if (field.attachment) return attachment && typeof value === "string" && isImageFile(value, os) ? { name: value, url: () => attachment(tableName, value) } : undefined;
  const address = webAddress(value);
  return address !== undefined && mayLoad?.(address) ? { name: address, url: () => address } : undefined;
}

/** The rows a linked field can point at (relationOptions), each with what it is. */
export function linkedRows(field: Field | undefined, relatedTables: Record<string, ParsedTable> | undefined, sources: PictureSources = {}): LinkedRow[] {
  const name = field?.relation?.table;
  const table = name === undefined ? undefined : relatedTables?.[name];
  if (!table) return [];
  const pictured = pictureField(table, sources.os);
  const coloured = colorField(table);
  const colors = new Map(enumOptions(coloured).map((o) => [o.value, o.color] as const));
  return relationOptions(field, relatedTables).map((option, i) => {
    const row = table.rows[i]!;
    const picture = pictured && pictureOf(row, pictured, name!, sources);
    const color = picture || !coloured ? undefined : colors.get(String(row[coloured.name] ?? ""));
    return { ...option, ...(picture ? { picture } : {}), ...(color ? { color } : {}), linked: true };
  });
}

/** Whether any of a list's rows has a picture, so the rest keep its place and their names line up. */
export function hasPictures(options: readonly { picture?: RowPicture | undefined }[]): boolean {
  return options.some((o) => o.picture !== undefined);
}
