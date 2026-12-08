/** A question asked before something that can't be taken back: each platform asks it its own way (confirm.ts, confirm.web.ts). */
export interface ConfirmQuestion {
  title: string;
  message: string;
  /** The destructive choice, shown in red. */
  confirm: string;
  /** Going back without it. */
  cancel: string;
}
