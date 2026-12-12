import { useState } from "react";
import { describeFailure } from "../state/friendlyError";
import type { GlossaryEntry, Language } from "@shared/contracts";
import type { AppConfig } from "@shared/appConfig";
import { t, type MessageKey } from "../i18n";
import type { PanelState } from "../state/panelState";
import { tokens } from "../theme/tokens";
import { chrome, PANEL_CSS } from "./chrome";
import { Composer, type VoiceStatus } from "./Composer";
import { GlossaryView } from "./GlossaryView";
import { Header } from "./Header";
import { SourceView } from "./SourceView";
import { SpecView } from "./SpecView";
import { PanelMotion } from "../motion/PanelMotion";
import type { Reveal } from "../state/conductor";
import { Icon } from "./icons";
import { TracePanel } from "./TracePanel";
import { buttonClass, buttonStyle } from "./styles";

const noVoice = () => null;

export type PanelTab = "explain" | "source" | "glossary";

export interface PanelProps {
  state: PanelState;
  uiLanguage: Language;
  features: AppConfig["features"];
  voiceOutput: boolean;
  voiceStatus: VoiceStatus;
  /** Element under the mouse, or being spoken. */
  highlightedId: string | null;
  sourceRange: [number, number] | null;
  glossary: GlossaryEntry[];
  notice: MessageKey | null;
  /** True while a recorded demo drawing is shown. */
  demo: boolean;
  glossaryExportStatus: string | null;
  onExportGlossary: () => void;
  onHover: (elementId: string | null) => void;
  /** Narration controls, when there is a voice to control. */
  narration: { paused: boolean; onPauseToggle: () => void; onReplay: () => void } | null;
  /** What the diagram shows while the narration plays (null: all of it). */
  reveal: Reveal | null;
  /** Each spoken line's motion over the drawing: the voice's playhead, and whether it conducts. */
  motion?: { voiced: boolean; voiceMs: () => number | null; reducedMotion: boolean } | null;
  /** The selection's picture (data URL) and its screen box, for drawings made over it. */
  picture?: { url: string; box: [number, number, number, number] } | null;
  onTab: (tab: PanelTab) => void;
  onExample: () => void;
  onAsk: (question: string) => void;
  /** Hold to talk: pressed and released. */
  onMicDown: () => void;
  onMicUp: () => void;
  /** The last question heard, put in the question box. */
  voiceDraft?: { id: number; text: string } | null;
  onToggleLanguage: () => void;
  onToggleVoice: () => void;
  onHide: () => void;
}

export function Panel(props: PanelProps) {
  const { state, uiLanguage, features } = props;
  const [tab, setTab] = useState<PanelTab>("explain");
  const language = uiLanguage;
  const busy = state.status === "waiting" || state.status === "routed" || state.status === "drawing";
  const hasExplanation = state.spec !== null;
  const tabs: { id: PanelTab; label: MessageKey }[] = [
    { id: "explain", label: "tabExplain" },
    { id: "source", label: "tabSource" },
    ...(features.glossary ? [{ id: "glossary" as const, label: "tabGlossary" as const }] : []),
  ];
  const chooseTab = (next: PanelTab) => {
    setTab(next);
    props.onTab(next);
  };

  return (
    <div
      className="tjp"
      style={{ display: "flex", flexDirection: "column", height: "100vh", fontFamily: chrome.font, color: chrome.ink, background: chrome.bg }}
    >
      <style>{PANEL_CSS}</style>
      <Header
        language={language}
        voiceOutput={props.voiceOutput}
        showVoiceToggle={features.voiceOutput}
        onToggleLanguage={props.onToggleLanguage}
        onToggleVoice={props.onToggleVoice}
        onHide={props.onHide}
      />

      {hasExplanation ? (
        <nav role="tablist" style={{ display: "flex", padding: "12px 14px 0" }}>
          {/* A segmented control: the chosen tab lifted onto a violet wash with the gradient under it. */}
          <div
            style={{
              display: "inline-flex",
              gap: 2,
              padding: 3,
              borderRadius: 12,
              background: chrome.wash,
              border: `1px solid ${chrome.line}`,
            }}
          >
            {tabs.map(({ id, label }) => {
              const selected = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="tjp-tab"
                  style={{
                    ...buttonStyle("icon", selected),
                    position: "relative",
                    padding: "5px 14px",
                    borderRadius: 9,
                    fontWeight: selected ? 600 : 400,
                    border: `1px solid ${selected ? chrome.accentSoftBorder : "transparent"}`,
                  }}
                  onClick={() => chooseTab(id)}
                >
                  {t(language, label)}
                  {selected ? (
                    <span aria-hidden style={{ position: "absolute", left: 12, right: 12, bottom: 2, height: 2, borderRadius: 1, background: chrome.grad }} />
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}

      <main style={{ flex: 1, overflow: "auto", padding: "14px 16px 16px", fontSize: 13.5, lineHeight: 1.55 }}>
        {state.status === "idle" && <p style={{ color: chrome.muted }}>{t(language, "idle")}</p>}
        {props.demo && state.spec ? (
          <p style={{ margin: "0 0 10px" }}>
            <span
              style={{
                fontSize: 11.5,
                padding: "3px 9px",
                borderRadius: 999,
                background: chrome.accentSoft,
                border: `1px solid ${chrome.accentSoftBorder}`,
                color: chrome.accentSoftInk,
              }}
            >
              {t(language, "demoBadge")}
            </span>
          </p>
        ) : null}
        {state.question ? (
          <p style={{ fontStyle: "italic", color: chrome.muted, margin: "0 0 10px", paddingLeft: 10, borderLeft: `2px solid ${chrome.accentSoftBorder}` }}>
            “{state.question}”
          </p>
        ) : null}
        {(state.status === "waiting" || state.status === "routed" || (state.status === "drawing" && !state.spec)) && (
          <Progress state={state} language={language} />
        )}

        {tab === "explain" && state.spec ? (
          <section style={{ opacity: busy && state.status !== "drawing" ? 0.5 : 1 }}>
            <h1 style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3, margin: 0, color: "#ffffff" }}>{state.spec.title}</h1>
            <span aria-hidden style={{ display: "block", width: 48, height: 3, borderRadius: 2, background: chrome.grad, margin: "7px 0 9px" }} />
            <p style={{ color: chrome.muted, margin: "0 0 12px" }}>{state.spec.summary}</p>
            {props.narration ? (
              <div style={{ display: "flex", gap: 8, margin: "0 0 12px" }}>
                <button
                  type="button"
                  className={buttonClass("plain")}
                  style={{ ...buttonStyle("plain"), padding: "5px 12px", borderRadius: 15 }}
                  onClick={props.narration.onPauseToggle}
                >
                  <Icon name={props.narration.paused ? "play" : "pause"} size={14} />
                  {t(language, props.narration.paused ? "playNarration" : "pauseNarration")}
                </button>
                <button
                  type="button"
                  className={buttonClass("plain")}
                  style={{ ...buttonStyle("plain"), padding: "5px 12px", borderRadius: 15 }}
                  onClick={props.narration.onReplay}
                >
                  <Icon name="replay" size={14} />
                  {t(language, "replayNarration")}
                </button>
              </div>
            ) : null}
            {/* The drawing on a white sheet: the renderers keep their own (light) colours. */}
            <div
              style={{
                background: tokens.color.surface,
                color: tokens.color.ink,
                fontFamily: tokens.font.family,
                fontSize: tokens.font.size.body,
                borderRadius: 14,
                padding: 14,
                boxShadow: "0 0 0 1px rgba(255, 255, 255, 0.08), 0 18px 40px -20px rgba(0, 0, 0, 0.8)",
                overflow: "auto",
              }}
            >
              <PanelMotion
                spec={state.spec}
                script={state.script}
                narration={state.narration}
                lesson={state.lesson}
                voiced={props.motion?.voiced ?? false}
                voiceMs={props.motion?.voiceMs ?? noVoice}
                reducedMotion={props.motion?.reducedMotion ?? true}
              >
                <SpecView
                  spec={state.spec}
                  source={state.source}
                  grounding={state.grounding}
                  picture={props.picture ?? null}
                  highlightedId={props.highlightedId}
                  onHover={props.onHover}
                  reveal={props.reveal}
                />
              </PanelMotion>
            </div>
          </section>
        ) : null}
        {tab === "source" && hasExplanation ? <SourceView language={language} source={state.source} range={props.sourceRange} /> : null}
        {tab === "glossary" && hasExplanation ? <GlossaryView
            language={language}
            entries={props.glossary}
            onExport={props.onExportGlossary}
            exportStatus={props.glossaryExportStatus}
          /> : null}

        {state.status === "error" && state.error && (
          <p
            role="alert"
            style={{
              color: chrome.error,
              background: "rgba(227, 75, 203, 0.08)",
              border: "1px solid rgba(232, 169, 177, 0.35)",
              borderRadius: chrome.radius,
              padding: "8px 12px",
            }}
            title={state.error.message}
          >
            {t(language, describeFailure(state.error.code, state.error.message, navigator.onLine).message)}
            {state.error.fallback ? <span> {t(language, "fallbackNote")}</span> : null}
          </p>
        )}
        {props.notice ? (
          <p role="status" style={{ color: chrome.muted, fontSize: 12 }}>
            {t(language, props.notice)}
          </p>
        ) : null}

        {features.tracePanel ? <TracePanel language={language} state={state} /> : null}
      </main>

      {hasExplanation || features.voiceInput ? (
        <Composer
          language={language}
          busy={busy || !hasExplanation}
          showExample={features.exampleButton && hasExplanation}
          showMic={features.voiceInput}
          voiceStatus={props.voiceStatus}
          onExample={props.onExample}
          onAsk={props.onAsk}
          onMicDown={props.onMicDown}
          onMicUp={props.onMicUp}
          draft={props.voiceDraft ?? null}
        />
      ) : null}
    </div>
  );
}

/** While waiting: what TuJie is doing, and the elements found so far as chips. */
function Progress({ state, language }: { state: PanelState; language: Language }) {
  const chips = state.partialSpec?.elements ?? [];
  return (
    <div aria-busy style={{ color: chrome.muted }}>
      <p style={{ margin: "0 0 10px", display: "flex", alignItems: "center", gap: 8 }}>
        <span
          aria-hidden
          style={{ width: 8, height: 8, borderRadius: 4, background: chrome.grad, animation: "tjp-breathe 1.4s ease-in-out infinite" }}
        />
        {state.status === "waiting" ? t(language, "waiting") : `${t(language, "routed")} ${state.visualType ?? ""}`}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {chips.map((element) => (
          <span
            key={element.id}
            style={{
              padding: "3px 11px",
              borderRadius: 12,
              background: chrome.accentSoft,
              border: `1px ${element.kind === "added" ? "dashed" : "solid"} ${element.kind === "added" ? chrome.added : chrome.accentSoftBorder}`,
              color: chrome.accentSoftInk,
              fontSize: 12,
            }}
          >
            {element.label}
          </span>
        ))}
        {chips.length === 0
          ? [0, 1, 2].map((i) => (
              <span
                key={i}
                style={{ width: 80, height: 22, borderRadius: 12, background: chrome.hover, animation: `tjp-shimmer 1.4s ease-in-out ${i * 0.2}s infinite` }}
              />
            ))
          : null}
      </div>
    </div>
  );
}
