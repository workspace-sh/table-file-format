// Whether the app is at the front, for a table drawn in one (useTableApp's
// `front`): what's left to write is written as it leaves, which may be the
// last it hears before the system ends it. The web's is useFront.web.ts.

import { useEffect } from "react";
import { AppState } from "react-native";

export function useFront(front: (active: boolean) => Promise<void>): void {
  useEffect(() => {
    const heard = AppState.addEventListener("change", (next) => void front(next === "active"));
    return () => heard.remove();
  }, [front]);
}
