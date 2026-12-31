// A `.table` erased whole while something here still holds it: a screen
// left open, a write waiting its moment, a pack under way. Whatever was
// opened before the table went writes nothing there again, or one forgotten
// screen would put back what was erased from every device. A new table at the
// same place is another table: what is opened after may write.
//
// Told by order alone. Each erasure has a number, and what is opened keeps the
// number there was then.

let last = 0;
const goneAt = new Map<string, number>();
const listeners = new Set<(path: string) => void>();
const turns = new Map<string, Promise<void>>();

/** One place, however it's spelt: as an address (`file://`), with a slash at its end, or through macOS's and iOS's `/private`. */
function placeOf(path: string): string {
  let at = path;
  if (/^file:\/\//i.test(at)) {
    at = at.slice("file://".length);
    try {
      at = decodeURIComponent(at);
    } catch {
      // A name with a % of its own: as it is.
    }
  }
  return at.replace(/\/+$/, "").replace(/^\/private(?=\/(?:var|tmp)\/)/, "").normalize("NFC");
}

/** Write to the table at `path` in turn: never while it is being removed. */
export function inTableTurn<T>(path: string, step: () => Promise<T>): Promise<T> {
  const at = placeOf(path);
  const done = (turns.get(at) ?? Promise.resolve()).then(step);
  const ended = done.then(
    () => {},
    () => {},
  );
  turns.set(at, ended);
  void ended.then(() => turns.get(at) === ended && turns.delete(at));
  return done;
}

function mark(path: string): void {
  goneAt.set(placeOf(path), ++last);
}

/**
 * The table at `path` is erased whole: `remove` takes its files away, once a
 * write of them under way has ended. From this call on, nothing that holds it
 * writes it, and each view of it hears (`onTableGone`). Safe to say again.
 */
export async function removeErasedTable(path: string, remove: () => Promise<void>): Promise<void> {
  mark(path);
  for (const cb of [...listeners]) cb(path);
  try {
    await inTableTurn(path, remove);
  } finally {
    // What was opened meanwhile read files on their way out.
    mark(path);
    for (const cb of [...listeners]) cb(path);
  }
}

/** The number to keep with what is opened now, taken before it is read. */
export const openedNow = (): number => last;

/** Whether the table at any of these paths, or that one of them is inside, was erased after `opened` (`openedNow`). */
export const goneSince = (opened: number, ...paths: readonly (string | undefined)[]): boolean =>
  goneAt.size > 0 &&
  paths.some((p) => {
    if (p === undefined) return false;
    const at = placeOf(p);
    const table = /^.*?\.table(?=\/)/i.exec(at)?.[0];
    return [at, ...(table === undefined ? [] : [table])].some((place) => (goneAt.get(place) ?? 0) > opened);
  });

/** Hear of a table erased whole here, by its path. Returns the way to stop. */
export function onTableGone(cb: (path: string) => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}
