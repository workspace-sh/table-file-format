import { PLATFORM_OS } from "./platformOS";

/**
 * Whether typing brings up a keyboard over the screen (a phone's), covering what's under it. There, a field
 * that can be left as it is waits to be tapped; elsewhere the keyboard starts in it, in nobody's way.
 */
export const keyboardOnScreen = (): boolean => PLATFORM_OS === "ios" || PLATFORM_OS === "android";
