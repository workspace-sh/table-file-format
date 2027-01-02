// A list cell's editors on GTK, as table-ui's ListCell on the web: a
// multi-select is its pills in a button whose popover ticks choices on and
// off; a plain list is typed as "a, b, c". What a toggle or typed text
// stores comes from table-ui/shared's cellEdit (listToggled, listFromText).

import * as Gdk from "@gtkx/gi/gdk";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkBox, GtkCheckButton, GtkEntry, GtkEventControllerFocus, GtkEventControllerKey, GtkGestureClick, GtkLabel, GtkMenuButton, GtkPopover, GtkScrolledWindow } from "@gtkx/jsx/gtk";
import { enumOptions, type EnumOption, type Field, type ParsedTable } from "@workspace.sh/table-core";
import { hasDots, hasPictures, listFromText, listItems, listText, listToggled, useTyped, type LinkedRow } from "@workspace.sh/table-ui/shared";
import { useEffect, useRef, useState } from "react";
import { CellValue } from "./CellValue.js";
import { ChoiceMark } from "./ChoiceMark.js";
import { pillClass, styles, useDark } from "./theme.js";

interface ListEditorProps {
  field: Field | undefined;
  value: unknown;
  onCommit: (next: unknown) => void;
  /** The choices, when they aren't the field's own (a relation's rows). */
  choices?: LinkedRow[];
  /** The value with a choice toggled, when that isn't listToggled's (a relation keeps its table's order). */
  toggled?: (choice: string) => unknown;
  relatedTables?: Record<string, ParsedTable>;
  /** A related row's link, opened: shown as links, as a relation cell is. */
  onOpenRelation?: (address: string) => void;
  lines?: number;
  xalign?: number;
}

/** How tall a list of choices gets before it scrolls. */
const LIST_HEIGHT = 360;

/** A multi-select: its pills in a flat button; the popover ticks each choice on or off, saving as it goes. */
function ChoicesList({ field, value, onCommit, relatedTables, onOpenRelation, lines, xalign, choices, toggled }: ListEditorProps) {
  const items = listItems(value);
  const options = choices ?? enumOptions(field);
  const dark = useDark();
  const pictured = hasPictures(choices ?? []);
  const marked = pictured || hasDots(choices ?? []);
  const firstTicked = options.findIndex((o) => items.includes(o.value));
  const first = useRef<Gtk.CheckButton | null>(null);
  const scroller = useRef<Gtk.ScrolledWindow | null>(null);
  const list = useRef<Gtk.Box | null>(null);
  // Opens with the first ticked one in the middle, and the keyboard on it, as the Mac's does. Placed as it's shown,
  // before it's laid out: a place given while it's being laid out is kept but not drawn.
  const openAtTicked = () => {
    const down = scroller.current?.getVadjustment();
    if (firstTicked < 0 || !list.current || !down) return;
    first.current?.grabFocus();
    const [, height] = list.current.measure(Gtk.Orientation.VERTICAL, -1);
    if (height <= LIST_HEIGHT) return;
    const top = ((firstTicked + 0.5) / options.length) * height - LIST_HEIGHT / 2;
    down.configure(top, 0, height, down.getStepIncrement(), down.getPageIncrement(), LIST_HEIGHT);
    // Set as well, which ends GTK's own glide to what had the keyboard: its top, as nothing in it has a place yet.
    down.setValue(top);
  };
  return (
    <GtkMenuButton
      hexpand
      cssClasses={["flat"]}
      // Its name for assistive technology: the button's own content is the pills.
      accessibleLabel={`Choose ${field?.title ?? field?.name ?? ""}`.trim()}
      tooltipText="Choose"
      popover={
        <GtkPopover onShow={openAtTicked}>
          {/* As tall as its choices, up to this: a longer list scrolls, where its popover would run off the screen. */}
          <GtkScrolledWindow
            ref={scroller}
            hscrollbarPolicy={Gtk.PolicyType.NEVER}
            propagateNaturalHeight
            propagateNaturalWidth
            maxContentHeight={LIST_HEIGHT}
          >
            <GtkBox ref={list} orientation={Gtk.Orientation.VERTICAL} spacing={2} marginTop={4} marginBottom={4} marginStart={4} marginEnd={4}>
              {options.map((o, i) => (
                <GtkCheckButton
                  key={o.value}
                  {...(i === firstTicked ? { ref: first } : {})}
                  // A field's own choices are drawn as its cells draw them, each a pill in its colour; a relation's rows are names,
                  // each with its picture or its colour's dot before it where any has one.
                  {...(choices && !marked ? { label: o.label ?? o.value } : { accessibleLabel: o.label ?? o.value })}
                  active={items.includes(o.value)}
                  onToggled={(b) => {
                    if (b.getActive() !== items.includes(o.value)) onCommit(toggled ? toggled(o.value) : listToggled(field, value, o.value));
                  }}
                >
                  {choices ? (
                    marked ? (
                      <GtkBox spacing={8}>
                        <ChoiceMark color={choices[i]!.color} picture={choices[i]!.picture} pictured={pictured} dark={dark} />
                        <GtkLabel label={choices[i]!.label} xalign={0} />
                      </GtkBox>
                    ) : null
                  ) : <GtkLabel label={o.label ?? o.value} halign={Gtk.Align.START} cssClasses={[styles.pill, pillClass((o as EnumOption).color, dark)]} />}
                </GtkCheckButton>
              ))}
            </GtkBox>
          </GtkScrolledWindow>
        </GtkPopover>
      }
    >
      <CellValue field={field} value={value} relatedTables={relatedTables} onOpenRelation={onOpenRelation} lines={lines} xalign={xalign} />
    </GtkMenuButton>
  );
}

/** A plain list: a click types it as "a, b, c"; Enter or leaving saves, Escape doesn't. */
function TypedList({ field, value, onCommit, relatedTables, lines, xalign }: ListEditorProps) {
  const [editing, setEditing] = useState(false);
  const entry = useRef<Gtk.Entry | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    if (editing) entry.current?.grabFocus();
  }, [editing]);
  const commit = (text: string) => {
    if (closed.current) return;
    closed.current = true;
    setEditing(false);
    const next = listFromText(text);
    if (listText(next) !== listText(value)) onCommit(next);
  };
  // As typed so far, for its table left or its window left with it open; cancelled after, what it had is put back.
  const typed = useRef("");
  const before = useRef<{ value: unknown } | null>(null);
  useTyped(
    editing,
    {
      finish: () => commit(typed.current),
      keep: () => {
        const next = listFromText(typed.current);
        if (listText(next) === listText(value)) return;
        before.current ??= { value };
        onCommit(next);
      },
    },
    closed,
  );
  if (!editing) {
    return (
      <GtkBox
        hexpand
        controllers={
          <GtkGestureClick
            onReleased={() => {
              closed.current = false;
              typed.current = listText(value);
              before.current = null;
              setEditing(true);
            }}
          />
        }
      >
        <CellValue field={field} value={value} relatedTables={relatedTables} lines={lines} xalign={xalign} />
      </GtkBox>
    );
  }
  return (
    <GtkEntry
      ref={entry}
      hexpand
      widthChars={1}
      maxWidthChars={1}
      text={listText(value)}
      placeholderText="a, b, c"
      onChanged={(e) => (typed.current = e.getText())}
      onActivate={(e) => commit(e.getText())}
      controllers={
        <>
          <GtkEventControllerKey
            propagationPhase={Gtk.PropagationPhase.CAPTURE}
            onKeyPressed={(keyval) => {
              if (keyval !== Gdk.KEY_Escape) return false;
              closed.current = true;
              setEditing(false);
              if (before.current) onCommit(before.current.value);
              return true;
            }}
          />
          <GtkEventControllerFocus onLeave={() => commit(entry.current?.getText() ?? "")} />
        </>
      }
    />
  );
}

/** A list cell's editor: a multi-select's popover, or a typed list. */
export function ListEditor(props: ListEditorProps) {
  return props.choices || enumOptions(props.field).length > 0 ? <ChoicesList {...props} /> : <TypedList {...props} />;
}
