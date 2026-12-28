// A chart on GTK: the scene table-ui's shared `chart` module lays out, drawn
// with Cairo. Pointing at it says the values there in a line above it.

import * as Gtk from "@gtkx/gi/gtk";
import * as Pango from "@gtkx/gi/pango";
import { AdwStatusPage, AdwWrapBox } from "@gtkx/jsx/adw";
import { GtkBox, GtkDrawingArea, GtkEventControllerMotion, GtkLabel } from "@gtkx/jsx/gtk";
import { chartData, chartLegend, chartScene, chartColor, chartSummary, sliceAt, useDisplaySettings, type ChartScene, type ViewProps } from "@workspace.sh/table-ui/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddEntry, AddRow, type Adding } from "./AddRow.js";
import { useEmbedded, viewMargins } from "./embedded.js";
import { swatchClass, styles, useDark } from "./theme.js";

/** How tall a chart is in a document. */
const EMBEDDED_HEIGHT = 300;

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

type Cairo = Parameters<Gtk.DrawingAreaDrawFunc>[1];

function draw(cr: Cairo, scene: ChartScene, dark: boolean) {
  const ink = dark ? 1 : 0;
  const color = (name: string, alpha = 1) => {
    const [r, g, b] = rgb(chartColor(name, dark));
    cr.setSourceRgba(r, g, b, alpha);
  };
  const trace = (points: [number, number][]) => {
    cr.newPath();
    points.forEach(([x, y], i) => (i === 0 ? cr.moveTo(x, y) : cr.lineTo(x, y)));
  };
  /** What sits between touching shapes: the view's own ground. */
  const ground = () => (dark ? cr.setSourceRgba(0.114, 0.114, 0.125, 1) : cr.setSourceRgba(1, 1, 1, 1));
  for (const s of scene.shapes) {
    switch (s.kind) {
      case "rule":
        cr.setSourceRgba(ink, ink, ink, 0.1);
        cr.setLineWidth(1);
        trace([
          [s.x1, Math.round(s.y1) + 0.5],
          [s.x2, Math.round(s.y2) + 0.5],
        ]);
        cr.stroke();
        break;
      case "rect":
        color(s.color);
        cr.newPath();
        cr.arc(s.x + s.w - s.r, s.y + s.r, s.r, -Math.PI / 2, 0);
        cr.arc(s.x + s.w - s.r, s.y + s.h - s.r, s.r, 0, Math.PI / 2);
        cr.arc(s.x + s.r, s.y + s.h - s.r, s.r, Math.PI / 2, Math.PI);
        cr.arc(s.x + s.r, s.y + s.r, s.r, Math.PI, Math.PI * 1.5);
        cr.closePath();
        cr.fill();
        break;
      case "line":
        color(s.color);
        cr.setLineWidth(2);
        trace(s.points);
        cr.stroke();
        break;
      case "polygon":
        color(s.color, s.opacity);
        trace(s.points);
        cr.closePath();
        cr.fill();
        break;
      case "dot":
        ground();
        cr.newPath();
        cr.arc(s.x, s.y, s.r + 1, 0, Math.PI * 2);
        cr.fill();
        color(s.color);
        cr.newPath();
        cr.arc(s.x, s.y, s.r - 0.5, 0, Math.PI * 2);
        cr.fill();
        break;
      case "slice":
        cr.newPath();
        cr.arc(s.x, s.y, s.r, s.from, s.to);
        cr.arcNegative(s.x, s.y, s.inner, s.to, s.from);
        cr.closePath();
        color(s.color);
        cr.fillPreserve();
        ground();
        cr.setLineWidth(2);
        cr.stroke();
        break;
    }
  }
  cr.setSourceRgba(ink, ink, ink, 0.65);
  cr.selectFontFace("Adwaita Sans", 0, 0);
  cr.setFontSize(11);
  for (const t of scene.texts) {
    const size = cr.textExtents(t.text);
    const x = t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - size.width : t.x - size.width / 2;
    cr.moveTo(x, t.y + 4);
    cr.showText(t.text);
  }
}

/** The chart, and adding a row from it: an empty chart is otherwise nowhere to start from. */
export function ChartView(props: ViewProps) {
  const { view, rows, schema, allRows, onAddRow } = props;
  const embedded = useEmbedded();
  const [adding, setAdding] = useState<Adding | null>(null);
  if (!onAddRow || rows.length > 0) return <Drawing {...props} />;
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} vexpand={!embedded}>
      <Drawing {...props} />
      <GtkBox halign={Gtk.Align.CENTER} marginTop={6} marginBottom={12}>
        <AddEntry label="+ New row" onPress={() => setAdding({ title: "New Row", initial: {} })} />
      </GtkBox>
      {adding ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </GtkBox>
  );
}

function Drawing({ view, rows, schema, relatedTables }: ViewProps) {
  const display = useDisplaySettings();
  const dark = useDark();
  const embedded = useEmbedded();
  const data = useMemo(() => chartData(view, rows, schema, { relatedTables, display }), [view, rows, schema, relatedTables, display]);
  const area = useRef<Gtk.DrawingArea | null>(null);
  const scene = useRef<ChartScene | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const drawFunc = useCallback(
    (_area: Gtk.DrawingArea, cr: Cairo, width: number, height: number) => {
      scene.current = chartScene(data, width, height);
      draw(cr, scene.current, dark);
    },
    [data, dark],
  );
  useEffect(() => {
    setAt(null);
    area.current?.queueDraw();
  }, [drawFunc]);
  const point = (x: number, y: number) => {
    const s = scene.current;
    if (!s) return;
    if (data.type === "pie") {
      const slice = sliceAt(s, x, y);
      return setAt(slice < 0 ? null : slice);
    }
    const hit = s.hits.findIndex((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h);
    setAt(hit < 0 ? null : hit);
  };
  if (data.problem) {
    return embedded ? (
      <GtkLabel label={data.problem} xalign={0} wrap cssClasses={[styles.embedProblem]} {...viewMargins(embedded)} />
    ) : (
      <AdwStatusPage vexpand title="No Chart" description={data.problem} />
    );
  }
  const legend = chartLegend(data);
  const pointed = at === null ? undefined : data.type === "pie" ? undefined : scene.current?.hits[at];
  const slice = at !== null && data.type === "pie" ? legend[at] : undefined;
  const readout = pointed
    ? `${pointed.title} · ${pointed.lines.map((l) => (data.series.length === 1 ? l.value : `${l.label} ${l.value}`)).join(", ") || "Nothing"}`
    : slice
      ? `${slice.label} · ${slice.value}`
      : `${data.measure} by ${data.xTitle}`;
  return (
    <GtkBox orientation={Gtk.Orientation.VERTICAL} spacing={8} vexpand={!embedded} {...viewMargins(embedded)}>
      <GtkLabel name="chart-readout" label={readout} xalign={0} ellipsize={Pango.EllipsizeMode.END} cssClasses={pointed || slice ? [styles.chartReadout] : [styles.chartReadout, "dim-label"]} />
      <GtkDrawingArea
        name="chart"
        ref={area}
        hexpand
        vexpand={!embedded}
        heightRequest={embedded ? EMBEDDED_HEIGHT : 160}
        drawFunc={drawFunc}
        accessibleRole={Gtk.AccessibleRole.IMG}
        accessibleLabel={chartSummary(data)}
        controllers={<GtkEventControllerMotion onMotion={point} onLeave={() => setAt(null)} />}
      />
      {legend.length > 0 ? (
        <AdwWrapBox childSpacing={14} lineSpacing={4}>
          {legend.map((l, i) => (
            <GtkBox key={i} spacing={6}>
              <GtkBox valign={Gtk.Align.CENTER} cssClasses={[styles.calendarDot, swatchClass(l.color, dark)]} />
              <GtkLabel label={l.label} cssClasses={[styles.chartReadout]} />
              {l.value !== undefined ? <GtkLabel label={l.value} cssClasses={[styles.chartReadout, "dim-label"]} /> : null}
            </GtkBox>
          ))}
        </AdwWrapBox>
      ) : null}
    </GtkBox>
  );
}
