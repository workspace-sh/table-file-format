// useFront for a page in the browser: hidden, left or closed, it writes
// what's left; shown again, it tries again what couldn't be written.

import { useEffect } from "react";

export function useFront(front: (active: boolean) => Promise<void>): void {
  useEffect(() => {
    const changed = () => void front(document.visibilityState !== "hidden");
    const left = () => void front(false);
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("pagehide", left);
    return () => {
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("pagehide", left);
    };
  }, [front]);
}
