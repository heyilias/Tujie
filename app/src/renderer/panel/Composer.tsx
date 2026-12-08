import { useState } from "react";
import type { Language } from "@shared/contracts";
import { t } from "../i18n";
import { tokens } from "../theme/tokens";
import { buttonStyle } from "./styles";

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
  return (
    <div style={{ borderTop: `1px solid ${tokens.color.line}`, padding: 10, display: "grid", gap: 6 }}>
      {voiceStatus !== "idle" ? (
        <div role="status" style={{ fontSize: tokens.font.size.small, color: tokens.color.accent }}>
          {t(language, voiceStatus === "listening" ? "listening" : "transcribing")}
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 6 }}>
        {showExample ? (
          <button type="button" style={buttonStyle()} disabled={busy} onClick={onExample}>
            💡 {t(language, "example")}
          </button>
        ) : null}
        <input
          value={question}
          placeholder={t(language, "askPlaceholder")}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && submit()}
          style={{
            flex: 1,
            minWidth: 0,
            padding: "6px 10px",
            borderRadius: tokens.radius,
            border: `1px solid ${tokens.color.line}`,
            fontFamily: "inherit",
            fontSize: tokens.font.size.body,
          }}
        />
        <button type="button" style={buttonStyle("primary")} disabled={busy || !question.trim()} onClick={submit}>
          {t(language, "ask")}
        </button>
        {showMic ? (
          <button
            type="button"
            style={buttonStyle("plain", voiceStatus === "listening")}
            disabled={voiceStatus === "transcribing"}
            aria-pressed={voiceStatus === "listening"}
            onClick={onMicToggle}
          >
            🎤 {t(language, voiceStatus === "listening" ? "micStop" : "mic")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
