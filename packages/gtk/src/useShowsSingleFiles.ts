import type { Library } from "@workspace.sh/table-app";
import { showsSingleFile } from "@workspace.sh/table-app/node";
import { useEffect } from "react";

/** While these are on screen, the app's sync never makes a single file's working folder afresh under them. */
export function useShowsSingleFiles(library: Library): void {
  useEffect(() => {
    const stops = Object.values(library.singleFiles ?? {}).map(showsSingleFile);
    return () => stops.forEach((stop) => stop());
  }, [library]);
}
