// For tests that render React: a document of happy-dom's, with React's act()
// in charge of updates. Hooks and plain elements only; a view of table-ui's
// needs the web's compile (react-strict-dom's babel preset), which Node lacks.
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
for (const [name, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
