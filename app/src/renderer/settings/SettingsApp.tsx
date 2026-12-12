// The Settings window (the pill's gear, or the tray): a sidebar and the settings, with its own
// dark title bar. Ported from Med-Almdn's Home window; TuJie saves no explanations, so it has
// no History section.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Settings, UiLanguage } from "@shared/ipc/channels";
import { Logo } from "../board/Logo";
import { t } from "../i18n";
import { SettingsView } from "./SettingsView";
import { ui } from "./ui";

export function SettingsApp() {
  const bridge = window.tujieSettings;
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    void bridge.getSettings().then(setSettings);
    return bridge.onSettingsChanged(setSettings);
  }, [bridge]);

  if (!settings) return null;
  // English until the user has picked a language (main's DEFAULT_LANGUAGE).
  const lang: UiLanguage = settings.language ?? "en";

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: ui.bg }}>
      <TitleBar lang={lang} />
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <nav
          style={{
            width: 210,
            flex: "0 0 210px",
            padding: "8px 12px",
            borderRight: `1px solid ${ui.line}`,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <NavItem active icon={GEAR}>
            {t(lang, "settingsTitle")}
          </NavItem>
          <div style={{ flex: 1 }} />
          <div style={{ fontSize: 11.5, color: ui.faint, padding: "8px 10px", lineHeight: 1.5 }}>
            Ctrl+Shift+E
            <br />
            <span style={{ color: ui.muted }}>
              {lang === "zh" ? "讲解屏幕上的任何内容" : "explain anything on screen"}
            </span>
          </div>
        </nav>
        <main style={{ flex: 1, minWidth: 0, overflow: "auto" }}>
          <div style={{ padding: "26px 32px 40px" }}>
            <SettingsView settings={settings} language={lang} onSettings={setSettings} />
          </div>
        </main>
      </div>
    </div>
  );
}

function TitleBar({ lang }: { lang: UiLanguage }) {
  const bridge = window.tujieSettings;
  return (
    <div
      style={
        {
          WebkitAppRegion: "drag",
          height: 46,
          flex: "0 0 46px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 6px 0 16px",
          borderBottom: `1px solid ${ui.line}`,
        } as CSSProperties
      }
    >
      <Logo size={24} />
      <span style={{ fontWeight: 600, fontSize: 14, letterSpacing: 0.2 }}>TuJie</span>
      <span style={{ fontSize: 13, color: ui.muted }}>· {t(lang, "settingsTitle")}</span>
      <span style={{ flex: 1 }} />
      <WinButton label={t(lang, "settingsMinimize")} onClick={() => bridge.minimize()}>
        <path d="M5 12h14" />
      </WinButton>
      <WinButton label={t(lang, "settingsClose")} onClick={() => bridge.close()}>
        <path d="M6 6l12 12 M18 6L6 18" />
      </WinButton>
    </div>
  );
}

function WinButton(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="h-btn"
      title={props.label}
      aria-label={props.label}
      onClick={props.onClick}
      style={
        {
          WebkitAppRegion: "no-drag",
          width: 40,
          height: 34,
          display: "grid",
          placeItems: "center",
          border: "none",
          borderRadius: 8,
          background: "transparent",
          color: ui.muted,
          cursor: "pointer",
        } as CSSProperties
      }
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
      >
        {props.children}
      </svg>
    </button>
  );
}

const GEAR =
  "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z";

function NavItem(props: { active: boolean; icon: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="h-nav"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        height: 38,
        padding: "0 12px",
        borderRadius: 10,
        border: "none",
        cursor: "pointer",
        font: `500 14px ${ui.font}`,
        color: props.active ? "#fff" : ui.muted,
        background: props.active ? "rgba(52, 120, 246, 0.16)" : "transparent",
        boxShadow: props.active ? "inset 2px 0 0 #16C8F5" : "none",
        textAlign: "left",
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={props.icon} />
      </svg>
      {props.children}
    </button>
  );
}
