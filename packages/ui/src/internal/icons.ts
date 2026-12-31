// The icons in the views' own controls, one set for every platform: Lucide's
// shapes (https://lucide.dev, ISC licence) on the web, and the SF Symbol of the
// same meaning on Apple's platforms. A character is never drawn as an icon where
// one of these can be.

export const ICONS = {
  // lucide: chevron-left
  back: { paths: ["m15 18-6-6 6-6"], sf: "chevron.backward", character: "‹" },
  // lucide: chevron-right
  next: { paths: ["m9 18 6-6-6-6"], sf: "chevron.forward", character: "›" },
  // lucide: chevron-down
  opens: { paths: ["m6 9 6 6 6-6"], sf: "chevron.down", character: "⌄" },
  // lucide: chevron-up
  closes: { paths: ["m18 15-6-6-6 6"], sf: "chevron.up", character: "⌃" },
  // lucide: arrow-up
  up: { paths: ["m5 12 7-7 7 7", "M12 19V5"], sf: "arrow.up", character: "↑" },
  // lucide: arrow-down
  down: { paths: ["M12 5v14", "m19 12-7 7-7-7"], sf: "arrow.down", character: "↓" },
  // lucide: x
  close: { paths: ["M18 6 6 18", "m6 6 12 12"], sf: "xmark", character: "✕" },
  // lucide: pencil
  edit: { paths: ["M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z", "m15 5 4 4"], sf: "pencil", character: "✎" },
  // lucide: check
  check: { paths: ["M20 6 9 17l-5-5"], sf: "checkmark", character: "✓" },
  // lucide: arrow-up-right
  leaves: { paths: ["M7 7h10v10", "M7 17 17 7"], sf: "arrow.up.right", character: "↗" },
  // lucide: corner-up-left
  return: { paths: ["M20 20v-7a4 4 0 0 0-4-4H4", "M9 14 4 9l5-5"], sf: "arrow.uturn.backward", character: "↩" },
  // lucide: info
  info: { paths: ["M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z", "M12 16v-4", "M12 8h.01"], sf: "info.circle", character: "i" },
  // lucide: triangle-alert
  warning: { paths: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"], sf: "exclamationmark.triangle", character: "!" },
  // lucide: user
  person: { paths: ["M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2", "M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8z"], sf: "person", character: "·" },
  // lucide: users
  people: { paths: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8z", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"], sf: "person.2", character: "·" },
  // lucide: mail
  mail: { paths: ["M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"], sf: "envelope", character: "·" },
  // lucide: circle-help
  question: { paths: ["M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"], sf: "questionmark.circle", character: "?" },
  // lucide: clock
  clock: { paths: ["M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z", "M12 6v6l4 2"], sf: "clock", character: "·" },
  // lucide: send
  send: { paths: ["m22 2-7 20-4-9-9-4Z", "M22 2 11 13"], sf: "paperplane", character: "·" },
  // lucide: shield-check
  shield: { paths: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "m9 12 2 2 4-4"], sf: "checkmark.shield", character: "·" },
  // lucide: id-card
  card: { paths: ["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M16 10h2", "M16 14h2", "M6.17 15a3 3 0 0 1 5.66 0", "M9 9a2 2 0 1 0 0 4 2 2 0 1 0 0-4z"], sf: "person.text.rectangle", character: "·" },
  // lucide: scale
  law: { paths: ["m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z", "m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z", "M7 21h10", "M12 3v18", "M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"], sf: "building.columns", character: "·" },
  // lucide: flag
  flag: { paths: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"], sf: "flag", character: "·" },
} as const;

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  /** In points; 16 when absent. */
  size?: number;
  /** Its colour where it can't take the text's (Apple's platforms); the web's is always the text's. */
  tint?: "link" | "quiet" | "onAccent";
}
