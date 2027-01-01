/** Web variant of `Icon.tsx`: Lucide's shape, in the text's colour. Decorative: what it's on carries the name. */
import { ICONS, type IconProps } from "./icons";

export type { IconName, IconProps } from "./icons";

export function Icon({ name, size = 16 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, pointerEvents: "none" }}
    >
      {ICONS[name].paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
