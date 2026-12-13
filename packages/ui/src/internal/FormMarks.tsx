/**
 * Native default: a form's marks as text, until a platform draws its own.
 * The web has `FormMarks.web.tsx`.
 */
import { html } from "react-strict-dom";

/** Beside what's wrong with an answer. */
export function ProblemMark() {
  return <html.span aria-hidden={true}>!</html.span>;
}

/** Above what's said once a form is sent. */
export function SentMark() {
  return <html.span aria-hidden={true}>✓</html.span>;
}

/** On the send button while it's sending. */
export function SendingMark() {
  return <html.span aria-hidden={true}>…</html.span>;
}

/** At the end of a list that opens. */
export function OpensMark() {
  return <html.span aria-hidden={true}>⌄</html.span>;
}
