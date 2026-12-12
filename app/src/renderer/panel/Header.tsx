import type { Language } from "@shared/contracts";
import mark from "../assets/mark.png";
import { t } from "../i18n";
import { chrome } from "./chrome";
import { Icon } from "./icons";
import { buttonClass, buttonStyle } from "./styles";

export interface HeaderProps {
  language: Language;
  voiceOutput: boolean;
  showVoiceToggle: boolean;
  onToggleLanguage: () => void;
  onToggleVoice: () => void;
  onHide: () => void;
}

/** TuJie's mark and name; the window is frameless, so this strip is the drag handle. */
export function Brand({ size = 26 }: { size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <img src={mark} width={size} height={size} alt="" aria-hidden draggable={false} style={{ display: "block", flex: "none", objectFit: "contain" }} />
      <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: 0.2, whiteSpace: "nowrap", color: chrome.ink }}>
        图解{" "}
        <span style={{ background: chrome.grad, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>TuJie</span>
      </span>
    </span>
  );
}

/** Title bar: the window is frameless, so this strip is the drag handle. Buttons opt out of dragging. */
export function Header({ language, voiceOutput, showVoiceToggle, onToggleLanguage, onToggleVoice, onHide }: HeaderProps) {
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;
  const icon = { ...buttonStyle("icon"), ...noDrag, padding: 0, width: 30, height: 30, borderRadius: 15 };
  return (
    <header
      style={
        {
          WebkitAppRegion: "drag",
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "8px 8px 8px 12px",
          background: chrome.raised,
          userSelect: "none",
        } as React.CSSProperties
      }
    >
      <div style={{ flex: 1, minWidth: 0, display: "flex" }}>
        <Brand />
      </div>
      {showVoiceToggle ? (
        <button
          type="button"
          className={buttonClass("icon")}
          style={{ ...icon, color: voiceOutput ? chrome.ink : chrome.muted }}
          title={t(language, voiceOutput ? "mute" : "unmute")}
          aria-label={t(language, voiceOutput ? "mute" : "unmute")}
          aria-pressed={voiceOutput}
          onClick={onToggleVoice}
        >
          <Icon name={voiceOutput ? "sound" : "muted"} size={17} />
        </button>
      ) : null}
      <button
        type="button"
        className={buttonClass("plain")}
        style={{ ...buttonStyle("plain"), ...noDrag, height: 28, padding: "0 11px", borderRadius: 14, fontSize: 12.5, margin: "0 2px", borderColor: chrome.lineStrong }}
        onClick={onToggleLanguage}
      >
        <span style={{ color: chrome.muted, display: "inline-flex" }}>
          <Icon name="globe" size={14} />
        </span>
        {t(language, "language")}
      </button>
      <button type="button" className={buttonClass("icon")} style={icon} title={t(language, "hide")} aria-label={t(language, "hide")} onClick={onHide}>
        <Icon name="close" size={16} />
      </button>
      {/* The rim: the mark's gradient as a hairline under the bar. */}
      <span aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2, background: chrome.rim, opacity: 0.85 }} />
    </header>
  );
}
