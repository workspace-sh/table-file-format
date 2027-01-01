// What a choice is, beside its name wherever it's picked: a dot of its
// colour. The cells draw a choice as a tag in two tones (display.ts'
// PILL_PALETTE), which a menu has no room for, so a menu's dot is one
// colour, as Apple's systems draw each name for light and for dark. Where a
// platform has that colour itself, it's drawn by its name there.

import { enumOptions, type Field } from "@workspace.sh/table-core";

interface Dot {
  light: string;
  dark: string;
  /** UIKit's name for it; lime has none. */
  system?: string;
}

/** Each of the schema's colours (SPEC "enum colours") as a dot. */
export const CHOICE_DOTS: Readonly<Record<string, Dot>> = {
  gray: { light: "#8e8e93", dark: "#98989d", system: "systemGray" },
  brown: { light: "#ac7f5e", dark: "#b78a66", system: "systemBrown" },
  red: { light: "#ff383c", dark: "#ff4245", system: "systemRed" },
  orange: { light: "#ff8d28", dark: "#ff9230", system: "systemOrange" },
  yellow: { light: "#ffcc00", dark: "#ffd600", system: "systemYellow" },
  lime: { light: "#8cc733", dark: "#8cc733" },
  green: { light: "#34c759", dark: "#30d158", system: "systemGreen" },
  mint: { light: "#00c8b3", dark: "#00dac3", system: "systemMint" },
  teal: { light: "#00c3d0", dark: "#00d2e0", system: "systemTeal" },
  cyan: { light: "#00c0e8", dark: "#3cd3fe", system: "systemCyan" },
  blue: { light: "#0088ff", dark: "#0091ff", system: "systemBlue" },
  indigo: { light: "#6155f5", dark: "#6d7cff", system: "systemIndigo" },
  purple: { light: "#cb30e0", dark: "#db34f2", system: "systemPurple" },
  pink: { light: "#ff2d55", dark: "#ff375f", system: "systemPink" },
};

/** A choice's dot by its colour's name; a name not in the palette is gray, as its tag is (SPEC section 4). */
export function choiceDot(color: string): Dot {
  return Object.hasOwn(CHOICE_DOTS, color) ? CHOICE_DOTS[color]! : CHOICE_DOTS["gray"]!;
}

/** The dot's colour where it's drawn with a written one. */
export function dotColor(color: string, dark: boolean): string {
  return choiceDot(color)[dark ? "dark" : "light"];
}

/** Whether any of a list's choices has a dot, so the rest keep its place and their names line up. */
export function hasDots(options: readonly { color?: string | undefined }[]): boolean {
  return options.some((o) => o.color !== undefined);
}

/** A field's choices as a menu offers them: each one's name, and its colour where it has one. */
export function choiceOptions(field: Field | undefined): { value: string; label: string; color?: string }[] {
  return enumOptions(field).map((o) => ({ value: o.value, label: o.label ?? o.value, ...(o.color ? { color: o.color } : {}) }));
}
