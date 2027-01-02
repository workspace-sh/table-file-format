/**
 * A choice's icon where a platform draws no outlines yet (Android): an emoji,
 * and nothing for a name (`drawsIcon`), whose choice then shows its colour.
 * The web has `ChoiceIcon.web.tsx`, Apple's platforms their own.
 */
import { choiceDrawing } from "../choiceIcons";
import type { ChoiceIconProps } from "./ChoiceIcon.types";
import { Emoji } from "./Emoji";

export const drawsIcon = (icon: string): boolean => choiceDrawing(icon) === undefined;

export function ChoiceIcon({ icon, size }: ChoiceIconProps) {
  return drawsIcon(icon) ? <Emoji icon={icon} size={size} /> : null;
}
