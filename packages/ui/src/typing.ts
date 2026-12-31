// What's typed is kept (D65), however the editor holding it goes: the table
// left, another view shown, its row scrolled away, the app sent away from.
// Only the person cancelling (✕, Escape) lets it go.
//
// Every editor that holds a draft of its own says so with `useTyped`, and how
// to finish: what leaving the box would do. It's finished as the editor goes.
// An app about to be left asks every editor there is to `keep` what it has
// (`keepTyped`), without closing it: whoever comes straight back goes on
// typing, and cancelling then still puts back what was there before.

import { useEffect, useLayoutEffect, useRef } from "react";

const editors = new Set<() => void>();

/**
 * Keep what's typed everywhere, now, each editor staying open: the app or its
 * window has left the front, or is about to end. The state each editor writes
 * to has it as this returns.
 */
export function keepTyped(): void {
  for (const keep of [...editors]) {
    try {
      keep();
    } catch (error) {
      // One that can't doesn't keep the others from it.
      console.warn("What was typed couldn't be kept:", error);
    }
  }
}

export interface Typed {
  /** As leaving the box does: saves what's typed, as it stands. Told once, as the editor goes. */
  finish: () => void;
  /** Save what's typed and stay open. Absent: nothing to do until it's finished (what's typed is saved as it's typed). */
  keep?: () => void;
}

/**
 * An editor with something typed in it while `typing`: finished as it's
 * unmounted, or as `of` changes (the row it's in, for a cell used again for
 * another), and kept by `keepTyped`. Saved or cancelled, it isn't `typing`:
 * `closed` says so before it's drawn again.
 */
export function useTyped(typing: boolean, typed: Typed, closed?: { readonly current: boolean }, of?: unknown): void {
  const live = useRef({ typing, typed });
  const open = () => live.current.typing && !closed?.current;
  // Before the next line's, so what's finished is the editor as it was last drawn, not as it is about to be.
  useLayoutEffect(
    () => () => {
      if (!open()) return;
      live.current.typing = false;
      live.current.typed.finish();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [of],
  );
  useLayoutEffect(() => {
    live.current = { typing, typed };
  });
  useEffect(() => {
    if (!typing) return;
    const keep = () => {
      if (open()) live.current.typed.keep?.();
    };
    editors.add(keep);
    return () => void editors.delete(keep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typing]);
}
