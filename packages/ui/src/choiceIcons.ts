// What a choice's icon is drawn as, by its name in the format (SPEC section 2,
// "Choices"; table-core's CHOICE_ICONS): an outline of our own on the web and
// Linux, and the SF Symbol of the same meaning on Apple's platforms. The
// outlines are drawn for this library, 24 by 24 and stroked 2 wide with round
// ends, the weight of the controls' own icons (internal/icons.ts). A name
// that isn't here draws nothing: never one that means something else.

import type { ChoiceIcon } from "@workspace.sh/table-core";

interface Drawing {
  /** The outline's strokes, as SVG paths. */
  paths: readonly string[];
  /** SF Symbol. */
  sf: string;
}

export const CHOICE_DRAWINGS: Readonly<Record<ChoiceIcon, Drawing>> = {
  person: { sf: "person", paths: ["M8.5 7.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0z", "M5 20a7 6.5 0 0 1 14 0"] },
  people: { sf: "person.2", paths: ["M6 8.5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z", "M3 19.5a6 5.5 0 0 1 12 0", "M15.5 5.7a3 3 0 0 1 0 5.6", "M18 14.7a5.5 5.5 0 0 1 3 4.8"] },
  home: { sf: "house", paths: ["M3.5 11.5 12 4l8.5 7.5", "M6 9.5v10.5h12V9.5", "M10 20v-5.5h4V20"] },
  building: { sf: "building.2", paths: ["M6 20.5v-17h12v17", "M3.5 20.5h17", "M10 7.5h.01", "M14 7.5h.01", "M10 11.5h.01", "M14 11.5h.01", "M10.5 20.5V16h3v4.5"] },
  place: { sf: "mappin.and.ellipse", paths: ["M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z", "M9.8 10a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0z"] },
  flag: { sf: "flag", paths: ["M6 21V4", "M6 4.5h13l-3.5 4.25L19 13H6"] },
  globe: { sf: "globe", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z", "M3 12h18", "M12 3c-5 5-5 13 0 18", "M12 3c5 5 5 13 0 18"] },
  calendar: { sf: "calendar", paths: ["M6 5.5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z", "M4 10.5h16", "M8.5 3v4", "M15.5 3v4"] },
  clock: { sf: "clock", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z", "M12 7v5.2l3.2 1.9"] },
  sun: { sf: "sun.max", paths: ["M8.2 12a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0z", "M12 2.8v1.7", "M12 19.5v1.7", "M2.8 12h1.7", "M19.5 12h1.7", "M5.5 5.5l1.2 1.2", "M17.3 17.3l1.2 1.2", "M5.5 18.5l1.2-1.2", "M17.3 6.7l1.2-1.2"] },
  moon: { sf: "moon", paths: ["M20 14.5A8.5 8.5 0 1 1 9.5 4a8 8 0 0 0 10.5 10.5z"] },
  book: { sf: "book", paths: ["M12 6.5c-2-1.5-5-2-8.5-2v13c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2v-13c-3.5 0-6.5.5-8.5 2z", "M12 6.5v13"] },
  file: { sf: "doc", paths: ["M6 3.5h8l4.5 4.5v12.5H6z", "M14 3.5V8h4.5"] },
  folder: { sf: "folder", paths: ["M3.5 19V5.5h6l2 2.5h9v11z"] },
  link: { sf: "link", paths: ["M6.5 8.5h4a3.5 3.5 0 0 1 0 7h-4a3.5 3.5 0 0 1 0-7z", "M13.5 8.5h4a3.5 3.5 0 0 1 0 7h-4a3.5 3.5 0 0 1 0-7z"] },
  mail: { sf: "envelope", paths: ["M3.5 5.5h17v13h-17z", "M3.5 6.5l8.5 7 8.5-7"] },
  phone: { sf: "phone", paths: ["M9 2.5h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z", "M11 18h2"] },
  camera: { sf: "camera", paths: ["M3.5 8h4L9 5.5h6L16.5 8h4v11.5h-17z", "M8.8 13.3a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0z"] },
  image: { sf: "photo", paths: ["M3.5 4.5h17v15h-17z", "M3.5 16.5l5-5 4 4 3-2.5 5 4", "M14.3 8.8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0z"] },
  music: { sf: "music.note", paths: ["M10 17.5V3.5c.5 3.5 7 3.5 7 8.5", "M4.5 17.5a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0 -5.5 0z"] },
  key: { sf: "key", paths: ["M3 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z", "M11 12h10v3.5", "M17 12v3"] },
  lock: { sf: "lock", paths: ["M7 11h10a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V13a2 2 0 0 1 2-2z", "M8 11V7.5a4 4 0 0 1 8 0V11", "M12 15v1.5"] },
  tag: { sf: "tag", paths: ["M3.5 12V3.5H12l8.5 8.5-8.5 8.5z", "M8 8h.01"] },
  gift: { sf: "gift", paths: ["M4 8.5h16v4H4z", "M5.5 12.5v8h13v-8", "M12 8.5v12", "M12 8.5c-3 0-4.5-1.3-4.5-3S9.4 3 10.3 4.3 12 8.5 12 8.5s.8-2.9 1.7-4.2 2.8-.5 2.8 1.2-1.5 3-4.5 3z"] },
  money: { sf: "banknote", paths: ["M4 7.5h15.5v12.5H4z", "M4 7.5l12-4v4", "M19.5 11.5h-3.5a2.25 2.25 0 0 0 0 4.5h3.5"] },
  cart: { sf: "cart", paths: ["M2.5 4h3l2.5 11.5h10l2.3-8H6.3", "M8.3 19.3a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0z", "M15.3 19.3a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0z"] },
  tool: { sf: "hammer", paths: ["M11.5 3.5l8.5 8.5-3.2 3.2-8.5-8.5z", "M12.5 11 4 19.5"] },
  bell: { sf: "bell", paths: ["M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z", "M10 21h4", "M12 5V3"] },
  walk: { sf: "figure.walk", paths: ["M11.3 4.2a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0z", "M12 8.5l-1.5 5.5 3.5 2.5 1 4.5", "M10.5 14l-1 3.5L6.5 21", "M7 12.5l1.7-3.2L12 8.5l2 3 3 .8"] },
  bike: { sf: "bicycle", paths: ["M2 16a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0z", "M15 16a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0z", "M5.5 16 8.9 9.5h6.7L12 16z", "M14 5.5h2.2l2.3 10.5", "M7.5 6.5h3"] },
  car: { sf: "car", paths: ["M4.5 17h-2v-4.5l3-1 2.5-5h7l4 5 2.5 1V17h-2", "M8.5 17h7", "M4.5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z", "M15.5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z", "M5.5 11.5H19"] },
  bus: { sf: "bus", paths: ["M5 17.5H2.5v-12H20l1.5 6v6H19", "M9 17.5h6", "M5 17.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z", "M15 17.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z", "M2.5 11.5h19", "M8.5 5.5v6", "M14.5 5.5v6"] },
  train: { sf: "tram", paths: ["M7 3.5h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-9a2 2 0 0 1 2-2z", "M5 10.5h14", "M9 14h.01", "M15 14h.01", "M8.5 17.5 6 21", "M15.5 17.5 18 21"] },
  plane: { sf: "airplane", paths: ["M12 2.5c-1 0-1.6 1.2-1.6 2.6V9L3 13.5V16l7.4-2v4L8 20v1.5l4-1 4 1V20l-2.4-2v-4l7.4 2v-2.5L13.6 9V5.1c0-1.4-.6-2.6-1.6-2.6z"] },
  boat: { sf: "sailboat", paths: ["M3 16.5h18l-2.5 4h-13z", "M12 13.5V3.5l6.5 10z", "M8.8 13.5H5l3.8-6z"] },
  food: { sf: "fork.knife", paths: ["M5 3.5v4a2.5 2.5 0 0 0 5 0v-4", "M7.5 3.5V21", "M17.5 21V3.5c-2.5 1.5-3.5 5-3.5 9.5h3.5"] },
  drink: { sf: "cup.and.saucer", paths: ["M4.5 8.5h12v5.5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z", "M16.5 10h1.3a2.3 2.3 0 0 1 0 4.6h-1.4", "M8.5 5.5V3", "M12.5 5.5V3"] },
  leaf: { sf: "leaf", paths: ["M6.5 17.5C2.5 11 9 4 20 4c.5 11-7 17.5-13.5 13.5z", "M3.5 20.5 13 11"] },
  animal: { sf: "pawprint", paths: ["M12 12.5c-2.8 0-5 2.6-5 4.8 0 1.6 1.2 2.5 2.5 2.5 1 0 1.5-.5 2.5-.5s1.5.5 2.5.5c1.3 0 2.5-.9 2.5-2.5 0-2.2-2.2-4.8-5-4.8z", "M3.4 11.5a1.4 1.7 0 1 0 2.8 0a1.4 1.7 0 1 0 -2.8 0z", "M7.5 6.2a1.5 1.9 0 1 0 3 0a1.5 1.9 0 1 0 -3 0z", "M13.5 6.2a1.5 1.9 0 1 0 3 0a1.5 1.9 0 1 0 -3 0z", "M17.8 11.5a1.4 1.7 0 1 0 2.8 0a1.4 1.7 0 1 0 -2.8 0z"] },
  cloud: { sf: "cloud", paths: ["M7 18.5a4.2 4.2 0 0 1-.4-8.4 5.8 5.8 0 0 1 11.1 1.5 3.5 3.5 0 0 1-.4 6.9z"] },
  rain: { sf: "cloud.rain", paths: ["M7 14.5a3.7 3.7 0 0 1-.3-7.4 5.6 5.6 0 0 1 10.8 1.2 3.2 3.2 0 0 1-.3 6.2z", "M8.5 18l-1 2.8", "M12.5 18l-1 2.8", "M16.5 18l-1 2.8"] },
  star: { sf: "star", paths: ["M12.00 3.80L14.35 9.56L20.56 10.02L15.80 14.04L17.29 20.08L12.00 16.80L6.71 20.08L8.20 14.04L3.44 10.02L9.65 9.56z"] },
  heart: { sf: "heart", paths: ["M12 20.5C6 16 3.5 12.6 3.5 9.2A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.5c0 3.4-2.5 6.8-8.5 11.3z"] },
  check: { sf: "checkmark", paths: ["M4.5 12.5 10 18 19.5 6.5"] },
  close: { sf: "xmark", paths: ["M6 6l12 12", "M18 6 6 18"] },
  question: { sf: "questionmark.circle", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z", "M9.6 9.4a2.5 2.5 0 1 1 3.5 2.4c-.8.4-1.1.9-1.1 1.7", "M12 16.8h.01"] },
  warning: { sf: "exclamationmark.triangle", paths: ["M12 3.5 21.5 20h-19z", "M12 10v4.5", "M12 17.2h.01"] },
  info: { sf: "info.circle", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z", "M12 11v6", "M12 7.3h.01"] },
};

/** The drawing of a name on the list; none for an emoji, or anything else. */
export function choiceDrawing(icon: string): Drawing | undefined {
  return Object.hasOwn(CHOICE_DRAWINGS, icon) ? CHOICE_DRAWINGS[icon as ChoiceIcon] : undefined;
}
