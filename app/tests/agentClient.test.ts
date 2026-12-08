import { describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@shared/contracts";
import { AgentClient, NotSupportedError } from "@renderer/services/AgentClient";
import { readJsonLines } from "./helpers";

class FakeSocket {
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {}
  close() {
    this.closed = true;
  }
  emit(event: StreamEvent) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
}

describe("AgentClient", () => {
  it("posts with the token, then streams events until done", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ request_id: "abc", stream_path: "/stream/abc" }), { status: 200 }),
    );
    let socket: FakeSocket | null = null;
    const client = new AgentClient(
      { baseUrl: "http://127.0.0.1:8765", token: "secret" },
      fetchImpl,
      (url) => (socket = new FakeSocket(url)) as unknown as WebSocket,
    );

    const received: StreamEvent[] = [];
    await client.explain({ screen_rect: [0, 0, 0, 0], clipboard_text: "hello" }, (e) => received.push(e));

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:8765/explain");
    expect((init.headers as Record<string, string>)["X-TuJie-Token"]).toBe("secret");
    expect(socket!.url).toBe("ws://127.0.0.1:8765/stream/abc?token=secret");

    for (const event of readJsonLines<StreamEvent>("fixtures", "events", "explain_flow.jsonl")) socket!.emit(event);
    expect(received.at(-1)?.event).toBe("done");
    expect(socket!.closed).toBe(true);
  });

  it("throws when the agent refuses", async () => {
    const client = new AgentClient(
      { baseUrl: "http://127.0.0.1:8765", token: "wrong" },
      async () => new Response("", { status: 401 }),
    );
    await expect(client.explain({ screen_rect: [0, 0, 0, 0] }, () => {})).rejects.toThrow("HTTP 401");
  });

  const info = { baseUrl: "http://127.0.0.1:8765", token: "t k" };

  it("reports a stream that closes before done as an error", async () => {
    let socket: FakeSocket | null = null;
    const client = new AgentClient(
      info,
      async () => new Response(JSON.stringify({ request_id: "r1", stream_path: "/stream/r1" })),
      (url) => (socket = new FakeSocket(url)) as unknown as WebSocket,
    );
    const received: StreamEvent[] = [];
    await client.followup({ request_id: "r0", kind: "example" }, (e) => received.push(e));
    socket!.onclose?.();
    expect(received).toEqual([expect.objectContaining({ event: "error", code: "stream_closed" })]);
  });

  it("treats a missing endpoint as not supported, and an empty glossary", async () => {
    const client = new AgentClient(info, async () => new Response("", { status: 404 }));
    await expect(client.followup({ request_id: "r", kind: "example" }, () => {})).rejects.toBeInstanceOf(NotSupportedError);
    await expect(client.glossary("doc 1")).resolves.toEqual({ document_id: "doc 1", entries: [] });
  });

  it("adds the token to agent audio URLs only", () => {
    const client = new AgentClient(info);
    expect(client.audioUrl("/audio/a.mp3")).toBe("http://127.0.0.1:8765/audio/a.mp3?token=t%20k");
    expect(client.audioUrl("https://cdn.example/a.mp3")).toBe("https://cdn.example/a.mp3");
  });
});

