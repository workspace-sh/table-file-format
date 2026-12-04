/** A picture that can be loaded, on the Mac: SF Symbol `photo` (TableSymbol, as ErrorMark draws), else nothing. */
import { TableSymbol } from "./ErrorMark.macos";

export function PictureMark() {
  if (!TableSymbol) return null;
  return <TableSymbol name="photo" pointSize={13} tint="secondaryLabel" style={{ width: 18, height: 16 }} />;
}
