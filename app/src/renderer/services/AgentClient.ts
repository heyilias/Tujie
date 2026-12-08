// Facade: the ONLY code in the app that talks to the agent service (HTTP + WebSocket).
// Changing the API, the transport or the auth scheme touches this file only.
import type { AgentInfo } from "@shared/ipc/channels";
import type {
  ExplainAccepted,
  ExplainRequest,
  FollowupRequest,
  GlossaryResponse,
  StreamEvent,
  VoiceRequest,
  VoiceResult,
} from "@shared/contracts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type SocketFactory = (url: string) => WebSocket;

const TERMINAL_EVENTS = new Set<StreamEvent["event"]>(["done", "error"]);

/** The agent answered, but does not offer this endpoint (an older agent, or a feature that is off). */
export class NotSupportedError extends Error {}

export class AgentClient {
  constructor(
    private readonly info: AgentInfo,
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
    private readonly socketFactory: SocketFactory = (url) => new WebSocket(url),
  ) {}

  /**
   * Starts an explanation and streams its events to `onEvent` until `done` or `error`.
   * Returns a function that closes the stream early.
   */
  async explain(request: ExplainRequest, onEvent: (event: StreamEvent) => void): Promise<() => void> {
    const accepted = await this.post<ExplainAccepted>("/explain", request);
    return this.stream(accepted, onEvent);
  }

  /** Example, question or language switch about an explanation already shown. Streams like explain. */
  async followup(request: FollowupRequest, onEvent: (event: StreamEvent) => void): Promise<() => void> {
    const accepted = await this.post<ExplainAccepted>("/followup", request);
    return this.stream(accepted, onEvent);
  }

  /** Speech to text for push-to-talk. */
  voice(request: VoiceRequest): Promise<VoiceResult> {
    return this.post<VoiceResult>("/voice", request);
  }

  /** The glossary saved for one document; empty if the agent has none or does not support it. */
  async glossary(documentId: string): Promise<GlossaryResponse> {
    try {
      return await this.request<GlossaryResponse>(`/document/${encodeURIComponent(documentId)}/glossary`, { method: "GET" });
    } catch (error) {
      if (error instanceof NotSupportedError) return { document_id: documentId, entries: [] };
      throw error;
    }
  }

  /** A playable URL for an audio event (audio elements cannot send headers, so the token goes in the query). */
  audioUrl(url: string): string {
    const absolute = /^https?:\/\//.test(url) ? url : `${this.info.baseUrl}${url.startsWith("/") ? "" : "/"}${url}`;
    if (!absolute.startsWith(this.info.baseUrl)) return absolute;
    return `${absolute}${absolute.includes("?") ? "&" : "?"}token=${encodeURIComponent(this.info.token)}`;
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetchImpl(`${this.info.baseUrl}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), "X-TuJie-Token": this.info.token },
    });
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      throw new NotSupportedError(`agent does not support ${path}`);
    }
    if (!response.ok) throw new Error(`agent refused the request: HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  private stream(accepted: ExplainAccepted, onEvent: (event: StreamEvent) => void): () => void {
    const wsBase = this.info.baseUrl.replace(/^http/, "ws");
    const socket = this.socketFactory(`${wsBase}${accepted.stream_path}?token=${encodeURIComponent(this.info.token)}`);
    let finished = false;
    socket.onmessage = (message) => {
      const event = JSON.parse(String(message.data)) as StreamEvent;
      if (TERMINAL_EVENTS.has(event.event)) finished = true;
      onEvent(event);
      if (finished) socket.close();
    };
    socket.onclose = () => {
      if (!finished) {
        finished = true;
        onEvent({
          event: "error",
          request_id: accepted.request_id,
          code: "stream_closed",
          message: "The connection to the agent closed early.",
          fallback: null,
        });
      }
    };
    return () => {
      finished = true;
      socket.close();
    };
  }
}
