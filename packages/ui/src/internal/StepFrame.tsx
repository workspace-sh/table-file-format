/** A step of a form, as it arrives. The web slides it in (`StepFrame.web.tsx`). */
import type { ReactNode } from "react";

export function StepFrame({ children }: { back: boolean; children: ReactNode }) {
  return <>{children}</>;
}

/** How much of the window's foot the keyboard covers, which only a browser leaves to the page. */
export const useKeyboardRoom = (_on: boolean): number => 0;
