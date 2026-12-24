import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { html, css } from "react-strict-dom";
import { Sheet, usePlatformControls } from "./PlatformControls";
import { confirmDestructive } from "./internal/confirm";
import { PanelSurface } from "./panelSurface";
import { PLATFORM_OS } from "./internal/platformOS";
import { useEscape } from "./internal/useEscape";
import { pageSave } from "./pageEdit";
import { bodyFileName } from "@workspace.sh/table-core";

/** How long typing pauses before it's saved. */
const SAVE_AFTER_MS = 700;

const styles = css.create({
  textarea: {
    flex: 1,
    minHeight: 360,
    padding: 16,
    fontSize: 13,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    lineHeight: 1.5,
    borderWidth: 0,
    outlineStyle: "none",
    resize: "none",
    backgroundColor: {
      default: "#ffffff",
      "@media (prefers-color-scheme: dark)": "#1c1c1e",
    },
    color: {
      default: "#1c1c1e",
      "@media (prefers-color-scheme: dark)": "#f5f5f7",
    },
  },
  name: {
    fontSize: 20,
    fontWeight: "600",
    paddingInline: 12,
    paddingBlock: 12,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#38383a" },
    backgroundColor: "transparent",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" },
  },
  // On a host's material (PanelSurface), the page is written on it.
  textareaOnSurface: {
    backgroundColor: "transparent",
  },
});

interface BodyEditorProps {
  rowId: string;
  rowTitle: string;
  content: string;
  onSave: (content: string) => void;
  onClose: () => void;
  /** The row's name, typed at the head of its page: what it's called in the table. Absent: nothing to type. */
  name?: { label: string; value: string; onChange: (value: string) => void };
}

/**
 * A row's page. What's typed is saved as it's typed, a moment after each
 * pause, as Notes and Docs do: Done closes, and there's nothing to
 * discard. The one thing it won't do as you type is delete: a page wiped
 * of its text isn't saved (an empty page is no page), and closing asks
 * first.
 */
export function BodyEditor(props: BodyEditorProps) {
  // A fresh editor for each page, so one page's text and timer never carry
  // into the next. Hosts key it by table as well (a row id is per table).
  return <PageEditor key={props.rowId} {...props} />;
}

function PageEditor({ rowId, rowTitle, content, onSave, onClose, name }: BodyEditorProps) {
  // The name as typed, kept after a pause and on closing, as the page is.
  const [named, setNamed] = useState(name?.value ?? "");
  const naming = useRef({ named, was: name?.value ?? "", onChange: name?.onChange });
  naming.current = { ...naming.current, named, onChange: name?.onChange };
  const keepName = useCallback(() => {
    const { named, was, onChange } = naming.current;
    if (named === was || !onChange) return;
    naming.current.was = named;
    onChange(named);
  }, []);
  useEffect(() => {
    const timer = setTimeout(keepName, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [named, keepName]);
  useEffect(() => keepName, [keepName]);
  // Its file, as the writer names it (D64); a row named only by its id has no title in it.
  const pageFile = bodyFileName(rowId, rowTitle === rowId ? undefined : rowTitle);
  const [draft, setDraft] = useState(content);
  // What's been saved, as this editor knows it.
  const [saved, setSaved] = useState(content);
  const onSurface = useContext(PanelSurface) !== null;
  // The host's own editor, where it has one (a Markdown editor).
  const { PageEditor: HostEditor } = usePlatformControls();
  const isNew = content.length === 0;
  const next = pageSave(saved, draft);

  // Read by the timer and on unmount, which see the latest without re-running.
  const latest = useRef({ saved, draft, onSave });
  latest.current = { saved, draft, onSave };
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const { saved, draft, onSave } = latest.current;
    if (pageSave(saved, draft) !== "save") return;
    onSave(draft);
    // Now, not on the next render: closing saves, then unmounts, which saves.
    latest.current.saved = draft;
    setSaved(draft);
  }, []);

  useEffect(() => {
    if (next !== "save") return;
    timer.current = setTimeout(flush, SAVE_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [draft, next, flush]);

  // Closed some other way (the app moved on): keep what was typed.
  useEffect(() => flush, [flush]);

  const close = useCallback(() => {
    keepName();
    if (pageSave(latest.current.saved, latest.current.draft) !== "ask") {
      flush();
      onClose();
      return;
    }
    void confirmDestructive({
      title: "Delete this page?",
      message: `Its text is gone, so closing deletes bodies/${pageFile}.`,
      confirm: "Delete Page",
      cancel: "Keep Editing",
    }).then((yes) => {
      if (!yes) return;
      latest.current.onSave("");
      onClose();
    });
  }, [flush, keepName, onClose, pageFile]);

  // Escape closes it, as Done does (internal/useEscape: the document on the
  // web, the text input on macOS, nothing on touch screens).
  const escape = useEscape(close);

  const status = next === "save" ? "Saving…" : next === "ask" ? "Empty, not saved" : saved === "" ? undefined : "Saved";

  return (
    // The platform's sheet (PlatformControls): a card over the page on the
    // web and macOS, the system's sheet on a phone.
    <Sheet
      title={rowTitle || rowId}
      // The file it's kept in, for those working on the format. In a host's own
      // editor, what a reader wants to know: that it's saved. A Mac's sheet says
      // that at its foot, so it has no line here.
      {...(HostEditor
        ? PLATFORM_OS === "ios"
          ? { subtitle: status ?? "New page" }
          : {}
        : { subtitle: `bodies/${pageFile}${isNew ? " · new" : ""}` })}
      confirm={{ label: "Done", onPress: close }}
      {...(status ? { status } : {})}
      // A swipe or a tap outside closes it, saving, unless it would delete
      // the page: then it stays, and a swipe asks (onDismiss).
      dismissible={next !== "ask"}
      onDismiss={close}
      fill={!!HostEditor}
      // A field at the head of the page can't sit under a bar of glass.
      solidBar={!!name}
    >
      {name ? (
        <html.input
          type="text"
          dir="auto"
          aria-label={name.label}
          placeholder={name.label}
          value={named}
          // A row with no name yet is one just made: typing starts there.
          autoFocus={name.value === ""}
          onChange={(e: { target: { value: string } }) => setNamed(e.target.value)}
          style={styles.name}
        />
      ) : null}
      {HostEditor ? (
        <HostEditor initialText={content} onChange={setDraft} />
      ) : (
        <html.textarea
          {...escape.inputProps}
          dir="auto"
          value={draft}
          onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
          placeholder="Long-form markdown body…"
          style={[styles.textarea, onSurface && styles.textareaOnSurface]}
        />
      )}
    </Sheet>
  );
}
