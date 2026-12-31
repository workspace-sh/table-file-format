/**
 * Native: a form's marks, as each platform draws its icons.
 * The web has `FormMarks.web.tsx`.
 */
import { html } from "react-strict-dom";
import { Icon } from "./Icon";

/** Beside what's wrong with an answer. */
export function ProblemMark() {
  return <Icon name="warning" size={16} />;
}

/** Above what's said once a form is sent. */
export function SentMark() {
  return <Icon name="check" size={24} />;
}

/** On the send button while it's sending. */
export function SendingMark() {
  return <html.span aria-hidden={true}>…</html.span>;
}

/** At the end of a list that opens. */
export function OpensMark() {
  return <Icon name="opens" size={18} />;
}
