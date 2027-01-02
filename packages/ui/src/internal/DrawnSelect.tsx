/**
 * A select drawn by the views themselves: a button showing the chosen label,
 * which opens a menu of the options in the app's `Portal`. The chosen option
 * is ticked, a disabled one can't be picked, and a click outside or Escape
 * closes it. Each option has what it looks like before its name: a picture,
 * an icon, or the dot of its colour (ChoiceMark).
 *
 * It's the select where the platform has none (`Select.tsx`), and where its
 * own can't show a colour, an icon or a picture (`Select.web.tsx`, `Select.ios.tsx`).
 */
import type { SelectHandle, SelectOption, SelectProps } from "../controlSlots";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { html, css } from "react-strict-dom";
import { measureAnchor, type AnchorRect } from "./measureAnchor";
import { MenuList, type MenuKeyEvent } from "./MenuList";
import { ITEM_HEIGHT, ROOMY_ITEM_HEIGHT } from "./selectMenu";
import { Icon } from "./Icon";
import { PLATFORM_OS } from "./platformOS";
import type { ChoiceLook } from "../choiceLook";
import { ChoiceMark, MARK_WIDTH, markSize } from "./ChoiceMark";

const marked = (o: SelectOption) => o.color !== undefined || o.icon !== undefined || o.picture !== undefined;

const lookOf = ({ color, icon, picture }: SelectOption): ChoiceLook => ({ ...(color !== undefined ? { color } : {}), ...(icon !== undefined ? { icon } : {}), ...(picture ? { picture } : {}) });

export interface DrawnSelectProps extends SelectProps {
  id?: string;
  /** Rows a finger can press, in text as large as a page's: a form's. */
  roomy?: boolean;
  /** The button itself, to put focus on without opening the menu, as `focus()` does. */
  button?: ((el: unknown) => void) | undefined;
  /** Whether the button says it opens a menu: not where the caller draws that. */
  mark?: boolean;
  onFocus?: () => void;
  "aria-required"?: boolean | undefined;
  "aria-invalid"?: boolean | undefined;
  "aria-describedby"?: string | undefined;
}

export const DrawnSelect = forwardRef<SelectHandle, DrawnSelectProps>(function DrawnSelect(
  { value, options, onChange, style, onKeyDown, onBlur, label, id, roomy = false, button, mark = true, onFocus, ...said },
  ref,
) {
  const [rect, setRect] = useState<AnchorRect | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anchor = useRef<any>(null);
  const itemHeight = roomy ? ROOMY_ITEM_HEIGHT : ITEM_HEIGHT;
  // The ones with nothing before their names keep the room of one, so every name starts in line.
  const marks = markSize(options, roomy);

  const open = async () => {
    setRect(await measureAnchor(anchor.current));
  };
  useImperativeHandle(ref, () => ({ focus: () => void open() }));

  const close = () => {
    setRect(null);
    // A browser leaves the keyboard on a select whose list has closed.
    if (PLATFORM_OS === "web") anchor.current?.focus?.();
  };
  const choose = (next: string) => {
    close();
    onChange(next);
  };
  const dismiss = () => {
    close();
    onBlur?.();
  };
  const onMenuKey = (e: MenuKeyEvent) => {
    if (e.key !== "Escape" && e.key !== "Tab") return;
    close();
    if (onKeyDown) onKeyDown(e);
    else onBlur?.();
  };

  const chosen = options.find((o) => o.value === value);

  return (
    <>
      <html.button
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={(el: any) => {
          anchor.current = el;
          button?.(el);
        }}
        id={id}
        // In a browser, a box with a list: its name, and what it says is its value. A button's
        // name takes the place of what it says, so there the name has both.
        {...(PLATFORM_OS === "web" ? { role: "combobox" as const } : {})}
        aria-label={PLATFORM_OS !== "web" && label && chosen ? `${label}, ${chosen.label}` : label}
        aria-haspopup="listbox"
        aria-expanded={rect !== null}
        onClick={() => void open()}
        onFocus={onFocus}
        {...(PLATFORM_OS === "web" && rect === null
          ? {
              // Left for another control, rather than for its own menu.
              onBlur,
              onKeyDown: (e: { key: string; preventDefault?: () => void }) => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                e.preventDefault?.();
                void open();
              },
            }
          : {})}
        {...said}
        style={[styles.button, style as never, chosen !== undefined && marked(chosen) && styles.dotted]}
      >
        {chosen !== undefined && marked(chosen) ? <ChoiceMark {...lookOf(chosen)} size={markSize([chosen], roomy)} /> : null}
        {PLATFORM_OS === "web" && mark && chosen !== undefined && marked(chosen) ? (
          // On one line beside its dot or picture: wrapped in a narrow cell, the mark of a menu fell under the name.
          <>
            <html.span style={styles.name}>{chosen.label}</html.span>
            <html.span>▾</html.span>
          </>
        ) : (
          // One string, so it takes the caller's text style as a button's own label does.
          `${chosen?.label ?? ""}${mark ? "  ▾" : ""}`
        )}
      </html.button>
      {rect && (
        <MenuList
          anchor={rect}
          labels={options.map((o) => o.label)}
          itemHeight={itemHeight}
          mark={MARK_WIDTH[marks]}
          // The chosen one, near the middle of a long list, so arrows and Enter work at once.
          startAt={Math.max(0, options.findIndex((o) => o.value === value))}
          onDismiss={dismiss}
          onKey={onMenuKey}
          letters
        >
          {(i, line) => {
            const o = options[i]!;
            return (
              <html.button
                key={o.value}
                ref={line.ref}
                role="option"
                aria-selected={o.value === value}
                disabled={o.disabled}
                onClick={() => choose(o.value)}
                style={[styles.item, roomy && styles.itemRoomy, o.disabled && styles.itemDisabled]}
              >
                <html.div style={styles.tick}>{o.value === value ? <Icon name="check" size={13} /> : null}</html.div>
                <ChoiceMark {...lookOf(o)} size={marks} near={line.near} />
                <html.span style={[styles.itemLabel, roomy && styles.itemLabelRoomy, o.disabled && styles.itemLabelDisabled]}>{o.label}</html.span>
              </html.button>
            );
          }}
        </MenuList>
      )}
    </>
  );
});

const styles = css.create({
  button: {
    cursor: "pointer",
    textAlign: "start",
  },
  dotted: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  item: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    // As wide as the list, so a click anywhere along it picks it: a browser makes a button only as wide as its name.
    width: "100%",
    boxSizing: "border-box",
    // A browser puts a button's text in its middle.
    textAlign: "start",
    // selectMenu's ITEM_HEIGHT.
    height: 28,
    paddingInline: 8,
    borderWidth: 0,
    cursor: "pointer",
    backgroundColor: {
      default: "transparent",
      ":hover": {
        default: "#f2f2f7",
        "@media (prefers-color-scheme: dark)": "#2a2a2e",
      },
    },
  },
  // selectMenu's ROOMY_ITEM_HEIGHT.
  itemRoomy: { height: 44, paddingInline: 12 },
  itemDisabled: {
    cursor: "default",
    backgroundColor: "transparent",
  },
  tick: {
    width: 14,
    fontSize: 12,
    color: {
      default: "#007aff",
      "@media (prefers-color-scheme: dark)": "#0a84ff",
    },
  },
  itemLabel: {
    flex: 1,
    fontSize: 13,
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  itemLabelRoomy: { fontSize: 16 },
  itemLabelDisabled: {
    color: {
      default: "#aeaeb2",
      "@media (prefers-color-scheme: dark)": "#636366",
    },
  },
});
