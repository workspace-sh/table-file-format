import { useSyncExternalStore } from "react";

const query = () => (typeof window === "undefined" || !window.matchMedia ? null : window.matchMedia("(prefers-color-scheme: dark)"));

function subscribe(changed: () => void) {
  const q = query();
  q?.addEventListener("change", changed);
  return () => q?.removeEventListener("change", changed);
}

/** Whether the page is drawn dark, followed as it changes: for what is drawn with literal colours. */
export function useDark(): boolean {
  return useSyncExternalStore(subscribe, () => query()?.matches === true, () => false);
}
