import { tokens } from "../theme/tokens";

export interface StepControlsProps {
  index: number;
  count: number;
  onChange: (index: number) => void;
  labels: { prev: string; next: string; counter: string };
}

/** Previous / next buttons with a "step i of n" counter. Arrow keys work while it has focus. */
export function StepControls({ index, count, onChange, labels }: StepControlsProps) {
  const button: React.CSSProperties = {
    padding: "4px 12px",
    borderRadius: tokens.radius,
    border: `1px solid ${tokens.color.line}`,
    background: tokens.color.surface,
    cursor: "pointer",
    fontFamily: "inherit",
  };
  return (
    <div
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && index > 0) onChange(index - 1);
        if (event.key === "ArrowRight" && index < count - 1) onChange(index + 1);
      }}
      style={{ display: "flex", alignItems: "center", gap: tokens.space.s, margin: `${tokens.space.s}px 0` }}
    >
      <button type="button" style={button} disabled={index === 0} onClick={() => onChange(index - 1)}>
        ◀ {labels.prev}
      </button>
      <span style={{ fontSize: tokens.font.size.small, color: tokens.color.muted, minWidth: 90, textAlign: "center" }}>
        {labels.counter}
      </span>
      <button type="button" style={button} disabled={index >= count - 1} onClick={() => onChange(index + 1)}>
        {labels.next} ▶
      </button>
    </div>
  );
}
