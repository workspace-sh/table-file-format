/** The Mac: the SF Symbol of the same meaning (TableSymbol), in the system's colour of its choice, or a tag's text's. Without that view, nothing. */
import { choiceDot } from "../choiceDots";
import { choiceDrawing } from "../choiceIcons";
import { pillColors } from "../display";
import type { ChoiceIconProps } from "./ChoiceIcon.types";
import { Emoji } from "./Emoji";
import { TableSymbol } from "./ErrorMark.macos";
import { useDark } from "./useDark";

export const drawsIcon = (icon: string): boolean => TableSymbol !== null || choiceDrawing(icon) === undefined;

export function ChoiceIcon({ icon, size, color, inTag }: ChoiceIconProps) {
  const dark = useDark();
  const drawing = choiceDrawing(icon);
  if (!drawing) return <Emoji icon={icon} size={size} />;
  if (!TableSymbol) return null;
  const scheme = dark ? "dark" : "light";
  const tint = inTag ? pillColors(color)[scheme].fg : color === undefined ? "secondaryLabel" : (choiceDot(color).system ?? choiceDot(color)[scheme]);
  return <TableSymbol name={drawing.sf} pointSize={Math.round(size * 0.8)} tint={tint} style={{ width: size, height: size }} />;
}
