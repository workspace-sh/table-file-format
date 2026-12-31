/** The steps of a form gone through, as wherever it's drawn keeps them. */
export interface StepHistory {
  /** A step was gone to. */
  went(id: string): void;
  /** Go back to `id` by the browser's own Back, when that's where it leads. False: go there otherwise. */
  back(id: string): boolean;
  /** The form is done with: its steps are taken out of the way of the browser's Back. */
  done(): void;
}
