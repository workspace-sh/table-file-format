// A choice's dot in UIKit's own menu, as react-native-ios-context-menu takes
// it. UIMenu draws a symbol in the menu's text colour, unless the image has
// its own (UIImage's withTintColor, `alwaysOriginal`). Expo UI has no way to
// give a SwiftUI menu such an image, which is why choices with colours are
// in UIKit's.

import { choiceDot } from "./choiceDots";
import type { MenuIcon } from "./contextMenu.types";

/** The system colours the package knows by name (DGSwiftUtilities' UIColor+Helpers); another name is no colour to it, and the dot would be the text's. */
const KNOWN = new Set(["systemBlue", "systemGreen", "systemOrange", "systemPink", "systemPurple", "systemRed", "systemTeal", "systemYellow", "systemIndigo", "systemGray"]);

export function menuDot(color: string): MenuIcon {
  const { light, dark, system } = choiceDot(color);
  return {
    type: "IMAGE_SYSTEM",
    imageValue: { systemName: "circle.fill" },
    imageOptions: { tint: system !== undefined && KNOWN.has(system) ? system : { dynamic: { light, dark } }, renderingMode: "alwaysOriginal" },
  };
}
