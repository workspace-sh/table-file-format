import { useContext, useMemo } from "react";
import { ChoicePicturesContext } from "./Attachments";
import type { ChoicePictures } from "./choiceLook";

/** What choices' pictures can be shown from here; undefined where the host finds none. */
export function useChoicePictures(os?: string): ChoicePictures | undefined {
  const url = useContext(ChoicePicturesContext);
  return useMemo(() => (url ? { url, os } : undefined), [url, os]);
}
