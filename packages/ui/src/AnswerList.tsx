// A form's answers, seen from the form: a row in the form ("Answers", how many)
// or a button in the host's own bar, that opens them, newest first, one line or two each, and each opening whole.
// On a phone it's the system's list, in the sheet's own form; on the Mac the
// inspector's, beside the form; elsewhere the same, drawn here.

import { useContext, useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { css, html } from "react-strict-dom";
import type { Row, TableSchema, View } from "@workspace.sh/table-core";

import { answerMatches, answerSummary, answerText, sentAt } from "./answers";
import type { SettingsSection } from "./controlSlots";
import { useDisplaySettings } from "./DisplaySettings";
import type { FormLead } from "./formPicture";
import { usePlatformControls } from "./PlatformControls";
import { PLATFORM_OS } from "./internal/platformOS";
import { questionLabel } from "./viewEdit";
import type { ViewProps } from "./viewProps";
import { OptionsInBar, useAskedOfView } from "./viewMemory";

/**
 * The form's row for its answers, and their sheet. `rows` is null where the
 * answers aren't held (a table read from its index), which has no row.
 */
export function useAnswers({ view, schema, rows, kept, onEdit, onDelete }: { /** How long each is kept, where that's known. */ kept?: ViewProps["kept"]; view: View; schema: TableSchema; rows: readonly Row[] | null; /** Correcting one, or deleting it: absent where the table is to look at only. */ onEdit?: (id: string) => void; onDelete?: (id: string) => void }): { lead: FormLead | undefined; sheet: ReactNode } {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  // From the host's own bar, which then has the button, and the form no row for it.
  const inBar = useContext(OptionsInBar);
  useAskedOfView("answers", () => setOpen(true));
  // An answer deleted while it's open: back to the list, and not opened again if it's put back.
  const gone = chosen !== null && !!rows && !rows.some((r) => r.id === chosen);
  useEffect(() => {
    if (gone) setChosen(null);
  }, [gone]);
  if (!rows) return { lead: undefined, sheet: null };
  const lead: FormLead | undefined = inBar ? undefined : { label: "Answers", value: rows.length === 0 ? "None" : String(rows.length), ...(rows.length > 0 ? { onPress: () => setOpen(true) } : {}) };
  const close = () => {
    setOpen(false);
    setQuery("");
    setChosen(null);
  };
  const sheet = open ? <AnswerSheet view={view} schema={schema} rows={rows} {...(kept ? { kept } : {})} query={query} onQuery={setQuery} chosen={chosen} onChoose={setChosen} {...(onEdit ? { onEdit: (id: string) => { close(); onEdit(id); } } : {})} {...(onDelete ? { onDelete } : {})} onClose={close} /> : null;
  return { lead, sheet };
}

interface AnswerSheetProps {
  view: View;
  schema: TableSchema;
  rows: readonly Row[];
  kept?: ViewProps["kept"];
  query: string;
  onQuery: (query: string) => void;
  /** The answer opened whole, by its row. */
  chosen: string | null;
  onChoose: (id: string | null) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

function AnswerSheet({ view, schema, rows, kept, query, onQuery, chosen, onChoose, onEdit, onDelete, onClose }: AnswerSheetProps): ReactElement {
  const { Sheet, SettingsForm } = usePlatformControls();
  const locale = useDisplaySettings().locale;
  const asked = (view.fields ?? []).flatMap((name) => schema.fields.find((f) => f.name === name) ?? []);
  const names = asked.map((f) => f.name);
  const timed = view.form?.time_field;
  const one = chosen === null ? undefined : rows.find((r) => r.id === chosen);
  const found = rows.filter((row) => answerMatches(row, names, query)).reverse();
  const summary = (row: Row) => {
    const said = answerSummary(row, asked, timed, locale);
    // One past its last day says so before anything else it says.
    const time = kept?.of(row.id);
    return time?.past ? { ...said, line: [time.label, said.line].filter(Boolean).join(" · ") } : said;
  };
  // Its question is asked over the page, so this sheet makes way for it.
  const time = one && kept?.of(one.id);
  const openKept = one && time ? () => { onClose(); kept!.open(one.id); } : undefined;
  // An answer open is a page of its own: its heading, and the way back to the list.
  const bar = {
    title: one ? summary(one).heading : "Answers",
    ...(one ? { cancel: { label: "All Answers", back: true, onPress: () => onChoose(null) } } : {}),
    confirm: { label: "Done", onPress: onClose },
  };

  // A phone's sheet and settings form: the list is the system's.
  if (Sheet.presentsSettings && SettingsForm) {
    const sections: SettingsSection[] = one
      ? [
          {
            id: "answer",
            ...(timed && sentAt(one[timed], locale) ? { title: sentAt(one[timed], locale)! } : {}),
            rows: asked.map((f) => ({ kind: "info" as const, id: `answer-${f.name}`, label: questionLabel(view, f), value: answerText(f, one[f.name]) || "—" })),
          },
          ...(onEdit || onDelete || openKept
            ? [
                {
                  id: "answer-actions",
                  rows: [
                    ...(openKept ? [{ kind: "action" as const, id: "answer-kept", label: `${time!.label}…`, onPress: openKept }] : []),
                    ...(onEdit ? [{ kind: "action" as const, id: "answer-edit", label: "Edit Answer", onPress: () => onEdit(one.id) }] : []),
                    ...(onDelete ? [{ kind: "action" as const, id: "answer-delete", label: "Delete Answer", role: "destructive" as const, onPress: () => onDelete(one.id) }] : []),
                  ],
                },
              ]
            : []),
        ]
      : [
          // Asked with Return to hand, so the field is the whole row.
          { id: "search", rows: [{ kind: "text", id: "answer-search", label: "Search", placeholder: "Search", value: query, onChange: onQuery, onSubmit: onQuery }] },
          {
            id: "answers",
            ...(found.length === 0 ? { footer: rows.length === 0 ? "No answers yet." : "No matches." } : {}),
            rows: found.map((row) => ({ kind: "link" as const, id: `answer-${row.id}`, label: summary(row).heading, value: summary(row).line, onPress: () => onChoose(row.id) })),
          },
        ];
    // A Mac draws a settings form only in its inspector, which a page's sheet isn't: there it was an empty sheet.
    return (
      <Sheet size={PLATFORM_OS === "macos" ? "settings" : "page"} fill {...bar} dismissible onDismiss={onClose}>
        <SettingsForm sections={sections} />
      </Sheet>
    );
  }

  return (
    <Sheet size="settings" {...bar} dismissible onDismiss={onClose}>
      <html.div style={styles.list}>
        {one ? (
          <>
            {timed && sentAt(one[timed], locale) ? <html.span style={styles.line}>{sentAt(one[timed], locale)}</html.span> : null}
            {asked.map((f) => (
              <html.div key={f.name} style={styles.question}>
                <html.span dir="auto" style={styles.line}>{questionLabel(view, f)}</html.span>
                <html.span dir="auto" style={styles.said}>{answerText(f, one[f.name]) || "—"}</html.span>
              </html.div>
            ))}
            {openKept ? (
              <html.button style={styles.answer} onClick={openKept}>
                <html.span style={styles.said}>{`${time!.label}…`}</html.span>
              </html.button>
            ) : null}
            {onEdit ? (
              <html.button style={styles.answer} onClick={() => onEdit(one.id)}>
                <html.span style={styles.said}>Edit Answer</html.span>
              </html.button>
            ) : null}
            {onDelete ? (
              <html.button style={styles.answer} onClick={() => onDelete(one.id)}>
                <html.span style={[styles.said, styles.destroys]}>Delete Answer</html.span>
              </html.button>
            ) : null}
          </>
        ) : (
          <>
            <html.input type="search" aria-label="Search answers" placeholder="Search" value={query} onChange={(e: { target: { value: string } }) => onQuery(e.target.value)} style={styles.search} />
            {found.length === 0 ? <html.span style={styles.line}>{rows.length === 0 ? "No answers yet." : "No matches."}</html.span> : null}
            {found.map((row) => (
              <html.button key={row.id} style={styles.answer} onClick={() => onChoose(row.id)}>
                <html.span dir="auto" style={styles.said}>{summary(row).heading}</html.span>
                {summary(row).line ? <html.span dir="auto" style={styles.line}>{summary(row).line}</html.span> : null}
              </html.button>
            ))}
          </>
        )}
      </html.div>
    </Sheet>
  );
}

const styles = css.create({
  // The web's card scrolls what doesn't fit in it.
  list: { display: "flex", flexDirection: "column", paddingInline: 12, paddingBlock: 12, gap: 4, maxHeight: "65vh", overflowY: "auto" },
  search: {
    minHeight: 36,
    marginBottom: 8,
    paddingInline: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#d1d1d6", "@media (prefers-color-scheme: dark)": "#3a3a3c" },
    backgroundColor: "transparent",
    color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f2f2f7" },
    fontSize: 14,
  },
  answer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    textAlign: "start",
    paddingInline: 4,
    paddingBlock: 8,
    gap: 2,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "#e5e5ea", "@media (prefers-color-scheme: dark)": "#38383a" },
    backgroundColor: { default: "transparent", ":hover": "rgba(128, 128, 128, 0.12)" },
    cursor: "pointer",
  },
  question: { display: "flex", flexDirection: "column", gap: 2, paddingBlock: 6 },
  said: { fontSize: 15, color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f2f2f7" } },
  line: { fontSize: 13, color: "#8e8e93" },
  destroys: { color: { default: "#d70015", "@media (prefers-color-scheme: dark)": "#ff6961" } },
});
