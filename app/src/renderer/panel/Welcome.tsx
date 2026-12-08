import type { UiLanguage } from "@shared/ipc/channels";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { buttonStyle } from "./styles";

/** First launch: choose the explanation language. Shown in both languages, since none is chosen yet. */
export function Welcome({ onChoose }: { onChoose: (language: UiLanguage) => void }) {
  return (
    <section style={{ padding: 24, textAlign: "center" }}>
      <div style={{ fontSize: 40, marginBottom: 8 }}>图解</div>
      <h1 style={{ fontSize: tokens.font.size.title, margin: "0 0 4px" }}>{t("zh", "welcomeTitle")}</h1>
      <p style={{ color: tokens.color.muted, margin: "0 0 4px" }}>{t("zh", "welcomeBody")}</p>
      <p style={{ color: tokens.color.muted, marginTop: 0 }}>{t("en", "welcomeBody")}</p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 16 }}>
        <button type="button" style={buttonStyle("primary")} onClick={() => onChoose("zh")}>
          {t("zh", "chooseZh")}
        </button>
        <button type="button" style={buttonStyle("primary")} onClick={() => onChoose("en")}>
          {t("en", "chooseEn")}
        </button>
      </div>
    </section>
  );
}
