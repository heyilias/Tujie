// The TuJie mark: a brush-stroke "T" in the Gemini gradient (blue → violet → magenta) with a
// four-point sparkle. LOGO_SVG is the same mark as a standalone file (app/resources/logo.svg).
import { useId } from "react";

export const LOGO_GRADIENT = ["#3B9EFF", "#7C5CFF", "#E040C8"] as const;

/** The mark's shapes, in a 64 x 64 box: the bar, the stem, a highlight, the sparkle. */
const BAR = "M9 21.5 C 17 13.5, 33 12, 47.5 14.5";
const STEM = "M33.5 17 C 33 30, 29 42, 24.5 53";
const SHINE = "M13 19.2 C 20 14.8, 31 14, 41 15";
const SPARKLE = "M55 2.5 Q 56 8 61.5 9 Q 56 10 55 15.5 Q 54 10 48.5 9 Q 54 8 55 2.5 Z";

export function Logo({ size = 24, title }: { size?: number; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={`${id}g`} x1="8" y1="12" x2="34" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={LOGO_GRADIENT[0]} />
          <stop offset="0.5" stopColor={LOGO_GRADIENT[1]} />
          <stop offset="1" stopColor={LOGO_GRADIENT[2]} />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="48" y1="3" x2="61" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#B9A8FF" />
          <stop offset="1" stopColor={LOGO_GRADIENT[2]} />
        </linearGradient>
      </defs>
      <g fill="none" strokeLinecap="round">
        <path d={STEM} stroke={`url(#${id}g)`} strokeWidth="11" />
        <path d={BAR} stroke={`url(#${id}g)`} strokeWidth="10.5" />
        <path d={SHINE} stroke="#ffffff" strokeOpacity="0.38" strokeWidth="2.6" />
      </g>
      <path d={SPARKLE} fill={`url(#${id}s)`} />
    </svg>
  );
}

/** The mark as a standalone SVG document (for the app icon). */
export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64">
<defs>
<linearGradient id="g" x1="8" y1="12" x2="34" y2="56" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${LOGO_GRADIENT[0]}"/><stop offset="0.5" stop-color="${LOGO_GRADIENT[1]}"/><stop offset="1" stop-color="${LOGO_GRADIENT[2]}"/></linearGradient>
<linearGradient id="s" x1="48" y1="3" x2="61" y2="15" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#B9A8FF"/><stop offset="1" stop-color="${LOGO_GRADIENT[2]}"/></linearGradient>
</defs>
<g fill="none" stroke-linecap="round">
<path d="${STEM}" stroke="url(#g)" stroke-width="11"/>
<path d="${BAR}" stroke="url(#g)" stroke-width="10.5"/>
<path d="${SHINE}" stroke="#fff" stroke-opacity="0.38" stroke-width="2.6"/>
</g>
<path d="${SPARKLE}" fill="url(#s)"/>
</svg>
`;
