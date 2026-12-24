/**
 * A native text field's text is seeded once, so a value changed elsewhere (a
 * new name, a question just added) never reaches it. For a row that
 * `follows`, this puts such a value in. `typed` is told of every edit: the
 * app's value catching up with those is no news.
 */
import { useEffect, useRef } from "react";

export function useFollowedText(text: { value: string }, value: string, follows: boolean | undefined): (typed: string) => void {
  const sent = useRef(new Set<string>());
  const held = useRef(value);
  useEffect(() => {
    if (!follows) return;
    if (sent.current.has(value)) {
      if (value === held.current) sent.current.clear();
      return;
    }
    if (value !== held.current) {
      held.current = value;
      text.value = value;
    }
  }, [follows, value, text]);
  return (typed) => {
    held.current = typed;
    sent.current.add(typed);
  };
}
