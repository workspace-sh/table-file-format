// A page's foot: the "+ New" of the view on it, while the place it belongs in is
// further down than the page shows (pinnedAdd.ts), and where the two meet.

/** What a view offers for the page's foot. */
export interface FootLine {
  /** A view whose top is where the line's own place ends: the foot has the line while that's below it. */
  end: { current: unknown };
  /** What it says for the part of the view now at the foot, by how far down the page that is; null: nothing there to add to. */
  labelAt: (y: number) => string | null;
  /** Add, at the end of what's at the foot. */
  add: (y: number) => void;
  /** Put away for now: a selection is being made. */
  away: boolean;
  /** The line's own place is a line too, not a card: the two are one as it settles. */
  settles: boolean;
}

/** A page's foot: the line of the view on it. */
export interface PageFootStore {
  get(): FootLine | null;
  set(owner: string, line: FootLine | null): void;
  subscribe(listener: () => void): () => void;
}

export function pageFootStore(): PageFootStore {
  let at: { owner: string; line: FootLine } | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => at?.line ?? null,
    set: (owner, line) => {
      if (line) at = { owner, line };
      // A view leaving after the next has come leaves the next's alone.
      else if (at?.owner === owner) at = null;
      else return;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Whether the line is at the page's foot: while the place it belongs in ends below that. */
export function isAtFoot(end: number, page: { offset: number; height: number }, inset: number): boolean {
  return end > page.offset + page.height - inset + 0.5;
}

/** How far the page is scrolled when the line reaches its own place, from where that ends. */
export const footSettlesAt = (end: number, height: number, inset: number): number => end - (height - inset);
