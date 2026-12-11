// The TuJie mark: a glossy brush-stroke "T" in the gradient (blue → violet → magenta) with a
// four-point sparkle. The app icon (resources/icon.png, 512 px) is the same mark on a dark
// rounded square; in the app it is shown alone, on a transparent background (assets/mark.png).
import mark from "../assets/mark.png";

/** The mark's gradient: the waveform and other accents are drawn in it. */
export const LOGO_GRADIENT = ["#3B9EFF", "#7C5CFF", "#E040C8"] as const;

export function Logo({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <img
      src={mark}
      width={size}
      height={size}
      alt={title ?? ""}
      aria-hidden={title ? undefined : true}
      draggable={false}
      style={{ display: "block", flex: "none", objectFit: "contain" }}
    />
  );
}
