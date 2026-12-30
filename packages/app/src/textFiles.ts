// The Markdown files beside a `.table`, for a form's text to be copied from
// (SPEC section 4, "Text in a form"), over any file system. Only the ones in
// the `.table`'s own folder: a form names the file it copied, and whoever wrote
// that name mustn't have another file on this device read by it.

import type { TableFs } from "@workspace.sh/table-core/io";
import type { TextFiles } from "@workspace.sh/table-ui/shared";

const MARKDOWN = /^[^/\\]+\.(md|markdown)$/i;

export function textFilesBeside(fs: Pick<TableFs, "list" | "readText">, tablePath: string): TextFiles {
  const folder = tablePath.replace(/\/+$/, "").replace(/\/[^/]*$/, "");
  return {
    list: async () => ((await fs.list(folder)) ?? []).filter((e) => !e.directory && !e.name.startsWith(".") && MARKDOWN.test(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b)),
    read: async (file) => (MARKDOWN.test(file) ? fs.readText(`${folder}/${file}`) : null),
  };
}
