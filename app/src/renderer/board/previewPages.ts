// Dev-only (board-preview.html): the pages the preview's simulated screen shows under the board,
// and the line boxes an OCR would find on them, so source lines light up line by line the way
// they do in the app. Two kinds of page:
// - a fixture's faux page: its source text set on a sample document (a figure region gets a
//   drawn line chart), each line's box recorded as it is drawn;
// - one of the eval's paper crops (eval/dataset), laid on the page, its lines found by scanning
//   the picture for rows of ink.
import type { GroundingResult, Source, Spec } from "@shared/contracts";
import type { Box } from "@shared/ipc/channels";
import { findQuote } from "../state/demo";

/** A line of text on the page and where its characters are (physical px). */
export interface PageLine {
  text: string;
  box: Box;
  /** x of each character boundary (text.length + 1 entries). */
  edges: number[];
}

export interface Page {
  url: string;
  box: Box;
  lines: PageLine[];
}

const PAPER = "#fbfaf7";

function canvasOf(size: { width: number; height: number }, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(size.width * scale);
  canvas.height = Math.round(size.height * scale);
  const g = canvas.getContext("2d")!;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, canvas.width, canvas.height);
  // Faux paragraphs, so the glass has a page to frost.
  g.fillStyle = "#c9ccd2";
  for (let y = 90; y < canvas.height - 60; y += 34) g.fillRect(140, y, canvas.width - 280 - ((y * 37) % 220), 12);
  return { canvas, g };
}

/** Sets `text` at (x, y) and records its box; returns the line. */
function setLine(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): PageLine {
  g.fillText(text, x, y);
  const edges = [x];
  for (let i = 1; i <= text.length; i++) edges.push(x + g.measureText(text.slice(0, i)).width);
  return { text, box: [Math.round(x - 2), Math.round(y - size * 0.92), Math.round(edges[text.length]! + 2), Math.round(y + size * 0.3)], edges };
}

function setParagraphs(g: CanvasRenderingContext2D, text: string, box: Box, scale: number): PageLine[] {
  const [x1, y1, x2, y2] = box;
  const size = Math.round(17 * scale);
  g.fillStyle = PAPER;
  g.fillRect(x1 - 10, y1 - 10, x2 - x1 + 20, y2 - y1 + 20);
  g.fillStyle = "#1f2328";
  g.font = `${size}px Georgia, serif`;
  const lineHeight = 26 * scale;
  const lines: PageLine[] = [];
  let y = y1 + lineHeight * 0.8;
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (g.measureText(line + word).width > x2 - x1 && line.trim()) {
        lines.push(setLine(g, line.trimEnd(), x1, y, size));
        y += lineHeight;
        line = word.trimStart();
      } else line += word;
    }
    if (line.trim()) lines.push(setLine(g, line.trimEnd(), x1, y, size));
    y += lineHeight;
  }
  return lines;
}

/**
 * A line chart drawn in a figure region, consistent with the loss-curve fixture's box anchors
 * (crop px at 1x: the Transformer curve inside [90, 70, 610, 340], the LSTM's inside
 * [90, 40, 610, 250]); its labels are recorded like an OCR would find them.
 */
function drawChart(g: CanvasRenderingContext2D, region: Box, crop: [number, number], scale: number): PageLine[] {
  const [rx1, ry1, rx2, ry2] = region;
  const at = (x: number, y: number): [number, number] => [(crop[0] + x) * scale, (crop[1] + y) * scale];
  g.fillStyle = "#ffffff";
  g.fillRect(rx1 * scale, ry1 * scale, (rx2 - rx1) * scale, (ry2 - ry1) * scale);
  const lines: PageLine[] = [];
  const size = Math.round(13 * scale);
  g.font = `${size}px "Segoe UI", sans-serif`;
  g.fillStyle = "#3d4450";
  // Axes and grid.
  g.strokeStyle = "#9aa1ab";
  g.lineWidth = 1.2 * scale;
  g.beginPath();
  g.moveTo(...at(80, 30));
  g.lineTo(...at(80, 360));
  g.lineTo(...at(620, 360));
  g.stroke();
  g.strokeStyle = "#e6e8eb";
  for (const [label, y] of [["4.0", 60], ["3.0", 160], ["2.0", 260]] as const) {
    g.beginPath();
    g.moveTo(...at(80, y));
    g.lineTo(...at(620, y));
    g.stroke();
    lines.push(setLine(g, label, ...at(48, y + 5), size));
  }
  ["0", "20", "40", "60", "80", "100"].forEach((label, i) => lines.push(setLine(g, label, ...at(86 + i * 104 - 4, 382), size)));
  lines.push(setLine(g, "Validation loss", ...at(14, 20), size));
  lines.push(setLine(g, "Training steps (k)", ...at(290, 410), size));
  // The two curves (and a legend).
  const curve = (colour: string, from: number, to: number, bend: number) => {
    g.strokeStyle = colour;
    g.lineWidth = 2.6 * scale;
    g.beginPath();
    g.moveTo(...at(92, from));
    g.bezierCurveTo(...at(92 + bend, to - 10), ...at(300, to), ...at(608, to));
    g.stroke();
  };
  curve("#3b6fd8", 72, 336, 60);
  curve("#d9822b", 42, 246, 140);
  g.fillStyle = "#3b6fd8";
  g.fillRect(...at(470, 52), 18 * scale, 4 * scale);
  g.fillStyle = "#3d4450";
  lines.push(setLine(g, "Transformer", ...at(494, 60), size));
  g.fillStyle = "#d9822b";
  g.fillRect(...at(470, 74), 18 * scale, 4 * scale);
  g.fillStyle = "#3d4450";
  lines.push(setLine(g, "LSTM", ...at(494, 82), size));
  return lines;
}

/** A fixture's source set on a sample page (`scale` physical px per fixture px). */
export function fixturePage(source: Source, screen: { width: number; height: number }, scale: number): Page {
  const { canvas, g } = canvasOf(screen, scale);
  const s = (box: Box): Box => box.map((n) => Math.round(n * scale)) as Box;
  const rect = source.screen_rect as Box;
  const figures = source.regions.filter((r) => r.kind === "figure");
  let lines: PageLine[];
  if (figures.length === 0) {
    const text = source.regions.find((r) => r.lines)?.lines?.join("\n") ?? source.text;
    lines = setParagraphs(g, text, s(rect), scale);
  } else {
    g.fillStyle = PAPER;
    g.fillRect((rect[0] - 10) * scale, (rect[1] - 10) * scale, (rect[2] - rect[0] + 20) * scale, (rect[3] - rect[1] + 20) * scale);
    lines = source.regions.flatMap((r) =>
      r.kind === "figure"
        ? drawChart(g, r.box as Box, [rect[0], rect[1]], scale)
        : r.text
          ? setParagraphs(g, r.text, s(r.box as Box), scale)
          : [],
    );
  }
  return { url: canvas.toDataURL("image/png"), box: [0, 0, canvas.width, canvas.height], lines };
}

/** Finds the rows of ink in a picture (`area`, picture px; default all): one box per text line. */
export function inkLines(image: HTMLImageElement, area?: Box): Box[] {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const [ax1, ay1, ax2, ay2] = area ?? [0, 0, canvas.width, canvas.height];
  const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
  const ink = (x: number, y: number) => {
    const i = (y * canvas.width + x) * 4;
    return data[i]! + data[i + 1]! + data[i + 2]! < 3 * 150;
  };
  const rows: { y: number; x1: number; x2: number }[] = [];
  for (let y = ay1; y < ay2; y++) {
    let x1 = -1;
    let x2 = -1;
    for (let x = ax1; x < ax2; x++) {
      if (!ink(x, y)) continue;
      if (x1 < 0) x1 = x;
      x2 = x;
    }
    if (x1 >= 0) rows.push({ y, x1, x2 });
  }
  const lines: Box[] = [];
  for (const row of rows) {
    const last = lines[lines.length - 1];
    if (last && row.y - last[3] <= 3) {
      lines[lines.length - 1] = [Math.min(last[0], row.x1), last[1], Math.max(last[2], row.x2 + 1), row.y + 1];
    } else lines.push([row.x1, row.y, row.x2 + 1, row.y + 1]);
  }
  return lines.filter(([, y1, , y2]) => y2 - y1 >= 6).map(([x1, y1, x2, y2]) => [x1 - 2, y1 - 3, x2 + 2, y2 + 3]);
}

/**
 * Text lines matched to boxes found in a picture: each character placed in proportion to its
 * width in a similar face (the crops are set in a serif), stretched to the box.
 */
export function linesFromBoxes(texts: string[], boxes: Box[]): PageLine[] {
  const g = document.createElement("canvas").getContext("2d")!;
  g.font = '20px Cambria, Georgia, "Times New Roman", serif';
  return texts.slice(0, boxes.length).map((text, i) => {
    const box = boxes[i]!;
    const full = g.measureText(text).width || 1;
    const edges = Array.from({ length: text.length + 1 }, (_, k) => box[0] + ((box[2] - box[0]) * g.measureText(text.slice(0, k)).width) / full);
    return { text, box, edges };
  });
}

/**
 * Grounding with OCR line boxes: each quote anchor gets the boxes of the lines it spans, cut to
 * the quoted words (other anchors keep what `base` found).
 */
export function groundOnLines(spec: Spec, base: GroundingResult[], lines: PageLine[]): GroundingResult[] {
  const joined = lines.map((l) => l.text).join(" ");
  const starts: number[] = [];
  lines.reduce((at, line) => (starts.push(at), at + line.text.length + 1), 0);
  return base.map((result) => {
    const anchor = spec.elements.find((e) => e.id === result.element_id)?.anchor;
    if (!anchor || !("quote" in anchor) || "row" in anchor) return result;
    const range = findQuote(joined, anchor.quote);
    if (!range) return result;
    const boxes: Box[] = [];
    lines.forEach((line, i) => {
      const from = Math.max(range[0], starts[i]!) - starts[i]!;
      const to = Math.min(range[1], starts[i]! + line.text.length) - starts[i]!;
      if (to <= from) return;
      boxes.push([Math.round(line.edges[from]!) - 2, line.box[1], Math.round(line.edges[to]!) + 2, line.box[3]]);
    });
    return boxes.length > 0 ? { ...result, ok: true, boxes } : result;
  });
}

/** Loads a picture (for the eval crops, which are drawn onto the page). */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${url}`));
    image.src = url;
  });
}

/** A page with an eval crop laid on it at `origin` (physical px), `zoom` physical px per crop px. */
export function cropPage(image: HTMLImageElement, screen: { width: number; height: number }, scale: number, origin: [number, number], zoom: number): Page {
  const { canvas, g } = canvasOf(screen, scale);
  const w = image.naturalWidth * zoom;
  const h = image.naturalHeight * zoom;
  g.fillStyle = "#ffffff";
  g.fillRect(origin[0] - 12, origin[1] - 12, w + 24, h + 24);
  g.imageSmoothingQuality = "high";
  g.drawImage(image, origin[0], origin[1], w, h);
  return { url: canvas.toDataURL("image/png"), box: [0, 0, canvas.width, canvas.height], lines: [] };
}
