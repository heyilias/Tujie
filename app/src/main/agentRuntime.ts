// Tells the agent which models to use: the user's own API key, a local model, or the agent's
// defaults (Settings → AI model). Sent at start (retrying until the agent is up) and on change.
// The key goes from here straight to the agent on 127.0.0.1; renderers never see it.
import type { AgentInfo, ModelCheck, ModelCheckResult, ModelSettings } from "@shared/ipc/channels";

interface RuntimeBody {
  mode: ModelSettings["mode"];
  base_url?: string;
  api_key?: string;
  text_model?: string;
  vision_model?: string;
}

export function runtimeBody(model: ModelSettings, apiKey: string | null): RuntimeBody {
  // A cloud choice whose key was removed cannot work: TuJie's own models serve instead.
  if (model.mode === "cloud" && !apiKey) return { mode: "default" };
  if (model.mode === "cloud")
    return {
      mode: "cloud",
      base_url: model.baseUrl,
      api_key: apiKey ?? undefined,
      text_model: model.textModel,
      vision_model: model.visionModel || undefined,
    };
  if (model.mode === "local") return { mode: "local", base_url: model.localUrl, text_model: model.localModel };
  return { mode: "default" };
}

async function call(info: AgentInfo, method: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${info.baseUrl.replace(/\/$/, "")}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-TuJie-Token": info.token },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
}

export class AgentRuntime {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly info: () => AgentInfo) {}

  /** Sends the choice; retries every 2 s for a minute while the agent starts. Then checks every
   * 20 s that the agent still has it (a restarted agent forgets it) and sends it again if not. */
  push(model: ModelSettings, apiKey: string | null): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.watch) clearInterval(this.watch);
    const body = runtimeBody(model, apiKey);
    if (body.mode !== "default") {
      this.watch = setInterval(() => {
        void fetch(`${this.info().baseUrl.replace(/\/$/, "")}/runtime/models`, {
          headers: { "X-TuJie-Token": this.info().token },
          signal: AbortSignal.timeout(5000),
        })
          .then((reply) => (reply.ok ? (reply.json() as Promise<{ mode: string }>) : null))
          .then((status) => {
            if (status && status.mode !== body.mode) void call(this.info(), "PUT", "/runtime/models", body);
          })
          .catch(() => undefined); // the agent is down: the next check will tell
      }, 20_000);
    }
    let tries = 0;
    const attempt = async () => {
      try {
        const reply = await call(this.info(), "PUT", "/runtime/models", body);
        if (!reply.ok) console.warn("[models]", reply.status, await reply.text());
      } catch {
        if (++tries < 30) this.timer = setTimeout(() => void attempt(), 2000);
      }
    };
    void attempt();
  }

  async check(check: ModelCheck, savedKey: string | null): Promise<ModelCheckResult> {
    const key = check.apiKey?.trim() || savedKey;
    if (check.model.mode === "cloud" && !key) return { ok: false, ms: 0, message: "the API key is missing" };
    const body = runtimeBody(check.model, key);
    if (body.mode === "default") return { ok: true, ms: 0, message: "default" };
    try {
      const reply = await call(this.info(), "POST", "/runtime/models/test", body);
      if (!reply.ok) return { ok: false, ms: 0, message: `agent: HTTP ${reply.status}` };
      return (await reply.json()) as ModelCheckResult;
    } catch {
      return { ok: false, ms: 0, message: "agent-down" };
    }
  }
}
