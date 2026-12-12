import type { UiLanguage } from "@shared/ipc/channels";
import { t } from "../i18n";
import mark from "../assets/mark.png";
import { chrome, PANEL_CSS } from "./chrome";
import { buttonClass, buttonStyle } from "./styles";

// Shown before any language is chosen, so it speaks both; the copy lives here rather than in
// the catalogs because it is always shown in both languages at once.
export const WELCOME_COPY = {
  en: {
    body: "TuJie explains in English. Explanations follow the language you ask in: ask in Chinese and it answers in Chinese. Technical terms always stay in English.",
    choose: "Continue in English",
  },
  zh: {
    body: "默认用英文讲解。讲解会跟随你提问的语言：用中文提问，就用中文讲解。专业术语始终保留英文。",
    choose: "改用中文",
  },
  footnote: "Switch any time from the tray menu · 之后可在托盘菜单随时切换",
} as const;

/** First launch: English is preselected (focused, so Enter accepts it); Chinese is one click away. */
export function Welcome({ onChoose }: { onChoose: (language: UiLanguage) => void }) {
  return (
    <section
      className="tjp"
      style={{
        minHeight: "100vh",
        boxSizing: "border-box",
        padding: "28px 24px",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: chrome.font,
        fontSize: 13.5,
        lineHeight: 1.6,
        color: chrome.ink,
        background: `radial-gradient(120% 80% at 50% 0%, #18213a 0%, ${chrome.bg} 70%)`,
      }}
    >
      <style>{PANEL_CSS}</style>
      <img src={mark} width={64} height={64} alt="" aria-hidden draggable={false} style={{ display: "block", marginBottom: 6 }} />
      <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: 2, marginBottom: 2 }}>图解</div>
      <span aria-hidden style={{ display: "block", width: 56, height: 3, borderRadius: 2, background: chrome.grad, margin: "4px 0 12px" }} />
      <h1 style={{ fontSize: 17, fontWeight: 600, margin: "0 0 10px" }}>{t("en", "welcomeTitle")}</h1>
      <p style={{ margin: "0 0 6px", maxWidth: 440 }}>{WELCOME_COPY.en.body}</p>
      <p lang="zh" style={{ color: chrome.muted, marginTop: 0, maxWidth: 440 }}>
        {WELCOME_COPY.zh.body}
      </p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 18 }}>
        <button type="button" autoFocus className={buttonClass("primary")} style={{ ...buttonStyle("primary"), borderRadius: 19, padding: "9px 18px" }} onClick={() => onChoose("en")}>
          {WELCOME_COPY.en.choose}
        </button>
        <button type="button" lang="zh" className={buttonClass("plain")} style={{ ...buttonStyle("plain"), borderRadius: 19, padding: "9px 18px" }} onClick={() => onChoose("zh")}>
          {WELCOME_COPY.zh.choose}
        </button>
      </div>
      <p style={{ color: chrome.muted, fontSize: 12, marginTop: 18 }}>{WELCOME_COPY.footnote}</p>
    </section>
  );
}
