/** A picture that can be loaded, on iOS: SF Symbol `photo`, as a document's image chip shows it. */
import { PlatformColor } from "react-native";
import { SymbolView } from "expo-symbols";

export function PictureMark() {
  return <SymbolView name="photo" size={17} style={{ marginEnd: 6 }} tintColor={PlatformColor("secondaryLabel")} />;
}
