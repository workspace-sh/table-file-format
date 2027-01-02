/** Web: a touch screen's browser brings one up. */
export const keyboardOnScreen = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
