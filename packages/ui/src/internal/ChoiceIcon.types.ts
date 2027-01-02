export interface ChoiceIconProps {
  /** An emoji, or one of CHOICE_ICONS. */
  icon: string;
  /** Its square's side, in points. */
  size: number;
  /** Its choice's colour, by name, which it's drawn in. */
  color?: string | undefined;
  /** In a tag: in the tag's own text colour, its colour being the ground. */
  inTag?: boolean;
}
