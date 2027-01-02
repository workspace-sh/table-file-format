// A form view on the Mac (table-ui's Form slot): the system's grouped form,
// drawn by macos/TableFormView.swift from table-ui's formPicture, which
// decides everything about filling it in, as it does for the iPhone.
//
// Where it sits in a page that scrolls (a document's scroll view, as
// Workspace's pane has it), the page scrolls it: the form is as tall as what
// it holds, which it says (onContentHeight). Filling the space (flex 1)
// there is no height at all, and the form would be drawn as nothing.

import { useContext, useState } from "react";
import { Linking, requireNativeComponent, StyleSheet, type ViewProps } from "react-native";
import { PageScrollContext } from "@workspace.sh/table-ui";
import { useFormPicture, type PictureAction } from "@workspace.sh/table-ui/form";
import { choiceLook, useChoicePictures, type FormSlot } from "@workspace.sh/table-ui/shared";
import { nativeMark } from "./marks";

const NativeForm = requireNativeComponent<
  ViewProps & {
    picture: string;
    paged: boolean;
    onAction: (event: { nativeEvent: { action: PictureAction } }) => void;
    onContentHeight: (event: { nativeEvent: { height: number } }) => void;
  }
>("TableFormView");

interface Option {
  value: string;
  label: string;
  color?: string;
  icon?: string;
  image?: string;
}
/** A choice in the picture, that has a look of its own. */
const isOption = (part: unknown): part is Option => typeof part === "object" && part !== null && "value" in part && "label" in part && ("icon" in part || "image" in part);

/** A contact or a link pressed: the system opens it. */
const openAway = (address: string) => void Linking.openURL(address).catch(() => {});

export const MacForm: FormSlot = (props) => {
  const { picture, act } = useFormPicture({ onOpen: openAway, ...props });
  const pictures = useChoicePictures("macos");
  const marked = ({ color, icon, image, ...option }: Option) => ({ ...option, ...nativeMark(choiceLook({ color, icon, image }, pictures)) });
  const paged = useContext(PageScrollContext) !== null;
  // Until the form has said how tall it is: a point, so it's laid out and can measure itself.
  const [height, setHeight] = useState(1);
  return (
    <NativeForm
      style={paged ? [styles.paged, { height }] : styles.fill}
      // Each choice with what the system draws of it, and nothing of where its picture is but the address it's read from.
      picture={JSON.stringify(picture, (_key, part: unknown) => (isOption(part) ? marked(part) : part))}
      paged={paged}
      onAction={(e) => act(e.nativeEvent.action)}
      onContentHeight={(e) => setHeight(Math.ceil(e.nativeEvent.height))}
    />
  );
};

const styles = StyleSheet.create({ fill: { flex: 1, alignSelf: "stretch" }, paged: { alignSelf: "stretch" } });
