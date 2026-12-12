// Line icons for the panel (the toolbar's set): one stroke width on a 24-unit grid, coloured by the button.

export type IconName =
  "bulb" | "mic" | "pause" | "play" | "replay" | "close" | "sound" | "muted" | "send" | "globe" | "download";

const PATHS: Record<IconName, string> = {
  bulb: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3",
  pause: "M8 5v14 M16 5v14",
  play: "M7 4.5v15l12-7.5z",
  replay: "M4 12a8 8 0 1 0 2.4-5.7 M4 4v4.5h4.5",
  close: "M6 6l12 12 M18 6L6 18",
  sound: "M4 9.5h3.5L12 5v14l-4.5-4.5H4z M16 9a4 4 0 0 1 0 6 M18.5 6.5a7.5 7.5 0 0 1 0 11",
  muted: "M4 9.5h3.5L12 5v14l-4.5-4.5H4z M16.5 9.5l5 5 M21.5 9.5l-5 5",
  send: "M5 12h13 M13 6l6 6-6 6",
  globe: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9 M12 3c-2.5 2.6-3.7 5.6-3.7 9s1.2 6.4 3.7 9",
  download: "M12 4v11 M7 10.5l5 5 5-5 M5 19.5h14",
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: "block", flex: "none" }}>
      <path
        d={PATHS[name]}
        fill={name === "play" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
