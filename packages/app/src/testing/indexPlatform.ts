// An index host's platform over this machine's disk, for tests.
import { closeSync, existsSync, openSync, readFileSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { nodeFs } from "@workspace.sh/table-core/node-fs";
import { openNodeDatabase } from "@workspace.sh/table-core/sqlite-node";

import type { IndexHostPlatform } from "../indexHost.ts";

/** The app's own places, in `dir`: large tables' folders in `home`, indexes of those kept elsewhere in `cache`. */
export const platformIn = (dir: string): IndexHostPlatform => ({
  fs: nodeFs,
  home: () => join(dir, "home"),
  cacheHome: () => join(dir, "cache"),
  size: async (path) => (existsSync(path) ? statSync(path).size : null),
  writer: async (path) => {
    const fd = openSync(path, "w");
    return { write: (bytes: Uint8Array) => writeSync(fd, bytes), close: () => closeSync(fd) };
  },
  *pieces(path, size) {
    yield readFileSync(path).subarray(0, size);
  },
  openDatabase: async (at) => {
    const db = openNodeDatabase(join(at, "index.sqlite"));
    return { exec: db.exec, run: db.run, all: db.all, ...(db.batch ? { batch: db.batch } : {}), close: async () => db.close() };
  },
});
