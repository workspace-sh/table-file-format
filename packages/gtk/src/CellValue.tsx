// A cell's value as GTK widgets. What it shows is decided by table-ui's
// shared `describeCell`, exactly as the web views decide it; only the
// drawing is here.

import * as Gtk from "@gtkx/gi/gtk";
import * as Pango from "@gtkx/gi/pango";
import { GtkBox, GtkButton, GtkLabel, GtkScrolledWindow } from "@gtkx/jsx/gtk";
import { useState, type ReactNode } from "react";
import * as Adw from "@gtkx/gi/adw";
import { AdwAlertDialog } from "@gtkx/jsx/adw";
import type { Field, ParsedTable } from "@workspace.sh/table-core";
import { ASK_BEFORE_OPENING, describeCell, linkOpening, useDisplaySettings, type RelationLink, EMPTY_TEXT } from "@workspace.sh/table-ui/shared";
import { AttachmentImage } from "./AttachmentImage.js";
import { ErrorMark } from "./ErrorMark.js";
import { pillClass, styles, useDark } from "./theme.js";

export interface CellValueProps {
  field: Field | undefined;
  value: unknown;
  relatedTables?: Record<string, ParsedTable>;
  onOpenRelation?: (address: string) => void;
  /** In a grid: the lines of text the row has room for; the rest is clipped. */
  lines?: number;
  /** Start, centre or end, as the field aligns (`effectiveAlign`). */
  xalign?: number;
  /** In a formula's panel: a failed formula says its code too, in Excel style (#685). */
  inPanel?: boolean;
}

/** A long choice ends in "…" at its cell's edge. Beside others it keeps this many characters, and what's past the edge is clipped. */
const PILL_KEEPS = 8;

/** Markup-safe text: GTK parses `&`, `<` and `>` in a markup label. */
function escapeMarkup(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * A label that never asks for more width than its cell has.
 *
 * `maxWidthChars` of 1 makes an ellipsizing label's natural width a single
 * character, so a long value can't widen its column: the cell's own width
 * decides, and the text ends in "…" there, as it does on the web.
 */
function CellText({ text, lines, xalign = 0, cssClasses }: { text: string; lines?: number; xalign?: number; cssClasses?: string[] }) {
  const wraps = lines !== undefined && lines > 1;
  return (
    <GtkLabel
      label={text}
      xalign={xalign}
      hexpand
      ellipsize={Pango.EllipsizeMode.END}
      maxWidthChars={1}
      wrap={wraps}
      wrapMode={Pango.WrapMode.WORD_CHAR}
      lines={wraps ? lines : -1}
      cssClasses={cssClasses}
      tooltipText={text.length > 24 ? text : undefined}
    />
  );
}

/**
 * Content with a natural width of its own, clipped at the cell's edge: in a
 * scroller that never scrolls, whose external policy gives it no natural
 * width, so a row of pills can't widen its column.
 */
function Clipped({ children }: { children: ReactNode }) {
  return (
    <GtkScrolledWindow
      hexpand
      hscrollbarPolicy={Gtk.PolicyType.EXTERNAL}
      vscrollbarPolicy={Gtk.PolicyType.NEVER}
      propagateNaturalHeight
      valign={Gtk.Align.CENTER}
    >
      {children}
    </GtkScrolledWindow>
  );
}

function RelationValue({ link, onOpenRelation }: { link: RelationLink; onOpenRelation?: (address: string) => void }) {
  if (link.label === null) {
    // Dangling: no related table loaded, or the row isn't in it. Shown,
    // not hidden, so a broken link is seen.
    return (
      <GtkLabel
        label={link.id}
        cssClasses={[styles.relationBroken]}
        tooltipText={`Dangling: ${link.address}`}
        ellipsize={Pango.EllipsizeMode.END}
        maxWidthChars={1}
      />
    );
  }
  // Nowhere to follow it to: the row's name, as the link would show it.
  if (!onOpenRelation) return <GtkLabel label={link.label} ellipsize={Pango.EllipsizeMode.END} />;
  return (
    <GtkButton
      cssClasses={["flat", styles.relationLink]}
      tooltipText={link.address}
      onClicked={() => onOpenRelation(link.address)}
    >
      {/* Its own width, shrinking to "…" only where the cell is narrower: the cell's Clipped keeps it from widening the column. */}
      <GtkLabel label={link.label} ellipsize={Pango.EllipsizeMode.END} />
    </GtkButton>
  );
}

/** A link to another app: shown as a link, and opened only once the reader has seen where it goes and said so. */
function AskFirstLink({ href, text, xalign }: { href: string; text: string; xalign: number }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <GtkLabel
        label={`<a href="${escapeMarkup(href)}">${escapeMarkup(text)}</a>`}
        useMarkup
        xalign={xalign}
        hexpand
        ellipsize={Pango.EllipsizeMode.END}
        maxWidthChars={1}
        tooltipText={href.trim()}
        onActivateLink={() => {
          setAsking(true);
          return true;
        }}
      />
      {asking ? (
        <AdwAlertDialog
          heading={ASK_BEFORE_OPENING.title}
          body={href.trim()}
          closeResponse="cancel"
          defaultResponse="cancel"
          responses={[
            { id: "cancel", label: ASK_BEFORE_OPENING.cancel },
            { id: "open", label: ASK_BEFORE_OPENING.open, appearance: Adw.ResponseAppearance.SUGGESTED },
          ]}
          onResponse={(response: string) => {
            setAsking(false);
            if (response === "open") void Gtk.UriLauncher.new(href.trim()).launch(null).catch(() => undefined);
          }}
        />
      ) : null}
    </>
  );
}

export function CellValue({ field, value, relatedTables, onOpenRelation, lines, xalign = 0, inPanel }: CellValueProps) {
  const display = useDisplaySettings();
  const dark = useDark();
  const shown = describeCell(field, value, display, relatedTables);
  switch (shown.kind) {
    case "relations":
      if (shown.links.length === 1) {
        return (
          <Clipped>
            <GtkBox halign={Gtk.Align.START}>
              <RelationValue link={shown.links[0]!} onOpenRelation={onOpenRelation} />
            </GtkBox>
          </Clipped>
        );
      }
      return (
        <Clipped>
          <GtkBox spacing={4}>
            {shown.links.map((link) => (
              <RelationValue key={link.id} link={link} onOpenRelation={onOpenRelation} />
            ))}
          </GtkBox>
        </Clipped>
      );
    case "error":
      // Its kind's mark and what's wrong; hovering says why, and where the fix is (#685).
      return (
        <Clipped>
          <GtkBox spacing={4} halign={xalign === 1 ? Gtk.Align.END : xalign === 0.5 ? Gtk.Align.CENTER : Gtk.Align.START} tooltipText={shown.explanation}>
            <ErrorMark group={shown.group} cssClasses={[styles.formulaError]} />
            <GtkLabel label={inPanel ? shown.withCode : shown.text} cssClasses={[styles.formulaError]} />
          </GtkBox>
        </Clipped>
      );
    case "pills":
      return (
        <Clipped>
          <GtkBox spacing={4} halign={Gtk.Align.START}>
            {shown.pills.map((pill, i) => (
              <GtkLabel
                key={`${i}\u0000${String(pill.value)}`}
                label={pill.label}
                cssClasses={[styles.pill, pillClass(pill.color, dark)]}
                {...(pill.label.length > PILL_KEEPS
                  ? { ellipsize: Pango.EllipsizeMode.END, widthChars: shown.pills.length > 1 ? PILL_KEEPS : -1, tooltipText: pill.label }
                  : {})}
              />
            ))}
          </GtkBox>
        </Clipped>
      );
    case "attachment":
      // The picture beside its name, when it's an image the app can find.
      return (
        <GtkBox spacing={6} hexpand>
          <AttachmentImage fileName={shown.fileName} width={24} height={24} />
          <CellText text={shown.fileName} xalign={xalign} />
        </GtkBox>
      );
    case "link":
      // Addresses that open at once are markup links, opened by the desktop's handler (the browser for a URL,
      // the mail app for mailto:, a dialler for tel:). One that leaves for another app asks first, with the
      // whole address (linkOpening's "ask"); a script is never a link.
      if (linkOpening(shown.href) === "ask") return <AskFirstLink href={shown.href} text={shown.text} xalign={xalign} />;
      if (linkOpening(shown.href) !== "open") return <CellText text={shown.text} lines={lines} xalign={xalign} />;
      return (
        <GtkLabel
          label={`<a href="${escapeMarkup(shown.href)}">${escapeMarkup(shown.text)}</a>`}
          useMarkup
          xalign={xalign}
          hexpand
          ellipsize={Pango.EllipsizeMode.END}
          maxWidthChars={1}
        />
      );
    case "text":
      return (
        <CellText
          text={shown.text}
          // A number or date is one token: it ends in "…" on one line
          // rather than wrapping to a fragment the row clips away.
          lines={shown.oneToken ? 1 : lines}
          xalign={xalign}
          cssClasses={[...(shown.text === EMPTY_TEXT ? [styles.empty] : []), ...(shown.oneToken ? [styles.tabular] : [])]}
        />
      );
  }
}
