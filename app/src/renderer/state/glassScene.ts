// What the glass shows for the current answer: the script's notes beside the selection, each
// element's source lines underlined. Pure, from panel state (the conductor adds timing later).
// Lines and words have boxes only when the text was read from the screen (OCR); copied text
// has none, so its notes point at the selection as a whole.
import type { Box } from "@shared/ipc/channels";
import { unionBox, type GlassScene } from "@shared/glass";
import type { PanelState } from "./panelState";

/** The scene for a finished script, or null when there is nothing to draw on the screen. */
export function glassSceneFor(state: Pick<PanelState, "source" | "script" | "grounding">): GlassScene | null {
  const selection = state.source?.screen_rect as Box | undefined;
  if (!selection || state.script.length === 0) return null;
  const scene: GlassScene = { selection, underlines: [], marks: [], notes: [] };
  for (const segment of state.script) {
    const grounding = state.grounding.find((g) => g.element_id === segment.element_id && g.ok);
    const boxes = (grounding?.boxes ?? []) as Box[];
    if (boxes.length > 0) scene.underlines.push({ id: segment.element_id, boxes });
    if (segment.note) {
      scene.notes.push({ id: segment.element_id, text: segment.note, anchor: unionBox(boxes) ?? selection });
    }
  }
  return scene.notes.length > 0 || scene.underlines.length > 0 ? scene : null;
}
