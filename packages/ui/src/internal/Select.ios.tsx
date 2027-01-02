/**
 * iOS default: the system's menu of choices (SwiftUI's Picker, from
 * @expo/ui), ticked at the chosen one, in Liquid Glass. Its button shows
 * the choice; or, given a `trigger` (a table cell's value), the trigger
 * itself opens the menu, so a selected cell's next tap chooses. Choices with
 * colours or icons are in UIKit's menu, with the dot or the symbol of each
 * (menuDots.ts). Linked rows and choices with pictures are in the views' own (DrawnSelect): a system menu takes all
 * its images before it opens, so a long list would wait for every one.
 *
 * iOS opens its own menus only from a tap, so `focus()` opens only the views'.
 */
import { forwardRef, useImperativeHandle, useRef } from "react";
import { Host, Picker, Text } from "@expo/ui/swift-ui";
import { disabled, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import type { SelectHandle, SelectProps, SelectSlot } from "../controlSlots";
import { hasMarks } from "../choiceLook";
import { hasPictures } from "../linkedRows";
import { ChoiceMenu, ChoiceMenuButton } from "./ChoiceMenu.ios";
import { DrawnSelect } from "./DrawnSelect";

export type { SelectHandle, SelectOption, SelectProps } from "../controlSlots";

const SelectView = forwardRef<SelectHandle, SelectProps>(function Select({ value, options, onChange, label, trigger, onKeyDown, onBlur, style }, ref) {
  const drawn = useRef<SelectHandle>(null);
  useImperativeHandle(ref, () => ({ focus: () => drawn.current?.focus() }));
  if (trigger) {
    // UIKit's menu, opened by a tap on the trigger (a table cell), which
    // keeps its own size and takes the whole tap: a SwiftUI host would size
    // it to its text. The chosen one is ticked. The button fills the space
    // it's given, both ways: in a row (a total's slot) it had no width of its
    // own, so the cell inside it was only its padding wide and its value cut
    // away.
    return (
      <ChoiceMenu value={value} options={options} onChange={onChange} label={label} style={{ alignSelf: "stretch", flexDirection: "row", flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
        {trigger}
      </ChoiceMenu>
    );
  }
  if (hasPictures(options)) return <DrawnSelect ref={drawn} value={value} options={options} onChange={onChange} label={label} onKeyDown={onKeyDown} onBlur={onBlur} style={style} roomy />;
  if (hasMarks(options)) return <ChoiceMenuButton value={value} options={options} onChange={onChange} label={label} />;
  const choices = options.map((o) => (
    <Text key={o.value} modifiers={[tag(o.value), ...(o.disabled ? [disabled(true)] : [])]}>
      {o.label}
    </Text>
  ));
  const choose = (next: string | number | null) => {
    if (next !== null && String(next) !== value) onChange(String(next));
  };
  return (
    <Host matchContents>
      <Picker label={label ?? ""} selection={value} onSelectionChange={choose} modifiers={[pickerStyle("menu")]}>
        {choices}
      </Picker>
    </Host>
  );
});

export const Select: SelectSlot = Object.assign(SelectView, { opensFromTrigger: true });
