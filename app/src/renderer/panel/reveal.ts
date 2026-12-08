// The diagram's reveal, as a scoped style sheet: every renderer tags its elements with
// `data-element-id`, so one rule set works for all visual types without touching them.
import { tokens } from "../theme/tokens";
import type { Reveal } from "../state/conductor";

export const REVEAL_SCOPE = "tj-reveal";

const attr = (id: string) => `.${REVEAL_SCOPE} [data-element-id=${JSON.stringify(id)}]`;

/** CSS for `reveal`: unreached elements faint, the current one gently pulsing. */
export function revealCss(reveal: Reveal | null): string {
  const base = `.${REVEAL_SCOPE} [data-element-id]{transition:opacity 450ms ease, filter 450ms ease;}`;
  if (!reveal) return base;
  const rules = [base];
  if (reveal.hidden.length > 0) {
    rules.push(`${reveal.hidden.map(attr).join(",")}{opacity:0.12;filter:blur(1.5px);}`);
  }
  if (reveal.current) {
    rules.push(
      `@keyframes tj-pulse{0%,100%{filter:drop-shadow(0 0 0 transparent);}50%{filter:drop-shadow(0 0 6px ${tokens.color.highlight});}}`,
      `${attr(reveal.current)}{animation:tj-pulse 1.6s ease-in-out infinite;}`,
    );
  }
  return rules.join("\n");
}
