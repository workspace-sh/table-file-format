/**
 * A chart's shapes on macOS: an image, through the patched decoder that hands
 * SVG to NSImage (apps/desktop/patches), since react-native-svg draws nothing
 * there. NSImage reads literal colours only, which is what a scene's SVG has.
 */
import { Image } from "react-native";
import type { ChartImageProps } from "./ChartImage.types";

export function ChartImage({ svg, width, height, label }: ChartImageProps) {
  return <Image accessible accessibilityRole="image" accessibilityLabel={label} source={{ uri: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` }} style={{ width, height }} />;
}
