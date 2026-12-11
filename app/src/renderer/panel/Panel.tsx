import { useState } from "react";
import { describeFailure } from "../state/friendlyError";
import type { GlossaryEntry, Language } from "@shared/contracts";
import type { AppConfig } from "@shared/appConfig";
import { t, type MessageKey } from "../i18n";
import type { PanelState } from "../state/panelState";
import { tokens } from "../theme/tokens";
import { Composer, type VoiceStatus } from "./Composer";
import { GlossaryView } from "./GlossaryView";
import { Header } from "./Header";
import { SourceView } from "./SourceView";
import { SpecView } from "./SpecView";
import type { Reveal } from "../state/conductor";
import { TracePanel } from "./TracePanel";
import { buttonStyle } from "./styles";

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
  /** The selection's picture (data URL) and its screen box, for drawings made over it. */
  picture?: { url: string; box: [number, number, number, number] } | null;
  onTab: (tab: PanelTab) => void;
  onExample: () => void;
  onAsk: (question: string) => void;
  onMicToggle: () => void;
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
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", fontFamily: tokens.font.family, color: tokens.color.ink }}>
      <Header
        language={language}
        voiceOutput={props.voiceOutput}
        showVoiceToggle={features.voiceOutput}
        onToggleLanguage={props.onToggleLanguage}
        onToggleVoice={props.onToggleVoice}
        onHide={props.onHide}
      />

      {hasExplanation ? (
        <nav style={{ display: "flex", gap: 4, padding: "6px 10px 0" }}>
          {tabs.map(({ id, label }) => (
            <button key={id} type="button" style={buttonStyle("icon", tab === id)} onClick={() => chooseTab(id)}>
              {t(language, label)}
            </button>
          ))}
        </nav>
      ) : null}

      <main style={{ flex: 1, overflow: "auto", padding: "10px 16px" }}>
        {state.status === "idle" && <p style={{ color: tokens.color.muted }}>{t(language, "idle")}</p>}
        {props.demo && state.spec ? (
          <p style={{ margin: "0 0 8px", color: tokens.color.added, fontSize: tokens.font.size.small }}>{t(language, "demoBadge")}</p>
        ) : null}
        {state.question ? <p style={{ fontStyle: "italic", color: tokens.color.muted, margin: "0 0 8px" }}>“{state.question}”</p> : null}
        {(state.status === "waiting" || state.status === "routed" || (state.status === "drawing" && !state.spec)) && (
          <Progress state={state} language={language} />
        )}

        {tab === "explain" && state.spec ? (
          <section style={{ opacity: busy && state.status !== "drawing" ? 0.5 : 1 }}>
            <h1 style={{ fontSize: tokens.font.size.title, margin: "0 0 4px" }}>{state.spec.title}</h1>
            <p style={{ color: tokens.color.muted, marginTop: 0 }}>{state.spec.summary}</p>
            {props.narration ? (
              <div style={{ display: "flex", gap: 6, margin: "0 0 8px" }}>
                <button type="button" style={buttonStyle("icon", false)} onClick={props.narration.onPauseToggle}>
                  {props.narration.paused ? `▶ ${t(language, "playNarration")}` : `⏸ ${t(language, "pauseNarration")}`}
                </button>
                <button type="button" style={buttonStyle("icon", false)} onClick={props.narration.onReplay}>
                  ↻ {t(language, "replayNarration")}
                </button>
              </div>
            ) : null}
            <SpecView
              spec={state.spec}
              source={state.source}
              grounding={state.grounding}
              picture={props.picture ?? null}
              highlightedId={props.highlightedId}
              onHover={props.onHover}
              reveal={props.reveal}
            />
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
          <p role="alert" style={{ color: tokens.color.error }} title={state.error.message}>
            {t(language, describeFailure(state.error.code, state.error.message, navigator.onLine).message)}
            {state.error.fallback ? <span> {t(language, "fallbackNote")}</span> : null}
          </p>
        )}
        {props.notice ? (
          <p role="status" style={{ color: tokens.color.muted, fontSize: tokens.font.size.small }}>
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
          onMicToggle={props.onMicToggle}
        />
      ) : null}
    </div>
  );
}

/** While waiting: what TuJie is doing, and the elements found so far as chips. */
function Progress({ state, language }: { state: PanelState; language: Language }) {
  const chips = state.partialSpec?.elements ?? [];
  return (
    <div aria-busy style={{ color: tokens.color.muted }}>
      <p style={{ margin: "0 0 8px" }}>
        {state.status === "waiting" ? t(language, "waiting") : `${t(language, "routed")} ${state.visualType ?? ""}`}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {chips.map((element) => (
          <span
            key={element.id}
            style={{
              padding: "2px 10px",
              borderRadius: 12,
              background: tokens.color.node,
              border: `1px ${element.kind === "added" ? "dashed" : "solid"} ${element.kind === "added" ? tokens.color.added : tokens.color.nodeBorder}`,
              color: tokens.color.ink,
              fontSize: tokens.font.size.small,
            }}
          >
            {element.label}
          </span>
        ))}
        {chips.length === 0
          ? [0, 1, 2].map((i) => (
              <span key={i} style={{ width: 80, height: 20, borderRadius: 12, background: tokens.color.subtle }} />
            ))
          : null}
      </div>
    </div>
  );
}
