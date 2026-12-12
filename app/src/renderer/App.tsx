// The panel's controller: connects the bridge (main process), the agent client, the audio queue
// and the recorder to the reducer state, and hands plain props to <Panel>.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { FollowupRequest, GlossaryEntry, StreamEvent } from "@shared/contracts";
import { appConfig } from "@shared/appConfig";
import type { GlassScene } from "@shared/glass";
import type { Settings, UiLanguage } from "@shared/ipc/channels";
import { t, type MessageKey } from "./i18n";
import { Panel, type PanelTab } from "./panel/Panel";
import { Welcome } from "./panel/Welcome";
import { AgentClient, NotSupportedError } from "./services/AgentClient";
import { AudioQueue, HtmlAudioPlayer } from "./services/AudioQueue";
import { Recorder } from "./services/Recorder";
import { VoiceQuestion, type VoiceState } from "./services/VoiceQuestion";
import { glossaryFileName, glossaryMarkdown } from "./panel/glossaryMarkdown";
import { isFallbackCard } from "./state/friendlyError";
import { demoEvents } from "./state/demo";
import { DEMO_CLIP, clipType, recordedEvents } from "@shared/demoRun";
import { glassSceneAt, revealAt, revealKey, sceneKey, type Playhead, type Reveal } from "./state/conductor";
import { groundingFor, initialPanelState, reducePanel } from "./state/panelState";
import type { BoardClock, BoardIntent } from "@shared/board";
import { boardClockOf, boardContentOf, clockChanged, isVoiced } from "./state/boardFeed";
import { steadyEnd } from "./motion/beats";
import { useMediaQuery } from "./board/useMediaQuery";
import { playheadMs, startSteady, steadyMs, toggleSteady, type SteadyClock } from "./board/timeline";

const features = appConfig.features;
/** How long the finished drawing stays on the page after the voice ends. */
const GLASS_LINGER_MS = 6000;

export function App() {
  const [state, dispatch] = useReducer(reducePanel, initialPanelState);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voice, setVoice] = useState<VoiceState>({ status: "idle", draft: null, problem: null });
  const [glossary, setGlossary] = useState<GlossaryEntry[]>([]);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [demo, setDemo] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [documentHint, setDocumentHint] = useState<string | null>(null);
  /** The selection as captured, for drawings made over it (a figure tour). */
  const [picture, setPicture] = useState<{ url: string; box: [number, number, number, number] } | null>(null);

  /** Runs the last request again (the same selection, or the same follow-up): the Retry button. */
  const lastRunRef = useRef<((fresh?: boolean) => void) | null>(null);
  /** The bar's language: Auto, or 中 / EN, which every new selection then uses (Dec 11: after 中
   *  the next selection still came out in English while 中 stayed lit). */
  const [languageChoice, setLanguageChoice] = useState<"auto" | "zh" | "en">("auto");
  const languageChoiceRef = useRef<"auto" | "zh" | "en">("auto");
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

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
      audio().unhush(); // a new answer speaks, even after the last one was closed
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
      setDemo(false);
      setGlossary([]);
      setExportStatus(null);
      setDocumentHint(selection.documentHint);
      setPicture(selection.cropPngBase64 ? { url: `data:image/png;base64,${selection.cropPngBase64}`, box: selection.screenRect } : null);
      const explain = (fresh = false) => {
        dispatch({ event: "local_request_started" });
        void runStream((agent, onEvent) =>
          agent.explain(
          {
            screen_rect: selection.screenRect,
            crop_png_base64: selection.cropPngBase64,
            clipboard_text: selection.clipboardText,
            document_hint: selection.documentHint,
            // Auto follows the question's language (English by default); 中 / EN on the bar
            // is kept for every new selection until Auto is picked again.
            language_override: languageChoiceRef.current === "auto" ? null : languageChoiceRef.current,
            fresh,
          },
          onEvent,
        ),
        );
      };
      lastRunRef.current = explain;
      explain();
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
      audio().unhush();
      playedRef.current = 0;
      setNotice(null);
      setDemo(true);
      setPicture(null);
      setGlossary([]);
      setExportStatus(null);
      setDocumentHint(null);
      demoClipsRef.current.forEach((url) => URL.revokeObjectURL(url));
      demoClipsRef.current = (replay.clips ?? []).map((bytes) =>
        URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: clipType(bytes as Uint8Array) })),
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
  // Each spoken line's motion plays over the panel's drawing too, on the voice's own playhead.
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const voiceMs = useCallback(() => {
    const now = audioRef.current?.now() ?? null;
    return now ? playheadMs(stateRef.current.narration, now) : null;
  }, []);
  const lastHeadRef = useRef<Playhead | null>(null);
  const endedAtRef = useRef<number | null>(null);
  // The glass board (over the selection) draws the answer while it is open; the old glass on the
  // page stays quiet then. Without a voice the board runs on a steady clock kept here, so the
  // panel stays the one place time is decided.
  const [boardOpen, setBoardOpen] = useState(false);
  const boardOpenRef = useRef(false);
  const steadyRef = useRef<{ spec: unknown; clock: SteadyClock; end: number } | null>(null);
  const lastClockRef = useRef<BoardClock | null>(null);
  useEffect(() => {
    lastHeadRef.current = null;
    endedAtRef.current = null;
    setPaused(false);
  }, [state.requestId]);
  useEffect(
    () =>
      window.tujie.onBoardState(({ open }) => {
        boardOpenRef.current = open;
        lastClockRef.current = null;
        setBoardOpen(open);
      }),
    [],
  );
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
      const voiced = isVoiced(s, voiceOn);
      // The board's pen runs on the steady clock from the moment the drawing arrives, voice or
      // not: live, the first audio comes 10+ s after the drawing, and the glass must not sit
      // empty waiting for it. The voice's playhead rides along once audio plays.
      const steady = steadyNow(s.spec);
      let voice: { ms: number; playing: boolean } | null = null;
      let ended = false;
      if (glassWipedFor !== null && glassWipedFor === s.requestId) scene = null;
      else if (!voiced) {
        scene = glassSceneAt(s, null);
      } else {
        const now = queue?.now() ?? null;
        if (now) {
          lastHeadRef.current = now;
          endedAtRef.current = null;
        }
        ended =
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
          if (lastHeadRef.current) voice = { ms: playheadMs(s.narration, head), playing: now !== null && !queue?.isPaused() };
        }
      }
      const mic = recorderRef.current?.levels() ?? null;
      const clock = { ...boardClockOf({ now: Date.now(), steady, voiced, voice, ended }), ...(mic ? { mic } : {}) };
      if (boardOpenRef.current) {
        scene = null;
        if (clockChanged(lastClockRef.current, clock)) {
          lastClockRef.current = clock;
          window.tujie.sendBoardClock(clock);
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
    /** The steady pen for this spec (it restarts when a new drawing arrives). */
    function steadyNow(spec: typeof stateRef.current.spec): { ms: number; end: number; paused: boolean } | null {
      const at = Date.now();
      if (!spec) return null;
      if (steadyRef.current?.spec !== spec) {
        const s = stateRef.current;
        const end = steadyEnd(spec, s.script, s.lesson);
        steadyRef.current = { spec, clock: startSteady(at), end };
      }
      const { clock, end } = steadyRef.current;
      return { ms: steadyMs(clock, at), end, paused: clock.pausedAt !== null };
    }
    return () => clearInterval(timer);
  }, [voiceOn, glassWipedFor]);

  // The board draws what the panel knows: send it each change (main drops it while closed).
  useEffect(() => {
    if (!boardOpen) return;
    window.tujie.sendBoardContent(
      boardContentOf(state, { uiLanguage: settings?.language ?? null, voiced: isVoiced(state, voiceOn), hoveredId, demo, online, languageChoice, voice: { status: voice.status, draft: voice.draft } }),
    );
  }, [boardOpen, state, settings?.language, voiceOn, hoveredId, demo, online, languageChoice, voice.status, voice.draft]);
  useEffect(
    () =>
      window.tujie.onGlassCleared(() => {
        // Esc: quiet now, and the clips still on their way for this answer are not played.
        audioRef.current?.hush();
        setPaused(false);
        setGlassWipedFor(stateRef.current.requestId);
      }),
    [],
  );

  const togglePause = useCallback(() => {
    if (!isVoiced(stateRef.current, voiceOn)) {
      // No voice: pause the board's steady pen instead.
      const steady = steadyRef.current;
      if (!steady) return;
      steady.clock = toggleSteady(steady.clock, Date.now());
      setPaused(steady.clock.pausedAt !== null);
      return;
    }
    const queue = audio();
    if (queue.isPaused()) queue.resume();
    else queue.pause();
    // The pen pauses with the voice (it runs on its own clock, ahead of the audio).
    const steady = steadyRef.current;
    if (steady && (steady.clock.pausedAt !== null) !== queue.isPaused()) steady.clock = toggleSteady(steady.clock, Date.now());
    setPaused(queue.isPaused());
  }, [audio, voiceOn]);

  /** Plays the whole narration again, drawing on the page from the start. */
  const replay = useCallback(() => {
    const s = stateRef.current;
    if (s.narration.length === 0) return;
    const queue = audio();
    queue.clear();
    queue.unhush();
    lastHeadRef.current = null;
    endedAtRef.current = null;
    setPaused(false);
    setGlassWipedFor(null);
    for (const clip of s.narration) queue.enqueue({ elementId: clip.elementId, url: clipUrl(clip.url) });
    playedRef.current = s.narration.length;
  }, [audio, clipUrl]);

  /** The board's replay: the voice from the start, or (no voice) the steady pen from the start. */
  const replayBoard = useCallback(() => {
    // The pen starts over with the voice (or alone, without one).
    if (steadyRef.current) steadyRef.current.clock = startSteady(Date.now());
    if (isVoiced(stateRef.current, voiceOn)) return replay();
    setPaused(false);
  }, [replay, voiceOn]);

  // What the user asks for on the board.
  const boardIntentRef = useRef<(intent: BoardIntent) => void>(() => undefined);
  useEffect(() => window.tujie.onBoardIntent((intent) => boardIntentRef.current(intent)), []);

  // Hover (or narration, when the glass is not showing it) → the element's source on screen.
  // While the board is open it shows the source itself, through the glass.
  const highlightedId = hoveredId ?? speakingId;
  const screenId = boardOpen ? null : (hoveredId ?? (glassActive ? null : speakingId));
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
      lastRunRef.current = () => followup(request);
      dispatch({ event: "local_followup_started", question: request.kind === "question" ? (request.question ?? null) : null });
      void runStream((agent, onEvent) => agent.followup({ request_id: requestId, ...request }, onEvent));
    },
    [runStream],
  );

  // Asking by voice: hold the mic (or press the talk key twice); the question is written into the
  // question box (the panel's and the bar's), and the user presses Ask to send it.
  const voiceRef = useRef<VoiceQuestion | null>(null);
  /** The narration was paused for listening: it goes on if no question came of it. */
  const resumeAfterMicRef = useRef(false);
  const voiceQuestion = useCallback(() => {
    if (!voiceRef.current) {
      recorderRef.current ??= new Recorder();
      voiceRef.current = new VoiceQuestion(
        recorderRef.current,
        async (recording) => (await (await client()).voice({ audio_base64: recording.base64, mime_type: recording.mimeType })).text,
        (next) => {
          setVoice(next);
          if (next.problem) setNotice(next.problem === "unheard" ? "voiceUnheard" : "voiceUnavailable");
          else if (next.status === "listening") setNotice(null);
        },
      );
    }
    return voiceRef.current;
  }, [client]);
  const micDown = useCallback(() => {
    const queue = audio();
    // The voice holds its breath while the user talks (paused, not lost: a tap goes on).
    resumeAfterMicRef.current = queue.isBusy() && !queue.isPaused();
    if (resumeAfterMicRef.current) togglePause();
    void voiceQuestion().start();
  }, [audio, togglePause, voiceQuestion]);
  const micUp = useCallback(async () => {
    const before = voiceQuestion().current.draft?.id;
    await voiceQuestion().stop();
    const heard = voiceQuestion().current.draft;
    if (heard && heard.id !== before) {
      // A question needs an explanation to ask about (a question with no selection is not supported).
      if (!stateRef.current.requestId) setNotice("askNeedsSelection");
    } else if (resumeAfterMicRef.current && audio().isPaused()) togglePause();
    resumeAfterMicRef.current = false;
  }, [audio, togglePause, voiceQuestion]);
  const toggleMic = useCallback(() => {
    if (voiceQuestion().current.status === "listening") return void micUp();
    micDown();
  }, [micDown, micUp, voiceQuestion]);

  // The talk hotkey toggles recording (a global hotkey cannot see the key's release).
  useEffect(() => window.tujie.onVoiceToggle(toggleMic), [toggleMic]);

  boardIntentRef.current = (intent: BoardIntent) => {
    switch (intent.kind) {
      case "toggle-pause":
        return togglePause();
      case "replay":
        return replayBoard();
      case "redraw":
        // A drawing that came out wrong: draw it again, past the cache (which it then replaces).
        if (stateRef.current.status !== "error") lastRunRef.current?.(true);
        return;
      case "retry":
        // Only a failed request is run again (a stray click after it recovered does nothing).
        if (stateRef.current.status === "error" || isFallbackCard(stateRef.current.spec)) lastRunRef.current?.();
        return;
      case "example":
        return followup({ kind: "example" });
      case "ask":
        return followup({ kind: "question", question: intent.question });
      case "hover":
        return setHoveredId(intent.elementId);
      case "close":
        // The board was closed (X or Esc): quiet now, and the clips still on their way for this
        // answer are not played.
        audio().hush();
        setPaused(false);
        setHoveredId(null);
        setGlassWipedFor(stateRef.current.requestId);
        return;
      case "mic":
        if (intent.action === "start") return micDown();
        if (intent.action === "stop") return void micUp();
        return toggleMic();
      case "language": {
        // "auto" follows the question's language; zh/en re-explain in it, and new selections too.
        languageChoiceRef.current = intent.language;
        setLanguageChoice(intent.language);
        if (intent.language === "auto") return;
        const next: UiLanguage = intent.language;
        void window.tujie.setSettings({ language: next }).then(setSettings);
        const spec = stateRef.current.spec;
        if (spec && spec.language !== next) followup({ kind: "language", language: next });
        return;
      }
      case "panel":
      case "fit":
        return; // main handles these
    }
  };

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
      voiceStatus={voice.status}
      voiceDraft={voice.draft}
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
      motion={{ voiced: isVoiced(state, voiceOn), voiceMs, reducedMotion }}
      picture={picture}
      onTab={(tab: PanelTab) => tab === "glossary" && void loadGlossary()}
      onExample={() => followup({ kind: "example" })}
      onAsk={(question) => followup({ kind: "question", question })}
      onMicDown={micDown}
      onMicUp={() => void micUp()}
      onToggleLanguage={() => {
        const next: UiLanguage = uiLanguage === "zh" ? "en" : "zh";
        setLanguage(next);
        // Re-explain what is on screen in the new language.
        if (state.spec && state.spec.language !== next) followup({ kind: "language", language: next });
      }}
      onToggleVoice={() => void window.tujie.setSettings({ voiceOutput: !settings.voiceOutput }).then(setSettings)}
      onHide={() => {
        // With the board open the panel only steps aside; the board keeps explaining.
        if (!boardOpen) audio().hush();
        window.tujie.hide();
      }}
    />
  );
}
