import type { Language } from "@shared/contracts";
import { t } from "../i18n";
import type { PanelState } from "../state/panelState";
import { chrome } from "./chrome";

/** Time, cost and the steps the agent took (for the judges and for us). */
export function TracePanel({ language, state }: { language: Language; state: PanelState }) {
  if (state.trace.length === 0 && state.status !== "done") return null;
  return (
    <footer style={{ color: chrome.muted, fontSize: 11.5, marginTop: 14, paddingTop: 10, borderTop: `1px solid ${chrome.line}` }}>
      {state.status === "done" ? (
        <div>
          {t(language, "time")} {((state.totalMs ?? 0) / 1000).toFixed(1)} s · {t(language, "cost")} ¥{(state.totalCostCny ?? 0).toFixed(4)}
        </div>
      ) : null}
      {state.trace.length > 0 ? (
        <details>
          <summary style={{ cursor: "pointer" }}>{t(language, "trace")}</summary>
          <ol style={{ margin: "4px 0", paddingLeft: 18 }}>
            {state.trace.map((step, index) => (
              <li key={`${step.step}-${index}`}>
                {step.step} · {step.model ?? "local"} · {step.ms} ms · ¥{(step.cost_cny ?? 0).toFixed(4)}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </footer>
  );
}
