// A form view on the Mac (table-ui's Form slot): the system's grouped form,
// drawn by macos/TableFormView.swift from table-ui's formPicture, which
// decides everything about filling it in, as it does for the iPhone.

import { requireNativeComponent, StyleSheet, type ViewProps } from "react-native";
import { useFormPicture, type PictureAction } from "@workspace.sh/table-ui/form";
import type { FormSlot } from "@workspace.sh/table-ui/shared";

const NativeForm = requireNativeComponent<ViewProps & { picture: string; onAction: (event: { nativeEvent: { action: PictureAction } }) => void }>("TableFormView");

export const MacForm: FormSlot = (props) => {
  const { picture, act } = useFormPicture(props);
  return <NativeForm style={styles.fill} picture={JSON.stringify(picture)} onAction={(e) => act(e.nativeEvent.action)} />;
};

const styles = StyleSheet.create({ fill: { flex: 1, alignSelf: "stretch" } });
