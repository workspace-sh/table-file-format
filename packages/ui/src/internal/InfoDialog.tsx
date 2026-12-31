/** Native default: what a form says of itself, in the platform's sheet. The web has `InfoDialog.web.tsx`; iOS draws its own. */
import type { ReactNode } from "react";

import { Sheet } from "./Sheet";

export interface InfoDialogProps {
  title: string;
  /** What its way out is called. */
  close: string;
  onClose: () => void;
  children: ReactNode;
}

export function InfoDialog({ title, close, onClose, children }: InfoDialogProps) {
  return (
    <Sheet size="settings" title={title} confirm={{ label: close, onPress: onClose }} dismissible onDismiss={onClose}>
      <>{children}</>
    </Sheet>
  );
}
