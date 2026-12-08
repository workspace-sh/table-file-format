// A hook's latest answer, rendered in a component of its own (testing/web.ts first).
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

export interface Rendered<P, R> {
  /** What the hook answered last. */
  current: () => R;
  /** Rendered again with these. */
  update: (props: P) => Promise<void>;
  unmount: () => Promise<void>;
}

export async function renderHook<P, R>(hook: (props: P) => R, props: NoInfer<P>): Promise<Rendered<P, R>> {
  let latest: R | undefined;
  function Probe(p: { props: P }) {
    latest = hook(p.props);
    return null;
  }
  const root = createRoot(document.createElement("div") as unknown as Element);
  await act(async () => root.render(createElement(Probe, { props })));
  return {
    current: () => latest as R,
    update: (next) => act(async () => root.render(createElement(Probe, { props: next }))),
    unmount: () => act(async () => root.unmount()),
  };
}

/** Lets promises the hook started settle, inside act(). */
export const settle = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
