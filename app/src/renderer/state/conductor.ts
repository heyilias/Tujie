// The conductor's rule: one clock (the narration's playhead) decides what the glass shows.
// - An element's source lines are underlined when the voice reaches it (its read clip starts).
// - While its source words are read aloud, each spoken word lights up its words on screen; the
//   word being spoken is darker, the ones already read stay lit until the element is done.
// - Its note is written when the explanation (its say clip) starts.
// - Elements already explained keep their underline and note; the next ones are not drawn yet.
// Pure, so every moment of a narration can be tested.
import type { Box } from "@shared/ipc/channels";
import type { GlassMark, GlassScene } from "@shared/glass";
import { glassSceneFor } from "./glassScene";
import type { NarrationClip, PanelState } from "./panelState";

/** Where the narration is: which clip (in arrival order) and how far into it. */
export interface Playhead {
  clip: number;
  ms: number;
}

type SceneState = Pick<PanelState, "source" | "script" | "grounding" | "narration">;

/** The glass at `head`. Without a playhead (no voice) everything is shown at once. */
export function glassSceneAt(state: SceneState, head: Playhead | null): GlassScene | null {
  const full = glassSceneFor(state);
  if (!full || head === null) return full;
  const clips = state.narration.slice(0, head.clip + 1);
  if (clips.length === 0) return { ...full, underlines: [], notes: [], marks: [] };

  const reached = new Set(clips.map((c) => c.elementId));
  // A note is written when its explanation starts; narration without a script has no "say"
  // clips, so there the note comes with the element's first clip.
  const explained = new Set(clips.filter((c) => c.part !== "read").map((c) => c.elementId));
  const current = clips[clips.length - 1]!;
  return {
    selection: full.selection,
    underlines: full.underlines.filter((u) => reached.has(u.id)),
    notes: full.notes
      .filter((n) => explained.has(n.id))
      .map((n) => ({ ...n, active: n.id === current.elementId })),
    marks: current.part === "read" ? marksAt(state, current, head.ms) : [],
  };
}

/** The words lit up `ms` into a read clip: all spoken so far, the last one marked current. */
export function marksAt(state: Pick<PanelState, "script">, clip: NarrationClip, ms: number): GlassMark[] {
  const words = state.script.find((s) => s.element_id === clip.elementId)?.words ?? [];
  const spoken = clip.marks.filter((m) => m.ms <= ms);
  const marks: GlassMark[] = [];
  spoken.forEach((mark, index) => {
    const now = index === spoken.length - 1;
    for (const i of mark.words ?? []) {
      const word = words[i];
      if (word) marks.push({ box: word.box as Box, current: now });
    }
  });
  return marks;
}

/** A short key for a scene: the glass is redrawn only when it changes. */
export function sceneKey(scene: GlassScene | null): string {
  if (!scene) return "none";
  const current = scene.marks.filter((m) => m.current).map((m) => m.box.join(","));
  return [
    scene.underlines.map((u) => u.id).join(","),
    scene.notes.map((n) => `${n.id}${n.active === false ? "-" : ""}`).join(","),
    scene.marks.length,
    current.join(";"),
  ].join("|");
}

/**
 * What the diagram in the panel shows at `head`: the elements the voice has not reached yet are
 * held back, the one being explained is marked current. Elements the narration never speaks
 * about (no script segment) are always shown. `null` means show the whole diagram as it is.
 */
export interface Reveal {
  hidden: string[];
  current: string | null;
}

export function revealAt(state: Pick<PanelState, "script" | "narration">, head: Playhead | null): Reveal | null {
  if (head === null) return null;
  const spoken = new Set(state.script.map((s) => s.element_id));
  for (const clip of state.narration) spoken.add(clip.elementId);
  const reached = new Set(state.narration.slice(0, head.clip + 1).map((c) => c.elementId));
  const current = head.clip >= 0 ? (state.narration[head.clip]?.elementId ?? null) : null;
  return { hidden: [...spoken].filter((id) => !reached.has(id)), current };
}

/** A short key for a reveal: the panel re-renders only when it changes. */
export function revealKey(reveal: Reveal | null): string {
  return reveal ? `${reveal.hidden.join(",")}|${reveal.current ?? ""}` : "all";
}
