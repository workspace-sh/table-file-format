// What a choice may look like besides its colour (SPEC section 2, "Choices";
// DECISIONS D77): an icon, by an emoji or a name from a closed list, or a
// picture kept in a file beside the table. Display-only, like its colour.

/**
 * The names an icon may have. They belong to the format and name things,
 * never one platform's symbols: each app draws every one in its own. The same
 * list, in the same words, as a question's choices have in Workspace actions.
 * Adding a name breaks nothing; renaming one does.
 */
export const CHOICE_ICONS = [
  // People and places
  "person", "people", "home", "building", "place", "flag", "globe",
  // Time
  "calendar", "clock", "sun", "moon",
  // Things
  "book", "file", "folder", "link", "mail", "phone", "camera", "image", "music", "key", "lock", "tag", "gift", "money", "cart", "tool", "bell",
  // Getting about
  "walk", "bike", "car", "bus", "train", "plane", "boat",
  // Food and nature
  "food", "drink", "leaf", "animal", "cloud", "rain",
  // Marks
  "star", "heart", "check", "close", "question", "warning", "info",
] as const;

/** One of them. */
export type ChoiceIcon = (typeof CHOICE_ICONS)[number];

const NAMES: ReadonlySet<string> = new Set(CHOICE_ICONS);

const between = (c: number, from: number, to: number): boolean => c >= from && c <= to;
const isPicture = (c: number): boolean => between(c, 0x1f300, 0x1faff) || between(c, 0x1f000, 0x1f0ff) || between(c, 0x2600, 0x27bf) || between(c, 0x2b00, 0x2bff) || between(c, 0x2300, 0x23ff);
const isFlagLetter = (c: number): boolean => between(c, 0x1f1e6, 0x1f1ff);
/** What changes the emoji before it: how it's drawn, its skin, a flag's region. */
const isChange = (c: number): boolean => c === 0xfe0f || between(c, 0x1f3fb, 0x1f3ff) || between(c, 0xe0020, 0xe007f);

/** Whether `s` is one emoji and nothing else. By its code points: not every JavaScript engine an app runs on can be asked. */
function isEmoji(s: string): boolean {
  const c = Array.from(s, (x) => x.codePointAt(0)!);
  if (c.length === 2 && isFlagLetter(c[0]!) && isFlagLetter(c[1]!)) return true;
  if (/^[0-9#*]️?⃣$/.test(s)) return true;
  // One, or several joined into one (a family, a person at work).
  return s.split("‍").every((part) => {
    const [first, ...rest] = Array.from(part, (x) => x.codePointAt(0)!);
    return first !== undefined && isPicture(first) && rest.every(isChange);
  });
}

/** A choice's icon as a reader shows it: an emoji, or one of `CHOICE_ICONS`. Nothing for anything else, which is no icon. */
export function choiceIcon(icon: unknown): string | undefined {
  return typeof icon === "string" && (NAMES.has(icon) || isEmoji(icon)) ? icon : undefined;
}

/**
 * A choice's picture as a reader looks for it: its path from the folder the
 * `.table` is in. Nothing for a web address, a path from the root, or one
 * that names anything hidden. The reader also makes sure it doesn't lead out
 * of the workspace, as it knows where that is.
 */
export function choicePicture(image: unknown): string | undefined {
  if (typeof image !== "string" || image.trim() === "" || image.length > 1024) return undefined;
  const parts = image.split("/");
  // A scheme, the root, or something hidden.
  if (parts[0] === "" || parts[0]!.includes(":") || parts.some((p) => p.startsWith(".") && p !== "." && p !== "..")) return undefined;
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u001f\u007f]/.test(image) ? undefined : image;
}
