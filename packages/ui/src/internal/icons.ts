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
} as const;

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  /** In points; 16 when absent. */
  size?: number;
  /** Its colour where it can't take the text's (Apple's platforms); the web's is always the text's. */
  tint?: "link" | "quiet" | "onAccent";
}
