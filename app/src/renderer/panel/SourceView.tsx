import type { Language, Source } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";

export interface SourceViewProps {
  language: Language;
  source: Source | null;
  /** Character range of the hovered element in `source.text`. */
  range: [number, number] | null;
}

/** The text TuJie read, with the hovered element's quote marked. */
export function SourceView({ language, source, range }: SourceViewProps) {
  if (!source?.text) return <p style={{ color: tokens.color.muted }}>{t(language, "sourceEmpty")}</p>;
  const text = source.text;
  const [start, end] = range && range[0] >= 0 && range[1] <= text.length && range[0] < range[1] ? range : [0, 0];
  return (
    <pre
      style={{
        whiteSpace: "pre-wrap",
        fontFamily: tokens.font.family,
        fontSize: tokens.font.size.body,
        lineHeight: 1.6,
        margin: 0,
        color: tokens.color.ink,
      }}
    >
      {text.slice(0, start)}
      {end > start ? (
        <mark ref={(node) => node?.scrollIntoView({ block: "nearest" })} style={{ background: tokens.color.highlightFill, outline: `2px solid ${tokens.color.highlight}` }}>
          {text.slice(start, end)}
        </mark>
      ) : null}
      {text.slice(end)}
    </pre>
  );
}
