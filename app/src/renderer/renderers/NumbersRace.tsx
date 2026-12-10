// The numbers race, in the card beside a table's tour: the column being said, its formulas worked
// out for one example ("a 1,000-word sentence"), as bars that grow from zero. Big-O reads as
// symbols; "1 step vs 1,000 steps" is felt at once.
import type { Language } from "@shared/contracts";
import { raceBars } from "./numbers";

export function NumbersRace(props: {
  /** What the column measures (its callout's label). */
  title: string;
  note: string;
  vars: Readonly<Record<string, number>>;
  bars: readonly { label: string; expr: string }[];
  language: Language;
}) {
  const bars = raceBars(props.bars, props.vars, props.language);
  if (!bars) return null;
  return (
    <figure className="tjb-race" aria-label={`${props.title}: ${props.note}`}>
      <figcaption>
        <b>{props.title}</b>
        <span>{props.note}</span>
      </figcaption>
      <ol>
        {bars.map((bar, i) => (
          <li key={bar.label} style={{ ["--i" as string]: i }}>
            <span className="tjb-race-label">{bar.label}</span>
            <span className="tjb-race-track">
              <i style={{ width: `${Math.max(bar.share * 100, 0.8)}%` }} />
            </span>
            <span className="tjb-race-value">{bar.shown}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
