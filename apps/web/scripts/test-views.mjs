// Runs tests/*.test.tsx: table-ui's views as the web draws them (react-strict-dom's
// compile, which plain Node lacks), in a document of happy-dom's.
import { readdirSync } from "node:fs";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const conditions = ["source", "import", "module", "browser", "default"];
const server = await createServer({
  root,
  configFile: `${root}/vite.config.ts`,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  ssr: { resolve: { conditions, externalConditions: ["node", "import"] }, noExternal: [/^@workspace\.sh\//, "react-strict-dom"] },
});
after(() => server.close());
// The engine every app sets as it starts: this Node's, handed to the tests' own copy of table-core.
const { loadEdn } = await import(new URL("../../../edn/js/src/index.ts", import.meta.url).href);
const { setFormulaEngine } = await server.ssrLoadModule("@workspace.sh/table-core");
setFormulaEngine(await loadEdn());
const only = process.argv.slice(2);
// The runner ends once the tests it has so far are done, so this one, the first, waits until every file is read.
const read = Promise.withResolvers();
void test("every test file is read", () => read.promise);
for (const file of readdirSync(`${root}/tests`).filter((f) => f.endsWith(".test.tsx") && (only.length === 0 || only.includes(f)))) await server.ssrLoadModule(`/tests/${file}`);
read.resolve();
