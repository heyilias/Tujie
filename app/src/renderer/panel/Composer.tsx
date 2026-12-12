import { useState } from "react";
import type { Language } from "@shared/contracts";
import { t } from "../i18n";
import { chrome } from "./chrome";
import { Icon } from "./icons";
import { buttonClass, buttonStyle } from "./styles";

export type VoiceStatus = "idle" | "listening" | "transcribing";

export interface ComposerProps {
  language: Language;
  busy: boolean;
  showExample: boolean;
  showMic: boolean;
  voiceStatus: VoiceStatus;
  onExample: () => void;
  onAsk: (question: string) => void;
  onMicToggle: () => void;
}

/** Follow-ups: the 举个例子 / Example button, a free question, and the talk button. */
export function Composer({ language, busy, showExample, showMic, voiceStatus, onExample, onAsk, onMicToggle }: ComposerProps) {
  const [question, setQuestion] = useState("");
  const submit = () => {
    const text = question.trim();
    if (!text || busy) return;
    onAsk(text);
    setQuestion("");
  };
  const listening = voiceStatus === "listening";
  return (
    <div style={{ position: "relative", background: chrome.raised, padding: "12px 12px 12px", display: "grid", gap: 8 }}>
      <span aria-hidden style={{ position: "absolute", left: 0, right: 0, top: 0, height: 1, background: chrome.line }} />
      {voiceStatus !== "idle" ? (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: listening ? chrome.live : chrome.accent }}>
          <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: "currentColor", animation: "tjp-breathe 1.2s ease-in-out infinite" }} />
          {t(language, listening ? "listening" : "transcribing")}
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {showExample ? (
          <button type="button" className={buttonClass("plain")} style={{ ...buttonStyle(), height: 38, borderRadius: 19 }} disabled={busy} onClick={onExample}>
            <span style={{ color: "#FFD24A", display: "inline-flex" }}>
              <Icon name="bulb" />
            </span>
            {t(language, "example")}
          </button>
        ) : null}
        {/* The field: a navy capsule on a thin rim of the mark's gradient, like the toolbar. */}
        <div
          className="tjp-field"
          style={{
            flex: 1,
            minWidth: 0,
            height: 38,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "0 4px 0 14px",
            borderRadius: 19,
            border: "1.5px solid transparent",
            background: `linear-gradient(${chrome.field}, ${chrome.field}) padding-box, ${chrome.rim} border-box`,
          }}
        >
          <input
            value={question}
            placeholder={t(language, "askPlaceholder")}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && submit()}
            style={{
              flex: 1,
              minWidth: 0,
              padding: "6px 0",
              border: "none",
              outline: "none",
              background: "transparent",
              color: chrome.ink,
              caretColor: chrome.accent,
              fontFamily: "inherit",
              fontSize: 13.5,
            }}
          />
          <button
            type="button"
            className={buttonClass("primary")}
            style={{ ...buttonStyle("primary"), height: 30, padding: "0 14px", borderRadius: 15, boxShadow: question.trim() && !busy ? chrome.glow : "none" }}
            disabled={busy || !question.trim()}
            onClick={submit}
          >
            {t(language, "ask")}
            <Icon name="send" size={14} />
          </button>
        </div>
        {showMic ? (
          <button
            type="button"
            className={buttonClass("plain")}
            style={{
              ...buttonStyle("plain", listening),
              height: 38,
              borderRadius: 19,
              color: listening ? chrome.live : chrome.ink,
              borderColor: listening ? chrome.live : chrome.line,
            }}
            disabled={voiceStatus === "transcribing"}
            aria-pressed={listening}
            onClick={onMicToggle}
          >
            <Icon name="mic" />
            {t(language, listening ? "micStop" : "mic")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
