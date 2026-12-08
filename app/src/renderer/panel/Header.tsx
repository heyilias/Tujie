import type { Language } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { buttonStyle } from "./styles";

export interface HeaderProps {
  language: Language;
  voiceOutput: boolean;
  showVoiceToggle: boolean;
  onToggleLanguage: () => void;
  onToggleVoice: () => void;
  onHide: () => void;
}

/** Title bar: the window is frameless, so this strip is the drag handle. Buttons opt out of dragging. */
export function Header({ language, voiceOutput, showVoiceToggle, onToggleLanguage, onToggleVoice, onHide }: HeaderProps) {
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;
  return (
    <header
      style={
        {
          WebkitAppRegion: "drag",
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "6px 8px 6px 14px",
          borderBottom: `1px solid ${tokens.color.line}`,
          background: tokens.color.subtle,
          userSelect: "none",
        } as React.CSSProperties
      }
    >
      <strong style={{ flex: 1, fontSize: tokens.font.size.body }}>图解 TuJie</strong>
      {showVoiceToggle ? (
        <button
          type="button"
          style={{ ...buttonStyle("icon", voiceOutput), ...noDrag }}
          title={t(language, voiceOutput ? "mute" : "unmute")}
          aria-pressed={voiceOutput}
          onClick={onToggleVoice}
        >
          {voiceOutput ? "🔊" : "🔇"}
        </button>
      ) : null}
      <button type="button" style={{ ...buttonStyle("icon"), ...noDrag }} onClick={onToggleLanguage}>
        {t(language, "language")}
      </button>
      <button type="button" style={{ ...buttonStyle("icon"), ...noDrag }} title={t(language, "hide")} onClick={onHide}>
        ✕
      </button>
    </header>
  );
}
