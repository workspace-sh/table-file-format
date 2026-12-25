// A chart on the web, iOS, Android and macOS: the shapes of the scene chart.ts
// lays out, as one SVG, under its words and the places to point at or touch.

import { useContext, useMemo, useState } from "react";
import { html, css } from "react-strict-dom";
import { AddRow, type Adding } from "./AddRow";
import { chartData, chartLegend, chartScene, chartSummary, chartSvg } from "./chart";
import { chartColor } from "./display";
import { useDisplaySettings } from "./DisplaySettings";
import { ChartImage } from "./internal/ChartImage";
import { PLATFORM_OS } from "./internal/platformOS";
import { useContainerWidth } from "./internal/useContainerWidth";
import { useDark } from "./internal/useDark";
import { OptionsInBar, useAskedFromBar } from "./viewMemory";
import type { ViewProps } from "./viewProps";

const LINE = 16;
const TEXT_WIDTH = 120;

const styles = css.create({
  chart: { display: "flex", flexDirection: "column", width: "100%", gap: 8, paddingBlock: 8 },
  plot: (height: number) => ({ position: "relative", width: "100%", height }),
  readout: { fontSize: 13, lineHeight: 1.4, color: { default: "#1c1c1e", "@media (prefers-color-scheme: dark)": "#f5f5f7" } },
  // Two lines kept for it, so what is said of a column never moves the chart.
  said: { minHeight: 37, lineClamp: 2, overflow: "hidden" },
  quiet: { color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
  text: (left: number, top: number, textAlign: "start" | "center" | "end") => ({
    position: "absolute",
    left,
    top,
    width: 120,
    height: 16,
    textAlign,
    fontSize: 11,
    lineHeight: 1.45,
    whiteSpace: "nowrap",
    pointerEvents: "none",
    color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" },
  }),
  hit: (left: number, top: number, width: number, height: number) => ({
    position: "absolute",
    left,
    top,
    width,
    height,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
  }),
  legend: { display: "flex", flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4 },
  entry: { display: "flex", flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: (backgroundColor: string) => ({ width: 8, height: 8, borderRadius: 4, backgroundColor }),
  addEntry: {
    minHeight: 44,
    fontWeight: "500",
    alignSelf: "stretch",
    paddingInline: 12,
    borderRadius: 8,
    borderWidth: 0,
    backgroundColor: { default: "transparent", ":hover": "rgba(128, 128, 128, 0.12)" },
    color: { default: "#007aff", "@media (prefers-color-scheme: dark)": "#0a84ff" },
    fontSize: 15,
    textAlign: "start",
    cursor: "pointer",
  },
  problem: { padding: 24, fontSize: 13, textAlign: "center", color: { default: "#6e6e73", "@media (prefers-color-scheme: dark)": "#a1a1a8" } },
});

/** The chart, and adding a row from it: an empty chart is otherwise nowhere to start from. */
export function ChartView(props: ViewProps) {
  const { view, rows, schema, allRows, onAddRow } = props;
  const [adding, setAdding] = useState<Adding | null>(null);
  const add = () => setAdding({ title: "New Row", initial: {} });
  const inBar = useContext(OptionsInBar) !== null;
  useAskedFromBar("add", add);
  return (
    <>
      <Drawing {...props} />
      {onAddRow && !inBar && rows.length === 0 ? (
        <html.button style={styles.addEntry} onClick={add}>
          + New row
        </html.button>
      ) : null}
      {adding && onAddRow ? <AddRow adding={adding} view={view} schema={schema} rows={allRows ?? rows} onAddRow={onAddRow} onClose={() => setAdding(null)} /> : null}
    </>
  );
}

function Drawing({ view, rows, schema, relatedTables }: ViewProps) {
  const display = useDisplaySettings();
  const dark = useDark();
  const { measureProps, width } = useContainerWidth();
  const data = useMemo(() => chartData(view, rows, schema, { relatedTables, display }), [view, rows, schema, relatedTables, display]);
  const height = data.type === "pie" ? Math.min(320, Math.max(200, width * 0.7)) : Math.min(420, Math.max(220, width * 0.5));
  const scene = useMemo(() => chartScene(data, width, height), [data, width, height]);
  // What is pointed at holds for the data it was pointed at in: another view,
  // a filter or an edit that changes what the chart shows lets it go.
  const [pointedAt, setPointedAt] = useState<{ data: typeof data; i: number } | null>(null);
  const at = pointedAt !== null && pointedAt.data === data ? pointedAt.i : null;
  const setAt = (i: number | null) => setPointedAt(i === null ? null : { data, i });
  const colorOf = (name: string) => chartColor(name, dark);
  if (data.problem) return <html.div style={styles.problem}>{data.problem}</html.div>;
  const pointed = at === null ? undefined : scene.hits[at];
  const said = (hit: (typeof scene.hits)[number]) => `${hit.title} · ${hit.lines.map((l) => (data.series.length === 1 ? l.value : `${l.label} ${l.value}`)).join(", ") || "Nothing"}`;
  const legend = chartLegend(data);
  return (
    <html.div style={styles.chart}>
      <html.span style={[styles.readout, styles.said, !pointed && styles.quiet]}>{pointed ? said(pointed) : `${data.measure} by ${data.xTitle}`}</html.span>
      <html.div {...measureProps} style={styles.plot(height)}>
        {width > 0 ? (
          <ChartImage
            svg={chartSvg(scene, colorOf, dark ? "#38383d" : "#e5e5ea", dark ? (PLATFORM_OS === "ios" ? "#000000" : "#1c1c1e") : "#ffffff")}
            width={width}
            height={height}
            label={chartSummary(data)}
          />
        ) : null}
        {scene.texts.map((t, i) => (
          <html.span
            key={`t${i}`}
            aria-hidden={true}
            style={styles.text(t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - TEXT_WIDTH : t.x - TEXT_WIDTH / 2, t.y - LINE / 2, t.anchor === "middle" ? "center" : t.anchor)}
          >
            {t.text}
          </html.span>
        ))}
        {scene.hits.map((h, i) => (
          <html.button key={`h${i}`} aria-label={said(h)} onClick={() => setAt(i)} onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)} style={styles.hit(h.x, h.y, h.w, h.h)} />
        ))}
      </html.div>
      {legend.length > 0 ? (
        <html.div style={styles.legend}>
          {legend.map((l, i) => (
            <html.div key={i} style={styles.entry}>
              <html.div style={styles.swatch(colorOf(l.color))} />
              <html.span style={styles.readout}>{l.label}</html.span>
              {l.value !== undefined ? <html.span style={[styles.readout, styles.quiet]}>{l.value}</html.span> : null}
            </html.div>
          ))}
        </html.div>
      ) : null}
    </html.div>
  );
}
