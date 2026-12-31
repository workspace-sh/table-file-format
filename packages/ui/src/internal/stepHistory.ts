/** Where there's no browser: a form's steps have only its own Back. The web has `stepHistory.web.ts`. */
import type { StepHistory } from "./stepHistory.types";

const NONE: StepHistory = { went: () => {}, back: () => false, done: () => {} };

export const useStepHistory = (_on: boolean, _start: string, _go: (id: string) => void): StepHistory => NONE;
