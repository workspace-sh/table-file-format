/** A chart's shapes on iOS and Android, drawn by react-native-svg (ChartImage.web.tsx and .macos.tsx for the others). */
import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import type { ChartImageProps } from "./ChartImage.types";

export function ChartImage({ svg, width, height, label }: ChartImageProps) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height }}>
      <SvgXml xml={svg} width={width} height={height} />
    </View>
  );
}
