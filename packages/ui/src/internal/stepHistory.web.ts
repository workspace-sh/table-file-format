/**
 * Web: the browser's Back goes back a step, not out of the form with all
 * that's typed. Each step gone to is an entry of the same address. An entry
 * left from before the page was loaded again is another form's, and leads to
 * the start.
 */
import { useEffect, useRef } from "react";

import type { StepHistory } from "./stepHistory.types";

interface Kept {
  form: string;
  id: string;
  depth: number;
}

const kept = (state: unknown): Kept | undefined => (state as { formStep?: Kept } | null)?.formStep;

export function useStepHistory(on: boolean, start: string, go: (id: string) => void): StepHistory {
  const form = useRef("");
  if (!form.current) form.current = Math.random().toString(36).slice(2);
  /** The steps gone through, the one shown last. */
  const gone = useRef([start]);
  const goRef = useRef(go);
  goRef.current = go;
  const over = useRef(false);

  useEffect(() => {
    if (!on) return;
    over.current = false;
    const moved = (event: PopStateEvent) => {
      if (over.current) return;
      const at = kept(event.state);
      // Another form's entry, or this page before any step: the start.
      const { id, depth } = at?.form === form.current ? at : { id: start, depth: 0 };
      if (depth === 0 && gone.current.length === 1) return;
      gone.current = [...gone.current.slice(0, depth), id];
      goRef.current(id);
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [on, start]);

  const history = useRef<StepHistory | null>(null);
  history.current ??= {
    went: (id) => {
      gone.current.push(id);
      const step: Kept = { form: form.current, id, depth: gone.current.length - 1 };
      window.history.pushState({ ...(window.history.state as object | null), formStep: step }, "");
    },
    back: (id) => {
      if (gone.current.at(-2) !== id) return false;
      window.history.back();
      return true;
    },
    done: () => {
      const depth = gone.current.length - 1;
      gone.current = [start];
      over.current = true;
      if (depth > 0) window.history.go(-depth);
    },
  };
  return on ? history.current : OFF;
}

const OFF: StepHistory = { went: () => {}, back: () => false, done: () => {} };
