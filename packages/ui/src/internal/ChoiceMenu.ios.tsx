/**
 * iOS: the system's menu of choices as UIKit draws it, opened by a tap on
 * what it holds: each choice with its dot, where it has a colour, and the
 * chosen one ticked.
 */
import type { ReactNode } from "react";
import { PlatformColor, StyleSheet, Text, View, type ColorValue, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView } from "expo-symbols";

import { ContextMenuButton } from "../contextMenu";
import type { SelectOption } from "../controlSlots";
import { choiceDot } from "../choiceDots";
import { menuDot } from "../menuDots";
import { useDark } from "./useDark";

/** An action is told by its key, and "" is a choice of none. */
const NONE = "\u0000none";

export function ChoiceMenu({ value, options, onChange, label, style, children }: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label?: string | undefined;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <ContextMenuButton
      isMenuPrimaryAction
      style={style}
      menuConfig={{
        menuTitle: label ?? "",
        menuItems: options.map((o) => ({
          actionKey: o.value === "" ? NONE : o.value,
          actionTitle: o.label,
          ...(o.value === value ? { menuState: "on" as const } : {}),
          ...(o.disabled ? { menuAttributes: ["disabled" as const] } : {}),
          ...(o.color !== undefined ? { icon: menuDot(o.color) } : {}),
        })),
      }}
      onPressMenuItem={({ nativeEvent: { actionKey } }) => {
        const next = actionKey === NONE ? "" : actionKey;
        if (next !== value) onChange(next);
      }}
    >
      {children}
    </ContextMenuButton>
  );
}

/** The choice's colour, as the system has it where it does. */
export function systemDot(color: string, dark: boolean): ColorValue {
  const dot = choiceDot(color);
  return dot.system !== undefined ? PlatformColor(dot.system) : dot[dark ? "dark" : "light"];
}

/** The same menu from its own button, as the system's menu picker draws one in a form: the choice with its dot, and the mark of a menu. */
export function ChoiceMenuButton({ value, options, onChange, label }: { value: string; options: SelectOption[]; onChange: (value: string) => void; label?: string | undefined }) {
  const dark = useDark();
  const chosen = options.find((o) => o.value === value);
  return (
    <ChoiceMenu value={value} options={options} onChange={onChange}>
      <View accessible accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: chosen?.label ?? "" }} style={styles.button}>
        {chosen?.color !== undefined ? <View style={[styles.dot, { backgroundColor: systemDot(chosen.color, dark) }]} /> : null}
        <Text numberOfLines={1} style={styles.chosen}>
          {chosen?.label ?? ""}
        </Text>
        <SymbolView name="chevron.up.chevron.down" size={13} tintColor={PlatformColor("secondaryLabel")} style={styles.mark} />
      </View>
    </ChoiceMenu>
  );
}

const styles = StyleSheet.create({
  // A finger's height without a taller row: a form's rows are 44 points already.
  button: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  chosen: { flexShrink: 1, fontSize: 17, color: PlatformColor("secondaryLabel") },
  mark: { width: 13, height: 13 },
});
