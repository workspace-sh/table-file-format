import { useColorScheme } from "react-native";

/** Whether the app is drawn dark, followed as it changes: for what is drawn with literal colours. */
export function useDark(): boolean {
  return useColorScheme() === "dark";
}
