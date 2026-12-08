// Selection overlay: the frozen screenshot, dimmed, with a box the user drags. Esc or right-click cancels.
import { isUsableSelection, rectFromDrag } from "@shared/geometry";
import type { OverlayInit, OverlayRect } from "@shared/ipc/channels";
import { color } from "@renderer/theme/tokens";

const HINTS = {
  zh: "拖动选择要讲解的区域 · Esc 取消",
  en: "Drag to select what to explain · Esc to cancel",
} as const;

const canvas = document.getElementById("screen") as HTMLCanvasElement;
const hint = document.getElementById("hint") as HTMLDivElement;
const ctx = canvas.getContext("2d")!;
const image = new Image();
let start: { x: number; y: number } | null = null;
let current: OverlayRect | null = null;
let finished = false;

Object.assign(document.body.style, { margin: "0", overflow: "hidden", cursor: "crosshair", userSelect: "none" });
Object.assign(canvas.style, { display: "block", width: "100vw", height: "100vh" });
Object.assign(hint.style, {
  position: "fixed",
  top: "24px",
  left: "50%",
  transform: "translateX(-50%)",
  padding: "8px 16px",
  borderRadius: "8px",
  background: "rgba(0,0,0,0.75)",
  color: "#fff",
  font: "14px system-ui, 'Microsoft YaHei', sans-serif",
  pointerEvents: "none",
});

function finish(rect: OverlayRect | null): void {
  if (finished) return;
  finished = true;
  window.tujieOverlay.done(rect);
}

function draw(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(0, 0, w, h);
  if (!current) return;
  const { x, y, width, height } = current;
  // Show the selected area undimmed.
  ctx.drawImage(image, (x / w) * image.width, (y / h) * image.height, (width / w) * image.width, (height / h) * image.height, x, y, width, height);
  ctx.strokeStyle = color.accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, width - 2, height - 2);
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

window.tujieOverlay.onInit((init: OverlayInit) => {
  hint.textContent = HINTS[init.language];
  image.onload = resize;
  image.src = init.screenshotDataUrl;
});

window.addEventListener("resize", resize);
window.addEventListener("keydown", (event) => event.key === "Escape" && finish(null));
window.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  finish(null);
});
window.addEventListener("mousedown", (event) => {
  if (event.button !== 0) return;
  start = { x: event.clientX, y: event.clientY };
  current = rectFromDrag(start.x, start.y, start.x, start.y);
  hint.style.display = "none";
});
window.addEventListener("mousemove", (event) => {
  if (!start) return;
  current = rectFromDrag(start.x, start.y, event.clientX, event.clientY);
  draw();
});
window.addEventListener("mouseup", (event) => {
  if (!start || event.button !== 0) return;
  const rect = rectFromDrag(start.x, start.y, event.clientX, event.clientY);
  start = null;
  if (isUsableSelection(rect)) finish(rect);
  else {
    // A click without a drag: let the user try again.
    current = null;
    hint.style.display = "block";
    draw();
  }
});
