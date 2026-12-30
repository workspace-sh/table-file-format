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
import type { FormSlot } from "@workspace.sh/table-ui/shared";

const NativeForm = requireNativeComponent<
  ViewProps & {
    picture: string;
    paged: boolean;
    onAction: (event: { nativeEvent: { action: PictureAction } }) => void;
    onContentHeight: (event: { nativeEvent: { height: number } }) => void;
  }
>("TableFormView");

/** A contact or a link pressed: the system opens it. */
const openAway = (address: string) => void Linking.openURL(address).catch(() => {});

export const MacForm: FormSlot = (props) => {
  const { picture, act } = useFormPicture({ onOpen: openAway, ...props });
  const paged = useContext(PageScrollContext) !== null;
  // Until the form has said how tall it is: a point, so it's laid out and can measure itself.
  const [height, setHeight] = useState(1);
  return (
    <NativeForm
      style={paged ? [styles.paged, { height }] : styles.fill}
      picture={JSON.stringify(picture)}
      paged={paged}
      onAction={(e) => act(e.nativeEvent.action)}
      onContentHeight={(e) => setHeight(Math.ceil(e.nativeEvent.height))}
    />
  );
};

const styles = StyleSheet.create({ fill: { flex: 1, alignSelf: "stretch" }, paged: { alignSelf: "stretch" } });
