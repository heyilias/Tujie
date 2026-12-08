// The panel page is served from http://127.0.0.1:5173 (dev) or file:// (built), so every call
// to the agent is cross-origin, and the token header makes Chromium send a CORS preflight.
// The agent is a plain local API that does not speak CORS, so main adds the headers for the
// agent's own origin only. Nothing else on the network is touched.
import type { Session } from "electron";

const ALLOW = {
  "Access-Control-Allow-Origin": ["*"],
  "Access-Control-Allow-Methods": ["GET, POST, OPTIONS"],
  "Access-Control-Allow-Headers": ["Content-Type, X-TuJie-Token"],
  "Access-Control-Max-Age": ["600"],
};

export function allowAgentCors(session: Session, agentBaseUrl: string): void {
  const origin = new URL(agentBaseUrl).origin;
  session.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, (details, callback) => {
    const headers = Object.fromEntries(
      Object.entries(details.responseHeaders ?? {}).filter(([name]) => !name.toLowerCase().startsWith("access-control-")),
    );
    const preflight = details.method === "OPTIONS";
    callback({
      responseHeaders: { ...headers, ...ALLOW },
      // The agent answers OPTIONS with 405; a preflight only needs a 2xx and the headers above.
      ...(preflight ? { statusLine: "HTTP/1.1 204 No Content" } : {}),
    });
  });
}
