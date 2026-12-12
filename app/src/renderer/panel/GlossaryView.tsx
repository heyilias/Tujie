import type { GlossaryEntry, Language } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { chrome } from "./chrome";
import { Icon } from "./icons";
import { buttonClass, buttonStyle } from "./styles";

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
  if (entries.length === 0) return <p style={{ color: chrome.muted }}>{t(language, "glossaryEmpty")}</p>;
  return (
    <div>
      <table
        style={{
          borderCollapse: "separate",
          borderSpacing: 0,
          width: "100%",
          fontSize: 13.5,
          background: chrome.wash,
          border: `1px solid ${chrome.line}`,
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.en}|${entry.zh}`}>
              <td style={{ padding: "7px 12px", borderBottom: `1px solid ${chrome.line}`, color: chrome.accent, fontWeight: 600 }}>{entry.en}</td>
              <td style={{ padding: "7px 12px", borderBottom: `1px solid ${chrome.line}` }}>{entry.zh}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: "flex", alignItems: "center", gap: tokens.space.s, marginTop: tokens.space.m }}>
        <button type="button" className={buttonClass("plain")} style={buttonStyle("plain")} onClick={onExport}>
          <Icon name="download" size={14} />
          {t(language, "exportGlossary")}
        </button>
        {exportStatus ? (
          <span role="status" style={{ color: chrome.muted, fontSize: 12, wordBreak: "break-all" }}>
            {exportStatus}
          </span>
        ) : null}
      </div>
    </div>
  );
}
