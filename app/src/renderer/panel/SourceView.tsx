import type { Language, Source } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { chrome } from "./chrome";

export interface SourceViewProps {
  language: Language;
  source: Source | null;
  /** Character range of the hovered element in `source.text`. */
  range: [number, number] | null;
}

/** The text TuJie read, with the hovered element's quote marked. */
export function SourceView({ language, source, range }: SourceViewProps) {
  if (!source?.text) return <p style={{ color: chrome.muted }}>{t(language, "sourceEmpty")}</p>;
  const text = source.text;
  const [start, end] = range && range[0] >= 0 && range[1] <= text.length && range[0] < range[1] ? range : [0, 0];
  return (
    <pre
      style={{
        whiteSpace: "pre-wrap",
        fontFamily: chrome.font,
        fontSize: 13.5,
        lineHeight: 1.7,
        margin: 0,
        padding: "12px 14px",
        borderRadius: 12,
        background: chrome.wash,
        border: `1px solid ${chrome.line}`,
        color: chrome.ink,
      }}
    >
      {text.slice(0, start)}
      {end > start ? (
        <mark ref={(node) => node?.scrollIntoView({ block: "nearest" })} style={{ background: "rgba(255, 196, 0, 0.28)", color: "#fff6d6", borderRadius: 3, outline: `2px solid ${tokens.color.highlight}` }}>
          {text.slice(start, end)}
        </mark>
      ) : null}
      {text.slice(end)}
    </pre>
  );
}
