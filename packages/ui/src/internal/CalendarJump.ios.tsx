/**
 * iOS: the calendar's heading as a button, opening a month and year picker
 * (the system's wheels, as its own month-and-year picker has them) in a
 * popover from it, on Liquid Glass, as the bar's own popovers are. The
 * calendar goes to the month chosen when the popover closes.
 */
import { useRef, useState } from "react";
import { Button, Host, HStack, Image, Picker, Popover, Text } from "@expo/ui/swift-ui";
import { buttonStyle, contentShape, font, foregroundStyle, frame, labelsHidden, lineLimit, padding, pickerStyle, shapes, tag } from "@expo/ui/swift-ui/modifiers";

import { monthStart, pickerYears } from "../calendar";
import { monthNames } from "../formWords";
import type { CalendarJumpProps } from "../controlSlots";

/** How far the heading takes a tap beyond what it draws, about 45pt tall in all. Its margins take the room back. */
const TAP_MARGIN = 8;

export function CalendarJump({ title, detail, small, value, onChange, years }: CalendarJumpProps) {
  const [open, setOpen] = useState(false);
  // Where the month and year wheels have reached: the calendar follows when the picker closes.
  const [turnedTo, setTurnedTo] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const turn = (to: string | null) => {
    pending.current = to;
    setTurnedTo(to);
  };
  const presented = (next: boolean) => {
    setOpen(next);
    if (next) return;
    const reached = pending.current;
    turn(null);
    if (reached !== null && reached !== value) onChange(reached);
  };
  const size = small ? 20 : 24;
  return (
    // Its height set up front, its width (the month's name) matched: a host
    // matched in height too got it a few frames late, and the calendar's
    // heading grew under the page as it landed.
    <Host matchContents={{ horizontal: true }} alignment="leading" style={{ height: Math.ceil(size * 1.2) + 2 * TAP_MARGIN, marginVertical: -TAP_MARGIN, marginRight: -TAP_MARGIN }}>
      <Popover isPresented={open} onIsPresentedChange={presented} attachmentAnchor="bottom" arrowEdge="top">
        <Popover.Trigger>
          <Button onPress={() => setOpen(true)} modifiers={[buttonStyle("plain")]}>
            <HStack spacing={6} modifiers={[padding({ vertical: TAP_MARGIN, trailing: TAP_MARGIN }), contentShape(shapes.rectangle())]}>
              <Text modifiers={[font({ size, weight: "bold" }), foregroundStyle("primary"), lineLimit(1)]}>{title}</Text>
              {detail ? <Text modifiers={[font({ size }), foregroundStyle("primary"), lineLimit(1)]}>{detail}</Text> : null}
              <Image systemName="chevron.down" size={13} modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]} />
            </HStack>
          </Button>
        </Popover.Trigger>
        <Popover.Content>
          {(() => {
            const shown = turnedTo ?? value;
            const year = Number(shown.slice(0, 4));
            const month = Number(shown.slice(5, 7)) - 1;
            return (
              <HStack spacing={0} modifiers={[padding({ all: 8 })]}>
                <Picker
                  label="Month"
                  selection={month}
                  onSelectionChange={(next: string | number) => turn(monthStart(year, Number(next)))}
                  modifiers={[pickerStyle("wheel"), labelsHidden(), frame({ width: 180 })]}
                >
                  {monthNames().map((name, m) => (
                    <Text key={m} modifiers={[tag(m)]}>
                      {name}
                    </Text>
                  ))}
                </Picker>
                <Picker
                  label="Year"
                  selection={year}
                  onSelectionChange={(next: string | number) => turn(monthStart(Number(next), month))}
                  modifiers={[pickerStyle("wheel"), labelsHidden(), frame({ width: 110 })]}
                >
                  {(years ?? pickerYears(year)).map((y) => (
                    <Text key={y} modifiers={[tag(y)]}>
                      {String(y)}
                    </Text>
                  ))}
                </Picker>
              </HStack>
            );
          })()}
        </Popover.Content>
      </Popover>
    </Host>
  );
}
