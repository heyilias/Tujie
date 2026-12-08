import type { UiLanguage } from "@shared/ipc/channels";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { buttonStyle } from "./styles";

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
    <section style={{ padding: 24, textAlign: "center" }}>
      <div style={{ fontSize: 40, marginBottom: 8 }}>图解</div>
      <h1 style={{ fontSize: tokens.font.size.title, margin: "0 0 8px" }}>{t("en", "welcomeTitle")}</h1>
      <p style={{ margin: "0 0 4px" }}>{WELCOME_COPY.en.body}</p>
      <p lang="zh" style={{ color: tokens.color.muted, marginTop: 0 }}>
        {WELCOME_COPY.zh.body}
      </p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 16 }}>
        <button type="button" autoFocus style={buttonStyle("primary")} onClick={() => onChoose("en")}>
          {WELCOME_COPY.en.choose}
        </button>
        <button type="button" lang="zh" style={buttonStyle("plain")} onClick={() => onChoose("zh")}>
          {WELCOME_COPY.zh.choose}
        </button>
      </div>
      <p style={{ color: tokens.color.muted, fontSize: tokens.font.size.small, marginTop: 16 }}>{WELCOME_COPY.footnote}</p>
    </section>
  );
}
