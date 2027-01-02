/**
 * iOS: a settings form is the system's own (SwiftUI's Form, from
 * @expo/ui), grouped and inset as Settings is. One Host holds the whole
 * form, so SwiftUI lays it out and scrolls it; nothing in it is measured
 * by React Native. A filter's or sort's controls share one row, as menus;
 * a swipe removes such a row, and touch and hold drags it to reorder,
 * where the section allows it.
 */
import { PlatformColor } from "react-native";
import type { ReactElement } from "react";
import { Button, Form, HStack, Host, LabeledContent, ListForEach, Picker, RNHostView, Section, Text, TextField, Toggle, useNativeState, VStack, Image, Spacer } from "@expo/ui/swift-ui";
import { disabled, foregroundStyle, labelsHidden, multilineTextAlignment, onSubmit, pickerStyle, tag, font, lineLimit, accessibilityLabel, buttonStyle, contentShape, frame, shapes, listRowInsets } from "@expo/ui/swift-ui/modifiers";
import type { SettingsFormProps, SettingsRow, SettingsSection } from "../controlSlots";
import { hasMarks } from "../choiceLook";
import { ChoiceMenuButton } from "./ChoiceMenu.ios";
import { useFollowedText } from "./followText";

function Choice({ row, compact }: { row: Extract<SettingsRow, { kind: "choice" }>; compact?: boolean }) {
  // Choices with colours or icons are in UIKit's menu, with the dot or the symbol of each (menuDots.ts).
  if (hasMarks(row.options) && (row.style ?? "menu") === "menu") {
    const menu = (
      <RNHostView matchContents>
        <ChoiceMenuButton value={row.value} options={row.options} onChange={row.onChange} label={row.label} />
      </RNHostView>
    );
    return compact ? menu : <LabeledContent label={row.label}>{menu}</LabeledContent>;
  }
  return (
    <Picker
      label={row.label}
      selection={row.value}
      onSelectionChange={(next: string | number) => {
        if (String(next) !== row.value) row.onChange(String(next));
      }}
      modifiers={[
        pickerStyle(row.style ?? "menu"),
        ...(compact || row.style === "inline" || row.style === "segmented" ? [labelsHidden()] : []),
      ]}
    >
      {row.options.map((o) => (
        <Text key={o.value} modifiers={[tag(o.value)]}>
          {o.label}
        </Text>
      ))}
    </Picker>
  );
}

function Field({ row, compact }: { row: Extract<SettingsRow, { kind: "text" }>; compact?: boolean }) {
  // A new id is a new field (another filter): start from its value.
  return <FieldOf key={row.id} row={row} compact={compact} />;
}

function FieldOf({ row, compact }: { row: Extract<SettingsRow, { kind: "text" }>; compact?: boolean }) {
  // Expo UI 56 on: the field's text is native state, seeded once, and edits come as onTextChange.
  const text = useNativeState(row.value);
  // The text as typed, for Return: SwiftUI's submit says only that it happened.
  let typed = row.value;
  const told = useFollowedText(text, row.value, row.follows);
  const field = (
    <TextField
      text={text}
      {...(row.grows ? { axis: "vertical" as const } : {})}
      autoFocus={row.autoFocus}
      placeholder={row.placeholder ?? row.label}
      onTextChange={(value: string) => {
        typed = value;
        told(value);
        row.onChange(value);
      }}
      modifiers={[
        ...(compact || row.onSubmit || row.grows ? [] : [multilineTextAlignment("trailing")]),
        ...(row.onSubmit ? [onSubmit(() => row.onSubmit!(typed))] : []),
      ]}
    />
  );
  // A field that submits (adding to a list) is the whole row, its label its placeholder.
  if (compact || row.onSubmit) return field;
  // Longer words have the row's width, their label above.
  if (row.grows) {
    return (
      <VStack alignment="leading" spacing={4}>
        <Text modifiers={[foregroundStyle("secondary")]}>{row.label}</Text>
        {field}
      </VStack>
    );
  }
  return <LabeledContent label={row.label}>{field}</LabeledContent>;
}

function Row({ row }: { row: SettingsRow }): ReactElement {
  switch (row.kind) {
    case "text":
      return <Field row={row} />;
    case "choice":
      return <Choice row={row} />;
    case "info":
      if (row.remove) {
        return (
          <HStack spacing={8}>
            <VStack alignment="leading" spacing={2}>
              <Text>{row.label}</Text>
              <Text modifiers={[foregroundStyle("secondary"), font({ textStyle: "footnote" })]}>{row.value}</Text>
            </VStack>
            <Spacer />
            {/* Borderless, so only a press on it takes it away, not one anywhere on the row. */}
            <Button onPress={row.remove.run} modifiers={[buttonStyle("borderless"), accessibilityLabel(row.remove.label)]}>
              <Image systemName="minus.circle.fill" size={20} modifiers={[foregroundStyle(PlatformColor("systemRed") as unknown as string)]} />
            </Button>
          </HStack>
        );
      }
      if (row.onOpen) {
        return (
          <Button onPress={row.onOpen} modifiers={[buttonStyle("plain")]}>
            <HStack spacing={8} modifiers={OPENS}>
              <Named label={row.label} warning={row.warning} />
              <Spacer />
              <Text modifiers={[foregroundStyle("secondary")]}>{row.value}</Text>
              <Image systemName="chevron.right" size={13} modifiers={[foregroundStyle("secondary")]} />
            </HStack>
          </Button>
        );
      }
      return (
        <LabeledContent label={row.label}>
          <Text modifiers={[foregroundStyle("secondary")]}>{row.value}</Text>
        </LabeledContent>
      );
    case "toggle":
      // A row that opens too: its name and chevron open it, and the switch stays the switch.
      // (Plain buttons, or a press anywhere in the row would press them all.)
      if (row.onOpen) {
        return (
          <HStack spacing={12}>
            <Button onPress={row.onOpen} modifiers={[buttonStyle("plain"), accessibilityLabel(`Edit ${row.label}`)]}>
              <HStack modifiers={OPENS}>
                <Named label={row.label} warning={row.warning} />
                <Spacer />
              </HStack>
            </Button>
            <Toggle label={row.label} isOn={row.value} onIsOnChange={row.onChange} modifiers={[labelsHidden()]} />
            <Button onPress={row.onOpen} modifiers={[buttonStyle("plain"), accessibilityLabel(`Edit ${row.label}`)]}>
              <Image systemName="chevron.right" size={13} modifiers={[foregroundStyle("secondary")]} />
            </Button>
          </HStack>
        );
      }
      return <Toggle label={row.label} isOn={row.value} onIsOnChange={row.onChange} />;
    case "compound":
      // A row that opens brings its own height (a finger's), so the list adds none above or below.
      if (row.parts.some((p) => (p.kind === "toggle" || p.kind === "info") && p.onOpen)) {
        return (
          <HStack modifiers={[listRowInsets({ top: 0, leading: 16, bottom: 0, trailing: 16 })]}>
            <Parts parts={row.parts} />
          </HStack>
        );
      }
      return row.firstLine ? (
        <VStack alignment="leading" spacing={8}>
          <Parts parts={row.parts.slice(0, row.firstLine)} />
          <Parts parts={row.parts.slice(row.firstLine)} />
        </VStack>
      ) : (
        <Parts parts={row.parts} />
      );
    case "link":
      return (
        <Button onPress={row.onPress}>
          <HStack spacing={8}>
            <VStack alignment="leading" spacing={2}>
              <Text modifiers={[foregroundStyle("primary"), lineLimit(1)]}>{row.label}</Text>
              {row.value ? <Text modifiers={[foregroundStyle("secondary"), font({ textStyle: "footnote" }), lineLimit(1)]}>{row.value}</Text> : null}
            </VStack>
            <Spacer />
            <Image systemName="chevron.right" size={13} modifiers={[foregroundStyle("secondary")]} />
          </HStack>
        </Button>
      );
    case "action":
      return (
        <Button
          label={row.label}
          systemImage={row.role === "add" ? "plus.circle.fill" : undefined}
          role={row.role === "destructive" ? "destructive" : undefined}
          onPress={row.onPress}
          modifiers={row.disabled ? [disabled(true)] : []}
        />
      );
  }
}

/** The part of a row that opens it: the row's width and a finger's height, all of it pressable. */
const OPENS = [frame({ maxWidth: 100_000, minHeight: 44, alignment: "leading" }), contentShape(shapes.rectangle())];

/** A row's name, with what's unfinished on its page under it. */
function Named({ label, warning }: { label: string; warning?: string | undefined }) {
  if (!warning) return <Text>{label}</Text>;
  return (
    <VStack alignment="leading" spacing={2}>
      <Text>{label}</Text>
      {/* The system's orange, which follows dark and light. */}
      <Text modifiers={[font({ textStyle: "footnote" }), foregroundStyle(PlatformColor("systemOrange") as unknown as string)]}>{warning}</Text>
    </VStack>
  );
}

/** A row's controls side by side, unlabelled. */
function Parts({ parts }: { parts: SettingsRow[] }) {
  return (
    <HStack spacing={8}>
      {parts.map((part) =>
        part.kind === "choice" ? (
          <Choice key={part.id} row={part} compact />
        ) : part.kind === "text" ? (
          <Field key={part.id} row={part} compact />
        ) : (
          <Row key={part.id} row={part} />
        ),
      )}
    </HStack>
  );
}

function FormSection({ section }: { section: SettingsSection }) {
  const listed = section.rows.filter((r) => r.kind === "compound");
  const rest = section.rows.filter((r) => r.kind !== "compound");
  const editable = section.onRemove !== undefined || section.onMove !== undefined;
  return (
    <Section title={section.title} footer={section.footer !== undefined ? <Text>{section.footer}</Text> : undefined}>
      {editable && listed.length > 0 ? (
        <ListForEach
          onDelete={section.onRemove && ((indices: number[]) => indices.forEach((i) => section.onRemove!(i)))}
          onMove={
            section.onMove &&
            ((from: number[], to: number) => {
              const index = from[0];
              if (index === undefined) return;
              // SwiftUI's destination is the index the row goes before, in
              // the list as it was.
              section.onMove!(index, to > index ? to - 1 : to);
            })
          }
        >
          {listed.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ListForEach>
      ) : (
        listed.map((row) => <Row key={row.id} row={row} />)
      )}
      {rest.map((row) => (
        <Row key={row.id} row={row} />
      ))}
    </Section>
  );
}

export function SettingsForm({ sections }: SettingsFormProps): ReactElement {
  return (
    <Host style={{ flex: 1 }}>
      <Form>
        {sections.map((section) => (
          <FormSection key={section.id} section={section} />
        ))}
      </Form>
    </Host>
  );
}
