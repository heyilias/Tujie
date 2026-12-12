// The motion of each spoken line in the panel's drawing too: the same beats (beats.ts), frames
// (motionAt.ts) and layer (layer.ts) as the board, over the panel's copy of the drawing. The
// panel's own reveal (unreached parts held back) stays as it is; this only adds the halos, the
// comets, the callouts... of the line being said, on the voice's playhead (or, without a voice,
// on a steady clock from the moment the drawing arrives).
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import type { BoardClip } from "@shared/board";
import type { Lesson, ScriptSegment, Spec } from "@shared/contracts";
import { planBoard } from "../board/timeline";
import { planMotion, specEdges, type MotionPlan } from "./beats";
import { MotionLayer } from "./layer";
import { frameAt } from "./motionAt";

/** The overlay's look (the board has the same rules in its theme). */
export const PANEL_MOTION_CSS = `
.tjm-pbox { position:absolute; inset:0; pointer-events:none; z-index:2; }
.tjm-pbox > svg { position:absolute; inset:0; overflow:visible; }
.tjm-pbox .tjm-halo { filter: drop-shadow(0 0 5px rgba(124, 92, 255, 0.8)) drop-shadow(0 0 13px rgba(59, 158, 255, 0.35)); }
.tjm-pbox .tjm-comet-glow { filter: blur(3px); }
.tjm-pbox .tjm-comet { filter: drop-shadow(0 0 4px rgba(224, 64, 200, 0.85)); }
.tjm-pbox .tjm-head { filter: drop-shadow(0 0 4px #ffffff) drop-shadow(0 0 9px rgba(224, 64, 200, 0.95)); }
.tjm-pbox .tjm-dot { filter: drop-shadow(0 0 6px rgba(224, 64, 200, 0.9)); }
.tjm-pbox .tjm-trace path { filter: drop-shadow(0 0 4px rgba(124, 92, 255, 0.8)); }
.tjm-pbox .tjm-callout rect, .tjm-pbox .tjm-compare rect { filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.35)); }
.tjm-pbox .tjm-ghost rect { filter: drop-shadow(0 0 8px rgba(124, 92, 255, 0.7)); }
.tjm-lit { color:var(--chip-mark) !important; text-shadow: 0 0 10px var(--chip-mark); transform-origin: 50% 70%; }
`;

export interface PanelMotionProps {
  spec: Spec;
  script: ScriptSegment[];
  narration: Pick<BoardClip, "elementId" | "durationMs" | "part">[];
  lesson: Lesson | null;
  /** The voice conducts this answer (its beats follow `voiceMs`). */
  voiced: boolean;
  /** The voice's playhead (ms into the narration), or null while it is not playing. */
  voiceMs: () => number | null;
  reducedMotion: boolean;
  children: ReactNode;
}

/** Wraps the panel's drawing; the overlay lies over it and plays the line being said. */
export function PanelMotion(props: PanelMotionProps) {
  const { spec, script, narration, voiced, lesson, reducedMotion } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const layerRef = useRef<MotionLayer | null>(null);
  const plan = useMemo<MotionPlan>(() => {
    const board = planBoard({ spec, script, narration, voiced });
    return planMotion({
      script,
      narration,
      steady: board.steady,
      voiced,
      lesson,
      known: new Set(spec.elements.map((e) => e.id)),
      type: spec.type,
      edges: specEdges(spec.body),
      // The panel shows no big intro: its lesson is in the card text.
      heard: true,
    });
  }, [spec, script, narration, voiced, lesson]);
  const planRef = useRef(plan);
  planRef.current = plan;
  const voiceRef = useRef(props.voiceMs);
  voiceRef.current = props.voiceMs;
  const voicedRef = useRef(voiced);
  voicedRef.current = voiced;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const box = boxRef.current;
    const svg = svgRef.current;
    if (!root || !box || !svg) return;
    const layer = new MotionLayer(root, box, svg, { fontSize: 13 });
    layerRef.current = layer;
    const resized = new ResizeObserver(() => layer.measure());
    resized.observe(box);
    return () => {
      resized.disconnect();
      layer.destroy();
      if (layerRef.current === layer) layerRef.current = null;
    };
  }, [spec]);

  useEffect(() => {
    const born = performance.now();
    let frame = 0;
    const loop = () => {
      const m = planRef.current;
      const voice = voiceRef.current();
      const clock = voicedRef.current ? (m.voice && voice !== null ? { beats: m.voice, ms: voice } : null) : { beats: m.steady, ms: performance.now() - born };
      layerRef.current?.apply(clock ? frameAt(clock.beats, clock.ms, reducedRef.current) : null);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [spec]);

  return (
    <div style={{ position: "relative" }}>
      <style>{PANEL_MOTION_CSS}</style>
      <div ref={rootRef}>{props.children}</div>
      <div ref={boxRef} className="tjm-pbox" aria-hidden>
        <svg ref={svgRef} width="100%" height="100%" />
      </div>
    </div>
  );
}
