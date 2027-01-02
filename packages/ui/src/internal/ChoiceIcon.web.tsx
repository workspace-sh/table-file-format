/** Web variant of `ChoiceIcon.tsx`: the library's own outline. Decorative: the choice's name is beside it. */
import { choiceDrawing } from "../choiceIcons";
import { pillColors } from "../display";
import type { ChoiceIconProps } from "./ChoiceIcon.types";
import { Emoji } from "./Emoji";
import { useDark } from "./useDark";

export const drawsIcon = (_icon: string): boolean => true;

export function ChoiceIcon({ icon, size, color, inTag }: ChoiceIconProps) {
  const dark = useDark();
  const drawing = choiceDrawing(icon);
  if (!drawing) return <Emoji icon={icon} size={size} />;
  // Its colour in the tone words are written in (D43): a thin line in a dot's yellow can't be seen on white.
  const ink = inTag ? "currentColor" : color === undefined ? (dark ? "#a1a1a8" : "#6e6e73") : pillColors(color)[dark ? "dark" : "light"].fg;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flexShrink: 0, pointerEvents: "none" }}>
      {drawing.paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
