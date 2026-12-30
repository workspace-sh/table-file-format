// Embeds' previews kept as files in a folder of the host's own: its cache,
// out of backups and never beside a document or in a `.table` (#899). The
// same store over every platform's TableFs, so a host only says where.

import { joinPath, type TableFs } from "@workspace.sh/table-core/io";
import type { PreviewStore } from "./embedPreview.ts";

/**
 * A short name for a long key: 53 bits of cyrb53, in base 36. Two keys may
 * share one, so the file keeps its key, and a key that isn't the one asked
 * for is no preview.
 */
export function previewFileName(key: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}.json`;
}

/**
 * Previews as files in `folder`, made when the first is kept. Each is its
 * key and its value; a file that can't be read, or is another key's, is
 * none. Writes are staged and renamed over, so a preview read while one is
 * kept is the old one or the new, never half of either. Failures are the
 * caller's to ignore: a store that fails is treated as none.
 */
export function previewFiles(fs: TableFs, folder: string): PreviewStore & { clear(): Promise<void> } {
  let made: Promise<void> | null = null;
  const path = (key: string) => joinPath(folder, previewFileName(key));
  return {
    async get(key) {
      const text = await fs.readText(path(key));
      if (text === null) return null;
      try {
        const kept = JSON.parse(text) as { key?: unknown; value?: unknown };
        return kept.key === key && typeof kept.value === "string" ? kept.value : null;
      } catch {
        return null;
      }
    },
    async set(key, value) {
      made ??= fs.mkdir(folder).catch((e: unknown) => {
        made = null;
        throw e;
      });
      await made;
      const to = path(key);
      await fs.writeText(`${to}.tmp`, JSON.stringify({ key, value }));
      await fs.rename(`${to}.tmp`, to);
    },
    async remove(key) {
      const at = path(key);
      // Only its own: a file another key shares the name of stays.
      const text = await fs.readText(at);
      if (text === null) return;
      try {
        if ((JSON.parse(text) as { key?: unknown }).key !== key) return;
      } catch {
        // Unreadable: no one's, so it goes.
      }
      await fs.remove(at);
    },
    /** All of them, for when something was erased: any may draw it, and each is made again when it's next shown. */
    async clear() {
      if ((await fs.list(folder)) !== null) await fs.remove(folder);
      made = null;
    },
  };
}
