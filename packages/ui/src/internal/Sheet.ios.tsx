/**
 * iOS default. Both kinds are the system's own sheets (react-native-screens),
 * with the system's bar and its own Liquid Glass buttons: Cancel a cross,
 * leading, where there is one; the title in the middle; Done a tinted
 * tick, trailing.
 *
 * A page (a row's page) is a page sheet. A swipe down closes it when that
 * loses nothing; otherwise iOS keeps it and the caller asks (onDismiss).
 *
 * Settings are a form sheet that opens half way and grows, with a grabber,
 * as Settings-style sheets do: changes apply as they're made, Done keeps
 * them and Cancel puts them back. It has no fill of its own: part way up
 * it's the system's Liquid Glass (iOS 26), full height its opaque
 * background.
 *
 * What it holds is React Native, or a platform form (SettingsForm) that
 * fills it.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Keyboard, KeyboardAvoidingView, PlatformColor, ScrollView, Text, View } from "react-native";
import { ScreenStack, ScreenStackHeaderCenterView, ScreenStackItem } from "react-native-screens";
import type { SheetProps, SheetSlot } from "../controlSlots";

// A sheet taken away by its caller is still leaving the screen for a moment
// after it's gone from the tree, and iOS presents nothing while one is
// leaving: a sheet asked for then never comes up, and its caller, which
// thinks it open, never asks again (a "+" that did nothing on every tap
// after the first). So a sheet asked for while one is leaving comes up once
// that one has gone. Measured in the Simulator: a sheet asked for 150 ms
// after the last was taken away never came; 300 ms after, it did.
const SHEET_LEAVES_MS = 450;
let lastTakenAway = 0;

// A field with the keyboard lets it go before its sheet closes: a SwiftUI
// field (a settings form's) still the first responder as the sheet's views
// are removed makes UIKit end the app ("the first responder ... refused to
// resign"), and the field's own blur, on its way out, comes too late when
// the whole sheet goes with it. The keyboard is let go, and the sheet closes
// on the next frame.
const afterLettingGo = (then: () => void) => () => {
  Keyboard.dismiss();
  requestAnimationFrame(then);
};

function NativeSheet({ size, title, subtitle, cancel, confirm, dismissible, onDismiss, fill, children }: SheetProps) {
  const page = size !== "settings";
  // Swiped away, it has already left when its caller takes it out of the tree.
  const dismissedBySwipe = useRef(false);
  useEffect(
    () => () => {
      if (!dismissedBySwipe.current) lastTakenAway = Date.now();
    },
    [],
  );
  // A stack of its own, out of the way, to present the sheet from: its root
  // shows nothing, and the sheet is its second screen. The sheet's bar is
  // the system's (UINavigationBar), with the system's own buttons, so they
  // are Liquid Glass: Cancel a cross, leading; Done a tick, trailing, in
  // the tinted style.
  return (
    <ScreenStack style={{ position: "absolute", width: 0, height: 0 }}>
      <ScreenStackItem screenId="sheet-root" headerConfig={{ hidden: true }}>
        <View />
      </ScreenStackItem>
      <ScreenStackItem
        screenId="sheet"
        headerConfig={{
          title,
          hidden: false,
          hideShadow: true,
          // Settings: no fill, so the bar is glass over the form, as the tables
          // sheet's is. UIKit makes it so on its own only for a scroll view it
          // can find, and a SwiftUI form's it can't; the form insets itself.
          // A page's own text area doesn't, so its bar is the standard one, with
          // the page below it. A host's editor (`fill`) insets itself, and has no
          // colour of its own: bar and page are the sheet's one surface.
          ...(page && !fill ? {} : { translucent: true, backgroundColor: "transparent" }),
          headerLeftBarButtonItems: cancel
            ? [{ type: "button", icon: { type: "sfSymbol", name: cancel.back ? "chevron.backward" : "xmark" }, accessibilityLabel: cancel.label, onPress: afterLettingGo(cancel.onPress) }]
            : [],
          headerRightBarButtonItems: confirm
            ? [
                {
                  type: "button",
                  icon: { type: "sfSymbol", name: "checkmark" },
                  variant: "prominent",
                  accessibilityLabel: confirm.label,
                  disabled: confirm.disabled,
                  onPress: afterLettingGo(confirm.onPress),
                },
              ]
            : [],
          // A page's file under its title: the bar has no subtitle of its own.
          children:
            subtitle !== undefined
              ? [
                  <ScreenStackHeaderCenterView key="title">
                    <View style={{ alignItems: "center" }}>
                      <Text numberOfLines={1} accessibilityRole="header" style={{ fontSize: 17, fontWeight: "600", color: PlatformColor("label") }}>
                        {title}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 12, color: PlatformColor("secondaryLabel") }}>
                        {subtitle}
                      </Text>
                    </View>
                  </ScreenStackHeaderCenterView>,
                ]
              : [],
        }}
        // A swipe closes a page when that loses nothing. Otherwise iOS keeps
        // the sheet and reports the attempt, for the caller to ask.
        {...(page ? { preventNativeDismiss: !dismissible, onNativeDismissCancelled: onDismiss } : {})}
        // A page in a host's editor is a Liquid Glass sheet too: half way up,
        // and nearly the whole screen if it's pulled up or written in.
        {...(page && !fill
          ? { stackPresentation: "pageSheet" as const }
          : {
              stackPresentation: "formSheet" as const,
              // A page stops just short of full height: iOS draws a sheet at full height opaque.
              sheetAllowedDetents: page ? [0.5, 0.94] : [0.5, 1],
              sheetGrabberVisible: true,
              sheetExpandsWhenScrolledToEdge: true,
            })}
        onDismissed={() => {
          dismissedBySwipe.current = true;
          onDismiss?.();
        }}
      >
        {page ? (
          <KeyboardAvoidingView behavior="padding" style={fill ? { flex: 1 } : { flex: 1, backgroundColor: PlatformColor("systemBackground") }}>
            {children}
          </KeyboardAvoidingView>
        ) : fill ? (
          // A platform form scrolls itself (and the sheet grows from its scroll view).
          <View style={{ flex: 1 }}>{children}</View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>{children}</ScrollView>
        )}
      </ScreenStackItem>
    </ScreenStack>
  );
}

function SheetView(props: SheetProps): ReactElement {
  const leaving = () => SHEET_LEAVES_MS - (Date.now() - lastTakenAway);
  const [ready, setReady] = useState(() => leaving() <= 0);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setReady(true), Math.max(0, leaving()));
    return () => clearTimeout(timer);
  }, [ready]);
  return ready ? <NativeSheet {...props} /> : <></>;
}

export const Sheet: SheetSlot = Object.assign(SheetView, { presentsSettings: true });
