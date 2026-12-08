// The panel's controller: connects the bridge (main process), the agent client, the audio queue
// and the recorder to the reducer state, and hands plain props to <Panel>.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { FollowupRequest, GlossaryEntry, StreamEvent } from "@shared/contracts";
import { appConfig } from "@shared/appConfig";
import type { GlassScene } from "@shared/glass";
import type { Settings, UiLanguage } from "@shared/ipc/channels";
import { t, type MessageKey } from "./i18n";
import type { VoiceStatus } from "./panel/Composer";
import { Panel, type PanelTab } from "./panel/Panel";
import { Welcome } from "./panel/Welcome";
import { AgentClient, NotSupportedError } from "./services/AgentClient";
import { AudioQueue, HtmlAudioPlayer } from "./services/AudioQueue";
import { Recorder } from "./services/Recorder";
import { glossaryFileName, glossaryMarkdown } from "./panel/glossaryMarkdown";
import { demoEvents } from "./state/demo";
import { DEMO_CLIP, recordedEvents } from "@shared/demoRun";
import { glassSceneAt, revealAt, revealKey, sceneKey, type Playhead, type Reveal } from "./state/conductor";
import { groundingFor, initialPanelState, reducePanel } from "./state/panelState";

const features = appConfig.features;
/** How long the finished drawing stays on the page after the voice ends. */
const GLASS_LINGER_MS = 6000;

export function App() {
  const [state, dispatch] = useReducer(reducePanel, initialPanelState);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [glossary, setGlossary] = useState<GlossaryEntry[]>([]);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [demo, setDemo] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [documentHint, setDocumentHint] = useState<string | null>(null);

  const clientRef = useRef<AgentClient | null>(null);
  const closeStreamRef = useRef<(() => void) | null>(null);
  const audioRef = useRef<AudioQueue | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const playedRef = useRef(0);
  const stateRef = useRef(state);
  const settingsRef = useRef(settings);
  useEffect(() => {
    stateRef.current = state;
    settingsRef.current = settings;
  });

  const client = useCallback(async () => {
    clientRef.current ??= new AgentClient(await window.tujie.getAgentInfo());
    return clientRef.current;
  }, []);

  const audio = useCallback(() => {
    audioRef.current ??= new AudioQueue(new HtmlAudioPlayer(), setSpeakingId);
    return audioRef.current;
  }, []);

  /** Runs one streamed request (explain or follow-up); a newer one replaces it. */
  const runStream = useCallback(
    async (start: (agent: AgentClient, onEvent: (event: StreamEvent) => void) => Promise<() => void>) => {
      closeStreamRef.current?.();
      audio().clear();
      playedRef.current = 0;
      setNotice(null);
      try {
        closeStreamRef.current = await start(await client(), dispatch);
      } catch (error) {
        if (error instanceof NotSupportedError) {
          setNotice("followupUnavailable");
          dispatch({ event: "local_failed", message: error.message });
        } else {
          dispatch({ event: "local_failed", message: error instanceof Error ? error.message : String(error) });
        }
      }
    },
    [audio, client],
  );

  // Settings: load once, follow changes from the tray.
  useEffect(() => {
    void window.tujie.getSettings().then(setSettings);
    return window.tujie.onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    audio().setMuted(!(features.voiceOutput && (settings?.voiceOutput ?? true)));
  }, [audio, settings?.voiceOutput]);

  // A new selection from the hotkey.
  useEffect(() => {
    const unsubscribe = window.tujie.onSelection((selection) => {
      dispatch({ event: "local_request_started" });
      setDemo(false);
      setGlossary([]);
      setExportStatus(null);
      setDocumentHint(selection.documentHint);
      void runStream((agent, onEvent) =>
        agent.explain(
          {
            screen_rect: selection.screenRect,
            crop_png_base64: selection.cropPngBase64,
            clipboard_text: selection.clipboardText,
            document_hint: selection.documentHint,
            language_override: settingsRef.current?.language ?? null,
          },
          onEvent,
        ),
      );
    });
    return () => {
      unsubscribe();
      closeStreamRef.current?.();
      audioRef.current?.clear();
    };
  }, [runStream]);

  // A recorded demo's clips come with it (blob URLs); a live run's are fetched from the agent.
  const demoClipsRef = useRef<string[]>([]);
  const clipUrl = useCallback((url: string) => {
    if (url.startsWith(DEMO_CLIP)) return demoClipsRef.current[Number(url.slice(DEMO_CLIP.length))] ?? "";
    return clientRef.current ? clientRef.current.audioUrl(url) : "";
  }, []);

  // Demo mode (tray): replay a recorded drawing locally, no agent involved.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const unsubscribe = window.tujie.onDemo((replay) => {
      closeStreamRef.current?.();
      closeStreamRef.current = null;
      timers.splice(0).forEach(clearTimeout);
      audio().clear();
      playedRef.current = 0;
      setNotice(null);
      setDemo(true);
      setGlossary([]);
      setExportStatus(null);
      setDocumentHint(null);
      demoClipsRef.current.forEach((url) => URL.revokeObjectURL(url));
      demoClipsRef.current = (replay.clips ?? []).map((bytes) =>
        URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "audio/wav" })),
      );
      setGlassWipedFor(null);
      dispatch({ event: "local_request_started" });
      // A short pause between events so the demo reads like a live run.
      const events = replay.events ? recordedEvents(replay.events, `demo-${replay.name}`) : demoEvents(replay);
      events.forEach((event, i) => timers.push(setTimeout(() => dispatch(event), 350 * (i + 1))));
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, [audio]);

  // Narration: play each new clip once, in order.
  useEffect(() => {
    const fresh = state.narration.slice(playedRef.current);
    if (fresh.length === 0) return;
    if (!clientRef.current && !fresh.every((clip) => clip.url.startsWith(DEMO_CLIP))) return;
    playedRef.current = state.narration.length;
    for (const clip of fresh) audio().enqueue({ elementId: clip.elementId, url: clipUrl(clip.url) });
  }, [audio, clipUrl, state.narration]);

  // The glass, conducted by the narration: every 50 ms the playhead (which clip, how far into
  // it) decides what is drawn over the real document; the glass is redrawn only when that
  // changes. Without a voice everything is drawn at once. When the narration ends the glass
  // stays a few seconds, then clears. Esc wipes it (and stops the voice) until a replay or the
  // next answer.
  const [glassWipedFor, setGlassWipedFor] = useState<string | null>(null);
  const [glassActive, setGlassActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const voiceOn = features.voiceOutput && (settings?.voiceOutput ?? true);
  const lastHeadRef = useRef<Playhead | null>(null);
  const endedAtRef = useRef<number | null>(null);
  useEffect(() => {
    lastHeadRef.current = null;
    endedAtRef.current = null;
    setPaused(false);
  }, [state.requestId]);
  useEffect(() => {
    let lastKey = "";
    let lastReveal = "all";
    const timer = setInterval(() => {
      const s = stateRef.current;
      const queue = audioRef.current;
      let scene: GlassScene | null;
      // The diagram in the panel follows the same playhead; it is whole whenever the glass is not
      // being conducted (no voice, wiped, or the narration has ended).
      let shown: Reveal | null = null;
      const voiced = voiceOn && !(s.status === "done" && s.narration.length === 0);
      if (glassWipedFor !== null && glassWipedFor === s.requestId) scene = null;
      else if (!voiced) scene = glassSceneAt(s, null);
      else {
        const now = queue?.now() ?? null;
        if (now) {
          lastHeadRef.current = now;
          endedAtRef.current = null;
        }
        const ended =
          !now &&
          !queue?.isBusy() &&
          s.status === "done" &&
          s.narration.length > 0 &&
          lastHeadRef.current?.clip === s.narration.length - 1;
        if (ended) {
          endedAtRef.current ??= Date.now();
          const stillShown = Date.now() - endedAtRef.current < GLASS_LINGER_MS;
          scene = stillShown ? glassSceneAt(s, null) : null;
        } else {
          const head = lastHeadRef.current ?? { clip: -1, ms: 0 };
          scene = glassSceneAt(s, head);
          shown = revealAt(s, head);
        }
      }
      const rk = revealKey(shown);
      if (rk !== lastReveal) {
        lastReveal = rk;
        setReveal(shown);
      }
      const key = sceneKey(scene);
      if (key === lastKey) return;
      lastKey = key;
      setGlassActive(scene !== null);
      if (scene) window.tujie.showGlass(scene);
      else window.tujie.clearGlass();
    }, 50);
    return () => clearInterval(timer);
  }, [voiceOn, glassWipedFor]);
  useEffect(
    () =>
      window.tujie.onGlassCleared(() => {
        audioRef.current?.clear();
        setPaused(false);
        setGlassWipedFor(stateRef.current.requestId);
      }),
    [],
  );

  const togglePause = useCallback(() => {
    const queue = audio();
    if (queue.isPaused()) queue.resume();
    else queue.pause();
    setPaused(queue.isPaused());
  }, [audio]);

  /** Plays the whole narration again, drawing on the page from the start. */
  const replay = useCallback(() => {
    const s = stateRef.current;
    if (s.narration.length === 0) return;
    const queue = audio();
    queue.clear();
    lastHeadRef.current = null;
    endedAtRef.current = null;
    setPaused(false);
    setGlassWipedFor(null);
    for (const clip of s.narration) queue.enqueue({ elementId: clip.elementId, url: clipUrl(clip.url) });
    playedRef.current = s.narration.length;
  }, [audio, clipUrl]);

  // Hover (or narration, when the glass is not showing it) → the element's source on screen.
  const highlightedId = hoveredId ?? speakingId;
  const screenId = hoveredId ?? (glassActive ? null : speakingId);
  const grounding = highlightedId ? groundingFor(state, highlightedId) : undefined;
  const screenGrounding = screenId ? groundingFor(state, screenId) : undefined;
  useEffect(() => {
    if (screenGrounding?.boxes && screenGrounding.boxes.length > 0) window.tujie.showHighlight({ boxes: screenGrounding.boxes });
    else window.tujie.clearHighlight();
  }, [screenGrounding]);

  const followup = useCallback(
    (request: Omit<FollowupRequest, "request_id">) => {
      const requestId = stateRef.current.requestId;
      if (!requestId) return;
      if (requestId.startsWith("demo-")) return setNotice("demoNoFollowup");
      dispatch({ event: "local_followup_started", question: request.kind === "question" ? (request.question ?? null) : null });
      void runStream((agent, onEvent) => agent.followup({ request_id: requestId, ...request }, onEvent));
    },
    [runStream],
  );

  const toggleMic = useCallback(async () => {
    recorderRef.current ??= new Recorder();
    const recorder = recorderRef.current;
    try {
      if (!recorder.recording) {
        audio().clear();
        await recorder.start();
        setVoiceStatus("listening");
        return;
      }
      setVoiceStatus("transcribing");
      const recording = await recorder.stop();
      if (!recording) return setVoiceStatus("idle");
      const result = await (await client()).voice({ audio_base64: recording.base64, mime_type: recording.mimeType });
      setVoiceStatus("idle");
      if (result.text.trim()) followup({ kind: "question", question: result.text.trim() });
    } catch (error) {
      console.error("[voice]", error);
      setVoiceStatus("idle");
      setNotice("voiceUnavailable");
    }
  }, [audio, client, followup]);

  // The talk hotkey toggles recording.
  useEffect(() => window.tujie.onVoiceToggle(() => void toggleMic()), [toggleMic]);

  const loadGlossary = useCallback(async () => {
    const documentId = stateRef.current.source?.document_id;
    if (!documentId || stateRef.current.requestId?.startsWith("demo-")) return;
    try {
      setGlossary((await (await client()).glossary(documentId)).entries);
    } catch {
      setGlossary(stateRef.current.spec?.glossary ?? []);
    }
  }, [client]);

  const exportGlossary = async (entries: GlossaryEntry[], language: UiLanguage) => {
    const date = new Date();
    const markdown = glossaryMarkdown(entries, { language, title: state.spec?.title ?? null, documentHint, date });
    try {
      const result = await window.tujie.exportGlossary({ markdown, suggestedName: glossaryFileName(date) });
      if (result.saved) setExportStatus(t(language, "exportSaved", { path: result.path ?? "" }));
    } catch (error) {
      console.error("[glossary export]", error);
      setExportStatus(t(language, "exportFailed"));
    }
  };

  const setLanguage = (language: UiLanguage) => void window.tujie.setSettings({ language }).then(setSettings);

  if (!settings) return null;
  if (settings.language === null) return <Welcome onChoose={setLanguage} />;
  const uiLanguage = settings.language;
  const shownGlossary = glossary.length > 0 ? glossary : (state.spec?.glossary ?? []);

  return (
    <Panel
      state={state}
      uiLanguage={uiLanguage}
      features={features}
      voiceOutput={settings.voiceOutput}
      voiceStatus={voiceStatus}
      highlightedId={highlightedId}
      sourceRange={grounding?.char_range ?? null}
      glossary={shownGlossary}
      notice={notice}
      demo={demo}
      glossaryExportStatus={exportStatus}
      onExportGlossary={() => void exportGlossary(shownGlossary, uiLanguage)}
      onHover={setHoveredId}
      narration={
        state.narration.length > 0 && voiceOn ? { paused, onPauseToggle: togglePause, onReplay: replay } : null
      }
      reveal={reveal}
      onTab={(tab: PanelTab) => tab === "glossary" && void loadGlossary()}
      onExample={() => followup({ kind: "example" })}
      onAsk={(question) => followup({ kind: "question", question })}
      onMicToggle={() => void toggleMic()}
      onToggleLanguage={() => {
        const next: UiLanguage = uiLanguage === "zh" ? "en" : "zh";
        setLanguage(next);
        // Re-explain what is on screen in the new language.
        if (state.spec && state.spec.language !== next) followup({ kind: "language", language: next });
      }}
      onToggleVoice={() => void window.tujie.setSettings({ voiceOutput: !settings.voiceOutput }).then(setSettings)}
      onHide={() => {
        audio().clear();
        window.tujie.hide();
      }}
    />
  );
}
