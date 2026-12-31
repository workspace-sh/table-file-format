/** iOS: the SF Symbol, in a system colour. */
import { SymbolView } from "expo-symbols";
import { PlatformColor } from "react-native";

import { ICONS, type IconProps } from "./icons";

export type { IconName, IconProps } from "./icons";

const TINTS = { link: "link", quiet: "secondaryLabel", onAccent: "white" } as const;

export function Icon({ name, size = 16, tint }: IconProps) {
  const colour = TINTS[tint ?? "quiet"];
  return <SymbolView name={ICONS[name].sf as never} size={size} tintColor={colour === "white" ? colour : PlatformColor(colour)} style={{ width: size, height: size }} />;
}
