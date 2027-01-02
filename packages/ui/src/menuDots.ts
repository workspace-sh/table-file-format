// A choice's dot, or its icon, in UIKit's own menu, as react-native-ios-context-menu takes
// it. UIMenu draws a symbol in the menu's text colour, unless the image has
// its own (UIImage's withTintColor, `alwaysOriginal`). Expo UI has no way to
// give a SwiftUI menu such an image, which is why choices with colours are
// in UIKit's.

import { choiceDot } from "./choiceDots";
import { choiceDrawing } from "./choiceIcons";
import type { ChoiceLook } from "./choiceLook";
import type { MenuIcon } from "./contextMenu.types";

/** The system colours the package knows by name (DGSwiftUtilities' UIColor+Helpers); another name is no colour to it, and the dot would be the text's. */
const KNOWN = new Set(["systemBlue", "systemGreen", "systemOrange", "systemPink", "systemPurple", "systemRed", "systemTeal", "systemYellow", "systemIndigo", "systemGray"]);

export function menuDot(color: string, systemName = "circle.fill"): MenuIcon {
  const { light, dark, system } = choiceDot(color);
  return {
    type: "IMAGE_SYSTEM",
    imageValue: { systemName },
    imageOptions: { tint: system !== undefined && KNOWN.has(system) ? system : { dynamic: { light, dark } }, renderingMode: "alwaysOriginal" },
  };
}

/**
 * What a line of the menu has before its name: its icon's symbol, in its
 * colour where it has one and in the menu's text colour where it hasn't, or
 * the dot of its colour. An emoji isn't an image a menu takes, so it leads
 * the name. Not a picture: the menu would have every one before it opened.
 */
export function menuMark(label: string, { color, icon }: ChoiceLook): { actionTitle: string; icon?: MenuIcon } {
  const drawing = icon === undefined ? undefined : choiceDrawing(icon);
  if (drawing) return { actionTitle: label, icon: color === undefined ? { type: "IMAGE_SYSTEM", imageValue: { systemName: drawing.sf } } : menuDot(color, drawing.sf) };
  if (icon !== undefined) return { actionTitle: `${icon} ${label}` };
  return { actionTitle: label, ...(color !== undefined ? { icon: menuDot(color) } : {}) };
}
