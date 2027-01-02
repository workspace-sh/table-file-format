import { PlatformColor, type ColorValue } from "react-native";

import { choiceDot } from "../choiceDots";

/** The choice's colour, as the system has it where it does. */
export function systemDot(color: string, dark: boolean): ColorValue {
  const dot = choiceDot(color);
  return dot.system !== undefined ? PlatformColor(dot.system) : dot[dark ? "dark" : "light"];
}
