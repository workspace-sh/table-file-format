/** A picture that can be loaded, on iOS: SF Symbol `photo`, as a document's image chip shows it. */
import { PlatformColor } from "react-native";
import { SymbolView } from "expo-symbols";

// A box of its own size, so the chip's row centres it on the label; the gap is the chip's (columnGap).
export function PictureMark() {
  return <SymbolView name="photo" size={17} style={{ width: 21, height: 17 }} resizeMode="scaleAspectFit" tintColor={PlatformColor("secondaryLabel")} />;
}
