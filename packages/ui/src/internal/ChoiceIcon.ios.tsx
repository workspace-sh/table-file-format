/** iOS: the SF Symbol of the same meaning, in the system's colour of its choice, or a tag's text's. */
import { SymbolView } from "expo-symbols";
import { PlatformColor } from "react-native";

import { choiceDrawing } from "../choiceIcons";
import { pillColors } from "../display";
import type { ChoiceIconProps } from "./ChoiceIcon.types";
import { Emoji } from "./Emoji";
import { systemDot } from "./systemDot.ios";
import { useDark } from "./useDark";

export const drawsIcon = (_icon: string): boolean => true;

export function ChoiceIcon({ icon, size, color, inTag }: ChoiceIconProps) {
  const dark = useDark();
  const drawing = choiceDrawing(icon);
  if (!drawing) return <Emoji icon={icon} size={size} />;
  const tint = inTag ? pillColors(color)[dark ? "dark" : "light"].fg : color === undefined ? PlatformColor("secondaryLabel") : systemDot(color, dark);
  return <SymbolView name={drawing.sf as never} size={size} tintColor={tint} resizeMode="scaleAspectFit" style={{ width: size, height: size }} />;
}
