// A name to type (a table's new one, a cell's note, a range of cells to merge),
// asked in the system's own text prompt: Alert.prompt, which iOS and React
// Native macOS draw as theirs. Where there's none (Android), nothing is asked
// and it's as if cancelled. The web's own is askName.web.ts.
import { Alert } from "react-native";
import type { NamePrompt } from "./creating.ts";

/** Whether this platform can ask for a name at all. */
export const asksNames = typeof Alert.prompt === "function";

export function askName(prompt: NamePrompt, onText: (text: string) => void, onCancel: () => void): void {
  if (!asksNames) return onCancel();
  Alert.prompt(
    prompt.heading,
    undefined,
    [
      // First: on the Mac the first button is the one Return presses. iOS puts Cancel in its own place, whatever the order.
      { text: prompt.action, onPress: (text?: string) => onText(text ?? "") },
      { text: "Cancel", style: "cancel", onPress: onCancel },
    ],
    "plain-text",
    prompt.value ?? "",
  );
}
