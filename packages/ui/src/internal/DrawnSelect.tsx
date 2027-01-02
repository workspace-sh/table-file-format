/**
 * A select drawn by the views themselves: a button showing the chosen label,
 * which opens a menu of the options in the app's `Portal`. The chosen option
 * is ticked, a disabled one can't be picked, and a click outside or Escape
 * closes it. Each option with a colour has its dot before its name, and a
 * linked row its picture.
 *
 * It's the select where the platform has none (`Select.tsx`), and where its
 * own can't show a colour or a picture (`Select.web.tsx`, `Select.ios.tsx`).
 */
import type { SelectHandle, SelectOption, SelectProps } from "../controlSlots";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { html, css } from "react-strict-dom";
import { measureAnchor, type AnchorRect } from "./measureAnchor";
import { Portal } from "./Portal";
import { ITEM_HEIGHT, ROOMY_ITEM_HEIGHT, nearMenu, openedAt, placeMenu } from "./selectMenu";
import { Icon } from "./Icon";
import { PLATFORM_OS } from "./platformOS";
import { ChoiceMark, MARK_WIDTH, markSize } from "./ChoiceMark";
import { hasPictures } from "../linkedRows";
import { MenuScroller } from "./MenuScroller";
import type { MenuScrollerHandle } from "./MenuScroller.types";

const marked = (o: SelectOption) => o.color !== undefined || o.picture !== undefined;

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
  // The space overlays have, measured from the backdrop that fills it once
  // the menu opens. (useWindowDimensions is the screen, not the window, on
  // macOS.) The menu waits for it, so it's placed once, in the right place.
  const [bounds, setBounds] = useState<AnchorRect | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anchor = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const optionRefs = useRef<any[]>([]);
  const scroller = useRef<MenuScrollerHandle>(null);
  const itemHeight = roomy ? ROOMY_ITEM_HEIGHT : ITEM_HEIGHT;
  // The ones with no colour or picture keep the room of one, so every name starts in line.
  const marks = markSize(options, roomy);
  // How far down the list is, by halves of the menu: what's near is drawn with its picture.
  const [scrolled, setScrolled] = useState<number | null>(null);

  const open = async () => {
    setRect(await measureAnchor(anchor.current));
  };
  useImperativeHandle(ref, () => ({ focus: () => void open() }));

  const close = () => {
    setRect(null);
    setBounds(null);
    setScrolled(null);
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
  const onMenuKey = (e: { key: string; shiftKey?: boolean; target?: unknown; preventDefault?: () => void }) => {
    const at = optionRefs.current.findIndex((el) => el === e.target);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault?.();
      const next = Math.max(0, Math.min(options.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      optionRefs.current[next]?.focus?.();
    } else if (e.key === "Escape" || e.key === "Tab") {
      close();
      if (onKeyDown) onKeyDown(e);
      else onBlur?.();
    } else if (e.key.length === 1 && e.key !== " ") {
      // A letter goes to the next choice that starts with it, as a browser's own list does.
      const after = [...options.keys()].map((i) => (at + 1 + i) % options.length);
      const next = after.find((i) => options[i]!.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (next !== undefined) optionRefs.current[next]?.focus?.();
    }
  };

  const chosen = options.find((o) => o.value === value);
  const { top, left, width, height } = placeMenu(
    rect ?? { top: 0, left: 0, width: 0, height: 0 },
    options.map((o) => o.label),
    bounds ?? { width: 0, height: 0 },
    { itemHeight, mark: MARK_WIDTH[marks] },
  );

  const chosenAt = Math.max(0, options.findIndex((o) => o.value === value));
  const listTop = scrolled ?? openedAt(chosenAt, itemHeight, height);

  // Opened: the chosen option is in view, near the middle of a long list,
  // and has focus, so arrows and Enter work at once.
  useEffect(() => {
    if (!bounds) return;
    // After the list's first layout, or the scroll is ignored.
    const frame = requestAnimationFrame(() => {
      scroller.current?.scrollTo(openedAt(chosenAt, itemHeight, height));
      optionRefs.current[chosenAt]?.focus?.();
    });
    return () => cancelAnimationFrame(frame);
    // Only as the menu appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds]);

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
        {chosen !== undefined && marked(chosen) ? <ChoiceMark color={chosen.color} picture={chosen.picture} size={markSize([chosen], roomy)} /> : null}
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
        <Portal>
          <html.div
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ref={(el: any) => {
              if (el && !bounds) void measureAnchor(el).then(setBounds);
            }}
            style={styles.backdrop}
            onClick={dismiss}
          />
          {bounds && (
            <html.div
              role="listbox"
              onKeyDown={onMenuKey}
              style={[styles.menu, styles.menuAt(top, left, width, height)]}
            >
              <MenuScroller ref={scroller} {...(hasPictures(options) ? { onScroll: (y: number) => setScrolled(Math.round(y / (height / 2)) * (height / 2)) } : {})}>
                {options.map((o, i) => (
                  <html.button
                    key={o.value}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    ref={(el: any) => {
                      optionRefs.current[i] = el;
                    }}
                    role="option"
                    aria-selected={o.value === value}
                    disabled={o.disabled}
                    onClick={() => choose(o.value)}
                    style={[styles.item, roomy && styles.itemRoomy, o.disabled && styles.itemDisabled]}
                  >
                    <html.div style={styles.tick}>{o.value === value ? <Icon name="check" size={13} /> : null}</html.div>
                    <ChoiceMark color={o.color} picture={o.picture} size={marks} near={nearMenu(i, itemHeight, listTop, height)} />
                    <html.span style={[styles.itemLabel, roomy && styles.itemLabelRoomy, o.disabled && styles.itemLabelDisabled]}>{o.label}</html.span>
                  </html.button>
                ))}
              </MenuScroller>
            </html.div>
          )}
        </Portal>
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
  // Above every other overlay (popovers 50, body editor 100, cell notes 1000):
  // a select's menu is opened from inside them.
  backdrop: {
    position: "absolute",
    zIndex: 1999,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "transparent",
  },
  menu: {
    position: "absolute",
    zIndex: 2000,
    // selectMenu's MENU_PADDING: StyleX styles take literals, not imported constants.
    paddingBlock: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    display: "flex",
    flexDirection: "column",
    boxShadow: "0 6px 24px rgba(0, 0, 0, 0.18)",
    borderColor: {
      default: "#e5e5ea",
      "@media (prefers-color-scheme: dark)": "#2c2c31",
    },
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#1c1c1f",
    },
  },
  menuAt: (top: number, left: number, width: number, height: number) => ({
    top,
    left,
    width,
    height,
  }),
  item: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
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
