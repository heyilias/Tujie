// The board window: a transparent, frameless window exactly over the selection. Main tells it
// where it is and what is under it; the panel (the controller, hidden by default) streams the
// answer and the clock to it through main; it sends the user's intents back.
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import type { BoardClock, BoardContent, BoardInit } from "@shared/board";
import { Board } from "./Board";
import { THEME_KEY, defaultTheme, otherTheme, type BoardTheme } from "./theme";
import { clockNow } from "./timeline";
import { useMediaQuery } from "./useMediaQuery";

function BoardApp() {
  const bridge = window.tujieBoard;
  const [init, setInit] = useState<BoardInit | null>(null);
  const [content, setContent] = useState<BoardContent | null>(null);
  const [playing, setPlaying] = useState(false);
  const clockRef = useRef<BoardClock>({ ms: 0, playing: false, at: 0 });
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [stored, setStored] = useState<string | null>(() => localStorage.getItem(THEME_KEY));
  const theme: BoardTheme = defaultTheme(stored, systemDark);

  useEffect(() => {
    const offs = [
      bridge.onInit((next) => {
        clockRef.current = { ms: 0, playing: false, at: Date.now() };
        setPlaying(false);
        setContent(null);
        setInit(next);
      }),
      bridge.onBounds((bounds) => setInit((current) => (current ? { ...current, bounds } : current))),
      bridge.onContent(setContent),
      bridge.onClock((clock) => {
        clockRef.current = clock;
        setPlaying(clock.playing);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);

  const time = useCallback(() => clockNow(clockRef.current, Date.now()), []);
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
      playing={playing}
      theme={theme}
      reducedMotion={reducedMotion}
      onIntent={bridge.intent}
      onTheme={toggleTheme}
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
