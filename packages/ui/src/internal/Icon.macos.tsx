/** The Mac: the SF Symbol, drawn by the TableSymbol view of @workspace.sh/table-mac-controls, in a system colour. */
import { TableSymbol } from "./ErrorMark.macos";
import { Icon as CharacterIcon } from "./Icon.tsx";
import { ICONS, type IconProps } from "./icons";

export type { IconName, IconProps } from "./icons";

const TINTS = { link: "link", quiet: "secondaryLabel", onAccent: "white" } as const;

export function Icon(props: IconProps) {
  const { name, size = 16, tint } = props;
  if (!TableSymbol) return <CharacterIcon {...props} />;
  return <TableSymbol name={ICONS[name].sf} pointSize={size - 3} tint={TINTS[tint ?? "quiet"]} style={{ width: size, height: size }} />;
}
