// Why a file couldn't be saved or read, in a person's words, where the
// system or a native module says it in its own: an errno, the function that
// was called, or no more than that it wasn't done. The library's own
// sentences, and the system's written for a person, are said as they are.

/** What was being done to the file. */
export type Doing = "change" | "open";

const NOT_ALLOWED = /\b(EACCES|EPERM|EROFS)\b|operation not permitted|permission denied|read-only file system|NSPOSIXErrorDomain error (1|13|30)\b/i;
const NO_ROOM = /\b(ENOSPC|EDQUOT)\b|no space left|quota exceeded|NSPOSIXErrorDomain error (28|69)\b/i;
const NOT_THERE = /\bENOENT\b|no such file or directory|NSPOSIXErrorDomain error 2\b/i;

/** `error` as it's said to whoever is using the app. */
export function whyNot(error: unknown, doing: Doing = "change"): string {
  const said = (error instanceof Error ? error.message : String(error))
    // What a native module puts round it: which of its functions was called, and with what.
    .replace(/^(?:Calling the '[^']*' function has failed\s*(?:→\s*)?Caused by:\s*)+/, "")
    .replace(/^Failed to [^\n]*?'\. (?=\S)/, "")
    .trim();
  if (NOT_ALLOWED.test(said)) return `You don’t have permission to ${doing} this file.`;
  if (NO_ROOM.test(said)) return "This device is out of space.";
  if (NOT_THERE.test(said)) return "A file it needs isn’t there. It may have been moved or renamed.";
  if (/^The operation couldn.t be completed\b/.test(said)) return "Something went wrong. Try again.";
  return said;
}
