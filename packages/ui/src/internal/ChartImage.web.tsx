/** A chart's shapes, as an image the browser draws. */
import { html, css } from "react-strict-dom";
import type { ChartImageProps } from "./ChartImage.types";

const styles = css.create({ size: (width: number, height: number) => ({ width, height, display: "block" }) });

export function ChartImage({ svg, width, height, label }: ChartImageProps) {
  return <html.img src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt={label} style={styles.size(width, height)} />;
}
