// The lesson on the card: the big intro under the title (the hook written on word by word, the
// analogy under it, a gradient underline sweeping in), and the compact line it settles into
// above the drawing. React renders the words once; every frame `applyLesson` sets only their
// opacity and transform from the pure lesson frame (lesson.ts).
import type { RefObject } from "react";
import type { Lesson } from "@shared/contracts";
import { lerp } from "./ease";
import { lessonTokens, type LessonFrame } from "./lesson";

export function LessonIntro({ lesson, introRef }: { lesson: Lesson; introRef: RefObject<HTMLDivElement> }) {
  return (
    <div className="tjb-intro" ref={introRef} aria-hidden>
      <p className="hook">
        {lessonTokens(lesson.hook).map((word, i) => (
          <span key={i} className="w" data-hook="">
            {word}
          </span>
        ))}
      </p>
      <div className="under" />
      {lesson.analogy?.trim() ? (
        <p className="analogy">
          {lessonTokens(lesson.analogy).map((word, i) => (
            <span key={i} className="w" data-analogy="">
              {word}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

export function LessonLine({ lesson, lineRef }: { lesson: Lesson; lineRef: RefObject<HTMLDivElement> }) {
  return (
    <div className="tjb-lesson" ref={lineRef}>
      <span className="hook">
        {lessonTokens(lesson.hook).map((word, i) => (
          <span key={i} className="w" data-hook="">
            {word}
          </span>
        ))}
      </span>
      <div className="under" />
    </div>
  );
}

/** The big intro's move into the compact line: measured once, when it starts to settle. */
export interface SettleVector {
  dx: number;
  dy: number;
  scale: number;
}

const put = (el: HTMLElement, name: string, value: string | null) => {
  if (value === null) {
    if (el.style.getPropertyValue(name)) el.style.removeProperty(name);
  } else if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};

function words(root: HTMLElement, kind: "hook" | "analogy", progress: number[], reduced: boolean): void {
  root.querySelectorAll<HTMLElement>(`[data-${kind}]`).forEach((el, i) => {
    const p = progress[i] ?? 1;
    put(el, "opacity", p >= 1 ? null : p.toFixed(3));
    put(el, "transform", reduced || p >= 1 ? null : `translateY(${((1 - p) * 7).toFixed(2)}px)`);
  });
}

/** Measures how the big hook maps onto the compact one (card px). */
export function settleVector(intro: HTMLElement, line: HTMLElement): SettleVector | null {
  // The first word of each: one line of text, so their heights are the two sizes' ratio.
  const from = intro.querySelector<HTMLElement>(".hook .w")?.getBoundingClientRect();
  const to = line.querySelector<HTMLElement>(".hook .w")?.getBoundingClientRect();
  if (!from || !to || from.width <= 0) return null;
  const scale = Math.max(0.4, Math.min(1, to.height / Math.max(1, from.height)));
  return { dx: to.left - from.left, dy: to.top - from.top, scale };
}

/** One frame of the lesson on the card. */
export function applyLesson(
  frame: LessonFrame,
  parts: { intro: HTMLElement | null; line: HTMLElement | null; drawing: HTMLElement | null },
  settle: SettleVector | null,
  reduced: boolean,
): void {
  const { intro, line, drawing } = parts;
  if (intro) {
    put(intro, "opacity", frame.big >= 1 ? null : frame.big.toFixed(3));
    put(intro, "visibility", frame.big <= 0 ? "hidden" : null);
    const move = settle && !reduced && frame.settle > 0;
    put(
      intro,
      "transform",
      move ? `translate(${(settle.dx * frame.settle).toFixed(2)}px, ${(settle.dy * frame.settle).toFixed(2)}px) scale(${lerp(1, settle.scale, frame.settle).toFixed(4)})` : null,
    );
    words(intro, "hook", frame.hook, reduced);
    words(intro, "analogy", frame.analogy, reduced);
    const under = intro.querySelector<HTMLElement>(".under");
    if (under) put(under, "transform", `scaleX(${frame.underline.toFixed(3)})`);
  }
  if (line) {
    put(line, "opacity", frame.compact >= 1 ? null : frame.compact.toFixed(3));
    // In the compact line the words are already written once the big intro has said them.
    words(line, "hook", frame.big > 0 ? frame.hook.map(() => 1) : frame.hook, reduced);
    const under = line.querySelector<HTMLElement>(".under");
    if (under) put(under, "transform", `scaleX(${(frame.big > 0 ? 1 : frame.underline).toFixed(3)})`);
  }
  if (drawing) put(drawing, "opacity", frame.drawing >= 1 ? null : frame.drawing.toFixed(3));
}
