// The system's menus (UIMenu) as React Native shows them, through
// react-native-ios-context-menu: the props this library and the apps using
// it pass. The package is published without its types, so they're kept here
// once rather than in each app.
import type { ReactNode, Ref } from "react";
import type { StyleProp, ViewStyle } from "react-native";

/** A symbol; `tint`ed `alwaysOriginal`, in a colour of its own, which a menu's symbols haven't otherwise. */
export interface MenuIcon {
  type: "IMAGE_SYSTEM";
  imageValue: { systemName: string };
  imageOptions?: { tint: MenuTint; renderingMode: "alwaysOriginal" };
}

/** UIKit's name for a colour, one of those the package knows, or a colour for light and one for dark. */
export type MenuTint = string | { dynamic: { light: string; dark: string } };

export interface ContextMenuItem {
  actionKey: string;
  actionTitle: string;
  menuAttributes?: ("destructive" | "disabled")[];
  /** Ticked, as the one chosen. */
  menuState?: "on" | "off";
  icon?: MenuIcon;
}

export interface ContextMenuConfig {
  menuTitle: string;
  menuItems: ContextMenuItem[];
}

/** What a ContextMenuView's `ref` can do: open its menu from code, as a hold does. */
export interface ContextMenuViewHandle {
  presentMenu(): Promise<void>;
}

export interface ContextMenuViewProps {
  menuConfig: ContextMenuConfig;
  previewConfig?: {
    previewType: "DEFAULT" | "CUSTOM";
    previewSize?: "INHERIT" | "STRETCH";
    borderRadius?: number;
    backgroundColor?: string;
    /** A region to lift in place of the view, in its own points (the apps' patch of the package). */
    liftRect?: { x: number; y: number; width: number; height: number };
  };
  /**
   * The lifted preview, with `previewType: "CUSTOM"`, in place of the view
   * itself: something drawn elsewhere (a canvas's card) lifted from where
   * the view sits.
   */
  renderPreview?: () => ReactNode;
  /** The preview is mounted from the start rather than on the hold (`false`): ready to show when the menu opens from code. */
  lazyPreview?: boolean;
  /** Whether a hold on the view opens the menu; `presentMenu` still does. */
  isContextMenuEnabled?: boolean;
  onPressMenuItem?: (e: { nativeEvent: { actionKey: string } }) => void;
  /** The native view is ready: `presentMenu` does nothing before this. */
  onDidSetViewID?: () => void;
  /** The menu is about to show. */
  onMenuWillShow?: () => void;
  /** The menu has gone, whether an action was chosen or not. */
  onMenuDidHide?: () => void;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<ContextMenuViewHandle>;
  children?: ReactNode;
}

/** The same menu on a button: `isMenuPrimaryAction` opens it on a tap, not a hold. */
export interface ContextMenuButtonProps {
  menuConfig: ContextMenuConfig;
  isMenuPrimaryAction?: boolean;
  style?: StyleProp<ViewStyle>;
  onPressMenuItem?: (e: { nativeEvent: { actionKey: string } }) => void;
  children?: ReactNode;
}
