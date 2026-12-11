// The board window: a transparent, click-through layer over the selection's display. Main tells
// it where it is and where the selection is; the panel (the controller, hidden by default)
// streams the answer and the clock to it through main; it sends the user's intents back.
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import type { BoardClock, BoardContent, BoardInit } from "@shared/board";
import { Board } from "./Board";
import { THEME_KEY, defaultTheme, otherTheme, type BoardTheme } from "./theme";
import { clockNow, monotonic, voiceNow, type BoardTimes } from "./timeline";
import { useMediaQuery } from "./useMediaQuery";

function BoardApp() {
  const bridge = window.tujieBoard;
  const [init, setInit] = useState<BoardInit | null>(null);
  const [content, setContent] = useState<BoardContent | null>(null);
  const [playing, setPlaying] = useState(false);
  const clockRef = useRef<BoardClock>({ ms: 0, playing: false, at: 0, voice: null });
  // What the board last showed: the pen never steps back for clock jitter.
  const shownRef = useRef<{ draw: number | null; voice: number | null }>({ draw: null, voice: null });
  const drawingRef = useRef("");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [stored, setStored] = useState<string | null>(() => localStorage.getItem(THEME_KEY));
  const theme: BoardTheme = defaultTheme(stored);

  useEffect(() => {
    const offs = [
      bridge.onInit((next) => {
        if (next) {
          // How long the board takes to show its first frame (the dev log, and the self-test).
          const received = Date.now();
          requestAnimationFrame(() => requestAnimationFrame(() => console.log(`[board] painted ${Date.now() - received} ms after init`)));
        }
        clockRef.current = { ms: 0, playing: false, at: Date.now(), voice: null };
        shownRef.current = { draw: null, voice: null };
        setPlaying(false);
        setContent(null);
        setInit(next);
      }),
      bridge.onBounds((bounds) => setInit((current) => (current ? { ...current, bounds } : current))),
      bridge.onContent((next) => {
        // A new drawing starts its own time.
        const key = `${next.requestId}:${next.spec?.title ?? ""}`;
        if (key !== drawingRef.current) shownRef.current = { draw: null, voice: null };
        drawingRef.current = key;
        setContent(next);
      }),
      bridge.onClock((clock) => {
        clockRef.current = clock;
        setPlaying(clock.playing || !!clock.voice?.playing);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);

  const time = useCallback((): BoardTimes => {
    const now = Date.now();
    const shown = shownRef.current;
    shown.draw = monotonic(shown.draw, clockNow(clockRef.current, now));
    shown.voice = monotonic(shown.voice, voiceNow(clockRef.current, now));
    return { draw: shown.draw ?? 0, voice: shown.voice };
  }, []);
  const mic = useCallback((): number[] | null => clockRef.current.mic ?? null, []);
  const toggleTheme = () => {
    const next = otherTheme(theme);
    localStorage.setItem(THEME_KEY, next);
    setStored(next);
  };

  if (!init) return null;
  return (
    <Board
      init={init}
      content={content}
      time={time}
      mic={mic}
      playing={playing}
      theme={theme}
      reducedMotion={reducedMotion}
      onIntent={bridge.intent}
      onTheme={toggleTheme}
      onInteractive={bridge.setInteractive}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from board.html");
createRoot(root).render(
  <StrictMode>
    <BoardApp />
  </StrictMode>,
);
