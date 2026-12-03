/** A picture that can be loaded, on the Mac: SF Symbol `photo` (TableSymbol, as ErrorMark draws), else nothing. */
import { TableSymbol } from "./ErrorMark.macos";

export function PictureMark() {
  if (!TableSymbol) return null;
  return <TableSymbol name="photo" pointSize={22} tint="secondaryLabel" style={{ width: 30, height: 26 }} />;
}
