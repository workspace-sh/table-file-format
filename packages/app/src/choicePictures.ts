// Where a choice's picture is (SPEC section 2, "Choices"; D77): a file by its
// path from the folder the `.table` is in, which a table doesn't carry and
// never leads out of the workspace by.

import { choicePicture } from "@workspace.sh/table-core";
import { insidePath, resolvePath } from "./embed.ts";

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.replace(/\/+$/, "").lastIndexOf("/"))) || "/";

/**
 * The picture at `image`, for the `.table` at `file`. `within`: the workspace
 * it may be found in, the file's own folder when not given. Nothing for a
 * web address, a hidden file, or a path that leads out of there. An app that
 * can follow links on disk makes sure of them too.
 */
export function choicePicturePath(file: string, image: string, within: string = folderOf(file)): string | undefined {
  const path = choicePicture(image);
  if (path === undefined) return undefined;
  const at = resolvePath(folderOf(file), path);
  return insidePath(at, resolvePath(within, ".")) ? at : undefined;
}
