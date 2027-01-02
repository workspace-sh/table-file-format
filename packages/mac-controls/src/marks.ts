// What a choice looks like, as the native half draws it (macos/TableChoiceMark.swift).

import { choiceDrawing, type ChoiceLook } from "@workspace.sh/table-ui/shared";

export interface NativeMark {
  /** EnumColor. */
  color?: string;
  /** Its icon: an SF Symbol's name, or an emoji. */
  symbol?: string;
  emoji?: string;
  /** An address. */
  picture?: string;
}

/** `look` in words, with a place for its picture where there is one now. */
export function nativeMark({ color, icon, picture }: ChoiceLook): NativeMark {
  const at = picture?.url();
  const drawing = icon === undefined ? undefined : choiceDrawing(icon);
  return {
    ...(color !== undefined ? { color } : {}),
    ...(drawing ? { symbol: drawing.sf } : icon !== undefined ? { emoji: icon } : {}),
    ...(at ? { picture: at } : {}),
  };
}
