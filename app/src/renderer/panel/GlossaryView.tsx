import type { GlossaryEntry, Language } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { buttonStyle } from "./styles";

export interface GlossaryViewProps {
  language: Language;
  entries: GlossaryEntry[];
  /** Save the terms as Markdown notes. */
  onExport: () => void;
  /** Result of the last export, shown under the button. */
  exportStatus: string | null;
}

/** Terms collected for this document (English ↔ 中文). */
export function GlossaryView({ language, entries, onExport, exportStatus }: GlossaryViewProps) {
  if (entries.length === 0) return <p style={{ color: tokens.color.muted }}>{t(language, "glossaryEmpty")}</p>;
  return (
    <div>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: tokens.font.size.body }}>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.en}|${entry.zh}`} style={{ borderBottom: `1px solid ${tokens.color.line}` }}>
              <td style={{ padding: "4px 8px" }}>{entry.en}</td>
              <td style={{ padding: "4px 8px" }}>{entry.zh}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: "flex", alignItems: "center", gap: tokens.space.s, marginTop: tokens.space.m }}>
        <button type="button" style={buttonStyle("plain")} onClick={onExport}>
          {t(language, "exportGlossary")}
        </button>
        {exportStatus ? (
          <span role="status" style={{ color: tokens.color.muted, fontSize: tokens.font.size.small, wordBreak: "break-all" }}>
            {exportStatus}
          </span>
        ) : null}
      </div>
    </div>
  );
}
