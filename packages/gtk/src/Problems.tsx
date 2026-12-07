// A table's problems on GTK, as the iPhone's Problems sheet lists them
// (table-file-format#858): a one-line notice above the table, the fix of a
// selected cell that breaks the table's rules, and a dialog listing every
// problem. In the dialog, the ones a click mends come first, each with its fix
// beside it, and Fix All; then those that need a decision, each opening its
// detail; then those with nothing to fix. A fix is made on the table behind as
// one undoable edit. Done keeps them; Cancel, or the dialog closed, takes back
// every one made since it opened. The words are table-app's (problemWords), the
// same on every platform.

import * as Gtk from "@gtkx/gi/gtk";
import { AdwActionRow, AdwDialog, AdwHeaderBar, AdwPreferencesGroup, AdwPreferencesPage, AdwStatusPage, AdwToolbarView } from "@gtkx/jsx/adw";
import { GtkBox, GtkButton, GtkImage, GtkLabel } from "@gtkx/jsx/gtk";
import type { ProblemFix, ProblemItem } from "@workspace.sh/table-app";
import type { Fix } from "@workspace.sh/table-core";
import { useRef, useState } from "react";

const ICON = { error: "dialog-error-symbolic", warning: "dialog-warning-symbolic", notice: "dialog-information-symbolic" } as const;
/** A group's title and description are always read as Pango markup: what a table says goes in as text. */
function esc<T extends string | undefined>(text: T): T {
  return (text === undefined ? text : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")) as T;
}

const TINT = { error: ["error"], warning: ["warning"], notice: ["dim-label"] };

/**
 * A large table's note that it's being checked, or is too large to check, stays in the list but raises no mark: it
 * says nothing about the table itself.
 */
const QUIET_NOTES = ["rows.checking", "rows.not-checked"] as const;

/** How many errors the table has, counted as the library counts them (a merge conflict is four). */
export function errorCount(items: readonly ProblemItem[]): number {
  return items.reduce((n, i) => n + (i.severity === "error" ? i.count : 0), 0);
}

/** Whether anything is worth a mark: errors, warnings, or a note that lasts. */
export function marked(items: readonly ProblemItem[]): boolean {
  return items.some((i) => !QUIET_NOTES.some((code) => i.id.startsWith(`${code}:`)));
}

/** What's in the list now: "2 errors · 1 warning". */
export function problemSummary(items: readonly ProblemItem[]): string {
  const count = { error: 0, warning: 0, notice: 0 };
  for (const i of items) count[i.severity] += i.count;
  const say = (n: number, one: string) => (n ? `${n} ${one}${n > 1 ? "s" : ""}` : "");
  return [say(count.error, "error"), say(count.warning, "warning"), say(count.notice, "note")].filter(Boolean).join(" · ");
}

function Severity({ item }: { item: ProblemItem }) {
  return <GtkImage iconName={ICON[item.severity]} cssClasses={TINT[item.severity]} valign={Gtk.Align.CENTER} />;
}

/**
 * Above the table. Errors: one line and Review; someone who can only look at it is told no more than that it has
 * problems, and who to tell. Only warnings and notes: a quiet mark, for someone who can change it.
 */
export function ProblemsNotice({ items, canFix, onReview }: { items: readonly ProblemItem[]; canFix: boolean; onReview: () => void }) {
  const errors = errorCount(items);
  if (errors > 0) {
    return (
      <GtkBox name="table-problems-notice" spacing={8} marginStart={12} marginEnd={12} marginBottom={6}>
        <GtkImage iconName={ICON.error} cssClasses={TINT.error} />
        <GtkLabel
          label={canFix ? `${errors} problem${errors > 1 ? "s" : ""} in this table` : "This table has problems. Let its admin know."}
          xalign={0}
          hexpand
          wrap
        />
        {canFix ? <GtkButton label="Review" cssClasses={["suggested-action"]} valign={Gtk.Align.CENTER} onClicked={onReview} /> : null}
      </GtkBox>
    );
  }
  return null;
}

/** The quiet mark for warnings and notes, beside the table's other controls. */
export function ProblemsMark({ items, canFix, onReview }: { items: readonly ProblemItem[]; canFix: boolean; onReview: () => void }) {
  if (!canFix || errorCount(items) > 0 || !marked(items)) return null;
  return <GtkButton name="table-problems-mark" iconName={ICON.warning} tooltipText="Warnings and Notes" cssClasses={["flat"]} onClicked={onReview} />;
}

/**
 * The selected cell's problem and its fix, under the table's controls: one a click mends is mended there; one that
 * needs a choice opens Problems at it.
 */
export function CellFixBar({ item, onFix, onOpen }: { item: ProblemItem; onFix: (fixes: Fix[], label: string) => void; onOpen: (id: string) => void }) {
  const quick = item.quick;
  return (
    <GtkBox name="table-cell-fix" spacing={8} marginStart={12} marginEnd={12} marginBottom={6}>
      <Severity item={item} />
      <GtkLabel label={item.title} xalign={0} hexpand wrap />
      <GtkButton
        label={quick ? quick.label : "Fix…"}
        valign={Gtk.Align.CENTER}
        onClicked={() => (quick ? onFix(quick.fixes, quick.label) : onOpen(item.id))}
      />
    </GtkBox>
  );
}

export interface ProblemsDialogProps {
  items: readonly ProblemItem[];
  /** A problem to open at (a selected cell's "Fix…"). */
  focus: string | null;
  canFix: boolean;
  /** Makes fixes as one edit called `name`. */
  fix: (fixes: Fix[], name: string) => void;
  /** Takes back the last edit. */
  undo: () => void;
  /** What undo would take back, to tell it's the last fix. */
  undoName: string | null;
  /** Selects a cell and brings it into view. */
  reveal: (row: string, field: string) => void;
  onClose: () => void;
}

type Page = { kind: "list" } | { kind: "fix-all" } | { kind: "item"; id: string } | { kind: "technical"; id: string };

export function ProblemsDialog({ items, focus, canFix, fix, undo, undoName, reveal, onClose }: ProblemsDialogProps) {
  const [page, setPage] = useState<Page>(focus && items.some((i) => i.id === focus) ? { kind: "item", id: focus } : { kind: "list" });
  // Fixed since the dialog opened: said in place of the problem, with Undo for the last.
  const [fixed, setFixed] = useState<{ id: string; title: string; label: string }[]>([]);
  // Fixes are made on the table as they're chosen, to be seen, and kept only when Done confirms them.
  const made = useRef(0);
  const kept = useRef(false);
  const closed = () => {
    if (!kept.current) for (let i = 0; i < made.current; i++) undo();
    made.current = 0;
    onClose();
  };
  const dialog = useRef<{ close: () => boolean } | null>(null);

  const quick = items.filter((i) => i.quick);
  const decide = items.filter((i) => !i.quick && (i.fixes.length > 0 || i.conflict));
  const nothing = items.filter((i) => !i.quick && i.fixes.length === 0 && !i.conflict);
  const last = fixed.at(-1);

  const make = (item: ProblemItem, fixes: Fix[], label: string) => {
    if (!canFix) return;
    fix(fixes, label);
    made.current++;
    if (item.cell) reveal(item.cell.row, item.cell.field);
    setFixed((was) => [...was, { id: item.id, title: item.title, label }]);
    setPage({ kind: "list" });
  };
  const fixAll = () => {
    if (!canFix) return;
    const name = `Fix ${quick.length} Problems`;
    fix(quick.flatMap((i) => i.quick!.fixes), name);
    made.current++;
    setFixed((was) => [...was, { id: "all", title: `${quick.length} problems`, label: name }]);
    setPage({ kind: "list" });
  };
  const undoLast = () => {
    undo();
    made.current = Math.max(0, made.current - 1);
    setFixed((was) => was.slice(0, -1));
  };

  const shownItem = page.kind === "item" || page.kind === "technical" ? items.find((i) => i.id === page.id) : undefined;
  const title = page.kind === "fix-all" ? "Fix All" : page.kind === "technical" ? "Technical Details" : page.kind === "item" ? (shownItem?.conflict ? "Two Versions" : "Problem") : "Problems";
  const back = page.kind === "technical" ? { kind: "item" as const, id: page.id } : { kind: "list" as const };
  const start =
    page.kind === "list" ? (
      <GtkButton label="Cancel" onClicked={() => dialog.current?.close()} />
    ) : (
      <GtkButton iconName="go-previous-symbolic" tooltipText="Back" onClicked={() => setPage(back)} />
    );
  const end = (
    <GtkButton
      label="Done"
      cssClasses={["suggested-action"]}
      onClicked={() => {
        kept.current = true;
        dialog.current?.close();
      }}
    />
  );

  let body;
  if (page.kind === "fix-all") body = <FixAllPage quick={quick} onFixAll={fixAll} />;
  else if (page.kind === "item" && shownItem) body = <ProblemDetail item={shownItem} canFix={canFix} onFix={(fixes, label) => make(shownItem, fixes, label)} onTechnical={() => setPage({ kind: "technical", id: shownItem.id })} />;
  else if (page.kind === "technical" && shownItem?.technical) body = <TechnicalDetails item={shownItem} />;
  else
    body = (
      <AdwPreferencesPage>
        {items.length === 0 && fixed.length > 0 ? (
          <AdwStatusPage iconName="object-select-symbolic" title="No Problems Left" description="Every problem this table had is fixed." />
        ) : (
          <AdwPreferencesGroup description={esc(problemSummary(items))} />
        )}
        {fixed.length > 0 ? (
          <AdwPreferencesGroup title="Fixed">
            {fixed.map((f, i) => (
              <AdwActionRow useMarkup={false} key={`${f.id}:${i}`} title={f.title} subtitle={f.label} activatable={false} prefix={<GtkImage iconName="object-select-symbolic" cssClasses={["success"]} />}
                suffix={f === last && undoName === last.label ? <GtkButton label="Undo" cssClasses={["flat"]} valign={Gtk.Align.CENTER} onClicked={undoLast} /> : undefined}
              />
            ))}
          </AdwPreferencesGroup>
        ) : null}
        {quick.length > 0 ? (
          <AdwPreferencesGroup title="Fix in One Click" description="Each fixes only its own cell, and can be undone.">
            {canFix && quick.length > 1 ? (
              <AdwActionRow useMarkup={false} title={`Fix All ${quick.length}…`} activatable onActivated={() => setPage({ kind: "fix-all" })} suffix={<GtkImage iconName="go-next-symbolic" />} />
            ) : null}
            {quick.map((item) => (
              <AdwActionRow useMarkup={false} key={item.id} title={item.title} subtitle={[item.where, `Fix: ${item.quick!.label}`].filter(Boolean).join("\n")} subtitleLines={2} activatable={false} prefix={<Severity item={item} />}
                suffix={canFix ? <GtkButton label="Fix It" tooltipText={item.quick!.label} valign={Gtk.Align.CENTER} onClicked={() => make(item, item.quick!.fixes, item.quick!.label)} /> : undefined}
              />
            ))}
          </AdwPreferencesGroup>
        ) : null}
        {decide.length > 0 ? (
          <AdwPreferencesGroup title="Needs a Decision">
            {decide.map((item) => (
              <ProblemRow key={item.id} item={item} onOpen={() => setPage({ kind: "item", id: item.id })} />
            ))}
          </AdwPreferencesGroup>
        ) : null}
        {nothing.length > 0 ? (
          <AdwPreferencesGroup title="Nothing to Fix Here">
            {nothing.map((item) => (
              <ProblemRow key={item.id} item={item} onOpen={() => setPage({ kind: "item", id: item.id })} />
            ))}
          </AdwPreferencesGroup>
        ) : null}
      </AdwPreferencesPage>
    );

  return (
    <AdwDialog ref={dialog as never} name="table-problems" title={title} contentWidth={520} contentHeight={600} onClosed={closed}>
      <AdwToolbarView topBar={<AdwHeaderBar showStartTitleButtons={false} showEndTitleButtons={false} start={start} end={end} />}>
        {body}
      </AdwToolbarView>
    </AdwDialog>
  );
}

function ProblemRow({ item, onOpen }: { item: ProblemItem; onOpen: () => void }) {
  return (
    <AdwActionRow
      title={item.title}
      subtitle={item.where || undefined}
      activatable
      onActivated={onOpen}
      prefix={<Severity item={item} />}
      suffix={<GtkImage iconName="go-next-symbolic" />}
    />
  );
}

function FixAllPage({ quick, onFixAll }: { quick: readonly ProblemItem[]; onFixAll: () => void }) {
  return (
    <AdwPreferencesPage>
      <AdwPreferencesGroup title={`${quick.length} Changes`} description="Each changes only its own cell. They’re made together, and one Undo takes them all back.">
        {quick.map((item) => (
          <AdwActionRow useMarkup={false} key={item.id} title={item.title} subtitle={[item.where, `Fix: ${item.quick!.label}`].filter(Boolean).join("\n")} subtitleLines={2} activatable={false} />
        ))}
      </AdwPreferencesGroup>
      <AdwPreferencesGroup>
        <GtkButton label={`Fix ${quick.length} Problems`} cssClasses={["suggested-action", "pill"]} halign={Gtk.Align.CENTER} onClicked={onFixAll} />
      </AdwPreferencesGroup>
    </AdwPreferencesPage>
  );
}

const show = (value: unknown) => (value === undefined || value === null || value === "" ? "empty" : typeof value === "string" ? value : JSON.stringify(value));

/** One problem in plain words: what's wrong, the rule, then its fixes, the cell's before the rule's; the file's details a step further in. */
function ProblemDetail({ item, canFix, onFix, onTechnical }: { item: ProblemItem; canFix: boolean; onFix: (fixes: Fix[], label: string) => void; onTechnical: () => void }) {
  const own = item.fixes.filter((f) => !f.rule);
  const rules = item.fixes.filter((f) => f.rule);
  const button = (f: ProblemFix) => (
    <AdwActionRow useMarkup={false} key={f.label} title={f.label} activatable onActivated={() => onFix(f.fixes, f.label)} cssClasses={f.removes ? ["error"] : []} />
  );
  const conflict = item.conflict;
  const same = conflict ? Object.keys(conflict.versions[0]!.values).filter((k) => k !== "id" && !conflict.versions[0]!.differs.includes(k)) : [];
  return (
    <AdwPreferencesPage>
      <AdwPreferencesGroup description={esc(item.explain)}>
        <AdwActionRow useMarkup={false} title={item.title} subtitle={item.where || undefined} activatable={false} prefix={<Severity item={item} />} />
      </AdwPreferencesGroup>
      {item.rule.length > 0 ? (
        <AdwPreferencesGroup title="The Rule">
          {item.rule.map(([k, v]) => (
            <AdwActionRow useMarkup={false} key={k} title={k} activatable={false} suffix={<GtkLabel label={v} cssClasses={["dim-label"]} wrap />} />
          ))}
        </AdwPreferencesGroup>
      ) : null}
      {/* Each version by what's different in it; what's the same is said once. */}
      {conflict
        ? conflict.versions.map((v, i) => (
            <AdwPreferencesGroup key={v.side} title={`Version ${i + 1}`}>
              {v.differs.map((k) => (
                <AdwActionRow useMarkup={false} key={k} title={k} subtitle={show(v.values[k])} activatable={false} cssClasses={["property"]} />
              ))}
              {canFix ? <AdwActionRow useMarkup={false} title={`Keep Version ${i + 1}`} activatable onActivated={() => onFix(v.side === "ours" ? conflict.keepOurs : conflict.keepTheirs, `Keep Version ${i + 1}`)} /> : null}
            </AdwPreferencesGroup>
          ))
        : null}
      {conflict ? (
        <AdwPreferencesGroup description={same.length > 0 ? esc(`The same in both: ${same.join(", ")}.`) : undefined}>
          {canFix ? <AdwActionRow useMarkup={false} title="Keep Both as Separate Rows" activatable onActivated={() => onFix(conflict.keepBoth, "Keep Both")} /> : null}
        </AdwPreferencesGroup>
      ) : null}
      {canFix && own.length > 0 ? (
        <AdwPreferencesGroup title={item.cell ? "Change the Value" : "Fix It"} description={esc(own.find((f) => f.note)?.note)}>
          {own.map(button)}
        </AdwPreferencesGroup>
      ) : null}
      {canFix && rules.length > 0 ? (
        <AdwPreferencesGroup title="Change the Rule" description={esc(rules[0]!.note ?? "Changes the table’s rules, for every row.")}>
          {rules.map(button)}
        </AdwPreferencesGroup>
      ) : null}
      {item.nothing ? <AdwPreferencesGroup description={esc(item.nothing)} /> : null}
      {item.technical ? (
        <AdwPreferencesGroup>
          <AdwActionRow useMarkup={false} title="Technical Details" activatable onActivated={onTechnical} suffix={<GtkImage iconName="go-next-symbolic" />} />
        </AdwPreferencesGroup>
      ) : null}
    </AdwPreferencesPage>
  );
}

/** For whoever looks closer: where it is in the file, and the lines as they're written. */
function TechnicalDetails({ item }: { item: ProblemItem }) {
  const t = item.technical!;
  return (
    <AdwPreferencesPage>
      <AdwPreferencesGroup>
        <AdwActionRow useMarkup={false} title="In" subtitle={t.where} subtitleSelectable activatable={false} cssClasses={["property"]} />
      </AdwPreferencesGroup>
      {item.conflict ? (
        <AdwPreferencesGroup title="Versions" description="A merge left both, between git’s conflict markers.">
          {item.conflict.versions.map((v, i) => (
            <AdwActionRow useMarkup={false} key={v.side} title={`Version ${i + 1}`} subtitle={`${v.side} · line ${v.line + 1}`} activatable={false} />
          ))}
        </AdwPreferencesGroup>
      ) : null}
      <AdwPreferencesGroup title="As Written">
        <GtkLabel
          label={t.lines.map((l) => `${String(l.n).padStart(4)}  ${l.text}`).join("\n")}
          selectable
          wrap
          xalign={0}
          cssClasses={["monospace", "card"]}
          marginTop={4}
        />
      </AdwPreferencesGroup>
    </AdwPreferencesPage>
  );
}
