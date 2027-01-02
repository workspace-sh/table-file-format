import { useContext } from "react";
import type { Field, ParsedTable } from "@workspace.sh/table-core";
import { LinkedAttachmentsContext } from "./Attachments";
import { linkedRows, type LinkedRow } from "./linkedRows";
import type { ViewProps } from "./viewProps";

/** linkedRows, with the pictures the host can show here: `(field, relatedTables)`. */
export function useLinkedRows(remoteImages: ViewProps["remoteImages"], os?: string): (field: Field | undefined, relatedTables: Record<string, ParsedTable> | undefined) => LinkedRow[] {
  const attachment = useContext(LinkedAttachmentsContext);
  return (field, relatedTables) => linkedRows(field, relatedTables, { attachment, mayLoad: remoteImages?.mayLoad, os });
}
